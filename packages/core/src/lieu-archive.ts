/**
 * Les mots de l'archive livrée à un LLM extérieur (D105) : ce que `lieu.ts` dit du clone, dit pour qui n'a que le
 * dossier de l'archive, que la mise à jour remplace. Sa construction (`apps/ligne-de-commande/assembler.mjs`) fixe la version.
 */
import type { Lieu } from './lieu.js';

/** La version de cette construction, comme l'application la dit : fixée par l'assemblage. */
declare const __TIRELIRE_VERSION__: string;

const DOSSIER = 'tirelire-ligne-de-commande';
const appel = `node ${DOSSIER}/tirelire.mjs`;
const plusRecente = 'prenez une archive plus récente de la ligne de commande';
const seRemplace = 'ce dossier se remplace à la mise à jour, et ce qui s’y trouve se perd';

export const LIEU: Lieu = {
  appel,
  aide: [
    `Version : ${__TIRELIRE_VERSION__}.`,
    `La consigne de travail, à lire avant de se servir des commandes : ${DOSSIER}/consigne.txt`,
    '',
    `Appel, depuis le dossier où l’archive a été ouverte (d’un autre dossier, donnez le chemin de tirelire.mjs) : ${appel} <commande> [arguments]`,
    `Cette aide : ${appel} aide`,
  ],
  dans: 'dans le dossier de l’archive',
  hors: 'hors du dossier de l’archive',
  horsCourt: 'hors du dossier de l’archive',
  horsDit: 'hors du dossier de l’archive',
  raison: () => seRemplace,
  raisonDuFichier: seRemplace,
  lecteur: 'cette archive',
  formatDuBudget: `${DOSSIER}/format-budget-json.md`,
  celuiDuLieu: 'cette archive',
  mettezAJour: plusRecente,
  mettezAJourPourUnFichier: plusRecente,
  mettezAJourPourUneInstance: plusRecente,
  fichierAncien: ' S’il vient d’une application qui n’est pas à jour, mettez-la à jour, puis exportez-le de nouveau.',
  budgetDUneAutreVersion: ' S’il est d’une version plus récente, prenez une archive plus récente de la ligne de commande ; sinon, relisez le budget du projet par la commande budget.',
};
