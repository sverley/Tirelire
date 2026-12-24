/**
 * Relire le relais de soi-même, le temps que l'autre appareil arrive ou réponde (#31, points 8 et 9). Cela ne
 * vaut que l'écran ouvert (C6) : page cachée, écran quitté ou délai passé, l'attente s'arrête.
 */

/** Entre deux lectures, en millisecondes : l'arrivée de l'autre se voit dans les dix secondes. */
export const CADENCE = 4_000;
/** Au-delà, l'attente s'arrête d'elle-même. */
export const LIMITE = 10 * 60_000;

/** Refait `tour` jusqu'à ce qu'il rende vrai ; rend faux si l'attente s'est arrêtée avant. `tour` reçoit de quoi s'interrompre. */
export async function relire(tour: (arret: AbortSignal) => Promise<boolean>, arret: AbortSignal): Promise<boolean> {
  const c = new AbortController();
  const arreter = () => c.abort();
  const siCachee = () => {
    if (document.hidden) arreter();
  };
  const limite = setTimeout(arreter, LIMITE);
  arret.addEventListener('abort', arreter);
  document.addEventListener('visibilitychange', siCachee);
  if (arret.aborted) arreter();
  siCachee();
  try {
    while (!c.signal.aborted) {
      if (await tour(c.signal)) return true;
      await new Promise<void>((fin) => {
        const reveil = setTimeout(suite, CADENCE);
        function suite() {
          clearTimeout(reveil);
          c.signal.removeEventListener('abort', suite);
          fin();
        }
        if (c.signal.aborted) suite();
        else c.signal.addEventListener('abort', suite);
      });
    }
    return false;
  } finally {
    clearTimeout(limite);
    arret.removeEventListener('abort', arreter);
    document.removeEventListener('visibilitychange', siCachee);
  }
}
