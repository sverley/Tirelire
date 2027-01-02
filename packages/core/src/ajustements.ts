/**
 * Accepter ou refuser une proposition d'ajustement, et la réponse qui s'enregistre (D96, #547).
 *
 * Les propositions sont celles que le réel tire du budget (`dateProposals`, `cushionProposal`, #478) :
 * une provision qui a déjà sa cible, un objectif atteint, une réserve qui ne tiendra pas, le déficit
 * d'une tirelire, une marge déclarée sous le coussin. Chacune porte ses options — chaque geste qui
 * l'accepte, celui qui la refuse, et, si elle a une réponse qui vaut, cette réponse et s'il est
 * possible de la retirer —, de sorte que toute interface la montre avec les mêmes options.
 *
 * Ce que chaque acceptation écrit suit deux formes déjà connues : un changement durable du montant
 * déclaré est une nouvelle version du besoin (D50, D51) ; une dotation modulée sur des périodes
 * données est un lissage (D88). La réponse prend la première forme du glossaire, étendue : une par
 * proposition et par ce qu'elle concerne, d'identifiant tiré de là (D58), avec l'ampleur de la
 * proposition au geste (comme l'ordre gardé tel quel, D60).
 *
 * Les propositions de ce que le réel contredit (`contredits.ts`, #574) — un besoin récurrent, une
 * échéance payée à un autre montant, un placement, un flux (#575) — cessent de naître quand on les accepte : l'accepter
 * n'enregistre pas de réponse. Les deux premières se refusent (#748). Le placement demande à quoi sert l'argent (#930) :
 * « je vais les virer » et « à autre chose » enregistrent une réponse, qui le fait taire. Le flux n'offre que le geste qui l'accepte.
 *
 * Calculer les propositions, leurs options et leurs réponses n'écrit rien (I10) : seuls les gestes
 * rendent ce qu'il faut écrire, et l'appelant l'enregistre, comme `smoothingAnswer`.
 */
import type { AdjustmentAnswer, AdjustmentResponse, Cents, Id, ISODate, Ledger, Need, PlannedFlow, Tirelire } from './model.js';
import { adjustmentAnswerId, alive, monthsOf, needActive, needName } from './model.js';
import { needCruise } from './balances.js';
import { budgetPeriodContaining, nextPeriod, type Period } from './periods.js';
import type { Plan } from './plan.js';
import { formatCents } from './money.js';
import { emptyPatch, type Patch } from './matching.js';
import { EditError } from './edit.js';
import { smoothingPatch, type SmoothingPart } from './shortfall.js';
import { readBudgetPeriod } from './lecture-budget.js';
import { newVersion, stoppedSuccessor } from './version-besoin.js';
import { acceptCorrection, correctionMagnitude, correctionNow, refusalStands, type CorrectionSubject, type CorrectionWrite, type RefusableCorrection, type RefusableProposal } from './contredits.js';
import {
  cushionProposal,
  dateProposals,
  wipesDeficit,
  type BufferFullProposal,
  type BufferSpentProposal,
  type CushionCut,
  type CushionProposal,
  type DateProposals,
  type DeficitProposal,
  type GoalReachedProposal,
  type PayoutAdjustmentProposal,
  type ProvisionAtTargetProposal,
} from './propositions.js';

/** Ce que concerne une proposition d'ajustement dont l'acceptation s'enregistre : le besoin, la tirelire, ou la période lue (point 7). */
export type AdjustmentSubject =
  | { kind: 'provisionAtTarget' | 'goalReached' | 'payoutAdjustment' | 'bufferFull' | 'bufferSpent'; needId: Id }
  | { kind: 'deficitCatchUp'; tirelireId: Id }
  | { kind: 'cushionCut'; periodStart: ISODate };

/**
 * Les gestes : accepter (`accept`, ou, pour l'objectif atteint, `stop` — arrêter sa dotation — et
 * `raiseTarget` — relever sa cible), refuser, et retirer la réponse.
 */
export type AdjustmentGesture = 'accept' | 'stop' | 'raiseTarget' | 'refuse' | 'withdraw' | 'once' | 'transfer' | 'elsewhere';

/** Un geste offert, avec son nom à l'écran, le même pour toute interface (principe 13). */
export interface AdjustmentOption {
  gesture: AdjustmentGesture;
  label: string;
  /** Pour « À autre chose » (#930) : où peut aller l'argent ; `tirelireId` nul, au non affecté. */
  destinations?: Array<{ tirelireId: Id | null; label: string }>;
}

/** La réponse qui vaut pour une proposition (point 8). */
export interface AdjustmentAnswerState {
  answerId: Id;
  response: AdjustmentResponse;
  /** L'ampleur gardée au geste. */
  magnitude: Cents;
  /** La date de lecture au geste. */
  date: ISODate;
  /** La saisie d'une acceptation écrite comme un lissage. */
  operationId?: Id;
  /** Elle se retire : un refus, ou une acceptation écrite comme un lissage (point 9). */
  withdrawable: boolean;
}

/** Ce qui se refuse (#748) : ces propositions-là, et deux de celles que le réel contredit. */
export type RefusableSubject = AdjustmentSubject | RefusableCorrection;

/** Ce que `readAlerts` rend avec chaque proposition d'ajustement, le flux à part (point 1). */
export interface AdjustmentState<S extends AdjustmentSubject | CorrectionSubject = AdjustmentSubject> {
  subject: S;
  /** L'ampleur de la proposition à la lecture (point 7). */
  magnitude: Cents;
  /** La réponse qui vaut, s'il y en a une : la proposition est alors marquée d'elle. */
  answer?: AdjustmentAnswerState;
  /**
   * Les gestes offerts : sans réponse qui vaut, chaque geste qui l'accepte puis celui qui la refuse ;
   * avec une réponse qui vaut, celui qui la retire, s'il y en a un (point 8 : aucun geste ne
   * l'accepte de nouveau).
   */
  options: AdjustmentOption[];
}

const LIBELLES_ACCEPTER: Record<AdjustmentSubject['kind'], AdjustmentOption[]> = {
  provisionAtTarget: [{ gesture: 'accept', label: 'Suspendre la mise de côté' }],
  goalReached: [
    { gesture: 'stop', label: 'Arrêter la mise de côté' },
    { gesture: 'raiseTarget', label: 'Relever la cible' },
  ],
  payoutAdjustment: [{ gesture: 'accept', label: 'Ajuster la part' }],
  deficitCatchUp: [{ gesture: 'accept', label: 'Rattraper le déficit' }],
  cushionCut: [{ gesture: 'accept', label: 'Baisser les mises de côté' }],
  bufferFull: [{ gesture: 'accept', label: 'Arrêter la part' }],
  bufferSpent: [{ gesture: 'accept', label: 'Reprendre la part' }],
};
const LIBELLES_CORRIGER: Record<Exclude<CorrectionSubject['kind'], 'placementAdjustment'>, string> = {
  recurringAdjustment: 'Adopter ce montant',
  dueDateAdjustment: 'Adopter le montant payé',
  flowAdjustment: 'Corriger le flux',
};

/** Ce que `readAlerts` rend avec un flux contredit (#575) : ce qu'il concerne, le geste qui l'accepte et, pour une occurrence non reçue, celui qui reprend l'opération cette fois seulement (#836). */
export interface CorrectionState {
  subject: Extract<CorrectionSubject, { kind: 'flowAdjustment' }>;
  /** Jamais de réponse : l'accepter la fait cesser de naître. */
  answer?: never;
  options: AdjustmentOption[];
}

/** Le sujet et l'option d'un flux contredit. */
export const correctionState = (subject: CorrectionState['subject'], label = LIBELLES_CORRIGER[subject.kind], once?: boolean): CorrectionState => ({
  subject,
  options: [{ gesture: 'accept', label }, ...(once ? [{ gesture: 'once' as const, label: 'Rapprocher cette fois seulement' }] : [])],
});

// Les noms des gestes de la réponse au manque d'une échéance (principe 13, `Manque.svelte`).
const REFUSER: AdjustmentOption = { gesture: 'refuse', label: 'Refuser' };
const REVENIR_SUR_LE_REFUS: AdjustmentOption = { gesture: 'withdraw', label: 'Revenir sur le refus' };
const RETIRER_LE_LISSAGE: AdjustmentOption = { gesture: 'withdraw', label: 'Retirer le lissage' };

function subjectKey(s: RefusableSubject): string {
  return 'tirelireId' in s ? s.tirelireId : 'periodStart' in s ? s.periodStart : s.needId;
}

/** L'identifiant de la réponse à cette proposition. */
export function adjustmentSubjectAnswerId(s: RefusableSubject): Id {
  return adjustmentAnswerId(s.kind, subjectKey(s));
}

/** L'ampleur d'une proposition (point 7). */
export const adjustmentMagnitude = {
  provisionAtTarget: (x: ProvisionAtTargetProposal): Cents => x.excess,
  goalReached: (x: GoalReachedProposal): Cents => x.cruise,
  payoutAdjustment: (x: PayoutAdjustmentProposal): Cents => x.declaredPart - x.proposedPart,
  deficitCatchUp: (x: DeficitProposal): Cents => x.deficit,
  cushionCut: (x: CushionProposal): Cents => x.gap,
  bufferFull: (x: BufferFullProposal): Cents => x.cruise,
  bufferSpent: (x: BufferSpentProposal): Cents => x.missing,
};

/**
 * La marge sous le coussin de ce plan, seulement pour une période qui n'a pas commencé : une période commencée ne change
 * plus (D50), et ses baisses commencent au premier jour de la période lue (D96).
 */
export function upcomingCushionProposal(plan: Plan, today: ISODate): CushionProposal | undefined {
  return plan.period.start > today ? cushionProposal(plan) : undefined;
}

/** Une lecture des réponses, pour une date de lecture : ce qu'il faut pour dire si chacune vaut. */
export interface AdjustmentReading {
  ledger: Ledger;
  today: ISODate;
  answers: Map<Id, AdjustmentAnswer>;
  needs: Map<Id, Need>;
  operations: Set<Id>;
  /** Les propositions de date lues au premier jour d'une période passée, calculées à la demande. */
  past: Map<ISODate, DateProposals>;
}

export function adjustmentReading(ledger: Ledger, today: ISODate): AdjustmentReading {
  return {
    ledger,
    today,
    answers: new Map(alive(ledger.adjustmentAnswers ?? []).map((a) => [a.id, a])),
    needs: new Map(alive(ledger.needs).map((n) => [n.id, n])),
    operations: new Set(alive(ledger.operations).map((o) => o.id)),
    past: new Map(),
  };
}

function bornIn(d: DateProposals, s: AdjustmentSubject): boolean {
  switch (s.kind) {
    case 'provisionAtTarget':
      return d.provisionAtTarget.some((x) => x.needId === s.needId);
    case 'goalReached':
      return d.goalReached.some((x) => x.needId === s.needId);
    case 'payoutAdjustment':
      return d.payoutAdjustment.some((x) => x.needId === s.needId);
    case 'deficitCatchUp':
      return d.deficitCatchUp.some((x) => x.tirelireId === s.tirelireId);
    case 'cushionCut':
      return true;
    case 'bufferFull':
    case 'bufferSpent':
      return d[s.kind].some((x) => x.needId === s.needId);
  }
}

/**
 * La proposition est-elle née sans interruption depuis le geste ? Au premier jour de chaque période
 * qui suit celle du geste et précède la période lue ; la période lue, elle, est celle où on la lit
 * (point 8 : la même proposition qui renaît après avoir cessé de naître attend de nouveau).
 */
function bornSince(r: AdjustmentReading, s: AdjustmentSubject, date: ISODate): boolean {
  const startDay = r.ledger.settings.periodStartDay;
  const lue = budgetPeriodContaining(r.today, startDay);
  for (let p = nextPeriod(budgetPeriodContaining(date, startDay), startDay); p.start < lue.start; p = nextPeriod(p, startDay)) {
    let d = r.past.get(p.start);
    if (!d) {
      d = dateProposals(r.ledger, p.start);
      r.past.set(p.start, d);
    }
    if (!bornIn(d, s)) return false;
  }
  return true;
}

/** La réponse gardée pour cette proposition, si elle vaut encore (point 8). `acceptable` : un geste peut encore l'accepter. */
function validAnswer(r: AdjustmentReading, s: AdjustmentSubject, magnitude: Cents, from: ISODate, acceptable: boolean): AdjustmentAnswer | undefined {
  const a = r.answers.get(adjustmentSubjectAnswerId(s));
  if (!a) return undefined;
  // Une ampleur qui dépasse celle du geste de plus que le pas d'arrondi des ordres ; un pas nul fait revenir toute hausse (D60).
  if (magnitude > a.magnitude + r.ledger.settings.orderRounding) return undefined;
  // La marge sous le coussin acceptée ne vaut plus dès qu'une dotation peut de nouveau être baissée (D96).
  if (s.kind === 'cushionCut' && a.response === 'accepted' && acceptable) return undefined;
  // Un besoin qui n'est plus en vigueur à `from` : une nouvelle version le remplace.
  if ('needId' in s) {
    const n = r.needs.get(s.needId);
    if (!n) return undefined;
    // Jusqu'à la fin de la période du geste, c'est l'acceptation qui l'a remplacé : la proposition se lit encore, répondue (#570).
    const startDay = r.ledger.settings.periodStartDay;
    const parLeGeste = a.response === 'accepted' && !a.operationId && budgetPeriodContaining(a.date, startDay).start === budgetPeriodContaining(r.today, startDay).start;
    if (!needActive(n, from) && !parLeGeste) return undefined;
  }
  // Une acceptation écrite comme un lissage dont la saisie n'existe plus (D88).
  if (a.operationId && !r.operations.has(a.operationId)) return undefined;
  if (s.kind !== 'cushionCut' && !bornSince(r, s, a.date)) return undefined;
  return a;
}

/** La réponse, les options et l'ampleur d'une proposition (points 1 et 8). */
export function adjustmentState(r: AdjustmentReading, s: AdjustmentSubject, magnitude: Cents, from: ISODate, acceptable = true): AdjustmentState {
  return stateOf(s, magnitude, acceptable ? LIBELLES_ACCEPTER[s.kind] : [], validAnswer(r, s, magnitude, from, acceptable));
}

/** Le refus gardé pour une proposition que le réel contredit, s'il tient encore (#748). */
function standingRefusal(r: AdjustmentReading, s: RefusableCorrection, p: RefusableProposal): AdjustmentAnswer | undefined {
  const a = r.answers.get(adjustmentSubjectAnswerId(s));
  return a && refusalStands(r.ledger, r.today, p, a) ? a : undefined;
}

/** De même pour ce que le réel contredit (#748). */
export function refusableState<S extends RefusableCorrection>(r: AdjustmentReading, s: S, p: RefusableProposal): AdjustmentState<S> {
  return stateOf(s, correctionMagnitude(p), [{ gesture: 'accept', label: LIBELLES_CORRIGER[s.kind] }], standingRefusal(r, s, p));
}

function stateOf<S extends RefusableSubject>(subject: S, magnitude: Cents, accept: AdjustmentOption[], a: AdjustmentAnswer | undefined): AdjustmentState<S> {
  if (!a) return { subject, magnitude, options: [...accept, REFUSER] };
  const withdrawable = a.response === 'refused' || a.operationId !== undefined;
  return {
    subject,
    magnitude,
    answer: {
      answerId: a.id,
      response: a.response,
      magnitude: a.magnitude,
      date: a.date,
      ...(a.operationId ? { operationId: a.operationId } : {}),
      withdrawable,
    },
    options: !withdrawable ? [] : a.response === 'refused' ? [REVENIR_SUR_LE_REFUS] : [RETIRER_LE_LISSAGE],
  };
}

// ── Les gestes ─────────────────────────────────────────────────────────────────────────────────

/** Ce qu'un geste écrit : l'appelant l'enregistre, tel quel (I10). */
export interface AdjustmentWrite {
  /** La réponse, qui remplace celle de même identifiant (point 7). */
  answer: AdjustmentAnswer;
  /** Les besoins à écrire : pour chaque besoin changé, la version close la veille de `from`, puis la nouvelle (D50). */
  needs: Need[];
  /** Le revenu saisonnier que l'acceptation change ou arrête, avec son versement (#626, point 7) ; absent sinon. */
  flows?: PlannedFlow[];
  /** La saisie d'un lissage et ses sous-opérations (D88) ; vide sinon. */
  patch: Patch;
  /** Le lissage d'une réponse qui ne vaut plus et que celle-ci remplace : sa saisie et ses sous-opérations, à retirer. */
  retired?: { operationId: Id; subOperationIds: Id[] };
}

/** Le choix d'un geste qui accepte : `accept`, ou, pour l'objectif atteint, `stop` ou `raiseTarget` et sa nouvelle cible. */
export type AdjustmentAcceptance = { gesture: 'accept' } | { gesture: 'stop' } | { gesture: 'raiseTarget'; target: Cents };

type Found =
  | { kind: 'provisionAtTarget'; x: ProvisionAtTargetProposal; from: ISODate }
  | { kind: 'goalReached'; x: GoalReachedProposal; from: ISODate }
  | { kind: 'payoutAdjustment'; x: PayoutAdjustmentProposal; from: ISODate }
  | { kind: 'deficitCatchUp'; x: DeficitProposal; from: ISODate }
  | { kind: 'cushionCut'; x: CushionProposal; from: ISODate }
  | { kind: 'bufferFull'; x: BufferFullProposal; from: ISODate }
  | { kind: 'bufferSpent'; x: BufferSpentProposal; from: ISODate };

const absente = () => new EditError('Cette proposition ne se lit pas à cette date : rien n’a été écrit.');

/** Le déficit d'une tirelire « remise à zéro » dans la période de la date de lecture, que la fin de la période efface : aucun geste ne le rattrape (D96, #666). */
export function deficitWiped(ledger: Ledger, today: ISODate, s: AdjustmentSubject): boolean {
  const { start } = budgetPeriodContaining(today, ledger.settings.periodStartDay);
  return s.kind === 'deficitCatchUp' && alive(ledger.tirelires).some((t) => t.id === s.tirelireId && wipesDeficit(t, start));
}

/** La proposition telle qu'elle se lit à la date de lecture ; refusé si elle ne naît pas. */
function proposalNow(ledger: Ledger, today: ISODate, s: AdjustmentSubject): Found {
  if (s.kind === 'cushionCut') {
    const startDay = ledger.settings.periodStartDay;
    const period = budgetPeriodContaining(s.periodStart, startDay);
    if (period.start !== s.periodStart) throw absente();
    const x = upcomingCushionProposal(readBudgetPeriod(ledger, period, today).plan, today);
    if (!x) throw absente();
    return { kind: 'cushionCut', x, from: period.start };
  }
  const d = dateProposals(ledger, today);
  switch (s.kind) {
    case 'provisionAtTarget': {
      const x = d.provisionAtTarget.find((y) => y.needId === s.needId);
      if (!x) throw absente();
      return { kind: s.kind, x, from: x.from };
    }
    case 'goalReached': {
      const x = d.goalReached.find((y) => y.needId === s.needId);
      if (!x) throw absente();
      return { kind: s.kind, x, from: x.from };
    }
    case 'payoutAdjustment': {
      const x = d.payoutAdjustment.find((y) => y.needId === s.needId);
      if (!x) throw absente();
      return { kind: s.kind, x, from: x.from };
    }
    case 'deficitCatchUp': {
      const x = d.deficitCatchUp.find((y) => y.tirelireId === s.tirelireId);
      if (!x) throw absente();
      return { kind: s.kind, x, from: x.date };
    }
    case 'bufferFull': {
      const x = d.bufferFull.find((y) => y.needId === s.needId);
      if (!x) throw absente();
      return { kind: s.kind, x, from: x.from };
    }
    case 'bufferSpent': {
      const x = d.bufferSpent.find((y) => y.needId === s.needId);
      if (!x) throw absente();
      return { kind: s.kind, x, from: x.from };
    }
  }
}

function magnitudeOf(f: Found): Cents {
  switch (f.kind) {
    case 'provisionAtTarget':
      return adjustmentMagnitude.provisionAtTarget(f.x);
    case 'goalReached':
      return adjustmentMagnitude.goalReached(f.x);
    case 'payoutAdjustment':
      return adjustmentMagnitude.payoutAdjustment(f.x);
    case 'deficitCatchUp':
      return adjustmentMagnitude.deficitCatchUp(f.x);
    case 'cushionCut':
      return adjustmentMagnitude.cushionCut(f.x);
    case 'bufferFull':
      return adjustmentMagnitude.bufferFull(f.x);
    case 'bufferSpent':
      return adjustmentMagnitude.bufferSpent(f.x);
  }
}

/**
 * Ce que tout geste qui répond vérifie et prépare : la proposition naît à la date de lecture, et
 * aucune réponse n'y vaut (point 8) ; la réponse qu'il écrira, et le lissage d'une réponse qui ne vaut
 * plus, que la nouvelle remplace.
 */
export function prepareAdjustment(ledger: Ledger, today: ISODate, s: AdjustmentSubject, response: AdjustmentResponse) {
  const found = proposalNow(ledger, today, s);
  const magnitude = magnitudeOf(found);
  const r = adjustmentReading(ledger, today);
  if (validAnswer(r, s, magnitude, found.from, found.kind !== 'cushionCut' || found.x.cuts.length > 0)) throw dejaRepondue();
  // Le rattrapage d'une remise à zéro ne se lit plus que pour être retiré (#666, point 8).
  if (deficitWiped(ledger, today, s)) throw absente();
  const id = adjustmentSubjectAnswerId(s);
  const ancienne = r.answers.get(id);
  const retired =
    ancienne?.operationId && r.operations.has(ancienne.operationId)
      ? { operationId: ancienne.operationId, subOperationIds: alive(ledger.subOperations).filter((x) => x.operationId === ancienne.operationId).map((x) => x.id) }
      : undefined;
  const subject =
    s.kind === 'deficitCatchUp'
      ? { tirelireId: s.tirelireId, ...(found.kind === 'deficitCatchUp' && found.x.needId ? { needId: found.x.needId } : {}) }
      : s.kind === 'cushionCut'
        ? { periodStart: s.periodStart }
        : { needId: s.needId };
  const answer: AdjustmentAnswer = { id, kind: s.kind, ...subject, response, magnitude, date: today };
  return { found, answer, ...(retired ? { retired } : {}) };
}

const dejaRepondue = () => new EditError('Cette proposition a déjà une réponse : rien n’a été écrit.');

const isCorrection = <S extends AdjustmentSubject | CorrectionSubject>(s: S): s is Extract<S, CorrectionSubject> => s.kind in LIBELLES_CORRIGER || s.kind === 'placementAdjustment';

function needAndTirelire(ledger: Ledger, needId: Id): { need: Need; e: Tirelire } {
  const need = alive(ledger.needs).find((n) => n.id === needId);
  if (!need) throw new EditError('Objectif introuvable.');
  const e = alive(ledger.tirelires).find((t) => t.id === need.tirelireId);
  if (!e) throw new EditError('Tirelire introuvable.');
  return { need, e };
}

/**
 * Accepte une proposition d'ajustement (points 2 à 7) : rend ce qu'il faut écrire — le lissage ou les
 * nouvelles versions qu'elle propose, et la réponse acceptée. Refusé, sans rien rendre à écrire, si la
 * proposition ne naît pas à la date de lecture, si une réponse y vaut, ou si le geste ne lui va pas.
 * Ce que le réel contredit (#574) rend ce que son acceptation change du budget, sans réponse à enregistrer.
 */
export function acceptAdjustment(ledger: Ledger, today: ISODate, s: CorrectionSubject, choice?: AdjustmentAcceptance): CorrectionWrite;
export function acceptAdjustment(ledger: Ledger, today: ISODate, s: AdjustmentSubject, choice?: AdjustmentAcceptance): AdjustmentWrite;
export function acceptAdjustment(ledger: Ledger, today: ISODate, s: AdjustmentSubject | CorrectionSubject, choice?: AdjustmentAcceptance): AdjustmentWrite | CorrectionWrite;
export function acceptAdjustment(ledger: Ledger, today: ISODate, s: AdjustmentSubject | CorrectionSubject, choice: AdjustmentAcceptance = { gesture: 'accept' }): AdjustmentWrite | CorrectionWrite {
  if (isCorrection(s)) {
    if (choice.gesture !== 'accept') throw new EditError('Ce geste n’accepte pas cette proposition : accept.');
    return acceptContradicted(ledger, today, s);
  }
  const offerts = LIBELLES_ACCEPTER[s.kind].map((o) => o.gesture);
  if (!offerts.includes(choice.gesture)) throw new EditError(`Ce geste n’accepte pas cette proposition : ${offerts.join(' ou ')}.`);
  const { found, answer, retired } = prepareAdjustment(ledger, today, s, 'accepted');
  const out: AdjustmentWrite = { answer, needs: [], patch: emptyPatch(), ...(retired ? { retired } : {}) };
  const lissage = (e: Tirelire, nom: string, parts: SmoothingPart[]) => {
    const { patch, operationId } = smoothingPatch(ledger, e, `Lissage — ${nom}`, parts);
    out.patch = patch;
    out.answer = { ...answer, operationId };
  };
  switch (found.kind) {
    case 'provisionAtTarget': {
      // Point 2 : `s` parts de moins la croisière, au premier jour de chaque période suspendue.
      const { need, e } = needAndTirelire(ledger, found.x.needId);
      const startDay = ledger.settings.periodStartDay;
      const parts: SmoothingPart[] = [];
      for (let p = budgetPeriodContaining(found.from, startDay); parts.length < found.x.periods; p = nextPeriod(p, startDay)) parts.push({ date: p.start, amount: -found.x.cruise });
      lissage(e, needName(need, e), parts);
      break;
    }
    case 'goalReached': {
      // Point 3 : arrêter sa dotation, ou relever sa cible au-delà de celle en vigueur.
      const { need } = needAndTirelire(ledger, found.x.needId);
      if (choice.gesture === 'raiseTarget') {
        if (!Number.isInteger(choice.target) || choice.target <= found.x.target)
          throw new EditError(`La nouvelle cible doit dépasser la cible en vigueur, ${formatCents(found.x.target)} : rien n’a été écrit.`);
        out.needs = newVersion(ledger, need, found.from, { amount: choice.target });
      } else out.needs = newVersion(ledger, need, found.from, { monthlyAmount: 0 });
      break;
    }
    case 'payoutAdjustment': {
      // Point 4 : le montant déclaré que donne la part proposée.
      const { need } = needAndTirelire(ledger, found.x.needId);
      const { season } = found.x;
      const flow = season && alive(ledger.plannedFlows).find((f) => f.id === season.flowId);
      if (season?.stopsOn) {
        const closed = { ...need, activeTo: season.stopsOn };
        const stopped = stoppedSuccessor(ledger, today, need, closed);
        out.needs = stopped ? [stopped, closed] : [closed];
      } else out.needs = newVersion(ledger, need, found.from, { amount: found.x.proposedAmount });
      // Une saison change aussi le total de son revenu, ou l'arrête (#626, point 7).
      if (season && flow) out.flows = [season.stopsOn ? { ...flow, activeTo: season.stopsOn } : { ...flow, amount: season.proposedMonth }];
      break;
    }
    case 'deficitCatchUp': {
      // Point 5 : une part, du déficit, sur la tirelire, à la date de la proposition.
      const e = alive(ledger.tirelires).find((t) => t.id === found.x.tirelireId);
      if (!e) throw new EditError('Tirelire introuvable.');
      lissage(e, found.x.needName ?? e.name, [{ date: found.x.date, amount: found.x.deficit }]);
      break;
    }
    case 'cushionCut': {
      // Point 6 : toutes les coupes d'un seul geste, chacune une nouvelle version à la croisière proposée.
      out.needs = cutNeeds(ledger, found.x.cuts, found.from);
      if (out.needs.length === 0) throw new EditError('Aucune mise de côté ne peut être baissée : rien n’a été écrit.');
      break;
    }
    case 'bufferFull':
    case 'bufferSpent': {
      // D98 : la part s'arrête ou reprend, le montant pour l'année reste le même.
      const { need } = needAndTirelire(ledger, found.x.needId);
      out.needs = newVersion(ledger, need, found.from, { monthlyAmount: 0 });
      if (found.kind === 'bufferSpent') delete out.needs.at(-1)!.monthlyAmount;
      break;
    }
  }
  return out;
}

/** Ce qui ramène un besoin à cette croisière. Un matelas (D06, D98) : son montant pour l'année, donc son plafond, baisse ; à zéro, sa part s'arrête et son montant reste. */
function lowered(need: Need, cruise: Cents): Partial<Need> {
  if (need.kind === 'goal') return { monthlyAmount: cruise };
  if (need.kind === 'buffer') return cruise === 0 ? { monthlyAmount: 0 } : { amount: cruise * 12 };
  // Un nombre entier de mois `N` (mois, années) : `N` croisières exactement, pour qu'aucun reste d'arrondi ne fasse demander plus à une période (D29, D96).
  const mois = need.periodicity ? monthsOf(need.periodicity) : 1;
  return { amount: Number.isInteger(mois) ? cruise * mois : amountForCruise(need, cruise) };
}

/** Les nouvelles versions des besoins qu'une marge sous le coussin baisse à partir de `from` ; un besoin qui n'y est plus en vigueur n'en a pas. */
export function cutNeeds(ledger: Ledger, cuts: readonly CushionCut[], from: ISODate): Need[] {
  return cuts.flatMap((cut) => {
    const need = alive(ledger.needs).find((n) => n.id === cut.needId);
    if (!need || !needActive(need, from)) return [];
    return newVersion(ledger, need, from, lowered(need, cut.proposedCruise));
  });
}

/**
 * Point 15 : le plus grand montant déclaré entier, en centimes (D89), dont la croisière ne dépasse
 * pas `cruise`. La croisière croît avec le montant ; on cherche par dichotomie, ce qui vaut pour
 * toute périodicité, y compris en semaines ou en jours, qui ne comptent pas un nombre entier de mois.
 */
export function amountForCruise(need: Need, cruise: Cents): Cents {
  const croisiere = (amount: Cents) => needCruise({ ...need, amount });
  if (croisiere(0) > cruise) return 0;
  let lo = 0; // croisière(lo) <= cruise
  let hi = 1;
  while (croisiere(hi) <= cruise) {
    lo = hi;
    hi *= 2;
  }
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (croisiere(mid) <= cruise) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Accepte ce que le réel contredit : un refus qui tient l'interdit (#748) ; un refus qui ne tient plus part avec lui, sinon il pourrait taire une contradiction du budget corrigé. */
function acceptContradicted(ledger: Ledger, today: ISODate, s: CorrectionSubject): CorrectionWrite {
  const w = acceptCorrection(ledger, today, s);
  if (s.kind === 'flowAdjustment') return w;
  const r = adjustmentReading(ledger, today);
  const id = s.kind === 'placementAdjustment' ? adjustmentAnswerId(s.kind, s.tirelireId) : adjustmentSubjectAnswerId(s);
  if (!r.answers.has(id)) return w;
  if (s.kind !== 'placementAdjustment' && standingRefusal(r, s, correctionNow(ledger, today, s)!)) throw dejaRepondue();
  return { ...w, removed: [{ key: 'adjustmentAnswers', id }] };
}

/** Refuse une proposition d'ajustement (point 7) : une réponse refusée, qui n'est pas une opération et ne change rien au budget. */
export function refuseAdjustment(ledger: Ledger, today: ISODate, s: RefusableSubject): AdjustmentWrite {
  if (!isCorrection(s)) {
    const { answer, retired } = prepareAdjustment(ledger, today, s, 'refused');
    return { answer, needs: [], patch: emptyPatch(), ...(retired ? { retired } : {}) };
  }
  const p = correctionNow(ledger, today, s);
  if (!p) throw absente();
  if (standingRefusal(adjustmentReading(ledger, today), s, p)) throw dejaRepondue();
  const { kind, ...subject } = s;
  return { answer: { id: adjustmentSubjectAnswerId(s), kind, ...subject, response: 'refused', magnitude: correctionMagnitude(p), date: today }, needs: [], patch: emptyPatch() };
}

/**
 * Ce que retirer une réponse retire (point 9) : la réponse, et pour une acceptation écrite comme un
 * lissage sa saisie et ses sous-opérations (« Retirer le lissage ») ; un refus, seul (« Revenir sur le
 * refus »). Une acceptation écrite comme une nouvelle version d'un besoin ne se retire pas ainsi :
 * elle se révise comme toute version, à l'écran Tirelires (D51).
 */
export function withdrawnAdjustmentAnswer(ledger: Ledger, answerId: Id): { answerId: Id; operationId?: Id; subOperationIds: Id[] } {
  const answer = alive(ledger.adjustmentAnswers ?? []).find((a) => a.id === answerId);
  if (!answer) throw new EditError('Réponse introuvable.');
  if (answer.response === 'refused') return { answerId, subOperationIds: [] };
  if (!answer.operationId)
    throw new EditError('Cette acceptation a changé le budget par une nouvelle version d’un objectif : elle se révise à l’écran Tirelires, comme toute version.');
  const subOperationIds = alive(ledger.subOperations)
    .filter((x) => x.operationId === answer.operationId)
    .map((x) => x.id);
  return { answerId, operationId: answer.operationId, subOperationIds };
}
