/**
 * #755 — la marge sous le coussin ne se propose que pour une période qui n'a pas commencé (D50, D96), et son
 * acceptation cesse de valoir dès qu'une dotation peut de nouveau être baissée.
 */
import { describe, expect, it } from 'vitest';
import {
  acceptAdjustment,
  acceptAdjustments,
  answerAdjustment,
  computePlan,
  emptyLedger,
  euros,
  proposalKey,
  readAlerts,
  readRealProposals,
  refuseAdjustment,
  simulateAdjustments,
  type AdjustmentWrite,
  type Alert,
  type Ledger,
  type Need,
} from '../src/index.js';

const LE = '2026-03-10';

/** Le foyer du défaut : 1 000 € de revenu, un objectif atteint doté de 60 €, des courses de 890 €. */
function foyer(coussin = 100): Ledger {
  const l = emptyLedger({ principalCushion: euros(coussin), periodStartDay: 1 });
  l.accounts.push({ id: 'acc', name: 'Compte courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2025-12-31' });
  l.plannedFlows.push({ id: 'sal', name: 'Salaire', kind: 'income', amount: euros(1000), accountId: 'acc', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-02' }, dateWindowDays: 3 });
  const tirelire = (id: string, solde: number, need: Partial<Need> & { kind: Need['kind'] }) => {
    l.tirelires.push({ id, name: id, placement: [{ accountId: 'acc', share: { kind: 'variable' } }], openingBalances: solde ? [{ accountId: 'acc', amount: euros(solde) }] : [], openingDate: '2026-01-01' });
    l.needs.push({ id: `n-${id}`, tirelireId: id, priority: 20, ...need } as Need);
  };
  tirelire('prec', 600, { kind: 'goal', amount: euros(500), monthlyAmount: euros(60), priority: 10 });
  tirelire('courses', 0, { kind: 'recurring', amount: euros(890), periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' } });
  return l;
}
const ecrire = (l: Ledger, w: AdjustmentWrite): Ledger => {
  const ids = new Set(w.needs.map((n) => n.id));
  return { ...l, needs: [...l.needs.filter((n) => !ids.has(n.id)), ...w.needs], adjustmentAnswers: [...l.adjustmentAnswers.filter((a) => a.id !== w.answer.id), w.answer] };
};
const marges = (l: Ledger) => ['2026-04-01', '2026-05-01', '2026-06-01'].map((d) => computePlan(l, d, LE).totals.margin);
type Coupe = Extract<Alert, { code: 'cushionCut' }>;
const lues = (l: Ledger, today = LE, count = 4) => readAlerts(l, { today, count }, ['cushionCut']) as Coupe[];
const avril = { kind: 'cushionCut', periodStart: '2026-04-01' } as const;
const mars = { kind: 'cushionCut', periodStart: '2026-03-01' } as const;
const arreter = (l: Ledger) => ecrire(l, acceptAdjustment(l, LE, { kind: 'goalReached', needId: 'n-prec' }, { gesture: 'stop' }));

describe('#755 · une période commencée ne propose rien [niveau 4]', () => {
  it('points 1 et 3 : avril, mai, juin, chacune de 50 € ; rien pour mars ni pour février', () => {
    expect(lues(foyer()).map((a) => [a.period.start, a.gap])).toEqual([['2026-04-01', euros(50)], ['2026-05-01', euros(50)], ['2026-06-01', euros(50)]]);
    expect(readAlerts(foyer(), { today: LE, from: '2026-02-01', count: 2 }, ['cushionCut'])).toEqual([]);
    expect(readRealProposals(foyer(), LE, ['cushionCut']).map((p) => proposalKey(p.subject))).toEqual(['cushionCut:2026-04-01', 'cushionCut:2026-05-01', 'cushionCut:2026-06-01']);
  });

  it('point 1 : répondre à la période commencée est refusé, au premier jour compris', () => {
    for (const [sujet, today] of [[mars, LE], [mars, '2026-03-01'], [avril, '2026-04-01']] as const) {
      expect(() => acceptAdjustment(foyer(), today, sujet)).toThrow(/ne se lit pas/);
      expect(() => refuseAdjustment(foyer(), today, sujet)).toThrow(/ne se lit pas/);
    }
    expect(() => answerAdjustment(foyer(), LE, 'cushionCut:2026-03-01', 'accept')).toThrow(/ne se lit pas/);
    expect(() => acceptAdjustments(foyer(), LE, ['cushionCut:2026-03-01'])).toThrow(/ne se lit/);
    expect(() => simulateAdjustments(foyer(), LE, ['cushionCut:2026-03-01'])).toThrow(/ne se lit/);
  });

  it('point 3 : arrêter l’objectif, ou accepter avril, ne laisse plus rien ; les deux ordres donnent le même budget', () => {
    const arrete = arreter(foyer());
    expect(lues(arrete)).toEqual([]);
    expect(marges(arrete)).toEqual([euros(110), euros(110), euros(110)]);
    const coupe = ecrire(foyer(), acceptAdjustment(foyer(), LE, avril));
    expect(lues(coupe)).toEqual([]);
    expect(marges(coupe)).toEqual([euros(100), euros(100), euros(100)]);
    expect(computePlan(coupe, '2026-04-01', LE).lines.find((x) => x.tirelireName === 'courses')!.cruise).toBe(euros(840));
  });

  it('point 3 : coussin de 200 €, trois propositions de 90 € après l’arrêt, et le même budget des deux façons', () => {
    const arrete = arreter(foyer(200));
    expect(lues(arrete).map((a) => a.gap)).toEqual([euros(90), euros(90), euros(90)]);
    const puis = ecrire(arrete, acceptAdjustment(arrete, LE, avril));
    expect(marges(puis)).toEqual([euros(200), euros(200), euros(200)]);
    const ensemble = acceptAdjustments(foyer(200), LE, ['goalReached:n-prec', 'cushionCut:2026-04-01']).ledger;
    const budget = (l: Ledger) => l.needs.map((n) => [n.tirelireId, n.amount, n.monthlyAmount, n.activeFrom, n.activeTo].join(' ')).sort();
    expect(budget(ensemble)).toEqual(budget(puis));
  });
});

describe('#755 · 4. ce que vaut une réponse [niveau 4]', () => {
  const acceptee = () => ecrire(foyer(), acceptAdjustment(foyer(), LE, avril));
  const remonter = (l: Ledger): Ledger => ({ ...l, needs: l.needs.map((n) => (n.tirelireId === 'courses' && n.activeFrom === '2026-04-01' ? { ...n, amount: n.amount! + euros(40) } : n)) });

  it('une acceptation renaît dès qu’une dotation peut de nouveau être baissée, et s’accepte à nouveau', () => {
    const l = remonter(acceptee());
    const [a] = lues(l);
    expect(a).toMatchObject({ gap: euros(40) });
    expect(a).not.toHaveProperty('answer');
    expect(a!.options.map((o) => o.label)).toEqual(['Baisser les dotations', 'Refuser']);
    const w = acceptAdjustment(l, LE, avril);
    expect(w.answer).toMatchObject({ id: 'ajustement:cushionCut:2026-04-01', magnitude: euros(40) });
    expect(lues(ecrire(l, w))).toEqual([]);
  });

  it('une acceptation qui a tout baissé sans suffire vaut encore, sans geste', () => {
    const l = foyer(2000);
    const apres = ecrire(l, acceptAdjustment(l, LE, avril));
    const [a] = lues(apres);
    expect(a).toMatchObject({ cuts: [], options: [], answer: { response: 'accepted' } });
    expect(() => acceptAdjustment(apres, LE, avril)).toThrow(/déjà une réponse/);
  });

  it('une réponse d’une période commencée ne se lit pas, et les baisses écrites restent', () => {
    const l = acceptee();
    expect(lues(l, '2026-04-10', 1)).toEqual([]);
    expect(l.adjustmentAnswers).toHaveLength(1);
    expect(computePlan(l, '2026-04-10').totals.margin).toBe(euros(100));
  });

  it('un refus reste : un écart plus petit ne le rouvre pas', () => {
    const l = ecrire(foyer(), refuseAdjustment(foyer(), LE, avril));
    expect(lues(l)[0]!.answer?.response).toBe('refused');
  });
});

describe('#755 · 7. la simulation [niveau 4]', () => {
  it('la marge sous le coussin de la période en cours se dit toujours parmi ce qui gênerait', () => {
    const { obstacles } = simulateAdjustments(foyer(), LE, ['goalReached:n-prec']);
    expect(obstacles.filter((o) => o.kind === 'belowCushion').map((o) => [o.period.start, o.already])).toEqual([['2026-03-01', euros(50)]]);
  });
});
