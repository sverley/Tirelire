/** Les fichiers inventés des harnais de #1050 (D84). */
import { emptyLedger, euros, type Ledger, type Tirelire } from '../src/index.js';
import { operation } from './rapport-628-foyer.js';

export const JOUR = '2031-05-01';
export const AVRIL = '2031-04-30';
const mensuel = (anchorDate: string) => ({ interval: 1, unit: 'month' as const, anchorDate });

/** Une opération prévue sur la tirelire, une fois l'an, à cette date. */
export function attendue(l: Ledger, date: string, montant: number): void {
  l.plannedFlows.push({ id: `f-${date}`, name: 'Attendue', kind: montant < 0 ? 'fixedCharge' : 'income', accountId: 'acc-principal', action: { tirelireId: 't' }, amount: euros(montant), periodicity: { interval: 1, unit: 'year', anchorDate: date }, dateWindowDays: 5 });
}

/** Une tirelire dotée de 300 € par mois depuis janvier, 10 € dépensés en avril, une charge de 40 € attendue depuis le 28 avril. */
export function cas(report: NonNullable<Tirelire['rollover']>[number], { attendu = -40, depense = -10, reserve = false } = {}): Ledger {
  const l = emptyLedger({ periodStartDay: 1, principalCushion: 0 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte principal', kind: 'principal', openingBalance: euros(2000), openingDate: '2031-01-01' });
  l.tirelires.push({ id: 't', name: 'Dotée', placement: [{ accountId: 'acc-principal', share: { kind: 'variable' } }], openingBalances: [], openingDate: '2031-01-01', rollover: [report] });
  l.needs.push({ id: 'b', tirelireId: 't', kind: 'recurring', amount: euros(300), periodicity: mensuel('2031-01-01'), priority: 10 });
  if (reserve) l.needs.push({ id: 'r', tirelireId: 't', kind: 'dueDate', amount: euros(120), periodicity: { interval: 12, unit: 'month', anchorDate: '2032-01-15' }, priority: 5 });
  l.operations.push(operation('x', '2031-04-05', euros(depense), { accountId: 'acc-principal', origin: 'manual' }));
  l.subOperations.push({ id: 'x/0', operationId: 'x', tirelireId: 't', share: { kind: 'variable' } });
  attendue(l, '2031-04-28', attendu);
  return l;
}

/** Une tirelire remise à zéro qui reçoit une location de mars à juin ; le versement d'avril se propose, à confirmer (#626). */
export function saison(): Ledger {
  const l = emptyLedger({ periodStartDay: 1, principalCushion: 0 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte principal', kind: 'principal', openingBalance: euros(2000), openingDate: '2031-01-01' });
  l.tirelires.push({ id: 't', name: 'Location', placement: [], openingBalances: [], openingDate: '2031-01-01', rollover: [{ mode: 'none' }] });
  l.needs.push({ id: 'v', tirelireId: 't', kind: 'payout', amount: euros(2400), periodicity: { interval: 12, unit: 'month', anchorDate: '2031-03-01' }, priority: 10 });
  l.plannedFlows.push({ id: 'ete', name: 'Location', kind: 'income', variable: true, accountId: 'acc-principal', action: { tirelireId: 't' }, amount: euros(600), periodicity: { ...mensuel('2031-03-01'), months: [3, 4, 5, 6] }, dateWindowDays: 5, labelPattern: 'LOCATION' });
  l.operations.push(operation('l-1', '2031-04-10', euros(700), { accountId: 'acc-principal', label: 'LOCATION AVRIL', state: 'untreated' }));
  return l;
}
