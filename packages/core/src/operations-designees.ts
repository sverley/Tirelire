/**
 * Des opérations désignées une à une, une seule comprise (#1023, D26) : ce qui peut se faire sur elles toutes,
 * l'automatisme qui les réunit, le geste qui leur applique une action en gardant ou non cet automatisme, et celui qui
 * leur donne un libellé (#1026). Les lectures n'écrivent rien (I10) ; le geste d'un groupe d'opérations semblables (#989, D99) est un cas de celui-ci.
 */
import { alive, bankLabelOf, isLocked, shownLabel, withUserLabel, type Automation, type AutomationAction, type AutomationSelection, type Cents, type Id, type ISODate, type Ledger, type Operation, type OperationState } from './model.js';
import { operationListOrder } from './alertes.js';
import { applyAutomations, applyBulkAction, bottomRank, labelGivers } from './automations.js';
import { gatheringSelection, type AutomationProposalOperation, type GatheringRefusal } from './automatismes-proposes.js';
import { lectureUnie } from './copies.js';
import { bulkOccurrenceRefusalMessage, bulkPreview, emptyEcriture, readUserLabel, removeOperations, writeEcriture, type BulkPreviewLine, type Ecriture, type Refused } from './ecran-operations.js';
import { validateShares } from './edit.js';
import { automationEffect } from './ecran-automatismes.js';
import { counterpartGroups } from './flux-depuis-operations.js';
import { uuidv7 } from './ids.js';
import { applyPatchToLedger, type Patch } from './matching.js';
import { distinctOperationsOf, sameOperationPairs, samePairReplacesProtected } from './paires.js';
import { direLaissees, MESSAGE_PROTEGEE, ventilationsProtegees } from './protection.js';
import { classementsChanges, type OperationReclassee } from './reclassement.js';
import { bulkOccurrencePlan, bulkOfferedFlows, canResumeOccurrence } from './reprise-occurrence.js';
import { selectionEnClair } from './selection-en-clair.js';
import type { LedgerStore } from './store.js';

/** Une opération nommée ; renommée, avec son libellé de la banque (#1026). */
export type NamedOperation = AutomationProposalOperation & { bankLabel?: string };

const named = (o: Operation): NamedOperation => ({ operationId: o.id, date: o.date, label: shownLabel(o), ...bankLabelOf(o), amount: o.amount });

/** Les opérations désignées, chacune une fois, ou le refus : aucune, ou une qui n'est pas vivante. */
function designated(ledger: Ledger, operationIds: readonly Id[]): { ok: true; operations: Operation[] } | Refused {
  const ids = [...new Set(operationIds)];
  if (!ids.length) return { ok: false, message: 'Aucune opération n’est désignée.' };
  const living = new Map(alive(ledger.operations).map((o) => [o.id, o]));
  const unknown = ids.find((id) => !living.has(id));
  if (unknown !== undefined) return { ok: false, message: `Aucune opération vivante n’a l’identifiant ${unknown}.` };
  return { ok: true, operations: ids.map((id) => living.get(id)!) };
}

// ── Ce qui peut se faire ──────────────────────────────────────────────────────────────────────

/** Un choix écarté : son code, combien des opérations désignées l'empêchent, et la phrase qui le dit. */
export interface ChoiceRefusal<C extends string> {
  offered: false;
  refusal: C;
  count: number;
  message: string;
}

/** Un choix, offert avec ce qu'il faut pour le faire, ou écarté avec sa raison ; `automatable` : il se garde en automatisme. */
export type OperationChoice<C extends string = never, D = unknown> = { automatable: boolean } & (({ offered: true } & D) | ChoiceRefusal<C>);

/** Une paire d'opérations qui sont peut-être la même, ou que l'utilisateur a dites différentes. */
export interface ChoicePair {
  /** Une opération désignée d'abord. */
  operations: [NamedOperation, NamedOperation];
  status: 'proposed' | 'distinct';
  /** La dire « la même », la dire « différente », ou ne plus la dire différente. */
  gestures: Array<'same' | 'different' | 'notDifferent'>;
  /** Pour la dire « la même », il faut dire laquelle garde son classement. */
  keepOne: boolean;
}

export interface OperationChoices {
  ok: true;
  operationIds: Id[];
  category: OperationChoice<'protected'>;
  tirelire: OperationChoice<'protected' | 'noTirelire'>;
  allocation: OperationChoice<'protected'>;
  oneOff: OperationChoice;
  unlock: OperationChoice<'notLocked'>;
  /** `resumedBy` : les opérations dont le rapprochement est à défaire d'abord. */
  remove: OperationChoice<never, { resumedBy: NamedOperation[] }>;
  transfer: OperationChoice<'noOtherAccount', { accounts: Array<{ accountId: Id; name: string }> }>;
  occurrence: OperationChoice<'noFlow' | 'notConcerned' | 'mixed' | 'noFree', { flows: Array<{ flowId: Id; name: string }> }>;
  samePair: OperationChoice<'tooMany' | 'noPair', { pairs: ChoicePair[] }>;
  /** Renommer (#1026) : par `labelOperations`, ou avec le reste d'une action (#1052). */
  label: OperationChoice<'manualEntry'>;
}

/** « l'opération désignée », « les 3 opérations désignées », « 2 des 3 opérations désignées ». */
const among = (n: number, total: number) => (total === 1 ? 'l’opération désignée' : n === total ? `les ${total} opérations désignées` : `${n} des ${total} opérations désignées`);
const sentence = (s: string) => s[0]!.toUpperCase() + s.slice(1);

type Refuse = <C extends string>(refusal: C, count: number, message: string) => ChoiceRefusal<C>;
const refuse: Refuse = (refusal, count, message) => ({ offered: false, refusal, count, message });

/** Une saisie n'a que son libellé, qui se modifie où elle se saisit (#1026) : ce qui empêche de renommer ces opérations. */
function manualEntryRefusal(operations: Operation[]): ChoiceRefusal<'manualEntry'> | undefined {
  const n = operations.filter((o) => o.origin !== 'imported').length;
  return n ? refuse('manualEntry', n, `Le libellé d’une saisie se modifie à l’écran Saisie manuelle : ${among(n, operations.length)} en ${n > 1 ? 'sont' : 'est une'}.`) : undefined;
}

/** Ce qui peut se faire sur toutes les opérations désignées (#1023, point 1) ; refusé si aucune ne l'est, ou si l'une n'est pas vivante. */
export function readOperationChoices(ledger: Ledger, operationIds: readonly Id[]): OperationChoices | Refused {
  const d = designated(ledger, operationIds);
  if (!d.ok) return d;
  const { operations } = d;
  const ids = operations.map((o) => o.id);
  const total = ids.length;

  const protegees = ventilationsProtegees(ledger.subOperations);
  const nProtected = ids.filter((id) => protegees.has(id)).length;
  const protectedRefusal = nProtected ? refuse('protected', nProtected, `${MESSAGE_PROTEGEE} Ce qui l’empêche : ${among(nProtected, total)}.`) : undefined;
  const classing = protectedRefusal ?? { offered: true as const };
  const noTirelire = alive(ledger.tirelires).length ? undefined : refuse('noTirelire', total, `Le fichier n’a aucune tirelire : ${among(total, total)} ne ${total > 1 ? 'peuvent' : 'peut'} en recevoir aucune.`);

  const nUnlocked = operations.filter((o) => !isLocked(o)).length;
  const own = new Set(operations.map((o) => o.accountId));
  const accounts = alive(ledger.accounts).filter((a) => !own.has(a.id));

  return {
    ok: true,
    operationIds: ids,
    category: { automatable: true, ...classing },
    tirelire: { automatable: true, ...(protectedRefusal ?? noTirelire ?? { offered: true }) },
    allocation: { automatable: true, ...classing },
    oneOff: { automatable: true, offered: true },
    unlock: { automatable: false, ...(nUnlocked ? refuse('notLocked', nUnlocked, `Seule une opération verrouillée se déverrouille : ${among(nUnlocked, total)} ne ${nUnlocked > 1 ? 'le sont' : 'l’est'} pas.`) : { offered: true }) },
    remove: { automatable: false, offered: true, resumedBy: removeOperations(ledger, ids, false).blockers.map(named) },
    transfer: {
      automatable: false,
      ...(accounts.length
        ? { offered: true, accounts: accounts.map((a) => ({ accountId: a.id, name: a.name })) }
        : refuse('noOtherAccount', total, `Le fichier n’a aucun autre compte que ${total === 1 ? 'celui de l’opération désignée' : `ceux des ${total} opérations désignées`}.`)),
    },
    occurrence: { automatable: false, ...occurrenceChoice(ledger, ids) },
    samePair: { automatable: false, ...pairChoice(ledger, operations) },
    label: { automatable: true, ...(manualEntryRefusal(operations) ?? { offered: true }) },
  };
}

function occurrenceChoice(ledger: Ledger, ids: Id[]) {
  const total = ids.length;
  if (!alive(ledger.plannedFlows).length) return refuse('noFlow', total, `Le fichier n’a aucun flux prévu dont rapprocher ${among(total, total)}.`);
  const counted = new Map(lectureUnie(ledger).operations.map((o) => [o.id, o]));
  const cannot = ids.filter((id) => !counted.has(id) || !canResumeOccurrence(counted.get(id)!)).length;
  if (cannot) return refuse('notConcerned', cannot, `Seule une opération importée qui n’en rapproche aucune autre se rapproche d’une opération prévue : ${among(cannot, total)} ne ${cannot > 1 ? 'le peuvent' : 'le peut'} pas.`);
  const { flows, refusal } = bulkOfferedFlows(ledger, ids);
  // Un flux dont aucune opération désignée ne prendrait d'occurrence serait refusé par le geste.
  const taken = flows.filter((f) => bulkOccurrencePlan(ledger, ids, f.id).some((o) => o.occurrence));
  if (taken.length) return { offered: true as const, flows: taken.map((f) => ({ flowId: f.id, name: f.name })) };
  const why = refusal === 'mixed' ? 'mixed' : 'noFree';
  return refuse(why, total, `${sentence(among(total, total))} : ${bulkOccurrenceRefusalMessage(why)}`);
}

function pairChoice(ledger: Ledger, operations: Operation[]) {
  const total = operations.length;
  if (total > 2) return refuse('tooMany', total, `« Même opération » se dit d’une opération ou de deux : ${total} sont désignées.`);
  const [a, b] = operations as [Operation, Operation?];
  const living = new Map(alive(ledger.operations).map((o) => [o.id, o]));
  const both = (other: Id): ChoicePair['operations'] => [named(a), named(living.get(other)!)];
  const proposed = sameOperationPairs(ledger).flatMap((p): ChoicePair[] => {
    const other = p.firstId === a.id ? p.secondId : p.secondId === a.id ? p.firstId : undefined;
    if (other === undefined || (b && other !== b.id)) return [];
    // L'accord qui remplacerait une ventilation d'une version plus récente est refusé (D100) : il ne s'offre pas.
    const same = !samePairReplacesProtected(ledger, p);
    return [{ operations: both(other), status: 'proposed', gestures: same ? ['same', 'different'] : ['different'], keepOne: same && p.choice }];
  });
  const said = b
    ? alive(ledger.distinctPairs ?? []).some((p) => (p.firstOperationId === a.id && p.secondOperationId === b.id) || (p.firstOperationId === b.id && p.secondOperationId === a.id))
      ? [b.id]
      : []
    : distinctOperationsOf(ledger, a.id).map((x) => x.operation.id);
  const pairs = [...proposed, ...said.map((id): ChoicePair => ({ operations: both(id), status: 'distinct', gestures: ['notDifferent'], keepOne: false }))];
  if (pairs.length) return { offered: true as const, pairs };
  return refuse('noPair', total, b ? 'Les 2 opérations désignées ne sont ni proposées comme la même, ni dites différentes.' : 'L’opération désignée n’est d’aucune paire proposée ni dite différente.');
}

// ── L'automatisme qui les réunit ──────────────────────────────────────────────────────────────

/** Un automatisme qui se propose : sa sélection, et la même en clair. */
export interface GroupAutomation {
  selection: AutomationSelection;
  says: string;
}

type Gathered = { ok: true; automation: GroupAutomation; selected: Operation[] } | { ok: false; refusal: GatheringRefusal | 'notPlain' };

/** L'automatisme qui retient chacune des opérations de `groups`, dit en clair ; `uni` : le grand livre uni (#577). */
export function gatheringAutomation(uni: Ledger, groups: Operation[][]): Gathered {
  const g = gatheringSelection(uni, groups);
  if (!('selection' in g)) return { ok: false, refusal: g.refusal };
  const read = selectionEnClair(g.selection, uni.accounts);
  // Un motif qui ne se dit pas en clair ne se propose pas.
  return read.regex ? { ok: false, refusal: 'notPlain' } : { ok: true, automation: { selection: g.selection, says: read.text }, selected: g.selected };
}

/** Pourquoi aucun automatisme ne réunit les opérations désignées. */
const NOT_GATHERED: Record<GatheringRefusal | 'notPlain', string> = {
  noPattern: 'Aucun automatisme ne se propose pour ces opérations : rien, dans le libellé de l’une d’elles, ne la distingue des autres.',
  tooManyTexts: 'Aucun automatisme ne se propose pour ces opérations : il faudrait plus de cinq textes pour reconnaître leurs libellés.',
  notPlain: 'Aucun automatisme ne se propose pour ces opérations : ce qui reconnaît leurs libellés ne se dit pas sans expression régulière.',
  established: 'Aucun automatisme ne se propose pour ces opérations : il retiendrait une opération qui en rapproche une autre, ou un virement interne.',
};

/** Une opération que l'automatisme retient, avec son état. */
export interface SelectedOperation extends NamedOperation {
  state: OperationState;
}

/**
 * `retained` : les opérations présentes que l'automatisme retient, les désignées comprises ; `others` : les mêmes sans elles.
 * `automation` nul : aucun ne réunit les opérations, `refusal` et `message` disent pourquoi.
 */
export type GatheringReading =
  | { ok: true; operationIds: Id[]; automation: GroupAutomation; others: SelectedOperation[]; count: number; retained: SelectedOperation[] }
  | { ok: true; operationIds: Id[]; automation: null; refusal: GatheringRefusal | 'notPlain'; message: string };

/**
 * L'automatisme qui réunit les opérations désignées et leurs semblables, quel que soit leur état (#1023, point 2),
 * et les opérations qu'il retient, dans l'ordre de la liste. Pour des opérations d'un même groupe, c'est
 * celui que le groupe propose (#989).
 */
export function readGatheringAutomation(ledger: Ledger, operationIds: readonly Id[]): GatheringReading | Refused {
  const d = designated(ledger, operationIds);
  if (!d.ok) return d;
  const ids = d.operations.map((o) => o.id);
  const chosen = new Set(ids);
  const uni = lectureUnie(ledger);
  const groups = counterpartGroups(ledger).flatMap((g) => (g.operations.some((o) => chosen.has(o.id)) ? [g.operations] : []));
  const grouped = new Set(groups.flatMap((g) => g.map((o) => o.id)));
  // Sans groupe, elle en fait un à elle seule ; l'ordre est celui du grand livre, non celui où elles sont désignées.
  for (const o of [...alive(uni.operations), ...alive(ledger.operations)]) if (chosen.has(o.id) && !grouped.has(o.id)) {
    grouped.add(o.id);
    groups.push([o]);
  }
  const g = gatheringAutomation(uni, groups);
  if (!g.ok) return { ok: true, operationIds: ids, automation: null, refusal: g.refusal, message: NOT_GATHERED[g.refusal] };
  const retained = [...g.selected].sort(operationListOrder).map((o) => ({ ...named(o), state: o.state }));
  const others = retained.filter((o) => !chosen.has(o.operationId));
  return { ok: true, operationIds: ids, automation: g.automation, others, count: others.length, retained };
}

// ── Appliquer, et garder ──────────────────────────────────────────────────────────────────────

/** Ce que montre et écrit une action appliquée à des opérations, avec ou sans l'automatisme qui la garde. */
export interface AppliedAction {
  /** Les opérations visées qui changent, avant et après. */
  classified: OperationReclassee[];
  /** L'automatisme enregistré ; `null` sans lui. */
  automation: (GroupAutomation & { rule: Automation }) | null;
  /** Les autres opérations qui changent, avant et après. */
  others: OperationReclassee[];
  ecriture: Ecriture;
}

/** L'action classe-t-elle : une catégorie, une tirelire, une ventilation ou la marque ponctuelle ? Un libellé et un état, non (D22). */
const classes = (a: AutomationAction) => !!a.categoryId || !!a.tirelireId || !!a.allocation || a.oneOff !== undefined;

/** L'action d'un automatisme : ce que l'action du geste donne, sans verrouiller (D22, D23) ; il ne pose pas d'état s'il ne fait que nommer (#1052). */
function keptAction({ state: _state, ...given }: AutomationAction): AutomationAction {
  return { ...given, state: classes(given) ? 'reconcile' : 'none' };
}

/**
 * L'action groupée (D26) sur les opérations visées, puis, avec un automatisme, celui-ci au dernier rang et le rejeu de
 * tous (D23, D99) : ce qui change, et une seule écriture. N'écrit rien, et ne vérifie pas la demande.
 */
export function actAndKeep(ledger: Ledger, targets: Id[], action: AutomationAction, automation: GroupAutomation | null): AppliedAction {
  let ecriture: Ecriture = applyBulkAction(ledger, targets, action);
  let rule: Automation | undefined;
  if (automation) {
    rule = { id: uuidv7(), selection: automation.selection, action: keptAction(action), rank: bottomRank(ledger) };
    const classed = applyPatchToLedger(ledger, ecriture);
    ecriture = thenReplay(ledger, ecriture, applyAutomations({ ...classed, automations: [...classed.automations, rule] }), rule);
  }
  const changes = classementsChanges(ledger, applyPatchToLedger(ledger, ecriture));
  const chosen = new Set(targets);
  return {
    classified: changes.filter((c) => chosen.has(c.operationId)),
    automation: automation && rule ? { ...automation, rule } : null,
    others: changes.filter((c) => !chosen.has(c.operationId)),
    ecriture,
  };
}

/** L'action, puis le rejeu des automatismes, en une écriture : la dernière version de chaque ligne. */
function thenReplay(ledger: Ledger, first: Ecriture, then: Ecriture, rule: Automation): Ecriture {
  const last = <T extends { id: Id }>(a: T[], b: T[]) => [...new Map([...a, ...b].map((r) => [r.id, r])).values()];
  const removed = new Set([...(first.removedSubOperations ?? []), ...(then.removedSubOperations ?? [])]);
  // Une part que le rejeu repose n'est pas à retirer ; une part qu'il retire ne se pose pas.
  for (const s of then.subOperations) removed.delete(s.id);
  const posed = last(first.subOperations, then.subOperations).filter((s) => !removed.has(s.id));
  const written = new Set(ledger.subOperations.map((s) => s.id));
  const protegees = [...new Set([...(first.protegees ?? []), ...(then.protegees ?? [])])];
  return {
    operations: last(first.operations, then.operations),
    subOperations: posed,
    // Une part que l'action posait et que le rejeu retire n'a jamais été écrite.
    removedSubOperations: [...removed].filter((id) => written.has(id)),
    automations: [rule],
    ...(first.distinctPairs || then.distinctPairs ? { distinctPairs: last(first.distinctPairs ?? [], then.distinctPairs ?? []) } : {}),
    ...(protegees.length ? { protegees } : {}),
  };
}

/** Ce qu'une action montre, sans les identifiants neufs qu'un nouveau calcul tire. */
export const shownAction = (a: AppliedAction & { preview?: BulkPreviewLine[] }): string =>
  JSON.stringify([a.classified, a.others, a.automation && [a.automation.says, a.automation.rule.selection, a.automation.rule.action], a.preview]);

/** Le refus d'une validation dont la proposition ne ferait plus la même chose. */
export const PROPOSAL_CHANGED: Refused = { ok: false, message: 'Les données ont changé depuis la proposition : rien n’est écrit, faites une nouvelle proposition.' };

/** Ce que le geste demande (#1023, point 3) ; sans `state`, l'action verrouille (D26). */
export interface OperationsActionRequest {
  operationIds: readonly Id[];
  action: AutomationAction;
  withAutomation: boolean;
}

/** Ce que le geste montre avant d'écrire, et ce qu'il écrit. */
export interface OperationsAction extends AppliedAction {
  ok: true;
  /** L'automatisme enregistré, et ce qu'il pose, en mots (`effect`). */
  automation: (NonNullable<AppliedAction['automation']> & { effect: string }) | null;
  targets: Id[];
  action: AutomationAction;
  /** L'aperçu de l'action groupée (D26) sur les opérations désignées. */
  preview: BulkPreviewLine[];
}

/** Pourquoi l'action ne se demande pas : une désignation inconnue, ou une ventilation mal formée ; vide si elle se demande. */
function actionProblem(ledger: Ledger, operations: Operation[], action: AutomationAction): string {
  const { allocation, categoryId, tirelireId } = action;
  if (allocation && (categoryId || tirelireId)) return 'Une ventilation se donne à la place d’une catégorie et d’une tirelire, non avec elles.';
  if (allocation && !allocation.length) return 'La ventilation donnée n’a aucune part.';
  const categories = new Set(alive(ledger.categories).map((c) => c.id));
  const tirelires = new Set(alive(ledger.tirelires).map((t) => t.id));
  for (const l of allocation ?? [action]) {
    if (l.categoryId && !categories.has(l.categoryId)) return `Aucune catégorie vivante n’a l’identifiant « ${l.categoryId} ».`;
    if (l.tirelireId && !tirelires.has(l.tirelireId)) return `Aucune tirelire vivante n’a l’identifiant « ${l.tirelireId} ».`;
  }
  if (allocation)
    for (const o of operations) {
      try {
        validateShares(o.amount, allocation);
      } catch (err) {
        return `« ${shownLabel(o)} » du ${o.date} : ${(err as Error).message}`;
      }
    }
  return '';
}

/** L'action, son libellé tel qu'il s'enregistre, ou le refus de `labelOperations` : une saisie parmi les opérations, un libellé qui n'en est pas un (#1052). */
function withReadLabel(operations: Operation[], action: AutomationAction): { ok: true; action: AutomationAction } | Refused {
  if (action.userLabel === undefined) return { ok: true, action };
  const manual = manualEntryRefusal(operations);
  if (manual) return { ok: false, message: manual.message };
  const read = readUserLabel(action.userLabel);
  return read.ok ? { ok: true, action: { ...action, userLabel: read.label } } : read;
}

const NOTHING_CHANGES = 'Cette action ne changerait rien.';

/**
 * L'action groupée (D26) sur les opérations visées, sans rien écrire : ce qu'elle écrit (`applyBulkAction`), et l'action telle
 * qu'elle s'applique. Refusé, si elle donne un libellé (#1052) : ce que `labelOperations` refuse, et une action qui ne donne que
 * lui quand ni un libellé ni un état ne changerait.
 */
export function bulkActionOn(ledger: Ledger, targets: Id[], given: AutomationAction): { ok: true; action: AutomationAction; patch: Patch } | Refused {
  const chosen = new Set(targets);
  const read = withReadLabel(alive(ledger.operations).filter((o) => chosen.has(o.id)), given);
  if (!read.ok) return read;
  const { action } = read;
  const patch = applyBulkAction(ledger, targets, action);
  if (targets.length && action.userLabel !== undefined && !classes(action) && !classementsChanges(ledger, applyPatchToLedger(ledger, patch)).length)
    return { ok: false, message: direLaissees(patch.protegees?.length ?? 0) || NOTHING_CHANGES };
  return { ok: true, action, patch };
}

/**
 * Appliquer une action aux opérations désignées, sans rien écrire (#1023, point 3) : ce que l'action groupée leur
 * écrit (D26) et, avec l'automatisme qui les réunit, celui-ci au dernier rang, qui classe sans verrouiller, puis le
 * rejeu. Un choix qui ne vaut pas pour chacune d'elles est refusé avec sa raison : rien ne s'applique à une partie.
 */
export function applyToOperations(ledger: Ledger, request: OperationsActionRequest): OperationsAction | Refused {
  const refuse = (message: string): Refused => ({ ok: false, message });
  const d = designated(ledger, request.operationIds);
  if (!d.ok) return d;
  const { action } = request;
  const targets = d.operations.map((o) => o.id);
  const problem = actionProblem(ledger, d.operations, action);
  if (problem) return refuse(problem);
  const choices = readOperationChoices(ledger, targets);
  if (!choices.ok) return choices;
  const wanted = [action.categoryId && choices.category, action.tirelireId && choices.tirelire, action.allocation && choices.allocation, action.state === 'unlock' && choices.unlock];
  for (const c of wanted) if (c && !c.offered) return refuse(c.message);
  const read = withReadLabel(d.operations, action);
  if (!read.ok) return read;

  let automation: GroupAutomation | null = null;
  if (request.withAutomation) {
    if (action.state === 'unlock') return refuse('Déverrouiller ne se garde pas en automatisme.');
    if (!classes(action) && action.userLabel === undefined) return refuse('Cette action ne classe rien : elle ne se garde pas en automatisme.');
    const g = readGatheringAutomation(ledger, targets);
    if (!g.ok) return g;
    if (!g.automation) return refuse(g.message);
    automation = g.automation;
  }
  const done = actAndKeep(ledger, targets, read.action, automation);
  if (!automation && !done.classified.length && !done.others.length) return refuse(direLaissees(done.ecriture.protegees?.length ?? 0) || NOTHING_CHANGES);
  const chosen = new Set(targets);
  // Avec l'automatisme, les autres lignes que le rejeu change sont dans `others`.
  const preview = bulkPreview(ledger, targets, read.action, done.ecriture).filter((l) => !automation || chosen.has(l.operationId));
  return { ok: true, targets, action: read.action, preview, ...done, automation: done.automation && { ...done.automation, effect: automationEffect(ledger, done.automation.rule.action) } };
}

/** Valider le geste montré : écrit exactement cela, en une écriture, ou rien si les données ont changé et qu'il ne ferait plus la même chose. */
export function validateOperationsAction(store: LedgerStore, request: OperationsActionRequest, seen: OperationsAction): OperationsAction | Refused {
  const now = applyToOperations(store.load(), request);
  if (!now.ok) return now;
  if (shownAction(now) !== shownAction(seen)) return PROPOSAL_CHANGED;
  writeEcriture(store, now.ecriture);
  return now;
}

// ── Le libellé de l'utilisateur (#1026) ───────────────────────────────────────────────────────

export interface LabelRequest {
  operationIds: Id[];
  /** Le libellé à donner à chacune ; `null` : leur retirer celui de l'utilisateur. */
  label: string | null;
}

/** Une opération désignée : son libellé de la banque, et son libellé montré, avant et après. */
export interface LabelLine {
  operationId: Id;
  date: ISODate;
  amount: Cents;
  bankLabel: string;
  before: string;
  after: string;
  /** Faux : elle reste telle quelle. */
  changes: boolean;
}

export interface LabelChange {
  ok: true;
  /** Le libellé donné, sans les espaces qui l'entourent ; `null`, retiré. */
  label: string | null;
  /** Les opérations désignées, dans l'ordre de la liste. */
  operations: LabelLine[];
  /** Le nombre de celles qui changent. */
  count: number;
  /** Ce qui se dit de celles qui restent telles quelles, et, au retrait, de celles qu'un automatisme renommera (#1052) ; vide sinon. */
  message: string;
  ecriture: Ecriture;
}

/** Retirer son libellé à une opération qu'un automatisme nomme ne dure que jusqu'au prochain passage : lequel, et pour combien (#1052). */
function givenAgain(ledger: Ledger, operations: Operation[]): string[] {
  const giver = labelGivers(ledger);
  const byGiver = new Map<Automation, number>();
  for (const o of operations) {
    const a = giver(o);
    if (a && a.action.userLabel !== o.label) byGiver.set(a, (byGiver.get(a) ?? 0) + 1);
  }
  return [...byGiver].map(([a, n]) => `L’automatisme « ${a.name || selectionEnClair(a.selection, ledger.accounts).text} » redonnera son libellé, « ${a.action.userLabel} », à ${among(n, operations.length)} au prochain passage.`);
}

/**
 * Donner ce libellé aux opérations importées désignées, ou leur retirer le leur, sans rien écrire (I10). Le libellé de la
 * banque ne change pas, et le donner revient à retirer celui de l'utilisateur ; l'état reste ce qu'il est (D22), et les
 * automatismes ne se rejouent pas. Refusé : une saisie, un libellé vide ou de plusieurs lignes, rien à changer.
 */
export function labelOperations(ledger: Ledger, request: LabelRequest): LabelChange | Refused {
  const no = (message: string): Refused => ({ ok: false, message });
  const d = designated(ledger, request.operationIds);
  if (!d.ok) return d;
  const manual = manualEntryRefusal(d.operations);
  if (manual) return no(manual.message);
  const read = request.label === null ? null : readUserLabel(request.label);
  if (read && !read.ok) return read;
  const label = read?.label ?? null;

  const chosen = new Set(d.operations.map((o) => o.id));
  const pairs = ledger.operations.filter((o) => chosen.has(o.id)).sort(operationListOrder).map((before) => ({ before, after: withUserLabel(before, label) }));
  const changed = pairs.filter((p) => p.before.userLabel !== p.after.userLabel);
  const [total, kept] = [pairs.length, pairs.length - changed.length];
  const many = kept > 1;
  const why = label === null ? `${many ? 'n’ont' : 'n’a'} pas de libellé à retirer` : `${many ? 'portent' : 'porte'} déjà ce libellé`;
  const same = kept ? `${sentence(among(kept, total))} ${why}.` : '';
  if (!changed.length) return no(same);
  const message = [same, ...(label === null ? givenAgain(ledger, d.operations) : [])].filter(Boolean).join(' ');
  return {
    ok: true,
    label,
    operations: pairs.map(({ before, after }) => ({
      operationId: before.id,
      date: before.date,
      amount: before.amount,
      bankLabel: before.label,
      before: shownLabel(before),
      after: shownLabel(after),
      changes: before.userLabel !== after.userLabel,
    })),
    count: changed.length,
    message,
    ecriture: { ...emptyEcriture(), operations: changed.map((p) => p.after) },
  };
}
