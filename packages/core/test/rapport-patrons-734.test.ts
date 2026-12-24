/** Les patrons dédiés et l'avancement d'un objectif (#734), sur des données inventées (D84). */
import { mkdtemp, writeFile } from 'node:fs/promises';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import {
  LEDGER_KEYS,
  LedgerStore,
  REPORT_PATTERNS,
  SCOPED_REPORT_PATTERNS,
  computePlan,
  emptyLedger,
  indexLedger,
  readReport,
  tirelireBalance,
  type Ledger,
  type ReportBlock,
  type ReportBlockId,
  type ReportPattern,
} from '../src/index.js';
import { operation, part } from './rapport-628-foyer.js';

const JOUR = '2031-05-15';
const patron = (id: string) => REPORT_PATTERNS.find((p) => p.id === id)!;
const mensuel = (anchorDate: string) => ({ interval: 1, unit: 'month' as const, anchorDate });
const seul = (scope?: ReportPattern['scope'], countSpent = false): ReportPattern => ({ id: 'essai', name: 'Essai', description: 'Inventé.', blocks: [{ block: 'goalProgress', options: { countSpent } }], ...(scope ? { scope } : {}) });
function bloc<I extends ReportBlockId>(l: Ledger, p: ReportPattern, id: I) {
  const b = readReport(l, p, JOUR).blocks.find((x) => x.block === id);
  if (!b) throw new Error(`${id} absent`);
  return b as Extract<ReportBlock, { block: I; status: 'read' }>;
}

/** 10 000 € de travaux, 2 000 € dans la tirelire, 4 000 € déjà payés, 500 € par période. */
function chantier(): Ledger {
  const l = emptyLedger({ principalCushion: 0, periodStartDay: 1 });
  l.accounts.push({ id: 'cp', name: 'Compte', kind: 'principal', openingBalance: 2000000, openingDate: '2030-12-31' });
  l.tirelires.push({ id: 't', name: 'Chantier', placement: [], openingBalances: [{ accountId: 'cp', amount: 600000 }], openingDate: '2031-05-01' });
  l.needs.push({ id: 'b', tirelireId: 't', kind: 'goal', amount: 1000000, monthlyAmount: 50000, priority: 30 });
  l.categories.push({ id: 'trav', name: 'Travaux', nature: 'expense' }, { id: 'aide', name: 'Aide', nature: 'income' });
  l.operations.push(operation('paye', '2031-05-03', -450000, { accountId: 'cp' }), operation('rendu', '2031-05-04', 50000, { accountId: 'cp' }));
  l.subOperations.push(part('paye', 0, { categoryId: 'trav', tirelireId: 't' }), part('rendu', 0, { categoryId: 'trav', tirelireId: 't' }));
  return l;
}

describe('[niveau 4] #734 · avancement d’un objectif', () => {
  it('avec et sans « countSpent » (points 2 et 3)', () => {
    const l = chantier();
    // Solde : 6 000 − 4 000 payés + dotation de 500 de la période en cours ? La tirelire s'ouvre le 1er mai.
    const solde = tirelireBalance(l.tirelires[0]!, indexLedger(l), JOUR);
    const sans = bloc(l, seul(), 'goalProgress').values.goals[0]!;
    expect(sans).toMatchObject({ target: 1000000, held: solde, spent: 400000, remaining: 1000000 - solde, perPeriod: 50000, periodsLeft: Math.ceil((1000000 - solde) / 50000) });
    const avec = bloc(l, seul(undefined, true), 'goalProgress').values.goals[0]!;
    expect(avec.remaining).toBe(1000000 - solde - 400000);
    expect(avec.periodsLeft).toBe(Math.ceil(avec.remaining! / 50000));
    expect(avec.reachedOn!.start).toBe(`2031-${String(5 + avec.periodsLeft!).padStart(2, '0')}-01`);
  });
  it('un autre besoin dans la tirelire : la dépense n’est pas comptée, et le bloc le dit (point 3)', () => {
    const l = chantier();
    l.needs.push({ id: 'c', tirelireId: 't', kind: 'recurring', amount: 1000, periodicity: mensuel('2031-01-01'), priority: 40 });
    const b = bloc(l, seul(undefined, true), 'goalProgress');
    const g = b.values.goals[0]!;
    expect(g.remaining).toBe(1000000 - g.held);
    expect(b.missing).toEqual([expect.objectContaining({ reason: 'sharedSpending', needId: 'b' })]);
  });
  it('un revenu ventilé sur la tirelire n’est pas déduit de la dépense (point 2)', () => {
    const l = chantier();
    l.operations.push(operation('prime', '2031-05-05', 30000, { accountId: 'cp' }));
    l.subOperations.push(part('prime', 0, { categoryId: 'aide', tirelireId: 't' }));
    expect(bloc(l, seul(), 'goalProgress').values.goals[0]!.spent).toBe(400000);
  });
  it('sans montant, croisière nulle, fin avant d’être réuni ; tous sans montant : inconclusive (point 4)', () => {
    const l = chantier();
    l.needs[0] = { ...l.needs[0]!, monthlyAmount: 0 };
    expect(bloc(l, seul(), 'goalProgress').missing).toEqual([expect.objectContaining({ reason: 'noCruise', needId: 'b' })]);
    l.needs[0] = { ...l.needs[0]!, monthlyAmount: 50000, activeTo: '2031-07-31' };
    const fini = bloc(l, seul(), 'goalProgress');
    expect(fini.values.goals[0]).toMatchObject({ reachedOn: null, endsOn: '2031-07-31' });
    expect(fini.missing[0]!.reason).toBe('endsBeforeReached');
    const { amount: _a, ...sans } = l.needs[0]!;
    l.needs[0] = sans;
    expect(bloc(l, seul(), 'goalProgress').status).toBe('inconclusive');
  });
  it('une dépense unique est montrée ; un objectif hors périmètre ne l’est pas (point 1)', () => {
    const l = chantier();
    l.needs.push({ id: 'u', tirelireId: 't', kind: 'dueDate', name: 'Toit', amount: 100000, periodicity: { interval: 8, unit: 'month', anchorDate: '2031-12-20' }, activeFrom: '2031-05-01', activeTo: '2031-12-20', priority: 10 });
    expect(bloc(l, seul(), 'goalProgress').values.goals.map((g) => g.needId)).toEqual(['b', 'u']);
    expect(readReport(l, seul({ tirelires: ['autre'] }), JOUR).blocks).toEqual([]);
  });
  it('contre les croisières du Plan et le solde des tirelires (point 13)', () => {
    const l = chantier();
    const g = bloc(l, seul(), 'goalProgress').values.goals[0]!;
    expect(g.perPeriod).toBe(computePlan(l, JOUR, JOUR).lines.find((x) => x.needId === 'b')!.cruise);
    expect(g.held).toBe(tirelireBalance(l.tirelires[0]!, indexLedger(l), JOUR));
  });
});

/** Deux biens : catégories, tirelire et crédit propres à chacun. */
function biens(): Ledger {
  const l = emptyLedger({ principalCushion: 0, periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte', kind: 'principal', openingBalance: 2000000, openingDate: '2030-06-30' });
  for (const [i, b] of ['a', 'b'].entries()) {
    const n = i + 1;
    l.categories.push({ id: `loyer-${b}`, name: `Loyer ${b}`, nature: 'income' }, { id: `charges-${b}`, name: `Charges ${b}`, nature: 'expense' });
    l.tirelires.push({ id: `t-${b}`, name: `Bien ${b}`, placement: [], openingBalances: [], openingDate: '2031-01-01' });
    l.needs.push({ id: `d-${b}`, tirelireId: `t-${b}`, kind: 'dueDate', amount: 24000 * n, periodicity: { interval: 12, unit: 'month', anchorDate: '2031-11-01' }, priority: 10 });
    l.needs.push({ id: `n-${b}`, tirelireId: `t-${b}`, kind: 'goal', amount: 100000 * n, monthlyAmount: 1000, priority: 30 });
    l.plannedFlows.push(
      { id: `f-loyer-${b}`, name: `Loyer ${b}`, kind: 'income', amount: 70000 * n, accountId: 'acc-principal', periodicity: mensuel('2030-07-05'), dateWindowDays: 3, action: { categoryId: `loyer-${b}` } },
      { id: `f-credit-${b}`, name: `Crédit ${b}`, kind: 'fixedCharge', amount: -30000 * n, accountId: 'acc-principal', periodicity: mensuel('2030-07-10'), dateWindowDays: 3, action: { categoryId: `charges-${b}` } },
    );
    for (const m of ['01', '02', '03', '04']) {
      l.operations.push(operation(`l-${b}-${m}`, `2031-${m}-05`, 70000 * n, { accountId: 'acc-principal', plannedFlowId: `f-loyer-${b}`, plannedDate: `2031-${m}-05` }), operation(`c-${b}-${m}`, `2031-${m}-10`, -30000 * n, { accountId: 'acc-principal', plannedFlowId: `f-credit-${b}`, plannedDate: `2031-${m}-10` }));
      l.subOperations.push(part(`l-${b}-${m}`, 0, { categoryId: `loyer-${b}` }), part(`c-${b}-${m}`, 0, { categoryId: `charges-${b}` }));
    }
  }
  return l;
}
const perimetre = (b: string) => ({ categories: [`loyer-${b}`, `charges-${b}`], tirelires: [`t-${b}`], flows: [`f-loyer-${b}`, `f-credit-${b}`] });
const deux = { categories: [...perimetre('a').categories, ...perimetre('b').categories] };

describe('[niveau 4] #734 · les patrons dédiés', () => {
  it('leurs blocs, et lesquels demandent un périmètre (points 7 et 8)', () => {
    expect(REPORT_PATTERNS.map((p) => [p.id, SCOPED_REPORT_PATTERNS.has(p.id)])).toEqual([['general', false], ['works', true], ['rental', true], ['children', true]]);
    for (const id of ['works', 'rental', 'children']) {
      for (const scope of [undefined, {}, { categories: [], flows: [] }]) expect(() => readReport(biens(), { ...patron(id), ...(scope ? { scope } : {}) }, JOUR)).toThrow(/périmètre.*catégorie.*tirelire.*compte.*flux/);
      expect(readReport(biens(), { ...patron(id), scope: { categories: ['disparue'] } }, JOUR).leftAside).toHaveLength(1);
    }
  });
  it('les loyers des mois passés, jamais avant le premier relevé du compte (point 6)', () => {
    const l = biens();
    const vus = (periods?: number | 'all') => readReport(l, { ...seul(perimetre('a')), blocks: [{ block: 'missingFlows', ...(periods ? { options: { periods } } : {}) }] }, JOUR).blocks.flatMap((b) => (b.block === 'missingFlows' && b.status === 'read' ? b.values.flows.map((f) => `${f.flowId} ${f.expectedDate}`) : []));
    l.operations = l.operations.filter((o) => o.id !== 'l-a-02');
    l.subOperations = l.subOperations.filter((s) => s.operationId !== 'l-a-02');
    expect(vus(12)).toEqual(['f-loyer-a 2031-02-05']);
    expect(vus('all')).toEqual(['f-loyer-a 2031-02-05']);
    expect(vus(1)).toEqual([]);
  });
  it('le même patron pour deux biens, sans montant de l’autre ; les deux réunis font la somme (point 9)', () => {
    const l = biens();
    const total = (scope: ReportPattern['scope']) => bloc(l, { ...patron('rental'), scope: scope! }, 'durationTotals').values.total;
    const a = total(perimetre('a'));
    const b = total(perimetre('b'));
    const ab = total(deux);
    for (const k of ['income', 'expense', 'balance'] as const) expect(ab[k]).toBe(a[k] + b[k]);
    expect([a.income, a.expense]).toEqual([280000, 120000]);
    const texte = JSON.stringify(readReport(l, { ...patron('rental'), scope: perimetre('a') }, JOUR).blocks);
    expect(texte).not.toMatch(/-b\b|Loyer b|Crédit b/);
  });
  it('renommer ne change aucun montant, aucune date, aucun état (point 10)', () => {
    const l = biens();
    const nu = (x: Ledger) => ['works', 'rental', 'children'].map((id) => JSON.stringify(readReport(x, { ...patron(id), scope: perimetre('a') }, JOUR).blocks, (k, v) => (['name', 'tirelireName', 'message'].includes(k) ? undefined : v)));
    const avant = nu(l);
    for (const x of [...l.accounts, ...l.tirelires, ...l.categories, ...l.plannedFlows]) x.name = `Autre ${x.id}`;
    expect(nu(l)).toEqual(avant);
  });
  it('sans budget, ou sans opération (point 11)', () => {
    const sansBudget = { ...biens(), tirelires: [], needs: [], plannedFlows: [] };
    const sansOperation = { ...biens(), operations: [], subOperations: [] };
    for (const id of ['works', 'rental', 'children']) {
      expect(readReport(sansBudget, { ...patron(id), scope: { categories: perimetre('a').categories } }, JOUR).blocks.map((b) => b.block)).toContain('durationTotals');
      expect(readReport(sansOperation, { ...patron(id), scope: perimetre('a') }, JOUR).blocks.length).toBeGreaterThan(0);
    }
  });
});

describe('[niveau 4] #734 · la ligne de commande (point 13)', () => {
  it('rend un patron livré avec un périmètre donné, et refuse sans', async () => {
    const dossier = await mkdtemp(`${process.env['TMPDIR'] ?? '/tmp'}/rapport-734-`);
    const store = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'essai' });
    const l = biens();
    for (const [k, v] of Object.entries(l.settings)) store.setSetting(k as never, v as never);
    for (const key of LEDGER_KEYS) for (const row of l[key] as never[]) store.upsert(key, row);
    await writeFile(`${dossier}/f.sqlite`, store.export());
    store.close();
    const jouer = async (...args: string[]) => {
      let sortie = '';
      let erreur = '';
      const code = await executer(['rapport', 'f.sqlite', '--date', JOUR, ...args], { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
      return { code, sortie, erreur };
    };
    const r = await jouer('--patron', 'rental', '--categories', 'loyer-a,charges-a');
    expect(r.code).toBe(0);
    expect(JSON.parse(r.sortie).pattern.scope).toEqual({ categories: ['loyer-a', 'charges-a'] });
    const refus = await jouer('--patron', 'rental');
    expect(refus.code).toBe(2);
    expect(refus.erreur).toContain('périmètre');
    expect((await jouer('--tirelires', 't-a')).code).toBe(0);
  });
});
