// @vitest-environment jsdom
/**
 * Harnais d'audit de #665 — l'écran, sans navigateur : le Bilan montre une réserve en attente par un seul
 * point, sans geste, et son nombre est celui du cœur (points 1, 3 et 4). Exemple inventé (D84).
 */
import { describe, expect, it } from 'vitest';
import { addDays, addMonths, budgetPeriodContaining, emptyLedger, euros, readToAdjust } from '@tirelire/core';
import { JOUR, allerA, allerAuBilan, app, ouvrirLApplication, rendu, t, tous, lecturesDuBilan } from './ecran';

describe('[niveau 2] #665 · points 1, 3 et 4 — le point à l’écran', () => {
  it('« À ajuster · 1 » : la réserve, son message, aucun geste, et rien d’autre sur elle', async () => {
    const debut = budgetPeriodContaining(JOUR, 1).start;
    const prime = addDays(addMonths(debut, 5), 14);
    const annuel = { interval: 12, unit: 'month' as const, anchorDate: prime };
    const l = emptyLedger({ periodStartDay: 1, principalCushion: 0 });
    l.accounts.push({ id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: euros(5000), openingDate: debut });
    l.tirelires.push({ id: 'prime', name: 'Prime', placement: [], openingBalances: [], openingDate: debut });
    l.needs.push({ id: 'versement', tirelireId: 'prime', kind: 'payout', amount: euros(2400), periodicity: annuel, priority: 0 });
    l.plannedFlows.push(
      { id: 'salaire', name: 'Salaire', kind: 'income', amount: euros(3000), accountId: 'acc-principal', periodicity: { interval: 1, unit: 'month', anchorDate: debut }, dateWindowDays: 3 },
      { id: 'flux-prime', name: 'Prime', kind: 'income', amount: euros(2400), accountId: 'acc-principal', periodicity: annuel, dateWindowDays: 5, action: { allocation: [{ tirelireId: 'prime', share: { kind: 'variable' } }] } },
    );
    await ouvrirLApplication();
    await app.replaceWith(l);
    await rendu();
    await allerAuBilan('Où j’en suis');
    expect((await lecturesDuBilan())[1]).toBe('À ajuster · 1');
    await allerAuBilan('À ajuster');
    const [point, ...autres] = tous('main [data-reserve-en-attente]');
    expect(autres).toEqual([]);
    expect(t(point)).toBe(t({ textContent: readToAdjust(app.ledger, JOUR).awaitingReserves[0]!.message } as HTMLElement));
    expect(point!.querySelector('button')).toBeNull();
    expect(tous('main h2').map(t)).toEqual(['Réserves en attente']);
    expect(t(document.querySelector('main'))).not.toMatch(/ne porte plus|ne tiendra pas|Manque/);
  });
});
