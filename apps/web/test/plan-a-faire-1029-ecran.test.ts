// @vitest-environment jsdom
/**
 * Tests du codeur de #1029 : le Plan s'ouvre sur ce qui est à faire, ce qui est en place se replie, le
 * chiffre d'abord. Sans navigateur, à l'écran, et au cœur pour ce qu'il compte.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { exampleLedger, planScreenFigures, computePlan, readReport, type Ledger } from '@tirelire/core';
import { LECTURE_844, ranges } from './ordres-844-donnees';
import { allerA, app, cliquerExactement, fixerLeJour, ouvrirLApplication, presser, rendu, t, tous } from './ecran';

fixerLeJour(LECTURE_844);

const carte = (id: string) => document.querySelector<HTMLElement>(`[data-compte-plan="${id}"]`);
const ligne = (id: string) => carte(id)!.querySelector<HTMLButtonElement>(':scope > .ligne-compte');
const chiffre = () => t(document.querySelector('[data-virements]'));
async function poser(l: Ledger) {
  await app.replaceWith(l);
  await rendu();
  await allerA('Plan');
}
const aJour = () => ranges([{ id: 'taxe', nom: 'Taxe', demande: 10000, vire: 10000 }]);
const aCorriger = () => ranges([{ id: 'taxe', nom: 'Taxe', demande: 20000, vire: 10000 }]);

beforeEach(async () => {
  await ouvrirLApplication();
});

describe('[niveau 4] #1029 · à faire, en place', () => {
  it('[niveau 4] points 1, 4 et 5 — une carte en place est une ligne qui dit la demande, l’état et le montant, et qui la rouvre et la replie', async () => {
    await poser(aJour());
    expect(chiffre()).toBe('Aucun à mettre à jour, 1 en place.');
    expect(ligne('livret')!.getAttribute('aria-expanded')).toBe('false');
    expect(t(carte('livret'))).toContain('le budget demande 100,00 € par période');
    expect(t(carte('livret'))).toContain('au montant du budget');
    expect(carte('livret')!.querySelectorAll('.actions button')).toHaveLength(0);
    await presser(ligne('livret')!);
    expect(ligne('livret')!.getAttribute('aria-expanded')).toBe('true');
    expect(t(carte('livret'))).toContain('Corriger mon ordre');
    expect(carte('livret')!.querySelector('[data-explication] summary')!.textContent).toBe('Comment lire ce chiffre');
    await presser(ligne('livret')!);
    expect(t(carte('livret'))).not.toContain('Corriger mon ordre');
  });

  it('[niveau 4] points 3 et 8 — une carte à faire est entière ; le geste ne la replie ni ne la déplace, le chiffre suit', async () => {
    await poser(aCorriger());
    expect(chiffre()).toBe('1 à mettre à jour, 0 en place.');
    expect(ligne('livret')).toBeNull();
    await presser(tous<HTMLButtonElement>('button', carte('livret')!).find((b) => t(b) === 'Confirmer mon nouvel ordre')!);
    expect(chiffre()).toBe('Aucun à mettre à jour, 1 en place.');
    expect(ligne('livret')).toBeNull();
    expect(t(carte('livret'))).toContain('Corriger mon ordre');
    // Point 7 : à l'affichage suivant, tout est refermé.
    await allerA('Bilan');
    await allerA('Plan');
    expect(ligne('livret')!.getAttribute('aria-expanded')).toBe('false');
  });

  it('[niveau 4] point 7 — changer de période referme', async () => {
    await poser(aJour());
    await presser(ligne('livret')!);
    const periodes = tous<HTMLButtonElement>('main .actions .btn.small').slice(0, 6).map(t);
    expect(await cliquerExactement(periodes.at(-1)!)).toBe(true);
    expect(ligne('livret')!.getAttribute('aria-expanded')).toBe('false');
  });

  it('[niveau 4] point 7 — changer de période referme aussi le repli des comptes au solde inconnu et ceux d’une carte à faire', async () => {
    const l = aCorriger();
    for (const c of l.accounts) {
      delete (c as Partial<typeof c>).openingBalance;
      delete (c as Partial<typeof c>).openingDate;
    }
    await poser(l);
    const replis = () => tous<HTMLDetailsElement>('.solde-inconnu details, [data-compte-plan] details');
    expect(document.querySelector('.solde-inconnu details')).not.toBeNull();
    expect(carte('livret')!.querySelector('details')).not.toBeNull();
    for (const d of replis()) d.open = true;
    const periodes = tous<HTMLButtonElement>('main .actions .btn.small').slice(0, 6).map(t);
    expect(await cliquerExactement(periodes.at(-1)!)).toBe(true);
    expect(replis().filter((d) => d.open)).toHaveLength(0);
  });

  it('[niveau 4] points 11, 12 et 14 — le chiffre d’abord, et les listes longues repliées', async () => {
    await poser(exampleLedger());
    const sous = (titre: string) => tous('main h2').find((h) => t(h) === titre)!.nextElementSibling!;
    expect(t(sous('Tirelires'))).toMatch(/^\d+ objectifs.* · couvert par les revenus /);
    expect(sous('Tirelires').nextElementSibling!.hasAttribute('data-repli')).toBe(true);
    expect(t(sous('Tirelires').nextElementSibling!.querySelector('summary'))).toMatch(/^Voir les \d+ objectifs/);
    expect(t(sous('Le budget, période par période'))).toMatch(/^6 périodes(, dont \d+ où un objectif n’est pas couvert)?$/);
    expect(t(document.querySelector('[data-periode]')!.closest('details')!.querySelector('summary'))).toBe('Voir les 6 périodes');
  });

  it('[niveau 4] points 2 et 17 — le cœur compte comme le bloc « Virements permanents » du rapport', () => {
    const l = exampleLedger();
    const plan = computePlan(l, LECTURE_844, LECTURE_844);
    const lu = planScreenFigures(l, plan);
    const bloc = readReport(l, { id: 'x', name: 'x', description: 'x', blocks: [{ block: 'standingTransfers' }] }, LECTURE_844).blocks[0]!;
    expect(lu.transfers).toEqual((bloc as unknown as { values: { counts: unknown } }).values.counts);
    expect(lu.accountsInPlace.count).toBe(lu.cards.filter((c) => !c.toDo).length);
  });
});
