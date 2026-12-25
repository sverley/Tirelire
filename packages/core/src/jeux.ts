/**
 * Un fichier que l'utilisateur donne, devant les données déjà là (#299, D100) : est-ce le même jeu de données ?
 * L'application et la ligne de commande le décident ici. Deux jeux ne se fusionnent pas : le fichier d'un autre
 * jeu remplace les données, ou s'ouvre à côté.
 */
import type { LedgerStore } from './store.js';

/**
 * Ce que les données d'un fichier sont pour celles de l'instance : `same`, celles du même jeu ; `blank`,
 * l'instance est vierge, il n'y a rien à perdre ; `other`, celles d'un autre jeu, ou d'un fichier qui ne dit
 * pas duquel il est.
 */
export type FileEffect = 'same' | 'blank' | 'other';

/** `file` : le fichier, ouvert et vérifié (`verifier`). */
export function fileEffect(store: LedgerStore, file: LedgerStore): FileEffect {
  if (!file.datasetIdDrawn && file.datasetId === store.datasetId) return 'same';
  return store.isBlank() ? 'blank' : 'other';
}
