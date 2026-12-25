// @vitest-environment jsdom
/**
 * Harnais d'audit de #566, à l'écran (test du codeur) : chaque niveau de catégorie se lit sous sa parente (points 2, 3 et 6),
 * et au rapport, « Où part l'argent » trie à chaque niveau par moyenne (point 9).
 * Le calcul : `packages/core/test/bilan-niveaux-566-harnais.test.ts`. Niveau 2 (D83).
 */
import { expect, it } from 'vitest';
import { REPORT_PATTERNS, readReport } from '@tirelire/core';
import { JOUR, foyer, poser } from '../../../packages/core/test/bilan-niveaux-566-foyer';
import { allerA, allerAuBilan, app, ouvrirLApplication, presser, rendu, t, tous } from './ecran';

window.scrollTo = (() => {}) as typeof window.scrollTo;
window.scrollBy = (() => {}) as typeof window.scrollBy;

it('[niveau 2] les sous-catégories sous leur parente, en retrait, la part de la parente d’abord ; seule la ligne comparée offre « Adopter »', async () => {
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
  expect(t(logement)).toContain('80,00 € par période');
  expect(t(logement)).toContain('en moyenne 30,00 € au-dessus du budget');
  expect(tous('button', logement).map(t)).toContain('Adopter');
  // Août : la facture ventilée et le radiateur, chacun une fois.
  expect(tous('tbody tr', logement).map((r) => t(r.lastElementChild!)).slice(0, 2)).toEqual(['0', '2']);
  for (const n of ['Logement sans sous-catégorie', 'Énergie']) {
    const l = await ouvrir(n);
    expect(tous('table', l), n).toHaveLength(1);
    expect(tous('table', logement), 'une seule ligne dépliée').toHaveLength(0);
    expect(t(l), n).not.toContain('par période');
    expect(tous('button', l).map(t), n).not.toContain('Adopter');
  }
});

it('[niveau 2] au rapport, les catégories d’une même parente par moyenne, à chaque niveau, chacune suivie de ses descendantes, « sans sous-catégorie » en tête', async () => {
  await ouvrirLApplication();
  const l = foyer(false);
  // Dans la période en cours, partielle : le total d'« Eau » passe devant celui d'« Énergie », pas sa moyenne (D25) ;
  // de même « Droite » devant « Gauche », au premier niveau.
  poser(l, 'fuite', '2026-09-05', -500, ['eau', 500]);
  poser(l, 'detour', '2026-09-05', -100, ['droite', 100]);
  await app.replaceWith(l);
  app.asOf = JOUR;
  await rendu();
  await allerA('Bilan');
  await presser(tous('main [data-entree-rapport] button')[0]!);

  const bloc = readReport(app.ledger, REPORT_PATTERNS[0]!, JOUR).blocks.find((x) => x.block === 'categorySpending')!;
  if (bloc.block !== 'categorySpending' || bloc.status !== 'read') throw new Error('bloc non lu');
  const coeur = bloc.values.categories.map((c) => c.name);
  expect(coeur.indexOf('Eau')).toBeLessThan(coeur.indexOf('Énergie'));
  expect(coeur.indexOf('Droite')).toBeLessThan(coeur.indexOf('Gauche'));

  const lues = tous('main [data-bloc="categorySpending"] [data-categorie]').map((x) => [x.querySelector('.label')!.firstChild!.textContent, Number(x.style.getPropertyValue('--crans'))]);
  const attendu = [
    ['Logement', 0],
    ['Logement sans sous-catégorie', 1],
    ['Énergie', 1],
    ['Électricité', 2],
    ['Électricité sans sous-catégorie', 3],
    ['Chauffage', 3],
    ['Eau', 1],
    ['Gauche', 0],
    ['Gauche sans sous-catégorie', 1],
    ['Pendue', 1],
    ['Droite', 0],
    ['Égarée', 0],
  ];
  expect(lues).toEqual(attendu);
  // Le tableau par période suit le même ordre.
  expect(tous('main [data-bloc="categorySpending"] tbody tr').map((r) => t(r.firstElementChild!))).toEqual(attendu.map(([n]) => n));
});
