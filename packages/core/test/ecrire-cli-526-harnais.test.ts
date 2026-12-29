/**
 * Harnais d'audit de #526, et harnais d'audit de #727 pour le point 13 (`rejeu-sans-sortie.mjs`).
 * La ligne de commande écrit comme une instance (D58), après validation
 * (principe 4, I10), et revient à l'application par les paquets de Réglages, dans les deux sens.
 * Les tests du codeur, retenus et complétés par l'auditeur ; hors registre.
 */
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it, onTestFinished } from 'vitest';
import {
  LedgerStore,
  alive,
  bundleFileName,
  conflictDifferences,
  conflictName,
  deviceName,
  exampleLedger,
  exportBundleFor,
  knownPeers,
  makeBundleFile,
  receiveBundleFile,
  sealMessage,
  setDeviceName,
  type Conflict,
} from '../src/index.js';
import { COMMANDES, aide, cheminInstance, ecriture, executer, type Commande } from '../bin/commandes.js';
import { TEMOINS_ROUGES, lancerSansSortie, type Job } from './sans-sortie-cli.js';
import { contenuDuPaquet, donnerLaCle, relierLeFichier } from './jeu-d-essai.js';
import { RelaisDEssai } from './relais-d-essai.js';
import { ServiceDEssai } from './service-d-essai.js';

const SQL = await initSqlJs();
const RACINE = resolve(import.meta.dirname, '../../..');

async function jouer(args: string[], cwd: string, commandes?: readonly Commande[]) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') }, commandes);
  return { code, sortie, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
}

/** Une instance de l'application, de données inventées (D84) : les comptes de l'exemple. */
async function application(): Promise<LedgerStore> {
  const app = donnerLaCle(await LedgerStore.create({ sqlJs: SQL }));
  for (const a of exampleLedger().accounts) app.upsert('accounts', a);
  return app;
}

/** Un dossier hors du clone, où l'application a posé son export. */
async function dossierAvecExport({ relier = false, avecUnTiers = false } = {}) {
  const a = await application();
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-526-'));
  const fichier = join(dossier, 'budget.sqlite');
  writeFileSync(fichier, a.export());
  // Un appareil de plus, qui part de cet export et entre dans le même groupe.
  const tiers = avecUnTiers ? donnerLaCle(await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(fichier)) })) : undefined;
  if (relier) await relierLeFichier(fichier, [a, ...(tiers ? [tiers] : [])]);
  return { app: a, dossier, fichier, tiers };
}

const contenu = (dossier: string) => Object.fromEntries(readdirSync(dossier).sort().map((f) => [f, readFileSync(join(dossier, f)).toString('base64')]));

/** Propose puis valide ; rend les deux réponses. */
async function proposerEtEcrire(args: string[], cwd: string, commandes?: readonly Commande[]) {
  const p = await jouer(args, cwd, commandes);
  expect(p.code, p.erreur).toBe(0);
  const proposition = p.json();
  const e = await jouer([...args, '--valider', proposition['proposal']], cwd, commandes);
  return { proposition, e };
}

/** Joue les points 2 à 4 sur une commande qui écrit ; rend ce qui manque. */
async function manquesEcriture(c: Commande, commandes: readonly Commande[]): Promise<string[]> {
  const manques: string[] = [];
  const { dossier, fichier } = await dossierAvecExport();
  const args = [c.nom, fichier, ...(await c.ecrit!.essai(dossier))];
  const avant = contenu(dossier);
  const p = await jouer(args, dossier, commandes);
  if (JSON.stringify(contenu(dossier)) !== JSON.stringify(avant)) manques.push(`${c.nom} : la proposition a écrit`);
  if (p.code !== 0) return [...manques, `${c.nom} : proposition, code ${p.code}`];
  const proposition = p.json();
  if (proposition['written'] !== false || typeof proposition['proposal'] !== 'string' || !Array.isArray(proposition['changes'])) return [...manques, `${c.nom} : pas de proposition`];
  const e = await jouer([...args, '--valider', proposition['proposal']], dossier, commandes);
  if (e.code !== 0) return [...manques, `${c.nom} : validation, code ${e.code}`];
  if (JSON.stringify(e.json()['changes']) !== JSON.stringify(proposition['changes'])) manques.push(`${c.nom} : écrit autre chose que la proposition`);
  const s = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(fichier)), verifier: true });
  const lignes = new Map(s.rowsNewerThan({}).map((r) => [`${r.t}/${r.id}`, r]));
  for (const ch of proposition['changes'] as Array<{ table: string; id: string; hlc: string; columns: Array<{ column: string; after: unknown }> }>) {
    const r = lignes.get(`${ch.table}/${ch.id}`);
    if (!r || r.hlc !== ch.hlc || ch.columns.some((col) => r.v[col.column] !== col.after)) manques.push(`${c.nom} : ${ch.table}/${ch.id} pas écrite comme proposée`);
  }
  s.close();
  const encore = await jouer([...args, '--valider', proposition['proposal']], dossier, commandes);
  if (encore.code !== 1) manques.push(`${c.nom} : une proposition écrite deux fois`);
  if ((await jouer(['verifier-fichier', fichier], dossier)).code !== 0) manques.push(`${c.nom} : le fichier écrit ne s’ouvre pas`);
  return manques;
}

describe('[niveau 1] #526 · 1 à 4. Proposer, puis écrire ce qui est validé', () => {
  it('la table dit qui écrit, et l’aide le dit de chaque commande', () => {
    const texte = aide();
    // Les gestes d'Opérations et de la Saisie écrivent aussi (#527).
    const ecrivent = COMMANDES.filter((c) => c.ecrit).map((c) => c.nom);
    expect(ecrivent).toEqual(expect.arrayContaining(['regler', 'recevoir-paquet', 'ventiler', 'saisir']));
    for (const n of ['appareil', 'soldes', 'plan', 'alertes', 'operations', 'operation', 'propositions-groupe', 'saisies', 'faire-paquet']) expect(ecrivent).not.toContain(n);
    for (const c of COMMANDES) expect(texte).toContain(`${c.nom} `);
    // `synchroniser` écrit aussi, mais ne peut pas montrer d'avance ce qu'elle écrira (#562) ; `essayer-copilote` sort, sans jamais écrire dans le fichier (#790).
    const sortent = COMMANDES.filter((c) => c.sort).map((c) => c.nom);
    // `arreter-relais` sort aussi, avec --effacer, sans rien écrire dans le fichier (#913).
    // `inviter` aussi, dans un groupe qui a un relais (#941).
    // Cinq vers Enable Banking, sans jamais écrire dans le fichier (#1000).
    const versLaBanque = ['banques', 'demander-accord', 'terminer-accord', 'lire-banque', 'retirer-banque'];
    expect(sortent).toEqual(['inviter', 'synchroniser', 'arreter-relais', 'essayer-copilote', ...versLaBanque]);
    for (const n of sortent) expect(ecrivent).not.toContain(n);
    expect(texte.match(/  Écrit dans le fichier : oui/g)?.length).toBe(ecrivent.length + 1);
    expect(texte.match(/  Écrit dans le fichier : jamais/g)?.length).toBe(1 + versLaBanque.length);
    expect(texte.match(/  Écrit dans le fichier : non/g)?.length).toBe(COMMANDES.length - ecrivent.length - 2 - versLaBanque.length);
    expect(texte).toContain('--valider <proposition>');
  });

  it('chaque commande qui écrit propose sans rien écrire, écrit exactement la proposition validée, une fois ; témoin : une commande qui écrit sans validation rougit', async () => {
    for (const c of COMMANDES.filter((c) => c.ecrit)) expect(await manquesEcriture(c, COMMANDES)).toEqual([]);
    const regler = COMMANDES.find((c) => c.nom === 'regler')!;
    // Témoin : une commande qui écrit le fichier dès le premier appel, sans attendre la validation.
    const temoin: Commande = {
      ...regler,
      nom: 'temoin',
      async lancer(args, io) {
        let sortie = '';
        const r = await regler.lancer(args, { ...io, sortie: (t) => (sortie += t) });
        if (r !== 0 || args.includes('--valider')) return r;
        return regler.lancer([...args, '--valider', (JSON.parse(sortie) as { proposal: string }).proposal], io);
      },
    };
    expect((await manquesEcriture(temoin, [...COMMANDES, temoin]))[0]).toBe('temoin : la proposition a écrit');
  }, 60_000);

  it('la proposition rend chaque ligne : table, identifiant, nom, création, chaque colonne avant et après ; le fichier ne bouge pas', async () => {
    const { dossier, fichier } = await dossierAvecExport();
    const avant = readFileSync(fichier);
    const r = await jouer(['regler', fichier, '--jour', '5', '--coussin', '777'], dossier);
    expect(r.code, r.erreur).toBe(0);
    const p = r.json();
    expect(readFileSync(fichier).equals(avant)).toBe(true);
    expect(existsSync(cheminInstance(fichier))).toBe(false);
    expect(p['changes']).toHaveLength(2);
    const ch = p['changes'].find((x: { id: string }) => x.id === 'principalCushion');
    expect(ch).toMatchObject({ table: 'settings', name: 'principalCushion', change: 'created' });
    expect(ch.columns).toEqual([{ column: 'value', before: null, after: '777' }]);
    expect(p['changes'].find((x: { id: string }) => x.id === 'periodStartDay').columns).toEqual([{ column: 'value', before: null, after: '5' }]);
  });

  it('un fichier changé entre la proposition et la validation : refus, code 1, rien d’écrit', async () => {
    const { app, dossier, fichier } = await dossierAvecExport();
    const p = (await jouer(['regler', fichier, '--coussin', '777'], dossier)).json();
    app.setSetting('principalCushion', 999);
    writeFileSync(fichier, app.export());
    const avant = readFileSync(fichier);
    const e = await jouer(['regler', fichier, '--coussin', '777', '--valider', p['proposal']], dossier);
    expect(e.code).toBe(1);
    expect(e.erreur).toContain('nouvelle proposition');
    expect(readFileSync(fichier).equals(avant)).toBe(true);
    // La demande n'est plus la même.
    const p2 = (await jouer(['regler', fichier, '--coussin', '777'], dossier)).json();
    expect((await jouer(['regler', fichier, '--coussin', '778', '--valider', p2['proposal']], dossier)).code).toBe(1);
    expect(readFileSync(fichier).equals(avant)).toBe(true);
  });

  it('ce que le cœur refuse : son message, code 1, rien d’écrit', async () => {
    const { dossier, fichier } = await dossierAvecExport();
    const refusee: Commande = {
      nom: 'refusee',
      rend: 'un refus, pour le test.',
      arguments: [],
      sorties: {},
      fait: [receiveBundleFile],
      ecrit: { essai: async () => [] },
      lancer: ecriture([], ({ store }) => {
        store.upsert('accounts', { id: 'x' } as never);
        return {};
      }),
    };
    const avant = contenu(dossier);
    const r = await jouer(['refusee', fichier], dossier, [refusee]);
    expect(r.code).toBe(1);
    expect(r.erreur).toMatch(/Écriture refusée : .*Rien n’a été écrit\./);
    expect(contenu(dossier)).toEqual(avant);
  });
});

describe('[niveau 1] #526 · 5 à 7. L’instance de la ligne de commande', () => {
  it('naît à la première écriture, à côté du fichier, d’une identité neuve, qui reste ; une lecture n’en crée pas', async () => {
    const { app, dossier, fichier } = await dossierAvecExport();
    expect((await jouer(['soldes', fichier], dossier)).code).toBe(0);
    expect(readdirSync(dossier)).toEqual(['budget.sqlite']);
    const { proposition, e } = await proposerEtEcrire(['regler', fichier, '--coussin', '777'], dossier);
    expect(e.code, e.erreur).toBe(0);
    const site = proposition['instance'] as string;
    expect(site).not.toBe(app.siteId);
    const gardee = JSON.parse(readFileSync(cheminInstance(fichier), 'utf8'));
    expect(gardee.instance.siteId).toBe(site);
    expect(readFileSync(fichier).includes(Buffer.from('lastHlc'))).toBe(false);
    const p2 = (await jouer(['regler', fichier, '--coussin', '778'], dossier)).json();
    expect(p2['instance']).toBe(site);
    expect(p2['changes'][0]).toMatchObject({ change: 'modified', id: 'principalCushion' });
    expect(p2['changes'][0].hlc.endsWith(site)).toBe(true);
    const s = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(fichier)), verifier: true });
    expect(s.readSettings().principalCushion).toBe(777);
    s.close();
  });

  it('absente, une instance neuve ; le fichier remplacé, une instance neuve qui en garde l’horloge (#741) ; illisible, code 2 ; d’un autre format, code 1', async () => {
    const { app, dossier, fichier } = await dossierAvecExport();
    const { proposition } = await proposerEtEcrire(['regler', fichier, '--coussin', '777'], dossier);
    const site = proposition['instance'];
    const gardee = JSON.parse(readFileSync(cheminInstance(fichier), 'utf8'));
    // Un autre export posé à sa place : une nouvelle identité, qui n'est celle d'aucune instance d'avant.
    writeFileSync(fichier, app.export());
    const p = (await jouer(['regler', fichier, '--coussin', '777'], dossier)).json();
    expect([site, app.siteId]).not.toContain(p['instance']);
    expect(p['changes'][0].hlc.endsWith(p['instance'])).toBe(true);
    expect(p['changes'][0].change).toBe('created');
    expect(p['changes'][0].hlc > gardee.instance.lastHlc).toBe(true);
    // Illisible.
    writeFileSync(cheminInstance(fichier), '{pas du json');
    const avant = readFileSync(fichier);
    expect((await jouer(['appareil', fichier, '--nom', 'X'], dossier)).code).toBe(2);
    expect((await jouer(['faire-paquet', fichier], dossier)).code).toBe(2);
    // D'un autre format.
    writeFileSync(cheminInstance(fichier), JSON.stringify({ ...gardee, version: 999 }));
    const r = await jouer(['appareil', fichier, '--nom', 'X'], dossier);
    expect(r.code).toBe(1);
    expect(r.erreur).toContain('autre format');
    expect(readFileSync(fichier).equals(avant)).toBe(true);
    expect(readdirSync(dossier).sort()).toEqual(['budget.sqlite', 'budget.sqlite.instance.json']);
  });

  it('le fichier remplacé : ce qu’elle sait se redéduit de ses lignes, sans rien croire savoir de plus (ajouté par l’auditeur)', async () => {
    const { app, dossier, fichier, tiers: t } = await dossierAvecExport({ relier: true, avecUnTiers: true });
    const original = readFileSync(fichier);
    // La session reçoit le paquet d'une autre instance : elle la connaît.
    const tiers = t!;
    tiers.setSetting('principalCushion', 4242);
    const chemin = join(dossier, 'tiers.json');
    await writeFile(chemin, (await makeBundleFile(tiers, undefined, 'Tiers')).text);
    const { e } = await proposerEtEcrire(['recevoir-paquet', fichier, '--paquet', chemin], dossier);
    expect(e.code, e.erreur).toBe(0);
    const gardee = JSON.parse(readFileSync(cheminInstance(fichier), 'utf8'));
    expect(Object.keys(gardee.instance.knowledge)).toContain(tiers.siteId);
    // L'export d'origine reposé à sa place : les lignes de l'autre instance n'y sont plus.
    writeFileSync(fichier, original);
    const { e: e2 } = await proposerEtEcrire(['regler', fichier, '--coussin', '777'], dossier);
    expect(e2.code, e2.erreur).toBe(0);
    const apres = JSON.parse(readFileSync(cheminInstance(fichier), 'utf8'));
    expect([gardee.instance.siteId, app.siteId, tiers.siteId]).not.toContain(apres.instance.siteId);
    expect(apres.instance.lastHlc > gardee.instance.lastHlc).toBe(true);
    expect(Object.keys(apres.instance.knowledge)).not.toContain(tiers.siteId);
    expect(Object.keys(apres.instance.knowledge).sort()).toEqual([app.siteId, apres.instance.siteId].sort());
    tiers.close();
  });

  it('[niveau 2] nommer l’appareil : le nom se garde avec l’instance, à côté du fichier, sans les blancs du bord ; vide, il s’en va', async () => {
    const s = await application();
    const avant = s.export();
    setDeviceName(s, ' Portable ');
    expect(deviceName(s)).toBe('Portable');
    expect(s.export()).toEqual(avant);
    setDeviceName(s, '  ');
    expect(deviceName(s)).toBeUndefined();
    s.close();
  });
});

describe('[niveau 1] #526 · 8 à 12. Le retour à l’application, par le paquet', () => {
  it('[niveau 0] faire un paquet : dans le dossier du fichier, sous le nom de Réglages, avec le nom de l’appareil ; jamais dans le clone', async () => {
    const { dossier, fichier } = await dossierAvecExport({ relier: true });
    const avant = readFileSync(fichier);
    expect((await jouer(['appareil', fichier, '--nom', 'Session'], dossier)).code).toBe(0);
    const ecrit = readFileSync(fichier);
    const r = await jouer(['faire-paquet', fichier], dossier);
    expect(r.code, r.erreur).toBe(0);
    const out = r.json();
    expect(out['bundle']).toBe(join(dossier, bundleFileName(out['instance'])));
    const b = await contenuDuPaquet(readFileSync(out['bundle'], 'utf8'));
    expect(b.name).toBe('Session');
    expect(b.rows).toHaveLength(out['rows']);
    expect(readFileSync(fichier).equals(ecrit)).toBe(true);
    expect(ecrit.equals(avant)).toBe(true); // nommer l'appareil ne touche pas au fichier (#671)
    const dansLeClone = await jouer(['faire-paquet', fichier, '--sortie', join(RACINE, 'paquet.json')], dossier);
    expect(dansLeClone.code).toBe(2);
    expect(existsSync(join(RACINE, 'paquet.json'))).toBe(false);
    expect((await jouer(['faire-paquet', fichier, '--pour', 'inconnue'], dossier)).code).toBe(2);
  });

  it('[niveau 0] faire un paquet ne s’écrit jamais sur le fichier ni sur ce qui décrit l’instance', async () => {
    const { dossier, fichier } = await dossierAvecExport({ relier: true });
    await proposerEtEcrire(['regler', fichier, '--coussin', '777'], dossier);
    const avant = contenu(dossier);
    for (const cible of [fichier, cheminInstance(fichier)]) {
      expect((await jouer(['faire-paquet', fichier, '--sortie', cible], dossier)).code).toBe(2);
      expect(contenu(dossier)).toEqual(avant);
    }
  });

  it('[niveau 0] l’aller-retour converge sans perte, et l’application connaît la ligne de commande par son nom', async () => {
    const { app, dossier, fichier } = await dossierAvecExport({ relier: true });
    const [compteA] = alive(app.load().accounts).filter((a) => a.name !== app.load().accounts[0]!.name);
    // La session se nomme, écrit un réglage, puis fait son paquet.
    expect((await jouer(['appareil', fichier, '--nom', 'Session'], dossier)).code).toBe(0);
    await proposerEtEcrire(['regler', fichier, '--coussin', '777'], dossier);
    // L'application change d'autres lignes entre-temps.
    app.upsert('accounts', { ...compteA!, name: 'Renommé dans l’application' });
    // Le paquet de la session, importé dans l'application.
    const pq = (await jouer(['faire-paquet', fichier], dossier)).json();
    const r1 = await receiveBundleFile(app, readFileSync(pq['bundle'], 'utf8'));
    expect(r1.conflicts).toEqual([]);
    expect(knownPeers(app).find((p) => p.site === pq['instance'])?.name).toBe('Session');
    expect(app.readSettings().principalCushion).toBe(777);
    expect(app.load().accounts.find((a) => a.id === compteA!.id)?.name).toBe('Renommé dans l’application');
    // Le paquet de l'application, reçu par la session.
    const chemin = join(dossier, 'de-l-application.json');
    await writeFile(chemin, (await makeBundleFile(app, pq['instance'], 'Téléphone')).text);
    const { proposition, e } = await proposerEtEcrire(['recevoir-paquet', fichier, '--paquet', chemin], dossier);
    expect(e.code, e.erreur).toBe(0);
    expect(proposition['conflicts']).toEqual([]);
    expect(proposition['applied']).toBeGreaterThan(0);
    const s = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(fichier)), verifier: true });
    const lignes = (st: LedgerStore) => JSON.stringify(st.rowsNewerThan({}).sort((a, b) => (a.t + a.id < b.t + b.id ? -1 : 1)));
    expect(lignes(s)).toBe(lignes(app));
    s.close();
    // La session connaît ensuite l'application.
    const pq2 = (await jouer(['faire-paquet', fichier, '--pour', app.siteId], dossier)).json();
    expect(pq2['knownPeers'].map((p: { site: string }) => p.site)).toContain(app.siteId);
    expect(pq2['rows']).toBe(0);
    expect(knownPeers(app).map((p) => p.site)).toContain(pq['instance']);
  });

  it('les conflits : la plus récente retenue des deux côtés, rendus avec le nom et ce qui les distingue, de la fonction du cœur', async () => {
    const { app, dossier, fichier, tiers: t } = await dossierAvecExport({ relier: true, avecUnTiers: true });
    const compte = alive(app.load().accounts).at(-1)!;
    // Une troisième instance renomme, et la session reçoit son paquet ; l'application, qui ne l'a pas vu, supprime.
    const tiers = t!;
    tiers.upsert('accounts', { ...compte, name: 'Renommé ailleurs' });
    const cheminTiers = join(dossier, 'tiers.json');
    await writeFile(cheminTiers, (await makeBundleFile(tiers, undefined, 'Tiers')).text);
    await proposerEtEcrire(['recevoir-paquet', fichier, '--paquet', cheminTiers], dossier);
    app.remove('accounts', compte.id);
    const chemin = join(dossier, 'app.json');
    await writeFile(chemin, (await makeBundleFile(app, undefined, 'Téléphone')).text);
    const { proposition, e } = await proposerEtEcrire(['recevoir-paquet', fichier, '--paquet', chemin], dossier);
    expect(e.code, e.erreur).toBe(0);
    const conflits = proposition['conflicts'] as Array<Record<string, any>>;
    expect(conflits).toHaveLength(1);
    const c = conflits[0]!;
    expect(c).toMatchObject({ table: 'accounts', id: compte.id });
    const conflit = { id: 'x', table: c['table'], rowId: c['id'], kept: c['kept'], discarded: c['discarded'], at: '' } as Conflict;
    expect(c['name']).toBe(conflictName(conflit));
    expect(c['differences']).toEqual(conflictDifferences(conflit));
    expect(c['differences'].deleted).toEqual({ kept: true, discarded: false });
    expect(c['differences'].columns).toContainEqual({ column: 'name', kept: compte.name, discarded: 'Renommé ailleurs' });
    expect(e.json()['conflicts']).toEqual(conflits.map((x) => ({ ...x })));
    tiers.close();
  });

  it('un paquet d’un autre format : refus, code 1, le fichier identique ; le paquet de la session porte le format de son clone', async () => {
    const { app, dossier, fichier } = await dossierAvecExport({ relier: true });
    const avant = contenu(dossier);
    const chemin = join(dossier, 'ancien.json');
    await writeFile(chemin, JSON.stringify(await sealMessage(app, { ...exportBundleFor(app, undefined), version: 1 })));
    const r = await jouer(['recevoir-paquet', fichier, '--paquet', chemin], dossier);
    expect(r.code).toBe(1);
    expect(r.erreur).toContain('Rien n’a été écrit');
    writeFileSync(chemin, '{pas un paquet');
    expect((await jouer(['recevoir-paquet', fichier, '--paquet', chemin], dossier)).code).toBe(1);
    const { rm } = await import('node:fs/promises');
    await rm(chemin);
    expect(contenu(dossier)).toEqual(avant);
    const pq = (await jouer(['faire-paquet', fichier], dossier)).json();
    const b = await contenuDuPaquet(readFileSync(pq['bundle'], 'utf8'));
    expect([b.format, b.version]).toEqual([exportBundleFor(app, undefined).format, exportBundleFor(app, undefined).version]);
  });
});

describe('[niveau 0] #526 · 13. Rien ne sort (I7)', () => {
  it('chaque commande qui écrit, proposition puis validation, rend son résultat avec toute connexion hors de la machine refusée, le point d’entrée compris', async () => {
    const { app, dossier, fichier } = await dossierAvecExport({ relier: true });
    const relais = await new RelaisDEssai().demarrer();
    onTestFinished(() => relais.arreter());
    const service = await new ServiceDEssai().demarrer();
    onTestFinished(() => service.arreter());
    const octets = readFileSync(fichier);
    const chemin = join(dossier, 'app.json');
    await writeFile(chemin, (await makeBundleFile(app, undefined, 'Téléphone')).text);
    const jobs: Job[] = [
      { nom: 'appareil', args: ['budget.sqlite', '--nom', 'Session'], cwd: dossier },
      { nom: 'recevoir-paquet', args: ['budget.sqlite', '--paquet', 'app.json'], cwd: dossier, valide: true },
      { nom: 'faire-paquet', args: ['budget.sqlite'], cwd: dossier },
      { nom: 'arreter-relais', args: ['budget.sqlite'], cwd: dossier },
      // Le copilote (#790) : son essai part vers un service de la machine, une fois validé.
      { nom: 'renseigner-copilote', args: ['budget.sqlite', '--adresse', service.adresse], cwd: dossier },
      { nom: 'copilote', args: ['budget.sqlite'], cwd: dossier },
      { nom: 'essayer-copilote', args: ['budget.sqlite'], cwd: dossier, valide: true },
      { nom: 'retirer-copilote', args: ['budget.sqlite'], cwd: dossier },
      // Vers un relais de la machine (#562) : validée seulement.
      { nom: 'synchroniser', args: ['budget.sqlite', '--relais', relais.adresse], cwd: dossier, valide: true },
    ];
    // Chaque autre commande de la table qui écrit, sur un export à elle, avec son essai (#527) ;
    // toutes dans un même programme (#727).
    const preparer = async () => {
      for (const c of COMMANDES.filter((c) => c.ecrit && c.nom !== 'recevoir-paquet')) {
        const cwd = mkdtempSync(join(tmpdir(), 'tirelire-526-'));
        writeFileSync(join(cwd, 'budget.sqlite'), octets);
        jobs.push({ nom: c.nom, args: ['budget.sqlite', ...(await c.ecrit!.essai(cwd))], cwd, valide: true });
      }
      return jobs;
    };
    // Comme l'utilisateur : le programme de la ligne de commande, chargement compris, propose ; puis chaque commande.
    const rejeu = await lancerSansSortie(['regler', 'budget.sqlite', '--coussin', '777'], dossier, preparer());
    expect(rejeu.manques, rejeu.stderr).toEqual([]);
    expect(typeof (JSON.parse(rejeu.etapes[0]!.sortie) as { proposal: string }).proposal).toBe('string');
    // Le point d'entrée, puis deux étapes par commande, sauf celles qui n'attendent pas de validation.
    expect(jobs.filter((j) => !j.valide).map((j) => j.nom)).toEqual(['appareil', 'faire-paquet', 'arreter-relais', 'renseigner-copilote', 'copilote', 'retirer-copilote']);
    expect(rejeu.etapes).toHaveLength(1 + 2 * jobs.length - 6);
    // Même vers la machine, deux étapes seules ouvrent une connexion : l'essai et l'échange validés, vers l'adresse que la proposition a dite.
    const versLaMachine = rejeu.etapes.filter((e) => e.versLaMachine.length);
    expect(versLaMachine.map((e) => [e.nom, e.etape])).toEqual([['essayer-copilote', 'validation'], ['synchroniser', 'validation']]);
    expect(versLaMachine[0]!.versLaMachine).toEqual([new URL(service.adresse).host]);
    expect(service.requetes).toHaveLength(1);
    expect([...new Set(versLaMachine[1]!.versLaMachine)]).toEqual([relais.adresse.replace('http://', '')]);
    expect(relais.requetes.map((r) => r.methode)).toEqual(['GET', 'POST']);
    const paquet = rejeu.etapes.find((e) => e.nom === 'faire-paquet')!;
    expect(readdirSync(dossier).sort()).toEqual(['app.json', 'budget.sqlite', 'budget.sqlite.instance.json', JSON.parse(paquet.sortie).bundle.split('/').at(-1)].sort());
    // Témoins : une connexion tentée fait rougir en nommant la commande, erreur interceptée ou non,
    // connexion différée après le retour de la commande comprise.
    expect(rejeu.temoins, rejeu.stderr).toEqual(TEMOINS_ROUGES);
    expect(rejeu.status, rejeu.stderr).toBe(1);
  }, 240_000);
});

describe('[niveau 2] #526 · 14. Un seul calcul', () => {
  it('le nom d’un paquet, le nom et les écarts d’un conflit viennent du cœur, pour Réglages et l’affichage des conflits', () => {
    expect(bundleFileName('abc', new Date('2026-12-20T10:00:00Z'))).toBe('tirelire-paquet-abc-2026-12-20.json');
    const reglages = readFileSync(join(RACINE, 'apps/web/src/views/Settings.svelte'), 'utf8');
    expect(reglages).toContain('bundleFileName(app.store.siteId)');
    const conflits = readFileSync(join(RACINE, 'apps/web/src/lib/Conflits.svelte'), 'utf8');
    expect(conflits).toContain('conflictDifferences(c)');
    expect(conflits).toContain('conflictName(c)');
    const c: Conflict = {
      id: 'x',
      table: 'accounts',
      rowId: 'r1',
      at: '',
      kept: { t: 'accounts', id: 'r1', hlc: 'b', v: { name: 'A', amount: 1, deleted_at: '2026-01-01' } },
      discarded: { t: 'accounts', id: 'r1', hlc: 'a', v: { name: 'B', amount: 1, deleted_at: null } },
    };
    expect(conflictName(c)).toBe('A');
    expect(conflictDifferences(c)).toEqual({ deleted: { kept: true, discarded: false }, columns: [{ column: 'name', kept: 'A', discarded: 'B' }] });
  });
});
