/** Des livrets, chacun avec sa tirelire et son ordre, pour le harnais de #1029 : données inventées (D84). */
import { MAIN_ACCOUNT_ID, emptyLedger, type Ledger, type PlannedFlow } from '@tirelire/core';

export interface Livret {
  id: string;
  /** Ce que le budget demande par mois. */
  demande: number;
  /** Ce que l'ordre enregistré vire ; sans lui, l'ordre est à créer. */
  vire?: number;
  /** L'ordre est gardé tel quel (D20). */
  garde?: true;
}

const mensuel = { interval: 1, unit: 'month' as const, anchorDate: '2026-01-01' };

export function livrets(liste: Livret[]): Ledger {
  const l = emptyLedger({ periodStartDay: 1, orderRounding: 500 });
  l.accounts = [{ id: MAIN_ACCOUNT_ID, name: 'Courant', kind: 'principal', openingBalance: 0, openingDate: '2026-01-01' }];
  l.plannedFlows.push({ id: 'paie', name: 'Paie', kind: 'income', amount: 900000, accountId: MAIN_ACCOUNT_ID, periodicity: mensuel, dateWindowDays: 5 });
  liste.forEach(({ id, demande, vire, garde }, i) => {
    l.accounts.push({ id, name: `Livret ${id}`, kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01' });
    l.tirelires.push({ id: `t-${id}`, name: `Tirelire ${id}`, placement: [{ accountId: id, share: { kind: 'variable' } }], openingBalances: [], openingDate: '2026-01-01' });
    l.needs.push({ id: `b-${id}`, tirelireId: `t-${id}`, kind: 'recurring', amount: demande, periodicity: mensuel, priority: 10 + i });
    if (vire === undefined) return;
    const ordre: PlannedFlow = { id: `o-${id}`, name: `Virement ${id}`, kind: 'transfer', amount: -vire, accountId: MAIN_ACCOUNT_ID, counterpartAccountId: id, periodicity: mensuel, dateWindowDays: 5, labelPattern: `VIR ${id}`.toUpperCase(), action: { allocation: [{ tirelireId: `t-${id}`, share: { kind: 'fixed', amount: -vire } }] } };
    l.plannedFlows.push(garde ? { ...ordre, kept: { amount: demande, parts: [{ tirelireId: `t-${id}`, amount: demande }] } } : ordre);
  });
  return l;
}

/** `n` livrets en place, nommés p1 à pn. */
export const enPlace = (n: number): Livret[] => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, demande: 10000, vire: 10000 }));
