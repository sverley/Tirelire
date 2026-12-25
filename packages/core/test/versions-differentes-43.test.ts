/**
 * Deux instances de versions différentes (#43, D100, C8) : une version plus ancienne garde ce qu'elle ne comprend pas,
 * et une plus récente retrouve tout. Données inventées (D84).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs, { type Database, type SqlJsStatic } from 'sql.js';
import type { Automation, InstanceState, LedgerStore, RowState, StoreOptions } from '../src/index.js';
import { JEU } from './jeu-d-essai.js';
import { version, type Version } from './versions-simulees.js';

const HEURE = Date.UTC(2026, 0, 10, 8);
let SQL: SqlJsStatic;
let ancienne: Version;
let intermediaire: Version;
let recente: Version;

beforeAll(async () => {
  SQL = await initSqlJs();
  ancienne = await version('rien');
  intermediaire = await version('une partie');
  recente = await version('tout');
}, 60_000);

let t = 0;
const now = () => HEURE + 1000 * t++;
const ouvrir = (v: Version, opts: StoreOptions = {}) => v.relie({ sqlJs: SQL, now, ...opts });
const poser = (s: LedgerStore, cle: string, ligne: Record<string, unknown>) => s.upsert(cle as never, ligne as never);

const DIVISEE = 'op-divisee';
/** Ce que seule la récente comprend, partout où D100 en réserve. */
function remplir(s: LedgerStore): void {
  poser(s, 'persons', { id: 'p1', name: 'Alix' });
  poser(s, 'persons', { id: 'p2', name: 'Noé' });
  poser(s, 'accounts', { id: 'livret', name: 'Livret', kind: 'epargne', personId: 'p1', offBank: true, linkedDatasetId: '11111111-1111-4111-8111-111111111111', linkedPersonId: 'x' });
  poser(s, 'categories', { id: 'cat', name: 'Courses', nature: 'expense' });
  poser(s, 'tirelires', { id: 'tir', name: 'Vacances', placement: [], openingBalances: [], openingDate: '2026-01-01', personId: 'p2' });
  poser(s, 'splits', { id: 's1', parts: [{ personId: 'p1', weight: 1 }, { personId: 'p2', weight: 2 }], tirelireId: 'tir', activeFrom: '2026-01-01' });
  poser(s, 'automations', { id: 'auto', name: 'Règle', selection: { labelPattern: 'ACHAT' }, rank: 'm', action: { personId: 'p1', allocation: [{ categoryId: 'cat', personId: 'p1', share: { kind: 'percent', pct: 40 } }, { categoryId: 'cat', personId: 'p2', share: { kind: 'variable' } }] } });
  s.setSetting('datasetName' as never, 'Maison' as never);
  for (const id of [DIVISEE, 'op-simple']) poser(s, 'operations', { id, accountId: 'acc-principal', origin: 'imported', date: '2026-01-05', label: 'ACHAT', normalizedLabel: 'ACHAT', amount: -3000, state: 'reconciled' });
  poser(s, 'subOperations', { id: 'part-1', operationId: DIVISEE, categoryId: 'cat', share: { kind: 'fixed', amount: -1000 }, personId: 'p1' });
  poser(s, 'subOperations', { id: 'part-2', operationId: DIVISEE, share: { kind: 'variable' }, personId: 'p2' });
  poser(s, 'subOperations', { id: 'part-3', operationId: 'op-simple', categoryId: 'cat', share: { kind: 'variable' } });
}

/** Toutes les lignes, à plat, sans les vides, horloge comprise : l'état d'une instance, quelle que soit sa version. */
const etat = (s: LedgerStore) =>
  [...s.allRows()].filter((r) => r.hlc).map((r) => ({ t: r.t, id: r.id, hlc: r.hlc, v: Object.fromEntries(Object.entries(r.v).filter(([, x]) => x !== null).sort(([a], [b]) => (a < b ? -1 : 1))) })).sort((a, b) => (`${a.t} ${a.id}` < `${b.t} ${b.id}` ? -1 : 1));
const ligne = (s: LedgerStore, table: string, id: string) => [...s.allRows()].find((r) => r.t === table && r.id === id)!;
const refus = (e: unknown) => ({ name: (e as Error).name, reason: (e as { reason?: string }).reason, message: (e as Error).message });
const essayer = async (f: () => unknown): Promise<ReturnType<typeof refus> | undefined> => {
  try {
    await f();
    return undefined;
  } catch (e) {
    return refus(e);
  }
};

type Voie = (a: [LedgerStore, Version], b: [LedgerStore, Version]) => Promise<{ conflicts: unknown[] }>;
const paquet = async (de: LedgerStore, v: Version) => (await v.coeur.makeBundleFile(de)).text;
const fichier: Voie = async ([a, va], [b, vb]) => {
  const r1 = await vb.coeur.receiveBundleFile(b, await paquet(a, va));
  const r2 = await va.coeur.receiveBundleFile(a, await paquet(b, vb));
  return { conflicts: [...r1.conflicts, ...r2.conflicts] };
};
const direct: Voie = async ([a, va], [b, vb]) => {
  const [ta, tb] = va.coeur.memoryTransportPair();
  const [r1, r2] = await Promise.all([va.coeur.runSync(a, ta), vb.coeur.runSync(b, tb)]);
  return { conflicts: [...r1.conflicts, ...r2.conflicts] };
};
/** Un salon du relais : ce que chacun y dépose, l'autre le lit à son tour, trois fois, le temps des demandes. */
const relais = (salon: Array<{ id: number; message: unknown }> = []): Voie => async ([a, va], [b, vb]) => {
  const conflicts: unknown[] = [];
  const passer = (s: LedgerStore, v: Version) => {
    conflicts.push(...v.coeur.receiveDeposits(s, salon.filter((d) => d.id > v.coeur.lastDepositRead(s)) as never).conflicts);
    const m = v.coeur.nextDeposit(s);
    if (m) {
      salon.push({ id: salon.length + 1, message: structuredClone(m.message) });
      m.accepted(salon.length);
    }
  };
  for (let i = 0; i < 4; i++) (passer(a, va), passer(b, vb));
  return { conflicts };
};

describe('[niveau 4] #43 · 1, 2, 5 et 12. Ce qu’une version ne comprend pas voyage et revient', () => {
  for (const [nom, voie] of Object.entries({ direct, relais: relais(), fichier }))
    it(`1. par ${nom} : l’ancienne reçoit tout, modifie, renvoie ; la récente retrouve tout, sans conflit`, async () => {
      const r = await ouvrir(recente);
      const a = await ouvrir(ancienne);
      remplir(r);
      const avant = etat(r);
      expect((await voie([r, recente], [a, ancienne])).conflicts).toEqual([]);
      expect(etat(a)).toEqual(avant);
      // L'ancienne n'en connaît rien, et ne s'en trouve pas mal.
      expect(Object.keys(a.load())).not.toContain('persons');

      const l = a.load();
      a.upsert('accounts', { ...l.accounts.find((x) => x.id === 'livret')!, name: 'Livret A' });
      a.upsert('tirelires', { ...l.tirelires.find((x) => x.id === 'tir')!, name: 'Été' });
      const auto = l.automations[0]!;
      a.upsert('automations', { ...auto, name: 'Achats', action: { ...auto.action, allocation: auto.action.allocation!.map((x) => (x.share.kind === 'percent' ? { ...x, share: { kind: 'percent', pct: 50 } } : x)) } });
      expect((await voie([a, ancienne], [r, recente])).conflicts).toEqual([]);
      expect(etat(r)).toEqual(etat(a));

      const lu = r.load() as unknown as Record<string, Array<Record<string, unknown>>>;
      expect(lu['accounts']!.find((x) => x['id'] === 'livret')).toMatchObject({ name: 'Livret A', personId: 'p1', offBank: true, linkedDatasetId: '11111111-1111-4111-8111-111111111111', linkedPersonId: 'x' });
      expect(lu['tirelires']!.find((x) => x['id'] === 'tir')).toMatchObject({ name: 'Été', personId: 'p2' });
      expect(lu['automations']![0]).toMatchObject({ name: 'Achats', action: { personId: 'p1', allocation: [{ personId: 'p1', share: { pct: 50 } }, { personId: 'p2' }] } });
      expect(lu['persons']).toHaveLength(2);
      expect(lu['splits']![0]).toMatchObject({ parts: [{ personId: 'p1', weight: 1 }, { personId: 'p2', weight: 2 }], tirelireId: 'tir' });
      expect((r.readSettings() as unknown as Record<string, unknown>)['datasetName']).toBe('Maison');
      // Chaque écriture de l'ancienne n'a touché que ce qu'elle a changé.
      expect(etat(r).filter((x) => !avant.some((y) => y.hlc === x.hlc)).map((x) => `${x.t} ${x.id}`)).toEqual(['accounts livret', 'automations auto', 'tirelires tir']);
    });

  it('2. de la récente à l’ancienne, à l’intermédiaire, puis à la récente : rien ne se perd', async () => {
    const r = await ouvrir(recente);
    const a = await ouvrir(ancienne);
    const i = await ouvrir(intermediaire);
    const r2 = await ouvrir(recente);
    remplir(r);
    await fichier([r, recente], [a, ancienne]);
    await fichier([a, ancienne], [i, intermediaire]);
    // L'intermédiaire range à leur place les noms qu'elle connaît, et garde les autres.
    expect(i.query('SELECT name FROM persons ORDER BY id')).toEqual([{ name: 'Alix' }, { name: 'Noé' }]);
    expect(i.query("SELECT person_id, extra FROM accounts WHERE id = 'livret'")).toEqual([{ person_id: 'p1', extra: expect.stringContaining('off_bank') }]);
    expect(i.query('SELECT "table" AS t FROM extra_rows ORDER BY 1')).toEqual([{ t: 'settings' }, { t: 'splits' }]);
    await fichier([i, intermediaire], [r2, recente]);
    expect(etat(r2)).toEqual(etat(r));
    expect(r2.query('SELECT COUNT(*) AS n FROM extra_rows')).toEqual([{ n: 0 }]);
  });

  it('2. mise à jour, l’ancienne retrouve sur son propre fichier ce qu’elle gardait, et rien ne repart', async () => {
    const r = await ouvrir(recente);
    const a = await ouvrir(ancienne);
    remplir(r);
    await fichier([r, recente], [a, ancienne]);
    const instance: InstanceState = a.instanceState();
    for (const v of [intermediaire, recente]) {
      const m = await v.coeur.LedgerStore.create({ sqlJs: SQL, now, bytes: a.export(), instance });
      expect(etat(m)).toEqual(etat(a));
      expect(m.getKnowledge()).toEqual(a.getKnowledge());
      expect(m.rowsNewerThan(r.getKnowledge())).toEqual([]);
      expect(v.coeur.marqueDesDonnees(m)).toBe(ancienne.coeur.marqueDesDonnees(a));
      expect(m.gardees).toEqual([]);
      expect((m.load() as unknown as Record<string, unknown[]>)['persons']).toHaveLength(2);
    }
  });

  it('5. un paquet au format_min plus grand relève celui du fichier, qui ne baisse plus ; relayé, il fait refuser l’ancienne', async () => {
    const exigeante = await version('tout', { min: 18 });
    const e = await ouvrir(exigeante);
    const i = await ouvrir(intermediaire);
    const a = await ouvrir(ancienne);
    const r = await ouvrir(recente);
    remplir(e);
    expect(e.formatMin).toBe(18);
    expect(i.formatMin).toBe(17);
    await intermediaire.coeur.receiveBundleFile(i, await paquet(e, exigeante));
    expect(i.formatMin).toBe(18);
    await intermediaire.coeur.receiveBundleFile(i, await paquet(a, ancienne));
    expect(i.formatMin).toBe(18);
    expect(intermediaire.exportRequest(i)).toMatchObject({ version: 18, min: 18 });
    expect((await intermediaire.coeur.LedgerStore.create({ sqlJs: SQL, bytes: i.export() })).formatMin).toBe(18);
    expect((await recente.coeur.LedgerStore.create({ sqlJs: SQL, bytes: i.export(), verifier: true })).formatMin).toBe(18);

    const avant = etat(a);
    expect(await essayer(async () => ancienne.coeur.receiveBundleFile(a, await paquet(i, intermediaire)))).toMatchObject({ reason: 'recent', message: expect.stringContaining('mettez à jour Tirelire sur cet appareil') });
    expect(await essayer(() => ancienne.coeur.LedgerStore.create({ sqlJs: SQL, bytes: i.export(), verifier: true }))).toMatchObject({ reason: 'recent' });
    expect(etat(a)).toEqual(avant);
    expect(a.formatMin).toBe(17);
    await recente.coeur.receiveBundleFile(r, await paquet(i, intermediaire));
    expect(r.formatMin).toBe(18);
  });

  it('12. l’inconnu compte dans ce que l’instance sait, dans le conflit et dans « vierge »', async () => {
    const r = await ouvrir(recente);
    poser(r, 'persons', { id: 'p1', name: 'Alix' });
    const a = await ouvrir(ancienne);
    const b = await ouvrir(ancienne);
    expect(a.isBlank()).toBe(true);
    await fichier([r, recente], [a, ancienne]);
    await fichier([r, recente], [b, ancienne]);
    expect(a.isBlank()).toBe(false);
    expect(a.getKnowledge()).toEqual(r.getKnowledge());
    const r2 = await ouvrir(recente);
    await fichier([a, ancienne], [r2, recente]);
    poser(r, 'persons', { id: 'p1', name: 'Alix R.' });
    poser(r2, 'persons', { id: 'p1', name: 'Alex' });
    await ancienne.coeur.receiveBundleFile(a, await paquet(r, recente));
    const { conflicts } = await ancienne.coeur.receiveBundleFile(a, await paquet(r2, recente));
    expect(conflicts).toHaveLength(1);
    expect(ancienne.coeur.conflictName(conflicts[0]!)).toBe('Alex');
    expect(ancienne.coeur.conflictDifferences(conflicts[0]!)).toEqual({ columns: [{ column: 'name', kept: 'Alex', discarded: 'Alix R.' }] });
  });
});

describe('[niveau 4] #43 · 3, 4 et 6. Ce qui se reçoit et ce qui se refuse', () => {
  it('3. une récente lit les paquets, le fichier et l’instance d’une ancienne ; au-delà, le refus est celui d’aujourd’hui', async () => {
    const a = await ouvrir(ancienne);
    a.upsert('categories', { id: 'cat', name: 'Courses', nature: 'expense' });
    const m = await recente.coeur.LedgerStore.create({ sqlJs: SQL, now, bytes: a.export(), verifier: true, instance: a.instanceState() });
    expect(m.siteId).toBe(a.siteId);
    expect(etat(m)).toEqual(etat(a));
    const bundle = ancienne.coeur.exportBundle(a);
    const r = await ouvrir(recente);
    expect(recente.coeur.importBundle(r, bundle).applied).toBe(1);
    expect(await essayer(() => recente.coeur.importBundle(r, { ...bundle, version: 16, min: 16 }))).toMatchObject({ reason: 'ancien', message: expect.stringContaining('mettez à jour Tirelire sur l’autre appareil') });
    expect(await essayer(() => ancienne.coeur.LedgerStore.create({ sqlJs: SQL, bytes: modifie(a, (db) => db.run("UPDATE meta SET value = '16' WHERE key = 'format_version'")) }))).toMatchObject({ reason: 'ancien' });
  });

  it('3. l’instance de la ligne de commande écrite par une version plus ancienne se lit encore', async () => {
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-43-'));
    const f = join(dossier, 'essai.sqlite');
    try {
      const a = await ouvrir(ancienne);
      a.upsert('categories', { id: 'cat', name: 'Courses', nature: 'expense' });
      writeFileSync(f, a.export());
      const lancer = async (v: Version, args: string[]) => {
        const io = { cwd: dossier, texte: '', sortie: (x: string) => void (io.texte += x), erreur: (x: string) => void (io.texte += x) };
        expect(await v.executer(args, io), io.texte).toBe(0);
        return io.texte;
      };
      const ecrire = async (v: Version, args: string[]) => {
        const { proposal } = JSON.parse(await lancer(v, args)) as { proposal: string };
        return JSON.parse(await lancer(v, [...args, '--valider', proposal])) as { instance: string };
      };
      const un = await ecrire(ancienne, ['regler', f, '--jour', '5']);
      const deux = await ecrire(recente, ['regler', f, '--jour', '6']);
      expect(deux.instance).toBe(un.instance);
    } finally {
      rmSync(dossier, { recursive: true });
    }
  });

  it('4. en direct, chacun dit quel appareil mettre à jour ; rien ne s’écrit', async () => {
    const exigeante = await version('tout', { min: 19 });
    const e = await ouvrir(exigeante);
    const a = await ouvrir(ancienne);
    remplir(e);
    a.upsert('categories', { id: 'autre', name: 'Loisirs', nature: 'expense' });
    const avant = [etat(e), etat(a)];
    const [te, ta] = exigeante.coeur.memoryTransportPair();
    const [re, ra] = await Promise.all([essayer(() => exigeante.coeur.runSync(e, te)), essayer(() => ancienne.coeur.runSync(a, ta))]);
    expect(re?.message).toMatch(/mettez à jour Tirelire sur l’autre appareil/);
    expect(ra?.message).toMatch(/mettez à jour Tirelire sur cet appareil/);
    expect([etat(e), etat(a)]).toEqual(avant);
  });

  it('4. au relais, la lecture s’arrête juste avant le dépôt illisible, et reprend là après la mise à jour', async () => {
    const exigeante = await version('tout', { min: 19 });
    const [r, e, a] = [await ouvrir(recente), await ouvrir(exigeante), await ouvrir(ancienne)];
    r.upsert('categories', { id: 'un', name: 'Un', nature: 'expense' });
    remplir(e);
    const depots = [
      { id: 1, message: recente.coeur.exportBundle(r) },
      { id: 2, message: exigeante.coeur.exportBundle(e) },
    ];
    const lu = ancienne.coeur.receiveDeposits(a, depots as never);
    expect(lu).toMatchObject({ applied: 1, tooRecent: true, skipped: 0 });
    expect(ancienne.coeur.lastDepositRead(a)).toBe(1);
    const m = await exigeante.coeur.LedgerStore.create({ sqlJs: SQL, now, bytes: a.export(), instance: a.instanceState() });
    exigeante.coeur.receiveDeposits(m, depots.filter((d) => d.id > exigeante.coeur.lastDepositRead(m)) as never);
    expect((m.load() as unknown as Record<string, unknown[]>)['persons']).toHaveLength(2);
  });

  it('6. une valeur connue invalide, siteId, meta, extra_rows et une colonne extra se refusent sans rien écrire', async () => {
    const r = await ouvrir(recente);
    remplir(r);
    const bundle = recente.coeur.exportBundle(r);
    const a = await ouvrir(ancienne);
    const avant = a.export();
    const cat = bundle.rows.find((x) => x.t === 'categories')!;
    const mauvaises: Array<[string, RowState]> = [
      ['valeur invalide', { ...cat, v: { ...cat.v, nature: 'autre', inconnue: 1 } }],
      ['siteId', { t: 'settings', id: 'siteId', hlc: cat.hlc, v: { value: '"x"' } }],
      ['meta', { t: 'meta', id: 'cle', hlc: cat.hlc, v: { value: 'x' } }],
      ['extra_rows', { t: 'extra_rows', id: 'x', hlc: cat.hlc, v: { data: '{}' } }],
      ['extra', { ...cat, v: { ...cat.v, extra: '{}' } }],
      ['champ JSON connu invalide', (() => { const x = bundle.rows.find((y) => y.t === 'automations')!; return { ...x, v: { ...x.v, action: JSON.stringify({ personId: 'p1', categoryId: 3 }) } }; })()],
    ];
    for (const [nom, mauvaise] of mauvaises) {
      expect((await essayer(() => ancienne.coeur.importBundle(a, { ...bundle, rows: [...bundle.rows, mauvaise] })))?.name, nom).toBe('FormatRefused');
      expect(a.export(), nom).toEqual(avant);
    }
    expect(ancienne.coeur.importBundle(a, bundle).applied).toBe(bundle.rows.length);
  });
});

/** Le fichier d'une instance, changé par SQL. */
function modifie(s: LedgerStore, f: (db: Database) => void): Uint8Array {
  const db = new SQL.Database(s.export());
  f(db);
  const octets = db.export();
  db.close();
  return octets;
}

describe('[niveau 4] #43 · 7, 8 et 9. Le fichier qui s’ouvre', () => {
  it('7. la sauvegarde de l’ancienne se rouvre avec l’inconnu et les clés de meta ; elle ouvre aussi celle de la récente', async () => {
    const r = await ouvrir(recente);
    remplir(r);
    const octets = modifie(r, (db) => db.run("INSERT INTO meta (key, value) VALUES ('cle_a_venir', 'gardée')"));
    expect(await ancienne.coeur.verifierFichier(octets, { sqlJs: SQL })).toMatchObject({ ouvre: true, gardees: [] });
    const a = await ancienne.coeur.LedgerStore.create({ sqlJs: SQL, now, bytes: octets, verifier: true });
    expect(etat(a)).toEqual(etat(r));
    expect(a.datasetId).toBe(JEU);
    const rouvert = await ancienne.coeur.LedgerStore.create({ sqlJs: SQL, now, bytes: a.export(), verifier: true });
    expect(etat(rouvert)).toEqual(etat(r));
    expect(rouvert.query("SELECT id, data, hlc FROM extra_rows WHERE \"table\" = 'meta'")).toEqual([{ id: 'cle_a_venir', data: '{"value":"gardée"}', hlc: '' }]);
    expect(rouvert.rowsNewerThan({}).some((x) => x.t === 'meta')).toBe(false);
    // Le fichier que l'application tient, écrit par la récente, s'ouvre de même.
    expect(etat(await ancienne.coeur.LedgerStore.create({ sqlJs: SQL, now, bytes: octets }))).toEqual(etat(r));
  });

  it('8. un nom inconnu dans un fichier de sa version, hors de ce qui se garde, est refusé en le nommant', async () => {
    const a = await ouvrir(ancienne);
    a.upsert('categories', { id: 'cat', name: 'Courses', nature: 'expense' });
    a.upsert('automations', { id: 'auto', selection: { labelPattern: 'X' }, rank: 'm', action: { categoryId: 'cat' } } as Automation);
    const cas: Array<[string, (db: Database) => void]> = [
      ['persons', (db) => db.run('CREATE TABLE persons (id TEXT, name TEXT, hlc TEXT)')],
      ['person_id', (db) => db.run('ALTER TABLE accounts ADD COLUMN person_id TEXT')],
      ['datasetName', (db) => db.run("INSERT INTO settings (key, value, hlc) VALUES ('datasetName', '\"x\"', '')")],
      ['cle_a_venir', (db) => db.run("INSERT INTO meta VALUES ('cle_a_venir', 'x')")],
      ['personId', (db) => db.run(`UPDATE automations SET action = '{"categoryId":"cat","personId":"p1"}'`)],
    ];
    for (const [nom, f] of cas) {
      const verdict = await ancienne.coeur.verifierFichier(modifie(a, f), { sqlJs: SQL });
      expect(verdict.ouvre, nom).toBe(false);
      expect(JSON.stringify(verdict), nom).toContain(nom);
      // Une version plus récente refuse de même le fichier d'une plus ancienne.
      if (nom === 'cle_a_venir') expect((await recente.coeur.verifierFichier(modifie(a, f), { sqlJs: SQL })).ouvre).toBe(false);
    }
  });

  it('9. une valeur gardée au nom devenu connu, mais invalide, reste gardée ; l’ouverture et le verdict la disent', async () => {
    const r = await ouvrir(recente);
    remplir(r);
    const a = await ouvrir(ancienne);
    const bundle = recente.coeur.exportBundle(r);
    const hlc = bundle.rows[0]!.hlc;
    const rows = bundle.rows.map((x) => (x.t === 'accounts' ? { ...x, v: { ...x.v, person_id: 'absente', off_bank: 'peut-être' } } : x));
    rows.push({ t: 'persons', id: 'p9', hlc, v: { name: null } }, { t: 'settings', id: 'datasetName', hlc, v: { value: '12' } });
    ancienne.coeur.importBundle(a, { ...bundle, rows: [...new Map(rows.map((x) => [`${x.t} ${x.id}`, x])).values()] });
    const octets = a.export();
    for (const verifier of [true, false]) {
      const m = await recente.coeur.LedgerStore.create({ sqlJs: SQL, now, bytes: octets, verifier, instance: a.instanceState() });
      expect(etat(m)).toEqual(etat(a));
      const dits = m.gardees.map((g) => [g.table, g.id, g.colonne]).sort();
      expect(dits).toEqual([['accounts', 'livret', 'off_bank'], ['accounts', 'livret', 'person_id'], ['persons', 'p9', 'name'], ['settings', 'datasetName', undefined]].sort());
      // Elle ne sert pas, et reste quand la ligne se réécrit.
      const livret = m.load().accounts.find((x) => x.id === 'livret')! as unknown as Record<string, unknown>;
      expect(livret['personId']).toBeUndefined();
      expect(livret['linkedPersonId']).toBe('x');
      poser(m, 'accounts', { ...livret, name: 'Autre' });
      expect(ligne(m, 'accounts', 'livret').v).toMatchObject({ name: 'Autre', person_id: 'absente', off_bank: 'peut-être' });
      expect((await recente.coeur.LedgerStore.create({ sqlJs: SQL, bytes: m.export() })).gardees).toHaveLength(4);
    }
    const verdict = await recente.coeur.verifierFichier(octets, { sqlJs: SQL });
    expect(verdict).toMatchObject({ ouvre: true });
    expect(verdict.ouvre && verdict.gardees).toHaveLength(4);
  });
});

describe('[niveau 4] #43 · 10 et 11. Les gestes gardent l’inconnu', () => {
  async function chezLAncienne(): Promise<LedgerStore> {
    const r = await ouvrir(recente);
    remplir(r);
    const a = await ouvrir(ancienne);
    await fichier([r, recente], [a, ancienne]);
    return a;
  }

  it('10. réécrire sans rien changer n’écrit rien ; modifier, supprimer et régler gardent l’inconnu', async () => {
    const a = await chezLAncienne();
    const avant = etat(a);
    const l = a.load() as unknown as Record<string, Array<Record<string, unknown>>>;
    for (const cle of ancienne.coeur.LEDGER_KEYS) for (const x of l[cle] ?? []) if (ligne(a, ancienne.coeur.TABLES[cle]!.name, x['id'] as string).hlc) poser(a, cle, x);
    expect(etat(a)).toEqual(avant);
    a.remove('accounts', 'livret');
    expect(ligne(a, 'accounts', 'livret').v).toMatchObject({ person_id: 'p1', off_bank: 1, deleted_at: expect.any(String) });
    // Une écriture qui ne porte que les colonnes connues, celle d'une copie, garde l'inconnu aussi.
    a.writeRows([{ t: 'tirelires', id: 'tir', v: { ...Object.fromEntries(Object.entries(ligne(a, 'tirelires', 'tir').v).filter(([k]) => k !== 'person_id')), name: 'Mer' } }]);
    expect(ligne(a, 'tirelires', 'tir').v).toMatchObject({ name: 'Mer', person_id: 'p2' });
  });

  it('10. une liste JSON garde l’inconnu de ses éléments conservés, et un retiré l’emporte avec lui', async () => {
    const a = await chezLAncienne();
    const auto = a.load().automations[0]!;
    const action = () => JSON.parse(ligne(a, 'automations', 'auto').v['action'] as string) as { personId?: string; allocation?: Array<{ personId?: string; categoryId?: string }> };
    a.upsert('automations', { ...auto, action: { ...auto.action, state: 'lock' } });
    expect(action()).toMatchObject({ personId: 'p1', state: 'lock', allocation: [{ personId: 'p1' }, { personId: 'p2' }] });
    a.upsert('automations', { ...auto, action: { allocation: [{ tirelireId: 'tir', share: { kind: 'variable' } }] } });
    expect(action()).toEqual({ personId: 'p1', allocation: [{ tirelireId: 'tir', share: { kind: 'variable' } }] });
  });

  it('10. par le budget JSON', async () => {
    const a = await chezLAncienne();
    const c = ancienne.coeur;
    const p = c.importerBudgetJson(JSON.stringify(c.ecrireBudgetJson(a.load())).replace('"Vacances"', '"Mer"'), a.load());
    if (!p.ok) throw new Error(p.message);
    c.appliquerBudget(a, p.application);
    expect(ligne(a, 'tirelires', 'tir').v).toMatchObject({ name: 'Mer', person_id: 'p2' });
    expect(ligne(a, 'accounts', 'livret').v).toMatchObject({ person_id: 'p1' });
    expect(JSON.parse(ligne(a, 'automations', 'auto').v['action'] as string)).toMatchObject({ personId: 'p1' });
  });

  it('11. à la main, la ventilation ne se redécoupe pas ; catégorie, date et suppression entière restent possibles', async () => {
    const a = await chezLAncienne();
    const c = ancienne.coeur;
    const l = a.load();
    const parts = l.subOperations.filter((s) => s.operationId === DIVISEE);
    const avant = etat(a);
    const attendu = /vient d’une version plus récente de Tirelire : mettez à jour Tirelire sur cet appareil/;
    const gestes: Array<[string, () => unknown]> = [
      ['retirer une part', () => a.remove('subOperations', 'part-1')],
      ['en ajouter une', () => a.upsert('subOperations', { id: 'neuve', operationId: DIVISEE, share: { kind: 'fixed', amount: -1 } })],
      ['changer la répartition', () => a.upsert('subOperations', { ...parts.find((s) => s.id === 'part-1')!, share: { kind: 'fixed', amount: -2 } })],
      ['diviser une part', () => a.upsert('subOperations', { id: 'neuve', operationId: DIVISEE, parentId: 'part-1', share: { kind: 'variable' } })],
      ['l’éditeur', () => c.editDivision(l, DIVISEE, [{ share: { kind: 'variable' } }])],
      ['repartir de zéro', () => c.writeEcriture(a, c.resetOperation(l, DIVISEE))],
    ];
    for (const [nom, geste] of gestes) {
      expect((await essayer(geste))?.message, nom).toMatch(attendu);
      expect(etat(a), nom).toEqual(avant);
    }
    c.writeEcriture(a, c.editDivision(l, DIVISEE, parts.map((s) => ({ id: s.id, share: s.share, categoryId: 'cat', tirelireId: 'tir', date: '2026-01-06' })), { label: 'Corrigé' }));
    expect(ligne(a, 'sub_operations', 'part-1').v).toMatchObject({ person_id: 'p1', tirelire_id: 'tir', date: '2026-01-06' });
    const r = c.removeOperations(a.load(), [DIVISEE], false);
    c.writeEcriture(a, r.ecriture!);
    expect(a.load().operations.find((o) => o.id === DIVISEE)!.deletedAt).toBeDefined();
  });

  it('11. automatismes et action groupée laissent l’opération telle quelle, font le reste, et le comptent', async () => {
    const a = await chezLAncienne();
    const c = ancienne.coeur;
    const sienne = (s: LedgerStore) => etat(s).filter((x) => x.id === DIVISEE || x.v['operation_id'] === DIVISEE);
    const avant = sienne(a);
    // La règle poserait deux parts, sur les deux opérations.
    c.writeEcriture(a, c.applyAutomations(a.load()));
    expect(sienne(a)).toEqual(avant);
    expect([...a.laissees]).toEqual([DIVISEE]);
    expect(c.direLaissees(a.laissees.size)).toMatch(/^1 opération laissée telle quelle/);
    expect(a.load().subOperations.filter((s) => s.operationId === 'op-simple' && !s.deletedAt)).toHaveLength(2);
    expect(c.previewAutomations(a.load()).filter((d) => d.leftAsIs).map((d) => d.operation.id)).toEqual([DIVISEE]);
    a.laissees.clear();
    c.writeEcriture(a, c.applyBulkAction(a.load(), [DIVISEE, 'op-simple'], { tirelireId: 'tir', state: 'lock' }));
    expect(sienne(a)).toEqual(avant);
    expect([...a.laissees]).toEqual([DIVISEE]);
    expect(a.load().operations.find((o) => o.id === 'op-simple')!.state).toBe('locked');
  });

  it('11. une ventilation plus récente se reçoit ; une copie garde l’inconnu de chaque part', async () => {
    const r = await ouvrir(recente);
    remplir(r);
    const a = await ouvrir(ancienne);
    await fichier([r, recente], [a, ancienne]);
    r.remove('subOperations', 'part-1');
    await ancienne.coeur.receiveBundleFile(a, await paquet(r, recente));
    expect(a.load().subOperations.filter((s) => s.operationId === DIVISEE && !s.deletedAt)).toHaveLength(1);
    const copie = ancienne.copiedVentilation(a.load().subOperations.filter((s) => !s.deletedAt), DIVISEE, 'op-copie');
    a.upsert('operations', { ...a.load().operations.find((o) => o.id === DIVISEE)!, id: 'op-copie' });
    for (const s of copie) a.upsert('subOperations', s);
    expect(ligne(a, 'sub_operations', copie[0]!.id).v).toMatchObject({ operation_id: 'op-copie', person_id: 'p2' });
  });
});

