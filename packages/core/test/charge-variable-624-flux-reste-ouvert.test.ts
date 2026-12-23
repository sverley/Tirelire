/**
 * #624, tour 2 : quelle échéance un flux à montant variable paie, quand une charge de la tirelire est
 * close ou que son rythme a changé sans son flux. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, reviewVariableCharges, variableChargeTotal, type Ledger, type Need } from '../src/index.js';

const tousLes = (interval: number, anchorDate: string) => ({ interval, unit: 'month' as const, anchorDate });
const ELEC: Need = { id: 'n-elec', tirelireId: 't', name: 'Électricité', kind: 'dueDate', amount: euros(240), periodicity: tousLes(2, '2027-02-05'), priority: 10 };

/** Une tirelire, un flux variable de 240 € tous les deux mois le 5, resté ouvert, et trois factures payées : 310, 260 et 190 €. */
function projet(...needs: Need[]): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'c', name: 'Compte courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-12-31' });
  l.tirelires.push({ id: 't', name: 'Charges', placement: [], openingBalances: [], openingDate: '2027-01-01' });
  l.needs.push(...needs);
  l.plannedFlows.push({ id: 'f', name: 'Électricité', kind: 'dueDate', amount: -euros(240), accountId: 'c', action: { tirelireId: 't' }, periodicity: tousLes(2, '2027-02-05'), dateWindowDays: 7, variable: true });
  for (const [date, montant] of [['2027-02-05', 310], ['2027-04-05', 260], ['2027-06-05', 190]] as const) {
    l.operations.push({ id: date, accountId: 'c', origin: 'imported', date, label: 'ELEC', normalizedLabel: 'ELEC', amount: -euros(montant), state: 'locked', plannedFlowId: 'f', plannedDate: date });
    l.subOperations.push({ id: `${date}-s`, operationId: date, share: { kind: 'variable' }, tirelireId: 't' });
  }
  return l;
}

describe('[niveau 4] #624 · un flux resté ouvert garde sa charge', () => {
  it('« Eau », due à cinq jours d’une occurrence du flux de l’électricité close, n’en hérite pas', () => {
    const eau: Need = { ...ELEC, id: 'n-eau', name: 'Eau', amount: euros(120), periodicity: tousLes(12, '2027-10-10') };
    const l = projet({ ...ELEC, activeTo: '2027-06-30' }, eau);
    expect(variableChargeTotal(l, eau, '2027-07-20')).toBeUndefined();
    expect(reviewVariableCharges(l, '2027-07-20')).toMatchObject([{ needId: 'n-elec', bills: 3, paid: euros(760), annualTotal: null }]);
  });

  it('une charge qui en remplace une close, aux mêmes dates et sous un autre nom, reprend son flux', () => {
    const suite: Need = { ...ELEC, id: 'n-suite', name: 'Énergie', amount: euros(260), activeFrom: '2027-07-01' };
    expect(variableChargeTotal(projet({ ...ELEC, activeTo: '2027-06-30' }, suite), suite, '2027-07-20')).toBe(euros(1560));
  });

  it('un rythme corrigé sans son flux : la charge reste variable, quelle que soit la date de lecture', () => {
    const elec: Need = { ...ELEC, periodicity: tousLes(3, '2027-02-05') };
    for (const jour of ['2027-01-20', '2027-02-20', '2027-05-20', '2027-08-20']) expect(variableChargeTotal(projet(elec), elec, jour)).toBe(euros(960));
  });
});
