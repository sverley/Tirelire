/** Les corrections de flux (#575) dans le bloc « Montants du budget à revoir » du rapport (#628, points 7, 9, 12 et 13), sur un foyer inventé (D84). */
import { describe, expect, it } from 'vitest';
import { REPORT_PATTERNS, flowVersionKey, readReport, readToAdjust, type Ledger, type ReportPattern } from '../src/index.js';
import { LOYER_REVISE, foyer, operation, part } from './rapport-628-foyer.js';

const JUIN = '2031-06-10';
/** Le loyer révisé en avril est prélevé 760 € au lieu de 720 € en juin ; aucun autre flux ne se contredit. */
function loyerContredit(): Ledger {
  const l = foyer();
  l.operations.push(operation('loyer-06', '2031-06-05', -76000, { plannedFlowId: LOYER_REVISE, plannedDate: '2031-06-05' }));
  l.subOperations.push(part('loyer-06', 0, { categoryId: 'loyer' }));
  return l;
}
const bloc = (l: Ledger, scope?: ReportPattern['scope']) => {
  const b = readReport(l, { ...REPORT_PATTERNS[0]!, blocks: [{ block: 'adjustments' }], ...(scope ? { scope } : {}) }, JUIN).blocks[0];
  return b?.block === 'adjustments' && b.status === 'read' ? b : undefined;
};
const flux = (l: Ledger, scope?: ReportPattern['scope']) => (bloc(l, scope)?.values.proposals ?? []).flatMap((p) => (p.code === 'flowAdjustment' ? [p.flowId] : []));

describe('[niveau 4] #628 · les corrections de flux au rapport (#575)', () => {
  const l = loyerContredit();
  it('sans périmètre : celles d’« À ajuster », telles quelles, chacune un point à faire (points 7 et 9)', () => {
    const a = readToAdjust(l, JUIN);
    expect(flux(l)).toContain(LOYER_REVISE);
    expect(bloc(l)!.values.proposals).toEqual(a.proposals);
    const v = bloc(l)!.values;
    expect(bloc(l)!.actions).toBe([...v.dueDates, ...v.proposals].filter((x) => !x.answer).length + v.shortfalls.length + v.warnings.length);
  });
  it('avec un périmètre : par le flux, sa version d’avant, son compte ou la catégorie de sa part, contenue comprise (point 12)', () => {
    for (const scope of [{ flows: [LOYER_REVISE] }, { flows: ['f-loyer'] }, { accounts: ['acc-principal'] }, { categories: ['loyer'] }, { categories: ['maison'] }])
      expect(flux(l, scope), JSON.stringify(scope)).toContain(LOYER_REVISE);
    expect(bloc(l, { flows: ['f-loyer'] })).toMatchObject({ actions: 1, values: { dueDates: [], shortfalls: [], proposals: [{ code: 'flowAdjustment', flowId: LOYER_REVISE }], warnings: [] } });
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
