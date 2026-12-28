/**
 * Le brouillon de l'assistant (D40, D93, #379), tel que l'écran le tient. Le brouillon, ce qu'il montre
 * et ce que sa validation écrit sont au cœur (`assistant-brouillon.ts`, #546) : l'assistant, « Importer
 * un budget » et les commandes du cœur en prennent le même calcul (principe 13, D89). L'interface n'y
 * ajoute que ce qui décrit sa session (D58) — l'étape où l'on revient, les étapes déjà garnies — et
 * le titre de l'assistant.
 *
 * Sans Svelte ni navigateur : l'état de l'application (`state.svelte.ts`) le tient et l'expose.
 */
import {
  brouillonDuFichier as brouillonDuFichierCoeur,
  fichierInchange,
  nouveauBrouillon as nouveauBrouillonCoeur,
  type BudgetDefini,
  type Brouillon as BrouillonCoeur,
  type Ledger,
  type PlacementDOrigine,
  type SectionAssistant,
} from '@tirelire/core';

export {
  PARTIES_ASSISTANT,
  PARTIES_DES_SECTIONS,
  carteDeLOrdre,
  ecrireDansLeBrouillon as ecrire,
  fichierAEnregistrer,
  montrerLeBrouillon as montrer,
  ordreEnregistre,
  tirelireEnregistree,
  partsDeLOrdre,
  preparerValidation,
  projetEstVierge,
  reglerDansLeBrouillon as reglage,
  retireesDuFichier,
  retirerDuBrouillon as retirer,
  projetUneFoisValide,
  validerLeBrouillon as valider,
  type CarteDOrdre,
  type SectionAssistant,
} from '@tirelire/core';

/** Ce que l'assistant s'appelle, complet ou ouvert sur une section : son titre, et le nom que lui donne le choix entre deux assistants. */
export function titreDeLAssistant(section?: SectionAssistant): string {
  return section === 'comptes'
    ? 'Compléter mes comptes'
    : section === 'tirelires'
      ? 'Compléter mes tirelires'
      : section === 'categories'
        ? 'Compléter mes catégories'
        : section === 'revenus'
          ? 'Compléter mes revenus et charges fixes'
          : 'Construire mon budget';
}

/** La première étape de l'assistant ouvert sur une section : il s'ouvre sur elle, sans « Le principe ». */
const PREMIERE_ETAPE: Record<SectionAssistant, string> = {
  comptes: 'accounts',
  tirelires: 'everyday',
  categories: 'categories',
  revenus: 'income',
};

/** Le brouillon du cœur, et ce que l'écran se rappelle de sa session (D58), hors du fichier. */
export interface Brouillon extends BrouillonCoeur {
  /** L'étape où il en est : on la retrouve en revenant dans l'assistant. */
  etape: string;
  /** Les étapes dont les propositions ont déjà été présentées : une fois par étape (D46). */
  semees: string[];
  /** Le placement sur plusieurs comptes qu'une réponse de « Où dort chaque tirelire ? » a remplacé, par tirelire (#955) : de quoi y revenir avant de valider. */
  placementsDorigine?: Record<string, PlacementDOrigine>;
}

/** Un brouillon neuf : l'ouverture de l'assistant sur ce projet, complet ou sur une section (#363), au cœur. */
export function nouveauBrouillon(projet: Ledger, section?: SectionAssistant): Brouillon {
  return {
    ...nouveauBrouillonCoeur(projet, section),
    etape: section ? PREMIERE_ETAPE[section] : 'intro',
    semees: [],
  };
}

/** Le brouillon d'un budget JSON lu (#367, #379), au cœur : ouvert sur le résumé. */
export function brouillonDuFichier(projet: Ledger, budget: BudgetDefini): Brouillon {
  return {
    ...brouillonDuFichierCoeur(projet, budget),
    etape: 'summary',
    semees: [],
  };
}

/** Le brouillon pris du cœur pour un budget JSON, avec ce que l'écran se rappelle : ouvert sur le résumé. */
export function brouillonDeLEcran(b: BrouillonCoeur): Brouillon {
  return { ...b, etape: 'summary', semees: [] };
}

/**
 * Rien n'y est préparé : le fichier est celui de l'ouverture, et aucune proposition n'a été présentée.
 * Un brouillon intact ne se retrouve pas en revenant dans l'assistant : l'ouverture repart du projet
 * tel qu'il est, et son état d'ouverture (projet vierge ou non) se relit.
 */
export function brouillonIntact(b: Brouillon): boolean {
  return b.semees.length === 0 && fichierInchange(b);
}
