/**
 * Ce que l'appareil retient du Bilan de chaque jeu de données (#299, point 7 ; #895) : le dernier bilan choisi, celui
 * sur lequel il s'ouvre, les blocs déjà vus. Le premier jeu garde les noms d'avant #299 ; les autres ont les leurs, et
 * ceux d'un profil sont à lui (#908). Ils restent lisibles : ce sont des choix d'affichage.
 */
import { lieuDe } from '../jeux';

export const DERNIER = 'dernierPatron';
export const OUVERTURE = 'patronDOuverture';
export const VUS = 'blocsVus.';

export const cleDuRepere = (jeu: string, repere: string): string => `${lieuDe(jeu).reperes}${repere}`;

export function lireRepere(cle: string): string | undefined {
  try {
    return localStorage.getItem(cle) ?? undefined;
  } catch {
    return undefined;
  }
}

/** Les repères gardés sous ce préfixe, sans lui. */
function lesReperes(prefixe: string): string[] {
  const noms = Object.keys(localStorage).flatMap((c) => (c.startsWith(prefixe) ? [c.slice(prefixe.length)] : []));
  return noms.filter((n) => n === DERNIER || n === OUVERTURE || n.startsWith(VUS));
}

/** Efface ceux d'un jeu retiré de cet appareil (point 12). */
export function oublierLesReperes(jeu: string): void {
  effacerLesReperes(lieuDe(jeu).reperes);
}

export function effacerLesReperes(prefixe: string): void {
  try {
    for (const n of lesReperes(prefixe)) localStorage.removeItem(prefixe + n);
  } catch {
    // L'appareil ne garde rien.
  }
}

/** Ceux d'un jeu qu'un profil vient de reprendre (#908) : ils le suivent, sans remplacer ceux qu'il y a déjà choisis. */
export function deplacerLesReperes(de: string, vers: string): void {
  try {
    for (const n of lesReperes(de)) {
      const valeur = localStorage.getItem(de + n)!;
      localStorage.removeItem(de + n);
      if (localStorage.getItem(vers + n) !== null) continue;
      try {
        localStorage.setItem(vers + n, valeur);
      } catch (err) {
        localStorage.setItem(de + n, valeur); // la place manque : ils attendent la prochaine ouverture
        throw err;
      }
    }
  } catch {
    // L'appareil ne garde rien.
  }
}
