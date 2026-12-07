/**
 * Tests de #510 : le rapport d'import nomme les opérations que cet import a rapprochées d'office, une entrée
 * par opération, autant que le nombre qu'il donne. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { applyPatchToLedger, designateTransfer, emptyLedger, euros, normalizeLabel, runPipeline, type Ledger, type Operation, type PlannedFlow } from '../src/index.js';

const CC = 'acc-principal';
const LIVRET = 'acc-livret';

function op(id: string, accountId: string, date: string, label: string, amount: number): Operation {
  return { id, accountId, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated' };
}

function flux(id: string, name: string, amount: number, anchorDate: string, over: Partial<PlannedFlow> = {}): PlannedFlow {
  return { id, name, kind: 'fixedCharge', accountId: CC, amount, dateWindowDays: 5, periodicity: { interval: 1, unit: 'month', anchorDate }, ...over };
}

describe('#510 · le rapport nomme les rapprochements d’office', () => {
  it('[niveau 4] deux opérations rapprochées d’office, une proposition et un virement apparié : la liste nomme les deux premières, et seulement elles', () => {
    let l: Ledger = emptyLedger();
    l.accounts.push(
      { id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(2000), openingDate: '2025-12-31' },
      { id: LIVRET, name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2025-12-31' },
    );
    l.plannedFlows.push(
      flux('abo', 'Abonnement musique', -euros(20), '2026-01-05', { labelPattern: 'ABONNEMENT' }),
      flux('loyer', 'Loyer', -euros(600), '2026-01-01', { labelPattern: 'LOYER' }),
      flux('sport', 'Salle de sport', -euros(30), '2026-01-10'),
    );
    l.operations.push(
      op('o-abo', CC, '2026-01-06', 'PRLV ABONNEMENT MUSIQUE', -euros(20)),
      op('o-loyer', CC, '2026-01-02', 'PRLV LOYER JANVIER', -euros(600)),
      op('o-sport', CC, '2026-01-11', 'CB SALLE SPORT', -euros(30)),
      op('d', CC, '2026-01-20', 'VIR SEPA MISE DE COTE', -euros(100)),
    );
    l = applyPatchToLedger(l, designateTransfer(l, 'd', LIVRET));
    l.operations.push(op('c', LIVRET, '2026-01-21', 'VIR RECU', euros(100)));
    const r = runPipeline(l, '2026-01-01', '2026-01-31', (p) => (l = applyPatchToLedger(l, p)));
    expect(r.transfersPaired).toBe(1);
    expect(r.proposals.map((p) => p.flowId)).toEqual(['sport']);
    expect(r.autoMatched).toBe(2);
    expect(r.autoMatchedList).toHaveLength(r.autoMatched);
    expect(r.autoMatchedList.map((m) => [m.operationId, m.date, m.label, m.amount, m.flowId, m.flowName, m.expectedDate]).sort()).toEqual(
      [
        ['o-abo', '2026-01-06', 'PRLV ABONNEMENT MUSIQUE', -euros(20), 'abo', 'Abonnement musique', '2026-01-05'],
        ['o-loyer', '2026-01-02', 'PRLV LOYER JANVIER', -euros(600), 'loyer', 'Loyer', '2026-01-01'],
      ].sort(),
    );
  });

  it('[niveau 4] rien rapproché d’office : liste vide, nombre nul', () => {
    const l = emptyLedger();
    l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: 0, openingDate: '2025-12-31' });
    const r = runPipeline(l, '2026-01-01', '2026-01-31', (p) => applyPatchToLedger(l, p));
    expect([r.autoMatched, r.autoMatchedList]).toEqual([0, []]);
  });
});
