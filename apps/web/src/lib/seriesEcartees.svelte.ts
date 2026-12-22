import { seriesKey, type DetectedSeries } from '@tirelire/core';

/**
 * Les séries écartées (#458, point 10) : un geste de la session, que rien n'enregistre (D30, D91, I8).
 * Elles restent écartées tant que l'application reste ouverte — y compris quand on quitte le Bilan et
 * qu'on y revient — et tant que les opérations qui les fondent ne changent pas (`seriesKey`) ; elles
 * reviennent à l'ouverture suivante, puisque rien n'est gardé hors de la mémoire de la page.
 */
export const seriesEcartees = $state<{ cles: string[] }>({ cles: [] });

/** Les séries que le bloc « Séries repérées » propose : celles que le cœur repère, moins les écartées (#473, point 3, vi). */
export function seriesProposees<S extends DetectedSeries>(series: readonly S[]): S[] {
  const ecartees = new Set(seriesEcartees.cles);
  return series.filter((s) => !ecartees.has(seriesKey(s)));
}
