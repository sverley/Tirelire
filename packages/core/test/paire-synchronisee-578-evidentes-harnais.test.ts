/**
 * Harnais d'audit de #578, composé des tests du codeur · points 1, 6, 9 et 12 · la règle d'attente et le geste qui accepte les paires évidentes ensemble. Données inventées (D84).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import {
  LEDGER_KEYS,
  LedgerStore,
  acceptSamePair,
  acceptSamePairs,
  accountBalance,
  alive,
  applyPatchToLedger,
  automationProposals,
  budgetPeriodContaining,
  computePlan,
  countedOperations,
  distinctPair,
  exampleLedger,
  flowOccurrences,
  indexLedger,
  normalizeLabel,
  occurrenceProposals,
  readDetectedSeries,
  readDurationTotals,
  reviewCategories,
  reviewProvisions,
  sameOperationPairs,
  tirelireBalance,
  undoResumption,
  withPlannedOperations,
  type Id,
  type Ledger,
  type Operation,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';
import { exempleSansReleve } from './exemple-sans-releve.js';

const [P, V, JOUR] = ['acc-principal', 'acc-livret', '2026-10-20'];
const op = (l: Ledger, id: Id, date: string, label: string, amount: number, plus: Partial<Operation> = {}) =>
  l.operations.push({ id, accountId: P, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated', ...plus });
const trie = (_k: string, v: unknown) => (v instanceof Map ? [...v] : v instanceof Set ? [...v] : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v);
const contenu = (l: Ledger) => [l.operations, l.subOperations].map((x) => alive(x as never[]).map((o) => JSON.stringify(o, trie)).sort());
const calculs = (l: Ledger) => {
  const p = budgetPeriodContaining(JOUR, l.settings.periodStartDay);
  return JSON.stringify([
    l.accounts.map((a) => accountBalance(a, l, JOUR)), l.tirelires.map((t) => tirelireBalance(t, indexLedger(l), JOUR)), computePlan(l, JOUR), reviewCategories(l, [p], JOUR),
    reviewProvisions(l, p.start, JOUR), readDurationTotals(l, [p], JOUR), withPlannedOperations(l, JOUR, '2026-12-31').ledger.operations, automationProposals(l), readDetectedSeries(l, JOUR),
    occurrenceProposals(l), l.plannedFlows.map((f) => flowOccurrences(l, f, '2026-10-01', '2026-12-31', JOUR)),
  ], trie);
};
const accepter = (l: Ledger, a: Id, b: Id): Ledger => {
  const r = acceptSamePair(l, a, b);
  if (!r.ok) throw new Error(r.message);
  return applyPatchToLedger(l, r.patch);
};
const permutations = <T>(x: T[]): T[][] => (x.length < 2 ? [x] : x.flatMap((v, i) => permutations([...x.slice(0, i), ...x.slice(i + 1)]).map((r) => [v, ...r])));

/** Une dépense, un revenu, et un virement interne dont chaque côté vient de deux sources. */
function melange(verrous = 0, autre = 0): Ledger {
  const l = exempleSansReleve();
  op(l, 'dep-a', '2026-10-05', 'Epicerie Exemple', -5420);
  op(l, 'dep-b', '2026-10-06', 'CB EPICERIE EXEMPLE', -5420);
  op(l, 'rev-a', '2026-10-07', 'VIR EMPLOYEUR EXEMPLE', 200000);
  op(l, 'rev-b', '2026-10-08', 'Employeur Exemple', 200000);
  for (const [i, s] of ['x', 'y'].entries()) {
    const date = `2026-10-0${5 + i}`;
    op(l, `${s}-d`, date, `VIR VERS LIVRET EXEMPLE${i ? ' SEPA' : ''}`, -7700, { state: 'reconciled', transferAccountId: V, transferOperationId: `${s}-c` });
    op(l, `${s}-c`, date, `VIR DEPUIS COMPTE EXEMPLE${i ? ' SEPA' : ''}`, 7700, { accountId: V, state: 'reconciled', transferAccountId: P, transferOperationId: `${s}-d` });
  }
  const quatre = ['x-d', 'x-c', 'y-d', 'y-c'];
  const de = (id: Id) => l.operations.find((o) => o.id === id)!;
  for (const [i, id] of quatre.entries()) if (verrous & (1 << i)) de(id).state = 'locked';
  // Des virements incomplets : un seul côté désigné, un lien absent, un autre compte.
  if (autre & 1) delete de('x-d').transferOperationId;
  if (autre & 2) for (const k of ['transferOperationId', 'transferAccountId'] as const) delete de('y-c')[k];
  if (autre & 4) Object.assign(de('y-d'), { transferAccountId: 'acc-autre', transferOperationId: undefined });
  if (autre & 8) Object.assign(de('x-c'), { transferOperationId: 'y-d' });
  return l;
}

describe('[niveau 1] #578 · 1. une paire proposée ne change aucun calcul', () => {
  it('une dépense, un revenu, un virement dont chaque côté vient de deux sources : comme dites distinctes', () => {
    const l = melange();
    const paires = sameOperationPairs(l);
    expect(paires).toHaveLength(4);
    expect(calculs({ ...l, distinctPairs: paires.map((p) => distinctPair(p.firstId, p.secondId)) })).toBe(calculs(l));
    expect(countedOperations(l.operations)).toHaveLength(alive(l.operations).length);
  });
  it('6. acceptée ici, dite distincte là : le rapprochement vaut, et se défait d’un geste', () => {
    const l = melange();
    const apres = { ...accepter(l, 'dep-a', 'dep-b'), distinctPairs: [distinctPair('dep-a', 'dep-b')] };
    expect(countedOperations(apres.operations)).toHaveLength(alive(l.operations).length - 1);
    const tete = apres.operations.find((o) => o.id.startsWith('dep-') && o.resumedOperationId)!;
    const defaite = applyPatchToLedger(apres, undoResumption(apres, tete.id));
    expect(countedOperations(defaite.operations)).toHaveLength(alive(l.operations).length);
    expect(sameOperationPairs(defaite).some((p) => p.firstId === 'dep-a')).toBe(false);
  });
});

describe('[niveau 1] #578 · 12. les paires évidentes ensemble', () => {
  it('un geste écrit ce qu’écrivent les mêmes accords, un par un, dans tous les ordres', () => {
    let joues = 0;
    for (let v = 0; v < 16; v++)
      for (let autre = 0; autre < 16; autre++) {
        const l = melange(v, autre);
        const paires = sameOperationPairs(l).filter((p) => p.obvious).map((p): [Id, Id] => [p.firstId, p.secondId]);
        if (paires.length < 3) continue;
        joues++;
        const r = acceptSamePairs(l, [...paires].reverse());
        if (!r.ok) throw new Error(r.message);
        const ensemble = contenu(applyPatchToLedger(l, r.patch));
        for (const ordre of permutations(paires)) expect(contenu(ordre.reduce((x, [a, b]) => accepter(x, a, b), l)), `verrous ${v}, autre ${autre}, ${ordre.join(' ; ')}`).toEqual(ensemble);
      }
    expect(joues).toBeGreaterThan(100);
  }, 30_000);

  it('[niveau 2] évidente : reconnue seule, sans classement à choisir, sans copie ; les autres s’acceptent seules', () => {
    const cas = (prepare: (l: Ledger) => void) => {
      const l = exempleSansReleve();
      op(l, 'a', '2026-10-05', 'Epicerie Exemple', -5420);
      op(l, 'b', '2026-10-06', 'CB EPICERIE EXEMPLE', -5420);
      prepare(l);
      return l;
    };
    const verrou = (l: Ledger, id: Id, categoryId: Id) => {
      l.operations.find((o) => o.id === id)!.state = 'locked';
      l.subOperations.push({ id: `${id}-1`, operationId: id, categoryId, share: { kind: 'variable' } });
    };
    expect(sameOperationPairs(cas(() => {}))).toMatchObject([{ obvious: true }]);
    const autres = [
      cas((l) => (verrou(l, 'a', 'cat-alim'), verrou(l, 'b', 'cat-sante'))),
      cas((l) => op(l, 'c', '2026-10-07', 'EPICERIE EXEMPLE', -5420)),
      cas((l) => (op(l, 'c', '2026-10-05', 'EPICERIE EXEMPLE VILLE', -5420), (l.operations.find((o) => o.id === 'a')!.resumedOperationId = 'c'))),
    ];
    for (const l of autres) {
      const [p, ...reste] = sameOperationPairs(l);
      expect(reste).toEqual([]);
      expect(p!.obvious).toBe(false);
      expect(acceptSamePairs(l, [[p!.firstId, p!.secondId]])).toMatchObject({ ok: false });
    }
  });

  it('9. la commande accepte plusieurs paires, et écrit les mêmes lignes', async () => {
    const SQL = await initSqlJs();
    const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
    const ex = melange();
    for (const [k, v] of Object.entries(ex.settings)) store.setSetting(k as never, v as never);
    for (const key of LEDGER_KEYS) for (const row of ex[key] as never[]) store.upsert(key, row);
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-578-'));
    writeFileSync(join(dossier, 'b.sqlite'), store.export());
    const jouer = async (...args: string[]) => {
      let [sortie, erreur] = ['', ''];
      const code = await executer(['accepter-paire', 'b.sqlite', ...args], { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
      return { code, erreur, json: code === 0 ? JSON.parse(sortie) : undefined };
    };
    expect((await jouer('--operation', 'dep-a,rev-a', '--autre', 'dep-b')).code).toBe(2);
    expect((await jouer('--operation', 'dep-a,rev-a', '--autre', 'rev-b,dep-b')).code).toBe(1);
    const args = ['--operation', 'rev-b,dep-a', '--autre', 'rev-a,dep-b'];
    const propose = await jouer(...args);
    expect(propose.erreur).toBe('');
    expect(propose.json.pairs).toMatchObject([{ headOperationId: 'rev-a', resumedOperationId: 'rev-b' }, { headOperationId: 'dep-a', resumedOperationId: 'dep-b' }]);
    const ecrit = await jouer(...args, '--valider', propose.json.proposal);
    expect(ecrit.code, ecrit.erreur).toBe(0);
    const relu = (await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(join(dossier, 'b.sqlite'))), verifier: true })).load();
    const l = store.load();
    const r = acceptSamePairs(l, [['dep-a', 'dep-b'], ['rev-a', 'rev-b']]);
    if (!r.ok) throw new Error(r.message);
    expect(contenu(relu)).toEqual(contenu(applyPatchToLedger(l, r.patch)));
  });
});
