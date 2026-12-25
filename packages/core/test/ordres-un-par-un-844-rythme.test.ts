/** #844, retour de l'audit : un ordre qui n'est pas mensuel, au rapport et au résumé de l'assistant (points 10 et 11). Données inventées (D84). */
import { describe, expect, it } from 'vitest';
import { MAIN_ACCOUNT_ID, computePlan, emptyLedger, findReportPattern, keepOrder, ordreAuResume, orderCards, readReport, type Ledger } from '../src/index';

const JOUR = '2026-06-10';
const mois = (interval: number) => ({ interval, unit: 'month' as const, anchorDate: '2026-01-01' });
function trimestriel(seul: boolean): Ledger {
  const l = emptyLedger({ periodStartDay: 1, orderRounding: 500 });
  l.accounts = [
    { id: MAIN_ACCOUNT_ID, name: 'Courant', kind: 'principal', openingBalance: 0, openingDate: '2026-01-01' },
    { id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01' },
  ];
  l.plannedFlows.push({ id: 'paie', name: 'Paie', kind: 'income', amount: 900000, accountId: MAIN_ACCOUNT_ID, periodicity: mois(1), dateWindowDays: 5 });
  for (const [id, demande, vire, rythme] of [['taxe', 30000, 60000, 3], ...(seul ? [] : [['noel', 5000, 5000, 1] as const])] as Array<[string, number, number, number]>) {
    l.tirelires.push({ id, name: id, placement: [{ accountId: 'livret', share: { kind: 'variable' } }], openingBalances: [], openingDate: '2026-01-01' });
    l.needs.push({ id: `b-${id}`, tirelireId: id, kind: 'recurring', amount: demande, periodicity: mois(1), priority: 10 });
    l.plannedFlows.push({ id: `o-${id}`, name: `Ordre ${id}`, kind: 'transfer', amount: -vire, accountId: MAIN_ACCOUNT_ID, counterpartAccountId: 'livret', periodicity: mois(rythme), dateWindowDays: 5, action: { allocation: [{ tirelireId: id, share: { kind: 'fixed', amount: -vire } }] } });
  }
  return l;
}
const garde = (l: Ledger): Ledger => {
  const t = computePlan(l, JOUR).transfers.find((x) => x.accountId === 'livret')!;
  const f = keepOrder(l, orderCards(t).find((c) => c.bankOrder!.flowId === 'o-taxe')!)!;
  return { ...l, plannedFlows: l.plannedFlows.map((x) => (x.id === f.id ? f : x)) };
};

describe('[niveau 4] #844 · points 10 et 11 : un ordre trimestriel se dit par virement et par mois', () => {
  for (const seul of [true, false]) {
    it(seul ? 'seul vers son compte' : 'rangé à côté d’un ordre mensuel', () => {
      for (const [l, state] of [[garde(trimestriel(seul)), 'kept'], [trimestriel(seul), 'toChange']] as const) {
        const b = readReport(l, { ...findReportPattern(l, 'general')!, blocks: [{ block: 'standingTransfers' }] }, JOUR).blocks[0]!;
        if (b.block !== 'standingTransfers' || b.status !== 'read') throw new Error('bloc');
        const occurrence = { amount: 60000, requested: 90000 };
        const lue = (id: string) => b.values.accounts.find((a) => a.order!.recorded[0]!.flowId === id)!;
        expect(lue('o-taxe')).toMatchObject({ requested: 30000, order: { state, recordedAmount: 20000, occurrence } });
        if (!seul) expect(lue('o-noel').order!.occurrence).toBeUndefined();
        const lu = ordreAuResume(computePlan(l, JOUR), l.plannedFlows.find((f) => f.id === 'o-taxe')!, 500);
        expect(lu).toMatchObject({ demande: 30000, pourLui: !seul, occurrence, etat: { kind: state } });
      }
    });
  }
});
