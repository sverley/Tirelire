// Harnais d'audit de #671, au cœur et par la ligne de commande : niveau 2, hors registre. Les trois voies,
// aux niveaux 0 et 1, sont dans apps/web/test/jeu-de-donnees-671-harnais.test.ts (I8), et les écrans dans
// apps/web/test/jeu-de-donnees-671-ecran-harnais.test.ts.
/** L'identité du jeu de données et la fin de la table des appareils (#671, #484, D100, D58) : tests du codeur retenus, complétés. */
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { cheminInstance, COMMANDES, executer } from '../bin/commandes.js';
import {
  checkBundle,
  ecrireLeProjet,
  estIdentiteDeJeu,
  exampleLedger,
  exportBundle,
  exportBundleFor,
  FILE_FORMAT,
  FORMAT_VERSION,
  importBundle,
  instanceApresRemplacement,
  LedgerStore,
  makeBundleFile,
  memoryTransportPair,
  openMessage,
  runSync,
  sealMessage,
  TABLES,
  verifierFichier,
  type InstanceState,
  type StateBundle,
  type SyncMessage,
} from '../src/index.js';
import { contenuDuPaquet, dansSonJeu, rejoint, relierLeFichier } from './jeu-d-essai.js';

const SQL = await initSqlJs();
const ID = '3f2b8c1e-7a4d-4e6b-9c05-1d2e3f4a5b6c';
const neuf = (siteId?: string, instance?: InstanceState) => LedgerStore.create({ sqlJs: SQL, ...(siteId ? { siteId } : {}), ...(instance ? { instance } : {}) });
const ouvrir = (bytes: Uint8Array, instance?: InstanceState) => LedgerStore.create({ sqlJs: SQL, bytes, verifier: true, ...(instance ? { instance } : {}) });
const categorie = (s: LedgerStore, id: string, name = id) => s.upsert('categories', { id, name, nature: 'expense' });
const lignes = (s: LedgerStore) => s.rowsNewerThan({}).sort((x, y) => (x.t + x.id < y.t + y.id ? -1 : 1));
const voyage = (b: StateBundle) => JSON.parse(JSON.stringify(b)) as StateBundle;
async function garni(siteId: string, id = `cat-${siteId}`) {
  const s = await neuf(siteId);
  categorie(s, id);
  return s;
}
/** Un fichier fabriqué hors de l'application : le format, l'identité donnée (`undefined` : aucune clé), une catégorie. */
function fabrique(identite?: string | null | number, version = FORMAT_VERSION, plus = ''): Uint8Array {
  const db = new SQL.Database();
  db.run('CREATE TABLE meta (key TEXT, value)');
  db.run('INSERT INTO meta VALUES (?, ?), (?, ?)', ['format', FILE_FORMAT, 'format_version', String(version)]);
  if (identite !== undefined) db.run('INSERT INTO meta VALUES (?, ?)', ['dataset_id', identite]);
  db.run("CREATE TABLE categories (id TEXT, name TEXT, nature TEXT); INSERT INTO categories VALUES ('c1', 'Courses', 'expense')");
  if (plus) db.run(plus);
  const b = db.export();
  db.close();
  return b;
}
const direct = async (a: LedgerStore, b: LedgerStore) => {
  const [x, y] = memoryTransportPair();
  return Promise.allSettled([runSync(a, x, { name: 'A' }), runSync(b, y, { name: 'B' })]);
};
/** Tout ce qu'un refus laisse tel quel. */
const tout = (s: LedgerStore) => ({ octets: Buffer.from(s.export()).toString('base64'), instance: s.instanceState() });
const DEUX_JEUX = /deux jeux de données différents.*Rien n’a été écrit.*enregistrez une copie.*Tout effacer.*rejoignez-le avec une invitation/;

describe('[niveau 2] #671 · 1 à 3. l’identité du jeu dans le fichier', () => {
  it('naît avec la base, différente d’une base à l’autre, et se garde : modification, réouverture, autre appareil', async () => {
    const [a, b] = [await neuf(), await neuf()];
    expect(estIdentiteDeJeu(a.datasetId) && estIdentiteDeJeu(b.datasetId)).toBe(true);
    expect(a.datasetId).not.toBe(b.datasetId);
    const id = a.datasetId;
    ecrireLeProjet(a, exampleLedger());
    const ailleurs = await ouvrir(a.export());
    expect([a.datasetId, ailleurs.datasetId, ailleurs.completion.identite, ailleurs.datasetIdDrawn]).toEqual([id, id, false, false]);
  });

  it('un fichier fabriqué qui l’omet la reçoit à l’ouverture, la garde ensuite, et la vérification l’annonce', async () => {
    for (const absente of [undefined, null, '']) {
      const octets = fabrique(absente);
      const v = await verifierFichier(octets, { sqlJs: SQL });
      expect(v.ouvre && v.completion.identite).toBe(true);
      const s = await ouvrir(octets);
      expect(estIdentiteDeJeu(s.datasetId)).toBe(true);
      const r = await ouvrir(s.export());
      expect([r.datasetId, r.completion.identite]).toEqual([s.datasetId, false]);
    }
    expect((await ouvrir(fabrique(ID))).datasetId).toBe(ID);
  });

  it('une identité qui n’est pas un UUID v4 en minuscules refuse le fichier, en nommant meta et dataset_id', async () => {
    for (const faux of ['x', ' ', ID.toUpperCase(), ID.replace('-4e6b', '-7e6b'), ID.replace('-9c05', '-1c05'), `${ID}\n`, 12]) {
      const v = await verifierFichier(fabrique(faux), { sqlJs: SQL });
      expect(v.ouvre, String(faux)).toBe(false);
      if (!v.ouvre) expect(v.message).toMatch(/table meta, ligne « dataset_id »/);
    }
    const deux = await verifierFichier(fabrique(ID, FORMAT_VERSION, `INSERT INTO meta VALUES ('dataset_id', '${ID}')`), { sqlJs: SQL });
    expect(!deux.ouvre && deux.message).toContain('se répète');
  });
});

describe('[niveau 2] #671 · 5 à 9. ce qui voyage', () => {
  it('chaque paquet et chaque message porte l’identité, sous l’enveloppe ; sans identité lisible, il est refusé comme illisible', async () => {
    const [a, b] = [await garni('a'), await neuf('b')];
    const paquet = voyage(exportBundle(a));
    expect(paquet.dataset).toBe(a.datasetId);
    const avant = tout(b);
    for (const dataset of [undefined, null, '', 'x', a.datasetId.toUpperCase()]) expect(() => importBundle(b, { ...paquet, dataset } as never)).toThrow(/illisible/);
    expect(tout(b)).toEqual(avant);
    dansSonJeu(a);
    rejoint(a, b);
    const [x, y] = memoryTransportPair();
    const vus: unknown[] = [];
    const lu = async (m: unknown) => vus.push(((await openMessage(a, m)) as SyncMessage).dataset);
    await Promise.all([runSync(a, { ...x, send: async (m) => (await lu(m), x.send(m)) }), runSync(b, y)]);
    expect(vus.length).toBe(3); // la demande, les lignes, la fin
    expect(new Set(vus)).toEqual(new Set([a.datasetId]));
  });

  it('une instance garnie refuse par fichier le paquet d’une instance vierge d’un autre jeu', async () => {
    const [g, vierge] = [await garni('g'), await neuf()];
    const avant = tout(g);
    expect(() => importBundle(g, voyage(exportBundle(vierge)))).toThrow(DEUX_JEUX);
    expect(tout(g)).toEqual(avant);
  });

  it('tout supprimé ligne par ligne, une instance n’est pas vierge ; repartie de zéro, elle l’est', async () => {
    const a = await garni('a');
    a.remove('categories', 'cat-a');
    expect(a.isBlank()).toBe(false);
    expect((await neuf(undefined, instanceApresRemplacement(a.instanceState()))).isBlank()).toBe(true);
  });

  it('un paquet refusé pour une ligne illisible laisse une instance sans données telle quelle ; l’autre l’apprend en direct', async () => {
    const a = dansSonJeu(await garni('a'));
    const v = rejoint(a, await neuf('v'));
    const avant = tout(v);
    const p = voyage(exportBundle(a));
    expect(() => importBundle(v, { ...p, rows: [...p.rows, { ...p.rows[0]!, t: 'inconnue' }] })).toThrow(/illisible/);
    expect(() => importBundle(v, { ...p, version: FORMAT_VERSION - 1 })).toThrow(/version antérieure/);
    expect(tout(v)).toEqual(avant);
    const [x, y] = memoryTransportPair();
    const altere = (m: SyncMessage) => (m.type === 'lignes' ? { ...m, rows: [{ ...m.rows[0]!, t: 'inconnue' }] } : m);
    const abime = { ...x, send: async (e: Parameters<typeof x.send>[0]) => x.send(await sealMessage(a, altere((await openMessage(a, e)) as SyncMessage))) };
    const rendus = await Promise.allSettled([runSync(a, abime), runSync(v, y)]);
    expect(rendus.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(tout(v)).toEqual(avant);
    // De v, a n'a pu entendre que ce qu'il sait : rien, et surtout pas les lignes refusées.
    expect(a.listPeers().flatMap((p) => Object.keys(p.knowledge))).toEqual([]);
  });

  it('un paquet partiel, qui suppose connu ce qu’elle n’a pas, se refuse : l’instance reste telle quelle, et reçoit tout ensuite', async () => {
    const a = dansSonJeu(await garni('a'));
    const v = rejoint(a, await neuf('v'));
    const vu = a.getKnowledge();
    categorie(a, 'apres');
    const avant = tout(v);
    expect(() => importBundle(v, voyage(exportBundle(a, vu)))).toThrow(/suppose connues des données.*Rien n’a été écrit.*paquet de toutes les données/);
    expect(tout(v)).toEqual(avant);
    // Un autre jeu ne se mélange pas à elle pour autant : les deux refusent.
    const autre = dansSonJeu(await garni('b'));
    expect((await direct(autre, v)).map((r) => r.status)).toEqual(['rejected', 'rejected']);
    await direct(v, a);
    expect(lignes(v)).toEqual(lignes(a));
  });

  it('une instance qui a tout effacé retrouve, en rejoignant le jeu, les lignes qu’elle y avait écrites', async () => {
    const a = dansSonJeu(await garni('a'));
    const b = rejoint(a, await neuf('b'));
    await direct(a, b);
    const vide = await neuf(undefined, instanceApresRemplacement(a.instanceState()));
    expect(vide.datasetId).not.toBe(b.datasetId);
    rejoint(b, vide);
    await direct(vide, b);
    expect([vide.datasetId, lignes(vide)]).toEqual([b.datasetId, lignes(b)]);
  });
});

describe('[niveau 2] #671 · 10. un jeu remplacé ne laisse rien de l’ancien dans les échanges', () => {
  it('un autre jeu oublie pairs, curseurs et dépôts ; le même jeu, restauré, garde ses pairs et redépose tout', async () => {
    const a = dansSonJeu(await garni('a'));
    const b = rejoint(a, await neuf('b'));
    await direct(a, b);
    a.setLocal('relay_pushed', JSON.stringify(a.getKnowledge()));
    a.setLocal('relay_pulled_after', '7');
    a.setLocal('derniere_synchronisation', 'x');
    const etat = a.instanceState();
    const autre = await garni('c');
    // Même sans la règle du remplacement : l'état d'un jeu ne s'applique pas à un autre.
    for (const instance of [etat, instanceApresRemplacement(etat)]) {
      const s = await ouvrir(autre.export(), instance);
      expect(s.instanceState()).toMatchObject({ siteId: instance.siteId, dataset: autre.datasetId, peers: {}, knowledge: autre.getKnowledge(), local: { derniere_synchronisation: 'x' } });
      expect(Object.keys(s.instanceState().local!)).toEqual(['derniere_synchronisation']);
    }
    const restaure = await ouvrir(a.export(), instanceApresRemplacement(etat));
    expect([restaure.siteId === 'a', restaure.listPeers().map((p) => p.site), restaure.getLocal('relay_pushed'), restaure.getLocal('relay_pulled_after')]).toEqual([false, ['b'], undefined, undefined]);
    // Un jeu rejoint.
    const v = await neuf('v');
    v.setLocal('relay_pushed', '{"v":"z"}');
    v.setLocal('relay_pulled_after', '3');
    rejoint(a, v);
    expect([v.getLocal('relay_pushed'), v.getLocal('relay_pulled_after')]).toEqual([undefined, undefined]);
  });
});

describe('[niveau 2] #671 · 11 et 15. la table des appareils et la version 11', () => {
  it('aucune table devices dans un fichier neuf ; un fichier qui la porte est refusé en la nommant', async () => {
    const s = await neuf();
    expect(s.query(`SELECT name FROM sqlite_master WHERE name = 'devices'`)).toEqual([]);
    expect(Object.values(TABLES).map((t) => t.name)).not.toContain('devices');
    const v = await verifierFichier(fabrique(ID, FORMAT_VERSION, 'CREATE TABLE devices (id TEXT, name TEXT)'), { sqlJs: SQL });
    expect(!v.ouvre && v.message).toContain('« devices » n’est pas du format');
    const a = await garni('a');
    const b = rejoint(a, await neuf('b'));
    const p = voyage(exportBundle(a));
    expect(() => importBundle(b, { ...p, rows: [{ t: 'devices', id: 'x', hlc: p.rows[0]!.hlc, v: { name: 'x' } }] })).toThrow(/devices/);
  });

  it('un fichier et un message de la version 11 sont refusés en le disant', async () => {
    const v = await verifierFichier(fabrique(undefined, 11), { sqlJs: SQL });
    expect(!v.ouvre && [v.reason, v.message]).toEqual(['ancien', expect.stringContaining('version antérieure')]);
    const p = voyage(exportBundle(await garni('a')));
    expect(() => checkBundle({ ...p, version: 11 })).toThrow(`version antérieure de Tirelire (format 11, ici ${FORMAT_VERSION})`);
  });
});

async function jouer(args: string[], cwd: string) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd, sortie: (x) => (sortie += x + '\n'), erreur: (x) => (erreur += x + '\n') });
  return { code, sortie, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
}
async function valider(args: string[], cwd: string) {
  const p = await jouer(args, cwd);
  expect(p.code, p.erreur).toBe(0);
  const e = await jouer([...args, '--valider', p.json()['proposal']], cwd);
  expect(e.code, e.erreur).toBe(0);
  return { p: p.json(), e: e.json() };
}
const dossier = () => mkdtempSync(join(tmpdir(), 'tirelire-671-'));
const contenu = (d: string) => Object.fromEntries(readdirSync(d).sort().map((f) => [f, readFileSync(join(d, f)).toString('base64')]));
const lire = (chemin: string) => ouvrir(new Uint8Array(readFileSync(chemin)));

describe('[niveau 2] #671 · la ligne de commande', () => {
  it('3 et 4. un fichier sans identité : annoncée, donnée par la première écriture validée ; faire-paquet le refuse', async () => {
    const d = dossier();
    const f = join(d, 'budget.sqlite');
    writeFileSync(f, fabrique());
    const avant = contenu(d);
    expect((await jouer(['verifier-fichier', f], d)).sortie).toContain('identité du jeu de données absente');
    const refus = await jouer(['faire-paquet', f], d);
    expect([refus.code, refus.erreur]).toEqual([1, expect.stringMatching(/ne porte pas l’identité.*chaque paquet en porterait une différente.*Écrivez d’abord/)]);
    expect((await jouer(['regler', f, '--jour', '5'], d)).code).toBe(0);
    expect(contenu(d)).toEqual(avant);
    await valider(['regler', f, '--jour', '5'], d);
    const id = (await lire(f)).datasetId;
    expect((await jouer(['verifier-fichier', f], d)).sortie).toContain('Rien à compléter');
    await valider(['regler', f, '--jour', '6'], d);
    await relierLeFichier(f);
    const p = await contenuDuPaquet(readFileSync((await jouer(['faire-paquet', f], d)).json()['bundle'], 'utf8'));
    expect([(await lire(f)).datasetId, p.dataset]).toEqual([id, id]);
  });

  it('6 et 7. recevoir-paquet refuse un autre jeu, code 1 ; un fichier vierge le reçoit une fois relié', async () => {
    const d = dossier();
    const f = join(d, 'budget.sqlite');
    const a = dansSonJeu(await garni('a'));
    const paquet = async (s: LedgerStore) => (await makeBundleFile(s, undefined, 'Téléphone')).text;
    writeFileSync(join(d, 'p.json'), await paquet(a));
    await valider(['remplacer-donnees', f, '--par-rien'], d);
    await relierLeFichier(f, a.datasetId);
    await valider(['recevoir-paquet', f, '--paquet', 'p.json'], d);
    expect((await lire(f)).datasetId).toBe(a.datasetId);
    expect(lignes(await lire(f))).toEqual(lignes(a));

    writeFileSync(join(d, 'autre.json'), await paquet(dansSonJeu(await garni('b'))));
    const avant = contenu(d);
    const r = await jouer(['recevoir-paquet', f, '--paquet', 'autre.json'], d);
    expect([r.code, r.erreur]).toEqual([1, expect.stringMatching(DEUX_JEUX)]);
    expect(contenu(d)).toEqual(avant);
  });

  it('14. appareil nomme l’instance à côté du fichier, sans validation ; le nom reste quand le fichier change ; --personne n’existe plus', async () => {
    const d = dossier();
    const f = join(d, 'budget.sqlite');
    const a = await garni('a');
    writeFileSync(f, a.export());
    const avant = readFileSync(f);
    const r = await jouer(['appareil', f, '--nom', ' Session '], d);
    expect([r.code, r.json()['name'], r.json()['written']]).toEqual([0, 'Session', undefined]);
    expect(readFileSync(f).equals(avant)).toBe(true);
    expect(JSON.parse(readFileSync(cheminInstance(f), 'utf8')).instance.siteId).toBe(r.json()['instance']);
    const nom = async () => {
      await relierLeFichier(f);
      return (await contenuDuPaquet(readFileSync((await jouer(['faire-paquet', f], d)).json()['bundle'], 'utf8'))).name;
    };
    expect(await nom()).toBe('Session');
    writeFileSync(f, (await garni('b')).export());
    expect(await nom()).toBe('Session');
    await jouer(['appareil', f, '--nom', ''], d);
    expect(await nom()).toBeUndefined();
    for (const args of [['--nom', 'X', '--personne', 'Alex'], [], ['--nom', 'X', '--valider', 'y']]) expect((await jouer(['appareil', f, ...args], d)).code).toBe(2);
    expect(COMMANDES.find((c) => c.nom === 'appareil')!.ecrit).toBeUndefined();
  });

  it('1 et 2. remplacer les données : par rien ou par l’exemple, un jeu neuf ; par un fichier, le sien ; une écriture garde le sien', async () => {
    const d = dossier();
    const f = join(d, 'budget.sqlite');
    const vus = new Set<string>();
    for (const par of ['--par-rien', '--par-exemple', '--par-rien']) {
      await valider(['remplacer-donnees', f, par], d);
      vus.add((await lire(f)).datasetId);
    }
    expect(vus.size).toBe(3);
    const a = await garni('a');
    writeFileSync(join(d, 'a.sqlite'), a.export());
    await valider(['remplacer-donnees', f, '--par-fichier', 'a.sqlite'], d);
    await valider(['regler', f, '--jour', '9'], d);
    expect((await lire(f)).datasetId).toBe(a.datasetId);
    const budget = COMMANDES.find((c) => c.nom === 'appliquer-budget')!;
    await valider(['appliquer-budget', f, ...(await budget.ecrit!.essai(d))], d);
    expect((await lire(f)).datasetId).toBe(a.datasetId);
  });
});
