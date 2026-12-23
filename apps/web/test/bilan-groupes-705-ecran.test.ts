// @vitest-environment jsdom
/**
 * Tests du codeur de #705 : ce que l'écran Bilan montre sans besoin ni opération. Les numéros sont ceux du
 * « Fait quand ». Exemple inventé (D84), lu au jour des tests.
 */
import { describe, expect, it } from 'vitest';
import { defaultMainAccount, emptyLedger, euros, type Ledger, type PlannedFlow } from '@tirelire/core';
import { JOUR, allerA, app, ouvrirLApplication, presser, rendu, t, tous } from './ecran';

const flux = (id: string, amount: number, accountId: string): PlannedFlow => ({
  id, name: id, kind: amount > 0 ? 'income' : 'fixedCharge', amount: euros(amount), accountId, periodicity: { interval: 1, unit: 'month', anchorDate: JOUR }, dateWindowDays: 3,
});
function cas({ solde = 700, salaire = true } = {}): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ ...defaultMainAccount(), openingBalance: euros(5000), openingDate: JOUR }, { id: 'joint', name: 'Joint', kind: 'courant', openingBalance: euros(solde), openingDate: JOUR });
  if (salaire) l.plannedFlows.push(flux('Salaire', 3000, defaultMainAccount().id));
  return l;
}
async function auBilan(l: Ledger): Promise<HTMLElement> {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerA('Bilan');
  return document.querySelector('main')!;
}
const groupe = async (main: HTMLElement, nom: string) => {
  await presser(tous<HTMLButtonElement>('[data-groupes] button', main).find((b) => t(b).startsWith(nom))!);
};

describe('[niveau 4] #705 · le Bilan sans besoin ni opération', () => {
  it('2, 5 · les trois groupes, « À ajuster · 1 » et les 700,00 à rapatrier', async () => {
    const main = await auBilan(cas());
    expect(tous('[data-groupes] button', main).map(t)).toEqual(['Où j’en suis', 'À ajuster · 1', 'Ce qui a été dépensé']);
    await groupe(main, 'À ajuster');
    expect(t(main)).toContain('à rapatrier');
    await groupe(main, 'Ce qui a été dépensé');
    expect(t(main)).toContain('face à ce budget');
  });
  it('5 · un manque sans besoin ni flux : « Ce qui a été dépensé » ne parle pas de budget', async () => {
    const main = await auBilan(cas({ solde: -50, salaire: false }));
    await groupe(main, 'Ce qui a été dépensé');
    expect(t(main)).toContain('le Bilan ajoutera ici ce qui a été dépensé.');
    expect(t(main)).not.toContain('face à ce budget');
  });
  it('4 · des soldes positifs sans flux : l’accueil', async () => {
    const main = await auBilan(cas({ salaire: false }));
    expect(main.querySelector('[data-groupes]')).toBeNull();
    expect(t(main)).toContain('Le Bilan lira votre budget');
  });
});
