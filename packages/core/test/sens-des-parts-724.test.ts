/**
 * #724 · Une part fixe d'un ordre permanent vaut son montant dans le sens de l'ordre, quel que soit le
 * signe écrit. Données inventées (D17).
 */
import { describe, expect, it } from 'vitest';
import {
  applyMatch,
  emptyLedger,
  orderPartsOf,
  orderPartsShown,
  readOrderAllocation,
  resolveShares,
  withPlannedOperations,
  type AllocationLine,
  type Ledger,
  type Operation,
  type PlannedFlow,
} from '../src/index.js';

const fixe = (tirelireId: string, amount: number): AllocationLine => ({ tirelireId, share: { kind: 'fixed', amount } });
const parts = (signe: 1 | -1): AllocationLine[] => [fixe('taxe', signe * 10_000), fixe('eau', signe * 8_000), { tirelireId: 'entretien', share: { kind: 'variable' } }];

function ordre(amount: number, allocation: AllocationLine[], kind: PlannedFlow['kind'] = 'transfer'): PlannedFlow {
  return {
    id: 'f-provisions',
    name: 'Provisions',
    kind,
    amount,
    accountId: 'principal',
    ...(kind === 'transfer' ? { counterpartAccountId: 'reserves' } : {}),
    periodicity: { interval: 1, unit: 'month', anchorDate: '2026-09-05' },
    dateWindowDays: 5,
    action: { allocation },
  };
}

function budget(flow: PlannedFlow): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push(
    { id: 'principal', name: 'Compte principal', kind: 'principal', openingBalance: 100_000, openingDate: '2026-09-01' },
    { id: 'reserves', name: 'Réserves', kind: 'epargne', openingBalance: 0, openingDate: '2026-09-01' },
  );
  for (const [id, name] of [['taxe', 'Taxe foncière'], ['eau', 'Eau'], ['entretien', 'Entretien']] as const)
    l.tirelires.push({ id, name, placement: [{ accountId: 'reserves', share: { kind: 'variable' } }], openingBalances: [], openingDate: '2026-09-01' });
  l.plannedFlows.push(flow);
  return l;
}

const operation = (amount: number): Operation => ({
  id: 'op',
  accountId: 'principal',
  origin: 'imported',
  date: '2026-09-05',
  label: 'PROVISIONS',
  normalizedLabel: 'provisions',
  amount,
  state: 'untreated',
});

/** La reprise d'une occurrence par une opération de `montant` : ce que reçoit chaque part. */
function reprise(flow: PlannedFlow, montant: number): number[] {
  const op = operation(montant);
  const l = budget(flow);
  l.operations.push(op);
  const patch = applyMatch(l, { operationId: 'op', flowId: flow.id, expectedDate: '2026-09-05', expectedAmount: flow.amount, score: 1, auto: false, reasons: [] });
  const montants = resolveShares(montant, patch.subOperations);
  return patch.subOperations.map((s) => montants.get(s.id)!);
}

describe('[niveau 4] #724 · le sens des parts d’un ordre permanent', () => {
  it('une opération qui reprend l’ordre se ventile dans son sens (point 2)', () => {
    for (const signe of [1, -1] as const) {
      expect(reprise(ordre(-30_000, parts(signe)), -30_000)).toEqual([-10_000, -8_000, -12_000]);
      expect(reprise(ordre(-30_000, parts(signe)), -25_000)).toEqual([-10_000, -8_000, -7_000]);
      expect(reprise(ordre(30_000, parts(signe)), 30_000)).toEqual([10_000, 8_000, 12_000]);
    }
  });

  it('l’opération prévue se ventile de même, des deux côtés du virement (points 1 et 3)', () => {
    const prevu = (signe: 1 | -1) => {
      const l = withPlannedOperations(budget(ordre(-30_000, parts(signe))), '2026-09-02', '2026-09-30').ledger;
      const op = l.operations.find((o) => o.accountId === 'principal')!;
      const subs = l.subOperations.filter((s) => s.operationId === op.id);
      const montants = resolveShares(op.amount, subs);
      return { montants: subs.map((s) => montants.get(s.id)), ledger: l };
    };
    expect(prevu(1).montants).toEqual([-10_000, -8_000, -12_000]);
    expect(prevu(1).ledger.subOperations).toEqual(prevu(-1).ledger.subOperations);
  });

  it('les lectures en positif ne dépendent pas du signe écrit (point 1)', () => {
    const [juste, inverse] = [ordre(-30_000, parts(-1)), ordre(-30_000, parts(1))];
    const noms = { tirelires: budget(juste).tirelires, categories: [] };
    expect(readOrderAllocation(30_000, inverse.action!.allocation, noms)).toEqual(readOrderAllocation(30_000, juste.action!.allocation, noms));
    expect(orderPartsOf(inverse.action!.allocation)).toEqual(orderPartsOf(juste.action!.allocation));
    expect(orderPartsShown(inverse, budget(inverse)).map((p) => p.amount)).toEqual([10_000, 8_000, 12_000]);
  });

  it('les parts d’un revenu ou d’une charge fixe gardent le signe écrit', () => {
    expect(reprise(ordre(-30_000, parts(1), 'fixedCharge'), -30_000)).toEqual([10_000, 8_000, -48_000]);
  });
});
