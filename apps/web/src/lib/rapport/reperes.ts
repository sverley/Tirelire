/**
 * Ce que l'appareil retient du Bilan de chaque jeu de données (#299, point 7 ; #895) : le dernier bilan choisi, celui
 * sur lequel il s'ouvre, les blocs déjà vus. Le premier jeu garde les noms d'avant #299 ; les autres ont les leurs.
 */
import { PREMIER } from '../jeux';

export const DERNIER = 'dernierPatron';
export const OUVERTURE = 'patronDOuverture';
export const VUS = 'blocsVus.';

export const cleDuRepere = (jeu: string, repere: string): string => `${jeu === PREMIER ? 'tirelire.' : `tirelire/jeu/${jeu}/`}${repere}`;

export function lireRepere(cle: string): string | undefined {
  try {
    return localStorage.getItem(cle) ?? undefined;
  } catch {
    return undefined;
  }
}

/** Efface ceux d'un jeu retiré de cet appareil (point 12). */
export function oublierLesReperes(jeu: string): void {
  try {
    const [dernier, ouverture, vus] = [DERNIER, OUVERTURE, VUS].map((r) => cleDuRepere(jeu, r));
    for (const c of Object.keys(localStorage)) if (c === dernier || c === ouverture || c.startsWith(vus!)) localStorage.removeItem(c);
  } catch {
    // L'appareil ne garde rien.
  }
}
