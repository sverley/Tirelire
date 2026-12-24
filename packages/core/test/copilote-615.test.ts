/**
 * #615 : le copilote se sert de la table des commandes sur les données que la page tient — mêmes lectures, mêmes
 * propositions que la ligne de commande sur le fichier de ces données —, et n'écrit jamais : seul le geste de
 * l'utilisateur écrit la proposition montrée, ou rien.
 */
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { ecrireLeProjet, exampleLedger, JOUR_DE_L_EXEMPLE, LedgerStore, marqueDesDonnees, setDeviceName, todayISO, type RowState } from '../src/index.js';
import { aide, APPEL, COMMANDES, executer, type Commande } from '../bin/commandes.js';
import { aideDeLaCommande, appeler, listeDesCommandes, Proposition, type Reponse } from '../bin/copilote.js';

const SQL = await initSqlJs();
const HORS = ['verifier-fichier', 'importer', 'faire-paquet', 'recevoir-paquet', 'sauvegarder', 'remplacer-donnees', 'appareil', 'reglages'];
const PORTEE = COMMANDES.filter((c) => !HORS.includes(c.nom));
const JOUR = JOUR_DE_L_EXEMPLE;
const SITE = 'abcdef012345';

function porteesManquantes(commandes: readonly Commande[]): string[] {
  return commandes.filter((c) => !c.portee || ('hors' in c.portee ? !c.portee.hors.trim() : !c.portee.dit.trim())).map((c) => c.nom);
}

async function page(bytes?: Uint8Array): Promise<LedgerStore> {
  const s = await LedgerStore.create({ sqlJs: SQL, ...(bytes ? { bytes, verifier: true } : {}), siteId: SITE });
  if (!bytes) ecrireLeProjet(s, exampleLedger());
  setDeviceName(s, 'Téléphone d’essai');
  return s;
}
const jouer = (store: LedgerStore, commande: string, args: readonly unknown[] = [], asOf = JOUR): Promise<Reponse> => appeler({ commande, arguments: args }, () => ({ store, asOf, sqlJs: SQL }));
function reussi(r: Reponse) {
  if (!r.ok) throw new Error(r.message);
  return r as { ok: true; rendu: any; proposition?: Proposition };
}
async function cli(args: string[], cwd: string) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
  return { code, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
}
const etat = (s: LedgerStore) => JSON.stringify([s.rowsNewerThan({}), s.instanceState()]);
const lignes = (s: LedgerStore) => new Map(s.rowsNewerThan({}).map((r) => [`${r.t}/${r.id}`, r]));

/** Identifiants neufs et horodatages mis à part : chacun remplacé par son rang d'apparition. */
function normal(v: unknown, neufs: ReadonlySet<string>): string {
  const rangs = new Map<string, number>();
  return JSON.stringify(v)
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|(?:part|flow)_[0-9a-f]{16}/g, (id) => (neufs.has(id) || /-7/.test(id) ? `<${rangs.get(id) ?? (rangs.set(id, rangs.size), rangs.size - 1)}>` : id))
    .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, '<instant>');
}

/** Ce qui décrit une instance, dans ce qui est rendu au copilote. */
function instanceRendue(v: unknown, store: LedgerStore): string[] {
  const texte = JSON.stringify(v);
  return [...Object.keys(store.getKnowledge()), 'Téléphone d’essai', '"hlc"', '"instance"', '"siteId"', '"lastBackup"', '"lastSync"'].filter((x) => texte.includes(x)).concat(/\b\d{13}:[0-9a-f]{4}:/.test(texte) ? ['une horloge'] : [], /"proposal":"\d{13}\./.test(texte) ? ['proposal'] : []);
}

/** Les fichiers de l'essai d'une commande, donnés par leur contenu, comme le copilote les donne. */
const parContenu = (args: readonly string[], dossier: string) => args.map((a, i) => (['--budget', '--lecture', '--composition'].includes(args[i - 1] ?? '') ? readFileSync(join(dossier, a.split('/').at(-1)!), 'utf8') : a));

describe('[niveau 4] #615 · la portée, la liste et l’aide', () => {
  it('1 · chaque commande dit sa portée, ou sa raison ; une commande qui ne la dit pas est nommée', () => {
    expect(porteesManquantes(COMMANDES)).toEqual([]);
    const { portee: _, ...sans } = COMMANDES[1]!;
    expect(porteesManquantes([sans, { ...COMMANDES[2]!, portee: { hors: ' ' } }])).toEqual([COMMANDES[1]!.nom, COMMANDES[2]!.nom]);
    expect(COMMANDES.filter((c) => c.portee && 'hors' in c.portee).map((c) => c.nom).sort()).toEqual([...HORS].sort());
  });

  it('4 · la liste : chaque commande de la portée, si elle propose une écriture, une ligne d’au plus 120 caractères', () => {
    const liste = listeDesCommandes();
    expect(liste.map((c) => c.commande)).toEqual(PORTEE.map((c) => c.nom));
    for (const c of liste) {
      expect(c.dit.length, c.commande).toBeLessThanOrEqual(120);
      expect(c.dit).not.toContain('\n');
      expect(c.propose).toBe(!!COMMANDES.find((x) => x.nom === c.commande)!.ecrit);
    }
  });

  it('4 · l’aide d’une commande : ce qu’elle rend et ses arguments, sans ceux qui ne sont pas offerts, un contenu là où il en faut un', () => {
    for (const c of PORTEE) {
      const a = aideDeLaCommande(c.nom);
      if (!a.ok) throw new Error(a.message);
      expect(a.aide).toContain(c.rend);
      const args = a.aide.slice(a.aide.indexOf('Rend ') + c.rend.length);
      expect(args, c.nom).not.toMatch(/--valider|--exemple|--date |\.sqlite|\.json>|pnpm|clone/);
      for (const x of c.arguments) if (/\.json>/.test(x.forme)) expect(x.copilote?.dit, `${c.nom} ${x.forme}`).toMatch(/contenu/);
    }
    for (const n of HORS) expect(aideDeLaCommande(n).ok).toBe(false);
  });

  it('5 · un refus est court : ni l’aide, ni la façon d’appeler la ligne de commande ; hors de portée, avec la raison de la table', async () => {
    const s = await page();
    const avant = etat(s);
    const cas: Array<[string, unknown[]]> = [
      ['inconnue', []], ['constructor', []], ...HORS.map((n): [string, unknown[]] => [n, []]),
      ['plan', ['--inconnue']], ['plan', ['--periode']], ['plan', ['--periode', 'demain']], ['operation', ['--operation', 'absente']], ['ventiler', []],
      ['ajouter-compte', ['--nom', '']], ['appliquer-budget', []], ['appliquer-budget', ['--budget', '/etc/hostname']], ['rapport', ['--patron-fichier', '/etc/hostname']], ['catalogue-rapport', ['x']],
    ];
    for (const [commande, args] of cas) {
      const r = await jouer(s, commande, args);
      if (r.ok) throw new Error(`${commande} ${args.join(' ')} : pas de refus`);
      expect(r.message.length, commande).toBeGreaterThan(10);
      expect(r.message.length, r.message).toBeLessThan(600);
      expect(r.message).not.toContain(APPEL);
      expect(r.message).not.toMatch(/pnpm|L’aide :|ENOENT/);
      expect(instanceRendue(r, s)).toEqual([]);
      const c = COMMANDES.find((x) => x.nom === commande);
      if (c?.portee && 'hors' in c.portee) expect(r.message).toContain(c.portee.hors);
    }
    for (const appel of [undefined, null, {}, { commande: 'plan', arguments: 'x' }, { commande: 3 }]) expect((await appeler(appel as never, () => ({ store: s, asOf: JOUR, sqlJs: SQL }))).ok).toBe(false);
    expect(etat(s)).toBe(avant);
  });

  it('3, 7 · le fichier, --exemple, --date et --valider sont refusés en le disant, sous toute forme', async () => {
    const s = await page();
    const avant = etat(s);
    const prop = `1234567890123.${SITE}.${'a'.repeat(64)}`;
    for (const c of PORTEE.filter((x) => x.nom !== 'catalogue-rapport'))
      for (const [args, dit] of [
        [['--valider', prop], '--valider'], [[`--valider=${prop}`], '--valider'], [[`--valider ${prop}`], '--valider'], [['--exemple'], '--exemple'], [['--date', JOUR], '--date'], [[`--date=${JOUR}`], '--date'], [['/tmp/x.sqlite'], 'Aucun fichier'],
      ] as const) {
        const r = await jouer(s, c.nom, args);
        expect(r.ok ? 'accepté' : r.message, `${c.nom} ${args.join(' ')}`).toContain(dit);
      }
    expect(etat(s)).toBe(avant);
  });
});

describe('[niveau 4] #615 · lire', () => {
  it('2, 9 · chaque lecture rend ce que rend la ligne de commande sur le fichier des mêmes données, sans rien changer', async () => {
    const s = await page();
    const l = s.load();
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-615-'));
    writeFileSync(join(dossier, 'b.sqlite'), s.export());
    let notifie = 0;
    s.onChange(() => notifie++);
    const avant = etat(s);
    const besoins: Record<string, string[]> = { operation: ['--operation', l.operations[0]!.id], 'propositions-groupe': ['--operations', l.operations[0]!.id] };
    const jouees: string[] = [];
    for (const c of PORTEE.filter((x) => !x.ecrit)) {
      const args = besoins[c.nom] ?? [];
      const attendu = await cli([c.nom, ...(c.arguments.length ? ['b.sqlite', '--date', JOUR] : []), ...args], dossier);
      const r = await jouer(s, c.nom, args);
      if (attendu.code !== 0) {
        expect(r.ok, `${c.nom} : ${attendu.erreur}`).toBe(false);
        continue;
      }
      jouees.push(c.nom);
      const { source: _s, ...rendu } = attendu.json();
      expect(reussi(r).rendu, c.nom).toEqual(rendu);
      expect(reussi(r).proposition).toBeUndefined();
      expect(instanceRendue(reussi(r).rendu, s), c.nom).toEqual([]);
    }
    expect(PORTEE.filter((c) => !c.ecrit && !jouees.includes(c.nom)).map((c) => c.nom)).toEqual(['attendu-non-recu', 'simuler-propositions']);
    expect(etat(s)).toBe(avant);
    expect(notifie).toBe(0);
  });

  it('3 · un patron, une composition, un budget et sa lecture se donnent par leur contenu, en texte ou en objet', async () => {
    const s = await page();
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-615-'));
    writeFileSync(join(dossier, 'b.sqlite'), s.export());
    const general = reussi(await jouer(s, 'patrons-rapport')).rendu.patterns.find((p: any) => p.id === 'general');
    const patron = { id: 'x', name: 'Essai', ...general.composition };
    writeFileSync(join(dossier, 'p.json'), JSON.stringify(patron));
    const { source: _s, ...attendu } = (await cli(['rapport', 'b.sqlite', '--date', JOUR, '--patron-fichier', 'p.json'], dossier)).json();
    expect(reussi(await jouer(s, 'rapport', ['--patron-fichier', patron])).rendu).toEqual(attendu);
    expect(reussi(await jouer(s, 'rapport', ['--patron-fichier', JSON.stringify(patron)])).rendu).toEqual(attendu);

    const composition = { ...general.composition, blocks: general.composition.blocks.slice(0, 2) };
    writeFileSync(join(dossier, 'c.json'), JSON.stringify(composition));
    const cree = (await cli(['creer-patron-rapport', 'b.sqlite', '--nom', 'Essai', '--composition', 'c.json'], dossier)).json();
    expect(reussi(await jouer(s, 'creer-patron-rapport', ['--nom', 'Essai', '--composition', composition])).rendu.pattern.composition).toEqual(cree['pattern'].composition);

    // Le budget lu, puis changé des deux côtés : la lecture dit le conflit, comme à la ligne de commande.
    const lecture = reussi(await jouer(s, 'budget')).rendu;
    const budget = structuredClone(lecture.budget);
    budget.settings.periodStartDay = 9;
    s.setSetting('principalCushion', 4242);
    writeFileSync(join(dossier, 'b.sqlite'), s.export());
    writeFileSync(join(dossier, 'budget.json'), JSON.stringify(budget));
    writeFileSync(join(dossier, 'lecture.json'), JSON.stringify(lecture));
    const applique = await cli(['appliquer-budget', 'b.sqlite', '--date', JOUR, '--budget', 'budget.json', '--lecture', 'lecture.json'], dossier);
    const propose = reussi(await jouer(s, 'appliquer-budget', ['--budget', budget, '--lecture', lecture])).rendu;
    expect(applique.code, applique.erreur).toBe(0);
    expect(propose.summary).toEqual(applique.json()['summary']);
    expect(propose.changes.map((c: any) => [c.id, c.columns])).toEqual(applique.json()['changes'].map((c: any) => [c.id, c.columns]));
    expect(propose.changes.map((c: any) => c.id)).toEqual(['periodStartDay']);
  });
});

describe('[niveau 4] #615 · proposer, puis valider', () => {
  it('6 à 9 · chaque commande qui écrit propose ce que propose la ligne de commande, n’écrit rien, et valider écrit exactement la proposition', { timeout: 120_000 }, async () => {
    const ecrivent = PORTEE.filter((c) => c.ecrit);
    expect(ecrivent.length).toBeGreaterThan(60);
    for (const c of ecrivent) {
      const dossier = mkdtempSync(join(tmpdir(), 'tirelire-615-'));
      const vierge = await LedgerStore.create({ sqlJs: SQL });
      for (const a of exampleLedger().accounts) vierge.upsert('accounts', a);
      writeFileSync(join(dossier, 'b.sqlite'), vierge.export());
      const essai = await c.ecrit!.essai(dossier);
      const i = essai.indexOf('--date');
      const jour = i < 0 ? todayISO() : essai[i + 1]!;
      const args = i < 0 ? [...essai] : essai.filter((_, k) => k !== i && k !== i + 1);
      const s = await page(new Uint8Array(readFileSync(join(dossier, 'b.sqlite'))));
      const attendu = await cli([c.nom, 'b.sqlite', ...essai], dossier);
      expect(attendu.code, `${c.nom} : ${attendu.erreur}`).toBe(0);
      const { source: _s, instance: _i, proposal: _p, budget: _b, ...json } = attendu.json();
      for (const ch of json['changes']) delete ch.hlc;

      let notifie = 0;
      s.onChange(() => notifie++);
      const avant = etat(s);
      const parLigne = lignes(s);
      const r = reussi(await jouer(s, c.nom, parContenu(args, dossier), jour));
      expect(etat(s), c.nom).toBe(avant);
      expect(notifie).toBe(0);
      const neufs = new Set<string>([...r.rendu.changes, ...json['changes']].filter((x: any) => x.change === 'created').map((x: any) => x.id as string));
      expect(normal(r.rendu, neufs), c.nom).toBe(normal(json, neufs));
      expect(instanceRendue(r, s), c.nom).toEqual([]);

      // Valider : chaque colonne proposée, et rien d'autre, sous l'identité de la page, avec une horloge neuve.
      const derniere = s.instanceState().lastHlc ?? '';
      expect(r.proposition!.valider(s), c.nom).toEqual({ ok: true });
      expect(notifie).toBe(r.rendu.changes.length ? 1 : 0);
      const attendues = new Map<string, RowState['v']>([...parLigne].map(([k, x]) => [k, x.v]));
      for (const ch of r.rendu.changes) attendues.set(`${ch.table}/${ch.id}`, { ...(attendues.get(`${ch.table}/${ch.id}`) ?? {}), ...Object.fromEntries(ch.columns.map((x: any) => [x.column, x.after])) });
      const sansNul = (v: RowState['v']) => Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null).sort());
      const ecrites = lignes(s);
      expect([...ecrites.keys()].sort(), c.nom).toEqual([...attendues.keys()].sort());
      for (const [k, v] of attendues) expect(sansNul(ecrites.get(k)!.v), `${c.nom} ${k}`).toEqual(sansNul(v));
      for (const ch of r.rendu.changes) {
        const { hlc } = ecrites.get(`${ch.table}/${ch.id}`)!;
        expect(hlc.endsWith(SITE) && hlc > derniere, c.nom).toBe(true);
      }
      expect(r.proposition!.valider(s).ok, `${c.nom}, une seconde fois`).toBe(false);
      expect(readdirSync(dossier).filter((f) => f.endsWith('.instance.json'))).toEqual([]);
    }
  });

  const ajout = (s: LedgerStore, nom: string) => jouer(s, 'ajouter-compte', ['--nom', nom]).then(reussi);

  it('8 · les données ont changé — un geste, une autre proposition, une synchronisation — : rien ne s’écrit ; l’instance seule, si', async () => {
    const s = await page();
    const a = await ajout(s, 'A');
    const b = await ajout(s, 'B');
    s.setLocal('derniere_sauvegarde', JSON.stringify({ date: JOUR, marque: 'x' }));
    expect(a.proposition!.valider(s)).toEqual({ ok: true });
    const apresA = marqueDesDonnees(s);
    expect(b.proposition!.valider(s)).toMatchObject({ ok: false, message: expect.stringContaining('nouvelle proposition') });
    expect(marqueDesDonnees(s)).toBe(apresA);

    const c = await ajout(s, 'C');
    s.setSetting('principalCushion', s.readSettings().principalCushion + 1);
    expect(c.proposition!.valider(s).ok).toBe(false);

    const autre = await LedgerStore.create({ sqlJs: SQL, bytes: s.export(), verifier: true });
    const d = await ajout(s, 'D');
    autre.setSetting('principalCushion', 77700);
    s.receive(autre.rowsNewerThan(s.getKnowledge()), { senderKnowledge: autre.getKnowledge(), learn: autre.getKnowledge(), dataset: autre.datasetId });
    expect(d.proposition!.valider(s).ok).toBe(false);
    expect(s.load().accounts.map((x) => x.name)).not.toEqual(expect.arrayContaining(['B', 'C', 'D']));
  });

  it('8 · ce qui est validé part à la prochaine synchronisation', async () => {
    const s = await page();
    const autre = await LedgerStore.create({ sqlJs: SQL, bytes: s.export(), verifier: true });
    const e = await ajout(s, 'E');
    e.proposition!.valider(s);
    const partent = s.rowsNewerThan(autre.getKnowledge());
    expect(partent.map((r) => r.v['name'])).toEqual(['E']);
    autre.receive(partent, { senderKnowledge: s.getKnowledge(), learn: s.getKnowledge(), dataset: s.datasetId });
    expect(autre.load().accounts.map((x) => x.name)).toContain('E');
  });

  it('9 · une proposition mise en JSON ne montre rien d’elle-même', async () => {
    const s = await page();
    expect(JSON.stringify((await ajout(s, 'F')).proposition)).toBe('{}');
  });

  it('11 · l’aide de la ligne de commande ne parle pas du copilote', () => {
    expect(aide()).not.toMatch(/copilote/i);
  });
});
