/**
 * Tests du codeur de #547, second tour : les points 14 et 15 du « Fait quand », ajoutés par
 * l'auditeur. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { acceptAdjustment, amountForCruise, emptyLedger, euros, exampleLedger, needCruise, readAlerts, type Alert, type Ledger, type Need } from '../src/index.js';

const deGenre = <C extends Alert['code']>(alertes: Alert[], code: C) => alertes.filter((a): a is Extract<Alert, { code: C }> => a.code === code);

describe('#547 · 14. le message de la marge sous le coussin dit `from` [niveau 4]', () => {
  it('sur l’exemple lu au 20 octobre 2026, coussin de 700 € : « à partir du 28 oct. 2026 »', () => {
    const l = exampleLedger();
    l.settings.principalCushion = euros(700);
    const [a] = deGenre(readAlerts(l, { today: '2026-10-20' }, ['cushionCut']), 'cushionCut');
    expect(a!.from).toBe('2026-10-28');
    expect(a!.message).toContain('à partir du 28 oct. 2026');
    expect(a!.message).not.toContain('28 sept. 2026');
  });
});

describe('#547 · 15. le montant écrit reste entier [niveau 4]', () => {
  const besoin = (periodicity: Need['periodicity'], kind: Need['kind'] = 'recurring'): Need =>
    ({ id: 'n', tirelireId: 't', kind, priority: 40, amount: 0, periodicity }) as Need;
  const plusGrand = (n: Need, cruise: number) => {
    const a = amountForCruise(n, cruise);
    expect(Number.isInteger(a)).toBe(true);
    expect(needCruise({ ...n, amount: a })).toBeLessThanOrEqual(cruise);
    expect(needCruise({ ...n, amount: a + 1 })).toBeGreaterThan(cruise);
    return a;
  };

  it('le plus grand montant entier dont la croisière ne dépasse pas la croisière proposée, pour toute périodicité', () => {
    expect(plusGrand(besoin({ interval: 1, unit: 'month', anchorDate: '2026-01-01' }), euros(180))).toBe(euros(180));
    plusGrand(besoin({ interval: 1, unit: 'week', anchorDate: '2026-01-05' }), euros(100));
    plusGrand(besoin({ interval: 2, unit: 'week', anchorDate: '2026-01-05' }), 12345);
    plusGrand(besoin({ interval: 1, unit: 'day', anchorDate: '2026-01-01' }), euros(100));
    plusGrand(besoin({ interval: 12, unit: 'month', anchorDate: '2026-10-15' }, 'dueDate'), euros(80));
    plusGrand(besoin(undefined, 'payout'), euros(80));
    expect(amountForCruise(besoin({ interval: 1, unit: 'week', anchorDate: '2026-01-05' }), 0)).toBe(0);
  });

  it('accepter la marge sous le coussin sur un besoin hebdomadaire écrit un montant entier', () => {
    const l: Ledger = emptyLedger({ principalCushion: euros(800), periodStartDay: 1 });
    l.accounts.push({ id: 'acc', name: 'Compte courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2025-12-31' });
    l.plannedFlows.push({ id: 'sal', name: 'Salaire', kind: 'income', amount: euros(1000), accountId: 'acc', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-02' }, dateWindowDays: 3 });
    l.tirelires.push({ id: 't', name: 'Courses', placement: [{ accountId: 'acc', share: { kind: 'variable' } }], openingBalance: 0, openingDate: '2026-01-01' });
    l.needs.push({ id: 'n', tirelireId: 't', kind: 'recurring', priority: 40, amount: euros(50), periodicity: { interval: 1, unit: 'week', anchorDate: '2026-01-05' }, activeFrom: '2026-01-01' } as Need);
    const [a] = deGenre(readAlerts(l, { today: '2026-03-10' }, ['cushionCut']), 'cushionCut');
    expect(a!.cuts).toHaveLength(1);
    const w = acceptAdjustment(l, '2026-03-10', { kind: 'cushionCut', periodStart: a!.period.start });
    const nouvelle = w.needs.find((n) => n.activeFrom === a!.from)!;
    expect(Number.isInteger(nouvelle.amount)).toBe(true);
    expect(needCruise(nouvelle)).toBeLessThanOrEqual(a!.cuts[0]!.proposedCruise);
    expect(needCruise({ ...nouvelle, amount: nouvelle.amount! + 1 })).toBeGreaterThan(a!.cuts[0]!.proposedCruise);
  });
});
