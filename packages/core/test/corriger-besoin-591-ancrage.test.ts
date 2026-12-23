/**
 * Tests du codeur de #591, second tour : une version se clôt sans se lire « une seule fois », quels que soient
 * ses voisins (points 6 et 7), et sans rien changer à ce qu'elle dotait. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { addDays, closeNeed, emptyLedger, euros, indexLedger, isOnce, needQuestion, occurrencesBetween, reviewProvisions, revisable, tirelireBalance, tirelireTimeline, type Need, type Periodicity } from '../src/index.js';

const rythme = (interval: number, unit: Periodicity['unit'], anchorDate: string): Periodicity => ({ interval, unit, anchorDate });
function banc(besoin: Partial<Need>, openingDate = '2026-01-01', autres: Need[] = []) {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'c', name: 'Compte courant', kind: 'principal', openingBalance: 0, openingDate });
  l.tirelires.push({ id: 't', name: 'Assurances', placement: [], openingBalances: [], openingDate, rollover: { mode: 'unlimited' } });
  const n: Need = { id: 'n', tirelireId: 't', kind: 'dueDate', amount: 10001, priority: 10, ...besoin };
  l.needs.push(n, ...autres);
  return { l, n };
}
/** Soldes, dotations et échéances lus jusqu'à la clôture, et les échéances que le Bilan relit. */
function lecture(l: ReturnType<typeof banc>['l'], fin: string) {
  const idx = indexLedger(l);
  const t = l.tirelires[0]!;
  return {
    periodes: tirelireTimeline(t, idx, fin).map((p) => [p.period.start, tirelireBalance(t, idx, p.period.end), p.needs.map((x) => [x.requested, x.held, x.dueDate])]),
    bilan: reviewProvisions(l, '2000-01-01', fin),
  };
}

describe('[niveau 4] #591 · la version close dit elle-même qu’elle se répète', () => {
  const cas: Array<[string, Periodicity, string, string, string | undefined]> = [
    ['trimestriel', rythme(3, 'month', '2026-03-31'), '2026-01-01', '2025-12-31', undefined],
    ['semestriel', rythme(6, 'month', '2026-06-30'), '2026-01-01', '2025-12-30', undefined],
    ['annuel en mois', rythme(12, 'month', '2026-06-30'), '2026-01-01', '2025-06-30', undefined],
    ['annuel', rythme(1, 'year', '2026-06-30'), '2026-01-01', '2025-06-30', '2026-02-01'],
    ['31 août, semestriel : le jour se garde', rythme(6, 'month', '2026-08-31'), '2026-03-01', '2025-08-31', undefined],
    ['29 février, annuel : le jour se garde', rythme(1, 'year', '2028-02-29'), '2027-03-01', '2024-02-29', undefined],
    ['13 semaines', rythme(13, 'week', '2026-06-30'), '2026-04-01', '2026-03-31', undefined],
  ];
  it.each(cas)('%s', (_nom, periodicity, ouverture, ancrage, activeFrom) => {
    const { l, n } = banc({ periodicity, ...(activeFrom ? { activeFrom } : {}) }, ouverture);
    const fin = periodicity.anchorDate;
    const avant = lecture(l, fin);
    const close = closeNeed(l, n, fin);
    expect(isOnce({ ...n, activeTo: fin })).toBe(true);
    expect(close).toEqual({ ...n, periodicity: { ...periodicity, anchorDate: ancrage }, activeFrom: activeFrom ?? ouverture, activeTo: fin });
    expect(isOnce(close)).toBe(false);
    expect(occurrencesBetween(close.periodicity!, close.activeFrom!, fin)).toEqual([fin]);
    l.needs[0] = close;
    expect(lecture(l, fin)).toEqual(avant);
  });

  it('une fin ailleurs que sur l’ancrage, ou une dépense unique : rien d’autre que la fin ne s’écrit', () => {
    const { l, n } = banc({ periodicity: rythme(6, 'month', '2026-06-30') });
    expect(closeNeed(l, n, '2026-05-31')).toEqual({ ...n, activeTo: '2026-05-31' });
    const unique = { ...n, activeTo: '2026-06-30' };
    expect(closeNeed(l, unique, '2026-06-30')).toEqual(unique);
  });

  it('une validité plus longue que le cycle : aucun solde ni échéance ne change', () => {
    const { l, n } = banc({ periodicity: rythme(3, 'month', '2026-06-30') });
    const avant = lecture(l, '2026-06-30');
    l.needs[0] = closeNeed(l, n, '2026-06-30');
    expect(lecture(l, '2026-06-30')).toEqual(avant);
  });

  it('point 7 : une dépense unique le reste quand un besoin voisin commence le lendemain de sa date', () => {
    const voisin: Need = { id: 'v', tirelireId: 't', kind: 'recurring', amount: euros(50), periodicity: rythme(1, 'month', '2026-07-01'), priority: 20, activeFrom: '2026-07-01' };
    const { l, n } = banc({ amount: euros(600), periodicity: rythme(3, 'month', '2026-06-30'), activeFrom: '2026-04-01', activeTo: '2026-06-30' }, '2026-01-01', [voisin]);
    expect(voisin.activeFrom).toBe(addDays(n.activeTo!, 1));
    expect(isOnce(n)).toBe(true);
    expect(revisable(n, '2026-05-10', l)).toBe(false);
    expect(needQuestion(l, '2026-05-10', n, { ...n, amount: euros(900) })).toBeUndefined();
  });
});
