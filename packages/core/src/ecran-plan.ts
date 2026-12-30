/**
 * Ce que l'écran Plan, le manque d'une échéance et la consigne d'un ordre calculaient eux-mêmes, et
 * que la ligne de commande fait aussi (#545, D89, principe 13) : la base qui porte quelque chose de
 * l'utilisateur ; les ordres enregistrés d'un compte, leurs parts dont l'écart se signale, l'état de
 * l'ordre chez la banque ; les gestes qu'une carte offre et ce qu'ils écrivent ; l'ordre à poser et
 * les valeurs de sa consigne ; la correction d'une opération prévue ; le total d'un lissage, ses parts
 * modifiées et les réponses qu'une échéance offre. Les écrans n'en gardent que ce qui est afficher ou
 * saisir : les textes, la saisie d'un montant en texte, les panneaux ouverts, la période regardée.
 *
 * Rien ne s'écrit ici sans qu'on le demande (I10) : chaque geste rend ce qu'il écrirait, que l'écran
 * et la ligne de commande posent sur le magasin.
 */
import type { AdjustmentWrite, withdrawnAdjustmentAnswer } from './ajustements.js';
import type { CorrectionWrite } from './contredits.js';
import { readAlerts, type Alert, type DueDateShortfallAlert, type PlanWarningAlert, type TransferToOrderAlert } from './alertes.js';
import { occurrenceDateOf } from './correspondance.js';
import { BALANCE_WARNING_CODES, readReviewAlerts, type ReviewHorizon } from './ecran-bilan.js';
import { listFigure, type ListFigure } from './chiffre-de-liste.js';
import { diffDays, parseDate } from './dates.js';
import { lectureUnie } from './copies.js';
import type { ForecastMovement } from './forecast.js';
import { hasBudget, readBudgetAhead } from './lecture-budget.js';
import { amountWithinTolerance, correctPlannedOperation, flowOccurrences, labelRecognizer, occurrenceIndex, readLabelPattern, resumesSomething, tracksOperations, type Patch } from './matching.js';
import { budgetPeriodContaining, nextPeriod } from './periods.js';
import { isSeasonal } from './saison.js';
import { alive, type AllocationLine, type Cents, type Id, type ISODate, type Ledger, type Operation, type Periodicity, type PlannedFlow } from './model.js';
import { keepStandingOrder, occurrenceRequest, PLAN_WARNING_CODES, resumeStandingOrderProposal, roundOrderUp, standingTransferFlow, type AccountCharges, type Plan, type PlanTransfer } from './plan.js';
import { withdrawnAnswer, type AnswerWrite, type DueDateShortfall, type SmoothingPart } from './shortfall.js';
import type { LedgerStore } from './store.js';
import { orderAllocation } from './automations.js';
import { signedAllocation, withOrderAllocation, type OrderPartInput } from './ventilation-ordre.js';

// ── La base ───────────────────────────────────────────────────────────────────────────────────

/**
 * La base porte-t-elle quelque chose de l'utilisateur ? Le compte principal naît avec toute base
 * (D40) : lui seul n'est pas une donnée. Un autre compte, une tirelire, un flux ou une opération en
 * sont.
 */
export function hasUserData(ledger: Ledger): boolean {
  return (
    alive(ledger.accounts).some((a) => a.kind !== 'principal') ||
    alive(ledger.tirelires).length > 0 ||
    alive(ledger.plannedFlows).length > 0 ||
    alive(ledger.operations).length > 0
  );
}

/** Le compte principal vivant, s'il y en a un. */
function principalId(ledger: Ledger): Id | undefined {
  return ledger.accounts.find((a) => a.kind === 'principal' && !a.deletedAt)?.id;
}

// ── Les avertissements (#548) ────────────────────────────────────────────────────────────────

/**
 * Les avertissements du budget d'une période — celle qui contient `from`, à défaut la date de lecture —,
 * dans l'ordre où le Plan et le résumé de l'assistant les montrent : sans ceux qui se lisent sur un solde, que le
 * Bilan dit (#473), dans l'ordre du plan, la marge négative juste avant les besoins qu'elle laisse non
 * couverts, le premier servi d'abord (#548, D06).
 */
export function orderedPlanWarnings(ledger: Ledger, today: ISODate, from: ISODate = today): PlanWarningAlert[] {
  const auBilan: readonly string[] = BALANCE_WARNING_CODES;
  const lus = readAlerts(ledger, { today, from }, PLAN_WARNING_CODES.filter((c) => !auBilan.includes(c)));
  const marge = lus.filter((a) => a.code === 'negativeMargin');
  const autres = lus.filter((a) => a.code !== 'negativeMargin');
  const premier = autres.findIndex((a) => a.code === 'unfunded' || a.code === 'reduced');
  return premier < 0 ? lus : [...autres.slice(0, premier), ...marge, ...autres.slice(premier)];
}

/** Ceux que l'écran Plan montre : aucun tant qu'aucun budget n'est commencé, ni besoin, ni lissage décidé, ni flux prévu (U5, #548, point 8). */
export function readPlanScreenWarnings(ledger: Ledger, today: ISODate, from: ISODate = today): PlanWarningAlert[] {
  return hasBudget(ledger) || alive(ledger.plannedFlows).length > 0 ? orderedPlanWarnings(ledger, today, from) : [];
}

// ── La consigne d'un ordre (#13) ──────────────────────────────────────────────────────────────

/**
 * Un motif de libellé se lit-il comme un libellé, un simple texte que la banque peut porter (#435,
 * point 8) ? Un motif qui contient un caractère qu'une expression régulière interprète — « .* »,
 * « | », une parenthèse… — n'est le libellé d'aucun virement : il ne se donne pas à recopier, et se
 * montre comme ce que l'import reconnaît (D11 ; #13, point 6).
 */
export function isPlainLabel(pattern: string): boolean {
  return !/[.*+?^${}()|[\]\\]/.test(pattern);
}

/** Ce qui se lit sur un ordre pour le poser chez la banque (#13) ; les phrases qui le disent sont à l'interface. */
export interface OrderInstruction {
  /** Le libellé à recopier, caractère pour caractère ; absent si l'ordre n'en a pas, ou si son motif n'est pas un simple texte. */
  label?: string;
  /** Le motif que l'import reconnaît, quand il n'est pas un simple texte (`isPlainLabel`) : il ne se recopie pas. */
  pattern?: string;
  /** Le jour du mois de l'ancrage de l'ordre. */
  day: number;
  /** Sa périodicité. */
  periodicity: Periodicity;
  /** L'écart de jours que la reconnaissance admet autour de ce jour (D12). */
  windowDays: number;
}

/** La consigne d'un ordre : son libellé, tel que sa sélection le lit (#26), son jour, sa périodicité et sa fenêtre, lus sur lui. */
export function orderInstruction(f: PlannedFlow): OrderInstruction {
  const { d } = parseDate(f.periodicity.anchorDate);
  const lu = readLabelPattern(f.labelPattern);
  const motif = lu === undefined ? {} : isPlainLabel(lu) ? { label: lu } : { pattern: lu };
  return { ...motif, day: d, periodicity: f.periodicity, windowDays: Math.max(0, f.dateWindowDays) };
}

/**
 * L'ordre que le plan propose vers le compte de `transfer`, tel que l'écran Plan l'enregistrera
 * (`standingTransferFlow`) : son montant, sa ventilation, son libellé et son ancrage. `existing` est
 * l'ordre enregistré du compte qui en a exactement un : il en garde le libellé et l'ancrage.
 * `undefined` sans proposition, ou quand le plan n'enregistrerait rien. Rien ne s'écrit (I10).
 */
export function orderToPlace(plan: Plan, transfer: PlanTransfer, principal: Id, existing?: PlannedFlow): PlannedFlow | undefined {
  if (!transfer.proposal) return undefined;
  return standingTransferFlow(plan, transfer, principal, 'ordre-a-poser', transfer.proposal.amount, existing);
}

// ── Le premier virement d'un ordre nouveau (#28, D60) ─────────────────────────────────────────

/** Un ordre nouveau qui commence à la période suivante : le relevé ne montre pas le virement `missed`, le premier attendu est `start`. */
export interface PostponedStart {
  missed: ISODate;
  start: ISODate;
}

/**
 * Le relevé connu montre-t-il déjà que le virement de la période en cours n'a pas eu lieu (#28, D60) ?
 * Il le montre quand, l'ordre `flow` commençant à la période en cours, son occurrence serait « attendue,
 * non reçue » à `today` (D12), et qu'aucun débit importé du compte de l'ordre, qui ne rapproche encore
 * rien et n'est pas désigné vers un autre compte, ne peut être ce virement : ni par son libellé, daté de
 * la période jusqu'à `today`, ni par son montant, daté dans la fenêtre. Rien ne s'écrit (I10). `depart` : le
 * jour de l'ordre dans la période, le premier par défaut ; `suivant` est ce jour dans la suivante (#25).
 */
export function newOrderPostponement(ledger: Ledger, flow: PlannedFlow, today: ISODate, depart?: ISODate, suivant?: ISODate): PostponedStart | undefined {
  const current = budgetPeriodContaining(today, ledger.settings.periodStartDay);
  const debut = depart ?? current.start;
  const candidat: PlannedFlow = { ...flow, id: 'ordre-a-poser', periodicity: { ...flow.periodicity, anchorDate: debut } };
  const lu = lectureUnie({ ...ledger, plannedFlows: [...ledger.plannedFlows.filter((f) => f.id !== candidat.id), candidat] });
  if (!tracksOperations(lu, candidat.accountId)) return undefined;
  if (flowOccurrences(lu, candidat, debut, debut, today)[0]?.status !== 'nonRecue') return undefined;
  const { resumed } = occurrenceIndex(lu);
  const motif = readLabelPattern(candidat.labelPattern);
  const reconnait = motif ? labelRecognizer(motif) : undefined;
  const peutLEtre = alive(lu.operations).some(
    (o) =>
      o.accountId === candidat.accountId &&
      o.origin === 'imported' &&
      o.amount < 0 &&
      !resumesSomething(o) &&
      !resumed.has(o.id) &&
      (!o.transferAccountId || o.transferAccountId === candidat.counterpartAccountId) &&
      ((o.date >= current.start && o.date <= today && reconnait?.(o) !== undefined) ||
        (Math.abs(diffDays(debut, o.date)) <= candidat.dateWindowDays && amountWithinTolerance(candidat, o.amount).ok)),
  );
  return peutLEtre ? undefined : { missed: debut, start: suivant ?? nextPeriod(current, ledger.settings.periodStartDay).start };
}

/** L'ordre nouveau tel qu'il s'enregistre : ancré sur la période en cours, ou sur la suivante (`newOrderPostponement`). */
function startedOrder(ledger: Ledger, flow: PlannedFlow, today: ISODate): { flow: PlannedFlow; postponed?: PostponedStart } {
  const postponed = newOrderPostponement(ledger, flow, today);
  const anchorDate = postponed?.start ?? budgetPeriodContaining(today, ledger.settings.periodStartDay).start;
  return { flow: { ...flow, periodicity: { ...flow.periodicity, anchorDate } }, ...(postponed ? { postponed } : {}) };
}

/**
 * Le report du premier virement d'un ordre nouveau vers le compte de `t` à ce montant : ce que le
 * panneau dit avant d'enregistrer (#28, point 6). `undefined` pour un ordre déjà enregistré.
 */
export function orderPostponement(ledger: Ledger, plan: Plan, t: PlanTransfer, amount: Cents): PostponedStart | undefined {
  const principal = principalId(ledger);
  if (!principal || soleOrder(ledger, t)) return undefined;
  const flow = standingTransferFlow(plan, t, principal, 'ordre-a-poser', amount);
  return flow ? newOrderPostponement(ledger, flow, plan.today) : undefined;
}

// ── La carte d'un compte ──────────────────────────────────────────────────────────────────────

/**
 * Les ordres du compte de `t`, chacun lu pour lui-même (D60, #844) : une carte par ordre, de la forme de
 * celle d'un compte qui n'en a qu'un — `permanent`, `breakdown` et `charges` sont ce que le budget lui
 * demande, `bankOrder`, `proposal` et `occurrences` les siens —, si bien que tout ce qui se lit ou se fait
 * sur un ordre seul vaut pour lui, sans toucher aux autres. Ce qui reste à virer dans la période reste
 * celui du compte. Un compte qui se lit en somme, ou qui a au plus un ordre, est sa propre carte.
 */
export function orderCards(t: PlanTransfer): PlanTransfer[] {
  if (!t.perOrder) return [t];
  const { perOrder, ranged: _ranged, inNoOrder: _inNoOrder, inSeveralOrders: _inSeveralOrders, proposal: _proposal, charges, occurrences, ...compte } = t;
  return perOrder.map((o) => ({
    ...compte,
    permanent: o.permanent,
    breakdown: o.breakdown,
    ...(o.charges && charges ? { charges } : {}),
    bankOrder: o.bankOrder,
    ...(o.proposal ? { proposal: o.proposal } : {}),
    ...(occurrences ? { occurrences: occurrences.filter((x) => x.flowId === o.flowId) } : {}),
  }));
}

/** L'ordre enregistré d'un compte qui en a exactement un, ou celui d'une carte d'ordre (`orderCards`). */
export function soleOrder(ledger: Ledger, t: PlanTransfer): PlannedFlow | undefined {
  const id = t.bankOrder?.flowId;
  return id ? ledger.plannedFlows.find((f) => f.id === id) : undefined;
}

/** La part des charges que sert l'ordre proposé sur la carte : au montant d'une occurrence de l'ordre enregistré dont il est l'évolution (D47, #844). */
export function proposedCharges(ledger: Ledger, t: PlanTransfer): AccountCharges | undefined {
  const seul = soleOrder(ledger, t);
  return seul ? occurrenceRequest(t, seul.periodicity).charges : t.charges;
}

/** Les ordres enregistrés vers le compte, dans l'ordre du plan. */
export function recordedOrders(ledger: Ledger, t: PlanTransfer): PlannedFlow[] {
  return (t.bankOrder?.flowIds ?? []).map((id) => ledger.plannedFlows.find((f) => f.id === id)).filter((f): f is PlannedFlow => !!f);
}

/**
 * Les parts fixes dont l'écart se signale, avec ce que le budget demande pour leur tirelire (#394, point 6) :
 * par mois, ou par occurrence pour un ordre seul qui n'est pas mensuel, comme ses parts (#844).
 */
export function signaledPartRequests(t: PlanTransfer): Map<Id, Cents> {
  return new Map((t.bankOrder?.parts ?? []).filter((p) => p.signaled).map((p) => [p.tirelireId, p.requestedPerOccurrence ?? p.requested]));
}

/** L'écart de l'ordre — montant ou part fixe — se signale-t-il ? */
function ecartSignale(t: PlanTransfer): boolean {
  return !!t.bankOrder && (t.bankOrder.signaled || t.bankOrder.parts.some((p) => p.signaled));
}

/** L'écart du montant ou d'une part fixe se signale, et le budget demande encore un ordre (#394, point 5). */
export function driftProposed(t: PlanTransfer): boolean {
  return !!t.proposal && t.permanent > 0 && !!t.bankOrder?.flowId && !t.bankOrder.kept && ecartSignale(t);
}

/** Un ordre au compte seul, dont l'écart se signale et n'est pas gardé : il peut se garder tel quel (#205, point 1). */
export function keepableOrder(t: PlanTransfer): boolean {
  return !!t.bankOrder?.flowId && !t.bankOrder.kept && ecartSignale(t);
}

/** La carte montre l'ordre que le plan propose : sans ordre enregistré, ou quand son écart se propose (#394, points 2 et 5). */
export function proposalShown(t: PlanTransfer): boolean {
  return !!t.proposal && t.permanent > 0 && (!t.bankOrder || driftProposed(t));
}

/** La carte dit, pour un ordre, son libellé, son jour et la suite (#13, points 5 à 7). */
export function hasOrderInstruction(ledger: Ledger, t: PlanTransfer): boolean {
  return (t.permanent > 0 || t.exceptional > 0 || !!t.bankOrder) && (recordedOrders(ledger, t).length > 0 || proposalShown(t));
}

/** Ce que la ligne « Ordre permanent chez la banque » dit de l'ordre ; les mots sont à l'interface. */
export type BankOrderStatus =
  | { kind: 'kept'; notRequested: boolean }
  | { kind: 'notRequested' }
  | { kind: 'atBudget' }
  | { kind: 'withinRounding' }
  /** L'écart se signale : le montant auquel passer l'ordre chez la banque, au pas d'arrondi au-dessus de ce que le budget demande ; celui de son occurrence pour un ordre seul (#844). */
  | { kind: 'toChange'; amount: Cents };

/** L'état de l'ordre chez la banque, comparé à ce que le budget demande (D60, #205). `undefined` sans ordre, ou quand chaque ordre du compte a le sien (`orderCards`). */
export function bankOrderStatus(t: PlanTransfer, step: Cents): BankOrderStatus | undefined {
  const b = t.bankOrder;
  if (!b || t.perOrder) return undefined;
  if (b.kept) return { kind: 'kept', notRequested: t.permanent === 0 };
  if (t.permanent === 0) return { kind: 'notRequested' };
  if (b.drift === 0) return { kind: 'atBudget' };
  if (!b.signaled) return { kind: 'withinRounding' };
  return { kind: 'toChange', amount: (b.flowId && t.proposal?.amount) || roundOrderUp(t.permanent, step) };
}

/** Les gestes qu'une carte du Plan offre, par leurs boutons. */
export const PLAN_CARD_GESTURES = {
  record: 'Enregistrer mon ordre permanent',
  modifyBeforeRecord: 'Modifier avant d’enregistrer',
  confirm: 'Confirmer mon nouvel ordre',
  keep: 'Garder mon ordre tel quel',
  resume: 'Revenir à la proposition',
  correct: 'Corriger mon ordre',
  remove: 'Supprimer l’ordre enregistré',
} as const;
export type PlanCardGesture = keyof typeof PLAN_CARD_GESTURES;

/**
 * Les gestes que la carte du compte de `t` offre (#545, « Tranché ») : ce que l'écran montre comme
 * boutons, et ce que la ligne de commande fait ; ailleurs, elle refuse. Un compte qui a plusieurs
 * ordres ne se voit proposer aucun enregistrement (#393, point 10) : quand chacun se lit pour lui-même,
 * les gestes sont ceux de sa carte (`orderCards`, #844).
 */
export function planCardGestures(ledger: Ledger, t: PlanTransfer): PlanCardGesture[] {
  if (!(t.permanent > 0 || t.exceptional > 0 || t.bankOrder)) return [];
  const out: PlanCardGesture[] = [];
  const enregistrable = !!principalId(ledger) && !!t.proposal && t.permanent > 0;
  if (enregistrable && !t.bankOrder) out.push('record', 'modifyBeforeRecord');
  else if (enregistrable && driftProposed(t)) out.push('confirm');
  if (keepableOrder(t)) out.push('keep');
  else if (t.bankOrder?.kept) out.push('resume');
  if (t.permanent > 0 && t.bankOrder?.flowId) out.push('correct');
  else if (t.permanent === 0 && t.bankOrder?.flowId) out.push('remove');
  return out;
}

/**
 * L'ordre que la carte propose, tel qu'il s'enregistrera (#13, point 5), si son libellé est déjà
 * dit par l'ordre enregistré dont il est l'évolution (domaine plan et flux, hypothèse 3), et, pour un
 * ordre nouveau, le report de son premier virement (#28).
 */
export function proposedOrder(ledger: Ledger, plan: Plan, t: PlanTransfer): { flow: PlannedFlow; labelAlreadyShown: boolean; postponed?: PostponedStart } | undefined {
  const principal = principalId(ledger);
  const seul = soleOrder(ledger, t);
  const flow = principal ? orderToPlace(plan, t, principal, seul) : undefined;
  if (!flow) return undefined;
  const lu = seul ? { flow } : startedOrder(ledger, flow, plan.today);
  return { ...lu, labelAlreadyShown: !!seul && seul.labelPattern === flow.labelPattern };
}

/**
 * « Enregistrer mon ordre permanent », « Confirmer mon nouvel ordre » (D57, D60) : l'ordre au montant
 * que le plan propose, avec la ventilation proposée ; l'ordre seul du compte garde son libellé et son
 * ancrage, l'ordre nouveau commence à la période en cours, ou à la suivante (#28). `undefined` quand le
 * plan n'enregistrerait rien.
 */
export function recordProposedOrder(ledger: Ledger, plan: Plan, t: PlanTransfer, id: Id): PlannedFlow | undefined {
  const principal = principalId(ledger);
  if (!principal || !t.proposal) return undefined;
  const seul = soleOrder(ledger, t);
  const flow = standingTransferFlow(plan, t, principal, id, t.proposal.amount, seul);
  return flow && !seul ? startedOrder(ledger, flow, plan.today).flow : flow;
}

/**
 * Ce que le panneau de l'ordre montre à son ouverture : sur la proposition, son montant — à défaut, ce
 * que le budget demande arrondi au pas au-dessus — et sa ventilation ; sur l'ordre enregistré, les
 * siens.
 */
export function orderPanelStart(ledger: Ledger, t: PlanTransfer, onProposal: boolean): { amount: Cents; allocation: AllocationLine[] | undefined } {
  const existant = onProposal ? undefined : soleOrder(ledger, t);
  if (existant) return { amount: Math.abs(existant.amount), allocation: orderAllocation(existant, ledger.categories) };
  return { amount: t.proposal?.amount ?? roundOrderUp(t.permanent, ledger.settings.orderRounding), allocation: t.proposal?.allocation };
}

/**
 * « Modifier avant d'enregistrer », « Corriger mon ordre » (D60, #394) : l'ordre avec exactement le
 * montant et les parts du panneau — l'ordre seul du compte, qui garde son libellé et son ancrage, ou
 * l'ordre nouveau que le plan enregistrerait. Le choix de le garder tel quel prend fin.
 */
export function recordOrderPanel(ledger: Ledger, plan: Plan, t: PlanTransfer, id: Id, amount: Cents, allocation: AllocationLine[]): PlannedFlow | undefined {
  const principal = principalId(ledger);
  if (!principal) return undefined;
  const seul = soleOrder(ledger, t);
  const nouveau = seul ? undefined : standingTransferFlow(plan, t, principal, id, amount);
  const base = seul ?? (nouveau && startedOrder(ledger, nouveau, plan.today).flow);
  return base ? withOrderAllocation(base, amount, allocation) : undefined;
}

/** Des parts d'une ventilation, en positif, telles que le panneau les saisit. */
export function orderPartsOf(allocation: AllocationLine[] | undefined): OrderPartInput[] {
  return signedAllocation(allocation ?? [], 1).map((l) => ({
    kind: l.share.kind,
    ...(l.tirelireId ? { tirelireId: l.tirelireId } : {}),
    ...(l.categoryId ? { categoryId: l.categoryId } : {}),
    ...(l.share.kind === 'fixed' ? { amount: l.share.amount } : l.share.kind === 'percent' ? { pct: l.share.pct } : {}),
  }));
}

/** « Garder mon ordre tel quel » (#205, points 1 et 2, I10) : rien de son montant ni de sa ventilation ne change. */
export function keepOrder(ledger: Ledger, t: PlanTransfer): PlannedFlow | undefined {
  const f = soleOrder(ledger, t);
  return f && keepStandingOrder(t, f);
}

/** « Reprendre la proposition » (#205, point 5) : le choix retiré, rien d'autre. */
export function resumeOrder(ledger: Ledger, t: PlanTransfer): PlannedFlow | undefined {
  const f = soleOrder(ledger, t);
  return f?.kept ? resumeStandingOrderProposal(f) : undefined;
}

/**
 * Les virements importés qui peuvent devenir l'ordre d'un compte (#435, points 1 et 9 ; #463,
 * point 9) : par compte d'accueil, du plus ancien au plus récent, comme le cœur les rend.
 */
export function transfersToOrderByAccount(alerts: readonly Alert[]): Map<Id, TransferToOrderAlert[]> {
  const parCompte = new Map<Id, TransferToOrderAlert[]>();
  for (const a of alerts) if (a.code === 'transferToOrder') parCompte.set(a.accountId, [...(parCompte.get(a.accountId) ?? []), a]);
  return parCompte;
}

// ── À faire, en place, et les chiffres de l'écran (#1029, D110) ────────────────────────────────

/** L'ordre vers un compte, comparé à ce que le budget demande (D60) : à créer, à corriger, plus demandé, gardé tel quel, en place. */
export type StandingTransferState = 'toCreate' | 'toChange' | 'notRequested' | 'kept' | 'inPlace';

/** Les états dont l'ordre est à mettre à jour chez la banque. */
const TO_UPDATE: readonly StandingTransferState[] = ['toCreate', 'toChange', 'notRequested'];

/** Les ordres à mettre à jour, en place et gardés tels quels : la phrase du rapport et du Plan. */
export interface OrderCounts {
  toUpdate: number;
  inPlace: number;
  kept: number;
}

export function countOrderStates(states: readonly StandingTransferState[]): OrderCounts {
  const count = (lus: readonly StandingTransferState[]) => states.filter((s) => lus.includes(s)).length;
  return { toUpdate: count(TO_UPDATE), inPlace: count(['inPlace']), kept: count(['kept']) };
}

/** L'état de l'ordre d'un compte, ou d'une carte d'ordre ; un écart sur la seule part d'une tirelire est aussi à corriger, comme sa carte le propose (#394). */
export function standingOrderState(t: PlanTransfer, step: Cents): { state: StandingTransferState; amount?: Cents } {
  const status = bankOrderStatus(t, step);
  if (!status) return { state: 'toCreate', amount: t.proposal!.amount };
  if (status.kind === 'kept' || status.kind === 'notRequested') return { state: status.kind };
  if (status.kind === 'toChange') return { state: 'toChange', amount: status.amount };
  return signaledPartRequests(t).size ? { state: 'toChange', amount: t.proposal!.amount } : { state: 'inPlace' };
}

/** La carte d'un compte sous « Virements permanents depuis le compte principal ». */
export interface PlanCardStanding {
  accountId: Id;
  /** À faire : un de ses ordres est à mettre à jour, ou une tirelire n'est dans aucun ordre, ou dans plusieurs. Sinon, en place. */
  toDo: boolean;
  /** L'état de chacun de ses ordres, comme le rapport les compte. */
  states: StandingTransferState[];
}

/** Les cartes de l'écran Plan, dans l'ordre du plan : un compte vers qui le budget demande un ordre, qui en a un d'enregistré ou un de proposé. */
export function planCardStandings(ledger: Ledger, plan: Plan): PlanCardStanding[] {
  return plan.transfers
    .filter((t) => t.permanent > 0 || t.bankOrder || t.proposal)
    .map((t) => {
      const states = t.permanent > 0 || t.bankOrder ? orderCards(t).map((c) => standingOrderState(c, ledger.settings.orderRounding).state) : [];
      const toDo = states.some((s) => TO_UPDATE.includes(s)) || !!t.inNoOrder?.length || !!t.inSeveralOrders?.length;
      return { accountId: t.accountId, toDo, states };
    });
}

/** Les chiffres de l'écran Plan : la phrase des virements permanents, et, pour chaque liste, son nombre et son total (D110). */
export interface PlanScreenFigures {
  cards: PlanCardStanding[];
  transfers: OrderCounts;
  /** Les comptes en place, réduits chacun à une ligne. */
  accountsInPlace: ListFigure;
  /** Les besoins, et à part les lignes propres à un lissage décidé ; le total est ce que les revenus couvrent. */
  tirelires: ListFigure & { smoothings: number };
  incomes: ListFigure;
  /** Le total est au signe que la section montre, comme sa dernière ligne le montrait. */
  fixedCharges: ListFigure;
}

export function planScreenFigures(ledger: Ledger, plan: Plan): PlanScreenFigures {
  const cards = planCardStandings(ledger, plan);
  const besoins = plan.lines.filter((l) => l.needId).length;
  return {
    cards,
    transfers: countOrderStates(cards.flatMap((c) => c.states)),
    accountsInPlace: listFigure(cards.filter((c) => !c.toDo).length),
    tirelires: { ...listFigure(besoins, [{ amount: plan.totals.funded }], { lines: plan.lines.length }), smoothings: plan.lines.length - besoins },
    incomes: listFigure(plan.incomes.length, [{ amount: plan.totals.incomes }]),
    fixedCharges: listFigure(plan.fixedCharges.length, [{ amount: -plan.totals.fixedCharges || 0 }]),
  };
}

/** Le chiffre de « Le budget, période par période » : les périodes lues, et celles où un besoin n'est pas entièrement couvert ; absent sans budget. */
export function budgetAheadFigure(ledger: Ledger, today: ISODate, horizon: ReviewHorizon): (ListFigure & { uncovered: number }) | undefined {
  const budget = readBudgetAhead(ledger, today, horizon);
  if (!budget) return undefined;
  const signales = new Set(readReviewAlerts(ledger, today, horizon, true).uncovered.map((a) => a.period.key));
  return { ...listFigure(budget.periods.length), uncovered: budget.periods.filter((p) => signales.has(p.period.key)).length };
}

// ── Le solde prévu et ses corrections (D52, D88) ──────────────────────────────────────────────

/**
 * Une opération du solde prévu : se corrige-t-elle et se masque-t-elle — une opération prévue par un
 * flux —, et, pour une saisie qui corrige ou masque une opération prévue, cette saisie, avec la date de cette
 * opération prévue, au rythme d'aujourd'hui (#681).
 */
export function movementCorrection(ledger: Ledger, m: ForecastMovement): { correctable: boolean; correction?: Operation; correctedDate?: ISODate } {
  if (m.origin === 'flux' && m.flowId) {
    // Une saison n'a ni date ni montant par versement à corriger (#626) : son total se corrige sur la ligne du revenu.
    const flux = alive(ledger.plannedFlows).find((f) => f.id === m.flowId);
    return { correctable: !(flux && isSeasonal(ledger, flux)) };
  }
  const op = m.origin === 'saisie' && m.operationId ? alive(ledger.operations).find((o) => o.id === m.operationId) : undefined;
  return op?.plannedFlowId && op.plannedDate ? { correctable: false, correction: op, correctedDate: occurrenceDateOf(ledger, op)! } : { correctable: false };
}

/** Ce que le panneau « Corriger » montre à son ouverture : le montant du flux, en positif, et la date de l'opération prévue. */
export function plannedCorrectionStart(ledger: Ledger, flowId: Id, date: ISODate): { flowId: Id; date: ISODate; amount: Cents; day: ISODate } | undefined {
  const flux = ledger.plannedFlows.find((f) => f.id === flowId);
  return flux ? { flowId: flux.id, date, amount: Math.abs(flux.amount), day: date } : undefined;
}

/**
 * « Corriger » une opération prévue (D88) : un montant, en positif — zéro la masque —, et une date ;
 * la saisie prend le signe du flux. Les vérifications du panneau et les refus du cœur rendent leur
 * message ; `amount` absent : un montant qui ne se lit pas.
 */
export function plannedCorrection(ledger: Ledger, flowId: Id, date: ISODate, amount: Cents | undefined, day: string): { ok: true; patch: Patch } | { ok: false; message: string } {
  if (amount === undefined || amount < 0) return { ok: false, message: 'Montant invalide (en positif ; zéro la masque).' };
  if (!day) return { ok: false, message: 'La date est obligatoire.' };
  const flux = ledger.plannedFlows.find((f) => f.id === flowId);
  const signe = flux && flux.amount < 0 ? -1 : 1;
  const patch = correctPlannedOperation(ledger, flowId, date, signe * amount, day);
  if (patch.refus?.length) return { ok: false, message: patch.refus.map((r) => r.message).join(' ') };
  return { ok: true, patch };
}

/** « Masquer » une opération prévue (D88) : une saisie de montant nul ; le refus du cœur, s'il y en a un, rend son message. */
export function hidePlannedOperation(ledger: Ledger, flowId: Id, date: ISODate): { patch: Patch; message?: string } {
  const patch = correctPlannedOperation(ledger, flowId, date, 0, date);
  return patch.refus?.length ? { patch, message: patch.refus.map((r) => r.message).join(' ') } : { patch };
}

// ── Le manque d'une échéance (principe 1.4, D88, #184) ────────────────────────────────────────

/** Les échéances que le plan de la période `periodKey` signale (#184, point 2). */
export function shortfallsSignaledIn(alerts: readonly Alert[], periodKey: string): DueDateShortfallAlert[] {
  return alerts.filter((a): a is DueDateShortfallAlert => a.code === 'dueDateShortfall' && a.signaledIn.includes(periodKey));
}

/** Le total des parts d'un lissage. */
export function smoothingTotal(parts: readonly SmoothingPart[]): Cents {
  return parts.reduce((s, p) => s + p.amount, 0);
}

/**
 * Les parts d'un lissage modifié, telles que le panneau les vérifie : chacune un montant positif et
 * une date. `amount` absent : un montant qui ne se lit pas. Le cœur vérifie le reste à l'écriture
 * (`smoothingAnswer`).
 */
export function readSmoothingParts(parts: ReadonlyArray<{ date: string; amount: Cents | undefined }>): { ok: true; parts: SmoothingPart[] } | { ok: false; message: string } {
  const lues: SmoothingPart[] = [];
  for (const p of parts) {
    if (p.amount === undefined || p.amount <= 0) return { ok: false, message: 'Chaque part est un montant positif.' };
    if (!p.date) return { ok: false, message: 'Chaque part porte une date.' };
    lues.push({ date: p.date, amount: p.amount });
  }
  return { ok: true, parts: lues };
}

/** Les réponses au manque d'une échéance, par leurs boutons. */
export const SHORTFALL_GESTURES = {
  smooth: 'Lisser',
  modify: 'Modifier',
  refuse: 'Refuser',
  withdrawSmoothing: 'Retirer le lissage',
  withdrawRefusal: 'Revenir sur le refus',
} as const;
export type ShortfallGesture = keyof typeof SHORTFALL_GESTURES;

/**
 * Ce que le manque d'une échéance offre : une échéance qui a sa réponse se retire, une qui n'en a pas
 * se lisse, se modifie ou se refuse tant que le plan propose un lissage.
 */
export function shortfallGestures(s: DueDateShortfall): ShortfallGesture[] {
  if (s.answer?.kind === 'smoothing') return ['withdrawSmoothing'];
  if (s.answer?.kind === 'refusal') return ['withdrawRefusal'];
  return s.proposal ? ['smooth', 'modify', 'refuse'] : [];
}

/** Écrit un lissage accepté (#184) : la saisie divisée en parts datées, puis la réponse qui la désigne. */
export function writeSmoothingAnswer(store: LedgerStore, w: AnswerWrite): void {
  store.toutOuRien(() => {
    for (const o of w.patch.operations) store.upsert('operations', o);
    for (const a of w.patch.subOperations) store.upsert('subOperations', a);
    store.upsert('shortfallAnswers', w.answer);
  });
}

/** Enregistre la réponse à une proposition d'ajustement (D96) : ce que l'accepter change du budget, un lissage remplacé en moins, puis la réponse ; sans réponse quand elle accepte ce que le réel contredit (#574). */
export function writeAdjustment(store: Pick<LedgerStore, 'upsert' | 'remove'>, w: AdjustmentWrite | CorrectionWrite): void {
  if (!('answer' in w)) {
    for (const n of w.needs) store.upsert('needs', n);
    for (const f of w.flows) store.upsert('plannedFlows', f);
    for (const o of w.operations) store.upsert('operations', o);
    for (const t of w.tirelires) store.upsert('tirelires', t);
    for (const s of w.subOperations ?? []) store.upsert('subOperations', s);
    for (const c of w.categories ?? []) store.upsert('categories', c);
    for (const { key, id } of w.removed ?? []) store.remove(key, id);
    return;
  }
  if (w.retired) {
    for (const id of w.retired.subOperationIds) store.remove('subOperations', id);
    store.remove('operations', w.retired.operationId);
  }
  for (const n of w.needs) store.upsert('needs', n);
  for (const f of w.flows ?? []) store.upsert('plannedFlows', f);
  for (const o of w.patch.operations) store.upsert('operations', o);
  for (const a of w.patch.subOperations) store.upsert('subOperations', a);
  store.upsert('adjustmentAnswers', w.answer);
}

/** Retire la réponse à une proposition d'ajustement, et son lissage s'il y en a un : la proposition revient. */
export function writeWithdrawnAdjustment(store: LedgerStore, w: ReturnType<typeof withdrawnAdjustmentAnswer>): void {
  store.toutOuRien(() => {
    for (const id of w.subOperationIds) store.remove('subOperations', id);
    if (w.operationId) store.remove('operations', w.operationId);
    store.remove('adjustmentAnswers', w.answerId);
  });
}

/** Retire une réponse (#184) : les parts du lissage, sa saisie, puis la réponse ; la proposition revient. */
export function writeWithdrawnAnswer(store: LedgerStore, w: ReturnType<typeof withdrawnAnswer>): void {
  store.toutOuRien(() => {
    for (const id of w.subOperationIds) store.remove('subOperations', id);
    if (w.operationId) store.remove('operations', w.operationId);
    store.remove('shortfallAnswers', w.answerId);
  });
}
