// @vitest-environment jsdom
/** #566, point 9 : « Où part l'argent » à l'écran du rapport — une ligne par ligne du cœur, chaque sous-catégorie sous sa parente. */
import { beforeEach, describe, expect, it } from 'vitest';
import { REPORT_PATTERNS, readReport } from '@tirelire/core';
import { allerA, app, ouvrirLApplication, presser, rendu, tous } from './ecran';
import { JOUR, foyer, poser } from '../../../packages/core/test/bilan-niveaux-566-foyer';

window.scrollTo = (() => {}) as typeof window.scrollTo;
window.scrollBy = (() => {}) as typeof window.scrollBy;

beforeEach(async () => {
  localStorage.clear();
  await ouvrirLApplication();
  const l = foyer(false);
  // Dans la période en cours, partielle : le total d'« Eau » passe devant celui d'« Énergie », pas sa moyenne (D25).
  poser(l, 'fuite', '2026-09-05', -500, ['eau', 500]);
  await app.replaceWith(l);
  app.asOf = JOUR;
  await rendu();
  await allerA('Bilan');
  await presser(tous('main [data-entree-rapport] button')[0]!);
});

describe('[niveau 4] #566 · le rapport à l’écran, catégories à niveaux', () => {
  it('trie par moyenne à chaque niveau entre les catégories d’une même parente, « sans sous-catégorie » en tête', () => {
    const b = readReport(app.ledger, REPORT_PATTERNS[0]!, JOUR).blocks.find((x) => x.block === 'categorySpending')!;
    if (b.block !== 'categorySpending' || b.status !== 'read') throw new Error('bloc non lu');
    const coeur = b.values.categories;
    const lignes = tous('main [data-bloc="categorySpending"] [data-categorie]');
    expect(lignes).toHaveLength(coeur.length);
    const lues = lignes.map((x) => `${x.dataset['categorie']}@${x.dataset['niveau']}`);
    const rang = (cle: string) => lues.indexOf(cle);
    // « Eau » précède « Énergie » au cœur, par total ; l'écran les range par moyenne.
    expect(coeur.findIndex((c) => c.categoryId === 'eau')).toBeLessThan(coeur.findIndex((c) => c.categoryId === 'energie'));
    expect(lues.slice(rang('logement@1'), rang('logement@1') + 7)).toEqual([
      'logement@1', 'logement@2', 'energie@2', 'electricite@3', 'electricite@4', 'chauffage@4', 'eau@2',
    ]);
  });
});
