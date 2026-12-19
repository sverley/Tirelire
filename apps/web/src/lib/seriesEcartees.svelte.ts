/**
 * Les séries écartées (#458, point 10) : un geste de la session, que rien n'enregistre (D30, D91, I8).
 * Elles restent écartées tant que l'application reste ouverte — y compris quand on quitte le Bilan et
 * qu'on y revient — et tant que les opérations qui les fondent ne changent pas (`seriesKey`) ; elles
 * reviennent à l'ouverture suivante, puisque rien n'est gardé hors de la mémoire de la page.
 */
export const seriesEcartees = $state<{ cles: string[] }>({ cles: [] });
