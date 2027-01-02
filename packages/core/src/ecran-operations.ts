/**
 * Ce que les écrans Opérations et Saisie calculaient eux-mêmes, et que la ligne de commande fait aussi
 * (#527, D89, principe 13) : la recherche et la liste, le niveau de ventilation ouvert et ce que ses
 * parts laissent, l'enregistrement d'une ventilation, « Tout remettre à zéro », la suppression,
 * l'aperçu d'une action groupée, l'automatisme né d'une recherche, le panneau du flux, la saisie. Les
 * écrans n'en gardent que ce qui est afficher ou saisir.
 *
 * Un geste rend une `Ecriture` : les lignes à écrire, dans l'ordre où l'écran les écrivait, que
 * `writeEcriture` pose sur le magasin, pour l'écran comme pour la ligne de commande.
 */
import { coupleReader } from './categories-du-fichier.js';
import { chainClosures, copyOf, lectureUnie, transferSidesKept } from './copies.js';
import { PROCESS_ALERT_CODES, operationsToProcess, operationListOrder, readAlerts, type Alert, type TransferToOrderAlert } from './alertes.js';
import { applyAutomations, applyBulkAction, bottomRank, previewAutomations, selects, topRank, type AutomationDiff } from './automations.js';
import { automationProposals, type AutomationProposal } from './automatismes-proposes.js';
import { occurrenceDateOf } from './correspondance.js';
import { shortDate } from './dates.js';
import { EditError, editDivision, manualEdit, type SubOperationDraft } from './edit.js';
import { flowFromOperations, historyOccurrences, recordFlowFromOperations, rhythmKnown, uncheckedMonthRefusal, type FlowTargetsRefusal, type HistoryOccurrence, type ProposedFlow } from './flux-depuis-operations.js';
import { normalizeLabel, uuidv7 } from './ids.js';
import { applyPatchToLedger, designateTransfer, emptyPatch, labelMatcher, matchTirelireTransfers, pairInternalTransfers, readLabelPattern, recognizedDestinations, removalBlockers, removalScope, resumersOf, resumesSomething, undoOccurrence, undoResumption, unpairTransfer, type Patch } from './matching.js';
import { gardeInconnu, memeStructure, MESSAGE_PROTEGEE, ventilationsProtegees } from './protection.js';
import { avecParts, transferReader, uneSeuleRepartition, verrouQuiRenverse } from './repartition-virement.js';
import { transferDoubts } from './retours-virement.js';
import {
  activeAt,
  alive,
  crossedResumptions,
  findCategoryByName,
  isLocked,
  sourceCategoryText,
  standingOrderTarget,
  type AllocationLine,
  type Automation,
  type AutomationAction,
  type AutomationSelection,
  type Category,
  type Cents,
  type Id,
  type ISODate,
  type Ledger,
  type Need,
  type Operation,
  type OperationState,
  type PeriodUnit,
  type PlannedFlow,
  type SubOperation,
  type Tirelire,
  LINE_BREAK_OR_TAB,
  shownLabel,
} from './model.js';
import { budgetPeriodContaining, checkedMonths, withCheckedMonths, type Period } from './periods.js';
import { unclassifiedOperations } from './review.js';
import { indexLedger } from './balances.js';
import { reclassements, relabelOf, type OperationReclassee, type Relabel } from './reclassement.js';
import { fuzzyPattern, hasWordlessText, WORDLESS_TEXT } from './recherche-libelle.js';
import type { BulkOccurrenceRefusal } from './reprise-occurrence.js';
import type { LedgerStore } from './store.js';
import { liveSubOperations, subOperationAmount, variableRest } from './suboperations.js';
import { checkOrderCorrection, withOrderAllocation, type OrderPartInput, type PartNames } from './ventilation-ordre.js';
import { designateTransfersWithSplits, type TransferSplit } from './virement-cumule.js';
import { partsFromOtherSide, transferRepartitions, type TransferRepartition } from './virement-partage.js';

// ── L'écriture d'un geste ─────────────────────────────────────────────────────────────────────

/** Ce qu'un geste écrit : un patch, et les lignes d'autres tables qu'il crée ou retire. */
export interface Ecriture extends Patch {
  tirelires?: Tirelire[];
  needs?: Need[];
  categories?: Category[];
  plannedFlows?: PlannedFlow[];
  automations?: Automation[];
  /** Les automatismes à retirer. */
  removedAutomations?: Id[];
  /** Les opérations à retirer. */
  removedOperations?: Id[];
}

/** Rien à écrire. */
export function emptyEcriture(): Ecriture {
  return { operations: [], subOperations: [], removedSubOperations: [] };
}

/**
 * Pose une écriture sur le magasin, dans l'ordre où l'écran l'écrivait, en entier ou pas du tout (#802) ; rend
 * vrai si elle écrit quelque chose.
 */
export function writeEcriture(store: LedgerStore, e: Ecriture): boolean {
  return store.toutOuRien(() => {
    let n = 0;
    for (const id of e.protegees ?? []) store.laissees.add(id);
    for (const t of e.tirelires ?? []) (store.upsert('tirelires', t), n++);
    for (const b of e.needs ?? []) (store.upsert('needs', b), n++);
    for (const c of e.categories ?? []) (store.upsert('categories', c), n++);
    for (const f of e.plannedFlows ?? []) (store.upsert('plannedFlows', f), n++);
    for (const o of e.operations) (store.upsert('operations', o), n++);
    for (const s of e.subOperations) (store.upsert('subOperations', s), n++);
    for (const id of e.removedSubOperations ?? []) (store.remove('subOperations', id), n++);
    for (const id of e.removedOperations ?? []) (store.remove('operations', id), n++);
    for (const a of e.automations ?? []) (store.upsert('automations', a), n++);
    for (const id of e.removedAutomations ?? []) (store.remove('automations', id), n++);
    for (const p of e.distinctPairs ?? []) (store.upsert('distinctPairs', p), n++);
    for (const id of e.removedDistinctPairs ?? []) (store.remove('distinctPairs', id), n++);
    return n > 0;
  });
}

/** Des écritures, l'une après l'autre : la dernière version de chaque ligne. */
function suite(...ecritures: Ecriture[]): Ecriture {
  const par = <T extends { id: Id }>(lire: (e: Ecriture) => T[] | undefined): T[] => [...new Map(ecritures.flatMap((e) => lire(e) ?? []).map((r) => [r.id, r])).values()];
  const subOperations = new Map<Id, SubOperation>();
  const retirees = new Set<Id>();
  for (const [i, e] of ecritures.entries()) {
    // Une part retirée puis posée de nouveau reste : `writeEcriture` retire après avoir posé.
    for (const s of e.subOperations) {
      subOperations.set(s.id, gardeInconnu(subOperations.get(s.id), s));
      if (i > 0) retirees.delete(s.id);
    }
    for (const id of e.removedSubOperations ?? []) {
      if (i > 0) subOperations.delete(id);
      retirees.add(id);
    }
  }
  const porte = (champ: keyof Ecriture) => ecritures.some((e) => e[champ]);
  const refus = ecritures.flatMap((e) => e.refus ?? []);
  return {
    operations: par((e) => e.operations),
    subOperations: [...subOperations.values()],
    removedSubOperations: [...retirees],
    ...(porte('tirelires') ? { tirelires: par((e) => e.tirelires) } : {}),
    ...(porte('needs') ? { needs: par((e) => e.needs) } : {}),
    ...(porte('categories') ? { categories: par((e) => e.categories) } : {}),
    ...(porte('plannedFlows') ? { plannedFlows: par((e) => e.plannedFlows) } : {}),
    ...(porte('automations') ? { automations: par((e) => e.automations) } : {}),
    ...(porte('removedAutomations') ? { removedAutomations: [...new Set(ecritures.flatMap((e) => e.removedAutomations ?? []))] } : {}),
    ...(porte('removedOperations') ? { removedOperations: [...new Set(ecritures.flatMap((e) => e.removedOperations ?? []))] } : {}),
    ...(porte('distinctPairs') ? { distinctPairs: par((e) => e.distinctPairs) } : {}),
    ...(refus.length ? { refus } : {}),
    ...(porte('protegees') ? { protegees: [...new Set(ecritures.flatMap((e) => e.protegees ?? []))] } : {}),
  };
}

/** Un refus, avec le message de l'écran (D85). */
export type Refused = { ok: false; message: string };

// ── La recherche et la liste ──────────────────────────────────────────────────────────────────

/** Les filtres de la liste d'Opérations. */
export const OPERATION_FILTERS = ['untreated', 'all', 'reconciled', 'locked', 'transfer'] as const;
export type OperationFilter = (typeof OPERATION_FILTERS)[number];

/** Les champs de la recherche d'Opérations, les montants lus en centimes. Vide = critère absent. */
export interface SearchFields {
  /** Un texte, ou plusieurs pour l'un ou l'autre (#1073) ; un vide ne compte pas. */
  labelPattern?: string | readonly string[] | undefined;
  /** Le libellé est une expression régulière ; sans elle, la recherche est floue (#1075). */
  regex?: boolean | undefined;
  accountId?: Id | undefined;
  amountMin?: Cents | undefined;
  amountMax?: Cents | undefined;
  dateFrom?: ISODate | undefined;
  dateTo?: ISODate | undefined;
}

/**
 * La recherche convertie en sélection d'automatisme (D36, D39). Sans « Recherche exacte », chaque mot du
 * texte se trouve dans le libellé (`fuzzyPattern`, #1075) ; avec elle, le texte est l'expression régulière.
 */
export function searchSelection(f: SearchFields): AutomationSelection {
  const out: AutomationSelection = {};
  const texts = [f.labelPattern ?? ''].flat().map((t) => t.trim()).filter(Boolean);
  const pattern = f.regex ? texts.join('|') : fuzzyPattern(texts);
  if (pattern) out.labelPattern = pattern;
  if (f.accountId) out.accountId = f.accountId;
  if (f.amountMin !== undefined) out.amountMin = f.amountMin;
  if (f.amountMax !== undefined) out.amountMax = f.amountMax;
  if (f.dateFrom) out.dateFrom = f.dateFrom;
  if (f.dateTo) out.dateTo = f.dateTo;
  return out;
}

/** Ce que la liste d'Opérations montre. */
export interface ListingOptions {
  filter: OperationFilter;
  /** Seulement la période courante, celle qui contient `today`. */
  periodOnly?: boolean;
  selection?: AutomationSelection;
  today: ISODate;
  /** Les alertes de l'écran à `today` (`PROCESS_ALERT_CODES`), si elles sont déjà lues. */
  alerts?: readonly Alert[];
  /** Les opérations sur lesquelles l'utilisateur vient d'agir : elles restent, quel que soit le filtre (#435). */
  keep?: ReadonlySet<Id>;
  /**
   * Seulement les opérations non classées de ce sens (1 : entrées, -1 : sorties) sur ces périodes, celles
   * que compte la synthèse du Bilan (#560, #563). Critère de consultation : jamais dans un automatisme (D36).
   */
  unclassified?: UnclassifiedRestriction | undefined;
  /** Seulement ces opérations : celles d'un groupe de virements du rapport (D110). Critère de consultation, comme `unclassified`. */
  only?: ReadonlySet<Id> | undefined;
}

export interface UnclassifiedRestriction {
  sign: 1 | -1;
  periods: Period[];
}

/**
 * La liste d'Opérations, dans son ordre : la recherche (`selects`), le filtre — « Non traitées » est la
 * liste à traiter du cœur (#435, #488, #464) —, et la période courante.
 */
export function listedOperations(ledger: Ledger, o: ListingOptions): Operation[] {
  const alerts = o.alerts ?? readAlerts(ledger, { today: o.today }, PROCESS_ALERT_CODES);
  const aTraiter = o.filter === 'untreated' ? new Set(operationsToProcess(ledger, alerts).map((x) => x.operation.id)) : undefined;
  const period = budgetPeriodContaining(o.today, ledger.settings.periodStartDay);
  const sel = o.selection ?? {};
  const u = o.unclassified;
  const restreintes = u ? new Set(unclassifiedOperations(indexLedger(ledger), u.periods, u.sign, o.today).map((x) => x.op.id)) : undefined;
  // Une opération et sa copie d'une autre source ne font qu'un mouvement (#577) : une recherche ou un filtre ne
  // retient que celle qui compte ; la liste entière montre aussi la copie, qui dit par laquelle elle est rapprochée.
  const comptent = o.filter === 'all' && !Object.keys(sel).length ? undefined : new Set(lectureUnie(ledger).operations.map((x) => x.id));
  return alive(ledger.operations)
    .filter((op) => !comptent || comptent.has(op.id))
    .filter((op) => selects(sel, op))
    .filter((op) => !o.only || o.keep?.has(op.id) || o.only.has(op.id))
    .filter((op) => !restreintes || o.keep?.has(op.id) || restreintes.has(op.id))
    .filter((op) => o.keep?.has(op.id) || (o.filter === 'all' ? true : o.filter === 'transfer' ? !!op.transferAccountId : o.filter === 'untreated' ? aTraiter!.has(op.id) : op.state === o.filter))
    .filter((op) => !o.periodOnly || (op.date >= period.start && op.date <= period.end))
    .sort(operationListOrder);
}

/** Les virements importés plus anciens vers le même compte qui se proposent aussi comme ordre (#434, point 7). */
export function olderTransfersToSameAccount(ledger: Ledger, operationId: Id, alerts: readonly Alert[]): Operation[] {
  const ordres = new Map(alerts.filter((a): a is TransferToOrderAlert => a.code === 'transferToOrder').map((a) => [a.operationId, a.accountId]));
  const vers = ordres.get(operationId);
  const op = ledger.operations.find((o) => o.id === operationId);
  if (!op) return [];
  return alive(ledger.operations).filter((o) => o.id !== operationId && ordres.get(o.id) === vers && o.date < op.date);
}

// ── La ventilation d'une opération ────────────────────────────────────────────────────────────

/** Un niveau de la division d'une opération : le sien (`levelId` absent) ou celui d'une sous-opération. */
export interface DivisionLevel {
  /** Le montant du niveau. */
  amount: Cents;
  /** Ce qui vaut pour lui, pris des niveaux qui le contiennent, de proche en proche (D88). */
  inherited: { categoryId?: Id; tirelireId?: Id };
  /** Les niveaux qui y mènent, du premier sous l'opération jusqu'à lui. */
  chain: SubOperation[];
  /** Les sous-opérations qu'il contient. */
  division: SubOperation[];
  /**
   * Les parts que montre l'éditeur : celles de `division`, chacune avec son identifiant ; ou, au premier niveau
   * d'une ligne de virement dont l'autre porte la répartition, celle-ci dans le signe de la ligne, sans
   * identifiant (#857). Les enregistrer (`saveDivision`) corrige la répartition du virement.
   */
  parts: SubOperationDraft[];
}

/** Le niveau `levelId` de l'opération ; `undefined` si l'opération ou la sous-opération n'existe pas. */
export function divisionLevel(ledger: Ledger, operationId: Id, levelId?: Id): DivisionLevel | undefined {
  const op = alive(ledger.operations).find((o) => o.id === operationId);
  if (!op) return undefined;
  const subs = liveSubOperations(ledger.subOperations).filter((s) => s.operationId === operationId);
  if (levelId !== undefined && !subs.some((s) => s.id === levelId)) return undefined;
  const chain: SubOperation[] = [];
  for (let s = subs.find((x) => x.id === levelId); s; s = subs.find((x) => x.id === s!.parentId)) chain.unshift(s);
  const inherited: DivisionLevel['inherited'] = {};
  for (const s of chain) {
    if (s.categoryId) inherited.categoryId = s.categoryId;
    if (s.tirelireId) inherited.tirelireId = s.tirelireId;
  }
  const division = subs.filter((s) => (s.parentId ?? undefined) === levelId);
  const parts = levelId === undefined ? partsFromOtherSide(ledger)(op.id) : undefined;
  return {
    amount: levelId === undefined ? op.amount : (subOperationAmount(op, subs, levelId) ?? 0),
    inherited,
    chain,
    division,
    parts: parts ?? division.map(({ id, categoryId, tirelireId, share, replenishment, date }) => ({ id, ...(categoryId ? { categoryId } : {}), ...(tirelireId ? { tirelireId } : {}), share, ...(replenishment ? { replenishment } : {}), ...(date ? { date } : {}) })),
  };
}

/**
 * Ce que valent des parts sur un niveau de `levelAmount` : chacune, ce que prend la part variable
 * (D27), et ce qu'elles laissent non affecté — de signe contraire à celui du niveau quand elles le
 * dépassent.
 */
export function draftAmounts(levelAmount: Cents, drafts: Array<Pick<SubOperationDraft, 'share'>>): { amounts: Cents[]; variableRest: Cents; unallocated: Cents } {
  const rest = variableRest(levelAmount, drafts);
  const amounts = drafts.map((d) => (d.share.kind === 'fixed' ? d.share.amount : d.share.kind === 'percent' ? Math.round((levelAmount * d.share.pct) / 100) : rest));
  return { amounts, variableRest: rest, unallocated: levelAmount - amounts.reduce((s, a) => s + a, 0) };
}

/** La tirelire qu'une catégorie propose à une part (D32) : l'écran la remplit d'avance, l'utilisateur la garde ou non. */
export function categoryTirelire(ledger: Ledger, categoryId: Id | undefined): Id | undefined {
  return categoryId ? ledger.categories.find((c) => c.id === categoryId && !c.deletedAt)?.tirelireId : undefined;
}

/**
 * La catégorie de l'application que propose la source d'une opération sans aucune ventilation (#487,
 * point 15) : celle que nomment sa sous-catégorie et sa catégorie (`recognizedCouple`) ; avec la tirelire
 * qu'elle propose (D32). Rien ne s'écrit : l'accepter est un geste de l'utilisateur (D22). `allocated`,
 * pour qui la lit de plusieurs opérations : celles qui portent une ventilation ; et `recognize`, la reconnaissance
 * déjà lue pour les autres.
 */
export function sourceCategoryProposal(ledger: Ledger, op: Operation, allocated?: { has(id: Id): boolean }, recognize = coupleReader(ledger.categories)): { categoryId: Id; name: string; tirelireId?: Id } | undefined {
  if (!sourceCategoryText(op) || (allocated ? allocated.has(op.id) : liveSubOperations(ledger.subOperations).some((s) => s.operationId === op.id))) return undefined;
  const c = recognize(op, op.amount)?.category;
  if (!c) return undefined;
  const tirelireId = categoryTirelire(ledger, c.id);
  return { categoryId: c.id, name: c.name, ...(tirelireId ? { tirelireId } : {}) };
}

/** La catégorie d'un nom, retrouvée parmi les vivantes, ou créée : rien si le nom est vide. */
function categoryNamed(ledger: Ledger, name: string | undefined, nature: Category['nature']): { category?: Category; created?: Category } {
  if (!name?.trim()) return {};
  const categories = alive(ledger.categories).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const found = findCategoryByName(categories, name, nature);
  if (found) return { category: found };
  const created: Category = { id: uuidv7(), name: name.trim(), nature };
  return { category: created, created };
}

export interface DivisionSave {
  oneOff: boolean;
  /** Le niveau divisé ; absent, celui de l'opération. */
  level?: Id;
  /** Une catégorie nouvelle, nommée : retrouvée par son nom si elle existe, créée sinon ; elle va aux parts qui n'en nomment pas. */
  newCategory?: string;
  /** Au premier niveau : le motif de l'automatisme à créer pour les prochaines opérations semblables (D23). */
  automationPattern?: string;
  /**
   * L'automatisme que la case du panneau vient de créer (#81), tant que ce panneau reste ouvert : au
   * premier niveau, il suit la catégorie et la tirelire de la première part, et prend `automationPattern`
   * s'il est donné ; aucun autre ne se crée.
   */
  automationId?: Id;
}

/**
 * « Enregistrer » la ventilation (D27, D88) : la division du niveau, la catégorie nouvelle, et, au
 * premier niveau, l'automatisme qui pose la catégorie et la tirelire de la première part. L'opération se
 * verrouille (D22). Des parts que le cœur refuse : son message.
 */
export function saveDivision(ledger: Ledger, operationId: Id, drafts: SubOperationDraft[], o: DivisionSave): { ok: true; ecriture: Ecriture } | Refused {
  const op = alive(ledger.operations).find((x) => x.id === operationId);
  if (!op) return { ok: false, message: 'Opération introuvable.' };
  const { category, created } = categoryNamed(ledger, o.newCategory, op.amount < 0 ? 'expense' : 'income');
  const drafted = drafts.map((d) => (category && !d.categoryId ? { ...d, categoryId: category.id } : d));
  let patch: Patch;
  try {
    patch = editDivision(ledger, op.id, drafted, { oneOff: o.oneOff }, o.level);
  } catch (err) {
    if (err instanceof EditError || err instanceof Error) return { ok: false, message: err.message };
    throw err;
  }
  const ecriture: Ecriture = { ...patch, ...(created ? { categories: [created] } : {}) };
  if (o.level === undefined) {
    const first = drafted[0];
    const pattern = o.automationPattern?.trim();
    const action: AutomationAction = { state: 'reconcile', ...(first?.categoryId ? { categoryId: first.categoryId } : {}), ...(first?.tirelireId ? { tirelireId: first.tirelireId } : {}) };
    if (o.automationId) {
      const kept = alive(ledger.automations).find((a) => a.id === o.automationId);
      if (kept) {
        const next = { ...kept, selection: pattern ? { labelPattern: pattern } : kept.selection, action };
        if (JSON.stringify(next) !== JSON.stringify(kept)) ecriture.automations = [next];
      }
    } else if (pattern) {
      ecriture.automations = [{ id: uuidv7(), selection: { labelPattern: pattern }, action, rank: topRank(ledger) }];
    }
  }
  return { ok: true, ecriture };
}

/**
 * « Tout remettre à zéro » : plus de reprise, plus de virement, plus de ventilation. Appariée,
 * l'opération défait l'appariement des deux côtés : l'autre côté ne la désigne plus (#488, point 5), sauf à
 * désigner la même opération venue d'une autre source, qui reste ce virement (`transferSidesKept`, #578).
 */
export function resetOperation(ledger: Ledger, operationId: Id): Ecriture {
  // Une copie, ou celle qui la rapproche, porte encore le virement : l'autre côté le garde avec elle (#578).
  const gardes = transferSidesKept(ledger, [operationId]);
  if (gardes.length) {
    const p = { ...emptyEcriture(), operations: gardes };
    return suite(p, resetOperation(applyPatchToLedger(ledger, p), operationId));
  }
  const rapproche = alive(ledger.operations).find((o) => o.id === operationId);
  const croisee = crossedResumptions(ledger.operations).some((c) => c.ignoredId === operationId);
  if (rapproche && (croisee || copyOf(ledger, rapproche))) {
    // Elle ne rapproche plus sa copie d'une autre source, qui retrouve son virement (#577), puis repart de zéro.
    // Croisée et sans lecture de son rapprochement, elle se défait comme celle qui compte (#807).
    const p = { ...emptyEcriture(), ...undoResumption(ledger, operationId) };
    return suite(p, resetOperation(applyPatchToLedger(ledger, p), operationId));
  }
  if (rapproche && resumesSomething(rapproche) && resumersOf(ledger, operationId).some((o) => copyOf(ledger, o))) {
    // Une copie rend ce qu'elle réalise : la ligne qui compte le rend avec elle (#577), puis la copie repart de zéro.
    const p = { ...emptyEcriture(), ...undoOccurrence(ledger, operationId) };
    return suite(p, resetOperation(applyPatchToLedger(ledger, p), operationId));
  }
  const op = rapproche;
  if (!op) return emptyEcriture();
  const autres = unpairTransfer(ledger, op.id).operations.filter((o) => o.id !== op.id);
  const next: Operation = { ...op, state: 'untreated' };
  delete next.plannedFlowId;
  delete next.plannedDate;
  delete next.resumedOperationId;
  delete next.transferAccountId;
  delete next.transferOperationId;
  const subs = liveSubOperations(ledger.subOperations).filter((s) => s.operationId === op.id);
  return { operations: [...autres, next], subOperations: [], removedSubOperations: subs.map((s) => s.id) };
}

/**
 * Supprimer des opérations, avec leurs sous-opérations, l'autre côté d'une paire libéré (#488, point
 * 5) — sauf celui d'une saisie qui corrige un virement prévu, supprimé avec elle (`removalScope`, #549,
 * point 8). Une saisie qu'une opération reprend ne se supprime pas tant que la reprise tient (#306, point 9) :
 * sans `undoResumptions`, rien ne s'écrit et `blockers` nomme les opérations qui la reprennent ; avec,
 * ces reprises se défont d'abord. Une copie d'une autre source, entre deux qui restent, se supprime sans rien
 * défaire : celle qui la rapprochait rapproche la suivante, et compte seule (#577, point 6). L'autre côté d'un
 * virement ne se libère que si rien ne le porte plus : une autre source peut l'avoir encore (#578).
 * Plusieurs opérations supprimées d'un geste le sont comme l'une après l'autre, dans une seule écriture.
 */
export function removeOperations(ledger: Ledger, operationIds: Id[], undoResumptions: boolean): { blockers: Operation[]; ecriture?: Ecriture } {
  const ids = removalScope(ledger, operationIds);
  const blockers = removalBlockers(ledger, ids);
  if (blockers.length && !undoResumptions) return { blockers };
  let e = emptyEcriture();
  let l = ledger;
  for (const tour of removalRounds(ledger, ids)) {
    const p = removeRound(l, tour);
    e = suite(e, p);
    l = applyPatchToLedger(l, p);
    const retirees = new Set(p.removedOperations);
    l = { ...l, operations: l.operations.filter((o) => !retirees.has(o.id)) };
  }
  return { blockers, ecriture: e };
}

/**
 * Les opérations à supprimer, en tours successifs : deux d'entre elles que relient des copies d'autres sources —
 * les lignes d'un même mouvement, ou les deux côtés de son virement (#578) — ne sont jamais du même tour. Les
 * supprimer d'un geste rend ainsi ce que rend leur suppression l'une après l'autre. Sans copie, un seul tour.
 */
function removalRounds(ledger: Ledger, ids: Id[]): Id[][] {
  const ops = new Map(alive(ledger.operations).map((o) => [o.id, o]));
  const liees = new Map<Id, Id[]>();
  const relier = (a: Id, b: Id) => void (liees.get(a)?.push(b) ?? liees.set(a, [b]));
  const avecCopie = new Set<Id>();
  for (const o of ops.values()) {
    for (const autre of [o.resumedOperationId, o.transferOperationId]) {
      if (!autre || !ops.has(autre)) continue;
      relier(o.id, autre);
      relier(autre, o.id);
    }
    if (o.origin === 'imported' && o.resumedOperationId && ops.get(o.resumedOperationId)?.origin === 'imported') avecCopie.add(o.id);
  }
  const tours: Id[][] = [];
  const rang = new Map(ids.map((id, i) => [id, i]));
  const vues = new Set<Id>();
  for (const id of ids) {
    if (vues.has(id)) continue;
    const groupe = new Set([id]);
    for (const x of groupe) for (const y of liees.get(x) ?? []) groupe.add(y);
    const siennes = [...groupe].filter((x) => rang.has(x)).sort((a, b) => rang.get(a)! - rang.get(b)!);
    const uneParUne = [...groupe].some((x) => avecCopie.has(x));
    for (const [i, x] of siennes.entries()) {
      vues.add(x);
      (tours[uneParUne ? i : 0] ??= []).push(x);
    }
  }
  return tours;
}

/**
 * Le grand livre `ledger`, lu et écrit par voisinage (#792) : les opérations que relient, de proche en proche,
 * un rapprochement ou un virement. Défaire un rapprochement ou un appariement ne lit et n'écrit que le voisinage
 * de l'opération ; le calculer là rend la même écriture que sur le grand livre entier, sans le relire à chaque
 * ligne. Les liens se lisent dans `liens`, le grand livre d'avant les premières écritures du geste.
 */
function parVoisinage(liens: Ledger, ledger: Ledger) {
  const voisines = new Map<Id, Id[]>(liens.operations.map((o) => [o.id, []]));
  for (const o of liens.operations)
    for (const autre of [o.resumedOperationId, o.transferOperationId]) {
      if (!autre || !voisines.has(autre)) continue;
      voisines.get(o.id)!.push(autre);
      voisines.get(autre)!.push(o.id);
    }
  const operations = new Map(ledger.operations.map((o) => [o.id, o]));
  const subOperations = new Map(ledger.subOperations.map((s) => [s.id, s]));
  const rang = new Map(ledger.operations.map((o, i) => [o.id, i]));
  const parts = new Map<Id, SubOperation[]>();
  for (const s of ledger.subOperations) void (parts.get(s.operationId)?.push(s) ?? parts.set(s.operationId, [s]));
  const rangPart = new Map(ledger.subOperations.map((s, i) => [s.id, i]));
  const voisinages = new Map<Id, { ledger: Ledger }>();
  const de = (id: Id): { ledger: Ledger } => {
    const vu = voisinages.get(id);
    if (vu) return vu;
    const ids = new Set([id]);
    for (const x of ids) for (const y of voisines.get(x) ?? []) ids.add(y);
    // Dans l'ordre du grand livre, comme s'il se lisait en entier.
    const siennes = [...ids].filter((x) => operations.has(x)).sort((a, b) => rang.get(a)! - rang.get(b)!);
    const v = {
      ledger: {
        ...ledger,
        operations: siennes.map((x) => operations.get(x)!),
        subOperations: siennes.flatMap((x) => parts.get(x) ?? []).sort((a, b) => rangPart.get(a.id)! - rangPart.get(b.id)!),
      },
    };
    for (const x of ids) voisinages.set(x, v);
    return v;
  };
  return {
    /** Le voisinage de l'opération, avec ce qui y est déjà écrit. */
    lire: (id: Id): Ledger => de(id).ledger,
    /** Écrit `p`, calculé dans le voisinage de l'opération. */
    ecrire(id: Id, p: Ecriture): void {
      const v = de(id);
      v.ledger = applyPatchToLedger(v.ledger, p);
      for (const o of p.operations) operations.set(o.id, o);
      for (const s of p.subOperations) subOperations.set(s.id, s);
      for (const s of p.removedSubOperations ?? []) subOperations.delete(s);
    },
    /** Le grand livre entier, avec tout ce qui est écrit. */
    entier: (): Ledger => ({ ...ledger, operations: [...operations.values()], subOperations: [...subOperations.values()] }),
  };
}

/** Supprimer des opérations dont deux que relient des copies ne sont pas ensemble (`removalRounds`). */
function removeRound(ledger: Ledger, ids: Id[]): Ecriture {
  const blockers = removalBlockers(ledger, ids);
  const ecritures: Ecriture[] = [emptyEcriture()];
  let l = ledger;
  const cibles = new Set(ids);
  // Le virement que porte encore une copie, ou celle qui la rapproche, reste à l'autre côté (#578).
  const gardes = transferSidesKept(ledger, cibles);
  if (gardes.length) {
    const p = { ...emptyEcriture(), operations: gardes };
    ecritures.push(p);
    l = applyPatchToLedger(l, p);
  }
  const appariees = l;
  const voisinages = parVoisinage(ledger, l);
  const ecrire = (id: Id, p: Ecriture) => {
    ecritures.push(p);
    voisinages.ecrire(id, p);
  };
  // La chaîne se referme ensuite : les copies supprimées en sortent, sans rien rendre ni prendre à celles qui restent.
  const rapprochee = new Map(ledger.operations.map((o) => [o.id, o.resumedOperationId]));
  for (const [id, copie] of chainClosures(ledger, cibles)) {
    const lire = (x: Id) => voisinages.lire(id).operations.find((o) => o.id === x)!;
    const operations: Operation[] = [{ ...lire(id), resumedOperationId: copie }];
    for (let x = rapprochee.get(id)!; x !== copie; x = rapprochee.get(x)!) {
      const { resumedOperationId: _copie, transferAccountId: _compte, transferOperationId: _autre, ...sortie } = lire(x);
      operations.push(sortie);
    }
    ecrire(id, { ...emptyEcriture(), operations });
  }
  for (const o of blockers) {
    const { distinctPairs: _paires, ...p } = undoResumption(voisinages.lire(o.id), o.id);
    ecrire(o.id, p);
  }
  // Une opération supprimée rend d'abord à sa copie d'une autre source ce qu'elle en tenait (#577) : la copie compte de nouveau.
  for (const id of ids) {
    const voisinage = voisinages.lire(id);
    const op = alive(voisinage.operations).find((o) => o.id === id);
    if (!op || !copyOf(voisinage, op)) continue;
    // Supprimer ne dit pas que ce sont deux opérations différentes (#578).
    const { distinctPairs: _paires, ...p } = undoResumption(voisinage, id);
    ecrire(id, p);
  }
  for (const id of ids) ecrire(id, { ...emptyEcriture(), operations: unpairTransfer(voisinages.lire(id), id).operations.filter((o) => !cibles.has(o.id)) });
  l = voisinages.entier();
  // Une copie qui désignait encore l'une d'elles comme l'autre côté de son virement ne la désigne plus.
  const orphelines = alive(l.operations).filter((o) => !cibles.has(o.id) && !!o.transferOperationId && cibles.has(o.transferOperationId));
  if (orphelines.length) {
    const p = { ...emptyEcriture(), operations: orphelines.map(({ transferAccountId: _compte, transferOperationId: _autre, ...o }) => o) };
    ecritures.push(p);
    l = applyPatchToLedger(l, p);
  }
  if (gardes.length) {
    // Le virement tient : défaire un rapprochement n'a pas retiré son autre côté à une ligne qui reste et qui l'avait.
    const [avant, apres] = [appariees, l].map((x) => new Map(alive(x.operations).map((o) => [o.id, o])));
    const rendues = [...apres!.values()].flatMap((o) => {
      if (cibles.has(o.id) || !o.transferAccountId || o.transferOperationId) return [];
      const cote = apres!.get(avant!.get(o.id)?.transferOperationId ?? '');
      return cote && !cibles.has(cote.id) && cote.accountId === o.transferAccountId && cote.transferAccountId === o.accountId ? [{ ...o, transferOperationId: cote.id }] : [];
    });
    const p = { ...emptyEcriture(), operations: rendues };
    ecritures.push(p);
    l = applyPatchToLedger(l, p);
  }
  const subs = liveSubOperations(l.subOperations).filter((s) => cibles.has(s.operationId)).map((s) => s.id);
  const restantes = new Set(alive(l.operations).map((o) => o.id));
  return suite(...ecritures, { ...emptyEcriture(), removedSubOperations: subs, removedOperations: ids.filter((id) => restantes.has(id)) });
}

// ── L'action groupée et l'automatisme ─────────────────────────────────────────────────────────

/** Ce qu'une action groupée change d'une opération, tel que l'aperçu le montre. */
export interface BulkPreviewLine {
  operationId: Id;
  /** Son libellé montré, avant le geste. */
  label: string;
  before: OperationState;
  after: OperationState;
  /** Présent si son libellé montré change (#1052). */
  relabel?: Relabel;
  /** Sur une ligne d'un virement apparié : sa répartition après l'action, la même pour ses deux lignes (#857, point 8). */
  repartition?: Pick<TransferRepartition, 'parts' | 'text' | 'note'>;
}

/** L'aperçu d'une action groupée (D26) : chaque opération qui change, son libellé, son état avant et après, et la répartition d'un virement. `patch` : ce que le geste écrit, s'il est déjà calculé. */
export function bulkPreview(ledger: Ledger, targets: Id[], action: AutomationAction, patch: Patch = applyBulkAction(ledger, targets, action)): BulkPreviewLine[] {
  const repartitions = transferRepartitions(applyPatchToLedger(ledger, patch));
  return patch.operations.map((next) => {
    const before = ledger.operations.find((o) => o.id === next.id)!;
    const r = repartitions.get(next.id);
    return { operationId: next.id, label: shownLabel(before), before: before.state, after: next.state, ...relabelOf(before, shownLabel(next)), ...(r ? { repartition: { parts: r.parts, text: r.text, note: r.note } } : {}) };
  });
}

// ── La confirmation groupée de virements proposés (#637) ─────────────────────────────────────

/** Un compte proposé à l'une des cibles au moins, avec le nombre de cibles qu'il concerne. */
export interface BulkTransferAccount {
  accountId: Id;
  accountName: string;
  count: number;
}

/**
 * Les comptes avec lesquels les cibles peuvent se confirmer : ceux que l'application propose à l'une
 * d'elles (`transferDoubts`, D11), qu'ils soient ou non les plus probables. Celui qui en concerne le
 * plus d'abord, puis par ordre alphabétique ; vide : aucune cible n'est concernée.
 */
export function bulkTransferAccounts(ledger: Ledger, targets: Id[]): BulkTransferAccount[] {
  const cibles = new Set(targets);
  const comptes = new Map<Id, number>();
  for (const d of transferDoubts(ledger)) {
    if (!cibles.has(d.operationId)) continue;
    for (const p of d.proposals) comptes.set(p.accountId, (comptes.get(p.accountId) ?? 0) + 1);
  }
  const noms = new Map(ledger.accounts.map((a) => [a.id, a.name]));
  return [...comptes]
    .map(([accountId, count]) => ({ accountId, accountName: noms.get(accountId) ?? accountId, count }))
    .sort((a, b) => b.count - a.count || a.accountName.localeCompare(b.accountName, 'fr'));
}

/** Une opération concernée par le compte choisi, telle que l'aperçu la nomme. */
export interface BulkTransferLine {
  operationId: Id;
  label: string;
  date: ISODate;
  /** Le compte de l'opération. */
  accountId: Id;
  accountName: string;
  amount: Cents;
  /** `depuis` pour un crédit, `vers` pour un débit : « Virement depuis X », « Virement vers X ». */
  direction: 'depuis' | 'vers';
  /** L'opération avec laquelle elle s'appariera ; absente sans appariement, ou décochée. */
  pairedWith?: { operationId: Id; label: string; date: ISODate };
  /** Les autres comptes qui lui sont proposés, le plus probable d'abord. */
  otherAccounts: Array<{ accountId: Id; accountName: string }>;
  /** Sa répartition entre les tirelires, à montrer avant d'écrire (#877) ; absente quand rien ne se propose, ou décochée. */
  split?: TransferSplit;
}

export interface BulkTransferPlan {
  accountId: Id;
  accountName: string;
  /** Les opérations concernées, décochées comprises, dans l'ordre de la liste. */
  lines: BulkTransferLine[];
  /** Les cibles que le compte ne concerne pas : elles ne changent pas. */
  notConcerned: Id[];
  /** Ce qu'« Appliquer » écrit : les opérations concernées et non décochées ; toutes non affectées quand une répartition se propose. */
  patch: Patch;
  /**
   * Présent quand une ligne au moins a une répartition (#877, points 9 et 10) : ce qu'« Appliquer » écrit si l'utilisateur
   * les répartit comme montré, ou le refus, qui nomme l'opération.
   */
  distributed?: { ok: true; patch: Patch } | { ok: false; message: string };
}

/**
 * La confirmation de plusieurs virements proposés vers un même compte (#637), sans rien écrire : ce que
 * l'aperçu nomme et ce qu'« Appliquer » écrit, d'un même calcul. Le grand livre est celui qu'on obtient
 * en confirmant une à une (`confirmTransferAccount`) les opérations non décochées, de la plus ancienne à
 * la plus récente : chacune désignée virement avec le compte, verrouillée (D22), appariée à l'autre côté
 * s'il est seul candidat (D11). `excluded` : les opérations retirées du groupe. `today`, la date de lecture : la
 * répartition de chacune s'y lit, les précédentes validées (#877) ; sans elle, aucune ne se lit.
 */
export function bulkTransferPlan(ledger: Ledger, targets: Id[], accountId: Id, excluded: ReadonlySet<Id> = new Set(), today?: ISODate): BulkTransferPlan {
  const cibles = new Set(targets);
  const doutes = new Map(transferDoubts(ledger).filter((d) => cibles.has(d.operationId) && d.proposals.some((p) => p.accountId === accountId)).map((d) => [d.operationId, d]));
  const noms = new Map(ledger.accounts.map((a) => [a.id, a.name]));
  const nom = (id: Id) => noms.get(id) ?? id;
  const concernees = ledger.operations.filter((o) => doutes.has(o.id)).sort(operationListOrder);
  // De la plus ancienne à la plus récente ; à date égale, dans l'ordre de la liste (tri stable).
  const retenues = concernees.filter((o) => !excluded.has(o.id)).sort((a, b) => a.date.localeCompare(b.date));
  // Confirmer ne retire aucune proposition aux opérations qui restent : la concernée l'est jusqu'au bout.
  const reconnues = retenues.length ? recognizedDestinations(ledger) : new Map<Id, Id>();
  const ecrites = new Map<Id, Operation>();
  // La suite relit le grand livre à chaque désignation : sur des copies simples, l'écran n'attend pas (#637).
  let courant: Ledger = { ...ledger, operations: ledger.operations.map((o) => ({ ...o })), subOperations: ledger.subOperations.map((s) => ({ ...s })) };
  for (const o of retenues) {
    const patch = designateTransfer(courant, o.id, accountId, undefined, reconnues);
    for (const x of patch.operations) ecrites.set(x.id, x);
    courant = applyPatchToLedger(courant, patch);
  }
  // Le même jour, un virement se lit avant un retour, comme dans « Virements à répartir » (#823).
  const gestes = [...retenues].sort((a, b) => a.date.localeCompare(b.date) || Number(a.amount > 0) - Number(b.amount > 0));
  const reparties = today === undefined ? undefined : designateTransfersWithSplits(ledger, gestes.map((o) => o.id), accountId, today, reconnues);
  const parId = new Map(ledger.operations.map((o) => [o.id, o]));
  const lines = concernees.map((o) => {
    const split = reparties?.splits.get(o.id);
    const autre = parId.get(ecrites.get(o.id)?.transferOperationId ?? '');
    return {
      operationId: o.id,
      label: shownLabel(o),
      date: o.date,
      accountId: o.accountId,
      accountName: nom(o.accountId),
      amount: o.amount,
      direction: o.amount > 0 ? ('depuis' as const) : ('vers' as const),
      ...(autre ? { pairedWith: { operationId: autre.id, label: shownLabel(autre), date: autre.date } } : {}),
      otherAccounts: doutes
        .get(o.id)!
        .proposals.filter((p) => p.accountId !== accountId)
        .map((p) => ({ accountId: p.accountId, accountName: nom(p.accountId) })),
      ...(split ? { split } : {}),
    };
  });
  return {
    accountId,
    accountName: nom(accountId),
    lines,
    notConcerned: [...cibles].filter((id) => !doutes.has(id)),
    patch: { ...emptyPatch(), operations: [...ecrites.values()] },
    ...(reparties?.splits.size ? { distributed: reparties.refusal === undefined ? { ok: true as const, patch: reparties.patch } : { ok: false as const, message: reparties.refusal } } : {}),
  };
}

/** Le libellé de l'utilisateur que dit ce texte, sans les espaces qui l'entourent, ou son refus (#1026) : vide, ou sur plusieurs lignes. */
export function readUserLabel(text: string): { ok: true; label: string } | Refused {
  const label = text.trim();
  if (label === '') return { ok: false, message: 'Le libellé est vide.' };
  if (LINE_BREAK_OR_TAB.test(text)) return { ok: false, message: 'Un libellé tient sur une ligne : il ne porte ni retour à la ligne, ni tabulation.' };
  return { ok: true, label };
}

/**
 * Ce qu'un automatisme retient, ce qu'il pose et son nom, tels qu'ils s'enregistrent : à la création comme à la modification
 * (#1013), les mêmes refus — aucun critère, ou un libellé que `labelOperations` refuse —, et un nom vide n'en est pas un.
 */
export function readAutomationContent(selection: AutomationSelection, action: AutomationAction, name?: string): { ok: true; content: Pick<Automation, 'selection' | 'action' | 'name'> } | Refused {
  if (Object.keys(selection).length === 0) return { ok: false, message: 'Renseignez au moins un critère de recherche avant d’enregistrer.' };
  if (hasWordlessText(selection.labelPattern)) return { ok: false, message: WORDLESS_TEXT };
  const label = action.userLabel === undefined ? undefined : readUserLabel(action.userLabel);
  if (label && !label.ok) return label;
  return { ok: true, content: { selection, action: label ? { ...action, userLabel: label.label } : action, ...(name?.trim() ? { name: name.trim() } : {}) } };
}

/**
 * La recherche et les actions deviennent un automatisme, au premier rang (D23, D39), qui s'applique
 * aussitôt : son écriture, le nombre d'opérations qu'il reprend, et ce qui change sur chacune. Sans
 * critère de recherche : le message de l'écran. Il ne porte jamais de reprise (D24). Un libellé qu'il donne est refusé
 * comme celui de `labelOperations` (#1052).
 */
export function automationFromSearch(
  ledger: Ledger,
  selection: AutomationSelection,
  action: AutomationAction,
  name?: string,
): { ok: true; automation: Automation; touched: number; changes: AutomationDiff[]; ecriture: Ecriture } | Refused {
  const lu = readAutomationContent(selection, action, name);
  if (!lu.ok) return lu;
  const automation: Automation = { id: uuidv7(), ...lu.content, rank: topRank(ledger) };
  return { ok: true, automation, ...recordAutomation(ledger, automation) };
}

/** Enregistrer un automatisme, à son rang, puis rejouer les automatismes : ce qui change, et ce qui s'écrit. */
function recordAutomation(ledger: Ledger, automation: Automation): { touched: number; changes: AutomationDiff[]; ecriture: Ecriture } {
  const changes = previewAutomations(ledger, automation).filter((d) => d.changed);
  const patch = applyAutomations({ ...ledger, automations: [...ledger.automations, automation] });
  return { touched: changes.length, changes, ecriture: { automations: [automation], ...patch } };
}

/**
 * « Garder » un automatisme proposé (#537, point 7) : la proposition que `key` désigne s'enregistre telle
 * quelle, au dernier rang — tous les automatismes existants l'emportent sur elle —, puis les automatismes
 * se rejouent. Refusé quand elle ne se propose plus, ou qu'elle a des contradictions (point 8).
 */
export function keepAutomationProposal(
  ledger: Ledger,
  key: string,
): { ok: true; proposal: AutomationProposal; automation: Automation; touched: number; changes: AutomationDiff[]; ecriture: Ecriture } | Refused {
  const proposal = automationProposals(ledger).find((p) => p.key === key);
  if (!proposal) return { ok: false, message: 'Cet automatisme ne se propose plus.' };
  if (proposal.contradictions.length) return { ok: false, message: 'Des opérations classées à la main contredisent cet automatisme : il ne se garde pas tel quel, modifiez-le.' };
  const automation: Automation = { id: uuidv7(), selection: proposal.selection, action: proposal.action, rank: bottomRank(ledger) };
  return { ok: true, proposal, automation, ...recordAutomation(ledger, automation) };
}

/**
 * Retirer un automatisme (« × », #802) : les automatismes qui restent se rejouent, et une opération que plus aucun ne
 * classe revient à ce que sa source lui donne (D33). `changes` : les opérations qui changent, avant et après ; l'écriture
 * retire l'automatisme et les écrit d'un seul tenant, exactement telles (I10).
 */
export function removeAutomation(ledger: Ledger, id: Id): { ok: true; automation: Automation; changes: OperationReclassee[]; ecriture: Ecriture } | Refused {
  const automation = alive(ledger.automations).find((a) => a.id === id);
  if (!automation) return { ok: false, message: `Aucun automatisme n’a l’identifiant « ${id} ».` };
  const sans: Ledger = { ...ledger, automations: ledger.automations.filter((a) => a.id !== id) };
  return {
    ok: true,
    automation,
    changes: reclassements(previewAutomations(sans, undefined, ledger.automations)),
    ecriture: { ...applyAutomations(sans, ledger.automations), removedAutomations: [id] },
  };
}

/** Pourquoi aucun flux n'est offert aux cibles d'une reprise groupée, comme le panneau le dit ; vide : il n'en parle pas. */
export function bulkOccurrenceRefusalMessage(r: BulkOccurrenceRefusal | undefined): string {
  return r === 'mixed'
    ? 'aucun flux n’est offert, les opérations visées ne partagent pas un même compte et un même sens.'
    : r === 'noFree'
      ? 'aucun flux de ce compte et de ce sens n’a d’occurrence libre.'
      : '';
}

/** Pourquoi les cibles ne donnent aucun flux prévu, comme le panneau le dit ; vide : il n'en parle pas. */
export function flowTargetsRefusalMessage(r: FlowTargetsRefusal | undefined): string {
  return r === 'accountOrSign'
    ? 'les opérations concernées ne sont pas toutes du même compte et du même sens.'
    : r === 'transfers'
      ? 'les opérations concernées mêlent des virements vers des comptes d’accueil et d’autres opérations, ou des virements vers plusieurs comptes.'
      : r === 'pattern'
        ? 'aucun motif de libellé ne reconnaît toutes les opérations concernées.'
        : '';
}

// ── Le panneau du flux ────────────────────────────────────────────────────────────────────────

/** L'identifiant d'un flux montré, qui ne s'enregistre pas : l'enregistrement lui en donne un nouveau. */
export const FLOW_PREVIEW_ID = 'apercu-flux';

/**
 * Les corrections du panneau du flux, lues de la saisie (#457, point 6). `amount` et `windowDays`
 * absents : la valeur manque ou ne se lit pas ; `tolerance` : `'kept'`, celle que le cœur propose,
 * `'none'`, aucune, ou un pourcentage (`pct` absent : il ne se lit pas) ; `rhythm` nul : aucun ;
 * `months` : les mois cochés, lus d'un rythme « tous les 1 mois » seulement (#550) ; absents, ceux que le
 * cœur propose ; `parts` : présentes si une part a été touchée.
 */
export interface FlowPanelFields {
  name: string;
  amount?: Cents;
  variable: boolean;
  tolerance: 'kept' | 'none' | { pct?: number };
  labelPattern: string;
  windowDays?: number;
  rhythm: { interval: number; unit: PeriodUnit | '' } | null;
  months?: number[];
  parts?: OrderPartInput[];
}

/** Les champs du panneau à son ouverture : ceux du flux que le cœur propose. */
export function flowPanelDefaults(flow: ProposedFlow): FlowPanelFields {
  return {
    name: flow.name,
    amount: Math.abs(flow.amount),
    variable: !!flow.variable,
    tolerance: 'kept',
    labelPattern: flow.labelPattern ?? '',
    windowDays: flow.dateWindowDays,
    rhythm: 'unit' in flow.periodicity ? { interval: flow.periodicity.interval, unit: flow.periodicity.unit } : null,
    months: checkedMonths(flow.periodicity),
  };
}

/** Pourquoi un motif de libellé saisi, sans ses blancs de bord, ne s'enregistre pas ; vide sinon. */
function labelPatternRefusal(motif: string): string {
  if (!motif) return 'Indiquez le motif de libellé : c’est lui qui reconnaît les opérations du flux.';
  try {
    new RegExp(motif, 'i');
  } catch {
    return 'Motif de libellé invalide (expression régulière).';
  }
  return '';
}

/**
 * Le flux tel que le panneau le montre (points 5 et 6 de #457) : la proposition du cœur pour les
 * opérations désignées, avec les corrections saisies, ou le refus qui nomme ce qui ne va pas (D85).
 * `order` : le bloc de l'ordre permanent de #435, pour un virement vers un compte où le budget demande
 * un ordre (point 11) ; sans série qui le fonde, son montant et ses parts sont ceux de `correction`,
 * corrigés par son propre panneau, s'il y en a, et les champs ne comptent pas.
 */
export function readFlowPanel(
  ledger: Ledger,
  ids: Id[],
  today: ISODate,
  names: PartNames,
  input: { fields: FlowPanelFields; order?: boolean; correction?: { amount: Cents; allocation: AllocationLine[] } },
): { ok: true; flow: ProposedFlow } | Refused {
  const b = flowFromOperations(ledger, ids, today, FLOW_PREVIEW_ID);
  if (!b) return { ok: false, message: '' };
  if (input.order && !b.gap) {
    // Des champs, seul le motif de libellé compte ici (#874, point 4) : non touché, c'est celui proposé.
    const saisi = input.fields.labelPattern.trim();
    const touche = saisi !== (b.flow.labelPattern ?? '');
    if (touche) {
      const refus = labelPatternRefusal(saisi);
      if (refus) return { ok: false, message: refus };
    }
    let flow: ProposedFlow = b.flow;
    if (input.correction) {
      const suivi = flowFromOperations(ledger, ids, today, FLOW_PREVIEW_ID, input.correction.amount) ?? b;
      flow = withOrderAllocation(suivi.flow as PlannedFlow, input.correction.amount, input.correction.allocation);
    }
    return { ok: true, flow: touche ? { ...flow, labelPattern: saisi } : flow };
  }
  const f = input.fields;
  const m = f.amount;
  if (m === undefined || m <= 0) return { ok: false, message: 'Indiquez le montant du flux, en euros, plus grand que zéro.' };
  const n = f.name.trim();
  if (!n) return { ok: false, message: 'Indiquez le nom du flux.' };
  // Tant qu'aucune part n'est touchée, la ventilation suit le montant, comme le cœur la propose pour lui (#434, point 3).
  const suivi = !f.parts && m !== Math.abs(b.flow.amount) ? (flowFromOperations(ledger, ids, today, FLOW_PREVIEW_ID, m) ?? b) : b;
  let amountTolerance = f.tolerance === 'kept' ? b.flow.amountTolerance : undefined;
  if (typeof f.tolerance === 'object') {
    if (f.tolerance.pct === undefined || !(f.tolerance.pct > 0)) return { ok: false, message: 'Indiquez la tolérance du montant en pourcentage, plus grande que zéro.' };
    amountTolerance = { pct: f.tolerance.pct };
  }
  if (f.variable && !amountTolerance) return { ok: false, message: 'Un montant variable demande sa tolérance, en pourcentage.' };
  const mo = f.labelPattern.trim();
  const refusMotif = labelPatternRefusal(mo);
  if (refusMotif) return { ok: false, message: refusMotif };
  if (f.windowDays === undefined || !Number.isInteger(f.windowDays) || f.windowDays < 0) return { ok: false, message: 'Indiquez la fenêtre de dates en jours, un nombre entier.' };
  const anchorDate = b.flow.periodicity.anchorDate;
  let periodicity: ProposedFlow['periodicity'];
  if (f.rhythm === null) periodicity = { anchorDate };
  else {
    const k = f.rhythm.interval;
    if (!Number.isInteger(k) || k < 1 || !f.rhythm.unit) return { ok: false, message: 'Indiquez le rythme : tous les combien de jours, de semaines, de mois ou d’années.' };
    const r = withCheckedMonths(b.flow.periodicity, k, f.rhythm.unit, f.months);
    if (!r.ok) return r;
    periodicity = r.periodicity;
  }
  let flow: ProposedFlow = { ...suivi.flow, name: n, amount: (b.flow.amount < 0 ? -1 : 1) * m, labelPattern: mo, dateWindowDays: f.windowDays, periodicity };
  if (amountTolerance) flow.amountTolerance = amountTolerance;
  else delete flow.amountTolerance;
  if (f.variable) flow.variable = true;
  else delete flow.variable;
  if (f.parts) {
    const v = checkOrderCorrection(m, f.parts, names);
    if (!v.ok) return v;
    flow = withOrderAllocation(flow as PlannedFlow, m, v.allocation);
  }
  return { ok: true, flow };
}

/** Ce que le panneau dit de ses occurrences passées, pour un flux et les occurrences cochées (#457, points 7 et 8). */
export interface FlowPanelOccurrences {
  /** Les occurrences passées que le flux reconnaîtrait, de la plus récente à la plus ancienne. */
  occurrences: HistoryOccurrence[];
  /** Celles qui sont cochées, parmi elles : chacune reprendra une occurrence du flux. */
  checked: HistoryOccurrence[];
  /** Le jour où le flux commencera. */
  start?: ISODate;
  /** Les occurrences décochées plus anciennes que ce jour : elles ne seront pas reprises. */
  uncheckedBefore: number;
  /** Les opérations cochées qui ont leur propre ventilation, qu'elles gardent. */
  keepOwnAllocation: number;
  /** Pourquoi l'enregistrement est refusé : une opération cochée d'un mois que le flux ne porte pas (#550, point 5) ; vide sinon. */
  refusal: string;
}

/** Les occurrences passées du panneau, cochées `checkedIds` — par défaut, les opérations désignées seules. */
export function flowPanelOccurrences(ledger: Ledger, flow: ProposedFlow, designatedIds: Id[], checkedIds: Id[] = designatedIds): FlowPanelOccurrences {
  const occurrences = historyOccurrences(ledger, flow, designatedIds).reverse();
  const coches = new Set(checkedIds.filter((id) => occurrences.some((o) => o.operation.id === id)));
  const checked = occurrences.filter((o) => coches.has(o.operation.id));
  // Une opération d'un mois que le flux ne porte pas n'a pas d'occurrence : le début se lit sur les autres (#550).
  const reprises = checked.filter((o) => o.uncheckedMonth === undefined);
  const apercu = rhythmKnown(flow) ? recordFlowFromOperations(ledger, flow, reprises.map((o) => o.operation.id)) : undefined;
  const plusAncienne = reprises[reprises.length - 1];
  const start = apercu ? apercu.flow.periodicity.anchorDate : plusAncienne ? (plusAncienne.expectedDate ?? plusAncienne.operation.date) : flow.periodicity.anchorDate;
  const ventilees = new Set(liveSubOperations(ledger.subOperations).map((s) => s.operationId));
  return {
    occurrences,
    checked,
    start,
    uncheckedBefore: start ? occurrences.filter((o) => !coches.has(o.operation.id) && o.uncheckedMonth === undefined && (o.expectedDate ?? o.operation.date) < start).length : 0,
    keepOwnAllocation: checked.filter((o) => ventilees.has(o.operation.id)).length,
    refusal: uncheckedMonthRefusal(ledger, flow, [...coches]),
  };
}

/** Le bouton primaire du panneau : le flux et les reprises cochées, ensemble (#457, point 9), ou le message de l'écran. */
export function recordFlowPanel(ledger: Ledger, flow: ProposedFlow, checkedIds: Id[]): { ok: true; flow: PlannedFlow; ecriture: Ecriture } | Refused {
  if (!rhythmKnown(flow)) return { ok: false, message: 'Choisissez le rythme du flux avant de l’enregistrer.' };
  const mois = uncheckedMonthRefusal(ledger, flow, checkedIds);
  if (mois) return { ok: false, message: mois };
  const r = recordFlowFromOperations(ledger, { ...flow, id: uuidv7() }, checkedIds);
  if (!r) return { ok: false, message: 'Ce flux ne peut pas s’enregistrer avec ces occurrences.' };
  return { ok: true, flow: r.flow, ecriture: { plannedFlows: [r.flow], ...r.patch } };
}

// ── Ce que le motif d'un ordre prendrait aussi (#874) ─────────────────────────────────────────

/** Une autre opération déjà importée que le motif de l'ordre reconnaît, et ce qui lui arriverait. */
export interface AlsoRecognized {
  operation: Operation;
  /** L'ordre enregistré, un prochain import en ferait un virement vers son compte. */
  becomesTransfer: boolean;
  /** Sinon, pourquoi elle ne le devient pas ; `otherOrder` : un autre ordre la reconnaît aussi. */
  kept?: 'otherTransfer' | 'resumes' | 'locked' | 'otherOrder';
  /**
   * Avec `otherOrder`, quand cet autre ordre, enregistré depuis le dernier import, l'emporte : le compte
   * vers lequel l'import en ferait un virement. Elle ne reste alors pas comme elle est.
   */
  otherAccount?: { id: Id; name: string };
}

/** Ce que dit le panneau du motif d'un ordre avant de l'enregistrer. */
export interface OrderPatternReading {
  /** De la plus récente à la plus ancienne ; vide pour un flux qui n'est pas un ordre. */
  others: AlsoRecognized[];
  /** Le motif ne reconnaît plus une des opérations dont on fait l'ordre. */
  missesDesignated: boolean;
}

/**
 * #874, points 1, 2 et 6 : ce que le motif de l'ordre `flow`, fait des opérations `designatedIds` avec
 * les reprises `checkedIds`, reconnaît d'autre : les débits importés du compte principal, à toute date et
 * de tout montant (D11, D24), sauf les désignées, celles des « Occurrences passées » et les virements
 * déjà faits vers le compte de l'ordre. Ce qui leur arriverait n'est pas une seconde règle : l'ordre et
 * ses reprises s'écrivent sur une copie, puis les reconnaissances de l'import y passent
 * (`pairInternalTransfers`, `matchTirelireTransfers` ; aucun automatisme ne fait un virement). Rien ne
 * s'écrit (I10).
 */
export function orderPatternReading(ledger: Ledger, flow: ProposedFlow, designatedIds: Id[], checkedIds: Id[] = designatedIds): OrderPatternReading {
  const rien: OrderPatternReading = { others: [], missesDesignated: false };
  const uni = lectureUnie(ledger);
  const principal = alive(uni.accounts).find((a) => a.kind === 'principal');
  const vers = principal ? standingOrderTarget(flow as PlannedFlow, principal.id) : undefined;
  if (!principal || vers === undefined) return rien;
  const motif = readLabelPattern(flow.labelPattern);
  const reconnait = motif ? labelMatcher(motif) : () => false;
  const designees = new Set(designatedIds);
  const missesDesignated = !!motif && alive(uni.operations).some((o) => designees.has(o.id) && !reconnait(o));
  const montrees = new Set(historyOccurrences(ledger, flow, designatedIds).map((o) => o.operation.id));
  const autres = alive(uni.operations).filter(
    (o) => o.origin === 'imported' && o.accountId === principal.id && o.amount < 0 && !designees.has(o.id) && !montrees.has(o.id) && o.transferAccountId !== vers && reconnait(o),
  );
  if (!autres.length) return { others: [], missesDesignated };

  const ordre = { ...(flow as PlannedFlow), id: uuidv7() };
  const reprise = recordFlowFromOperations(ledger, ordre, checkedIds.filter((id) => montrees.has(id)));
  const enregistre = reprise ? applyPatchToLedger(ledger, reprise.patch) : ledger;
  let apres: Ledger = { ...enregistre, plannedFlows: [...enregistre.plannedFlows, reprise ? reprise.flow : ordre] };
  apres = applyPatchToLedger(apres, pairInternalTransfers(apres));
  apres = applyPatchToLedger(apres, matchTirelireTransfers(apres));
  const lues = new Map(lectureUnie(apres).operations.map((o) => [o.id, o]));

  const others = autres
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.label.localeCompare(b.label, 'fr')))
    .map((operation): AlsoRecognized => {
      const lue = lues.get(operation.id)?.transferAccountId;
      if (lue === vers) return { operation, becomesTransfer: true };
      if (lue && !operation.transferAccountId) return { operation, becomesTransfer: false, kept: 'otherOrder', otherAccount: { id: lue, name: uni.accounts.find((a) => a.id === lue)?.name ?? '?' } };
      const kept = operation.transferAccountId ? 'otherTransfer' : resumesSomething(operation) ? 'resumes' : isLocked(operation) ? 'locked' : 'otherOrder';
      return { operation, becomesTransfer: false, kept };
    });
  return { others, missesDesignated };
}

/** Ce qui arriverait à une opération que le motif reconnaît aussi, en une phrase ; `compte` : celui de l'ordre. */
export function alsoRecognizedSays(r: AlsoRecognized, compte: string): string {
  if (r.becomesTransfer) return `deviendrait un virement vers « ${compte} » à un prochain import`;
  if (r.otherAccount) return `deviendrait un virement vers « ${r.otherAccount.name} » à un prochain import, et non vers « ${compte} » : un autre ordre l’emporte`;
  const raison = {
    otherTransfer: 'elle est déjà un virement vers un autre compte',
    resumes: 'elle rapproche déjà autre chose',
    locked: 'elle est verrouillée',
    otherOrder: 'un autre ordre la reconnaît aussi',
  }[r.kept!];
  return `resterait comme elle est : ${raison}`;
}

// ── La Saisie ─────────────────────────────────────────────────────────────────────────────────

/** La liste de la Saisie : les opérations saisies, la plus récente d'abord. */
export function manualEntries(ledger: Ledger): Operation[] {
  return alive(ledger.operations)
    .filter((o) => o.origin === 'manual')
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

/** Ce que la Saisie règle d'une opération saisie : sa catégorie et sa tirelire. */
export interface EntryPart {
  /** Sa seule part ; absente si l'opération n'en a pas et se lit de l'autre ligne de son virement. */
  id?: Id;
  categoryId?: Id;
  tirelireId?: Id;
  /** L'autre ligne du virement en porte la répartition, entre plusieurs tirelires (#857) : celle-ci, en mots. */
  repartition?: string;
}

/**
 * La seule part d'une saisie, si elle n'en a qu'une : celle dont la Saisie règle la catégorie et la tirelire (#297).
 * Sur la ligne d'un virement dont l'autre porte la répartition, la tirelire est celle du virement (#857, point 7) —
 * sauf si `form`, ce que la Saisie s'apprête à enregistrer, défait ce virement.
 */
export function entryPart(ledger: Ledger, operationId: Id | undefined, form?: EntryTransferFields): EntryPart | undefined {
  if (!operationId) return undefined;
  const top = liveSubOperations(ledger.subOperations).filter((s) => s.operationId === operationId && !s.parentId);
  if (top.length > 1) return undefined;
  const seule = top[0];
  const lue = ledger.operations.some((o) => o.transferOperationId && (o.id === operationId || o.transferOperationId === operationId)) ? transferRepartitions(ledger).get(operationId) : undefined;
  if (!lue?.carrierId || lue.carrierId === operationId || (form && transferUndoneBy(ledger, operationId, form).length)) return seule;
  return {
    ...(seule ? { id: seule.id } : {}),
    ...(seule?.categoryId ? { categoryId: seule.categoryId } : {}),
    ...(lue.parts.length === 1 ? { tirelireId: lue.parts[0]!.tirelireId } : { repartition: lue.text }),
  };
}

/**
 * Ce qu'une saisie est, pour les deux listes qui la montrent — l'écran Saisie et l'écran Opérations
 * (#472, D88, D89) : une correction d'opération prévue, un lissage décidé, ou une saisie ordinaire.
 * Rien ne change dans les données : une correction est la saisie verrouillée qui désigne un flux et
 * la date d'une occurrence — ou l'autre côté d'un virement ainsi corrigé —, un lissage, la saisie
 * qu'une réponse vivante à un manque désigne. L'une et l'autre se décident au Plan.
 */
export type EntryReading =
  | {
      kind: 'correction';
      /** Le flux de l'opération prévue corrigée, et la date de son occurrence. */
      flowId: Id;
      flowName?: string;
      occurrenceDate: ISODate;
      /** Ce que la saisie en fait : son montant et sa date ; de montant nul, l'occurrence est masquée. */
      amount: Cents;
      date: ISODate;
      masked: boolean;
    }
  | {
      kind: 'smoothing';
      /** Le libellé que la saisie porte, « Lissage — … » : le besoin. */
      label: string;
      /** Ses parts, par date : chacune son montant et sa date. */
      parts: Array<{ amount: Cents; date: ISODate }>;
      total: Cents;
    }
  | { kind: 'entry' };

export function entryReading(ledger: Ledger, op: Operation): EntryReading {
  if (op.origin !== 'manual') return { kind: 'entry' };
  // Une correction est verrouillée (D22, D88) : une saisie qui rapproche une occurrence sans l'être —
  // celle de l'exemple, « rapprochée » — la reprend, et sa ligne le dit comme avant.
  const corrige = (o: Operation | undefined) => !!o && o.origin === 'manual' && o.state === 'locked' && !!o.plannedFlowId && !!o.plannedDate;
  const jumelle = !op.plannedFlowId && op.transferOperationId ? ledger.operations.find((o) => o.id === op.transferOperationId && !o.deletedAt) : undefined;
  const corrigee = corrige(op) ? op : op.state === 'locked' && jumelle?.transferOperationId === op.id && corrige(jumelle) ? jumelle : undefined;
  if (corrigee) {
    const flow = ledger.plannedFlows.find((f) => f.id === corrigee.plannedFlowId);
    return {
      kind: 'correction',
      flowId: corrigee.plannedFlowId!,
      ...(flow ? { flowName: flow.name } : {}),
      occurrenceDate: occurrenceDateOf(ledger, corrigee)!,
      amount: op.amount,
      date: op.date,
      masked: op.amount === 0,
    };
  }
  if (alive(ledger.shortfallAnswers).some((a) => a.operationId === op.id)) {
    const subs = liveSubOperations(ledger.subOperations).filter((s) => s.operationId === op.id);
    const parts = subs
      .filter((s) => !s.parentId)
      .map((s) => ({ amount: subOperationAmount(op, subs, s.id) ?? 0, date: s.date ?? op.date }))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    return { kind: 'smoothing', label: op.label, parts, total: parts.reduce((t, p) => t + p.amount, 0) };
  }
  return { kind: 'entry' };
}

export type EntryNature = 'expense' | 'income' | 'transfer';

/** Les champs de la Saisie, le montant lu en centimes, en positif (absent : il manque ou ne se lit pas). */
export interface EntryFields {
  accountId?: Id;
  date: ISODate;
  label: string;
  nature: EntryNature;
  amount?: Cents;
  categoryId?: Id;
  newCategory?: string;
  tirelireId?: Id;
  transferAccountId?: Id;
}

type EntryTransferFields = Pick<EntryFields, 'accountId' | 'nature' | 'transferAccountId'>;

/** Le montant qui dit le sens d'une saisie : le sien, ou, nul — elle masque une occurrence —, celui du flux qu'elle rapproche. */
function sensDe(ledger: Ledger, op: Operation): Cents {
  return op.amount || (ledger.plannedFlows.find((f) => f.id === op.plannedFlowId)?.amount ?? 0);
}

/** La nature d'une saisie, telle que la Saisie l'ouvre et que `saisir --saisie` la reprend. */
export function entryNature(ledger: Ledger, op: Operation): EntryNature {
  return op.transferAccountId ? 'transfer' : sensDe(ledger, op) < 0 ? 'expense' : 'income';
}

/** Le rapprochement qu'« Enregistrer » défera : le flux, la date de l'occurrence, et la phrase qui le dit. */
export interface EntryUnlink {
  flowId: Id;
  flowName?: string;
  occurrenceDate: ISODate;
  message: string;
}

/**
 * Ce que la saisie `editingId` ne rapprochera plus, enregistrée avec `form` (#866) : sa nature, son compte ou, pour
 * un virement, son compte de contrepartie changés, elle ne peut plus être ce que le flux attendait, et
 * l'occurrence redevient libre. Rien d'autre ne défait le rapprochement. `undefined` : elle n'en perd aucun.
 */
export function entryUnlinks(ledger: Ledger, editingId: Id | undefined, form: EntryTransferFields): EntryUnlink | undefined {
  const avant = editingId === undefined ? undefined : alive(ledger.operations).find((o) => o.id === editingId);
  if (!avant?.plannedFlowId || !avant.plannedDate) return undefined;
  const nature = entryNature(ledger, avant);
  if (form.accountId === avant.accountId && form.nature === nature && (nature !== 'transfer' || form.transferAccountId === avant.transferAccountId)) return undefined;
  const flowName = ledger.plannedFlows.find((f) => f.id === avant.plannedFlowId)?.name;
  const occurrenceDate = occurrenceDateOf(ledger, avant)!;
  return {
    flowId: avant.plannedFlowId,
    ...(flowName ? { flowName } : {}),
    occurrenceDate,
    message: `Enregistrée ainsi, cette saisie ne rapproche plus l’opération prévue « ${flowName ?? '?'} » du ${shortDate(occurrenceDate)}, qui redevient libre.`,
  };
}

/** Le sens d'une saisie : un virement qu'elle porte du côté où l'argent arrive, comme celui qui comble un compte clos (#12), garde le sien. */
function entrySign(ledger: Ledger, avant: Operation | undefined, form: EntryTransferFields): 1 | -1 {
  const arrive = form.nature === 'transfer' && !!avant && sensDe(ledger, avant) > 0 && avant.accountId === form.accountId && avant.transferAccountId === form.transferAccountId;
  return form.nature === 'income' || arrive ? 1 : -1;
}

/**
 * L'autre ligne du virement que la saisie `editingId` ne forme plus avec elle, sa nature ou l'un des comptes changés
 * (#857) : libérée, comme par `unpairTransfer`. Vide si la saisie n'est pas appariée, ou le reste. Un lien que l'autre
 * ligne est seule à porter compte aussi : désigner alors son compte ne le défait pas.
 */
function transferUndoneBy(ledger: Ledger, editingId: Id, form: EntryTransferFields): Operation[] {
  const avant = alive(ledger.operations).find((o) => o.id === editingId);
  if (!avant) return [];
  const libres = unpairTransfer(ledger, editingId).operations.filter((o) => o.id !== editingId);
  const vers = form.nature === 'transfer' ? form.transferAccountId : undefined;
  const memeContrepartie = vers === avant.transferAccountId || (!avant.transferAccountId && libres.every((o) => o.accountId === vers));
  return avant.accountId === form.accountId && memeContrepartie && avant.amount * entrySign(ledger, avant, form) >= 0 ? [] : libres;
}

/**
 * « Enregistrer » de la Saisie : l'opération saisie, verrouillée (D22), de signe selon sa nature, et sa
 * seule part, variable, qui garde son identifiant et ce qu'elle porte ; une saisie divisée garde ses
 * parts (#297). `editingId` : la saisie modifiée. Ce qui manque : le message de l'écran. `closedOn` : une
 * saisie neuve ne vise pas un compte clos à cette date (D56) — l'écran ne lui en offre pas —, refusée en
 * le disant.
 *
 * Donner, changer ou retirer la tirelire d'une ligne d'un virement apparié corrige la répartition du virement (#857,
 * point 7), que porte ensuite cette seule ligne ; sans y toucher, elle reste ce qu'elle est. Changer sa nature ou l'un
 * de ses comptes défait le virement des deux côtés. Refusé si une ventilation
 * venue d'une version plus récente changerait (D100).
 *
 * Une saisie modifiée reste ponctuelle, et garde l'occurrence qu'elle rapproche, sauf ce que dit `entryUnlinks` (#866).
 */
export function saveEntry(ledger: Ledger, form: EntryFields, editingId?: Id, closedOn?: ISODate): { ok: true; operation: Operation; ecriture: Ecriture } | Refused {
  const abs = form.amount;
  if (!form.accountId) return { ok: false, message: 'Choisissez le compte.' };
  const compte = ledger.accounts.find((a) => a.id === form.accountId && !a.deletedAt);
  if (closedOn !== undefined && editingId === undefined && (!compte || !activeAt(compte, closedOn)))
    return { ok: false, message: compte ? `Le compte « ${compte.name} » est clos : une saisie neuve ne vise pas un compte clos.` : 'Ce compte n’existe pas : choisissez un compte ouvert.' };
  if (!form.label.trim()) return { ok: false, message: 'Le libellé est obligatoire.' };
  if (abs === undefined || abs <= 0) return { ok: false, message: 'Montant invalide (en positif).' };
  if (form.nature === 'transfer' && !form.transferAccountId) return { ok: false, message: 'Choisissez le compte de contrepartie.' };
  const { category, created } = categoryNamed(ledger, form.newCategory, form.nature === 'income' ? 'income' : 'expense');
  const categoryId = category?.id ?? form.categoryId;
  const id = editingId ?? uuidv7();
  const avant = editingId === undefined ? undefined : ledger.operations.find((o) => o.id === editingId);
  const libres = editingId === undefined ? [] : transferUndoneBy(ledger, editingId, form);
  const operation: Operation = {
    id,
    accountId: form.accountId,
    origin: 'manual',
    date: form.date,
    label: form.label.trim(),
    normalizedLabel: normalizeLabel(form.label),
    amount: entrySign(ledger, avant, form) * abs,
    // Une saisie manuelle est de la vérité : elle naît verrouillée (D22).
    state: 'locked',
    ...(avant?.oneOff ? { oneOff: true } : {}),
    ...(avant?.plannedFlowId && avant.plannedDate && !entryUnlinks(ledger, editingId, form) ? { plannedFlowId: avant.plannedFlowId, plannedDate: avant.plannedDate } : {}),
    ...(form.nature === 'transfer' ? { transferAccountId: form.transferAccountId! } : {}),
    // Modifiée entre les mêmes comptes, elle reste appariée à l'autre ligne du virement (#857).
    ...(form.nature === 'transfer' && avant?.transferOperationId && avant.accountId === form.accountId && avant.transferAccountId === form.transferAccountId ? { transferOperationId: avant.transferOperationId } : {}),
  };
  const ecriture: Ecriture = { operations: [operation, ...libres], subOperations: [], ...(created ? { categories: [created] } : {}) };
  const top = liveSubOperations(ledger.subOperations).filter((s) => s.operationId === id && !s.parentId);
  const lue = entryPart(ledger, editingId);
  const inchangee = top.length > 1 || (form.tirelireId || '') === (lue?.tirelireId ?? '');
  const virement = editingId === undefined ? undefined : transferReader(applyPatchToLedger(ledger, { ...emptyPatch(), operations: ecriture.operations })).read(id);
  if (top.length <= 1) {
    // La seule part garde son identifiant, donc ce qu'elle contient, et redevient « le reste » (D27, #297 point 11).
    const existing = top[0];
    // Inchangée, la tirelire que porte cette ligne reste, même si l'autre porte la répartition : rien n'est tranché.
    const tirelireId = virement && inchangee ? existing?.tirelireId : form.tirelireId;
    const autre = virement && !inchangee && editingId !== undefined ? partsFromOtherSide(ledger)(editingId)?.filter((p) => p.tirelireId) : undefined;
    const replenishment = existing?.replenishment ?? (autre?.length === 1 ? autre[0]!.replenishment : undefined);
    ecriture.subOperations.push({
      id: existing?.id ?? uuidv7(),
      operationId: id,
      share: { kind: 'variable' },
      ...(categoryId ? { categoryId } : {}),
      ...(tirelireId ? { tirelireId } : {}),
      ...(replenishment ? { replenishment } : {}),
    });
  }
  if (virement && inchangee) {
    // Le verrou de la saisie ne fait pas prévaloir la répartition que l'autre ligne n'a pas cédée.
    if (avant && !isLocked(avant) && verrouQuiRenverse(virement.side, virement.other, new Set([id]))) operation.state = avant.state;
  } else if (virement) {
    const protegee = (subs: readonly SubOperation[]) => ventilationsProtegees(subs).size > 0;
    const siennes = virement.parts.get(id)!;
    const apres = [...new Map([...siennes, ...ecriture.subOperations].map((s) => [s.id, s])).values()];
    const seule = protegee(siennes) && !memeStructure(siennes, apres) ? undefined : uneSeuleRepartition(avecParts(virement, id, apres), form.tirelireId ? id : undefined, protegee);
    if (!seule) return { ok: false, message: MESSAGE_PROTEGEE };
    const ecrites = new Map([...ecriture.subOperations, ...seule.subOperations].map((s) => [s.id, s]));
    for (const x of seule.removed) ecrites.delete(x);
    ecriture.subOperations = [...ecrites.values()];
    ecriture.removedSubOperations = seule.removed;
    const autre = ledger.operations.find((o) => o.id === virement.other.operation.id)!;
    if (seule.verrouillees.includes(autre.id) && !isLocked(autre)) ecriture.operations.push(manualEdit(autre, {}));
  }
  return { ok: true, operation, ecriture };
}
