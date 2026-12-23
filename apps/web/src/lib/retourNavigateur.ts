/**
 * Le retour du téléphone ou du navigateur, dans l'application web (#658) : il fait ce que fait le retour de
 * l'application, puis sort depuis le Plan.
 *
 * L'historique du navigateur porte autant d'entrées, au-dessus de celle par laquelle la page est entrée, que
 * l'écran affiché a de retours à faire (`profondeur`). Chacune porte son rang ; l'adresse ne change pas. Elles
 * s'ajoutent quand l'écran avance, à la suite d'un clic — Chrome saute au retour celles qu'une page ajoute sans
 * geste —, jamais en réponse à un retour ; un retour fait dans l'application les reprend.
 */
const CLE = 'tirelire';

export interface Navigation {
  /** À appeler quand le nombre de retours à faire change. */
  suivre(): void;
  /** Cesse d'écouter. */
  arreter(): void;
}

const rangDe = (etat: unknown): number | undefined => {
  const rang = (etat as { [CLE]?: unknown } | null)?.[CLE];
  return typeof rang === 'number' ? rang : undefined;
};

export function relierAuNavigateur(profondeur: () => number, retour: () => void): Navigation {
  const { history } = window;
  // Après un rechargement, le rang de l'entrée courante est gardé : l'application s'ouvre sur le Plan, sans
  // retour à faire, et le premier `suivre` revient à l'entrée d'entrée.
  let position = rangDe(history.state) ?? 0;
  if (rangDe(history.state) === undefined) history.replaceState({ [CLE]: position }, '');
  // Chaque écran se rouvre comme au retour de l'application, sans que le navigateur y remette un défilement.
  history.scrollRestoration = 'manual';
  /** Un `history.go` demandé ici n'est pas encore arrivé : rien d'autre ne se demande avant. */
  let enRoute = false;

  const suivre = (): void => {
    if (enRoute) return;
    const voulue = profondeur();
    while (position < voulue) history.pushState({ [CLE]: ++position }, '');
    if (position > voulue) {
      enRoute = true;
      history.go(voulue - position);
    }
  };

  const auRetour = (e: PopStateEvent): void => {
    const rang = rangDe(e.state);
    if (rang === undefined) {
      // Pas un retour : l'entrée que le navigateur ajoute pour une adresse qui ne change qu'après « # » (un
      // budget porté par l'adresse). Elle prend le rang suivant, puis suit l'écran une fois le budget lu.
      history.replaceState({ [CLE]: ++position }, '');
      setTimeout(suivre);
      return;
    }
    const demande = enRoute;
    enRoute = false;
    // Un retour de l'utilisateur, un écran par entrée remontée. « Page suivante » ne change pas l'écran : `suivre` en revient.
    if (!demande) for (let n = position - rang; n > 0 && profondeur() > 0; n--) retour();
    position = rang;
    suivre();
  };

  window.addEventListener('popstate', auRetour);
  return { suivre, arreter: () => window.removeEventListener('popstate', auRetour) };
}
