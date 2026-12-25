/** Le grand livre de l'exemple de #817, pour ses tests : données inventées (D84). */
import { applyPatchToLedger, emptyLedger, normalizeLabel, runPipeline, type Id, type ISODate, type Ledger, type Operation, type PlannedFlow } from '../src/index.js';

export const op = (id: Id, date: ISODate, amount: number, accountId = 'acc-principal', label = 'VIR LIVRET EXEMPLE', plus: Partial<Operation> = {}): Operation => ({ id, accountId, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated', ...plus });

export const ordre = (amount = -25000): PlannedFlow => ({
  id: 'ordre',
  name: 'Virement Livret',
  kind: 'transfer',
  amount,
  accountId: 'acc-principal',
  counterpartAccountId: 'livret',
  periodicity: { interval: 1, unit: 'month', anchorDate: '2026-08-01' },
  dateWindowDays: 5,
  amountTolerance: { pct: 20 },
  labelPattern: 'VIR LIVRET EXEMPLE',
  action: { allocation: [{ tirelireId: 'epargne', share: { kind: 'fixed', amount: -20000 } }, { tirelireId: 'vacances', share: { kind: 'fixed', amount: -5000 } }] },
});

/** Le grand livre de l'issue, les opérations données passées à l'import. */
export function livre(operations: Operation[], flux: PlannedFlow[] = [ordre()], plus: Partial<Ledger> = {}): Ledger {
  let l: Ledger = {
    ...emptyLedger(),
    accounts: [
      { id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: 300000, openingDate: '2026-08-01' },
      { id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2026-08-01' },
    ],
    tirelires: [
      { id: 'epargne', name: 'Épargne', placement: [{ accountId: 'livret', share: { kind: 'variable' } }], openingDate: '2026-08-01', openingBalances: [], rollover: [{ mode: 'unlimited' }] },
      { id: 'vacances', name: 'Vacances', placement: [{ accountId: 'livret', share: { kind: 'variable' } }], openingDate: '2026-08-01', openingBalances: [], rollover: [{ mode: 'unlimited' }] },
    ],
    needs: [
      { id: 'b-epargne', tirelireId: 'epargne', name: 'Épargne', kind: 'goal', amount: 1000000, monthlyAmount: 20000, priority: 30 },
      { id: 'b-vacances', tirelireId: 'vacances', name: 'Vacances', kind: 'recurring', amount: 5000, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-08-01' }, priority: 20 },
    ],
    plannedFlows: flux,
    operations,
    ...plus,
  };
  runPipeline(l, '2026-01-01', '2027-12-31', (p) => (l = applyPatchToLedger(l, p)));
  return l;
}
