/**
 * Petites actions Svelte partagées par les vues.
 */

/**
 * Donne à la page la hauteur réelle de l'en-tête collant, marge du système mise à part (`--entete-utile`) : `app.css`
 * en tire `--entete-hauteur`, sous laquelle le défilement s'arrête. Elle varie avec les polices, qui replient la date
 * sur deux lignes, et avec le nom du jeu (#299). La marge (#892) s'ajoute en CSS : elle compte dès qu'elle change.
 */
export function mesurerEntete(entete: HTMLElement) {
  const racine = document.documentElement;
  const mesurer = () => {
    const style = getComputedStyle(entete);
    // L'en-tête a le même rembourrage en haut et en bas ; ce que le haut a de plus est la marge du système.
    const marge = parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) || 0;
    if (entete.offsetHeight) racine.style.setProperty('--entete-utile', `${entete.offsetHeight - marge}px`);
  };
  mesurer();
  const observateur = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(mesurer);
  observateur?.observe(entete, { box: 'border-box' });
  return {
    destroy() {
      observateur?.disconnect();
      racine.style.removeProperty('--entete-utile');
    },
  };
}

/**
 * Amène l'élément dans le champ de vision quand il apparaît, en déplaçant le moins possible.
 *
 * Sert aux panneaux d'édition, qui s'ouvrent sous la ligne qu'ils modifient : sur un téléphone,
 * une ligne en bas d'écran ouvrirait sinon son formulaire sous le pli, et taper « Modifier »
 * n'aurait l'air de rien faire. `block: 'nearest'` ne bouge rien si le panneau est déjà visible.
 */
export function revealed(node: HTMLElement) {
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  requestAnimationFrame(() => {
    node.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
  });
}

/**
 * Amène à l'écran l'élément dont `attribut` vaut `valeur`, et y met le focus : la carte ou la ligne qu'un geste
 * du rapport a nommée (#629, point 7), ou qu'un avertissement du budget fait corriger (#548). `champ` désigne ce qui,
 * dans l'élément, prend le focus à sa place. Sans valeur, ou si l'élément n'est pas à l'écran, rien ne bouge.
 */
export function montrerLaCible(attribut: string, valeur: string | undefined, champ?: string): void {
  if (valeur === undefined) return;
  const cible = [...document.querySelectorAll<HTMLElement>(`[${attribut}]`)].find((e) => e.getAttribute(attribut) === valeur);
  if (!cible) return;
  ((champ && cible.querySelector<HTMLElement>(champ)) || cible).focus({ preventScroll: true });
  revealedEntier(cible);
}

/**
 * Amène un panneau entier dans la zone visible : sous l'en-tête collant, au-dessus de la barre d'onglets
 * fixe du bas (D59) et le message qui la surmonte quand l'enregistrement est refusé (#594). Un panneau plus grand que la zone a son haut sous l'en-tête. Ne bouge rien s'il y
 * est déjà. Attend deux rendus, pour passer après l'amenée du titre que fait `revealed` dans le panneau.
 */
export function revealedEntier(node: HTMLElement) {
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const haut = document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0;
      const bas = (document.querySelector('.refus-enregistrement') ?? document.querySelector('.tabbar'))?.getBoundingClientRect().top ?? window.innerHeight;
      const r = node.getBoundingClientRect();
      const marge = 8;
      let dy = 0;
      if (r.height + marge >= bas - haut || r.top < haut) dy = r.top - haut - marge;
      else if (r.bottom > bas) dy = r.bottom - bas + marge;
      if (dy) window.scrollBy({ top: dy, behavior: reduced ? 'auto' : 'smooth' });
    });
  });
}
