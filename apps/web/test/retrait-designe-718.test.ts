/** Test du codeur de #718 : la phrase de « Ce que la validation va changer » pour une ligne encore désignée. */
import { describe, expect, it } from 'vitest';
import { designationsDesRetraits, emptyLedger, type DifferenceBudget } from '@tirelire/core';
import { direDifference } from '../src/lib/differenceAssistant';

describe('[niveau 4] #718 · 6', () => {
  it('une ligne retirée dit ce qui la désigne encore ; une ligne que rien ne désigne se lit sans rien de plus', () => {
    const projet = emptyLedger();
    projet.categories = [
      { id: 'cat-a', name: 'A', nature: 'expense' },
      { id: 'cat-b', name: 'B', nature: 'expense' },
      { id: 'cat-c', name: 'Sous-A', nature: 'expense', parentId: 'cat-a' },
    ];
    const [a, b] = projet.categories;
    const difference: DifferenceBudget = { tables: { categories: { ajouts: [], modifications: [], retraits: [a!, b!] as never } }, reglages: [] };
    const application = { ecritures: [], retraits: [{ cle: 'categories' as const, id: 'cat-a' }, { cle: 'categories' as const, id: 'cat-b' }] };
    const dite = direDifference(difference, [], () => undefined, [], designationsDesRetraits(difference, projet, application));
    expect(dite.parties[0]!.retraits).toEqual([{ texte: '« A »', detail: '« Sous-A » s’y rapporte encore : cela ne change pas' }, { texte: '« B »' }]);
  });
});
