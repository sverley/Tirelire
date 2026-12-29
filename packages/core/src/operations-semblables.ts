/**
 * Les opérations semblables (#989, D99) : les opérations non traitées d'un même groupe du groupement des
 * séries (D95) se lisent réunies, le groupe propose son automatisme, et elles se classent d'un geste.
 * Les lectures n'écrivent rien (I10) et ne s'enregistrent pas : un groupe se recalcule (D89).
 */
import { alive, sourceCategoryText, type Automation, type AutomationSelection, type Cents, type Id, type ISODate, type Ledger, type Operation } from './model.js';
import { operationListOrder } from './alertes.js';
import { applyAutomations, applyBulkAction, bottomRank } from './automations.js';
import { counterpartGroups } from './flux-depuis-operations.js';
import { decidedCategories, partsByOperation, proposedSelection, type AutomationProposalOperation } from './automatismes-proposes.js';
import { lectureUnie } from './copies.js';
import { uuidv7 } from './ids.js';
import { applyPatchToLedger } from './matching.js';
import { classementsChanges, type OperationReclassee } from './reclassement.js';
import { selectionEnClair } from './selection-en-clair.js';
import { categoryTirelire, sourceCategoryProposal, writeEcriture, type Ecriture, type Refused } from './ecran-operations.js';
import type { LedgerStore } from './store.js';

/** L'automatisme qu'un groupe propose : sa sélection, et la même en clair. */
export interface GroupAutomation {
  selection: AutomationSelection;
  says: string;
}

/** Ce qui désigne un groupe, le nomme, et ce qu'il propose. */
export interface SimilarGroupIdentity {
  /** Ce qui le désigne pour le geste. */
  key: string;
  accountId: Id;
  sense: 'expense' | 'income';
  /** La contrepartie lue du groupe ; à défaut, son motif de paiement. */
  counterpart: string;
  /** `null` : le groupe n'en propose pas. */
  automation: GroupAutomation | null;
}

/** Des non traitées d'un groupe, dans l'ordre de la liste, leur nombre et leur total au centime. */
export interface SimilarOperations {
  operations: AutomationProposalOperation[];
  count: number;
  total: Cents;
}

/**
 * La catégorie la plus probable (#992, D99, D102), que rien n'écrit sans le geste de l'utilisateur (I10) : celle
 * que portent le plus d'opérations du groupe classées à la main (`classified`, `count` d'entre elles), à défaut
 * celle que nomme la banque (`bank`) ; avec la tirelire qu'elle propose (D32).
 */
export type ProposedCategory = { categoryId: Id; name: string; tirelireId?: Id } & ({ from: 'classified'; count: number } | { from: 'bank' });

/** `proposedCategory` : celle du groupe, `null` si rien ne se propose. */
export type SimilarGroup = SimilarGroupIdentity & SimilarOperations & { proposedCategory: ProposedCategory | null };

export type UntreatedEntry = ({ kind: 'group' } & SimilarGroup) | { kind: 'single'; operation: AutomationProposalOperation };

/** Les non traitées d'une opération : celles de son groupe, elle exceptée ; sans groupe, `group` est `null`. */
export type SimilarReading = SimilarOperations & { group: SimilarGroupIdentity | null };

interface Group {
  key: string;
  counterpart: string;
  accountId: Id;
  sense: 'expense' | 'income';
  /** Toutes les opérations vivantes du groupe, quel que soit leur état. */
  operations: Operation[];
}

const named = (o: Operation): AutomationProposalOperation => ({ operationId: o.id, date: o.date, label: o.label, amount: o.amount });

const some = (operations: Operation[]): SimilarOperations => ({ operations: operations.map(named), count: operations.length, total: operations.reduce((s, o) => s + o.amount, 0) });

function groupsOf(ledger: Ledger): Group[] {
  return counterpartGroups(ledger).map((g) => {
    const { accountId, amount } = g.operations[0]!;
    const sense = amount < 0 ? ('expense' as const) : ('income' as const);
    return { key: [accountId, sense, g.counterpart ?? '', g.payment ?? ''].join('|'), counterpart: g.counterpart ?? g.payment!, accountId, sense, operations: g.operations };
  });
}

/** Les opérations non traitées (D22), telles que la liste « Non traitées » les montre, dans son ordre. */
function untreated(ledger: Ledger): Operation[] {
  const comptent = new Set(lectureUnie(ledger).operations.map((o) => o.id));
  return alive(ledger.operations)
    .filter((o) => comptent.has(o.id) && o.state === 'untreated')
    .sort(operationListOrder);
}

/** L'automatisme que le groupe propose : celui d'un automatisme proposé (D99), dit en clair ; `null` s'il n'en propose pas. */
function automationOf(ledger: Ledger, group: Group): GroupAutomation | null {
  const selection = proposedSelection(lectureUnie(ledger), group.operations)?.selection;
  if (!selection) return null;
  const read = selectionEnClair(selection, ledger.accounts);
  // Un motif qui ne se dit pas en clair ne se propose pas.
  return read.regex ? null : { selection, says: read.text };
}

const identity = (ledger: Ledger, g: Group): SimilarGroupIdentity => ({ key: g.key, accountId: g.accountId, sense: g.sense, counterpart: g.counterpart, automation: automationOf(ledger, g) });

/** Les catégories proposées d'un grand livre (#992, points 1 et 2), pour qui en lit plusieurs. */
function categoryProposals(ledger: Ledger) {
  const allocated = partsByOperation(ledger);
  const uni = lectureUnie(ledger);
  const partsOf = uni === ledger ? allocated : partsByOperation(uni);
  const living = new Map(alive(ledger.categories).map((c) => [c.id, c]));
  const ids = new Set(living.keys());
  /** D'après les opérations du groupe classées à la main. */
  const classified = (g: Group): ProposedCategory | null => {
    const { leading } = decidedCategories(g.operations, partsOf, ids);
    if (!leading) return null;
    const [categoryId, { length: count }] = leading;
    const tirelireId = categoryTirelire(ledger, categoryId);
    return { categoryId, name: living.get(categoryId)!.name, ...(tirelireId ? { tirelireId } : {}), from: 'classified', count };
  };
  const bank = (o: Operation): ProposedCategory | null => {
    const p = sourceCategoryProposal(ledger, o, allocated);
    return p ? { ...p, from: 'bank' } : null;
  };
  return {
    /** Pour ses non traitées réunies : la banque, si toutes celles qu'elle classe nomment la même catégorie. */
    ofGroup(g: Group, todo: Operation[]): ProposedCategory | null {
      const fromClassified = classified(g);
      if (fromClassified) return fromClassified;
      const [first = null, ...others] = todo.filter(sourceCategoryText).map(bank);
      return others.every((p) => p?.categoryId === first?.categoryId) ? first : null;
    },
    ofOperation(o: Operation, g: Group | undefined): ProposedCategory | null {
      return allocated.has(o.id) ? null : ((g && classified(g)) ?? bank(o));
    },
  };
}

/** La catégorie proposée pour une opération vivante sans aucune ventilation (#992, point 3) ; `null` si rien ne se propose. */
export function readProposedCategory(ledger: Ledger, operationId: Id): ProposedCategory | null {
  const op = alive(ledger.operations).find((o) => o.id === operationId);
  return op ? categoryProposals(ledger).ofOperation(op, groupsOf(ledger).find((g) => g.operations.some((o) => o.id === operationId))) : null;
}

/**
 * Les opérations non traitées, chacune une fois, dans l'ordre de la liste « Non traitées » : un groupe qui
 * en a au moins deux se lit en une entrée, à la place de la première ; les autres se lisent seules.
 */
export function readSimilarGroups(ledger: Ledger): UntreatedEntry[] {
  const groups = new Map<Id, Group>();
  for (const g of groupsOf(ledger)) for (const o of g.operations) groups.set(o.id, g);
  const todo = untreated(ledger);
  const members = new Map<Group, Operation[]>();
  for (const o of todo) {
    const g = groups.get(o.id);
    if (g) members.set(g, [...(members.get(g) ?? []), o]);
  }
  const proposals = categoryProposals(ledger);
  return todo.flatMap((o): UntreatedEntry[] => {
    const g = groups.get(o.id);
    const its = g && members.get(g)!;
    if (!its || its.length < 2) return [{ kind: 'single', operation: named(o) }];
    return its[0] === o ? [{ kind: 'group', ...identity(ledger, g), ...some(its), proposedCategory: proposals.ofGroup(g, its) }] : [];
  });
}

/** Les non traitées semblables à une opération vivante, quel que soit son état ; refusé si elle est inconnue ou supprimée. */
export function readSimilarTo(ledger: Ledger, operationId: Id): ({ ok: true } & SimilarReading) | Refused {
  if (!alive(ledger.operations).some((o) => o.id === operationId)) return { ok: false, message: `Aucune opération vivante n’a l’identifiant ${operationId}.` };
  const g = groupsOf(ledger).find((x) => x.operations.some((o) => o.id === operationId));
  if (!g) return { ok: true, group: null, ...some([]) };
  const members = new Set(g.operations.map((o) => o.id));
  return { ok: true, group: identity(ledger, g), ...some(untreated(ledger).filter((o) => o.id !== operationId && members.has(o.id))) };
}

/** Ce que le geste demande. */
export interface GroupClassificationRequest {
  key: string;
  categoryId: Id;
  /** Les non traitées du groupe que l'utilisateur retire. */
  excluded?: readonly Id[];
  withAutomation: boolean;
}

/** Ce que le geste montre avant d'écrire, et ce qu'il écrit. */
export interface GroupClassification {
  ok: true;
  /** Les opérations qu'il classe, avant et après. */
  classified: OperationReclassee[];
  /** L'automatisme qu'il enregistre ; `null` sans lui. */
  automation: (GroupAutomation & { rule: Automation }) | null;
  /** Les autres opérations qui changent, les retirées comprises, avant et après. */
  others: OperationReclassee[];
  ecriture: Ecriture;
}

/**
 * Classer un groupe d'un geste (#989, point 4), sans rien écrire : les non traitées du groupe, moins les
 * retirées, reçoivent ce que l'action groupée leur écrirait avec cette catégorie et « Verrouiller » (D26,
 * D32). Avec l'automatisme, celui du groupe s'enregistre au dernier rang, classe sans verrouiller, et les
 * automatismes se rejouent. L'écriture porte tout, ou rien.
 */
export function classifySimilarGroup(ledger: Ledger, request: GroupClassificationRequest): GroupClassification | Refused {
  const refuse = (message: string): Refused => ({ ok: false, message });
  const group = groupsOf(ledger).find((g) => g.key === request.key);
  if (!group) return refuse('Ce groupe n’existe pas ou plus.');
  if (!alive(ledger.categories).some((c) => c.id === request.categoryId)) return refuse(`Aucune catégorie vivante n’a l’identifiant « ${request.categoryId} ».`);
  const members = new Set(group.operations.map((o) => o.id));
  const todo = untreated(ledger).filter((o) => members.has(o.id));
  const excluded = new Set(request.excluded ?? []);
  const stray = [...excluded].find((id) => !todo.some((o) => o.id === id));
  if (stray !== undefined) return refuse(`L’opération « ${stray} » n’est pas une opération non traitée de ce groupe : elle ne se retire pas.`);
  const automation = request.withAutomation ? automationOf(ledger, group) : null;
  if (request.withAutomation && !automation) return refuse('Ce groupe ne propose pas d’automatisme.');
  const targets = todo.filter((o) => !excluded.has(o.id)).map((o) => o.id);
  if (!automation && !targets.length) return refuse('Il ne reste aucune opération à classer.');

  let ecriture: Ecriture = applyBulkAction(ledger, targets, { categoryId: request.categoryId, state: 'lock' });
  let rule: Automation | undefined;
  if (automation) {
    rule = { id: uuidv7(), selection: automation.selection, action: { categoryId: request.categoryId, state: 'reconcile' }, rank: bottomRank(ledger) };
    const classed = applyPatchToLedger(ledger, ecriture);
    const replay = applyAutomations({ ...classed, automations: [...classed.automations, rule] });
    ecriture = suiteDe(ecriture, replay, rule);
  }
  const changes = classementsChanges(ledger, applyPatchToLedger(ledger, ecriture));
  const chosen = new Set(targets);
  return {
    ok: true,
    classified: changes.filter((c) => chosen.has(c.operationId)),
    automation: automation && rule ? { ...automation, rule } : null,
    others: changes.filter((c) => !chosen.has(c.operationId)),
    ecriture,
  };
}

/** Le classement du groupe, puis le rejeu des automatismes, en une écriture : la dernière version de chaque ligne. */
function suiteDe(first: Ecriture, then: Ecriture, rule: Automation): Ecriture {
  const last = <T extends { id: Id }>(a: T[], b: T[]) => [...new Map([...a, ...b].map((r) => [r.id, r])).values()];
  const removed = new Set([...(first.removedSubOperations ?? []), ...(then.removedSubOperations ?? [])]);
  // Une part que le rejeu repose n'est pas à retirer ; une part qu'il retire ne se pose pas.
  for (const s of then.subOperations) removed.delete(s.id);
  const posed = last(first.subOperations, then.subOperations).filter((s) => !removed.has(s.id));
  const protegees = [...new Set([...(first.protegees ?? []), ...(then.protegees ?? [])])];
  return {
    operations: last(first.operations, then.operations),
    subOperations: posed,
    removedSubOperations: [...removed],
    automations: [rule],
    ...(first.distinctPairs || then.distinctPairs ? { distinctPairs: last(first.distinctPairs ?? [], then.distinctPairs ?? []) } : {}),
    ...(protegees.length ? { protegees } : {}),
  };
}

/** Ce que le geste montre, sans les identifiants neufs qu'un nouveau calcul tire. */
const shown = (c: GroupClassification) => JSON.stringify([c.classified, c.others, c.automation && [c.automation.says, c.automation.rule.selection, c.automation.rule.action]]);

/**
 * Valider le geste montré : écrit exactement cela, en une écriture, ou rien si les données ont changé depuis
 * et qu'il ne ferait plus la même chose.
 */
export function validateGroupClassification(store: LedgerStore, request: GroupClassificationRequest, seen: GroupClassification): GroupClassification | Refused {
  const now = classifySimilarGroup(store.load(), request);
  if (!now.ok) return now;
  if (shown(now) !== shown(seen)) return { ok: false, message: 'Les données ont changé depuis la proposition : rien n’est écrit, faites une nouvelle proposition.' };
  writeEcriture(store, now.ecriture);
  return now;
}
