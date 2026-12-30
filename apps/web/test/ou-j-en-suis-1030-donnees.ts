/** Des données inventées (D84) pour le harnais de #1030 : une liste longue dans chaque section d'« Où j'en suis », ce que l'exemple n'a pas. */
import { emptyLedger, euros, type Ledger, type Operation, type PlannedFlow } from '@tirelire/core';

export const LE_20 = '2026-10-20';
const P = 'acc-principal';
const MOIS = (anchorDate: string) => ({ interval: 1, unit: 'month' as const, anchorDate });
const op = (id: string, date: string, amount: number, plus: Partial<Operation> = {}): Operation => ({ id, accountId: P, origin: 'imported', date, label: id, normalizedLabel: id, amount, state: 'untreated', ...plus });

export function fourni(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  const compte = (id: string, name: string, solde?: number, kind: 'principal' | 'epargne' = 'epargne') =>
    l.accounts.push({ id, name, kind, ...(solde === undefined ? {} : { openingBalance: euros(solde), openingDate: '2026-09-30' }) });
  compte(P, 'Compte principal', 9000, 'principal');
  compte('livret', 'Livret', 500);
  compte('reserve', 'Réserve', 200);
  compte('vacances', 'Vacances', 100);
  compte('travaux', 'Travaux', 50);
  compte('decouvert', 'Découvert', -800);
  compte('inconnu', 'Sans solde');
  for (let i = 1; i <= 6; i++) {
    l.tirelires.push({ id: `t${i}`, name: `Projet ${i}`, placement: [], openingBalances: [{ accountId: P, amount: euros(100 * i) }], openingDate: '2026-09-30' });
    l.needs.push({ id: `objectif-${i}`, tirelireId: `t${i}`, kind: 'goal', amount: euros(1000 * i), monthlyAmount: euros(10), priority: 30 } as never);
    l.needs.push({ id: `matelas-${i}`, tirelireId: `t${i}`, kind: 'buffer', amount: euros(120 * i), periodicity: { interval: 12, unit: 'month', anchorDate: '2026-01-01' }, priority: 15 });
  }
  // Une tirelire en manque : plus dépensé qu'elle ne retient.
  l.operations.push(op('gros', '2026-10-02', -euros(700), { state: 'locked' }));
  l.subOperations.push({ id: 's-gros', operationId: 'gros', share: { kind: 'variable' }, tirelireId: 't1' });

  const flux = (id: string, name: string, amount: number, jour: string, plus: Partial<PlannedFlow> = {}) =>
    l.plannedFlows.push({ id, name, kind: 'fixedCharge', amount: euros(amount), accountId: P, periodicity: MOIS(jour), dateWindowDays: 2, activeFrom: '2026-10-01', ...plus });
  // Six charges et un revenu attendus, jamais venus : des deux sens.
  for (let i = 1; i <= 6; i++) flux(`nr${i}`, `Charge ${i}`, -10 * i, '2026-10-05');
  flux('nr-revenu', 'Pension', 45, '2026-10-06', { kind: 'income' });
  // Deux arrivés hors de la fenêtre : deux opérations chacun, pour qu'aucune correction du flux ne parle à leur place (#836).
  for (let i = 1; i <= 2; i++) {
    flux(`hf${i}`, `Cantine ${i}`, -60 - i, '2026-10-03', { labelPattern: `CANTINE${i}` });
    l.operations.push(op(`cantine${i}`, '2026-10-15', -euros(60 + i), { label: `CANTINE${i}`, normalizedLabel: `CANTINE${i}` }));
    l.operations.push(op(`cantine${i}-bis`, '2026-10-17', -euros(60 + i), { label: `CANTINE${i} BIS`, normalizedLabel: `CANTINE${i} BIS` }));
  }
  // Deux à confirmer : l'opération se propose hors tolérance, la fenêtre close.
  for (let i = 1; i <= 2; i++) {
    flux(`ac${i}`, `Abonnement ${i}`, -100 * i, '2026-10-09', { labelPattern: `ABO${i}` });
    l.operations.push(op(`abo${i}`, '2026-10-09', -euros(30 * i), { label: `ABO${i}`, normalizedLabel: `ABO${i}` }));
    l.operations.push(op(`abo${i}-bis`, '2026-10-09', -euros(20 * i), { label: `ABO${i} BIS`, normalizedLabel: `ABO${i} BIS` }));
  }
  // Sept ordres permanents : deux rapprochés, deux attendus, un non reçu, un à confirmer, un arrivé hors de la fenêtre.
  const ordre = (i: number, vers: string, jour: string) =>
    flux(`o${i}`, `Ordre ${i}`, -(20 + i), jour, { kind: 'transfer', counterpartAccountId: vers, labelPattern: `ORDRE${i}` });
  ordre(1, 'livret', '2026-10-04');
  ordre(2, 'reserve', '2026-10-04');
  ordre(3, 'livret', '2026-10-28');
  ordre(4, 'vacances', '2026-10-28');
  ordre(5, 'travaux', '2026-10-07');
  ordre(6, 'reserve', '2026-10-11');
  for (const i of [1, 2]) l.operations.push(op(`o${i}-paye`, '2026-10-04', -euros(20 + i), { label: `ORDRE${i}`, normalizedLabel: `ORDRE${i}`, state: 'locked', plannedFlowId: `o${i}`, plannedDate: '2026-10-04' }));
  ordre(7, 'vacances', '2026-10-02');
  for (const j of ['14', '16']) l.operations.push(op(`o7-${j}`, `2026-10-${j}`, -euros(27), { label: `ORDRE7 ${j}`, normalizedLabel: `ORDRE7 ${j}` }));
  l.operations.push(op('o6-partiel', '2026-10-11', -euros(5), { label: 'ORDRE6', normalizedLabel: 'ORDRE6' }));
  // Deux revenus saisonniers, chacun avec un versement reçu.
  for (let i = 1; i <= 2; i++) {
    l.tirelires.push({ id: `saison${i}`, name: `Saison ${i}`, placement: [], openingBalances: [], openingDate: '2026-09-30' });
    l.needs.push({ id: `versement${i}`, tirelireId: `saison${i}`, kind: 'payout', name: `Versement ${i}`, amount: euros(100 * i), periodicity: MOIS('2026-10-01'), priority: 40 } as never);
    flux(`loc${i}`, `Location ${i}`, 500 * i, '2026-10-12', { kind: 'income', variable: true, activeFrom: '2026-09-01', labelPattern: `LOC${i}`, action: { tirelireId: `saison${i}` } as never, periodicity: { ...MOIS('2026-10-12'), months: [9, 10] } });
    l.operations.push(op(`loc${i}-recu`, '2026-10-12', euros(110 * i), { label: `LOC${i}`, normalizedLabel: `LOC${i}`, state: 'locked', plannedFlowId: `loc${i}`, plannedDate: '2026-10-12' }));
  }
  l.operations.push(op('courses', LE_20, -euros(1)));
  return l;
}
