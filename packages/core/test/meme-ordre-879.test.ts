/**
 * Tests de codage de #879 : le même ordre partout. Des fichiers qui portent les mêmes lignes, arrivées dans des ordres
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
  LEDGER_KEYS,
  LedgerStore,
  occurrenceProposals,
  operationKey,
  normalizeLabel,
  readRealProposals,
  tirelireBalance,
  uuidv7,
  type Ledger,
  type RowState,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';
import { bancInvente, GRAINE, ledgerDuBanc } from './banc-invente.js';

const SQL = await initSqlJs();
const JEU = '3f2b8c1e-7a4d-4e6b-9c05-1d2e3f4a5b6c';
const dossier = mkdtempSync(join(tmpdir(), 'ordre-879-'));
afterAll(() => rmSync(dossier, { recursive: true, force: true }));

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
  const rows: RowState[] = [...ranger(lignes.filter((r) => r.t !== 'sub_operations')), ...parts];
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

describe.each([
  { nom: 'l’exemple et des lignes de même rang', ledger: exempleEgalites, date: '2026-09-06' },
  { nom: 'le banc', ledger: banc, date: '2029-03-20' },
])('#879 · $nom', ({ ledger, date }) => {
  it('[niveau 4] deux fichiers aux mêmes lignes montrent les mêmes listes dans le même ordre, et lire n’écrit rien (points 1 et 6)', { timeout: 240_000 }, async () => {
    const origine = await ecrit(ledger());
    const attendu = await lectures(origine, date);
    for (const ranger of [<T>(xs: T[]) => [...xs].reverse(), <T>(xs: T[]) => melange(xs, 879)]) {
      const autre = await recu(origine, ranger);
      const lu = await lectures(autre, date);
      for (const [commande, rendu] of Object.entries(attendu)) expect(lu[commande], commande).toEqual(rendu);
    }
  });

  it('[niveau 4] les calculs rendent les mêmes montants sur les mêmes lignes que dans l’ordre du fichier (point 5)', { timeout: 240_000 }, async () => {
    const store = await ecrit(ledger());
    const lu = store.load();
    const duFichier: Ledger = { ...lu };
    for (const key of LEDGER_KEYS) {
      const rang = new Map(ledger()[key].map((x, i) => [x.id, i]));
      (duFichier[key] as unknown[]) = [...lu[key]].sort((a, b) => (rang.get(a.id) ?? -1) - (rang.get(b.id) ?? -1));
    }
    expect(calculs(lu, date)).toEqual(calculs(duFichier, date));
  });
});

describe('#879 · l’ordre des lignes', () => {
  it('[niveau 4] sans rang : l’instant de l’identifiant, celles qui n’en portent pas d’abord, puis le nom en français, puis l’identifiant (point 3)', async () => {
    const store = await LedgerStore.create({ sqlJs: SQL });
    const modele = exampleLedger().tirelires[0]!;
    const tard = uuidv7(1_800_000_000_002);
    const memeInstant = [uuidv7(1_800_000_000_001), uuidv7(1_800_000_000_001)];
    const lignes: Array<[string, string]> = [[tard, 'Abri'], [memeInstant[0]!, 'Zoo'], [memeInstant[1]!, 'École'], ['t-2', 'Même'], ['t-1', 'Même'], ['t-3', 'Zèbre'], ['t-4', 'Épargne'], ['t-5', 'Fête']];
    for (const [id, name] of lignes) store.upsert('tirelires', { ...modele, id, name });
    expect(store.load().tirelires.map((t) => t.id)).toEqual(['t-4', 't-5', 't-1', 't-2', 't-3', memeInstant[1], memeInstant[0], tard]);
  });

  it('[niveau 4] sur un seul appareil, l’ordre de création tient, une nouvelle vient à la fin, et renommer ne déplace pas (point 4)', async () => {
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

  it('[niveau 4] les rangs qui existent passent avant : le compte principal d’abord, le rang des automatismes (point 2)', async () => {
    const store = await ecrit(exempleEgalites());
    const l = store.load();
    expect(l.accounts[0]!.kind).toBe('principal');
    const rangs = automationsByRank(l).map((a) => a.rank);
    expect(rangs).toEqual([...rangs].sort().reverse());
  });
});
