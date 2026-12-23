// @vitest-environment jsdom
/**
 * Harnais d'audit de #705 — ce que l'écran Bilan montre sans besoin ni opération (points 2 à 5 du « Fait quand »).
 * Les tests du codeur, retenus et complétés. Sans navigateur (jsdom). Exemple de l'issue, inventé (D84).
 */
import { describe, expect, it } from 'vitest';
import { defaultMainAccount, emptyLedger, euros, type Ledger, type PlannedFlow } from '@tirelire/core';
import { allerA, app, fixerLeJour, ouvrirLApplication, presser, rendu, t, tous } from './ecran';

const PREMIER = '2027-01-01';
const flux = (id: string, amount: number, accountId: string, jour = PREMIER): PlannedFlow => ({
  id, name: id, kind: amount > 0 ? 'income' : 'fixedCharge', amount: euros(amount), accountId, periodicity: { interval: 1, unit: 'month', anchorDate: jour }, dateWindowDays: 3,
});
function cas({ solde = 700, salaire = true, loyer = false, joint = true, kind = 'courant' as 'courant' | 'epargne' } = {}): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ ...defaultMainAccount(), openingBalance: euros(5000), openingDate: PREMIER });
  if (joint) l.accounts.push({ id: 'joint', name: 'Joint', kind, openingBalance: euros(solde), openingDate: PREMIER });
  if (salaire) l.plannedFlows.push(flux('Salaire', 3000, defaultMainAccount().id));
  if (loyer) l.plannedFlows.push(flux('Loyer', -900, 'joint', '2027-01-05'));
  return l;
}
async function auBilan(l: Ledger): Promise<HTMLElement> {
  fixerLeJour('2027-01-03');
  await ouvrirLApplication();
  await app.replaceWith(l);
  await rendu();
  await allerA('Bilan');
  return document.querySelector('main')!;
}
const boutons = (main: HTMLElement) => tous<HTMLButtonElement>('[data-groupes] button', main);
const groupe = async (main: HTMLElement, nom: string) => {
  await presser(boutons(main).find((b) => t(b).startsWith(nom))!);
};
const accueil = (main: HTMLElement) => {
  expect(main.querySelector('[data-groupes]')).toBeNull();
  expect(t(main)).toContain('Le Bilan lira votre budget');
  expect(tous('button', main).map(t)).toContain('Construire mon budget');
};

describe('[niveau 2] #705 · le Bilan sans besoin ni opération', () => {
  it('2, 5 · « Où j’en suis » d’abord, « À ajuster · 1 » et les 700,00 à rapatrier, « Joint » courant ou d’épargne', async () => {
    for (const kind of ['courant', 'epargne'] as const) {
      const main = await auBilan(cas({ kind }));
      expect(boutons(main).map(t)).toEqual(['Où j’en suis', 'À ajuster · 1', 'Ce qui a été dépensé']);
      expect(boutons(main)[0]!.getAttribute('aria-pressed')).toBe('true');
      expect(t(main)).toContain('Soldes prévus au 31 janv');
      expect(t(main)).toContain('8 000,00');
      expect(t(main)).toContain('700,00');
      await groupe(main, 'À ajuster');
      expect(t(main)).toContain('Non affecté sur ce compte, à rapatrier');
      expect(t(main)).toContain('700,00');
      expect(t(main)).toMatch(/Total net à sortir du compte principal.*[-−]700,00/);
      await groupe(main, 'Ce qui a été dépensé');
      expect(t(main)).toContain('face à ce budget');
    }
  });
  it('3 · le loyer : « À ajuster · 2 », le manque du 5 janvier et les 900,00 à virer', async () => {
    const main = await auBilan(cas({ solde: 0, loyer: true }));
    expect(t(boutons(main)[1])).toBe('À ajuster · 2');
    await groupe(main, 'À ajuster');
    expect(t(main.querySelector('[data-manque-solde]'))).toContain('5 janv');
    expect(t(main.querySelector('[data-manque-solde]'))).toContain('900,00');
    expect(t(main.querySelector('[data-reste-charges]'))).toContain('à virer : 900,00');
  });
  it('3, 5 · un manque sans besoin ni flux : « À ajuster · 1 », et « Ce qui a été dépensé » ne parle pas de budget', async () => {
    const main = await auBilan(cas({ solde: -50, salaire: false }));
    expect(t(boutons(main)[1])).toBe('À ajuster · 1');
    await groupe(main, 'Ce qui a été dépensé');
    expect(t(main)).toContain('le Bilan ajoutera ici ce qui a été dépensé.');
    expect(t(main)).not.toContain('face à ce budget');
  });
  it('3 · un salaire seul : rien à ajuster, et le salaire de février se corrige ou se masque', async () => {
    const main = await auBilan(cas({ joint: false }));
    expect(t(boutons(main)[1])).toBe('À ajuster');
    await presser(tous<HTMLButtonElement>('button', main).find((b) => t(b).startsWith('févr'))!);
    await presser(tous<HTMLButtonElement>('button', main).find((b) => t(b).startsWith('Détail'))!);
    const lignes = tous('.orders .row', main);
    const fevrier = lignes.find((r) => t(r).includes('1 févr'))!;
    expect(t(fevrier)).toContain('Salaire');
    expect(tous('button', fevrier.nextElementSibling as HTMLElement).map(t)).toEqual(['Corriger', 'Masquer']);
    await groupe(main, 'À ajuster');
    expect(t(main)).toContain('Rien à ajuster pour l’instant');
  });
  it('4 · une base vide, des soldes positifs ou inconnus : l’accueil', async () => {
    accueil(await auBilan(emptyLedger()));
    accueil(await auBilan(cas({ salaire: false })));
    const inconnu = cas({ salaire: false });
    delete inconnu.accounts[1]!.openingBalance;
    delete inconnu.accounts[1]!.openingDate;
    accueil(await auBilan(inconnu));
  });
  it('4 · supprimer le dernier flux, sans point à ajuster, ramène l’accueil', async () => {
    const main = await auBilan(cas({ joint: false }));
    expect(main.querySelector('[data-groupes]')).not.toBeNull();
    app.remove('plannedFlows', 'Salaire');
    await rendu();
    accueil(main);
  });
});
