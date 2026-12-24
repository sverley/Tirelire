/** Tests du codeur de #755, point 9 du « Fait quand » : les baisses comptent le reste d'arrondi (D29). */
import { describe, expect, it } from 'vitest';
import { acceptAdjustment, acceptAdjustments, computePlan, emptyLedger, euros, needCruise, readAlerts, type AdjustmentWrite, type Alert, type Ledger, type Periodicity } from '../src/index.js';

const LE = '2026-03-10';
const MOIS = ['2026-04-01', '2026-05-01', '2026-06-01'];
const avril = { kind: 'cushionCut', periodStart: '2026-04-01' } as const;

/** Le foyer du défaut, la dépense courante à la périodicité voulue. */
function foyer(montant: number, periodicity: Periodicity, coussin = 100): Ledger {
  const l = emptyLedger({ principalCushion: euros(coussin), periodStartDay: 1, orderRounding: 0 });
  l.accounts.push({ id: 'acc', name: 'Compte courant', kind: 'principal', openingBalance: euros(20000), openingDate: '2025-12-31' });
  l.plannedFlows.push({ id: 'sal', name: 'Salaire', kind: 'income', amount: euros(1000), accountId: 'acc', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-02' }, dateWindowDays: 3 });
  for (const id of ['prec', 'courses']) l.tirelires.push({ id, name: id, placement: [{ accountId: 'acc', share: { kind: 'variable' } }], openingBalances: id === 'prec' ? [{ accountId: 'acc', amount: euros(600) }] : [], openingDate: '2026-01-01' });
  l.needs.push({ id: 'n-prec', tirelireId: 'prec', priority: 10, kind: 'goal', amount: euros(500), monthlyAmount: euros(60) });
  l.needs.push({ id: 'n-courses', tirelireId: 'courses', priority: 20, kind: 'recurring', amount: euros(montant), periodicity });
  return l;
}
const ecrire = (l: Ledger, w: AdjustmentWrite): Ledger => {
  const ids = new Set(w.needs.map((n) => n.id));
  return { ...l, needs: [...l.needs.filter((n) => !ids.has(n.id)), ...w.needs], adjustmentAnswers: [...l.adjustmentAnswers.filter((a) => a.id !== w.answer.id), w.answer] };
};
type Coupe = Extract<Alert, { code: 'cushionCut' }>;
const lues = (l: Ledger) => readAlerts(l, { today: LE, count: 4 }, ['cushionCut']) as Coupe[];
const marge = (l: Ledger, d: string) => computePlan(l, d, LE).totals.margin;
const budget = (l: Ledger) => l.needs.map((n) => [n.tirelireId, n.amount, n.monthlyAmount, n.activeFrom, n.activeTo].join(' ')).sort();

const rythmes: Array<[string, number, Omit<Periodicity, 'anchorDate'>]> = [
  ['trimestriel', 3, { interval: 3, unit: 'month' }],
  ['semestriel', 6, { interval: 6, unit: 'month' }],
  ['annuel', 12, { interval: 1, unit: 'year' }],
  ['biennal', 24, { interval: 2, unit: 'year' }],
];

describe('#755 · 9. les baisses comptent le reste d’arrondi [niveau 4]', () => {
  it('une acceptation suffit : la marge revient au coussin, ou il manque exactement ce qui était dit', () => {
    for (const [nom, n, per] of rythmes) {
      for (const ecart of [-4, -1, 0, 5, 1]) {
        for (const mois of ['03', '04', '05']) {
          for (const coussin of [100, 200, 2000]) {
            const cas = `${nom} ${ecart} c, échéance ${mois}, coussin ${coussin}`;
            const l = foyer(890 * n + ecart / 100, { ...per, anchorDate: `2026-${mois}-01` }, coussin);
            const proposee = lues(l).find((a) => a.period.start === '2026-04-01')!;
            const apres = ecrire(l, acceptAdjustment(l, LE, avril));
            const nouvelle = apres.needs.find((x) => x.tirelireId === 'courses' && x.activeFrom === '2026-04-01')!;
            expect(nouvelle.amount! - n * needCruise(nouvelle), cas).toBe(0);
            for (const d of MOIS) {
              const manque = euros(coussin) - marge(apres, d);
              if (proposee.remaining > 0) expect(marge(apres, '2026-04-01'), cas).toBe(euros(coussin) - proposee.remaining);
              else {
                expect(manque, cas).toBeLessThanOrEqual(0);
                expect(manque, cas).toBeGreaterThan(-n);
              }
            }
            const restantes = lues(apres);
            if (proposee.remaining === 0) expect(restantes, cas).toEqual([]);
            else expect(restantes.filter((a) => a.period.start === '2026-04-01').map((a) => a.options), cas).toEqual([[]]);
            expect(budget(acceptAdjustments(l, LE, ['cushionCut:2026-04-01']).ledger), cas).toEqual(budget(apres));
          }
        }
      }
    }
  });

  it('les exemples : annuel 10 680 € et trimestriel 2 670 €, échéance en avril', () => {
    for (const [montant, per] of [[10680, { interval: 1, unit: 'year' }], [2670, { interval: 3, unit: 'month' }]] as const) {
      const l = foyer(montant, { ...per, anchorDate: '2026-04-01' });
      const apres = ecrire(l, acceptAdjustment(l, LE, avril));
      expect(computePlan(apres, '2026-04-01', LE).lines.find((x) => x.tirelireName === 'courses')!.requested).toBe(euros(840));
      expect(MOIS.map((d) => marge(apres, d))).toEqual([euros(100), euros(100), euros(100)]);
      expect(lues(apres)).toEqual([]);
    }
  });
});
