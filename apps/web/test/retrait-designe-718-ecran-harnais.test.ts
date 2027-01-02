/**
 * Harnais d'audit de #718, composé d'après le test du codeur : la phrase de « Ce que la validation va changer » pour une
 * ligne retirée que d'autres désignent encore. Le cœur : `packages/core/test/retrait-designe-718-harnais.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { designationsDesRetraits, exampleLedger, nouveauBrouillon, preparerValidation, retirerDuBrouillon, type LedgerKey } from '@tirelire/core';
import { direDifference } from '../src/lib/differenceAssistant';

/** Ce que le résumé dit de la ligne `id`, retirée seule du budget de l'exemple. */
function dite(key: LedgerKey, id: string, projet = exampleLedger()) {
  const b = nouveauBrouillon(projet);
  retirerDuBrouillon(b, projet, key, id);
  const { difference, preparation } = preparerValidation(projet, b);
  if (!preparation.ok) throw new Error(preparation.message);
  const nommer = (prop: string, x: string) => (prop === 'tirelireId' ? projet.tirelires.find((t) => t.id === x)?.name : undefined);
  const ordres = projet.plannedFlows.filter((f) => f.id === 'flow-vir-livret');
  return direDifference(difference, [], nommer, ordres, designationsDesRetraits(difference, projet, preparation));
}

describe('[niveau 2] #718 · 6 — la phrase d’une ligne retirée', () => {
  it('dit les opérations, les automatismes et les lignes du budget par leur nom ; sans rien de plus quand rien ne la désigne', () => {
    expect(dite('categories', 'cat-enfants').parties[0]!.retraits).toEqual([{ texte: '« Enfants »', detail: '2 opérations s’y rapportent encore : cela ne change pas' }]);
    const projet = exampleLedger();
    projet.automations.push({ id: 'a', selection: {}, action: { categoryId: 'cat-enfants' }, rank: 'a' });
    projet.categories.push({ id: 'cat-ecole', name: 'École', nature: 'expense', parentId: 'cat-enfants' }, { id: 'cat-libre', name: 'Libre', nature: 'expense' });
    expect(dite('categories', 'cat-enfants', projet).parties[0]!.retraits[0]!.detail).toBe('2 opérations, 1 automatisme et « École » s’y rapportent encore : cela ne change pas');
    projet.categories.push({ id: 'cat-lycee', name: 'Lycée', nature: 'expense', parentId: 'cat-ecole' });
    expect(dite('categories', 'cat-ecole', projet).parties[0]!.retraits[0]!.detail).toBe('« Lycée » s’y rapporte encore : cela ne change pas');
    expect(dite('categories', 'cat-libre', projet).parties[0]!.retraits).toEqual([{ texte: '« Libre »' }]);
  });
  it('un ordre permanent enregistré garde sa phrase et ne se répète pas ; un besoin sans nom se dit par sa tirelire, sans identifiant', () => {
    const d = dite('tirelires', 'env-vac');
    const detail = d.parties.find((p) => p.retraits.length)!.retraits[0]!.detail;
    // Les vacances ont été payées : des opérations, le besoin et la catégorie s'y rapportent.
    expect(detail).toMatch(/^\d+ opérations, l’objectif de « Vacances » et « Vacances » s’y rapportent encore : cela ne change pas$/);
    expect(detail).not.toContain('Virement Livret A');
    expect(JSON.stringify(d.ordres)).toMatch(/Virement Livret A/);
  });
});
