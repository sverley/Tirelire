/**
 * La section Catégories (#365, D94) et ce que l'écran Catégories calculait lui-même (#544, D89,
 * principe 13) : la ligne d'une catégorie, son renommage sans doublon (D61), ce qu'elle dit de sa
 * parente, de sa tirelire par défaut (D32) et des flux qui la portent, son retrait, les raccourcis de
 * l'exemple et leurs liens (D46, #212), le formulaire d'ajout et sa ligne d'aide (#214), le garnissage
 * d'un projet vierge ; et, pour l'écran, le rangement par nature et par ordre alphabétique, chaque
 * sous-catégorie sous sa parente, les parentes possibles, et la ligne qu'écrit le panneau.
 */
import { budgetSuggestions, suggestedCategory, type CategorySuggestion } from './suggestions.js';
import { recopieCategorie, type AideCategorie } from './aides.js';
import { alive, findCategoryByName, type Category, type CategoryNature, type Id, type Ledger, type PlannedFlow, type Tirelire } from './model.js';
import { added, refused, type Added, type SectionTarget } from './ecran-configuration.js';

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
  readonly #d: SectionTarget;
  readonly #aide: CategoryHelpPicker;
  constructor(destination: SectionTarget, aide: CategoryHelpPicker) {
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
  /** Retire une catégorie, et elle ne reste sur aucun flux ; les opérations ne sont pas touchées. Rend le refus, ou rien. */
  retirer(c: Category): string {
    const refus = this.refusDuRetrait(c);
    if (refus) return refus;
    for (const f of this.flows.filter((f) => f.action?.categoryId === c.id)) {
      const { categoryId: _retiree, ...action } = f.action!;
      const { action: _avant, ...sans } = f;
      this.#d.upsert('plannedFlows', Object.keys(action).length ? { ...sans, action } : sans);
    }
    this.#d.remove('categories', c.id);
    return '';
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

/** Les parentes possibles : de même nature, ni la catégorie `sauf` ni l'une de ses descendantes, par ordre alphabétique. */
export function possibleParents(ledger: Ledger, nature: CategoryNature, sauf?: Id): Category[] {
  const exclues = sauf ? categoryDescendants(ledger, sauf) : new Set<Id>();
  return alive(ledger.categories)
    .filter((c) => c.nature === nature && !exclues.has(c.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

/** Le rangement de l'écran : par ordre alphabétique, chaque sous-catégorie en retrait sous sa parente. */
export function categoryRows(ledger: Ledger, nature: CategoryNature): Array<{ c: Category; retrait: boolean }> {
  const categories = alive(ledger.categories);
  const byId = new Map(categories.map((c) => [c.id, c]));
  const toutes = categories.filter((c) => c.nature === nature);
  const alpha = (a: Category, b: Category) => a.name.localeCompare(b.name, 'fr');
  const sortie: Array<{ c: Category; retrait: boolean }> = [];
  const vues = new Set<string>();
  const poser = (c: Category, profondeur: number) => {
    if (vues.has(c.id)) return;
    vues.add(c.id);
    sortie.push({ c, retrait: profondeur > 0 });
    for (const sous of toutes.filter((x) => x.parentId === c.id).sort(alpha)) poser(sous, profondeur + 1);
  };
  for (const racine of toutes.filter((c) => !c.parentId || !byId.has(c.parentId) || byId.get(c.parentId)!.nature !== nature).sort(alpha)) poser(racine, 0);
  return sortie;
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
  if (form.parentId && !possibleParents(ledger, form.nature, current.id).some((c) => c.id === form.parentId))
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
