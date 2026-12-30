/**
 * Harnais d'audit de #628 (1/2) — le rapport au cœur : le patron, le catalogue, chaque bloc et le périmètre, sur un
 * foyer inventé (D84). La comparaison aux lectures de la ligne de commande : `rapport-patron-commande-harnais.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import {
  REPORT_BLOCKS,
  REPORT_PATTERNS,
  SCOPED_REPORT_PATTERNS,
  durationPeriods,
  emptyLedger,
  exampleLedger,
  flowVersionKey,
  readBudgetComparison,
  readDurationTotals,
  readReport,
  readToAdjust,
  type Ledger,
  type Operation,
  type Report,
  type ReportBlock,
  type ReportBlockId,
  type ReportPattern,
} from '../src/index.js';
import { JOUR, LOYER_REVISE, budget, comptes, foyer, operation, part } from './rapport-628-foyer.js';

const GENERAL = REPORT_PATTERNS[0]!;
const TABLEAU = ['incomeSplit', 'upcomingDueDates', 'goalProgress', 'durationTotals', 'tirelireTransfers', 'regularTransfers', 'categorySpending', 'budgetComparison', 'standingTransfers', 'oneOffTransfers', 'transfersToConfirm', 'missingFlows', 'adjustments'];
// Les blocs que le budget seul fait lire.
const DU_BUDGET = ['incomeSplit', 'upcomingDueDates', 'goalProgress', 'standingTransfers', 'oneOffTransfers'];
const OPERATIONS = ['durationTotals', 'tirelireTransfers', 'regularTransfers', 'categorySpending'] as const;

const patron = (blocks: ReportPattern['blocks'], scope?: ReportPattern['scope']): ReportPattern => ({ id: 'essai', name: 'Essai', description: 'Un patron inventé.', blocks, ...(scope ? { scope } : {}) });
const lire = (l: Ledger, scope?: ReportPattern['scope'], jour = JOUR) => readReport(l, { ...GENERAL, ...(scope ? { scope } : {}) }, jour);
const ids = (r: Report) => r.blocks.map((b) => b.block);
type Lu<I extends ReportBlockId> = Extract<ReportBlock, { block: I; status: 'read' }>;
/** Les valeurs d'un bloc, qui doit conclure. */
function bloc<I extends ReportBlockId>(r: Report, id: I): Lu<I> {
  const b = r.blocks.find((x) => x.block === id);
  if (b?.status !== 'read') throw new Error(`${id} : ${b?.status ?? 'absent'}`);
  return b as Lu<I>;
}
const valeurs = (r: Report, id: ReportBlockId) => {
  const b = r.blocks.find((x) => x.block === id);
  return b?.status === 'read' ? b.values : b?.status;
};

describe('[niveau 2] #628 · le patron et le catalogue (points 1 à 6)', () => {
  const l = foyer();
  it('composer sans code : l’ordre, un bloc retiré, ajouté, répété avec une autre option (point 1)', () => {
    const deux = readReport(l, patron([{ block: 'categorySpending' }, { block: 'durationTotals', options: { periods: 3 } }]), JOUR);
    expect(ids(deux)).toEqual(['categorySpending', 'durationTotals']);
    // Trois périodes, dont deux terminées et complètes : de quoi conclure, tout juste (point 8).
    expect(deux.blocks[1]).toMatchObject({ status: 'read', missing: [] });
    const inverse = readReport(l, patron([{ block: 'durationTotals', options: { periods: 3 } }, { block: 'categorySpending' }]), JOUR);
    expect(inverse.blocks).toEqual([...deux.blocks].reverse());
    const repete = readReport(l, patron([{ block: 'categorySpending' }, { block: 'durationTotals', options: { periods: 3 } }, { block: 'incomeSplit' }, { block: 'durationTotals', options: { periods: 'all' } }]), JOUR);
    expect(repete.blocks.slice(0, 2)).toEqual(deux.blocks);
    expect(ids(repete).slice(2)).toEqual(['incomeSplit', 'durationTotals']);
    expect(repete.blocks.map((b) => b.options)).toEqual([{ periods: 6 }, { periods: 3 }, {}, { periods: 'all' }]);
    expect(repete.blocks[3]).toMatchObject({ values: readDurationTotals(l, durationPeriods(l, JOUR, { all: true }), JOUR) });
  });
  it('un bloc à points mis deux fois ne compte ses points qu’une fois (points 1 et 9)', () => {
    const une = readReport(l, patron([{ block: 'adjustments' }, { block: 'missingFlows' }]), JOUR);
    expect(une.actions).toBeGreaterThan(0);
    expect(readReport(l, patron([{ block: 'adjustments' }, { block: 'missingFlows' }, { block: 'missingFlows' }]), JOUR).actions).toBe(une.actions);
  });
  it('le catalogue : les blocs du tableau, tous dans le patron général, dans son ordre (points 3 et 7)', () => {
    expect(REPORT_BLOCKS.map((b) => b.id)).toEqual(TABLEAU);
    expect(GENERAL.blocks.map((b) => b.block)).toEqual(TABLEAU);
    expect(REPORT_BLOCKS.filter((b) => !b.acceptsScope).map((b) => b.id)).toEqual(['incomeSplit']);
    for (const b of REPORT_BLOCKS) expect([b.name, b.reads, b.shownWhen].every((x) => x.length > 0), b.id).toBe(true);
    expect(Object.fromEntries(REPORT_BLOCKS.filter((b) => 'periods' in b.options).map((b) => [b.id, b.options]))).toEqual({
      missingFlows: { periods: null },
      durationTotals: { periods: 6 },
      tirelireTransfers: { periods: 'all' },
      regularTransfers: { periods: 'all' },
      categorySpending: { periods: 6 },
      budgetComparison: { periods: 6 },
    });
  });
  it('chaque bloc du catalogue se rend, avec ses valeurs (point 3)', () => {
    const m = foyer();
    m.settings = { ...m.settings, principalCushion: 9_000_000 };
    m.operations.push(operation('a-debit', '2031-05-06', -4200, { state: 'untreated', label: 'VIREMENT' }), operation('a-credit', '2031-05-07', 4200, { accountId: 'reserve', state: 'untreated', label: 'VIREMENT' }));
    const r = lire(m);
    expect(ids(r)).toEqual(TABLEAU);
    expect(r.blocks.map((b) => b.status)).toEqual(TABLEAU.map(() => 'read'));
    expect(bloc(r, 'transfersToConfirm')).toMatchObject({ actions: 1, values: { pairs: [{ debitId: 'a-debit', creditId: 'a-credit' }], accounts: [] } });
  });
  it('tout patron livré ne porte rien d’un projet : un nom, une phrase, des blocs et des options valides (point 4)', () => {
    expect(GENERAL.id).toBe('general');
    expect(new Set(REPORT_PATTERNS.map((p) => p.id)).size).toBe(REPORT_PATTERNS.length);
    for (const p of REPORT_PATTERNS) {
      expect(Object.keys(p).sort(), p.id).toEqual(['blocks', 'description', 'id', 'name']);
      for (const b of p.blocks) expect(Object.keys(b).filter((k) => k !== 'block' && k !== 'options'), p.id).toEqual([]);
      expect(readReport(emptyLedger(), SCOPED_REPORT_PATTERNS.has(p.id) ? { ...p, scope: { categories: ['x'] } } : p, JOUR).leftAside.filter((x) => x.kind !== 'scopeElement'), p.id).toEqual([]);
    }
  });
  it('un bloc, une option, un genre de périmètre inconnus : nommés, laissés de côté, et le reste se lit (point 5)', () => {
    const r = readReport(l, { ...patron([{ block: 'demain' }, { block: 'durationTotals', options: { periods: 3, couleur: 'bleu' } }], { accounts: ['acc-principal'], payees: ['x'] }), futur: 1 } as ReportPattern, JOUR);
    expect(ids(r)).toEqual(['durationTotals']);
    expect(r.blocks[0]!.options).toEqual({ periods: 3 });
    expect(r.leftAside).toEqual([
      expect.objectContaining({ kind: 'field', field: 'futur' }),
      expect.objectContaining({ kind: 'block', block: 'demain' }),
      expect.objectContaining({ kind: 'option', block: 'durationTotals', option: 'couleur' }),
      expect.objectContaining({ kind: 'scopeKind', scopeKind: 'payees' }),
    ]);
    // Un périmètre dont cette version ne connaît aucun genre ne redevient pas le projet entier.
    expect(ids(lire(l, { payees: ['x'] }))).toEqual(['incomeSplit']);
  });
  it('un patron mal formé, une option impossible : refusés, en disant laquelle (point 5)', () => {
    for (const periods of [0, -1, 1.5, '6', null, 1e9]) expect(() => readReport(l, patron([{ block: 'durationTotals', options: { periods } }]), JOUR), String(periods)).toThrow(/« periods » du bloc « Entré, dépensé, mis de côté »/);
    const mal: Array<[unknown, RegExp]> = [
      [null, /un modèle est un objet/],
      [{ ...patron([]), name: '' }, /« name »/],
      [{ ...patron([]), blocks: {} }, /« blocks »/],
      [patron([{ block: 'incomeSplit' }, 'x' as never]), /le bloc 2/],
      [patron([], { accounts: 'acc-principal' }), /« accounts »/],
      [{ ...patron([]), scope: [] }, /« scope »/],
    ];
    for (const [p, motif] of mal) expect(() => readReport(l, p as ReportPattern, JOUR)).toThrow(motif);
  });
  it('[niveau 1] I10 · le patron lu, la date de lecture, et rien de modifié (point 6)', () => {
    const avant = JSON.stringify(l);
    const r = lire(l);
    expect(r).toMatchObject({ pattern: GENERAL, readingDate: JOUR, leftAside: [] });
    expect(r.actions).toBe(r.blocks.reduce((s, b) => s + b.actions, 0));
    expect(JSON.stringify(l)).toBe(avant);
  });
});

describe('[niveau 2] #628 · les blocs (points 7 à 11)', () => {
  const l = foyer();
  const r = lire(l);
  it('les virements permanents : à corriger, en place, à créer, plus demandé, gardé tel quel (points 7 et 9)', () => {
    const etat = (m: Ledger) => bloc(lire(m), 'standingTransfers');
    const [carte] = bloc(r, 'standingTransfers').values.accounts;
    expect(carte).toMatchObject({ accountId: 'livret', requested: 22000, order: { state: 'toChange', recordedAmount: 20000, recorded: [{ flowId: 'f-ordre', amount: 20000, instruction: { day: 3 } }], proposed: { amount: 22000 } } });
    expect(bloc(r, 'standingTransfers').actions).toBe(1);
    const avec = (f: (m: Ledger) => void) => {
      const m = foyer();
      f(m);
      return etat(m);
    };
    const ordre = (m: Ledger) => m.plannedFlows.find((f) => f.id === 'f-ordre')!;
    expect(avec((m) => void (ordre(m).amount = -22000))).toMatchObject({ actions: 0, values: { accounts: [{ order: { state: 'inPlace' } }] } });
    expect(avec((m) => void (m.plannedFlows = m.plannedFlows.filter((f) => f.id !== 'f-ordre')))).toMatchObject({ actions: 1, values: { accounts: [{ order: { state: 'toCreate', recorded: [], proposed: { amount: 22000 } } }] } });
    expect(avec((m) => void (m.needs = m.needs.filter((n) => n.tirelireId === 'courses')))).toMatchObject({ actions: 1, values: { accounts: [{ requested: 0, order: { state: 'notRequested', recordedAmount: 20000 } }] } });
    expect(avec((m) => void (ordre(m).kept = { requested: 22000, parts: [{ tirelireId: 'voyage', amount: 12000 }] } as never))).toMatchObject({ actions: 0, values: { accounts: [{ order: { state: 'kept' } }] } });
  });
  it('à faire une seule fois : le règlement, une fois ; un petit écart n’est pas un point à faire ; un solde inconnu se nomme (points 7 et 9)', () => {
    const m = comptes();
    m.operations.push(operation('avance', '2031-05-02', -4000, { accountId: 'proche' }));
    const b = bloc(lire(m), 'oneOffTransfers');
    expect(b.values.transfers).toEqual([{ kind: 'settlement', status: 'todo', fromAccountId: 'acc-principal', toAccountId: 'proche', amount: 4000 }]);
    expect(b.actions).toBe(1);
    const inconnu = budget();
    for (const a of inconnu.accounts) if (a.id === 'livret') delete a.openingBalance;
    expect(lire(inconnu).blocks.find((x) => x.block === 'oneOffTransfers')).toMatchObject({ missing: [{ reason: 'unknownBalance', accountId: 'livret' }] });
    const petit = foyer();
    petit.settings = { ...petit.settings, transferThreshold: 10_000_000 };
    const surveille = bloc(lire(petit), 'oneOffTransfers');
    expect(surveille.values.transfers.map((t) => t.amount)).toEqual(bloc(r, 'oneOffTransfers').values.transfers.map((t) => t.amount));
    expect(surveille.values.transfers.map((t) => t.status)).toContain('watch');
    expect(surveille.actions).toBe(surveille.values.transfers.filter((t) => t.status === 'todo').length);
    expect(surveille.actions).toBeLessThan(bloc(r, 'oneOffTransfers').actions);
  });
  it('les échéances : la prochaine date à partir de la date de lecture, par date (point 7)', () => {
    const b = bloc(r, 'upcomingDueDates');
    expect(b.values.dueDates).toEqual([expect.objectContaining({ needId: 'b-voiture', name: 'Assurance', tirelireId: 'voiture', dueDate: '2031-12-10', amount: 120000 })]);
    const m = foyer();
    m.needs.push(
      { id: 'close', tirelireId: 'voiture', kind: 'dueDate', name: 'Close', amount: 100, periodicity: { interval: 12, unit: 'month', anchorDate: '2031-06-01' }, priority: 1, activeTo: '2031-04-30' },
      { id: 'jour', tirelireId: 'voyage', kind: 'dueDate', name: 'Le jour même', amount: 100, periodicity: { interval: 12, unit: 'month', anchorDate: JOUR }, priority: 1 },
    );
    expect(bloc(lire(m), 'upcomingDueDates').values.dueDates.map((d) => [d.needId, d.dueDate])).toEqual([['jour', JOUR], ['b-voiture', '2031-12-10']]);
  });
  it('une échéance révisée avant sa date : celle de la version qui suit, avec ce que retient celle en vigueur (point 7)', () => {
    const m = foyer();
    const avant = m.needs.find((n) => n.id === 'b-voiture')!;
    m.needs.push({ ...avant, id: 'b-voiture-2', amount: 130000, activeFrom: '2031-07-01' });
    avant.activeTo = '2031-06-30';
    const [d, ...reste] = bloc(lire(m), 'upcomingDueDates').values.dueDates;
    expect(reste).toEqual([]);
    expect(d).toMatchObject({ needId: 'b-voiture-2', dueDate: '2031-12-10', amount: 130000, held: bloc(r, 'upcomingDueDates').values.dueDates[0]!.held });
  });
  it('moins de deux périodes complètes : la durée et les catégories ne concluent pas, et disent combien il y en a (point 8)', () => {
    const jeune = foyer();
    jeune.operations = jeune.operations.filter((o) => o.date >= '2031-03-03');
    const lu = lire(jeune);
    for (const id of ['durationTotals', 'categorySpending'])
      expect(lu.blocks.find((b) => b.block === id)).toMatchObject({ status: 'inconclusive', actions: 0, missing: [{ reason: 'completePeriods', count: 1, message: expect.stringContaining('1.') }] });
    expect(lu.blocks.find((b) => b.block === 'durationTotals')).not.toHaveProperty('values');
    expect(readReport(l, patron([{ block: 'durationTotals', options: { periods: 2 } }]), JOUR).blocks[0]).toMatchObject({ status: 'inconclusive', missing: [{ count: 1 }] });
    expect(valeurs(r, 'durationTotals')).toMatchObject({ from: '2031-01-02', to: JOUR });
  });
  it('l’évolution des tirelires : chaque part à la tirelire de l’un ou l’autre côté, le non attribué à part, au centime (point 10)', () => {
    const { values: v } = bloc(r, 'tirelireTransfers');
    // Voyage : quatre fois 120 €, et les 200 € de mars que le seul côté créditeur nomme ; 150 € repris en avril.
    expect(v.tirelires.map((t) => [t.tirelireId, t.setAside, t.takenBack, t.difference])).toEqual([['voyage', 68000, 15000, 53000], ['voiture', 32000, 0, 32000]]);
    expect(v.tirelires[0]!.points!.map((p) => [p.date, p.change, p.cumulative])).toEqual([
      ['2031-01-03', 12000, 12000],
      ['2031-02-03', 12000, 24000],
      ['2031-03-03', 20000, 44000],
      ['2031-04-03', 12000, 56000],
      ['2031-04-20', -15000, 41000],
      ['2031-05-03', 12000, 53000],
    ]);
    expect(v.tirelires[1]).not.toHaveProperty('points');
    expect(v.unattributed).toEqual({ count: 6, setAside: 28300, takenBack: 0 });
    expect(v).toMatchObject({ from: '2031-01-02', to: JOUR });
    const total = readDurationTotals(l, durationPeriods(l, JOUR, { all: true }), JOUR).total;
    expect(v.tirelires.reduce((s, t) => s + t.setAside, v.unattributed.setAside)).toBe(total.setAside);
    expect(v.tirelires.reduce((s, t) => s + t.takenBack, v.unattributed.takenBack)).toBe(total.takenBack);
  });
  it('chaque point vient d’une opération réelle : aucun montant du budget n’y entre, même un mois sans relevé (point 10)', () => {
    const m = foyer();
    m.operations = m.operations.filter((o) => !o.date.startsWith('2031-02'));
    const v = bloc(lire(m), 'tirelireTransfers').values;
    expect(v.tirelires[0]!.points!.map((p) => p.date)).not.toContain('2031-02-03');
    const operations = new Set(m.operations.map((o) => o.id));
    for (const p of v.tirelires[0]!.points!) expect(p.operationIds.every((id) => operations.has(id))).toBe(true);
    // Sans plus rien du budget, les mêmes valeurs.
    m.needs = [];
    m.plannedFlows = [];
    expect(bloc(lire(m), 'tirelireTransfers').values).toEqual(v);
  });
  it('les versements réguliers : l’ordre et la série, par destination, chaque période, zéros compris (point 11)', () => {
    const m = foyer();
    m.operations = m.operations.filter((o) => o.id !== 'ordre-02' && o.id !== 'recu-02');
    const v = bloc(lire(m), 'regularTransfers').values;
    expect(v.destinations.map((d) => ['tirelireId' in d ? d.tirelireId : d.accountId, d.periods.map((p) => p.amount), d.total])).toEqual([
      ['voyage', [12000, 0, 20000, 12000, 12000], 56000],
      ['reserve', [5000, 5000, 5000, 5000, 5000], 25000],
      ['voiture', [8000, 0, 0, 8000, 8000], 24000],
    ]);
    // La reprise ne s'en déduit pas ; le virement isolé n'est pas régulier ; un virement que retiennent un ordre et une série compte une fois.
    expect(v.destinations.reduce((s, d) => s + d.total, 0)).toBe(4 * 20000 + 5 * 5000);
    const sans = foyer();
    sans.operations = sans.operations.filter((o) => ['isole', 'reprise', 'paie-01'].includes(o.id));
    expect(ids(lire(sans))).not.toContain('regularTransfers');
  });
  it('où part l’argent : par catégorie de dépense, avec la moyenne et la part non classée (point 7)', () => {
    const v = bloc(r, 'categorySpending').values;
    expect(Object.fromEntries(v.categories.map((x) => [x.categoryId, x.total]))).toEqual({ loyer: 3 * 70000 + 2 * 72000, marche: 5 * 6000, maison: 5 * 4000 });
    expect(v.categories.find((x) => x.categoryId === 'loyer')!.periods.map((p) => p.spent)).toEqual([0, 70000, 70000, 70000, 72000, 72000]);
    expect(v.categories.find((x) => x.categoryId === 'marche')!.average).toBe(6000);
    expect(v.unclassified).toEqual({ count: 1, total: 1700 });
  });
  it('une dépense qu’une tirelire porte sans catégorie : le bloc dit qu’il lui manque (points 6 et 7)', () => {
    const m = foyer();
    m.operations.push(operation('sans-categorie', '2031-03-15', -2500));
    m.subOperations.push(part('sans-categorie', 0, { tirelireId: 'courses' }));
    expect(bloc(lire(m), 'categorySpending')).toMatchObject({ values: bloc(r, 'categorySpending').values, missing: [{ reason: 'withoutCategory', count: 1, total: 2500 }] });
  });
  it('le budget face au réel : pourquoi une ligne ne se compare pas ; aucune ne se compare : il ne conclut pas (point 7)', () => {
    const b = bloc(r, 'budgetComparison');
    expect(b.missing.map((m) => m.reason)).toContain('toClassify');
    expect(b.values.tirelires).toEqual([expect.objectContaining({ tirelireId: 'courses', average: 6000, target: 30000 })]);
    const m = foyer();
    m.operations = m.operations.filter((o) => !o.id.startsWith('magasin') && o.id !== 'inconnue');
    const seul = lire(m).blocks.find((x) => x.block === 'budgetComparison');
    expect(seul).toMatchObject({ status: 'inconclusive', missing: [{ tirelireId: 'courses', reason: 'noSpending' }] });
  });
  it('à ajuster : une réserve en attente n’est pas un point à faire (point 9)', () => {
    // Un revenu annuel attendu en août, dont la tirelire verse une part chaque période en attendant.
    const m = budget();
    m.tirelires.push({ id: 'prime', name: 'Prime', placement: [{ accountId: 'acc-principal', share: { kind: 'variable' } }], openingBalances: [], openingDate: '2031-05-01' });
    m.needs.push({ id: 'b-prime', tirelireId: 'prime', kind: 'payout', amount: 120000, periodicity: { interval: 12, unit: 'month', anchorDate: '2031-08-10' }, priority: 3 });
    m.plannedFlows.push({ id: 'f-prime', name: 'Prime', kind: 'income', amount: 120000, accountId: 'acc-principal', periodicity: { interval: 12, unit: 'month', anchorDate: '2031-08-10' }, dateWindowDays: 5, action: { tirelireId: 'prime' } });
    const b = bloc(lire(m, { tirelires: ['prime'] }), 'adjustments');
    expect(b.values.awaitingReserves).toEqual([expect.objectContaining({ tirelireId: 'prime' })]);
    expect(b.actions).toBe(b.values.dueDates.length + b.values.shortfalls.length + b.values.proposals.length + b.values.warnings.length);
  });
  it('à ajuster : une réponse donnée n’est plus un point à faire (point 9)', () => {
    const b = bloc(readReport(exampleLedger(), GENERAL, '2026-10-15'), 'adjustments');
    expect(b.values.dueDates.filter((d) => d.answer)).toHaveLength(1);
    expect(b.actions).toBe(b.values.dueDates.length - 1 + b.values.shortfalls.length + b.values.lifestyle.length + b.values.proposals.filter((p) => !('answer' in p) || !p.answer).length + b.values.warnings.length);
  });
});

describe('[niveau 2] #628 · le périmètre (points 12 à 14)', () => {
  const l = foyer();
  const entier = lire(l);
  const total = (scope: ReportPattern['scope'], de = l) => {
    const v = readReport(de, patron([{ block: 'durationTotals' }], scope), JOUR).blocks[0];
    return v?.block === 'durationTotals' && v.status === 'read' ? { income: v.values.total.income, expense: v.values.total.expense, setAside: v.values.total.setAside, takenBack: v.values.total.takenBack } : v?.status;
  };
  it('tous les comptes du projet : les blocs qui lisent des opérations sont ceux du projet entier (point 13)', () => {
    const tous = lire(l, { accounts: l.accounts.map((a) => a.id) });
    for (const id of OPERATIONS) expect(tous.blocks.find((b) => b.block === id), id).toEqual(entier.blocks.find((b) => b.block === id));
  });
  it('une opération ventilée ne compte que pour sa part désignée ; désignée deux fois, elle compte une fois (point 13)', () => {
    expect(total({ categories: ['marche'] })).toMatchObject({ expense: 5 * 6000 });
    expect(total({ tirelires: ['courses'] })).toMatchObject({ expense: 5 * 6000 });
    expect(total({ categories: ['marche'], tirelires: ['courses'] })).toMatchObject({ expense: 5 * 6000 });
    expect(total({ categories: ['marche'], accounts: ['acc-principal'] })).toEqual(total({ accounts: ['acc-principal'] }));
  });
  it('une catégorie désigne ses sous-catégories (point 12)', () => {
    expect(total({ categories: ['maison'] })).toEqual({ income: 0, expense: 3 * 70000 + 2 * 72000 + 5 * 4000, setAside: 0, takenBack: 0 });
  });
  it('un flux désigné qui a été révisé garde ses opérations d’avant et d’après (point 13)', () => {
    expect(total({ flows: ['f-loyer'] })).toMatchObject({ income: 0, expense: 3 * 70000 + 2 * 72000 });
    expect(total({ flows: [LOYER_REVISE] })).toMatchObject({ expense: 2 * 72000 });
  });
  it('un virement entre par l’un de ses comptes, sa tirelire ou son flux (point 12)', () => {
    expect(total({ accounts: ['livret'] })).toEqual({ income: 0, expense: 0, setAside: 5 * 20000 + 3300, takenBack: 15000 });
    expect(total({ accounts: ['reserve'] })).toMatchObject({ setAside: 25000, takenBack: 0 });
    expect(total({ tirelires: ['voyage'] })).toMatchObject({ setAside: 68000, takenBack: 15000 });
    expect(total({ flows: ['f-ordre'] })).toMatchObject({ setAside: 5 * 20000, takenBack: 0 });
  });
  it('chaque total est la somme des lignes retenues, dans les blocs de virements et de catégories aussi (point 13)', () => {
    const r = lire(l, { tirelires: ['voyage'] });
    expect(bloc(r, 'tirelireTransfers').values).toMatchObject({ tirelires: [{ tirelireId: 'voyage' }], unattributed: { count: 0 } });
    expect(bloc(r, 'regularTransfers').values.destinations.map((d) => d.total)).toEqual([68000]);
    expect(ids(r)).not.toContain('categorySpending');
    const c = bloc(lire(l, { categories: ['maison'] }), 'categorySpending').values;
    // « Maison » compte son loyer, et sa propre part se lit à part, sous elle (#566).
    expect(c.categories.map((x) => [x.categoryId, x.level, x.withoutSubcategory ?? false])).toEqual([['maison', 1, false], ['maison', 2, true], ['loyer', 2, false]]);
    expect(c.unclassified.count).toBe(0);
  });
  it('le budget entier : les revenus ne s’y lisent pas, la marge sous le coussin non plus (point 13)', () => {
    expect(lire(l, { accounts: ['acc-principal'] }).blocks[0]).toEqual(expect.objectContaining({ block: 'incomeSplit', status: 'notApplicable', actions: 0 }));
    const m = foyer();
    m.settings = { ...m.settings, principalCushion: 9_000_000 };
    const propositions = (scope?: ReportPattern['scope']) => {
      const b = lire(m, scope).blocks.find((x) => x.block === 'adjustments');
      return b?.block === 'adjustments' && b.status === 'read' ? b.values.proposals.map((p) => p.code) : [];
    };
    expect(propositions({ accounts: m.accounts.map((a) => a.id), tirelires: m.tirelires.map((t) => t.id) })).toEqual(propositions().filter((c) => c !== 'cushionCut'));
    expect(propositions()).toContain('cushionCut');
  });
  it('les virements permanents d’un compte hors du périmètre : ses lignes retenues et leur somme, sans l’ordre ni son état (point 13)', () => {
    const m = foyer();
    // Une charge payée par le livret, 20 € pour la maison, 10 € pour le loyer.
    m.plannedFlows.push({
      id: 'f-charge', name: 'Charge', kind: 'fixedCharge', amount: -3000, accountId: 'livret', dateWindowDays: 3, periodicity: { interval: 1, unit: 'month', anchorDate: '2031-01-20' },
      action: { allocation: [{ categoryId: 'maison', share: { kind: 'fixed', amount: -2000 } }, { categoryId: 'loyer', share: { kind: 'variable' } }] },
    });
    const carte = (scope?: ReportPattern['scope']) => bloc(lire(m, scope), 'standingTransfers');
    expect(carte().values.accounts[0]).toMatchObject({ requested: 25000, charges: { amount: 3000 } });
    const voyage = carte({ tirelires: ['voyage'] });
    expect(voyage).toMatchObject({ actions: 0, values: { accounts: [{ accountId: 'livret', requested: 12000, breakdown: [{ tirelireId: 'voyage' }], charges: null }] } });
    expect(voyage.values.accounts[0]).not.toHaveProperty('order');
    expect(carte({ categories: ['loyer'] }).values.accounts[0]).toMatchObject({ requested: 1000, breakdown: [], charges: { amount: 1000, lines: [{ flowId: 'f-charge', amount: 1000 }] } });
    expect(carte({ categories: ['loyer'], accounts: ['livret'] }).values).toEqual(carte().values);
  });
  it('le budget face au réel compare les tirelires du périmètre, sur toutes leurs dépenses (point 13)', () => {
    expect(bloc(lire(l, { tirelires: ['courses'] }), 'budgetComparison').values).toEqual(bloc(entier, 'budgetComparison').values);
    expect(ids(lire(l, { categories: ['marche'] }))).not.toContain('budgetComparison');
  });
  it('les périodes complètes et le début de l’historique restent ceux du projet (point 13)', () => {
    const r = readReport(l, patron([{ block: 'durationTotals' }], { accounts: ['reserve'] }), JOUR);
    expect(r.blocks[0]).toMatchObject({ status: 'read', values: { from: '2031-01-02' } });
  });
  it('échéances, attendus et points à revoir : ceux que le périmètre désigne (point 12)', () => {
    expect(ids(lire(l, { tirelires: ['voyage'] }))).not.toContain('upcomingDueDates');
    expect(ids(lire(l, { tirelires: ['voiture'] }))).toContain('upcomingDueDates');
    expect(bloc(entier, 'missingFlows').values.flows.map((f) => f.flowId)).toEqual(['f-paie']);
    expect(ids(lire(l, { flows: ['f-paie'] }))).toEqual(expect.arrayContaining(['missingFlows', 'durationTotals']));
    expect(ids(lire(l, { flows: ['f-loyer'] }))).not.toContain('missingFlows');
  });
  it('un élément inconnu ou retiré est nommé et ne retient rien ; plus rien n’existe : rien n’est retenu (point 14)', () => {
    const m = foyer();
    m.tirelires.push({ id: 'ancienne', name: 'Ancienne', placement: [], openingBalances: [], openingDate: '2031-01-01', deletedAt: '2031-04-01' });
    const r = lire(m, { tirelires: ['ancienne', 'voyage'], flows: ['nulle-part'] });
    expect(r.leftAside).toEqual([
      expect.objectContaining({ kind: 'scopeElement', scopeKind: 'tirelires', id: 'ancienne', reason: 'removed', message: expect.stringContaining('« Ancienne »') }),
      expect.objectContaining({ kind: 'scopeElement', scopeKind: 'flows', id: 'nulle-part', reason: 'unknown' }),
    ]);
    expect(r.blocks).toEqual(lire(m, { tirelires: ['voyage'] }).blocks);
    const rien = lire(m, { tirelires: ['ancienne'] });
    expect(rien.blocks.map((b) => [b.block, b.status])).toEqual([['incomeSplit', 'notApplicable']]);
    expect(rien.actions).toBe(0);
  });
  it('un périmètre sans aucun élément vaut une absence de périmètre (point 14)', () => {
    for (const scope of [{}, { accounts: [], tirelires: [] }]) expect(lire(l, scope).blocks).toEqual(entier.blocks);
  });
});

const JUIN = '2031-06-10';
/** Le loyer révisé en avril est prélevé 760 € au lieu de 720 € en juin ; aucun autre flux ne se contredit. */
function loyerContredit(): Ledger {
  const l = foyer();
  l.operations.push(operation('loyer-06', '2031-06-05', -76000, { plannedFlowId: LOYER_REVISE, plannedDate: '2031-06-05' }));
  l.subOperations.push(part('loyer-06', 0, { categoryId: 'loyer' }));
  return l;
}
const ajustements = (l: Ledger, scope?: ReportPattern['scope']) => {
  const b = readReport(l, { ...REPORT_PATTERNS[0]!, blocks: [{ block: 'adjustments' }], ...(scope ? { scope } : {}) }, JUIN).blocks[0];
  return b?.block === 'adjustments' && b.status === 'read' ? b : undefined;
};
const flux = (l: Ledger, scope?: ReportPattern['scope']) => (ajustements(l, scope)?.values.proposals ?? []).flatMap((p) => (p.code === 'flowAdjustment' ? [p.flowId] : []));

describe('[niveau 2] #628 · les corrections de flux au rapport (#575)', () => {
  const l = loyerContredit();
  it('sans périmètre : celles d’« À ajuster », telles quelles, chacune un point à faire (points 7 et 9)', () => {
    const a = readToAdjust(l, JUIN);
    expect(flux(l)).toContain(LOYER_REVISE);
    expect(ajustements(l)!.values.proposals).toEqual(a.proposals);
    const v = ajustements(l)!.values;
    expect(ajustements(l)!.actions).toBe([...v.dueDates, ...v.proposals].filter((x) => !x.answer).length + v.shortfalls.length + v.warnings.length);
  });
  it('avec un périmètre : par le flux, sa version d’avant, son compte ou la catégorie de sa part, contenue comprise (point 12)', () => {
    for (const scope of [{ flows: [LOYER_REVISE] }, { flows: ['f-loyer'] }, { accounts: ['acc-principal'] }, { categories: ['loyer'] }, { categories: ['maison'] }])
      expect(flux(l, scope), JSON.stringify(scope)).toContain(LOYER_REVISE);
    expect(ajustements(l, { flows: ['f-loyer'] })).toMatchObject({ actions: 1, values: { dueDates: [], shortfalls: [], proposals: [{ code: 'flowAdjustment', flowId: LOYER_REVISE }], warnings: [] } });
    for (const scope of [{ flows: ['f-paie'] }, { accounts: ['reserve'] }, { categories: ['marche'] }, { tirelires: ['voyage'] }]) expect(flux(l, scope), JSON.stringify(scope)).not.toContain(LOYER_REVISE);
  });
  it('un virement par l’un de ses deux comptes ou une tirelire de ses parts ; désigné deux fois, il compte une fois (points 12 et 13)', () => {
    const m = foyer();
    m.operations.push(operation('ordre-06', '2031-06-03', -26000, { transferAccountId: 'livret', plannedFlowId: 'f-ordre', plannedDate: '2031-06-03' }));
    for (const scope of [{ accounts: ['livret'] }, { accounts: ['acc-principal'] }, { tirelires: ['voyage'] }, { tirelires: ['voiture'] }, { flows: ['f-ordre'], accounts: ['livret'], tirelires: ['voyage'] }])
      expect(flux(m, scope).filter((id) => id === 'f-ordre'), JSON.stringify(scope)).toHaveLength(1);
    expect(flux(m, { tirelires: ['courses'] })).not.toContain('f-ordre');
  });
  it('un flux désigné révisé deux fois garde la correction de sa dernière version (D51)', () => {
    const m = loyerContredit();
    const mai = flowVersionKey(LOYER_REVISE, '2031-05-01');
    const f = m.plannedFlows.find((x) => x.id === LOYER_REVISE)!;
    m.plannedFlows.push({ ...f, id: mai, activeFrom: '2031-05-01', periodicity: { ...f.periodicity, anchorDate: '2031-05-05' } });
    f.activeTo = '2031-04-30';
    for (const o of m.operations) if (o.plannedFlowId === LOYER_REVISE && o.plannedDate! >= '2031-05-01') o.plannedFlowId = mai;
    expect(flux(m, { flows: ['f-loyer'] })).toEqual([mai]);
  });
});

describe('[niveau 1] #628 · I3 · chaque usage seul (point 15)', () => {
  it('un projet vide : aucun bloc', () => expect(lire(emptyLedger())).toMatchObject({ blocks: [], leftAside: [], actions: 0 }));
  it('un budget sans opérations : les seuls blocs que le budget fait lire et « À ajuster »', () => {
    const r = lire(budget());
    const lus = ids(r);
    expect(lus).toEqual(expect.arrayContaining(['incomeSplit', 'standingTransfers', 'upcomingDueDates']));
    expect(lus.filter((id) => !DU_BUDGET.includes(id) && id !== 'adjustments')).toEqual([]);
    // Rien n'y attend un import : chaque bloc conclut.
    for (const b of r.blocks) expect([b.status, b.missing], b.block).toEqual(['read', []]);
  });
  it('des opérations sans budget ni tirelire : les comptes seuls, le règlement d’un compte tiers et le manque d’un compte', () => {
    const l = foyer();
    l.tirelires = [];
    l.needs = [];
    l.plannedFlows = [];
    l.subOperations = l.subOperations.map(({ tirelireId: _t, ...s }) => s);
    l.operations = l.operations.map(({ plannedFlowId: _f, plannedDate: _d, ...o }) => o as Operation);
    expect(ids(lire(l))).toEqual([...OPERATIONS]);
    // Sans aucun solde connu non plus, rien ne demande d'en saisir un.
    expect(ids(lire({ ...l, accounts: l.accounts.map(({ openingBalance: _o, ...a }) => a) }))).toEqual([...OPERATIONS]);
    l.operations.push(operation('avance', '2031-05-02', -4000, { accountId: 'proche' }));
    expect(ids(lire(l))).toEqual([...OPERATIONS, 'oneOffTransfers', 'adjustments']);
    expect(bloc(lire(l), 'adjustments').values).toMatchObject({ dueDates: [], shortfalls: [{ kind: 'account', id: 'proche' }], awaitingReserves: [], proposals: [], warnings: [] });
    expect(bloc(lire(l), 'tirelireTransfers').values.tirelires).toEqual([]);
    for (const b of lire(l).blocks) expect(b.status, b.block).toBe('read');
  });
});

it('[niveau 4] #628 · le Bilan se lit comme avant quand aucun périmètre n’est donné', () => {
  const l = foyer();
  const periods = durationPeriods(l, JOUR, { periods: 6 });
  const v = bloc(lire(l), 'budgetComparison').values;
  const { lines } = readBudgetComparison(l, periods, 6, JOUR);
  expect(v.tirelires.map((t) => t.average)).toEqual(lines.filter((x) => x.review.tirelireId && !x.review.categoryId && x.review.target !== undefined).map((x) => x.average));
});
