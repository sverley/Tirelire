// @vitest-environment jsdom
/**
 * Test du codeur de #566 : au Bilan, chaque niveau de catégorie se lit sous sa parente (points 2, 3 et 6). Le calcul :
 * `packages/core/test/bilan-niveaux-566.test.ts` ; la mise en page à 375 px : `navigateur/bilan-niveaux-566.test.ts`.
 */
import { expect, it } from 'vitest';
import { foyer } from '../../../packages/core/test/bilan-niveaux-566-foyer';
import { allerAuBilan, app, ouvrirLApplication, rendu, t, tous } from './ecran';

it('[niveau 4] les sous-catégories sous leur parente, en retrait, la part de la parente d’abord ; seule la ligne comparée offre « Adopter »', async () => {
  await ouvrirLApplication();
  await app.replaceWith(foyer(false));
  await rendu();
  await allerAuBilan('Ce qui a été dépensé');
  const lignes = () => tous('.ligne-bilan');
  const nom = (l: Element) => t(l.querySelector('strong'));
  const lues = lignes().map((l) => [nom(l), Number((l as HTMLElement).style.getPropertyValue('--crans'))]);
  expect(lues.slice(0, 7)).toEqual([
    ['Logement', 0],
    ['Logement sans sous-catégorie', 1],
    ['Énergie', 1],
    ['Électricité', 2],
    ['Électricité sans sous-catégorie', 3],
    ['Chauffage', 3],
    ['Eau', 1],
  ]);
  expect(lues.slice(-2)).toEqual([['Vie courante', 0], ['Marché', 1]]);

  const ouvrir = async (n: string) => {
    lignes().find((l) => nom(l) === n)!.querySelector<HTMLButtonElement>('button.row')!.click();
    await rendu();
    return lignes().find((l) => nom(l) === n)!;
  };
  const logement = await ouvrir('Logement');
  expect(t(logement)).toContain('cible 80,00 €');
  expect(t(logement)).toContain('en moyenne 30,00 € au-dessus du budget');
  expect(tous('button', logement).map(t)).toContain('Adopter');
  // Août : la facture ventilée et le radiateur, chacun une fois.
  expect(tous('tbody tr', logement).map((r) => t(r.lastElementChild!)).slice(0, 2)).toEqual(['0', '2']);
  for (const n of ['Logement sans sous-catégorie', 'Énergie']) {
    const l = await ouvrir(n);
    expect(tous('table', l), n).toHaveLength(1);
    expect(tous('table', logement), 'une seule ligne dépliée').toHaveLength(0);
    expect(t(l), n).not.toContain('cible');
    expect(tous('button', l).map(t), n).not.toContain('Adopter');
  }
});
