// Tests du codeur de #1099, tour 2 : comment ce qui compte déjà se répartit entre les opérations en attente (« Fait quand », 7).
// Tout y est inventé (D84), sur l'exemple (D108).
import { describe, expect, it } from 'vitest';
import { alive, applyPatchToLedger, bilanPeriods, correctPlannedOperation, exampleLedger, forecastFromReading, JOUR_DE_L_EXEMPLE, normalizeLabel, addDays, type Ledger, type Operation, type PendingOperation } from '../src/index.js';
import { P } from './banque-1000-essai.js';

const LU = JOUR_DE_L_EXEMPLE;
const E = 'acc-enfants';
const fin = bilanPeriods(exampleLedger(), LU)[0]!.end;
const attend = (label: string, amount: number, date = LU): PendingOperation => ({ date, label, amount });
const ligne = (id: string, amount: number, plus: Partial<Operation> = {}): Operation => ({ id, accountId: P, date: LU, label: 'Noté', normalizedLabel: normalizeLabel('Noté'), amount, origin: 'manual', state: 'locked', ...plus });
const plus = (l: Ledger, ...ops: Operation[]): Ledger => ({ ...l, operations: [...l.operations, ...ops] });
const comptent = (l: Ledger, listes: Record<string, PendingOperation[]>, n = 0) => {
  const avec = { ...l, pending: Object.entries(listes).map(([accountId, operations]) => ({ accountId, readOn: LU, operations })) };
  return forecastFromReading(avec, bilanPeriods(avec, LU)[n]!, LU).accounts.flatMap((a) => a.movements.filter((m) => m.origin === 'attente').map((m) => `${a.id} ${m.label} ${m.amount}`)).sort();
};
const ordres = <T,>(xs: T[]): T[][] => (xs.length < 2 ? [xs] : xs.flatMap((x, i) => ordres([...xs.slice(0, i), ...xs.slice(i + 1)]).map((r) => [x, ...r])));

describe('[niveau 4] #1099 · 7 · ce qui compte déjà se répartit entre les opérations en attente', () => {
  it('dans tous les ordres de la liste, les mêmes comptent, et le moins possible', () => {
    const caf = attend('VIR CAF', 10_000);
    const liste = [caf, attend('VIR PAUL', 10_000), attend('VIR JEANNE', 10_000), attend('VIR PAUL', 10_000, addDays(LU, 1))];
    const attendus: Array<[Ledger, number]> = [
      [exampleLedger(), 3],
      [plus(exampleLedger(), ligne('s1', 10_000)), 2],
      [plus(exampleLedger(), ligne('s1', 10_000), ligne('x1', 10_000, { label: 'VIR PAUL', normalizedLabel: 'VIR PAUL', origin: 'imported', state: 'untreated' })), 1],
    ];
    for (const [l, n] of attendus) {
      const lus = ordres(liste).map((o) => comptent(l, { [P]: o }));
      expect(lus[0]).toHaveLength(n);
      expect(new Set(lus.map(String)).size).toBe(1);
    }
  });

  it('un virement écarte une opération en attente sur chacun de ses deux comptes, et une seule', () => {
    for (const origin of ['manual', 'imported'] as const) {
      const l = plus(exampleLedger(), ligne('v1', -5_000, { transferAccountId: E, origin }));
      expect(comptent(l, { [P]: [attend('VIR', -5_000)], [E]: [attend('VIR', 5_000)] })).toEqual([]);
      expect(comptent(l, { [P]: [attend('VIR', -5_000), attend('VIR', -5_000)], [E]: [attend('VIR', 5_000), attend('VIR', 5_000)] })).toEqual([`${E} VIR 5000`, `${P} VIR -5000`]);
    }
  });

  it('un virement prévu qu’une saisie corrige : une par compte, au montant prévu ou au montant corrigé, jamais les deux', () => {
    const base = exampleLedger();
    const f = alive(base.plannedFlows).find((x) => x.kind === 'transfer' && x.counterpartAccountId === 'acc-livret' && x.labelPattern)!;
    const date = addDays(fin, 1);
    const l = applyPatchToLedger(base, correctPlannedOperation(base, f.id, date, f.amount - 1_000, date));
    const depart = (amount: number) => attend(f.labelPattern!, amount, date);
    const arrivee = (amount: number) => attend('RECU', -amount, date);
    for (const montant of [f.amount, f.amount - 1_000]) expect(comptent(l, { [P]: [depart(montant)], 'acc-livret': [arrivee(montant)] }, 1)).toEqual([]);
    for (const o of ordres([f.amount, f.amount - 1_000])) expect(comptent(l, { [P]: o.map(depart), 'acc-livret': o.map(arrivee) }, 1)).toHaveLength(2);
    // Masqué, il ne compte nulle part : ce que la banque annonce compte.
    const masque = applyPatchToLedger(base, correctPlannedOperation(base, f.id, date, 0, date));
    expect(comptent(masque, { [P]: [depart(f.amount)], 'acc-livret': [arrivee(f.amount)] }, 1)).toHaveLength(2);
  });
});
