/**
 * Le brouillon de l'assistant (D40, D93, #379), au cœur (#546, principe 13, D89) : le budget JSON de
 * #378, tenu à côté du projet. L'assistant de l'application, « Importer un budget » et la ligne de
 * commande le prennent d'ici ; l'interface n'en garde que ce qui décrit sa session — l'étape où l'on
 * revient, les étapes déjà garnies (D58) — et ses mots.
 *
 * À l'ouverture, le brouillon écrit dans ce format les parties que l'assistant couvre — comptes,
 * tirelires, besoins, catégories, flux, automatismes, le jour de début de période et le coussin — telles qu'il les
 * lit dans le projet, et garde cet état lu (`etatLu`). Chaque geste modifie ce fichier (`fichier`) ; ce
 * qu'il ne touche pas y reste tel quel. L'assistant montre le projet du moment avec la différence entre
 * le fichier et l'état lu posée dessus (`montrerLeBrouillon`) : ce que le projet change pendant que le
 * brouillon attend se voit, sauf sur une ligne que l'assistant change aussi. Rien n'entre dans le
 * projet avant `validerLeBrouillon`, qui n'y applique que cette différence, tout en une fois.
 */
import {
  CLES_TABLES_BUDGET,
  appliquerBudget,
  differenceBudget,
  ecrituresDesAutomatismes,
  etatDuProjet,
  etatLuDuProjet,
  importerBudgetJson,
  ligneBudgetDuModele,
  ligneBudgetVersModele,
  lireBudgetJson,
  memesLignesBudget,
  partiesDe,
  preparerApplication,
  type BudgetDefini,
  type CleTableBudget,
  type DifferenceBudget,
  type PartieBudget,
} from './budget-json.js';
import { applyAutomations, previewAutomations, type AutomationDiff } from './automations.js';
import { writeEcriture } from './ecran-operations.js';
import { applyPatchToLedger } from './matching.js';
import { settingProblem } from './formes.js';
import { DEFAULT_SETTINGS, MAIN_ACCOUNT_ID, alive, standingOrderTarget, type AllocationLine, type Cents, type ISODate, type Ledger, type Need, type PlannedFlow, type Settings } from './model.js';
import { TABLES, rowProblem, type ColumnDef, type LedgerKey } from './schema.js';
import { RowRefused, type LedgerStore } from './store.js';
import { budgetSuggestions } from './suggestions.js';
import type { PartNames } from './ventilation-ordre.js';
import { stoppedSuccessor } from './version-besoin.js';
import { withCarriedOperations } from './version-flux.js';

/** Ce que porte toute ligne : son identifiant, et sa suppression logique quand sa table en a une. */
type Ligne = { id: string; deletedAt?: string };

/** Les parties du budget que l'assistant couvre : ses tables, et les réglages qu'il montre. */
export const PARTIES_ASSISTANT: readonly PartieBudget[] = [...CLES_TABLES_BUDGET, 'periodStartDay', 'principalCushion'];

/**
 * Les sections sur lesquelles l'assistant s'ouvre depuis l'écran de leur partie (D94, #363) : il n'y
 * couvre que leurs parties, et ne s'ouvre que sur leurs étapes, puis le résumé.
 */
export type SectionAssistant = 'comptes' | 'tirelires' | 'categories' | 'revenus';

/** Les sections, dans l'ordre de l'assistant complet. */
export const SECTIONS_ASSISTANT: readonly SectionAssistant[] = ['comptes', 'revenus', 'tirelires', 'categories'];

/** Les parties que couvre l'assistant ouvert sur une section : ce que ses étapes écrivent d'abord. */
export const PARTIES_DES_SECTIONS: Record<SectionAssistant, readonly PartieBudget[]> = {
  comptes: ['accounts', 'principalCushion'],
  tirelires: ['tirelires', 'needs'],
  // Les flux dont l'étape donne ou retire la catégorie entrent dans le fichier au geste qui les change (#365, point 7).
  categories: ['categories'],
  // Les revenus et les charges fixes, et le jour de début de période, qui appartient aux revenus (D44) ; les autres flux
  // sont lus avec eux et ne changent pas : la validation n'applique que la différence (#364, point 9).
  revenus: ['plannedFlows', 'periodStartDay'],
};

/** La suppression logique que montre l'assistant sur une ligne que son brouillon retire. */
const RETIREE = '1970-01-01T00:00:00.000Z';

export interface Brouillon {
  /** Le fichier : le budget JSON que l'assistant prépare, partie par partie (#378). */
  fichier: BudgetDefini;
  /** L'état lu : les mêmes parties, telles que le projet les portait quand le fichier a été ouvert. */
  etatLu: BudgetDefini;
  /** Le fichier tel qu'il était à l'ouverture, garnissage d'office compris : de quoi dire s'il a changé. */
  ouverture: string;
  /** Le projet était-il vierge à l'ouverture (D43) ? Figé : la première ligne préparée ne le change pas. */
  projetVierge: boolean;
  /**
   * Les réglages que l'ouverture a écrits d'office dans le fichier, sur un projet vierge : le jour de
   * début de période et le coussin du compte principal de l'exemple (D43, D44, D46).
   */
  reglagesProposes: Partial<Settings>;
  /**
   * Le brouillon vient d'un budget JSON importé ou repris (#367, #379) : l'assistant n'y ajoute aucune
   * proposition de l'exemple d'office (D46) ; les raccourcis restent offerts.
   */
  budgetImporte?: true;
  /**
   * L'assistant est ouvert sur une seule section, depuis l'écran de sa partie (#363) : le fichier ne
   * couvre que ses parties, et rien d'autre ne se propose d'office. Absent : l'assistant complet.
   */
  section?: SectionAssistant;
  /**
   * Les parties de l'assistant qu'un fichier repris ne définit pas, telles que le projet les portait à
   * la reprise (#379), ou que la section ne couvre pas, telles qu'il les portait à l'ouverture (#363) :
   * hors du fichier, elles ne s'enregistrent pas, et la validation n'y change rien. La première étape
   * qui en change une l'y fait entrer, avec cet état lu.
   */
  horsFichier?: BudgetDefini;
}

/** Fait entrer dans le fichier une partie qu'il ne définit pas encore, telle qu'elle a été lue. */
function definir(b: Brouillon, partie: string): void {
  const h = b.horsFichier;
  if (!h) return;
  const tables = h.tables as Record<string, unknown[] | undefined>;
  const settings = h.settings as Record<string, unknown>;
  if (tables[partie]) {
    (b.fichier.tables as Record<string, unknown>)[partie] = JSON.parse(JSON.stringify(tables[partie]));
    (b.etatLu.tables as Record<string, unknown>)[partie] = tables[partie];
    delete tables[partie];
  } else if (partie in settings) {
    (b.etatLu.settings as Record<string, unknown>)[partie] = settings[partie];
    delete settings[partie];
  }
}

/**
 * Un projet vierge : aucune tirelire, aucun besoin, aucun flux, aucun compte en plus du principal
 * (D43). Les opérations ne comptent pas : un relevé peut avoir été importé avant que le budget existe.
 */
export function projetEstVierge(projet: Ledger): boolean {
  return (
    alive(projet.tirelires).length === 0 && alive(projet.needs).length === 0 && alive(projet.plannedFlows).length === 0 && alive(projet.accounts).filter((a) => a.kind !== 'principal').length === 0
  );
}

/**
 * Ce que l'exemple dit des réglages, pour un projet vierge : le jour de début de période et le coussin
 * (D44, D41). Un réglage que le projet a déjà posé n'est pas remplacé : « à renseigner » se lit à sa
 * valeur par défaut, comme pour le nom et le solde du compte principal (D43 : rouvrir l'assistant ne
 * doit rien casser). Pour une section, seulement le sien : le coussin pour les comptes, le jour de
 * début de période pour les revenus et charges fixes, à qui il appartient (D44), rien pour les
 * tirelires ni pour les catégories.
 */
export function reglagesProposesDeLExemple(projet: Ledger, section?: SectionAssistant): Partial<Settings> {
  const exemple = budgetSuggestions();
  const parties = section ? PARTIES_DES_SECTIONS[section] : PARTIES_ASSISTANT;
  const proposes: Partial<Settings> = {};
  if (parties.includes('periodStartDay') && projet.settings.periodStartDay === DEFAULT_SETTINGS.periodStartDay) proposes.periodStartDay = exemple.periodStartDay;
  if (parties.includes('principalCushion') && projet.settings.principalCushion === DEFAULT_SETTINGS.principalCushion) proposes.principalCushion = exemple.mainAccount.cushion;
  return proposes;
}

/**
 * Un brouillon neuf : l'ouverture de l'assistant sur ce projet — complet, ou sur une seule section
 * (#363). Ouvert sur une section, il ne couvre que ses parties ; les autres sont lues hors du fichier,
 * et seul le réglage de la section se propose d'office sur un projet vierge
 * (`reglagesProposesDeLExemple`).
 */
export function nouveauBrouillon(projet: Ledger, section?: SectionAssistant): Brouillon {
  const vierge = projetEstVierge(projet);
  const parties = section ? PARTIES_DES_SECTIONS[section] : PARTIES_ASSISTANT;
  // L'état lu porte aussi les lignes que le projet a retirées : la différence les reconnaît (#409).
  const etatLu = etatLuDuProjet(projet, parties);
  const reglagesProposes: Partial<Settings> = vierge ? reglagesProposesDeLExemple(projet, section) : {};
  const fichier = copie(etatLu);
  Object.assign(fichier.settings, reglagesProposes); // le garnissage d'office écrit dans le fichier (D46)
  const b: Brouillon = {
    fichier,
    etatLu,
    ouverture: JSON.stringify(fichier),
    projetVierge: vierge,
    reglagesProposes,
  };
  if (section) {
    b.section = section;
    b.horsFichier = etatLuDuProjet(
      projet,
      PARTIES_ASSISTANT.filter((p) => !parties.includes(p)),
    );
  }
  return b;
}

const copie = (b: BudgetDefini): BudgetDefini => JSON.parse(JSON.stringify(b)) as BudgetDefini;

/** Le fichier est-il celui de l'ouverture, pour un brouillon qui ne vient pas d'un budget JSON ? */
export function fichierInchange(b: Brouillon): boolean {
  return !b.budgetImporte && JSON.stringify(b.fichier) === b.ouverture;
}

/** La valeur d'une colonne telle que le dépôt la range : de quoi demander à `rowProblem` si la ligne s'écrira. */
function rangee(col: ColumnDef, valeur: unknown): string | number | null {
  if (valeur === undefined || valeur === null) return null;
  switch (col.type) {
    case 'json':
      return JSON.stringify(valeur);
    case 'boolean':
      return valeur ? 1 : 0;
    case 'integer':
    case 'real':
      return Number(valeur);
    default:
      return String(valeur);
  }
}

/** Refuse, comme le dépôt le ferait avant d'écrire, une ligne qui ne s'écrirait pas. */
function verifier(key: LedgerKey, ligne: Ligne): void {
  const t = TABLES[key]!;
  const v: Record<string, string | number | null> = {};
  for (const col of t.columns) if (col.prop !== 'id') v[col.col] = rangee(col, (ligne as Record<string, unknown>)[col.prop]);
  const probleme = rowProblem(t, ligne.id, v);
  if (probleme) throw new RowRefused(t.name, probleme);
}

/** Refuse, comme le dépôt le ferait avant d'écrire, un réglage qui ne s'écrirait pas. */
function verifierReglage(key: keyof Settings, value: unknown): void {
  const probleme = settingProblem(key, value === undefined ? null : JSON.stringify(value));
  if (probleme) throw new RowRefused('settings', probleme);
}

/** Une table que les étapes de l'assistant écrivent : les automatismes n'en ont aucune, et n'entrent que par un budget JSON (#761). */
const estTableDuBudget = (key: LedgerKey): key is CleTableBudget => key !== 'automations' && (CLES_TABLES_BUDGET as readonly string[]).includes(key);

/** Les lignes du fichier pour `key` : une table que l'assistant ne couvre pas ne s'y écrit pas. */
function lignesDuFichier(b: Brouillon, key: LedgerKey) {
  if (!estTableDuBudget(key)) throw new Error(`L’assistant n’écrit pas la table « ${key} » : elle n’est pas dans son brouillon.`);
  if (!b.fichier.tables[key]) definir(b, key);
  return (b.fichier.tables[key] ??= []);
}

/**
 * Écrit une ligne, entière, dans le fichier : elle remplace celle qui porte le même identifiant, ou
 * s'ajoute à la fin de sa table. Une ligne que le dépôt refuserait d'écrire est refusée ici, au geste
 * qui la prépare, comme le dépôt l'aurait refusée. La suite supprimée d'un besoin arrêté (#855) n'y entre pas :
 * l'utilisateur ne l'a pas changée, et la validation l'écrit (`suitesDesArrets`).
 */
export function ecrireDansLeBrouillon<K extends LedgerKey>(b: Brouillon, key: K, row: Ledger[K][number]): void {
  const ligne = row as unknown as Ligne;
  if (key === 'needs' && ligne.deletedAt) return;
  verifier(key, ligne);
  const lignes = lignesDuFichier(b, key);
  const l = ligneBudgetDuModele(key as CleTableBudget, ligne as Ligne & Record<string, unknown>);
  const i = lignes.findIndex((x) => x.id === ligne.id);
  if (i >= 0) lignes[i] = l;
  else lignes.push(l);
}

/**
 * Retire une ligne du fichier. Une ligne que le projet porte et que l'état lu ne connaissait pas — le
 * projet l'a reçue depuis l'ouverture — y est ajoutée, pour que la différence la retire. Un retrait
 * que le dépôt refuserait — le compte principal ne se supprime pas — est refusé ici, au geste.
 */
export function retirerDuBrouillon(b: Brouillon, projet: Ledger, key: LedgerKey, id: string, maintenant: string = new Date().toISOString()): void {
  const duProjet = (projet[key] as Ligne[]).find((r) => r.id === id && !r.deletedAt);
  if (duProjet) verifier(key, { ...duProjet, deletedAt: maintenant }); // la ligne que le dépôt supprimera
  const lignes = lignesDuFichier(b, key);
  const i = lignes.findIndex((x) => x.id === id);
  if (i >= 0) lignes.splice(i, 1);
  const lues = (b.etatLu.tables[key as CleTableBudget] ??= []);
  if (duProjet && !lues.some((x) => x.id === id)) lues.push(ligneBudgetDuModele(key as CleTableBudget, duProjet as Ligne & Record<string, unknown>));
}

/** Change un réglage dans le fichier ; un réglage que le dépôt refuserait l'est ici, comme pour une ligne. */
export function reglerDansLeBrouillon<K extends keyof Settings>(b: Brouillon, key: K, value: Settings[K]): void {
  if (key === 'siteId') return; // l'identité de l'instance n'est pas un réglage du foyer, le dépôt l'ignore aussi
  verifierReglage(key, value);
  if (!(key in b.fichier.settings)) definir(b, key);
  (b.fichier.settings as Record<string, unknown>)[key] = value;
}

const jsonEgal = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Le projet tel que l'assistant le montre : le projet du moment, avec la différence du fichier dessus.
 * Une ligne que le fichier change garde sa place et prend sa version ; une ligne qu'il retire se montre
 * supprimée ; une ligne qu'il ajoute vient à la fin de sa table, dans l'ordre du fichier ; une ligne
 * qu'il ne change pas est celle du projet, telle qu'elle est maintenant. Le compte principal ne se
 * retire pas (D40). Une occurrence déjà reprise suit la version du flux que le brouillon ouvre (#676, D24).
 */
export function montrerLeBrouillon(projet: Ledger, b: Brouillon, retireeLe: string = RETIREE): Ledger {
  const settings: Record<string, unknown> = { ...projet.settings };
  for (const [cle, valeur] of Object.entries(b.fichier.settings)) if (!jsonEgal(valeur, (b.etatLu.settings as Record<string, unknown>)[cle])) settings[cle] = valeur;
  const montre: Ledger = {
    ...projet,
    settings: settings as unknown as Settings,
  };
  for (const key of CLES_TABLES_BUDGET) {
    const venues = b.fichier.tables[key];
    if (!venues) continue;
    if (key === 'automations') {
      montre.automations = automatismesMontres(projet, b, retireeLe);
      continue;
    }
    const lues = new Map((b.etatLu.tables[key] ?? []).map((l) => [l.id, l]));
    const fichier = new Map(venues.map((l) => [l.id, l]));
    const change = (id: string): boolean => {
      const f = fichier.get(id)!;
      const l = lues.get(id);
      return !l || !memesLignesBudget(f, l);
    };
    const duProjet = projet[key] as unknown as Ligne[];
    const connus = new Set(duProjet.map((r) => r.id));
    const fusion: Ligne[] = duProjet.map((r) => {
      if (fichier.has(r.id)) return change(r.id) ? ligneBudgetVersModele(key, fichier.get(r.id)!) : r;
      if (lues.has(r.id) && !r.deletedAt && !(key === 'accounts' && r.id === MAIN_ACCOUNT_ID)) return { ...r, deletedAt: retireeLe };
      return r;
    });
    for (const l of venues) if (!connus.has(l.id)) fusion.push(ligneBudgetVersModele(key, l));
    (montre as unknown as Record<string, Ligne[]>)[key] = fusion;
  }
  return withCarriedOperations(montre);
}

/** Les automatismes que l'assistant montre (#761) : ceux du projet, avec la différence du fichier dessus, ordre compris. */
function automatismesMontres(projet: Ledger, b: Brouillon, retireeLe: string): Ledger['automations'] {
  const seuls = (x: BudgetDefini): BudgetDefini => ({ tables: { automations: x.tables.automations ?? [] }, settings: {} });
  const d = differenceBudget(seuls(b.fichier), seuls(b.etatLu)).tables.automations!;
  if (!d.ajouts.length && !d.modifications.length && !d.retraits.length && !d.entreesRetirees?.length) return projet.automations;
  const ecrites = new Map(ecrituresDesAutomatismes(d, projet).map((l) => [l.id, l as unknown as Ledger['automations'][number]]));
  const partis = new Set([...d.retraits, ...(d.entreesRetirees ?? [])].map((l) => l.id));
  const connus = new Set(projet.automations.map((a) => a.id));
  return [
    ...projet.automations.map((a) => ecrites.get(a.id) ?? (partis.has(a.id) && !a.deletedAt ? { ...a, deletedAt: retireeLe } : a)),
    ...[...ecrites.values()].filter((a) => !connus.has(a.id)),
  ];
}

/** La différence change-t-elle les automatismes qui s'appliquent (#761) ? */
const toucheLesAutomatismes = (d: DifferenceBudget): boolean => {
  const a = d.tables.automations;
  return !!a && (a.ajouts.length > 0 || a.modifications.length > 0 || a.retraits.length > 0);
};

/**
 * Les opérations que la validation reclassera (#761, D23, I10) : quand la différence change les
 * automatismes, tous se rejouent sur le projet tel que la validation le laissera — `montre`, catégories
 * et tirelires comprises —, sans toucher à une opération verrouillée (D22, D33). `validerLeBrouillon`
 * écrit exactement ces changements. `projet`, avant la validation : une opération qu'un de ses automatismes classait,
 * et que plus aucun ne classe, revient à sa source, lue dans `montre` (D33, #802).
 */
export function operationsReclassees(difference: DifferenceBudget, montre: Ledger, projet: Ledger): AutomationDiff[] {
  return toucheLesAutomatismes(difference) ? previewAutomations(montre, undefined, projet.automations).filter((d) => d.changed) : [];
}

/**
 * Le projet tel que la validation le laissera (#761, I10) : `montre`, ses opérations reclassées comme
 * `operationsReclassees` les montre. Ce que le résumé dit du Plan s'y lit ; l'« avant » de l'aperçu se lit
 * sur `montre`. Si la validation ne change pas les automatismes, ou serait refusée, c'est `montre`.
 */
export function projetUneFoisValide(projet: Ledger, b: Brouillon, montre: Ledger = montrerLeBrouillon(projet, b)): Ledger {
  if (montre.automations === projet.automations) return montre;
  const { difference, preparation } = preparerValidation(projet, b);
  return preparation.ok && toucheLesAutomatismes(difference) ? applyPatchToLedger(montre, applyAutomations(montre, projet.automations)) : montre;
}

/**
 * Ce que la validation fera sur le projet du moment : la différence entre le fichier et l'état lu,
 * préparée par le cœur (#378) — ce qui s'écrira, se retirera, les conflits —, ou son refus.
 */
export function preparerValidation(projet: Ledger, b: Brouillon) {
  // Les parties hors du fichier comptent, sans différence : lues des deux côtés telles quelles.
  const h = b.horsFichier ?? { tables: {}, settings: {} };
  const fichier: BudgetDefini = {
    tables: { ...h.tables, ...b.fichier.tables },
    settings: { ...h.settings, ...b.fichier.settings },
  };
  const etatLu: BudgetDefini = {
    tables: { ...h.tables, ...b.etatLu.tables },
    settings: { ...h.settings, ...b.etatLu.settings },
  };
  const difference = differenceBudget(fichier, etatLu);
  return {
    difference,
    preparation: preparerApplication(difference, etatLu, projet),
  };
}

/**
 * La suite supprimée de chaque besoin que la validation arrête à la fin d'une période (#855), lue dans ce que le
 * projet deviendra : un brouillon enregistré puis repris, même un autre mois, l'écrit donc aussi, et un arrêt défait n'en laisse pas.
 */
function suitesDesArrets(projet: Ledger, montre: Ledger): Need[] {
  const apres = new Map(alive(montre.needs).map((n) => [n.id, n]));
  return alive(projet.needs).flatMap((avant) => {
    const n = apres.get(avant.id);
    return (n?.activeTo && stoppedSuccessor(montre, n.activeTo, avant, n)) || [];
  });
}

/**
 * Applique au projet la différence entre le fichier et l'état lu, par le cœur (#378) : tout, en une
 * seule suite d'écritures sans rien d'asynchrone entre elles. Ce que le projet a changé ailleurs et
 * que le fichier ne change pas reste ; une ligne changée des deux côtés prend la version de
 * l'assistant (D58). Le projet qui en résulterait est vérifié avant la première écriture : un refus
 * (`RowRefused`) dit le premier problème et le nombre des autres, et laisse le projet comme il était
 * et le brouillon intact. Les opérations dont l'occurrence passe à la version d'un flux que le brouillon a ouverte
 * la désignent alors (#676, D24) : le brouillon n'en porte aucune. Quand la différence change les
 * automatismes, tous se rejouent ensuite sur les opérations (#761), comme `operationsReclassees` le montre.
 *
 * `projet` est le projet du moment, avant la première écriture.
 */
export function validerLeBrouillon(store: LedgerStore, projet: Ledger, b: Brouillon): void {
  const { difference, preparation } = preparerValidation(projet, b);
  if (!preparation.ok) throw new RowRefused('budget', preparation.message);
  const lues = new Set(projet.operations);
  const montre = montrerLeBrouillon(projet, b);
  const portees = montre.operations.filter((o) => !lues.has(o));
  const reclassees = toucheLesAutomatismes(difference) ? applyAutomations(montre, projet.automations) : undefined;
  const suites = suitesDesArrets(projet, montre);
  store.toutOuRien(() => {
    appliquerBudget(store, preparation);
    for (const n of suites) store.upsert('needs', n);
    for (const o of portees) store.upsert('operations', o);
    if (reclassees) writeEcriture(store, reclassees);
  });
}

/**
 * Le brouillon d'un budget JSON lu (#367, #378, #379) : le fichier est celui-là ; l'état lu est, pour
 * chaque partie qu'il définit, celle de `lecture` — le budget JSON du projet d'où il vient, tel que
 * sa lecture l'a rendu (#546) — quand elle la définit, et le projet du moment sinon (D93) ; les parties
 * de l'assistant qu'il ne définit pas sont lues dans le projet, sans différence. Ouvert sur le résumé,
 * sans proposition de l'exemple.
 */
export function brouillonDuFichier(projet: Ledger, budget: BudgetDefini, lecture?: BudgetDefini): Brouillon {
  const definies = partiesDe(budget);
  const manquantes = PARTIES_ASSISTANT.filter((p) => !definies.includes(p));
  const fichier = copie(budget);
  const etatLu = etatLuDuProjet(projet, definies);
  if (lecture) {
    for (const k of CLES_TABLES_BUDGET) if (etatLu.tables[k] && lecture.tables[k]) etatLu.tables[k] = copie(lecture).tables[k]!;
    for (const [cle, v] of Object.entries(lecture.settings)) if (cle in etatLu.settings) (etatLu.settings as Record<string, unknown>)[cle] = v;
  }
  const horsFichier = etatLuDuProjet(projet, manquantes);
  return {
    fichier,
    etatLu,
    ouverture: JSON.stringify(fichier),
    projetVierge: projetEstVierge(projet),
    reglagesProposes: {},
    budgetImporte: true,
    horsFichier,
  };
}

/** Un budget JSON pris pour l'assistant, ou son refus, avec le message de « Importer un budget ». */
export type BudgetPourLAssistant = { ok: true; brouillon: Brouillon } | { ok: false; message: string };

/**
 * Lit un budget JSON pour l'assistant, tout ou rien, comme « Importer un budget » (#367) : refusé, le
 * premier problème ; accepté, son brouillon (`brouillonDuFichier`). `lecture` : le budget JSON du projet
 * d'où il vient, tel que sa lecture l'a rendu (#546), lu de même ; le projet qui résulterait de la
 * validation est alors vérifié contre elle.
 */
export function brouillonDUnBudget(projet: Ledger, source: string | unknown, lecture?: string | unknown): BudgetPourLAssistant {
  const budget = lireBudgetJson(source);
  if (!budget.ok) return { ok: false, message: budget.message };
  if (lecture === undefined) {
    const lu = importerBudgetJson(source, projet);
    if (!lu.ok) return { ok: false, message: lu.message };
    return { ok: true, brouillon: brouillonDuFichier(projet, budget.budget) };
  }
  const lue = lireBudgetJson(lecture);
  if (!lue.ok) return { ok: false, message: lue.message };
  const brouillon = brouillonDuFichier(projet, budget.budget, lue.budget);
  const { preparation } = preparerValidation(projet, brouillon);
  if (!preparation.ok) return { ok: false, message: preparation.message };
  return { ok: true, brouillon };
}

/**
 * Le budget JSON à enregistrer (#379) : les parties du fichier, telles que l'assistant les montre — le
 * projet du moment avec la différence dessus. Repris sur le même projet, il redonne la même
 * différence. Ni l'étape, ni les étapes garnies : elles décrivent la session (D58).
 *
 * Une ligne retirée qu'une ligne portée désigne encore s'y écrit avec sa date de suppression (#409) :
 * celle du projet, ou, pour une ligne que le brouillon retire, le moment de l'enregistrement.
 */
export function fichierAEnregistrer(projet: Ledger, b: Brouillon, maintenant: string = new Date().toISOString()): BudgetDefini {
  return etatDuProjet(montrerLeBrouillon(projet, b, maintenant), partiesDe(b.fichier));
}

/** Le nom sous lequel l'assistant enregistre son brouillon, le jour donné (#379, point 5). */
export function nomDuBrouillon(jour: ISODate): string {
  return `tirelire-budget-${jour}.json`;
}

/**
 * Les lignes d'une table que le fichier porte retirées (#409) : venues d'un budget JSON ou de l'état
 * lu, elles ne se montrent nulle part comme vivantes ; un ordre qui en désigne une la garde.
 */
export function retireesDuFichier(b: Brouillon, key: CleTableBudget): Set<string> {
  const lignes = b.fichier.tables[key] ?? b.horsFichier?.tables[key] ?? [];
  return new Set(lignes.filter((l) => l.v['deleted_at'] !== null && l.v['deleted_at'] !== undefined).map((l) => l.id));
}

/**
 * Un ordre enregistré : le projet le porte, vivant (#407). L'ordre proposé, que l'assistant ajoute
 * depuis l'exemple, ne l'est pas encore (D43, D60) ; un ordre qui entre avec un budget JSON non plus.
 */
export function ordreEnregistre(projet: Ledger, id: string): boolean {
  return projet.plannedFlows.some((f) => f.id === id && !f.deletedAt);
}

/**
 * Une tirelire enregistrée : le projet la porte (#483). Son solde initial dit où est déjà l'argent
 * qu'elle comptabilise : l'assistant qui change son placement, ou retire un compte, ne le déplace
 * pas ; l'écart avec le placement voulu se lit au suivi (D38). La tirelire que l'assistant crée ne
 * l'est pas encore : son montant « Déjà de côté » suit le placement qu'il prépare (point 5).
 */
export function tirelireEnregistree(projet: Ledger, id: string): boolean {
  return projet.tirelires.some((t) => t.id === id && !t.deletedAt);
}

/**
 * Les parts d'un ordre que montre sa carte et que la validation enregistre (#395 ; #407, point 8 ;
 * #409, points 5 et 6). Un ordre enregistré les garde toutes, telles qu'elles sont enregistrées :
 * rien ne réécrit ce que l'utilisateur a validé (D60, I10). L'ordre que le projet ne porte pas ne
 * garde que les parts dont la tirelire est dans ce que l'assistant montre (`montre`), vivante, ou que
 * le fichier porte retirée : l'ordre proposé de l'exemple perd la part d'une tirelire retirée dans
 * l'assistant (#395), un ordre qui entre avec un budget JSON garde celle d'une tirelire que le fichier
 * dit retirée (#409). Son montant ne change pas ; ce que ses parts n'absorbent pas reste non affecté
 * sur le compte d'accueil (D21).
 */
export function partsDeLOrdre(projet: Ledger, montre: Ledger, b: Brouillon, f: PlannedFlow): AllocationLine[] | undefined {
  const parts = f.action?.allocation;
  if (!parts || ordreEnregistre(projet, f.id)) return parts;
  const vivantes = new Set(alive(montre.tirelires).map((t) => t.id));
  const retirees = retireesDuFichier(b, 'tirelires');
  return parts.filter((p) => p.tirelireId === undefined || vivantes.has(p.tirelireId) || retirees.has(p.tirelireId));
}

/** Ce que montre la carte d'un ordre permanent dans l'assistant (#407, point 8 ; #409, points 5 et 7). */
export interface CarteDOrdre {
  /** Le compte d'où part l'ordre, et celui où il va, nommés : un compte retiré, marqué comme tel. */
  de: string;
  vers: string;
  /** Ce que lit la ventilation de la carte (`readOrderAllocation`). */
  ventilation: {
    montant: Cents;
    allocation: AllocationLine[] | undefined;
    compte: string;
    noms: PartNames;
  };
}

/**
 * La carte d'un ordre permanent, telle que l'assistant la montre : ses comptes et ses parts. Une
 * tirelire ou un compte retirés ne se montrent comme vivants nulle part (#409, point 7) : la carte les
 * nomme, marqués comme retirés, qu'ils l'aient été dans le projet, dans l'assistant ou par le fichier
 * (#407, point 8 ; #409, point 5).
 */
export function carteDeLOrdre(projet: Ledger, montre: Ledger, b: Brouillon, f: PlannedFlow, principalId: string): CarteDOrdre {
  const nomDuCompte = (id?: string): string => {
    const vivant = montre.accounts.find((a) => a.id === id && !a.deletedAt);
    if (vivant) return vivant.name;
    const retire = montre.accounts.find((a) => a.id === id && a.deletedAt);
    return retire ? `${retire.name} (compte retiré)` : '';
  };
  const noms: PartNames = {
    tirelires: alive(montre.tirelires),
    categories: alive(montre.categories),
    retirees: montre.tirelires.filter((t) => t.deletedAt),
  };
  return {
    de: nomDuCompte(f.accountId),
    vers: nomDuCompte(f.counterpartAccountId),
    ventilation: {
      montant: Math.abs(f.amount),
      allocation: partsDeLOrdre(projet, montre, b, f),
      compte: nomDuCompte(standingOrderTarget(f, principalId)),
      noms,
    },
  };
}
