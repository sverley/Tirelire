/**
 * Tests du codeur de #591, second tour : une version se clôt sans se lire « une seule fois », quels que soient
 * ses voisins (points 6 et 7), et sans rien changer à ce qu'elle dotait. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { addDays, budgetPeriodContaining, closeNeed, correctOnce, emptyLedger, euros, indexLedger, isOnce, needQuestion, occurrencesBetween, onceValidity, readOnce, reviewProvisions, revisable, tirelireBalance, tirelireTimeline, type Need, type Periodicity } from '../src/index.js';

const rythme = (interval: number, unit: Periodicity['unit'], anchorDate: string): Periodicity => ({ interval, unit, anchorDate });
function banc(besoin: Partial<Need>, openingDate = '2026-01-01', autres: Need[] = []) {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'c', name: 'Compte courant', kind: 'principal', openingBalance: 0, openingDate });
  l.tirelires.push({ id: 't', name: 'Assurances', placement: [], openingBalances: [], openingDate, rollover: [{ mode: 'unlimited' }] });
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

  it.each([undefined, '2026-02-01', '2026-03-30'])('une validité plus longue que le cycle (début : %s) : elle se lit répétée, son ancrage reste, aucun solde ni échéance ne change', (activeFrom) => {
    const { l, n } = banc({ periodicity: rythme(3, 'month', '2026-06-30'), ...(activeFrom ? { activeFrom } : {}) });
    const avant = lecture(l, '2026-06-30');
    const close = closeNeed(l, n, '2026-06-30');
    expect(close).toEqual({ ...n, activeFrom: activeFrom ?? '2026-01-01', activeTo: '2026-06-30' });
    expect(isOnce(close)).toBe(false);
    l.needs[0] = close;
    expect(lecture(l, '2026-06-30')).toEqual(avant);
  });

  it.each(['2025-06-30', '2025-12-31'])('l’occurrence d’avant tombe le jour où la tirelire s’ouvre (%s) : elle se lit répétée, aucun solde ni échéance ne change', (ouverture) => {
    const fin = ouverture.replace('2025', '2026');
    const { l, n } = banc({ periodicity: rythme(1, 'year', fin) }, ouverture);
    const avant = lecture(l, fin);
    l.needs[0] = closeNeed(l, n, fin);
    expect(isOnce(l.needs[0])).toBe(false);
    expect(lecture(l, fin)).toEqual(avant);
  });

  it.each([1, 15, 28, 29, 30, 31])('une dépense unique déclarée se lit unique, à toute date, périodes au %s', (periodStartDay) => {
    const l = emptyLedger({ periodStartDay });
    const lues: string[] = [];
    for (const asOf of ['2026-01-31', '2026-02-27', '2026-02-28', '2026-03-10', '2028-02-29']) {
      for (let date = asOf; date < addDays(asOf, 430); date = addDays(date, 1)) {
        const r = readOnce(l, asOf, 10001, date);
        if (!r.ok || !isOnce({ kind: 'dueDate', tirelireId: 't', ...onceValidity(r.reading, date) })) lues.push(`${asOf} → ${date}`);
      }
    }
    expect(lues).toEqual([]);
  });

  it('périodes au 28 : une dépense dans la période de sa déclaration', () => {
    const l = emptyLedger({ periodStartDay: 28 });
    const r = readOnce(l, '2026-03-10', euros(90), '2026-03-20');
    if (!r.ok) throw new Error(r.message);
    const validite = onceValidity(r.reading, '2026-03-20');
    expect(validite).toEqual({ periodicity: rythme(1, 'month', '2026-03-20'), activeFrom: '2026-02-28', activeTo: '2026-03-20' });
    expect(isOnce({ kind: 'dueDate', tirelireId: 't', ...validite })).toBe(true);
  });

  it('une dépense unique qui commence en cours de période, ou avant sa tirelire, le reste quand on la corrige', () => {
    for (const [ouverture, activeFrom, debut] of [['2026-01-01', '2026-01-15', '2026-02-01'], ['2026-03-01', '2026-01-01', '2026-03-01']] as const) {
      const { l, n } = banc({ amount: euros(600), periodicity: rythme(6, 'month', '2026-06-30'), activeFrom, activeTo: '2026-06-30' }, ouverture);
      expect(isOnce(n)).toBe(true);
      const r = correctOnce(l, n, { date: '2026-05-31' });
      if (!r.ok) throw new Error(r.message);
      expect(isOnce(r.need)).toBe(true);
      expect(r.need.activeFrom).toBe(debut);
      expect(budgetPeriodContaining(debut, 1).start).toBe(debut);
      l.needs[0] = r.need;
      expect(tirelireBalance(l.tirelires[0]!, indexLedger(l), '2026-05-31')).toBe(euros(600));
    }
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
