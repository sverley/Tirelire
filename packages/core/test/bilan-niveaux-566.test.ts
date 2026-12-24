import { describe, expect, it } from 'vitest';
import { REPORT_PATTERNS, readReport } from '../src/index.js';
import { JOUR, MOIS, foyer, poser } from './bilan-niveaux-566-foyer.js';

describe('[niveau 4] #566 · « Où part l’argent » et la ligne « sans sous-catégorie » (points 3 et 9)', () => {
  it('sa seule sœur n’ayant aucune dépense, la ligne ne répète pas sa catégorie', () => {
    const l = foyer();
    for (const m of MOIS) poser(l, `vie-${m}`, `2026-${m}-10`, -30, ['vie', 30]);
    const rapport = readReport(l, { ...REPORT_PATTERNS[0]!, blocks: [{ block: 'categorySpending' }] }, JOUR);
    const bloc = rapport.blocks[0]!;
    expect(bloc.status).toBe('read');
    const lignes = (bloc.status === 'read' ? (bloc.values as { categories: { categoryId: string; withoutSubcategory?: true }[] }).categories : []).filter((c) => c.categoryId === 'vie' || c.categoryId === 'marche');
    expect(lignes.map((c) => [c.categoryId, c.withoutSubcategory])).toEqual([['vie', undefined]]);
  });
});
