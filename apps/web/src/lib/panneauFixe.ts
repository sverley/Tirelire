/**
 * Le panneau des opérations sélectionnées (#1024, D59) : fixé à la fenêtre, entre l'en-tête et la barre d'onglets, en
 * bas sur téléphone, à droite sur ordinateur (`app.css`). Ses bornes se mesurent, car elles varient : l'en-tête porte
 * parfois le nom du jeu (#299), et un enregistrement refusé se dit au-dessus des onglets (#594).
 */

/** Ce que le clavier logiciel prend au bas de la fenêtre ; un zoom, ou une barre du navigateur, n'en est pas un. */
function clavier(): number {
  const vue = window.visualViewport;
  if (!vue || Math.abs(vue.scale - 1) > 0.01) return 0;
  const pris = window.innerHeight - vue.height - vue.offsetTop;
  return pris > 100 ? Math.round(pris) : 0;
}

/** Tient le panneau entre l'en-tête et la barre d'onglets, au-dessus du clavier logiciel, et réserve sa hauteur au bas de la page. */
export function amarrer(panneau: HTMLElement) {
  const racine = document.documentElement;
  const entete = document.querySelector<HTMLElement>('.topbar');
  const bas = document.querySelector<HTMLElement>('.bas');
  const mesurer = () => {
    racine.style.setProperty('--entete-hauteur', `${entete?.offsetHeight ?? 0}px`);
    racine.style.setProperty('--bas-hauteur', `${bas?.offsetHeight ?? 0}px`);
    racine.style.setProperty('--clavier-hauteur', `${clavier()}px`);
    racine.style.setProperty('--panneau-hauteur', `${panneau.offsetHeight}px`);
  };
  mesurer();
  const observateur = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(mesurer);
  for (const e of [panneau, entete, bas]) if (e) observateur?.observe(e);
  const vue = window.visualViewport;
  vue?.addEventListener('resize', mesurer);
  vue?.addEventListener('scroll', mesurer);
  return {
    destroy() {
      observateur?.disconnect();
      vue?.removeEventListener('resize', mesurer);
      vue?.removeEventListener('scroll', mesurer);
      for (const v of ['--entete-hauteur', '--bas-hauteur', '--clavier-hauteur', '--panneau-hauteur']) racine.style.removeProperty(v);
    },
  };
}

/**
 * Amène la ligne d'une opération, ou celle d'un groupe (#1025), entre l'en-tête et ce qui couvre le bas de la fenêtre — le panneau, s'il est en bas —,
 * sans déplacer le focus, ni la page si la ligne y est déjà. Une ligne plus haute que la place a sa case, en haut, à l'écran.
 * Attend deux rendus : le panneau est alors mesuré, et sa hauteur réservée.
 */
export function montrerHorsDuPanneau(id: string): void {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const ligne = [...document.querySelectorAll<HTMLElement>('main [data-operation], main [data-groupe]')].find((e) => (e.dataset['operation'] ?? e.dataset['groupe']) === id);
      if (!ligne) return;
      const r = ligne.getBoundingClientRect();
      const panneau = document.querySelector('.panneau-selection')?.getBoundingClientRect();
      const haut = document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0;
      const barre = document.querySelector('.bas')?.getBoundingClientRect().top ?? window.innerHeight;
      const bas = panneau && panneau.left < r.right ? Math.min(barre, panneau.top) : barre;
      const dy = r.top < haut ? r.top - haut : r.bottom > bas ? Math.min(r.bottom - bas, r.top - haut) : 0;
      if (dy) window.scrollBy({ top: dy, behavior: 'auto' });
    }),
  );
}
