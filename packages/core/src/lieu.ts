/**
 * Les mots qui dépendent du lieu d'où le cœur tourne : le clone du dépôt, l'application, ou l'archive livrée à un
 * LLM extérieur (D105). Ici, ceux du clone et de l'application ; `lieu-archive.ts` a ceux de l'archive, que sa
 * construction prend à la place par la condition `tirelire-archive` de `#lieu` (`package.json`).
 */
export interface Lieu {
  /** Comment s'appelle la ligne de commande. */
  appel: string;
  /** Ce que l'aide dit de l'appel, ligne à ligne. */
  aide: readonly string[];
  /** Le dossier où aucune donnée ne se pose, dit après « dans » ou « hors ». */
  dans: string;
  hors: string;
  /** Les mêmes, plus courts, et suivis de leur raison là où l'aide la dit. */
  horsCourt: string;
  horsDit: string;
  /** Pourquoi ce qui est donné ne s'y pose pas : `porte`, ce qu'il porte. */
  raison(porte: string): string;
  /** Pourquoi aucun fichier de données ne s'y pose. */
  raisonDuFichier: string;
  /** Qui lit le budget JSON, et où son format est décrit. */
  lecteur: string;
  formatDuBudget: string;
  /** « … d'un autre format que celui de … ». */
  celuiDuLieu: string;
  /** Quoi mettre à jour devant un format plus récent : ici, pour un fichier, pour l'état d'une instance. */
  mettezAJour: string;
  mettezAJourPourUnFichier: string;
  mettezAJourPourUneInstance: string;
  /** Ce qui s'ajoute au refus d'un fichier trop ancien, et d'un budget JSON d'une autre version. */
  fichierAncien: string;
  budgetDUneAutreVersion: string;
}

const appel = 'pnpm --silent --dir packages/core run tirelire';

export const LIEU: Lieu = {
  appel,
  aide: [`Appel, depuis la racine d’un clone du dépôt : ${appel} <commande> [arguments]`, `Cette aide : ${appel} aide`],
  dans: 'dans le clone du dépôt',
  hors: 'hors du clone du dépôt',
  horsCourt: 'hors du clone',
  horsDit: 'hors du clone du dépôt (D84)',
  raison: (porte) => `${porte}, et ne se pose jamais dans le dépôt (D84)`,
  raisonDuFichier: 'aucun fichier de données ne s’y pose (D84)',
  lecteur: 'le clone',
  formatDuBudget: 'docs/format-budget-json.md',
  celuiDuLieu: 'ce clone',
  mettezAJour: 'mettez à jour Tirelire sur cet appareil',
  mettezAJourPourUnFichier: 'mettez l’application à jour',
  mettezAJourPourUneInstance: 'mettez à jour le clone du dépôt',
  fichierAncien: '',
  budgetDUneAutreVersion: '',
};
