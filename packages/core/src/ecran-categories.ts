/**
 * La section Catégories (#365, D94) et ce que l'écran Catégories calculait lui-même (#544, D89,
 * principe 13) : la ligne d'une catégorie, son renommage sans doublon (D61), ce qu'elle dit de sa
 * parente, de sa tirelire par défaut (D32) et des flux qui la portent, son retrait, les raccourcis de
 * l'exemple et leurs liens (D46, #212), le formulaire d'ajout et sa ligne d'aide (#214), le garnissage
 * d'un projet vierge ; et le rangement des catégories, chaque sous-catégorie sous sa parente avec son
 * niveau, que prennent l'écran, les listes de choix et la ligne de commande (#565), les parentes
 * possibles, et la ligne qu'écrit le panneau.
 */
import { budgetSuggestions, suggestedCategory, type CategorySuggestion } from './suggestions.js';
import { recopieCategorie, type AideCategorie } from './aides.js';
import { alive, findCategoryByName, type Category, type CategoryNature, type Id, type ISODate, type Ledger, type PlannedFlow, type Tirelire } from './model.js';
import { added, refused, type Added, type SectionTarget } from './ecran-configuration.js';
import { SANS_QUESTION, type PastAnswer } from './ecran-tirelires.js';
import { categoryLinkEffect, categoryLinkQuestionText, flowWithoutCategory, type CategoryLinkEffect, type CategoryLinkGesture, type CategoryLinkQuestion, type TouchedFlows } from './lien-categorie.js';
import { carriedOperations } from './version-flux.js';

/** Où la section écrit, et ce que ses gestes sur les flux prévus demandent (#684). */
export interface CategoryTarget extends SectionTarget {
  readonly asOf: ISODate;
  /** Le flux est-il porté par le projet (#676) ? Absent : la destination est le projet, où ses opérations s'écrivent. */
  fluxEnregistre?(id: Id): boolean;
}
/** Ce que rend un geste sur une catégorie : les flux prévus qu'il touche ; ou son refus, ou la question sans réponse, rien n'étant écrit. */
export type CategoryWrite = { ok: true; touched: TouchedFlows } | { ok: false; message: string; question?: CategoryLinkQuestion };

/** Où l'endroit prend la ligne d'aide du formulaire, pour la nature choisie s'il y en a une (D43). */
export type CategoryHelpPicker = (restantes: readonly CategorySuggestion[], toutes: readonly CategorySuggestion[], nature: CategoryNature | undefined) => AideCategorie | undefined;

/** Ce que le formulaire d'ajout porte en plus, là où l'endroit montre les champs avancés (D59). */
export interface CategoryExtras {
  parentId?: Id | undefined;
  tirelireId?: Id | undefined;
}

/** Deux catégories de même nature ne portent pas le même nom (D61) : le refus dit laquelle existe ; `sauf`, celle qu'on renomme. */
export function categoryDuplicate(categories: Category[], nom: string, nature: CategoryNature, sauf?: Id): string {
  const existante = findCategoryByName(categories.filter((x) => x.id !== sauf), nom, nature);
  return existante ? `Une catégorie « ${existante.name} » existe déjà pour cette nature.` : '';
}

export class CategorySection {
  readonly #d: CategoryTarget;
  readonly #aide: CategoryHelpPicker;
  constructor(destination: CategoryTarget, aide: CategoryHelpPicker) {
    this.#d = destination;
    this.#aide = aide;
  }

  get categories(): Category[] {
    return alive(this.#d.ledger.categories);
  }
  get tirelires(): Tirelire[] {
    return alive(this.#d.ledger.tirelires);
  }
  get flows(): PlannedFlow[] {
    return alive(this.#d.ledger.plannedFlows);
  }
  readonly deNature = (nature: CategoryNature) => this.categories.filter((c) => c.nature === nature);
  /** Ce que la ligne dit d'une catégorie : sa parente, sa tirelire par défaut, les flux qui la portent (une fois chacun). */
  readonly details = (c: Category): { parent?: Category; tirelire?: Tirelire; flows: PlannedFlow[]; flowNames: string[] } => {
    const parent = c.parentId ? this.categories.find((x) => x.id === c.parentId) : undefined;
    const tirelire = c.tirelireId ? this.tirelires.find((t) => t.id === c.tirelireId) : undefined;
    const flows = this.flows.filter((f) => f.action?.categoryId === c.id);
    return { ...(parent ? { parent } : {}), ...(tirelire ? { tirelire } : {}), flows, flowNames: [...new Set(flows.map((f) => f.name))] };
  };
  readonly doublonDe = (nom: string, nature: CategoryNature, sauf?: Id): string => categoryDuplicate(this.categories, nom, nature, sauf);

  // --- Raccourcis de l'exemple (D43, D46) ---
  readonly propositions = budgetSuggestions().categories;
  /** Une catégorie de même nature et de même nom n'est plus proposée (D46, D61). */
  get restantes(): CategorySuggestion[] {
    return this.propositions.filter((p) => !findCategoryByName(this.categories, p.name, p.nature));
  }
  /** Les flux qu'une catégorie de l'exemple porterait ici : ceux du même nom et du même genre, qui n'en portent pas. */
  readonly fluxLies = (p: CategorySuggestion): PlannedFlow[] =>
    p.flows.flatMap((lie) => this.flows.filter((x) => x.name === lie.name && x.kind === lie.kind && x.action?.categoryId === undefined));
  /** La catégorie de l'exemple, avec sa tirelire par défaut si une tirelire porte ce nom (D32), posée sur les flux liés. */
  readonly appliquer = (p: CategorySuggestion) => {
    const id = this.#d.newId();
    const tirelire = p.tirelireName === undefined ? undefined : this.tirelires.find((t) => t.name === p.tirelireName);
    this.#d.upsert('categories', suggestedCategory(p, { id, ...(tirelire ? { tirelireId: tirelire.id } : {}) }));
    for (const lie of p.flows) {
      for (const f of this.flows.filter((x) => x.name === lie.name && x.kind === lie.kind && x.action?.categoryId === undefined)) {
        this.#d.upsert('plannedFlows', { ...f, action: { ...f.action, categoryId: id } });
      }
    }
  };
  garnir() {
    this.restantes.forEach(this.appliquer);
  }

  // --- Ajout (#214) ---
  aideDuFormulaire(nature: CategoryNature | undefined): AideCategorie | undefined {
    return this.#aide(this.restantes, this.propositions, nature);
  }
  natureSaisie(nature: CategoryNature | undefined): CategoryNature {
    return nature ?? this.aideDuFormulaire(nature)?.nature ?? 'expense';
  }
  /**
   * Ajoute la catégorie saisie ; avec le nom et la nature de sa ligne d'aide, sans parente ni tirelire,
   * elle fait ce que fait le raccourci, liens compris (#214). Une parente qui n'est pas de sa nature, et
   * une tirelire par défaut pour une autre nature que la dépense, ne se posent pas. Rend le refus, ou rien.
   */
  ajouter(s: { name: string; nature?: CategoryNature | undefined }, avances: CategoryExtras = {}): Added {
    const nom = s.name.trim();
    if (!nom) return refused('Donnez un nom à cette catégorie.');
    const nature = this.natureSaisie(s.nature);
    const refus = this.doublonDe(nom, nature);
    if (refus) return refused(refus);
    if (avances.parentId && !this.categories.some((c) => c.id === avances.parentId && c.nature === nature)) return refused('La parente doit être une catégorie de même nature.');
    const ligne = this.aideDuFormulaire(s.nature);
    if (ligne && !avances.parentId && !avances.tirelireId && recopieCategorie({ name: nom, nature }, ligne)) return this.appliquer(ligne.ligne), added(true);
    this.#d.upsert('categories', {
      id: this.#d.newId(),
      name: nom,
      nature,
      ...(avances.parentId ? { parentId: avances.parentId } : {}),
      ...(nature === 'expense' && avances.tirelireId ? { tirelireId: avances.tirelireId } : {}),
    } satisfies Category);
    return added(false);
  }

  // --- La ligne ---
  /** Renomme une catégorie ; un nom vide ou un doublon est refusé. Rend le refus, ou rien (un nom inchangé n'écrit rien). */
  renommer(c: Category, valeur: string): string {
    const nom = valeur.trim();
    const refus = !nom ? 'Le nom est obligatoire.' : nom === c.name ? '' : this.doublonDe(nom, c.nature, c.id);
    if (refus || nom === c.name) return refus;
    this.#d.upsert('categories', { ...c, name: nom });
    return '';
  }
  /** Ce qui empêche de retirer une catégorie : celles qu'elle porte. */
  refusDuRetrait(c: Category): string {
    const enfants = this.categories.filter((x) => x.parentId === c.id).length;
    return enfants ? `« ${c.name} » a ${enfants} sous-catégorie(s) : détachez-les ou retirez-les d’abord.` : '';
  }
  /**
   * Retire une catégorie, et elle ne reste sur aucun flux ; les opérations ne sont pas touchées. Quand cela changerait
   * où se paie un flux dans une période close, la question se pose, et rien ne s'écrit sans réponse (#684).
   */
  retirer(c: Category, answer?: PastAnswer): CategoryWrite {
    const refus = this.refusDuRetrait(c);
    if (refus) return { ok: false, message: refus };
    return this.#ecrire({ removed: c.id }, answer, () => {
      for (const f of this.flows.filter((f) => f.action?.categoryId === c.id)) this.#d.upsert('plannedFlows', flowWithoutCategory(f));
      this.#d.remove('categories', c.id);
    });
  }
  /** La question que pose le retrait de cette catégorie, ou rien. */
  questionDuRetrait(c: Category): CategoryLinkQuestion | undefined {
    return this.refusDuRetrait(c) ? undefined : this.#effet({ removed: c.id }).question;
  }

  // --- Le panneau « Modifier la catégorie » (D59) ---
  /** Les flux prévus que cette saisie du panneau toucherait : aucun, si elle ne change pas de tirelire ou se refuse. */
  fluxDuPanneau(c: Category, form: CategoryPanel): TouchedFlows {
    const r = saveCategoryPanel(this.#d.ledger, c, form);
    return r.ok ? this.#effet({ changed: [r.row] }).touched : { flows: [] };
  }
  /** Écrit le panneau ; un changement de tirelire qui changerait où se paie un flux dans une période close attend sa réponse (#684). */
  enregistrerPanneau(c: Category, form: CategoryPanel, answer?: PastAnswer): CategoryWrite {
    const r = saveCategoryPanel(this.#d.ledger, c, form);
    return r.ok ? this.#ecrire({ changed: [r.row] }, answer, () => this.#d.upsert('categories', r.row)) : r;
  }

  #effet(geste: CategoryLinkGesture, answer?: PastAnswer): CategoryLinkEffect {
    return categoryLinkEffect(this.#d.ledger, this.#d.asOf, geste, answer, (id) => this.#d.fluxEnregistre?.(id) !== false);
  }
  /** Le geste, avec les flux qu'il coupe ; les occurrences déjà reprises passent à la nouvelle version (D24) — dans le brouillon, à sa validation. */
  #ecrire(geste: CategoryLinkGesture, answer: PastAnswer | undefined, ecrire: () => void): CategoryWrite {
    const { touched, question, plannedFlows, unexpected } = this.#effet(geste, answer);
    if (unexpected) return { ok: false, message: SANS_QUESTION };
    if (question) return { ok: false, message: categoryLinkQuestionText(question), question };
    for (const f of plannedFlows) this.#d.upsert('plannedFlows', f);
    ecrire();
    if (plannedFlows.length && !this.#d.fluxEnregistre) for (const o of carriedOperations(this.#d.ledger)) this.#d.upsert('operations', o);
    return { ok: true, touched };
  }
}

/** Une catégorie et ses descendantes : on ne la range pas sous l'une d'elles. */
export function categoryDescendants(ledger: Ledger, id: Id): Set<Id> {
  const categories = alive(ledger.categories);
  const out = new Set<Id>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of categories) {
      if (c.parentId && out.has(c.parentId) && !out.has(c.id)) {
        out.add(c.id);
        grew = true;
      }
    }
  }
  return out;
}

/** Une catégorie à sa place dans le rangement, et son niveau : 1 pour une catégorie principale, un de plus que sa parente pour une sous-catégorie. */
export interface CategoryRow {
  c: Category;
  level: number;
}

/**
 * Le rangement des catégories vivantes (#565), le même à l'écran Catégories — par nature — et dans les
 * listes où l'on choisit une catégorie — toutes natures mêlées, sans `nature` : les catégories
 * principales par ordre alphabétique, chacune suivie de ses sous-catégories, à tout niveau. Une
 * catégorie dont la parente est supprimée ou d'une autre nature s'y range comme une catégorie
 * principale ; de même chaque catégorie prise dans une boucle de parentes, pour qu'on puisse la défaire.
 */
export function categoryRows(ledger: Ledger, nature?: CategoryNature): CategoryRow[] {
  const toutes = alive(ledger.categories)
    .filter((c) => !nature || c.nature === nature)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const byId = new Map(toutes.map((c) => [c.id, c]));
  const parente = (c: Category): Category | undefined => {
    const p = c.parentId ? byId.get(c.parentId) : undefined;
    return p?.nature === c.nature ? p : undefined;
  };
  /** Remonter ses parentes ramène-t-il à elle ? */
  const enBoucle = (c: Category): boolean => {
    const vues = new Set<Id>();
    for (let p = parente(c); p && !vues.has(p.id); p = parente(p)) {
      if (p.id === c.id) return true;
      vues.add(p.id);
    }
    return false;
  };
  const racines: Category[] = [];
  const sous = new Map<Id, Category[]>();
  for (const c of toutes) {
    const p = parente(c);
    if (!p || enBoucle(c)) racines.push(c);
    else sous.set(p.id, [...(sous.get(p.id) ?? []), c]);
  }
  const ranger = (c: Category, level: number): CategoryRow[] => [{ c, level }, ...(sous.get(c.id) ?? []).flatMap((x) => ranger(x, level + 1))];
  return racines.flatMap((c) => ranger(c, 1));
}

/** Les parentes possibles : de même nature, ni la catégorie `sauf` ni l'une de ses descendantes, dans l'ordre et au niveau du rangement. */
export function possibleParents(ledger: Ledger, nature: CategoryNature, sauf?: Id): CategoryRow[] {
  const exclues = sauf ? categoryDescendants(ledger, sauf) : new Set<Id>();
  return categoryRows(ledger, nature).filter(({ c }) => !exclues.has(c.id));
}

/** Le panneau d'une catégorie (D59) : nature, parente, tirelire par défaut. */
export interface CategoryPanel {
  nature: CategoryNature;
  parentId: Id | '';
  tirelireId: Id | '';
}

/**
 * La ligne qu'écrit le panneau d'une catégorie, depuis la catégorie telle qu'elle est ; ou son refus :
 * un doublon dans la nature choisie (D61), une parente qui n'est pas possible. Une autre nature que la
 * dépense ne porte pas de tirelire par défaut (D32).
 */
export function saveCategoryPanel(ledger: Ledger, current: Category, form: CategoryPanel): { ok: true; row: Category } | { ok: false; message: string } {
  const clash = findCategoryByName(alive(ledger.categories), current.name, form.nature);
  if (clash && clash.id !== current.id) return { ok: false, message: `Une catégorie « ${clash.name} » existe déjà pour cette nature.` };
  if (form.parentId && !possibleParents(ledger, form.nature, current.id).some(({ c }) => c.id === form.parentId))
    return { ok: false, message: 'Cette parente n’est pas possible : elle doit être de même nature, et ni la catégorie elle-même ni l’une de ses sous-catégories.' };
  const { parentId: _p, tirelireId: _t, ...reste } = current;
  return {
    ok: true,
    row: {
      ...reste,
      nature: form.nature,
      ...(form.parentId ? { parentId: form.parentId } : {}),
      ...(form.nature === 'expense' && form.tirelireId ? { tirelireId: form.tirelireId } : {}),
    },
  };
}
