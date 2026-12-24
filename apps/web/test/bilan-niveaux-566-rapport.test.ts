// @vitest-environment jsdom
/** #566, point 9 : « Où part l'argent » à l'écran du rapport — une ligne par ligne du cœur, chaque sous-catégorie sous sa parente. */
import { beforeEach, describe, expect, it } from 'vitest';
import { REPORT_PATTERNS, readReport } from '@tirelire/core';
import { allerA, app, ouvrirLApplication, presser, rendu, tous } from './ecran';
import { JOUR, foyer } from '../../../packages/core/test/bilan-niveaux-566-foyer';

window.scrollTo = (() => {}) as typeof window.scrollTo;
window.scrollBy = (() => {}) as typeof window.scrollBy;

beforeEach(async () => {
  localStorage.clear();
  await ouvrirLApplication();
  await app.replaceWith(foyer(false));
  app.asOf = JOUR;
  await rendu();
  await allerA('Bilan');
  await presser(tous('main [data-entree-rapport] button')[0]!);
});

describe('[niveau 4] #566 · le rapport à l’écran, catégories à niveaux', () => {
  it('garde les niveaux du cœur, les catégories de premier niveau par moyenne, et la ligne « sans sous-catégorie » à part', () => {
    const b = readReport(app.ledger, REPORT_PATTERNS[0]!, JOUR).blocks.find((x) => x.block === 'categorySpending')!;
    if (b.block !== 'categorySpending' || b.status !== 'read') throw new Error('bloc non lu');
    const coeur = b.values.categories;
    expect(coeur.some((c) => c.withoutSubcategory)).toBe(true);
    const lues = tous('main [data-bloc="categorySpending"] [data-categorie]').map((x) => [x.dataset['categorie'], Number(x.dataset['niveau'])]);
    expect(lues).toHaveLength(coeur.length);
    // Sous chaque catégorie de premier niveau, les lignes et l'ordre du cœur.
    const groupes = coeur.reduce<(typeof coeur)[]>((g, c) => (c.level === 1 ? [...g, [c]] : [...g.slice(0, -1), [...g.at(-1)!, c]]), []);
    groupes.sort((a, z) => z[0]!.average - a[0]!.average);
    expect(lues).toEqual(groupes.flat().map((c) => [c.categoryId, c.level]));
  });
});
