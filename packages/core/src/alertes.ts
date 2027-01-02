/**
 * Les alertes d'un fichier (#463) : ce que l'application signale sur sa base, lue en mémoire (D88),
 * pour une lecture — une date de lecture (D52) et des périodes budgétaires lues, consécutives. Les
 * écrans qui montrent ces alertes les prennent d'ici, et la skill de #451 les rend telles quelles :
 * une seule source pour ce qui est signalé (principe 13, D78). Le cœur calcule, l'interface affiche
 * (D89) : les seuils, les fenêtres, les périodes et les dates de lecture sont ici, et rien d'autre.
 *
 * Aucun calcul propre (point 4) : chaque genre vient du calcul du cœur qui le fait — le plan de chaque
 * période lue (`readBudgetPeriod`, lu comme l'écran Plan le lit), les échéances en manque
 * (`dueDateShortfalls`), les attendus non reçus (`missingFlows`), ceux auxquels une opération répond hors de la fenêtre (`outsideWindowFlows`, #951), les reprises proposées
 * (`proposeMatches`), les paires de virement interne à confirmer (`proposeInternalTransfers`), les
 * virements qui peuvent devenir un ordre (`transfersToOrder`), ceux à répartir entre les tirelires de leur
 * compte (`transferSplits`, #817), les propositions que le réel tire du
 * budget (`dateProposals`, `cushionProposal`, #478, D96) et celles de ce qu'il contredit durablement — un
 * besoin récurrent, une échéance payée, un placement (`contredits.ts`, #574), un flux (`flux-contredits.ts`, #575) —, les réserves en attente (`readReserves`, #665) —, et ses
 * montants et ses dates sont ceux que ce calcul rend, portés à part du message : qui lit l'alerte n'a
 * rien à extraire du message ni à recalculer (point 3).
 *
 * Rien ne s'écrit (I10, D89 : « jamais stocker ce qui se recalcule ») : la fonction ne fait que lire,
 * et aucune proposition qu'elle rend ne s'applique, pas même une reprise que D12 dit automatique.
 */
import { lectureUnie } from './copies.js';
import type { Cents, Id, ISODate, Ledger, Operation, Tirelire, PlannedFlow } from './model.js';
import { alive, shownLabel } from './model.js';
import { addDays, diffDays, shortDate } from './dates.js';
import { formatCents } from './money.js';
import { budgetPeriodContaining, nextPeriod, type Period } from './periods.js';
import { PLAN_WARNING_CODES, type Plan, type PlanWarning } from './plan.js';
import type { ClosedAccountRef, ClosedAccountRemainder } from './comptes-clos.js';
import { readBudgetPeriod, shortfallsWithin, type BudgetPeriodReading } from './lecture-budget.js';
import { dueDateShortfalls, shortfallsForPeriod, type DueDateShortfall } from './shortfall.js';
import { doubtedOccurrences, missingFlows, notReceivedFlows, occurrenceKey, outsideWindowFlows, proposeInternalTransfers, proposeMatches, type MatchProposal, type MissingFlow, type OccurrenceProposal, type OutsideWindowFlow } from './matching.js';
import { sameOperationPairs, type SamePair } from './paires.js';
import { countedLines, liveSubOperations } from './suboperations.js';
import { transfersToOrder } from './ordre-depuis-virement.js';
import { transferDoubts } from './retours-virement.js';
import { transferSplits, type TransferSplit } from './virement-cumule.js';
import { transferRepartitionDoubts, type TransferRepartitionDoubt } from './virement-partage.js';
import {
  dateProposals,
  type CushionProposal,
  type DeficitProposal,
  type BufferFullProposal,
  type BufferSpentProposal,
  type GoalReachedProposal,
  type PayoutAdjustmentProposal,
  type ProvisionAtTargetProposal,
  type SeasonShortfall,
} from './propositions.js';
import { awaitingReserves, bilanPeriods, readReserves, type AwaitingReserve, type ReserveReading } from './reserves.js';
import { adjustmentMagnitude, adjustmentReading, adjustmentState, correctionState, refusableState, upcomingCushionProposal, deficitWiped, type AdjustmentReading, type AdjustmentState, type CorrectionState } from './ajustements.js';
import {
  dueDateAdjustments,
  placementAdjustments,
  recurringAdjustments,
  placementState,
  lifestyleGaps,
  type LifestyleGap,
  type DueDateAdjustmentProposal,
  type PlacementAdjustmentProposal,
  type RecurringAdjustmentProposal,
  type RefusableCorrection,
  type CorrectionSubject,
} from './contredits.js';
import { ATTENDUS_AVANT, flowAdjustments, type FlowAdjustmentProposal } from './flux-contredits.js';
import { placementText } from './balances.js';
import { enLecture } from './lecture-gardee.js';

/** Au-delà de ce nombre de jours entre la dernière opération connue et la date de lecture, l'historique est en retard. */
const JOURS_AVANT_RETARD = 15;
/** La fenêtre des reprises proposées, autour de la période qui contient la date de lecture (D12). */
const REPRISES_AVANT = 400;
const REPRISES_APRES = 40;
/** La lecture : la date de lecture, et les périodes lues. */
export interface AlertReading {
  /** La date de lecture (D52), celle que tous les écrans suivent (« Lecture au … »). */
  today: ISODate;
  /** Une date de la première période lue ; sans elle, la période qui contient la date de lecture. */
  from?: ISODate;
  /** Le nombre de périodes lues, consécutives, à partir de la première : 1 par défaut. */
  count?: number;
}

interface Said {
  /** La phrase qui dit l'alerte, en français, au vouvoiement (D85). */
  message: string;
}

/** Une alerte qui tient à une période lue. */
interface InPeriod {
  period: Period;
}

// ── À la date de lecture, quelles que soient les périodes lues ────────────────────────────────

/** L'historique s'arrête loin derrière la date de lecture (point 5). */
export interface StaleHistoryAlert extends Said {
  code: 'staleHistory';
  /** La date de la dernière opération connue, vivante, tous comptes et toutes origines confondus. */
  lastOperationDate: ISODate;
  /** Le nombre de jours entre elle et la date de lecture. */
  days: number;
}

/** Une tirelire dont le compte où elle se range n'est pas un compte vivant (point 6). */
export interface OrphanTirelireAlert extends Said {
  code: 'orphanTirelire';
  tirelireId: Id;
  tirelireName: string;
  /** Le compte visé, quand il y en a un : le premier du placement, ou le compte principal. */
  accountId?: Id;
}

/** Une opération, par ce que l'application en montre. */
export interface AlertOperation {
  id: Id;
  label: string;
  accountId: Id;
  date: ISODate;
  amount: Cents;
}

/** Des opérations vivantes à l'état « non traitée » (point 7, D22). */
export interface UntreatedOperationsAlert extends Said {
  code: 'untreatedOperations';
  count: number;
  operations: AlertOperation[];
}

/**
 * Une reprise que la sélection des flux propose (point 8, D12, D88) : la proposition elle-même
 * (`MatchProposal`, ce que l'application applique au geste de l'utilisateur), avec les noms que
 * l'application montre.
 */
export interface MatchProposalAlert extends Said, MatchProposal {
  code: 'matchProposal';
  operationLabel: string;
  operationDate: ISODate;
  operationAmount: Cents;
  flowName: string;
  /** Le libellé de la saisie qu'elle reprendrait, quand une saisie corrige ou masque déjà l'occurrence. */
  resumedOperationLabel?: string;
  /** L'occurrence ne serait pas reçue sans la proposition : la fin de sa fenêtre, close (#836). */
  windowEnd?: ISODate;
}

/**
 * Une paire possible de virement interne, à confirmer (#488, point 3) : un débit et un crédit de deux
 * comptes, de montants opposés, que l'appariement automatique n'a pas formée (`proposeInternalTransfers`).
 */
export interface TransferPairProposalAlert extends Said {
  code: 'transferPairProposal';
  debitId: Id;
  creditId: Id;
  debit: AlertOperation;
  credit: AlertOperation;
}

/** Une part d'une ventilation, telle qu'une proposition la montre. */
export interface AlertPart {
  categoryId?: Id;
  tirelireId?: Id;
  amount: Cents;
}

/** Une opération d'une paire, avec ce qui la classe. */
export interface SamePairOperation extends AlertOperation {
  /** Le compte de l'autre côté de son virement interne. */
  transferAccountId?: Id;
  /** Sa ventilation, telle qu'elle compte (`countedLines`). */
  parts: AlertPart[];
}

/**
 * La même opération, peut-être, importée de deux sources sur deux instances (#578 ; `sameOperationPairs`) :
 * à rapprocher ou à dire distinctes. `choice` : les deux sont verrouillées et classées autrement, et
 * accepter demande laquelle garde son classement ; `obvious` : elle s'accepte avec les autres évidentes, d'un geste.
 */
export interface SamePairProposalAlert extends Said, SamePair {
  code: 'samePairProposal';
  /** Les deux, dans l'ordre de `firstId` et `secondId`. */
  operations: [SamePairOperation, SamePairOperation];
}

/** Un compte du foyer proposé pour une opération (#533, point 9) : son identifiant, son nom, ce qui le désigne. */
export interface TransferAccountOption {
  accountId: Id;
  accountName: string;
  /** `depuis` pour un crédit, `vers` pour un débit. */
  direction: 'depuis' | 'vers';
  /** Ce qui désigne le compte, puis si les calculs le retiennent (point 4). */
  reasons: string[];
  /** Les calculs le retiennent en attendant votre choix (point 6). */
  retained: boolean;
}

/**
 * Une opération importée dont le libellé désigne un ou plusieurs comptes du foyer, proposée comme
 * virement interne avec chacun (#533, points 1 à 4, 9 ; `transferDoubts`) : le doute, ses options, la
 * plus probable d'abord, et le compte que les calculs retiennent en attendant le choix, s'il y en a un.
 */
export interface TransferAccountProposalAlert extends Said {
  code: 'transferAccountProposal';
  operationId: Id;
  operation: AlertOperation;
  options: TransferAccountOption[];
  retainedAccountId?: Id;
}

/** Une opération qui peut devenir l'ordre permanent d'un compte d'accueil (point 9, #434, #435). */
export interface TransferToOrderAlert extends Said {
  code: 'transferToOrder';
  operationId: Id;
  operationLabel: string;
  date: ISODate;
  /** Le montant de l'opération, signé comme elle : négatif, débit du compte principal. */
  amount: Cents;
  accountId: Id;
  accountName: string;
}

/** Un virement importé dont le montant n'est pas celui de l'ordre, ou un retour du compte vers le compte principal (`takenBack`, #823) : sa répartition entre les tirelires du compte, à valider (D21, #817). */
export interface TransferSplitAlert extends Said, TransferSplit {
  code: 'transferSplit';
}

/** Un virement dont les deux lignes ont chacune une répartition décidée, différente de l'autre (#857, point 12) : laquelle garder. */
export interface TransferRepartitionDoubtAlert extends Said, TransferRepartitionDoubt {
  code: 'transferRepartitionDoubt';
}

/** Une échéance en manque, ou déjà répondue (point 10, principe 1.4, D88, #184). */
export interface DueDateShortfallAlert extends Said, DueDateShortfall {
  code: 'dueDateShortfall';
  /** Les périodes lues dont le plan la signale (`shortfallsForPeriod`), par leur clé. */
  signaledIn: string[];
  /** Sa date tombe dans les périodes lues (#320). */
  inReading: boolean;
}

/**
 * Une réserve en attente (#665, D48, D96) : elle avance sa part de versement en attendant l'argent prévu.
 * Une fois par réserve, pour son premier passage sous zéro qui touche une des périodes lues ; ni geste, ni réponse.
 */
export interface AwaitingReserveAlert extends Said, AwaitingReserve {
  code: 'awaitingReserve';
}

/** Une provision qui a sa cible deux périodes de suite : suspendre sa dotation (#478, point 3, D96). */
export interface ProvisionAtTargetAlert extends Said, ProvisionAtTargetProposal, AdjustmentState {
  code: 'provisionAtTarget';
}

/** Un objectif atteint deux périodes de suite : l'arrêter, ou en relever la cible (#478, point 4, D60, D96). */
export interface GoalReachedAlert extends Said, GoalReachedProposal, AdjustmentState {
  code: 'goalReached';
}

/** Une réserve qui ne tiendra pas : ajuster la part du versement (#478, point 5, D48, D96). */
export interface PayoutAdjustmentAlert extends Said, PayoutAdjustmentProposal, AdjustmentState {
  code: 'payoutAdjustment';
}

/** Le déficit d'une tirelire, qui gêne ou qui dure : le rattraper (#478, point 6, D53, D88, D96). */
export interface DeficitCatchUpAlert extends Said, DeficitProposal, AdjustmentState {
  code: 'deficitCatchUp';
}

/** Un matelas plein deux périodes de suite : arrêter sa part (#756, D98). */
export interface BufferFullAlert extends Said, BufferFullProposal, AdjustmentState {
  code: 'bufferFull';
}

/** Un matelas entamé deux périodes de suite, sa part arrêtée : la reprendre (#756, D98). */
export interface BufferSpentAlert extends Said, BufferSpentProposal, AdjustmentState {
  code: 'bufferSpent';
}

/** Une dotation qui a changé et que les dépenses dépassent : le train de vie à tenir (#57, D96). Ni réponse, ni écriture. */
export interface LifestyleAlert extends Said, LifestyleGap {
  code: 'lifestyle';
}

/** Un besoin récurrent que les dépenses contredisent : porter la dotation de sa tirelire à ce qu'elles demandent, ou l'arrêter (#574, points 1 à 5, D96). */
export interface RecurringAdjustmentAlert extends Said, RecurringAdjustmentProposal, AdjustmentState<Extract<RefusableCorrection, { kind: 'recurringAdjustment' }>> {
  code: 'recurringAdjustment';
}

/** Une échéance payée à un autre montant : le porter à ce qui a été payé (#574, points 6 à 8, D53, D96). */
export interface DueDateAdjustmentAlert extends Said, DueDateAdjustmentProposal, AdjustmentState<Extract<RefusableCorrection, { kind: 'dueDateAdjustment' }>> {
  code: 'dueDateAdjustment';
}

/** Un placement que l'argent ne suit pas : demander à quoi il sert (#574, points 9 à 12, #930, D20, D38, D96). */
export interface PlacementAdjustmentAlert extends Said, PlacementAdjustmentProposal, AdjustmentState<Extract<CorrectionSubject, { kind: 'placementAdjustment' }>> {
  code: 'placementAdjustment';
}

/** Un flux que sa dernière occurrence contredit : corriger son montant, sa date, ou l'arrêter (#575, D12, D51, D60, D96). */
export interface FlowAdjustmentAlert extends Said, FlowAdjustmentProposal, CorrectionState {
  code: 'flowAdjustment';
}

// ── Dans chaque période lue ──────────────────────────────────────────────────────────────────

/** Un avertissement du plan d'une période lue : le message que le Plan en montre, et ce que porte son code. */
type InPlan<T> = Said & InPeriod & T;

/**
 * Un besoin que les revenus de la période ne couvrent pas entièrement (`unfunded`, `reduced`), ou la
 * ligne propre à une tirelire (D96, #666), sans besoin.
 */
interface UncoveredNeed {
  needId?: Id;
  needName?: string;
  tirelireId: Id;
  tirelireName: string;
  /** La dotation demandée. */
  requested: Cents;
  /** Ce que les revenus en couvrent. */
  funded: Cents;
  /** Ce qu'ils n'en couvrent pas. */
  uncovered: Cents;
}

/** Un avertissement du plan de la période (point 11), avec le message que le Plan en montre, selon son code. */
export type PlanWarningAlert =
  | InPlan<{ code: 'noIncome' }>
  | InPlan<{
      code: 'negativeMargin';
      /** Ce qui manque aux revenus, charges fixes déduites, pour couvrir les dotations demandées. */
      missing: Cents;
    }>
  | InPlan<{ code: 'belowCushion'; margin: Cents; cushion: Cents }>
  | InPlan<UncoveredNeed & { code: 'unfunded' }>
  | InPlan<UncoveredNeed & { code: 'reduced' }>
  | InPlan<{
      code: 'payoutShort';
      needId: Id;
      needName: string;
      tirelireId: Id;
      tirelireName: string;
      /** Ce que la réserve retient pour le versement au début de la période (D29). */
      held: Cents;
      /** Sa part déclarée pour la période (D48), que la réserve ne porte plus. */
      cruise: Cents;
    }>
  | InPlan<{
      code: 'principalOverdrawn';
      accountId: Id;
      accountName: string;
      /** Le non affecté du compte principal, négatif. */
      unallocated: Cents;
    }>
  | InPlan<{
      code: 'settlementBlocked';
      accountId: Id;
      accountName: string;
      /** Le règlement bloqué, signé comme le plan le calcule : positif du principal vers le tiers. */
      amount: Cents;
    }>
  | InPlan<{
      code: 'bankOrderDrift';
      accountId: Id;
      accountName: string;
      /** Le montant de l'ordre enregistré : la somme mensuelle des ordres vers ce compte. */
      recorded: Cents;
      /** Ce que le budget demande ; zéro quand il ne demande plus rien. */
      requested: Cents;
      accountRetired: boolean;
      /** La clôture d'un compte clos (#12) ; absente des autres. */
      accountClosedOn?: ISODate;
      /** L'ordre, quand le compte en a plusieurs et que chacun se lit pour lui-même (#844) : `recorded` et `requested` sont les siens, par mois. */
      flowId?: Id;
      flowName?: string;
      /** Ses parts dont l'écart se signale, par mois (#844). */
      parts?: Array<{ tirelireId: Id; tirelireName: string; recorded: Cents; requested: Cents; tirelireRetired: boolean }>;
    }>
  | InPlan<{
      code: 'tirelireInNoOrder';
      accountId: Id;
      accountName: string;
      tirelireId: Id;
      tirelireName: string;
      /** Ce que le budget lui demande sur ce compte, par mois, et qu'aucun des ordres rangés ne porte (#844). */
      amount: Cents;
    }>
  | InPlan<{ code: 'closedAccountPlacement'; tirelireId: Id; tirelireName: string; /** Les comptes clos où elle est encore placée (#12). */ accounts: ClosedAccountRef[] }>
  | InPlan<{ code: 'closedAccountFlow'; flowId: Id; flowName: string; /** Les comptes clos que ce flux désigne encore (#12). */ accounts: ClosedAccountRef[] }>
  | InPlan<{ code: 'closedAccountBalance' } & Omit<ClosedAccountRemainder, 'message'>>
  | InPlan<{
      code: 'bankOrderPartDrift';
      accountId: Id;
      accountName: string;
      tirelireId: Id;
      tirelireName: string;
      /** Sa part enregistrée, par mois. */
      recorded: Cents;
      /** Ce que le budget lui demande ; zéro pour une tirelire retirée. */
      requested: Cents;
      tirelireRetired: boolean;
    }>;

/** Le solde prévu d'un compte réel ou d'une tirelire passe sous zéro dans une période à venir (point 12, D52, D88). */
export type ForecastShortfallAlert = Said &
  InPeriod & {
    code: 'forecastShortfall';
    /** Le point le plus bas du solde prévu, négatif. */
    amount: Cents;
    /** Sa date. */
    date: ISODate;
  } & ({ accountId: Id; accountName: string } | { tirelireId: Id; tirelireName: string });

/** La marge déclarée d'une période sous le coussin : baisser des dotations (#478, point 7, D06, D96). */
export interface CushionCutAlert extends Said, CushionProposal, AdjustmentState {
  code: 'cushionCut';
  /** Le début de ce qu'elle change : la période lue si elle commence après la date de lecture, sinon la période qui suit la date de lecture (#547). */
  from: ISODate;
}

// ── Sur l'ensemble de la lecture ─────────────────────────────────────────────────────────────

/** Une opération qui se propose encore pour un attendu non reçu, avec sa note et son libellé (#549, point 10). */
export interface MissingFlowOption extends OccurrenceProposal {
  operationLabel: string;
}

/** Une occurrence d'un flux attendue, non reçue (point 13, D12, D88), avec les opérations qui se proposent encore pour elle, s'il y en a. */
export interface MissingFlowAlert extends Said, MissingFlow {
  code: 'missingFlow';
  proposals?: MissingFlowOption[];
}

/** Le geste qu'offre une occurrence à laquelle une opération répond hors de la fenêtre : la reprendre cette fois seulement (`resumeOccurrenceOnce`). */
export interface OutsideWindowOption {
  gesture: 'once';
  operationId: Id;
  /** Son nom à l'écran ; il dit laquelle, quand plusieurs répondent. */
  label: string;
}

/** Une occurrence à laquelle une opération répond hors de la fenêtre (#951, D12) : elle ne se dit pas « non reçue ». */
export interface OutsideWindowAlert extends Said, OutsideWindowFlow {
  code: 'outsideWindow';
  options: OutsideWindowOption[];
}

export type Alert =
  | StaleHistoryAlert
  | OrphanTirelireAlert
  | UntreatedOperationsAlert
  | MatchProposalAlert
  | TransferPairProposalAlert
  | SamePairProposalAlert
  | TransferAccountProposalAlert
  | TransferToOrderAlert
  | TransferSplitAlert
  | TransferRepartitionDoubtAlert
  | DueDateShortfallAlert
  | AwaitingReserveAlert
  | ProvisionAtTargetAlert
  | GoalReachedAlert
  | PayoutAdjustmentAlert
  | DeficitCatchUpAlert
  | BufferFullAlert
  | BufferSpentAlert
  | LifestyleAlert
  | RecurringAdjustmentAlert
  | DueDateAdjustmentAlert
  | PlacementAdjustmentAlert
  | FlowAdjustmentAlert
  | PlanWarningAlert
  | ForecastShortfallAlert
  | CushionCutAlert
  | MissingFlowAlert
  | OutsideWindowAlert;

export type AlertCode = Alert['code'];

/**
 * Chaque genre d'alerte, dans l'ordre de `readAlerts`, pour qui demande des genres par leur code (la
 * ligne de commande, #464). Le type l'oblige à les nommer tous et rien d'autre.
 */
export const ALERT_CODES = [
  'staleHistory',
  'orphanTirelire',
  'untreatedOperations',
  'matchProposal',
  'transferPairProposal',
  'samePairProposal',
  'transferAccountProposal',
  'transferToOrder',
  'transferSplit',
  'transferRepartitionDoubt',
  'dueDateShortfall',
  'awaitingReserve',
  'lifestyle',
  'provisionAtTarget',
  'goalReached',
  'payoutAdjustment',
  'deficitCatchUp',
  'bufferFull',
  'bufferSpent',
  'recurringAdjustment',
  'dueDateAdjustment',
  'placementAdjustment',
  'flowAdjustment',
  ...PLAN_WARNING_CODES,
  'forecastShortfall',
  'cushionCut',
  'missingFlow',
  'outsideWindow',
] as const satisfies readonly AlertCode[];
/** Rougit à la compilation si un genre d'alerte manque à `ALERT_CODES`. */
const _tousLesGenres: Exclude<AlertCode, (typeof ALERT_CODES)[number]> extends never ? true : never = true;
void _tousLesGenres;

/**
 * Le compte où se range une tirelire : son premier compte de placement (D38) ; sans placement, le
 * compte principal, où restent ses dotations (D29). `undefined` sans l'un ni l'autre.
 */
export function tirelireShelfAccount(ledger: Ledger, e: Tirelire): Id | undefined {
  if (e.placement.length > 0) return e.placement[0]!.accountId;
  return alive(ledger.accounts).find((a) => a.kind === 'principal')?.id;
}

/** Les périodes lues : la première contient `from`, ou la date de lecture ; les suivantes s'enchaînent. */
export function readPeriods(ledger: Ledger, reading: AlertReading): Period[] {
  const count = reading.count ?? 1;
  if (!Number.isInteger(count) || count < 1) throw new RangeError('Une lecture lit au moins une période, en nombre entier.');
  const startDay = ledger.settings.periodStartDay;
  const out: Period[] = [];
  for (let p = budgetPeriodContaining(reading.from ?? reading.today, startDay); out.length < count; p = nextPeriod(p, startDay)) out.push(p);
  return out;
}

/**
 * Les alertes du fichier pour cette lecture : à la date de lecture d'abord (points 5 à 10, puis les
 * propositions des points 3 à 6 de #478, puis celles de #574 et de #575), puis celles de chaque période lue, dans l'ordre des
 * périodes (points 11 et 12, puis la proposition du point 7 de #478), puis celles de l'ensemble
 * de la lecture (point 13) ; dans un même genre, dans l'ordre où l'écran qui les montre les montre.
 * `only` restreint le calcul aux genres qu'on demande, dans le même ordre.
 */
export function readAlerts<C extends AlertCode = AlertCode>(ledger: Ledger, reading: AlertReading, only?: readonly C[]): Array<Extract<Alert, { code: C }>> {
  return enLecture(ledger, () => lireLesAlertes(ledger, reading, only));
}

function lireLesAlertes<C extends AlertCode = AlertCode>(ledger: Ledger, reading: AlertReading, only?: readonly C[]): Array<Extract<Alert, { code: C }>> {
  const voulu = (c: AlertCode) => !only || (only as readonly AlertCode[]).includes(c);
  const today = reading.today;
  const periods = readPeriods(ledger, reading);
  const out: Alert[] = [];
  if (voulu('staleHistory')) out.push(...staleHistory(ledger, today));
  if (voulu('orphanTirelire')) out.push(...orphanTirelires(ledger));
  if (voulu('untreatedOperations')) out.push(...untreatedOperations(ledger));
  if (voulu('matchProposal')) out.push(...matchProposals(ledger, today));
  if (voulu('transferPairProposal')) out.push(...transferPairProposals(ledger));
  if (voulu('samePairProposal')) out.push(...samePairProposals(ledger));
  if (voulu('transferAccountProposal')) out.push(...transferAccountProposals(ledger));
  if (voulu('transferToOrder')) out.push(...transfersToOrderAlerts(ledger, today));
  if (voulu('transferSplit')) out.push(...transferSplitAlerts(ledger, today));
  if (voulu('transferRepartitionDoubt')) out.push(...transferRepartitionDoubtAlerts(ledger));
  if (voulu('dueDateShortfall')) out.push(...dueDateShortfallAlerts(ledger, today, periods));
  // Les réserves des périodes lues et de celles du Bilan, que lisent les propositions : une réserve dont
  // une période se tait a son point (#665).
  const reserves = voulu('awaitingReserve') || voulu('forecastShortfall') ? readReserves(ledger, today, [...periods, ...bilanPeriods(ledger, today)]) : undefined;
  // Les réponses aux propositions d'ajustement, lues une fois pour toutes les propositions (#547).
  const reponses = adjustmentReading(ledger, today);
  const propositions = PROPOSAL_CODES.some(voulu) || voulu('awaitingReserve') ? proposalAlerts(ledger, today, reponses) : [];
  if (reserves && voulu('awaitingReserve')) {
    // Une saison finie où il a manqué de l'argent parle seule, tant qu'on ne lui a pas répondu (#626, point 7).
    const parlent = new Set(propositions.flatMap((a) => (a.code === 'payoutAdjustment' && a.season && !a.answer ? [a.tirelireId] : [])));
    out.push(...awaitingReserveAlerts(ledger, reserves, today, periods).filter((a) => !parlent.has(a.tirelireId)));
  }
  if (voulu('lifestyle')) out.push(...lifestyleAlerts(ledger, today));
  out.push(...propositions.filter((a) => voulu(a.code)));
  if (voulu('recurringAdjustment')) out.push(...recurringAdjustmentAlerts(ledger, today, reponses).map(markAnswer));
  if (voulu('dueDateAdjustment')) out.push(...dueDateAdjustmentAlerts(ledger, today, reponses).map(markAnswer));
  if (voulu('placementAdjustment')) out.push(...placementAdjustmentAlerts(ledger, today));
  if (voulu('flowAdjustment')) out.push(...flowAdjustmentAlerts(ledger, today));
  if (PLAN_WARNING_CODES.some(voulu) || voulu('forecastShortfall') || voulu('cushionCut'))
    for (const p of periods) {
      const { plan, reading: lu } = readBudgetPeriod(ledger, p, today);
      for (const w of plan.warnings) if (voulu(w.code)) out.push(planWarningAlert(ledger, plan, lu, w));
      if (voulu('forecastShortfall')) out.push(...forecastShortfalls(plan, reserves!));
      if (voulu('cushionCut')) out.push(...cushionCutAlerts(plan, reponses));
    }
  if (voulu('missingFlow') || voulu('outsideWindow')) {
    // La correction qui nomme la seule opération reconnue dit déjà l'occurrence : un seul message (#836).
    const dites = new Set(flowAdjustments(ledger, today).flatMap((x) => (x.once ? [occurrenceKey(x.flowId, x.occurrenceDate)] : [])));
    const parle = (m: { flowId: Id; expectedDate: ISODate }) => !dites.has(occurrenceKey(m.flowId, m.expectedDate));
    const depuis = addDays(periods[0]!.start, -ATTENDUS_AVANT);
    if (voulu('missingFlow')) out.push(...sayMissing(ledger, missingFlows(ledger, depuis, today).filter(parle)));
    if (voulu('outsideWindow')) out.push(...sayOutsideWindow(outsideWindowFlows(ledger, depuis, today).filter(parle)));
  }
  return out as Array<Extract<Alert, { code: C }>>;
}

/**
 * Chaque occurrence attendue, non reçue, depuis `ATTENDUS_AVANT` jours avant `periodStart`, y compris celle dont une
 * correction du flux parle seule dans `readAlerts`, et celle à laquelle une opération répond hors de la fenêtre (#951) : pour le bloc « Attendu, pas reconnu » du rapport, qui ne change
 * pas, et pour les gestes qui y répondent (#836).
 */
export function missingFlowAlerts(ledger: Ledger, today: ISODate, periodStart: ISODate): MissingFlowAlert[] {
  return sayMissing(ledger, notReceivedFlows(ledger, addDays(periodStart, -ATTENDUS_AVANT), today));
}

function sayMissing(ledger: Ledger, missing: MissingFlow[]): MissingFlowAlert[] {
  const libelles = new Map(ledger.operations.map((o) => [o.id, shownLabel(o)]));
  const charges = chargeFlowIds(ledger);
  return missing.map(({ proposals, ...m }) => {
    const n = proposals?.length ?? 0;
    return {
      code: 'missingFlow',
      ...m,
      ...(proposals ? { proposals: proposals.map((p) => ({ ...p, operationLabel: libelles.get(p.operationId) ?? '' })) } : {}),
      message:
        `« ${m.name} », attendu le ${shortDate(m.expectedDate)} pour ${formatCents(m.amount)}, ${missingWords(charges.has(m.flowId))} : sa fenêtre s’est close le ${shortDate(m.windowEnd)}.` +
        (n ? ` ${n > 1 ? `${n} opérations se proposent` : '1 opération se propose'} encore pour lui.` : ''),
    };
  });
}

/** Le seul message d'une occurrence à laquelle une opération répond hors de la fenêtre, et son geste (#951). */
function sayOutsideWindow(flows: OutsideWindowFlow[]): OutsideWindowAlert[] {
  return flows.map((m) => {
    const plusieurs = m.operations.length > 1;
    const dites = m.operations.map((o) => {
      const ecart = Math.abs(o.operationAmount) - Math.abs(m.amount);
      return `« ${o.operationLabel} » le ${shortDate(o.operationDate)}, de ${formatCents(o.operationAmount)}${o.gap === undefined ? '' : ` (${formatCents(Math.abs(ecart))} de ${ecart > 0 ? 'plus' : 'moins'} que prévu)`}`;
    });
    return {
      code: 'outsideWindow',
      ...m,
      options: m.operations.map((o) => ({
        gesture: 'once' as const,
        operationId: o.operationId,
        label: plusieurs ? `Rapprocher « ${o.operationLabel} » du ${shortDate(o.operationDate)} cette fois seulement` : 'Rapprocher cette fois seulement',
      })),
      message:
        `« ${m.name} », attendu le ${shortDate(m.expectedDate)} pour ${formatCents(m.amount)} : ${plusieurs ? `${m.operations.length} opérations sont arrivées` : 'une opération est arrivée'} hors de la fenêtre, ${dites.join(' ; ')}. ` +
        `Si ${plusieurs ? 'l’une d’elles est la bonne' : 'c’est elle'}, rapprochez-la cette fois seulement : le flux ne change pas.`,
    };
  });
}

/** Un flux de charge : une sortie qui n'est pas un virement entre ses comptes (#838, point 1). Il se paie, il ne se reçoit pas. */
export const isChargeFlow = (flow: Pick<PlannedFlow, 'kind' | 'amount'>): boolean => flow.kind !== 'transfer' && flow.amount < 0;

const chargeFlowIds = (ledger: Ledger): Set<Id> => new Set(ledger.plannedFlows.filter(isChargeFlow).map((f) => f.id));

/** Ce qui se dit d'une occurrence attendue dont la fenêtre est close (#838, point 1). */
const missingWords = (charge: boolean): string => (charge ? 'n’est pas encore payé' : 'n’est pas reçu');

const PROPOSAL_CODES = ['provisionAtTarget', 'goalReached', 'payoutAdjustment', 'deficitCatchUp', 'bufferFull', 'bufferSpent'] as const;

/** Un besoin, et sa tirelire quand elle ne porte pas le même nom. */
const needAndTirelireText = (needName: string, tirelireName: string) => `« ${needName} »${needName !== tirelireName ? ` dans « ${tirelireName} »` : ''}`;

/** Les propositions qui se lisent à la date de lecture (#478, points 3 à 6), une fois chacune, quelles que soient les périodes lues. */
function proposalAlerts(ledger: Ledger, today: ISODate, r: AdjustmentReading): Alert[] {
  const p = dateProposals(ledger, today);
  const quoi = needAndTirelireText;
  const out: Alert[] = [];
  for (const x of p.provisionAtTarget)
    out.push({
      code: 'provisionAtTarget',
      ...x,
      ...adjustmentState(r, { kind: 'provisionAtTarget', needId: x.needId }, adjustmentMagnitude.provisionAtTarget(x), x.from),
      message: `La dépense à échéance ${quoi(x.needName, x.tirelireName)} retient déjà ${formatCents(x.held)} pour une cible de ${formatCents(x.target)} : à son échéance du ${shortDate(x.dueDate)}, elle aurait ${formatCents(x.excess)} de trop. Il vous est proposé de suspendre sa mise de côté de ${formatCents(x.cruise)} pendant ${x.periods} période${x.periods > 1 ? 's' : ''}, à partir du ${shortDate(x.from)} ; ${x.resumesOn ? `elle reprendrait le ${shortDate(x.resumesOn)}` : 'cette dépense n’arrive qu’une fois, et sa mise de côté ne reprendrait pas'}.`,
    });
  for (const x of p.goalReached)
    out.push({
      code: 'goalReached',
      ...x,
      ...adjustmentState(r, { kind: 'goalReached', needId: x.needId }, adjustmentMagnitude.goalReached(x), x.from),
      message: `L’objectif d’épargne ${quoi(x.needName, x.tirelireName)} est atteint : il retient ${formatCents(x.held)} pour une cible de ${formatCents(x.target)}. Il vous est proposé d’arrêter sa mise de côté de ${formatCents(x.cruise)} à partir du ${shortDate(x.from)}, ou d’en relever la cible.`,
    });
  for (const x of p.payoutAdjustment) {
    const etat = adjustmentState(r, { kind: 'payoutAdjustment', needId: x.needId }, adjustmentMagnitude.payoutAdjustment(x), x.from);
    if (x.season) {
      out.push({ code: 'payoutAdjustment', ...x, ...etat, options: etat.options.map((o) => (o.gesture === 'accept' ? { ...o, label: x.season!.stopsOn ? 'Arrêter ce revenu' : 'Ramener le total' } : o)), message: seasonMessage(x, x.season) });
      continue;
    }
    out.push({
      code: 'payoutAdjustment',
      ...x,
      ...etat,
      message:
        `La réserve de ${quoi(x.needName, x.tirelireName)} ne tiendra pas : son solde prévu passe sous zéro le ${shortDate(x.shortfallDate)}, et descend à ${formatCents(x.lowest.amount)} le ${shortDate(x.lowest.date)}. ` +
        (x.shortfallRemains
          ? `Aucune part ne le garde positif jusqu’au ${shortDate(x.horizonEnd)} : il vous est proposé de ramener sa part de ${formatCents(x.declaredPart)} à ${formatCents(x.proposedPart)} à partir du ${shortDate(x.from)}, et le manque demeure.`
          : `Il vous est proposé de ramener sa part de ${formatCents(x.declaredPart)} à ${formatCents(x.proposedPart)} par période à partir du ${shortDate(x.from)}, soit ${formatCents(x.proposedAmount)} pour sa périodicité.`),
    });
  }
  for (const x of p.deficitCatchUp) {
    const sujet = { kind: 'deficitCatchUp', tirelireId: x.tirelireId } as const;
    const etat = adjustmentState(r, sujet, adjustmentMagnitude.deficitCatchUp(x), x.date);
    // Sur une remise à zéro, seul un rattrapage accepté qui vaut encore se montre (#666, point 8).
    if (!etat.answer && deficitWiped(ledger, today, sujet)) continue;
    out.push({
      code: 'deficitCatchUp',
      ...x,
      ...etat,
      message: `La tirelire « ${x.tirelireName} » est en déficit de ${formatCents(x.deficit)}${x.reason === 'lasts' ? ' depuis deux périodes' : ', que ses mises de côté de la période ne comblent pas'}. Il vous est proposé de le rattraper par une part de lissage de ${formatCents(x.deficit)} le ${shortDate(x.date)}${x.needName ? `, sur « ${x.needName} »` : ''}.`,
    });
  }
  for (const x of p.bufferFull)
    out.push({
      code: 'bufferFull',
      ...x,
      ...adjustmentState(r, { kind: 'bufferFull', needId: x.needId }, adjustmentMagnitude.bufferFull(x), x.from),
      message: `Le matelas ${quoi(x.needName, x.tirelireName)} est plein : il retient ${formatCents(x.held)} pour un montant de l’année de ${formatCents(x.target)}. Il vous est proposé d’arrêter sa part de ${formatCents(x.cruise)} à partir du ${shortDate(x.from)} ; son montant reste le même.`,
    });
  for (const x of p.bufferSpent)
    out.push({
      code: 'bufferSpent',
      ...x,
      ...adjustmentState(r, { kind: 'bufferSpent', needId: x.needId }, adjustmentMagnitude.bufferSpent(x), x.from),
      message: `Le matelas ${quoi(x.needName, x.tirelireName)} est entamé : il retient ${formatCents(x.held)} sur ${formatCents(x.target)}, et sa part est arrêtée. Il vous est proposé de la reprendre, ${formatCents(x.part)} par période, à partir du ${shortDate(x.from)}.`,
    });
  return out.map(markAnswer);
}

/** Ce qu'une saison finie propose quand il y a manqué de l'argent (#626, point 7). */
function seasonMessage(x: PayoutAdjustmentProposal, s: SeasonShortfall): string {
  if (s.stopsOn)
    return `La saison de « ${s.flowName} », ${s.label}, n’a rien donné des ${formatCents(s.declared)} déclarés. Il vous est proposé d’arrêter ce revenu, et les ${formatCents(x.declaredPart)} par période qu’il verse au budget, le ${shortDate(s.stopsOn)}.`;
  return `La saison de « ${s.flowName} », ${s.label}, a donné ${formatCents(s.received)} sur les ${formatCents(s.declared)} déclarés : il a manqué ${formatCents(s.missing)}. Il vous est proposé de ramener son total de l’année de ${formatCents(s.annualTotal)} à ${formatCents(s.proposedAnnualTotal)}, soit de ${formatCents(x.declaredPart)} à ${formatCents(x.proposedPart)} par période à partir du ${shortDate(x.from)}.`;
}

// ── Ce que le réel contredit durablement (#574) ───────────────────────────────────────────────

function lifestyleAlerts(ledger: Ledger, today: ISODate): LifestyleAlert[] {
  const message = (x: LifestyleGap): string => {
    const venu = x.from <= today;
    const change =
      x.allotment === 0
        ? `La mise de côté pour « ${x.tirelireName} », ${formatCents(x.previousAllotment)} par période, ${venu ? 's’est arrêtée le' : 's’arrête le'} ${shortDate(x.from)} : il n’y a plus de budget pour cette dépense.`
        : `La mise de côté pour « ${x.tirelireName} » ${venu ? 'est' : 'sera'} de ${formatCents(x.allotment)} par période, au lieu de ${formatCents(x.previousAllotment)}, ${venu ? 'depuis le' : 'à partir du'} ${shortDate(x.from)}.`;
    const lue = x.period
      ? `Les dépenses, hors ponctuelles, ont été de ${formatCents(x.spending)} sur la période « ${x.period.label} ».`
      : `Les dépenses, hors ponctuelles, ont été de ${formatCents(x.spending)} par période en moyenne sur ${x.periods} périodes.`;
    const effort = `${x.allotment === 0 ? 'Pour vous y tenir' : 'Pour tenir ce budget'}, dépensez ${formatCents(x.reduction)} de moins par période.`;
    const c = x.current;
    const enCours = c
      ? ` Depuis le ${shortDate(c.start)}, ${formatCents(c.spent)} dépensés, connus jusqu’au ${shortDate(c.knownUntil)} : ` +
        (c.remaining >= 0 ? `il reste ${formatCents(c.remaining)} jusqu’au ${shortDate(c.end)}.` : `la mise de côté est dépassée de ${formatCents(-c.remaining)}.`)
      : '';
    return `${change} ${lue} ${effort}${enCours}`;
  };
  return lifestyleGaps(ledger, today).map((x) => ({ code: 'lifestyle', ...x, message: message(x) }));
}

function recurringAdjustmentAlerts(ledger: Ledger, today: ISODate, r: AdjustmentReading): RecurringAdjustmentAlert[] {
  return recurringAdjustments(ledger, today).map((x) => ({
    code: 'recurringAdjustment',
    ...x,
    ...refusableState(r, { kind: 'recurringAdjustment', tirelireId: x.tirelireId }, { kind: 'recurringAdjustment', x }),
    message:
      (x.noOperation
        ? `Rien n’a été dépensé sur « ${x.tirelireName} » pendant ses ${x.periods} dernières périodes complètes, ${formatCents(x.average)} en moyenne, pour ${formatCents(x.allotment)} à mettre de côté par période. `
        : `Les dépenses de « ${x.tirelireName} » ${x.average > x.allotment ? 'dépassent' : 'restent sous'} sa mise de côté : ${formatCents(x.average)} par période en moyenne${x.average === 0 ? ', hors ponctuelles' : ''}, sur les ${x.periods} dernières périodes complètes, pour ${formatCents(x.allotment)} à mettre de côté. `) +
      `Il vous est proposé ${x.proposedAllotment === 0 ? 'd’arrêter cette mise de côté, en la portant' : 'de porter cette mise de côté'} de ${formatCents(x.allotment)} à ${formatCents(x.proposedAllotment)} par période à partir du ${shortDate(x.from)}.` +
      (x.periods < 6 ? ` ${x.periods} périodes, c’est peu pour conclure.` : ''),
  }));
}

function dueDateAdjustmentAlerts(ledger: Ledger, today: ISODate, r: AdjustmentReading): DueDateAdjustmentAlert[] {
  const suite = (x: DueDateAdjustmentProposal): string => {
    if (!x.nextDueDate) return 'Cet objectif finit avant sa prochaine échéance.';
    if (x.shortfall === 0) return `Il ne manquera rien à la prochaine échéance, le ${shortDate(x.nextDueDate)}.`;
    const [part] = x.smoothing ?? [];
    const n = x.smoothing?.length ?? 0;
    const lissage = part ? `, qu’un lissage de ${formatCents(part.amount)}${n > 1 ? ` par période, sur ${n} périodes,` : ' en une fois'} rattraperait` : '';
    return `Il manquera alors ${formatCents(x.shortfall)} à la prochaine échéance, le ${shortDate(x.nextDueDate)}${lissage}.`;
  };
  return dueDateAdjustments(ledger, today).map((x) => ({
    code: 'dueDateAdjustment',
    ...x,
    ...refusableState(r, { kind: 'dueDateAdjustment', needId: x.needId }, { kind: 'dueDateAdjustment', x }),
    message:
      `L’échéance ${needAndTirelireText(x.needName, x.tirelireName)} du ${shortDate(x.dueDate)}, déclarée à ${formatCents(x.declaredAmount)}, a été payée ${formatCents(x.paidAmount)}. ` +
      `Il vous est proposé de porter son montant à ${formatCents(x.paidAmount)} à partir du ${shortDate(x.from)} : sa mise de côté passerait de ${formatCents(x.cruise)} à ${formatCents(x.proposedCruise)} par période. ${suite(x)}`,
  }));
}

function placementAdjustmentAlerts(ledger: Ledger, today: ISODate): PlacementAdjustmentAlert[] {
  const noms = new Map(ledger.accounts.map((a) => [a.id, a.name]));
  const nom = (id: Id) => `« ${noms.get(id) ?? id} »`;
  return placementAdjustments(ledger, today).map((x) => ({
    code: 'placementAdjustment',
    ...x,
    ...placementState(ledger, today, x),
    message:
      `L’argent de « ${x.tirelireName} » n’est pas où son placement le veut : ${placementText(x.placement, nom)}. ${formatCents(x.amount)} sont sur ${nom(x.fromAccountId)} et devraient être sur ${nom(x.toAccountId)}, où aucun virement n’est arrivé pour elle depuis le ${shortDate(x.since)} au moins. ` +
      `À quoi servent ces ${formatCents(x.amount)} ? S’ils restent sur ${nom(x.fromAccountId)}, le placement devient : ${placementText(x.proposedPlacement, nom)}.`,
  }));
}

function flowAdjustmentAlerts(ledger: Ledger, today: ISODate): FlowAdjustmentAlert[] {
  const montant = (c: Cents) => formatCents(Math.abs(c));
  const message = (x: FlowAdjustmentProposal): string => {
    const declare = `« ${x.flowName} », déclaré à ${montant(x.declaredAmount)} pour le ${shortDate(x.occurrenceDate)}`;
    const besoin = x.needId ? ', avec l’échéance de sa tirelire' : '';
    if (x.stopsOn)
      return `${declare}, n’est pas arrivé. Il vous est proposé de l’arrêter le ${shortDate(x.stopsOn)}${besoin}, et de dire que cette occurrence n’aura pas lieu. Si ce n’est que cette fois, dites seulement « N’aura pas lieu ».`;
    const constate = `${declare}, a été constaté à ${montant(x.observedAmount!)} le ${shortDate(x.observedDate!)} (« ${x.operationLabel} »).`;
    const ordre = x.standingOrder && x.proposedAmount !== undefined;
    const date = x.proposedDate ? `changer sa date, la première fois le ${shortDate(x.proposedDate)}${besoin}, à partir du ${shortDate(x.from)}` : '';
    const change = ordre
      ? `d’enregistrer cet ordre à ${montant(x.proposedAmount!)} dès maintenant${date ? `, et de ${date}` : ''}`
      : x.proposedAmount === undefined
        ? `de ${date}`
        : `de porter son montant à ${montant(x.proposedAmount)}${date ? ` et de ${date}` : ` à partir du ${shortDate(x.from)}`}`;
    return (
      `${constate} Il vous est proposé ${change}${x.matchesOperation ? ' ; cette opération sera rapprochée de cette occurrence' : ''}.` +
      (x.standingOrder ? ` Votre banque l’exécute ${ordre ? 'à ce montant' : 'à cette date'} : le changer à la banque reste possible.` : '') +
      (x.once ? ' Si ce n’est que cette fois, rapprochez cette opération cette fois seulement : le flux ne change pas.' : ' Si ce n’est que cette fois, marquez cette opération « ponctuelle ».')
    );
  };
  return flowAdjustments(ledger, today).map((x) => ({
    code: 'flowAdjustment',
    ...x,
    ...correctionState({ kind: 'flowAdjustment', flowId: x.flowId }, x.stopsOn ? 'Arrêter le flux' : x.standingOrder && x.proposedAmount !== undefined ? 'Enregistrer l’ordre' : undefined, x.once),
    message: message(x),
  }));
}

/** Une proposition à laquelle une réponse vaut le dit à la fin de son message (#547, point 1). */
function markAnswer<A extends Alert>(a: A): A {
  if (!('subject' in a) || !a.answer) return a;
  const rep = a.answer;
  return { ...a, message: `${a.message} Vous avez ${rep.response === 'accepted' ? 'accepté' : 'refusé'} cette proposition le ${shortDate(rep.date)}.` };
}

function cushionCutAlerts(plan: Plan, r: AdjustmentReading): Alert[] {
  const c = upcomingCushionProposal(plan, r.today);
  if (!c) return [];
  const from = c.period.start;
  const baisses = c.cuts.map((x) => `« ${x.needName} » de ${formatCents(x.cruise)} à ${formatCents(x.proposedCruise)}`).join(', ');
  const alerts: CushionCutAlert[] = [
    {
      code: 'cushionCut',
      ...c,
      from,
      ...adjustmentState(r, { kind: 'cushionCut', periodStart: c.period.start }, adjustmentMagnitude.cushionCut(c), from, c.cuts.length > 0),
      message:
        `Le reste disponible déclaré de ${c.period.label}, ${formatCents(c.margin)}, est sous le minimum à garder de ${formatCents(c.cushion)} : il manque ${formatCents(c.gap)}. ` +
        (baisses ? `Il vous est proposé de baisser ${baisses}, à partir du ${shortDate(from)}` : `Aucune mise de côté ne peut être baissée`) +
        (c.remaining > 0 ? ` ; il resterait ${formatCents(c.remaining)} à trouver.` : '.'),
    },
  ];
  return alerts.map(markAnswer);
}

function staleHistory(ledger: Ledger, today: ISODate): StaleHistoryAlert[] {
  ledger = lectureUnie(ledger);
  let last: ISODate | undefined;
  for (const o of alive(ledger.operations)) if (last === undefined || o.date > last) last = o.date;
  if (last === undefined) return [];
  const days = diffDays(last, today);
  if (days <= JOURS_AVANT_RETARD) return [];
  return [
    {
      code: 'staleHistory',
      lastOperationDate: last,
      days,
      message: `Dernière opération connue le ${shortDate(last)}, il y a ${days} jours : les soldes s’arrêtent à cette opération, et les opérations prévues depuis restent attendues. Mettez vos opérations à jour, en important un relevé ou en les saisissant.`,
    },
  ];
}

function orphanTirelires(ledger: Ledger): OrphanTirelireAlert[] {
  const vivants = new Set(alive(ledger.accounts).map((a) => a.id));
  const out: OrphanTirelireAlert[] = [];
  for (const e of alive(ledger.tirelires)) {
    const vise = tirelireShelfAccount(ledger, e);
    if (vise && vivants.has(vise)) continue;
    out.push({
      code: 'orphanTirelire',
      tirelireId: e.id,
      tirelireName: e.name,
      ...(vise ? { accountId: vise } : {}),
      message: vise
        ? `La tirelire « ${e.name} » se range sur un compte qui n’existe plus : donnez-lui un compte de placement.`
        : `La tirelire « ${e.name} » n’a ni compte de placement ni compte principal où se ranger : donnez-lui un compte de placement.`,
    });
  }
  return out;
}

function untreatedOperations(ledger: Ledger): UntreatedOperationsAlert[] {
  ledger = lectureUnie(ledger);
  const ops = alive(ledger.operations).filter((o) => o.state === 'untreated');
  if (ops.length === 0) return [];
  const n = ops.length;
  return [
    {
      code: 'untreatedOperations',
      count: n,
      operations: ops.map((o) => ({ id: o.id, label: shownLabel(o), accountId: o.accountId, date: o.date, amount: o.amount })),
      message: n > 1 ? `${n} opérations non traitées : aucun automatisme ne les a classées, et vous ne les avez pas modifiées.` : `1 opération non traitée : aucun automatisme ne l’a classée, et vous ne l’avez pas modifiée.`,
    },
  ];
}

/**
 * L'ordre de la liste d'Opérations : la date, de la plus récente à la plus ancienne, puis le montant,
 * du plus grand au plus petit en valeur absolue. À égalité, la liste garde l'ordre du grand livre
 * (`ledgerInReadingOrder`, #879), son tri étant stable. Les reprises proposées, qu'Opérations montre sur cette liste, viennent dans le
 * même ordre (point 4) : l'écran et la fonction le prennent d'ici.
 */
export function operationListOrder(a: Pick<Operation, 'date' | 'amount'>, b: Pick<Operation, 'date' | 'amount'>): number {
  return a.date < b.date ? 1 : a.date > b.date ? -1 : Math.abs(b.amount) - Math.abs(a.amount);
}

/** Les genres d'alerte qui font la liste « Non traitées » d'Opérations (#435, point 2 ; #488, point 3 ; #464). */
export const PROCESS_ALERT_CODES = ['untreatedOperations', 'matchProposal', 'transferPairProposal', 'samePairProposal', 'transferAccountProposal', 'transferToOrder', 'transferSplit', 'transferRepartitionDoubt'] as const;

/** Une opération de la liste « Non traitées », avec ce qui l'y met (#464, point 14). */
export interface OperationToProcess {
  operation: Operation;
  /** Elle est à l'état « non traitée » (D22). */
  untreated: boolean;
  /** Les reprises que la sélection des flux propose pour elle : le flux et l'occurrence. */
  matchProposals: MatchProposalAlert[];
  /** Les paires de virement interne dont elle est un côté. */
  transferPairs: TransferPairProposalAlert[];
  /** L'opération qui est peut-être la même, importée d'une autre source (#578). */
  samePair?: SamePairProposalAlert;
  /** Les comptes du foyer que son libellé désigne, proposés comme l'autre côté de son virement (#533, point 9). */
  transferAccounts?: TransferAccountProposalAlert;
  /** Le virement qu'elle peut devenir en ordre permanent, avec son compte d'accueil. */
  transferToOrder?: TransferToOrderAlert;
  /** Sa répartition entre les tirelires de son compte d'accueil, à valider (#817). */
  transferSplit?: TransferSplitAlert;
  /** Les deux répartitions décidées du virement dont elle est une ligne (#857). */
  transferRepartitionDoubt?: TransferRepartitionDoubtAlert;
}

/**
 * La liste qu'Opérations montre sous son filtre par défaut, « Non traitées », sans recherche ni
 * période, dans son ordre (`operationListOrder`) : les opérations vivantes non traitées, plus celles
 * qui se proposent comme ordre permanent, à répartir entre les tirelires de leur compte (#817), dont les deux lignes ont été réparties autrement (#857), comme côté d'une paire de virement interne ou comme la même
 * opération qu'une autre, quel que soit leur état (#435, point 2 ; #488, point 3 ; #578, point 1). `alerts` : celles que `readAlerts` rend à la date de
 * lecture pour `PROCESS_ALERT_CODES` (ou plus) ; les reprises proposées n'ajoutent rien à la liste,
 * elles disent seulement ce que l'on propose sur une opération qui y est.
 */
export function operationsToProcess(ledger: Ledger, alerts: readonly Alert[]): OperationToProcess[] {
  const reprises = new Map<Id, MatchProposalAlert[]>();
  const paires = new Map<Id, TransferPairProposalAlert[]>();
  const ordres = new Map<Id, TransferToOrderAlert>();
  const repartitions = new Map<Id, TransferSplitAlert>();
  const memes = new Map<Id, SamePairProposalAlert>();
  const doutes = new Map<Id, TransferRepartitionDoubtAlert>();
  const comptes = new Map<Id, TransferAccountProposalAlert>();
  for (const a of alerts) {
    if (a.code === 'transferAccountProposal') comptes.set(a.operationId, a);
    if (a.code === 'matchProposal') reprises.set(a.operationId, [...(reprises.get(a.operationId) ?? []), a]);
    else if (a.code === 'transferPairProposal') for (const id of [a.debitId, a.creditId]) paires.set(id, [...(paires.get(id) ?? []), a]);
    else if (a.code === 'samePairProposal') for (const id of [a.firstId, a.secondId]) memes.set(id, a);
    else if (a.code === 'transferToOrder') ordres.set(a.operationId, a);
    else if (a.code === 'transferSplit') repartitions.set(a.operationId, a);
    else if (a.code === 'transferRepartitionDoubt') for (const c of a.sides) doutes.set(c.operationId, a);
  }
  // Telles que le fichier les porte, sans la copie d'une autre source, qui ne compte plus (#577).
  const comptent = new Set(lectureUnie(ledger).operations.map((o) => o.id));
  return alive(ledger.operations)
    .filter((o) => comptent.has(o.id) && (o.state === 'untreated' || ordres.has(o.id) || repartitions.has(o.id) || paires.has(o.id) || memes.has(o.id) || doutes.has(o.id)))
    .sort(operationListOrder)
    .map((o) => ({
      operation: o,
      untreated: o.state === 'untreated',
      matchProposals: reprises.get(o.id) ?? [],
      transferPairs: paires.get(o.id) ?? [],
      ...(memes.has(o.id) ? { samePair: memes.get(o.id)! } : {}),
      ...(comptes.has(o.id) ? { transferAccounts: comptes.get(o.id)! } : {}),
      ...(ordres.has(o.id) ? { transferToOrder: ordres.get(o.id)! } : {}),
      ...(repartitions.has(o.id) ? { transferSplit: repartitions.get(o.id)! } : {}),
      ...(doutes.has(o.id) ? { transferRepartitionDoubt: doutes.get(o.id)! } : {}),
    }));
}

function matchProposals(ledger: Ledger, today: ISODate): MatchProposalAlert[] {
  const p = budgetPeriodContaining(today, ledger.settings.periodStartDay);
  const ops = new Map(ledger.operations.map((o) => [o.id, o]));
  const flows = new Map(ledger.plannedFlows.map((f) => [f.id, f]));
  const rang = new Map(ledger.operations.map((o, i) => [o.id, i]));
  // Dans l'ordre de la liste d'Opérations, le seul écran qui les montre (point 4), pas dans celui de
  // la sélection ; celles d'une même opération, de la mieux notée à la moins bien notée, à note égale par
  // date de l'occurrence (#539, point 6).
  const proposees = proposeMatches(ledger, addDays(p.start, -REPRISES_AVANT), addDays(p.end, REPRISES_APRES)).sort(
    (a, b) =>
      operationListOrder(ops.get(a.operationId)!, ops.get(b.operationId)!) ||
      rang.get(a.operationId)! - rang.get(b.operationId)! ||
      (Math.abs(a.score - b.score) <= 1e-9 ? 0 : b.score - a.score) ||
      a.expectedDate.localeCompare(b.expectedDate),
  );
  const premiere = proposees.reduce((d, m) => (m.expectedDate < d ? m.expectedDate : d), today);
  const douteuses = new Map(proposees.length ? doubtedOccurrences(ledger, premiere, today).map((o) => [occurrenceKey(o.flowId, o.expectedDate), o]) : []);
  const charges = chargeFlowIds(ledger);
  return proposees.map((m) => {
    const op = ops.get(m.operationId)!;
    const douteuse = m.resumedOperationId ? undefined : douteuses.get(occurrenceKey(m.flowId, m.expectedDate));
    const flowName = flows.get(m.flowId)?.name ?? m.flowId;
    const saisie = m.resumedOperationId ? ops.get(m.resumedOperationId) : undefined;
    return {
      code: 'matchProposal',
      ...m,
      operationLabel: shownLabel(op),
      operationDate: op.date,
      operationAmount: op.amount,
      flowName,
      ...(saisie ? { resumedOperationLabel: saisie.label } : {}),
      ...(douteuse ? { windowEnd: douteuse.windowEnd } : {}),
      message:
        `L’opération « ${shownLabel(op)} » du ${shortDate(op.date)}, de ${formatCents(op.amount)}, peut être rapprochée de l’opération prévue « ${flowName} » du ${shortDate(m.expectedDate)}, de ${formatCents(m.expectedAmount)}` +
        (saisie ? `, par la saisie « ${saisie.label} » qui la corrige` : '') +
        (m.auto ? ' : elle s’appliquerait sans confirmation.' : ' : à confirmer.') +
        (douteuse
          ? ` Si ${douteuse.proposals!.length > 1 ? 'aucune des opérations proposées pour elle n’est' : 'cette opération n’est pas'} la bonne, « ${flowName} » du ${shortDate(m.expectedDate)} ${missingWords(charges.has(m.flowId))} : sa fenêtre s’est close le ${shortDate(douteuse.windowEnd)}.`
          : ''),
    };
  });
}

/** Les opérations importées de deux sources qui se proposent au rapprochement (#578), dans l'ordre de la liste d'Opérations. */
function samePairProposals(ledger: Ledger): SamePairProposalAlert[] {
  const paires = sameOperationPairs(ledger);
  if (!paires.length) return [];
  const ops = new Map(ledger.operations.map((o) => [o.id, o]));
  const comptes = new Map(ledger.accounts.map((a) => [a.id, a.name]));
  const subs = liveSubOperations(ledger.subOperations);
  const lue = (id: Id): SamePairOperation => {
    const o = ops.get(id)!;
    const lignes = countedLines(o, subs.filter((s) => s.operationId === id)).filter((l) => l.categoryId || l.tirelireId);
    return {
      id,
      label: shownLabel(o),
      accountId: o.accountId,
      date: o.date,
      amount: o.amount,
      ...(o.transferAccountId ? { transferAccountId: o.transferAccountId } : {}),
      parts: lignes.map((l) => ({ ...(l.categoryId ? { categoryId: l.categoryId } : {}), ...(l.tirelireId ? { tirelireId: l.tirelireId } : {}), amount: l.amount })),
    };
  };
  return paires
    .map((p): SamePairProposalAlert => {
      const [a, b] = [lue(p.firstId), lue(p.secondId)];
      return {
        code: 'samePairProposal',
        ...p,
        operations: [a, b],
        message:
          `« ${a.label} » du ${shortDate(a.date)} et « ${b.label} » du ${shortDate(b.date)}, ${formatCents(a.amount)} sur « ${comptes.get(a.accountId) ?? a.accountId} », viennent de deux relevés et sont peut-être la même opération : ` +
          'en attendant votre réponse, les deux comptent.' +
          (p.choice ? ' Elles sont classées autrement : gardez l’un des deux classements.' : ''),
      };
    })
    .sort((x, y) => operationListOrder(x.operations[0], y.operations[0]) || (x.firstId < y.firstId ? -1 : 1));
}

/** Les paires de virement interne à confirmer, quelles que soient leurs dates, comme les opérations non traitées (#488, point 3). */
function transferPairProposals(ledger: Ledger): TransferPairProposalAlert[] {
  const proposees = proposeInternalTransfers(ledger);
  if (!proposees.length) return [];
  const ops = new Map(ledger.operations.map((o) => [o.id, o]));
  const comptes = new Map(ledger.accounts.map((a) => [a.id, a.name]));
  const vue = (o: Operation): AlertOperation => ({ id: o.id, label: shownLabel(o), accountId: o.accountId, date: o.date, amount: o.amount });
  return proposees.map((p) => {
    const d = ops.get(p.debitId)!;
    const c = ops.get(p.creditId)!;
    return {
      code: 'transferPairProposal',
      debitId: d.id,
      creditId: c.id,
      debit: vue(d),
      credit: vue(c),
      message: `Le débit « ${shownLabel(d)} » du ${shortDate(d.date)} sur « ${comptes.get(d.accountId) ?? d.accountId} » et le crédit « ${shownLabel(c)} » du ${shortDate(c.date)} sur « ${comptes.get(c.accountId) ?? c.accountId} », de ${formatCents(c.amount)}, peuvent être les deux côtés d’un même virement interne : à confirmer.`,
    };
  });
}

/**
 * Les opérations proposées comme virement avec un compte du foyer (#533, point 9), quelles que soient
 * leurs dates, comme les opérations non traitées, dans l'ordre de la liste d'Opérations.
 */
function transferAccountProposals(ledger: Ledger): TransferAccountProposalAlert[] {
  const doutes = transferDoubts(ledger);
  if (!doutes.length) return [];
  const ops = new Map(ledger.operations.map((o) => [o.id, o]));
  const comptes = new Map(ledger.accounts.map((a) => [a.id, a.name]));
  const rang = new Map(ledger.operations.map((o, i) => [o.id, i]));
  return [...doutes]
    .sort((a, b) => operationListOrder(ops.get(a.operationId)!, ops.get(b.operationId)!) || rang.get(a.operationId)! - rang.get(b.operationId)!)
    .map((d) => {
      const o = ops.get(d.operationId)!;
      const options = d.proposals.map((p) => ({ accountId: p.accountId, accountName: comptes.get(p.accountId) ?? p.accountId, direction: p.direction, reasons: p.reasons, retained: p.retained }));
      const sens = o.amount > 0 ? 'depuis' : 'vers';
      const liste = options.map((x) => `« ${x.accountName} »`).join(' ou ');
      const retenu = options.find((x) => x.retained);
      return {
        code: 'transferAccountProposal' as const,
        operationId: o.id,
        operation: { id: o.id, label: shownLabel(o), accountId: o.accountId, date: o.date, amount: o.amount },
        options,
        ...(d.retainedAccountId ? { retainedAccountId: d.retainedAccountId } : {}),
        message:
          `L’opération « ${shownLabel(o)} » du ${shortDate(o.date)}, de ${formatCents(o.amount)}, peut être un virement ${sens} ${liste} : à confirmer. ` +
          (retenu ? `En attendant, les calculs la comptent comme un virement ${sens} « ${retenu.accountName} ».` : 'En attendant, aucun compte ne se distingue : les calculs la comptent sur son seul compte.'),
      };
    });
}

function transfersToOrderAlerts(ledger: Ledger, today: ISODate): TransferToOrderAlert[] {
  const vers = transfersToOrder(ledger, today);
  if (vers.size === 0) return [];
  const comptes = new Map(ledger.accounts.map((a) => [a.id, a.name]));
  return alive(ledger.operations)
    .filter((o) => vers.has(o.id))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((o) => {
      const accountId = vers.get(o.id)!;
      const accountName = comptes.get(accountId) ?? accountId;
      return {
        code: 'transferToOrder',
        operationId: o.id,
        operationLabel: shownLabel(o),
        date: o.date,
        amount: o.amount,
        accountId,
        accountName,
        message: `Le virement « ${shownLabel(o)} » du ${shortDate(o.date)}, de ${formatCents(-o.amount)}, vers « ${accountName} » peut devenir votre ordre permanent vers ce compte.`,
      };
    });
}

/** Les virements à répartir entre les tirelires de leur compte (#817), et les retours de ce compte (#823), du plus ancien au plus récent. */
function transferSplitAlerts(ledger: Ledger, today: ISODate): TransferSplitAlert[] {
  return transferSplits(ledger, today).map((x) => {
    const parts = [...x.parts.filter((p) => p.amount > 0).map((p) => `${formatCents(p.amount)} ${x.takenBack ? 'de' : 'pour'} « ${p.tirelireName} »`), ...(x.unallocated > 0 ? [`${formatCents(x.unallocated)} ${x.takenBack ? 'sans part' : 'hors tirelires'}`] : [])].join(', ');
    return {
      code: 'transferSplit',
      ...x,
      message:
        `Le ${x.takenBack ? 'retour' : 'virement'} « ${x.operationLabel} » du ${shortDate(x.date)}, de ${formatCents(x.amount)}, ${x.takenBack ? 'depuis' : 'vers'} « ${x.accountName} » peut se répartir : ` +
        `${parts}. ${x.unknownBalanceNote ? `${x.unknownBalanceNote} ` : ''}À confirmer.`,
    };
  });
}

/** Les virements dont les deux lignes ont été réparties autrement (#857, point 12), dans l'ordre du grand livre. */
function transferRepartitionDoubtAlerts(ledger: Ledger): TransferRepartitionDoubtAlert[] {
  return transferRepartitionDoubts(ledger).map((d) => {
    const dit = (c: TransferRepartitionDoubt['sides'][number]) => `sur « ${c.accountName} » le ${shortDate(c.date)}, ${c.text}`;
    const [debit, credit] = d.sides;
    const gardee = d.sides.find((c) => c.operationId === d.keptId)!;
    return {
      code: 'transferRepartitionDoubt',
      ...d,
      message: `Le virement « ${debit.label} » de ${formatCents(Math.abs(debit.amount))} a deux répartitions : ${dit(debit)} ; ${dit(credit)}. En attendant votre choix, les calculs retiennent celle de « ${gardee.accountName} ».`,
    };
  });
}

function dueDateShortfallAlerts(ledger: Ledger, today: ISODate, periods: Period[]): DueDateShortfallAlert[] {
  const all = dueDateShortfalls(ledger, today);
  const dedans = new Set(shortfallsWithin(all, periods));
  return all.map((s) => ({
    code: 'dueDateShortfall',
    ...s,
    signaledIn: periods.filter((p) => shortfallsForPeriod([s], p, today).length > 0).map((p) => p.key),
    inReading: dedans.has(s),
    message: dueDateMessage(s),
  }));
}

function dueDateMessage(s: DueDateShortfall): string {
  const quoi = `« ${s.name} »${s.name !== s.tirelireName ? ` dans « ${s.tirelireName} »` : ''}`;
  const parts = (ps: Array<{ date: ISODate; amount: Cents }>) => ps.map((p) => `${formatCents(p.amount)} le ${shortDate(p.date)}`).join(', ');
  const debut =
    s.amount > 0
      ? `Il manquera ${formatCents(s.amount)} le ${shortDate(s.dueDate)} pour ${quoi}, en plus des virements permanents`
      : `L’échéance ${quoi} du ${shortDate(s.dueDate)} sera réunie à temps`;
  if (s.answer?.kind === 'smoothing') return `${debut} ; lissage décidé : ${parts(s.answer.parts)}.`;
  if (s.answer?.kind === 'refusal') return `${debut} ; lissage refusé.`;
  if (s.proposal) return `${debut}. Il vous est proposé de le lisser : ${parts(s.proposal)}.`;
  return `${debut}.`;
}

function planWarningAlert(ledger: Ledger, plan: Plan, lu: BudgetPeriodReading, w: PlanWarning): PlanWarningAlert {
  const base = { period: plan.period, message: w.message };
  const compte = (id: Id | undefined) => ledger.accounts.find((a) => a.id === id)?.name ?? id ?? '';
  switch (w.code) {
    case 'noIncome':
      return { code: w.code, ...base };
    case 'negativeMargin':
      return { code: w.code, ...base, missing: w.amount ?? 0 };
    case 'belowCushion':
      return { code: w.code, ...base, margin: plan.totals.margin, cushion: plan.totals.cushion };
    case 'unfunded':
    case 'reduced': {
      const n = lu.needs.find((x) => x.needId === w.needId && x.tirelireId === w.tirelireId)!;
      const besoin: UncoveredNeed = { ...(n.needId ? { needId: n.needId, needName: n.name } : {}), tirelireId: n.tirelireId, tirelireName: n.tirelireName, requested: n.requested, funded: n.funded, uncovered: n.uncovered };
      return { code: w.code, ...base, ...besoin } as Extract<PlanWarningAlert, { code: 'unfunded' | 'reduced' }>;
    }
    case 'payoutShort': {
      const l = plan.lines.find((x) => x.needId === w.needId)!;
      return { code: w.code, ...base, needId: l.needId!, needName: l.name, tirelireId: l.tirelireId, tirelireName: l.tirelireName, held: l.held, cruise: l.cruise };
    }
    case 'principalOverdrawn':
      return { code: w.code, ...base, accountId: w.accountId!, accountName: compte(w.accountId), unallocated: plan.totals.principalUnallocated };
    case 'settlementBlocked':
      return { code: w.code, ...base, accountId: w.accountId!, accountName: compte(w.accountId), amount: w.amount ?? 0 };
    case 'bankOrderDrift': {
      const t = plan.transfers.find((x) => x.accountId === w.accountId)!;
      const o = w.flowId ? t.perOrder!.find((x) => x.flowId === w.flowId)! : undefined;
      const parts = o?.bankOrder.parts.filter((p) => p.signaled).map((p) => ({ tirelireId: p.tirelireId, tirelireName: p.tirelireName, recorded: p.amount, requested: p.requested, tirelireRetired: !!p.retired }));
      return {
        code: w.code,
        ...base,
        accountId: t.accountId,
        accountName: t.accountName,
        recorded: (o?.bankOrder ?? t.bankOrder!).amount,
        requested: o ? o.permanent : t.permanent,
        accountRetired: !!t.accountRetired,
        ...(t.accountClosedOn ? { accountClosedOn: t.accountClosedOn } : {}),
        ...(o ? { flowId: o.flowId, flowName: o.flowName, parts: parts! } : {}),
      };
    }
    case 'tirelireInNoOrder':
      return { code: w.code, ...base, accountId: w.accountId!, accountName: compte(w.accountId), tirelireId: w.tirelireId!, tirelireName: ledger.tirelires.find((t) => t.id === w.tirelireId)!.name, amount: w.amount! };
    case 'closedAccountPlacement':
      return { code: w.code, ...base, tirelireId: w.tirelireId!, tirelireName: ledger.tirelires.find((t) => t.id === w.tirelireId)!.name, accounts: w.closedAccounts! };
    case 'closedAccountFlow':
      return { code: w.code, ...base, flowId: w.flowId!, flowName: ledger.plannedFlows.find((f) => f.id === w.flowId)!.name, accounts: w.closedAccounts! };
    case 'closedAccountBalance':
      return { code: w.code, period: plan.period, ...w.remainder! };
    case 'bankOrderPartDrift': {
      const t = plan.transfers.find((x) => x.accountId === w.accountId)!;
      const part = t.bankOrder!.parts.find((x) => x.tirelireId === w.tirelireId)!;
      return {
        code: w.code,
        ...base,
        accountId: t.accountId,
        accountName: t.accountName,
        tirelireId: part.tirelireId,
        tirelireName: part.tirelireName,
        recorded: part.amount,
        requested: part.requested,
        tirelireRetired: !!part.retired,
      };
    }
  }
}

/** Le point unique d'une réserve en attente (#665, points 1 et 2). */
function awaitingReserveAlerts(ledger: Ledger, reserves: ReserveReading, today: ISODate, periods: Period[]): AwaitingReserveAlert[] {
  return awaitingReserves(ledger, reserves, today, periods).map((x) => ({
    code: 'awaitingReserve',
    ...x,
    message:
      `La réserve de « ${x.tirelireName} » avance sa part de ${formatCents(x.part)} par période, jusqu’à ${formatCents(x.advance)} au plus, en attendant ${x.season ? `${formatCents(x.season.remaining)} ${x.season.months}` : `${formatCents(x.arrival.amount)} le ${shortDate(x.arrival.date)}`}. Votre budget ne change pas.` +
      (x.canSetAside ? ' Si de l’argent y est déjà, vous pouvez l’indiquer dans « Déjà de côté », à l’écran Tirelires.' : ''),
  }));
}

/** Les manques des soldes prévus ; pas celui d'une réserve en attente, qui a son point à elle (#665, point 4). */
function forecastShortfalls(plan: Plan, { reserves }: ReserveReading): ForecastShortfallAlert[] {
  const f = plan.forecast;
  if (!f) return [];
  const message = (nom: string, amount: Cents, date: ISODate) => `Manque : le solde prévu de « ${nom} » descend à ${formatCents(amount)} le ${shortDate(date)}.`;
  const out: ForecastShortfallAlert[] = [];
  for (const a of f.accounts)
    if (a.shortfall)
      out.push({ code: 'forecastShortfall', period: plan.period, accountId: a.id, accountName: a.name, amount: a.shortfall.amount, date: a.shortfall.date, message: message(a.name, a.shortfall.amount, a.shortfall.date) });
  for (const t of f.tirelires)
    if (t.shortfall && !reserves.get(t.id)?.awaiting)
      out.push({ code: 'forecastShortfall', period: plan.period, tirelireId: t.id, tirelireName: t.name, amount: t.shortfall.amount, date: t.shortfall.date, message: message(t.name, t.shortfall.amount, t.shortfall.date) });
  return out;
}
