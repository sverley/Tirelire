// @vitest-environment jsdom
/**
 * Harnais d'audit de #590 — l'écran, sans navigateur : le Bilan montre le retour avec sa date limite, et le
 * manque son remède (points 8 et 9) ; le Plan n'en dit rien. Exemple inventé (D84).
 */
import { describe, expect, it } from 'vitest';
import { budgetPeriodContaining, emptyLedger, euros, type Ledger } from '@tirelire/core';
import { JOUR, allerA, allerAuBilan, app, ouvrirLApplication, rendu, t, tous } from './ecran';

const { start, end } = budgetPeriodContaining(JOUR, 1);

function cas(principal: number, payeur: string): Ledger {
  const l = emptyLedger({ periodStartDay: 1, principalCushion: 0 });
  l.settings.transferThreshold = 0;
  l.accounts.push(
    { id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: euros(principal), openingDate: start },
    { id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: euros(1200), openingDate: start },
    { id: 'joint', name: 'Joint', kind: 'courant', openingBalance: 0, openingDate: start },
  );
  l.tirelires.push({ id: 'taxe', name: 'Taxe', placement: [{ accountId: 'livret', share: { kind: 'variable' } }], openingBalances: [{ accountId: 'livret', amount: euros(1200) }], openingDate: start });
  const annuel = { interval: 12, unit: 'month' as const, anchorDate: end };
  l.needs.push({ id: 'n', tirelireId: 'taxe', kind: 'dueDate', amount: euros(1200), periodicity: annuel, priority: 10 });
  l.plannedFlows.push({ id: 'impot', name: 'Impôt', kind: 'dueDate', amount: euros(-1200), accountId: payeur, periodicity: annuel, dateWindowDays: 5, action: { tirelireId: 'taxe' } });
  return l;
}
const texte = () => t(document.querySelector('main')).replace(/\s/g, ' ');

describe('[niveau 2] #590 · points 8 et 9 — le retour à l’écran', () => {
  it('« à ramener », avec les comptes, la tirelire, le montant et la date limite ; le manque dit son remède', async () => {
    await ouvrirLApplication();
    await app.replaceWith(cas(1000, 'acc-principal'));
    await rendu();
    await allerAuBilan('Où j’en suis');
    expect(t(tous('main [data-remede]')[0])).toMatch(/^Couvert par 1.100,00.€ à ramener de « Livret » pour « Taxe » avant le .+\.$/);
    await allerAuBilan('À ajuster');
    const [retour, ...autres] = tous('main [data-retour]');
    expect(autres).toEqual([]);
    expect(t(retour)).toMatch(/^Taxe ?à ramener de « Livret » vers « Compte courant » avant le .+1.100,00.€$/);
    expect(tous('main [data-remede="couvert"]')).toHaveLength(1);
    expect(tous('main [data-virements-compte]')).toHaveLength(0);
    expect(texte()).not.toMatch(/à virer/);
    await allerA('Plan');
    expect(texte()).not.toMatch(/ramener/);
  });
  it('d’un compte qui n’est ni le principal ni le livret : le retour, et la dotation à virer avant la même date', async () => {
    await ouvrirLApplication();
    await app.replaceWith(cas(50, 'joint'));
    await rendu();
    await allerA('Bilan');
    await allerAuBilan('À ajuster');
    expect(tous('main [data-retour]')).toHaveLength(1);
    expect(t(tous('main [data-virements-compte="joint"]')[0])).toMatch(/à virer : 100,00.€ avant le/);
    expect(texte()).not.toMatch(/Écarts entre deux comptes/);
  });
});
