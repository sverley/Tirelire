/** Des ordres vers un même compte, chacun pour ses tirelires (#844) : données inventées (D84). */
import { MAIN_ACCOUNT_ID, emptyLedger, type AllocationLine, type Ledger, type PlannedFlow } from '@tirelire/core';

export const LECTURE_844 = '2026-06-10';
const mensuel = { interval: 1, unit: 'month' as const, anchorDate: '2026-01-01' };

/** Un livret, une tirelire par ordre : son nom, ce que le budget lui demande, ce que son ordre vire. */
export function ranges(lignes: Array<{ id: string; nom: string; demande: number; vire?: number; garde?: true }>): Ledger {
  const l = emptyLedger({ periodStartDay: 1, orderRounding: 500 });
  l.accounts = [
    { id: MAIN_ACCOUNT_ID, name: 'Courant', kind: 'principal', openingBalance: 0, openingDate: '2026-01-01' },
    { id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01' },
  ];
  l.plannedFlows.push({ id: 'paie', name: 'Paie', kind: 'income', amount: 900000, accountId: MAIN_ACCOUNT_ID, periodicity: mensuel, dateWindowDays: 5 });
  lignes.forEach(({ id, nom, demande, vire, garde }, i) => {
    l.tirelires.push({ id, name: nom, placement: [{ accountId: 'livret', share: { kind: 'variable' } }], openingBalances: [], openingDate: '2026-01-01' });
    l.needs.push({ id: `b-${id}`, tirelireId: id, kind: 'recurring', amount: demande, periodicity: mensuel, priority: 10 + i });
    if (vire === undefined) return;
    const allocation: AllocationLine[] = [{ tirelireId: id, share: { kind: 'fixed', amount: -vire } }];
    const f: PlannedFlow = { id: `ordre-${id}`, name: `Virement ${nom}`, kind: 'transfer', amount: -vire, accountId: MAIN_ACCOUNT_ID, counterpartAccountId: 'livret', periodicity: mensuel, dateWindowDays: 5, labelPattern: `VIR ${id}`.toUpperCase(), action: { allocation } };
    l.plannedFlows.push(garde ? { ...f, kept: { amount: demande, parts: [{ tirelireId: id, amount: demande }] } } : f);
  });
  return l;
}
