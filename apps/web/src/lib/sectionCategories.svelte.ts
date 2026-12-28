/**
 * La section Catégories (#365, règle des sections, D94) : la ligne d'une catégorie et la correction de
 * son nom sur place, avec le refus d'un doublon (D61) ; ce que la ligne dit de sa parente, de sa
 * tirelire par défaut (D32) et des flux qui la portent ; son retrait ; les raccourcis de l'exemple et
 * leurs liens (D46, #212) ; le formulaire d'ajout avec ses aides (#214) et le garnissage d'un projet
 * vierge — écrits une fois, ici, pour l'étape Catégories de l'assistant et l'écran Catégories.
 *
 * Ce qui change d'un endroit à l'autre se donne à la construction, et rien d'autre : la destination
 * des écritures (le brouillon de l'assistant, #210, ou le projet) et la ligne d'où viennent les aides
 * du formulaire (D43 : dans l'assistant, celle du premier raccourci restant de l'étape ; hors de lui,
 * une ligne de l'exemple de la nature choisie), que l'endroit lit dans `lib/aides`. Le garnissage d'office ne se fait que sur demande de
 * l'endroit (`garnir`), que l'assistant seul fait, sur un projet vierge (D46). Le texte d'explication
 * et les champs montrés sont ceux du composant (`SectionCategories.svelte`) et de l'endroit qui
 * l'emploie. Ce qu'elle écrit et ce qu'elle refuse est au cœur (`CategorySection`, #544), que les
 * commandes du cœur emploient aussi ; ici ne restent que les textes, la saisie en cours et les erreurs
 * affichées.
 */
import { CategorySection, type Category, type CategoryHelpPicker, type CategoryLinkQuestion, type CategoryNature, type CategoryPanel, type CategorySuggestion, type CategoryTarget, type CategoryWrite, type PastAnswer, type PlannedFlow, type TouchedFlows } from '@tirelire/core';
import type { AideCategorie } from './aides';

/** Où la section lit et écrit : le brouillon de l'assistant, ou le projet. */
export type DestinationDesCategories = CategoryTarget;

/** Où l'endroit prend la ligne d'aide du formulaire : parmi les raccourcis restants et l'exemple, pour la nature choisie s'il y en a une (D43). */
export type AideDuFormulaire = CategoryHelpPicker;

/** Les natures, dans l'ordre où la section les range, avec ce qu'elle en dit. Typée : une nature renommée casse la compilation. */
export const NATURES_DE_CATEGORIE: Array<{ nature: CategoryNature; titre: string; vide: string; libelle: string }> = [
  { nature: 'expense', titre: 'Dépenses', vide: 'Aucune catégorie de dépense pour l’instant.', libelle: 'Dépense' },
  { nature: 'income', titre: 'Revenus', vide: 'Aucune catégorie de revenu pour l’instant.', libelle: 'Revenu' },
];

/** Ce que le formulaire d'ajout porte en plus, là où l'endroit montre les champs avancés (D59). */
export interface ChampsAvances {
  parentId?: string | undefined;
  tirelireId?: string | undefined;
}

export class SectionCategories {
  readonly #c: CategorySection;
  constructor(destination: DestinationDesCategories, aide: AideDuFormulaire) {
    this.#c = new CategorySection(destination, aide);
  }

  // --- Lecture ---
  get categories(): Category[] {
    return this.#c.categories;
  }
  get tirelires() {
    return this.#c.tirelires;
  }
  get flows(): PlannedFlow[] {
    return this.#c.flows;
  }
  readonly deNature = (nature: CategoryNature) => this.#c.deNature(nature);

  /** Ce que la ligne dit d'une catégorie : sa catégorie parente, sa tirelire par défaut et les flux qui la portent, une fois chacun. */
  readonly detail = (c: Category): string => {
    const d = this.#c.details(c);
    const parties: string[] = [];
    if (d.parent) parties.push(`Dans « ${d.parent.name} »`);
    if (d.tirelire) parties.push(`Tirelire par défaut : ${d.tirelire.name}`);
    if (d.flowNames.length) parties.push(`Flux : ${d.flowNames.join(', ')}`);
    return parties.join(' · ');
  };
  /** Deux catégories de même nature ne portent pas le même nom (D61). */
  readonly doublonDe = (nom: string, nature: CategoryNature, sauf?: string): string => this.#c.doublonDe(nom, nature, sauf);

  // --- Raccourcis de l'exemple (D43, D46) ---
  get propositions(): CategorySuggestion[] {
    return this.#c.propositions;
  }
  get restantes(): CategorySuggestion[] {
    return this.#c.restantes;
  }
  /** Ce que le raccourci dit de sa catégorie : sa nature, et la parente sous laquelle elle se rangerait ici (#899). */
  readonly ditDuRaccourci = (p: CategorySuggestion): string => {
    const parente = this.#c.parenteIci(p);
    return `${p.nature === 'income' ? 'revenu' : 'dépense'}${parente ? `, dans « ${parente.name} »` : ''}`;
  };
  readonly appliquer = (p: CategorySuggestion) => this.#c.appliquer(p);
  garnir() {
    this.#c.garnir();
  }

  // --- Formulaire d'ajout et ses aides (#214) ---
  /** La nature se choisit ; tant qu'on n'y a pas touché (`undefined`), elle est celle de la ligne d'aide (#214). */
  saisie = $state<{ name: string; nature?: CategoryNature | undefined }>({ name: '' });
  saisieError = $state('');
  get aideDuFormulaire(): AideCategorie | undefined {
    return this.#c.aideDuFormulaire(this.saisie.nature);
  }
  get natureSaisie(): CategoryNature {
    return this.#c.natureSaisie(this.saisie.nature);
  }
  /** Rouvre le formulaire vide, à cette nature, ou à celle de l'aide. */
  vider(nature?: CategoryNature) {
    this.saisie = nature ? { name: '', nature } : { name: '' };
    this.saisieError = '';
  }
  /** Ajoute la catégorie saisie (le cœur dit ce qu'elle crée et ce qu'il refuse). Rend vrai si elle est ajoutée. */
  ajouter(avances: ChampsAvances = {}): boolean {
    this.ligneError = '';
    const r = this.#c.ajouter({ name: this.saisie.name, nature: this.saisie.nature }, avances);
    if (!r.ok) return void (this.saisieError = r.message), false;
    this.saisie = r.shortcut ? { name: '' } : { ...this.saisie, name: '' };
    this.saisieError = '';
    return true;
  }

  // --- La ligne : correction du nom sur place, retrait ---
  /** Ce qu'un geste sur une ligne refuse (renommer en doublon, retirer une parente), dit sous la liste jusqu'au geste suivant. */
  ligneError = $state('');
  effacerErreurs() {
    this.ligneError = '';
    this.saisieError = '';
    this.retrait = undefined;
  }
  /** Renomme une catégorie ; le refus se dit sous la liste. Rend faux quand le champ doit reprendre le nom d'avant. */
  renommer(c: Category, valeur: string): boolean {
    this.saisieError = '';
    const refus = this.#c.renommer(c, valeur);
    this.ligneError = refus;
    return !refus && valeur.trim() !== c.name;
  }
  refusDuRetrait(c: Category): string {
    return this.#c.refusDuRetrait(c);
  }
  /** La catégorie dont le retrait attend sa réponse (#684) : sa ligne montre la question. */
  retrait = $state<string | undefined>(undefined);
  readonly questionDeRetrait = (c: Category): CategoryLinkQuestion | undefined => (this.retrait === c.id ? this.#c.questionDuRetrait(c) : undefined);
  /**
   * Retire une catégorie après l'accord que l'endroit demande (`confirmer`) ; une catégorie qui en porte d'autres ne se
   * retire pas, et la ligne le dit. Quand un flux prévu se paierait ailleurs dans des périodes passées, la question se
   * pose sous la ligne à la place de cet accord, et rien ne s'écrit (#684).
   */
  retirer(c: Category, confirmer: () => boolean = () => true) {
    this.saisieError = '';
    this.retrait = undefined;
    const refus = this.refusDuRetrait(c);
    this.ligneError = refus;
    if (refus) return;
    if (this.#c.questionDuRetrait(c)) return void (this.retrait = c.id);
    if (confirmer()) this.#c.retirer(c);
  }
  repondreAuRetrait(c: Category, r: PastAnswer) {
    this.retrait = undefined;
    this.#c.retirer(c, r);
  }

  // --- Le panneau « Modifier la catégorie » (D59) ---
  /** Les flux prévus que la saisie du panneau ferait payer ailleurs (#684). */
  readonly fluxDuPanneau = (c: Category, form: CategoryPanel): TouchedFlows => this.#c.fluxDuPanneau(c, form);
  enregistrerPanneau(c: Category, form: CategoryPanel, reponse?: PastAnswer): CategoryWrite {
    return this.#c.enregistrerPanneau(c, form, reponse);
  }
}
