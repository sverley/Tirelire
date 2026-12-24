/** Ce que #629 ajoute au rapport du cœur : l'essentiel en tête, le nombre d'ordres par état, la marge sous le coussin. Données inventées (D84). */
import { describe, expect, it } from 'vitest';
import { REPORT_PATTERNS, emptyLedger, readReport, type Ledger, type ReportPattern } from '../src/index.js';
import { JOUR, budget, comptes, foyer } from './rapport-628-foyer.js';

const GENERAL = REPORT_PATTERNS[0]!;
const lire = (l: Ledger, blocks: ReportPattern['blocks'] = GENERAL.blocks) => readReport(l, { ...GENERAL, blocks }, JOUR);
/** Le budget dont le seul ordre demandé est en place : une tirelire, un ordre du même montant. */
function enPlace(): Ledger {
  const l = budget();
  l.needs = l.needs.filter((n) => n.id === 'b-voyage');
  l.plannedFlows = l.plannedFlows.filter((f) => f.id === 'f-ordre').map((f) => ({ ...f, amount: -12000, periodicity: { ...f.periodicity, anchorDate: '2031-05-20' }, action: { allocation: [{ tirelireId: 'voyage', share: { kind: 'variable' as const } }] } }));
  return l;
}

describe('[niveau 4] #629 · l’essentiel du rapport, au cœur (points 2 et 3)', () => {
  it('des points à faire : leur total, et chaque bloc qui en a, une fois', () => {
    const r = lire(foyer(), [...GENERAL.blocks, { block: 'missingFlows' }]);
    expect(r.headline.state).toBe('toDo');
    expect(r.headline.blocks.map((b) => b.block)).toEqual([...new Set(r.blocks.filter((b) => b.actions).map((b) => b.block))]);
    expect(r.headline.blocks.reduce((s, b) => s + b.actions, 0)).toBe(r.actions);
  });
  it('tout est en place : seulement avec un ordre du budget, et tous les soldes connus, même si le patron n’en parle pas', () => {
    const l = enPlace();
    const blocs = [{ block: 'standingTransfers' }];
    expect(lire(l, blocs)).toMatchObject({ actions: 0, headline: { state: 'allInPlace', missing: [] } });
    delete l.accounts[1]!.openingBalance;
    delete l.accounts[1]!.openingDate;
    expect(lire(l, blocs).headline).toMatchObject({ state: 'nothingKnown', missing: [{ reason: 'unknownBalance', accountId: 'livret' }] });
  });
  it('sans budget, ou vide, rien n’est dit en place', () => {
    expect(lire(emptyLedger()).headline).toEqual({ state: 'nothingKnown', blocks: [], missing: [] });
    const l = { ...comptes(), operations: foyer().operations.filter((o) => o.id === 'loyer-05') };
    expect(lire(l, [{ block: 'durationTotals' }]).headline).toMatchObject({ state: 'nothingKnown', missing: [{ reason: 'completePeriods' }] });
  });
  it('les ordres par état, et la marge face au coussin', () => {
    const lu = (l: Ledger) => Object.fromEntries(lire(l).blocks.map((b) => [b.block, b.status === 'read' ? b.values : undefined])) as Record<string, any>;
    expect(lu(enPlace())['standingTransfers'].counts).toEqual({ toUpdate: 0, inPlace: 1, kept: 0 });
    const l = budget();
    expect(lu(l)['standingTransfers'].counts.toUpdate).toBe(1);
    expect(lu(l)['incomeSplit'].underCushion).toBe(false);
    l.settings = { ...l.settings, principalCushion: 9_000_000 };
    expect(lu(l)['incomeSplit'].underCushion).toBe(true);
  });
});
