/**
 * Le signal d'un appareil dont l'heure est très en avance (#604) : ce que le cœur rend d'un échange,
 * gardé le temps de la session, et dit. Sans Svelte ni navigateur.
 */
import type { ClockAhead } from '@tirelire/core';

/** Les signaux après un échange avec `site` : au plus un par appareil, celui du dernier message reçu de lui. */
export function signauxApres(signaux: ClockAhead[], site: string, recu: ClockAhead | undefined): ClockAhead[] {
  const autres = signaux.filter((s) => s.site !== site);
  return recu ? [...autres, recu] : autres;
}

export function direHorlogeEnAvance(s: ClockAhead): string {
  return `L'heure de « ${s.name ?? s.site} » a ${s.days} jour${s.days > 1 ? 's' : ''} d'avance sur celle de cet appareil. Vérifiez la date et l'heure des deux appareils : une heure fausse peut faire retenir la mauvaise version d'une ligne modifiée des deux côtés.`;
}
