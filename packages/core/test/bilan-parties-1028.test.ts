/** #1028 (D101) — le rapport a trois parties, et compte à part les points à faire et les points à ajuster. */
import { describe, expect, it } from 'vitest';
import { composableBlocks, exampleLedger, JOUR_DE_L_EXEMPLE, REPORT_BLOCKS, REPORT_PARTS, REPORT_PATTERNS, readReport, reportCatalogue, type ReportPattern } from '../src/index.js';

const GENERAL = REPORT_PATTERNS[0]!;
const lire = (blocks: ReportPattern['blocks'] = GENERAL.blocks) => readReport(exampleLedger(), { ...GENERAL, blocks }, JOUR_DE_L_EXEMPLE);
const ORDRE = ['observed', 'toDo', 'toAdjust'];

describe('[niveau 4] #1028 · les parties et les deux nombres', () => {
  it('trois parties, dans l’ordre, chaque bloc dans une seule (points 1 et 11)', () => {
    expect(reportCatalogue().parts).toEqual({ observed: 'Ce qui se constate', toDo: 'À faire', toAdjust: 'À ajuster' });
    expect(Object.keys(REPORT_PARTS)).toEqual(ORDRE);
    expect(Object.fromEntries(composableBlocks().map((g) => [g.part, g.blocks.map((b) => b.id)]))).toEqual({
      observed: ['incomeSplit', 'upcomingDueDates', 'goalProgress', 'durationTotals', 'tirelireTransfers', 'regularTransfers', 'categorySpending', 'budgetComparison'],
      toDo: ['standingTransfers', 'oneOffTransfers', 'transfersToConfirm', 'missingFlows'],
      toAdjust: ['adjustments'],
    });
  });
  it('les modèles fournis rangent leurs blocs partie par partie (point 7)', () => {
    for (const p of REPORT_PATTERNS) {
      const rangs = p.blocks.map((b) => ORDRE.indexOf(REPORT_BLOCKS.find((d) => d.id === b.block)!.part));
      expect(rangs, p.id).toEqual([...rangs].sort((a, b) => a - b));
    }
  });
  it('un bloc qui constate ne porte aucun point ; les deux nombres sont à part et leur somme est le total (points 2 et 11)', () => {
    const r = lire();
    expect(r.blocks.filter((b) => b.part === 'observed' && b.actions)).toEqual([]);
    const somme = (part: string) => r.headline.blocks.filter((b) => b.part === part).reduce((s, b) => s + b.actions, 0);
    expect([r.headline.toDo, r.headline.toAdjust]).toEqual([somme('toDo'), somme('toAdjust')]);
    expect(r.headline.toDo).toBeGreaterThan(0);
    expect(r.headline.toAdjust).toBeGreaterThan(0);
    expect(r.headline.toDo + r.headline.toAdjust).toBe(r.actions);
  });
  it('un modèle personnel garde son ordre et sa partie par bloc (points 3, 6 et 9)', () => {
    const r = lire([{ block: 'adjustments' }, { block: 'standingTransfers' }, { block: 'durationTotals' }]);
    expect(r.blocks.map((b) => [b.block, b.part])).toEqual([['adjustments', 'toAdjust'], ['standingTransfers', 'toDo'], ['durationTotals', 'observed']]);
    expect(r.headline.blocks.map((b) => b.block)).toEqual(['adjustments', 'standingTransfers']);
  });
});
