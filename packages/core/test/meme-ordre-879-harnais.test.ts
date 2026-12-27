/**
 * Harnais d'audit de #879 : le même ordre partout. Des fichiers qui portent les mêmes lignes, arrivées dans des ordres
 * différents, se lisent pareil par la ligne de commande, que les écrans partagent (D89), et les calculs rendent ce
 * qu'ils rendaient sur l'ordre du fichier. Données inventées (D84).
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { afterAll, describe, expect, it } from 'vitest';
import {
  alive,
  automationsByRank,
  computePlan,
  exampleLedger,
  indexLedger,
  accountBalance,
  addDays,
  MAIN_ACCOUNT_ID,
  LEDGER_KEYS,
  LedgerStore,
  occurrenceProposals,
  operationListOrder,
  operationKey,
  normalizeLabel,
  readRealProposals,
  tirelireBalance,
  uuidv7,
  type Ledger,
  type Need,
  type PlannedFlow,
  type RowState,
} from '../src/index.js';
import { flowVersionKey, needVersionKey } from '../src/ids.js';
import { newVersion } from '../src/version-besoin.js';
import { closeFlow, newFlowVersionId } from '../src/version-flux.js';
import { executer } from '../bin/commandes.js';
import { bancInvente, GRAINE, ledgerDuBanc } from './banc-invente.js';

const SQL = await initSqlJs();
const JEU = '3f2b8c1e-7a4d-4e6b-9c05-1d2e3f4a5b6c';
const dossier = mkdtempSync(join(tmpdir(), 'ordre-879-'));
afterAll(() => rmSync(dossier, { recursive: true, force: true }));
const at = (i: number) => uuidv7(1_800_000_000_000 + i);

/** Un mélange semé, toujours le même. */
function melange<T>(xs: T[], graine: number): T[] {
  let a = graine;
  const rang = xs.map((x) => ({ x, r: (a = (a * 48271) % 2147483647) }));
  return rang.sort((p, q) => p.r - q.r).map((p) => p.x);
}

async function ecrit(ledger: Ledger): Promise<LedgerStore> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'origine' });
  for (const [k, v] of Object.entries(ledger.settings)) if (k !== 'siteId') store.setSetting(k as never, v as never);
  for (const key of LEDGER_KEYS) for (const row of ledger[key] as never[]) store.upsert(key, row);
  return store;
}

/** Une instance qui a reçu les lignes de `source` dans l'ordre que rend `ranger` ; les parts d'une opération arrivent ensemble. */
async function recu(source: LedgerStore, ranger: <T>(xs: T[]) => T[]): Promise<LedgerStore> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'autre' });
  const lignes = [...source.allRows()].filter((r) => r.hlc);
  const parts = lignes.filter((r) => r.t === 'sub_operations');
  const parOperation = new Map<string, RowState[]>();
  for (const p of parts) {
    const { operationId } = source.load().subOperations.find((s) => s.id === p.id)!;
    parOperation.set(operationId, [...(parOperation.get(operationId) ?? []), p]);
  }
  const rows: RowState[] = [...ranger(lignes.filter((r) => r.t !== 'sub_operations')), ...ranger([...parOperation.values()]).flat()];
  store.receive(rows, { senderKnowledge: source.getKnowledge() });
  return store;
}

async function lectures(store: LedgerStore, date: string): Promise<Record<string, unknown>> {
  const fichier = join(dossier, 'lu.sqlite');
  writeFileSync(fichier, store.export());
  const avant = readFileSync(fichier);
  const out: Record<string, unknown> = {};
  const commandes = [['soldes'], ['plan'], ['alertes'], ['operations'], ['operations', '--filtre', 'all'], ['saisies'], ['comptes'], ['flux-prevus'], ['tirelires'], ['categories'], ['bilan'], ['rapport'], ['series-reperees'], ['automatismes-proposes']];
  for (const args of commandes) {
    let sortie = '';
    let erreur = '';
    const code = await executer([args[0]!, 'lu.sqlite', '--date', date, ...args.slice(1)], { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
    expect(code, `${args.join(' ')} : ${erreur}`).toBe(0);
    out[args.join(' ')] = JSON.parse(sortie);
  }
  expect(readFileSync(fichier).equals(avant), 'lire n’écrit rien').toBe(true);
  return out;
}

/** Une valeur dont les listes ne disent plus leur ordre. */
const sansOrdre = (v: unknown): unknown =>
  v instanceof Map
    ? sansOrdre([...v])
    : Array.isArray(v)
      ? v.map(sansOrdre).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
      : v && typeof v === 'object'
        ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sansOrdre(x)]))
        : v;

/** L'exemple, avec des lignes de même rang : opérations et saisies jumelles, tirelires, comptes, flux, automatismes. */
function exempleEgalites(): Ledger {
  const l = exampleLedger();
  for (const label of ['PRLV ZEBRE', 'PRLV ÉCOLE', 'PRLV EPICERIE', 'PRLV ALPHA'])
    l.operations.push({ id: operationKey('acc-principal', '2026-09-03', -2500, normalizeLabel(label), 0), accountId: 'acc-principal', origin: 'imported', date: '2026-09-03', label, normalizedLabel: normalizeLabel(label), amount: -2500, state: 'untreated' });
  for (const [i, nom] of ['Zèbres', 'Abeilles', 'Écureuils'].entries()) {
    const at = 1_800_000_000_000 + i;
    const id = uuidv7(at);
    l.tirelires.push({ ...structuredClone(l.tirelires[0]!), id, name: nom });
    l.needs.push({ id: uuidv7(at), tirelireId: id, kind: 'recurring', priority: 3, monthlyAmount: 1000 } as never);
    l.accounts.push({ ...structuredClone(l.accounts.find((a) => a.kind !== 'principal')!), id: uuidv7(at), name: nom });
    l.plannedFlows.push({ ...structuredClone(l.plannedFlows.find((f) => f.kind === 'fixedCharge')!), id: uuidv7(at), name: nom });
    l.automations.push({ id: uuidv7(at), name: nom, selection: { labelPattern: nom }, action: { state: 'lock' }, rank: 'm' } as never);
    l.operations.push({ id: uuidv7(at), accountId: 'acc-principal', origin: 'manual', date: '2026-09-02', label: nom, normalizedLabel: normalizeLabel(nom), amount: -1000, state: 'locked' });
  }
  return l;
}

/** Le banc (#515) : son budget et son historique, les opérations de `ledgerDuBanc` classées une sur deux. */
function banc(): Ledger {
  const l = ledgerDuBanc();
  const rangs = new Map<string, number>();
  for (const [i, o] of bancInvente(GRAINE).attendus.entries()) {
    const lu = normalizeLabel(o.label);
    const cle = ['acc-principal', o.date, o.amount, lu].join('|');
    const rang = rangs.get(cle) ?? 0;
    rangs.set(cle, rang + 1);
    const id = operationKey('acc-principal', o.date, o.amount, lu, rang);
    const categoryId = i % 2 ? l.categories.find((c) => c.id === o.categorie || c.name === o.categorie)?.id : undefined;
    l.operations.push({ id, accountId: 'acc-principal', origin: 'imported', date: o.date, label: o.label, normalizedLabel: lu, amount: o.amount, state: categoryId ? 'locked' : 'untreated' });
    if (categoryId) l.subOperations.push({ id: `part-${id}`, operationId: id, share: { kind: 'variable' }, categoryId });
  }
  return l;
}

const calculs = (l: Ledger, today: string) => {
  const idx = indexLedger(l);
  return sansOrdre({
    comptes: alive(l.accounts).map((a) => [a.id, accountBalance(a, l, today)]),
    tirelires: alive(l.tirelires).map((t) => [t.id, tirelireBalance(t, idx, today)]),
    plan: computePlan(l, today, today),
    propositions: readRealProposals(l, today),
    rapprochements: occurrenceProposals(l),
  });
};

describe('#879 · deux fichiers aux mêmes lignes', () => {
  it('[niveau 2] montrent les mêmes listes dans le même ordre, et lire n’écrit rien (points 1 et 6)', { timeout: 240_000 }, async () => {
    const date = '2026-09-06';
    const origine = await ecrit(exempleEgalites());
    const attendu = await lectures(origine, date);
    for (const ranger of [<T>(xs: T[]) => [...xs].reverse(), <T>(xs: T[]) => melange(xs, 879)]) {
      const autre = await recu(origine, ranger);
      const lu = await lectures(autre, date);
      for (const [commande, rendu] of Object.entries(attendu)) expect(lu[commande], commande).toEqual(rendu);
    }
  });
});

describe.each([
  { nom: 'l’exemple et des lignes de même rang', ledger: exempleEgalites, date: '2026-09-06' },
  { nom: 'le banc', ledger: banc, date: '2029-03-20' },
])('#879 · $nom', ({ ledger, date }) => {
  it('[niveau 1] les calculs rendent les mêmes montants sur les mêmes lignes que dans l’ordre du fichier (point 5)', { timeout: 240_000 }, async () => {
    const origine = ledger();
    const store = await ecrit(origine);
    const lu = store.load();
    const duFichier: Ledger = { ...lu };
    for (const key of LEDGER_KEYS) {
      const rang = new Map(origine[key].map((x, i) => [x.id, i]));
      expect(lu[key].map((x) => x.id).sort(), key).toEqual([...rang.keys()].sort());
      (duFichier[key] as unknown[]) = [...lu[key]].sort((a, b) => (rang.get(a.id) ?? -1) - (rang.get(b.id) ?? -1));
    }
    expect(calculs(lu, date)).toEqual(calculs(duFichier, date));
  });
});

describe('#879 · l’ordre des lignes', () => {
  it('[niveau 3] sans rang : l’instant de l’identifiant, celles qui n’en portent pas d’abord, puis le nom en français, puis l’identifiant (point 3)', async () => {
    const store = await LedgerStore.create({ sqlJs: SQL });
    const modele = exampleLedger().tirelires[0]!;
    const tard = uuidv7(1_800_000_000_002);
    const memeInstant = [uuidv7(1_800_000_000_001), uuidv7(1_800_000_000_001)];
    const lignes: Array<[string, string]> = [[tard, 'Abri'], [memeInstant[0]!, 'Zoo'], [memeInstant[1]!, 'École'], ['t-2', 'Même'], ['t-1', 'Même'], ['t-3', 'Zèbre'], ['t-4', 'Épargne'], ['t-5', 'Fête']];
    for (const [id, name] of lignes) store.upsert('tirelires', { ...modele, id, name });
    expect(store.load().tirelires.map((t) => t.id)).toEqual(['t-4', 't-5', 't-1', 't-2', 't-3', memeInstant[1], memeInstant[0], tard]);
  });

  it('[niveau 3] sur un seul appareil, l’ordre de création tient, une nouvelle vient à la fin, et renommer ne déplace pas (point 4)', async () => {
    const store = await LedgerStore.create({ sqlJs: SQL });
    const modele = exampleLedger().tirelires[0]!;
    const noms = ['Vacances', 'Alimentation', 'Maison'];
    const ids = noms.map((_, i) => uuidv7(1_800_000_000_000 + i));
    for (const [i, name] of noms.entries()) store.upsert('tirelires', { ...modele, id: ids[i]!, name });
    store.upsert('tirelires', { ...modele, id: ids[0]!, name: 'Zone' });
    expect(store.load().tirelires.map((t) => t.name)).toEqual(['Zone', 'Alimentation', 'Maison']);
    store.upsert('tirelires', { ...modele, id: uuidv7(1_800_000_000_009), name: 'Abeilles' });
    expect(store.load().tirelires.at(-1)!.name).toBe('Abeilles');
  });

  it('[niveau 3] les rangs qui existent passent avant : le compte principal d’abord, le rang des automatismes, la date et le montant des opérations, puis le libellé en français (point 2)', async () => {
    const l = exempleEgalites();
    l.accounts.push({ ...structuredClone(l.accounts.find((a) => a.kind !== 'principal')!), id: 'a-0', name: 'Abc' });
    const store = await ecrit(l);
    const lu = store.load();
    expect(lu.accounts.slice(0, 2).map((a) => a.id)).toEqual([MAIN_ACCOUNT_ID, 'a-0']);
    const rangs = automationsByRank(lu).map((a) => a.rank + a.id);
    expect(rangs).toEqual([...rangs].sort().reverse());
    const { operations } = (await lectures(store, '2026-09-06'))['operations --filtre all'] as { operations: Array<{ date: string; amount: number; label: string }> };
    expect(operations.length).toBeGreaterThan(7);
    expect(operations).toEqual([...operations].sort(operationListOrder));
    expect(operations.filter((o) => o.date === '2026-09-03' && o.amount === -2500).map((o) => o.label)).toEqual(['PRLV ALPHA', 'PRLV ÉCOLE', 'PRLV EPICERIE', 'PRLV ZEBRE']);
  });
});

describe('#879 · une ligne corrigée garde sa place (point 3)', () => {
  const FLUX = exampleLedger().plannedFlows.find((f) => f.kind === 'fixedCharge')!;
  const mensuel = (jour: string) => ({ interval: 1, unit: 'month' as const, anchorDate: `2026-01-${jour}` });
  const flux = (id: string, name: string): PlannedFlow => {
    const { activeFrom: _debut, activeTo: _fin, ...reste } = structuredClone(FLUX);
    return { ...reste, id, name, periodicity: mensuel('05') };
  };
  const besoin = (id: string, name: string): Need => ({ id, tirelireId: 't-879', kind: 'recurring', name, amount: 1000, priority: 3 });
  /** Trois lignes, celle du milieu à corriger : créées à la main, ou sans instant et rangées par leur nom. */
  const DEPARTS = [
    { depart: 'créées à la main', ids: [at(1), at(2), at(3)] },
    { depart: 'sans instant', ids: ['x-3', 'x-2', 'x-1'] },
  ];
  /** La correction à partir de `from`, comme l'écran l'écrit. */
  const corrigerFlux = (l: Ledger, id: string, from: string, change: Partial<PlannedFlow>) => {
    const f = l.plannedFlows.find((x) => x.id === id)!;
    const suite = { ...f, id: newFlowVersionId(l, id, from), activeFrom: from, ...change };
    return { rows: [closeFlow(f, addDays(from, -1)), suite], id: suite.id };
  };
  const corrigerBesoin = (l: Ledger, id: string, from: string, change: Partial<Need>) => {
    const rows = newVersion(l, l.needs.find((x) => x.id === id)!, from, change);
    return { rows, id: rows[1]!.id };
  };
  const TABLES = [
    { table: 'plannedFlows' as const, ligne: flux, corriger: corrigerFlux, change: { amount: -2000, periodicity: { ...mensuel('05'), anchorDate: '2026-07-31' } } },
    { table: 'needs' as const, ligne: besoin, corriger: corrigerBesoin, change: { amount: 2000 } },
  ];

  describe.each(TABLES)('$table', ({ table, ligne, corriger, change }) => {
    it.each(DEPARTS)('[niveau 3] entre deux voisines $depart : corrigée, corrigée de nouveau et renommée, puis la ligne remplacée supprimée, et pareil sur l’autre appareil', async ({ ids }) => {
      const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'origine' });
      const [a, b, c] = ids as [string, string, string];
      for (const [i, id] of ids.entries()) store.upsert(table, ligne(id, ['Abri', 'Loyer', 'Zoo'][i]!) as never);
      const lus = async () => {
        const ordre = store.load()[table].map((x) => x.id);
        for (const ranger of [<T>(xs: T[]) => [...xs].reverse(), <T>(xs: T[]) => melange(xs, 879)]) expect((await recu(store, ranger)).load()[table].map((x) => x.id)).toEqual(ordre);
        return ordre;
      };
      const ecrire = (id: string, from: string, change: object) => {
        const w = corriger(store.load(), id, from, change);
        for (const row of w.rows) store.upsert(table, row as never);
        return w.id;
      };
      const v1 = ecrire(b, '2026-07-01', change);
      expect(await lus()).toEqual([a, b, v1, c]);
      // Un mois plus tard : la version du flux n'a eu qu'une occurrence, à sa clôture, qui déplace son ouverture (`closeFlow`).
      const v2 = ecrire(v1, '2026-08-01', { name: 'Zzz' });
      expect(await lus()).toEqual([a, b, v1, v2, c]);
      store.remove(table, b);
      store.remove(table, v1);
      expect(await lus()).toEqual([a, b, v1, v2, c]);
      expect(alive(store.load()[table] as Array<{ id: string; deletedAt?: string }>).map((x) => x.id)).toEqual([a, v2, c]);
    });

    it('[niveau 3] deux versions du même jour prennent chacune leur rang, et une version sans ligne remplacée suit la règle générale', async () => {
      const store = await LedgerStore.create({ sqlJs: SQL });
      const [a, b, c] = DEPARTS[0]!.ids as [string, string, string];
      for (const [i, id] of [a, b, c].entries()) store.upsert(table, ligne(id, 'Loyer' + i) as never);
      const cle = table === 'needs' ? needVersionKey : flowVersionKey;
      const jumelles = [cle(b, '2026-07-01', 0), cle(b, '2026-07-01', 1)];
      const seule = cle('absente', '2026-07-01', 0);
      for (const id of [...jumelles, seule]) store.upsert(table, { ...ligne(id, 'Suite'), activeFrom: '2026-07-01' } as never);
      expect(store.load()[table].map((x) => x.id)).toEqual([seule, a, b, ...[...jumelles].sort(), c]);
    });
  });

  it('[niveau 3] les parts d’une ventilation modifiée hors ligne des deux côtés se lisent dans le même ordre après l’échange', async () => {
    const op = at(5);
    const a = await LedgerStore.create({ sqlJs: SQL, siteId: 'a' });
    a.upsert('operations', { id: op, accountId: MAIN_ACCOUNT_ID, origin: 'manual', date: '2026-09-02', label: 'Marché', normalizedLabel: 'MARCHE', amount: -3000, state: 'locked' });
    const ventiler = (s: LedgerStore, ids: string[]) => {
      for (const x of s.load().subOperations) s.remove('subOperations', x.id);
      for (const id of ids) s.upsert('subOperations', { id, operationId: op, share: { kind: 'variable' } } as never);
    };
    ventiler(a, ['p-3', 'p-1']);
    const b = await recu(a, (xs) => xs);
    ventiler(a, ['p-9', 'p-2']);
    ventiler(b, ['p-8', 'p-4', 'p-6']);
    const echange = (de: LedgerStore, vers: LedgerStore) => vers.receive([...de.allRows()].filter((r) => r.hlc), { senderKnowledge: de.getKnowledge() });
    for (let i = 0; i < 2; i++) {
      echange(a, b);
      echange(b, a);
    }
    const parts = (s: LedgerStore) => alive(s.load().subOperations).map((x) => x.id);
    expect(parts(a)).toEqual(parts(b));
    expect(parts(a)).toEqual(['p-8', 'p-4', 'p-6']);
  });
});

it('[niveau 3] #879 · 3 — au détail du Bilan, un besoin corrigé garde sa place à priorité égale, et la priorité passe avant', async () => {
  const store = await LedgerStore.create({ sqlJs: SQL });
  const { settings, accounts, tirelires } = exampleLedger();
  for (const [k, v] of Object.entries(settings)) if (k !== 'siteId') store.setSetting(k as never, v as never);
  for (const a of accounts) store.upsert('accounts', a);
  const { placement: _p, ...modele } = tirelires[0]!;
  const id = at(0);
  store.upsert('tirelires', { ...modele, placement: [], id, name: 'Foyer', openingDate: '2026-01-01' });
  const besoins = ['Abri', 'Loyer', 'Zoo', 'Urgent'].map((name, i): Need => ({ id: at(i + 1), tirelireId: id, kind: 'recurring', name, amount: 1000, priority: name === 'Urgent' ? 1 : 3 }));
  for (const n of besoins) store.upsert('needs', n);
  for (const n of newVersion(store.load(), besoins[1]!, '2026-07-01', { amount: 2000 })) store.upsert('needs', n);
  writeFileSync(join(dossier, 'bilan.sqlite'), store.export());
  let sortie = '';
  expect(await executer(['bilan', 'bilan.sqlite', '--date', '2026-09-06'], { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (sortie += t) }), sortie).toBe(0);
  const { periods } = JSON.parse(sortie).tirelires.find((t: { name: string }) => t.name === 'Foyer') as { periods: Array<{ start: string; details: Array<{ kind: string; label: string }> }> };
  const corrigees = periods.filter((p) => p.start >= '2026-07-01');
  expect(corrigees.length).toBeGreaterThan(0);
  for (const p of corrigees) expect(p.details.filter((d) => d.kind === 'dotation').map((d) => d.label), p.start).toEqual(['Urgent', 'Abri', 'Loyer', 'Zoo']);
});

describe('#879 · 3 — au même instant et sous le même nom', () => {
  it.each(['plannedFlows', 'needs'] as const)('[niveau 3] %s : sans date d’abord, puis par ouverture, avant l’identifiant', async (table) => {
    const store = await LedgerStore.create({ sqlJs: SQL });
    const { activeFrom: _d, activeTo: _f, ...modele } = exampleLedger()[table][0]!;
    // Les identifiants vont à rebours des dates.
    const [a, b, c] = [at(9), at(9), at(9)].sort() as [string, string, string];
    for (const [id, activeFrom] of [[a, '2026-10-01'], [b, '2026-07-01'], [c, undefined]] as const) store.upsert(table, { ...modele, id, name: 'Salaire', ...(activeFrom ? { activeFrom } : {}) } as never);
    expect(store.load()[table].map((x) => x.id)).toEqual([c, b, a]);
  });
});
