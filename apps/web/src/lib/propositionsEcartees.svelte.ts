import type { TirelireProposal } from '@tirelire/core';

/**
 * Les tirelires proposées écartées (#459, point 10), par leur clé : un geste de la session, que rien
 * n'enregistre (D30, D91, I8), comme pour les séries (`seriesEcartees`). Elles restent écartées tant que
 * l'application reste ouverte, y compris quand on quitte le Bilan et qu'on y revient, et reviennent à
 * l'ouverture suivante.
 */
export const propositionsEcartees = $state<{ cles: string[] }>({ cles: [] });

/** Les tirelires et les besoins que le bloc « Tirelires proposées » propose : ceux que le cœur propose, moins les écartés (#473, point 3, vii). */
export function propositionsProposees(proposals: readonly TirelireProposal[]): TirelireProposal[] {
  const ecartees = new Set(propositionsEcartees.cles);
  return proposals.filter((p) => !ecartees.has(p.key));
}
