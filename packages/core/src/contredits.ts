/**
 * Ce que le budget déclare et que le réel contredit durablement (D96, #574) : un besoin récurrent que les
 * dépenses dépassent ou n'atteignent pas, une échéance payée à un autre montant, un placement que l'argent
 * ne suit pas. Trois propositions d'ajustement de plus, à côté de celles de `propositions.ts` ; elles s'en
 * distinguent par leur réponse : l'accepter fait dire au budget ce que le réel dit, et la proposition cesse
 * de naître, si bien que seul leur refus s'enregistre (#748) ; `refusalStands` dit s'il tient. Une quatrième, un flux
 * dont la dernière occurrence contredit ce qu'il déclare (#575), se lit dans `flux-contredits.ts`, s'accepte ici, et ne se refuse pas.
 *
 * Aucun calcul propre du réel, hors le jour jusqu'auquel les dépenses d'une tirelire sont connues : la règle
 * de calibrage et les périodes complètes sont celles du Bilan (`calibrate`, `reviewCategories`), l'échéance
 * payée celle de `reviewProvisions`, l'écart de placement celui du plan (D20). Rien ne s'écrit (I10) : l'acceptation rend ce qu'il faut écrire, et l'appelant l'enregistre.
 *
 * Interne au cœur : `readAlerts` rend les propositions, `acceptAdjustment` les accepte.
 */
import type { AdjustmentAnswer, Category, Cents, Id, ISODate, Ledger, Need, Operation, PlacementPart, PlannedFlow, SubOperation, Tirelire } from './model.js';
import { activeAt, alive, dueDateFlowForNeed, needActive, needName, realizedOccurrence } from './model.js';
import { componentsBeforeDotation, dotationAccount, indexLedger, needCruise, placementGapsAt, tirelireComponents, tirelireTimeline, withoutGap, type LedgerIndex } from './balances.js';
import { budgetPeriodContaining, nextOccurrence, nextPeriod, previousPeriod, type Period } from './periods.js';
import { addDays, addMonths, maxDate } from './dates.js';
import { isOnce } from './depense-unique.js';
import { isVariableCharge, payingFlow } from './charge-variable.js';
import { EditError } from './edit.js';
import { newFlowVersionId, closeFlow, carriedOperations } from './version-flux.js';
import { amountWithinTolerance, knownUntil } from './matching.js';
import { computePlan } from './plan.js';
import { hasBudget } from './lecture-budget.js';
import { transferAdvance } from './avance-virement.js';
import { pairGaps } from './retours-echeance.js';
import { ANY_DATE, averagedSpending, calibrate, completePeriods, historyStart, isTirelireLine, provisionPayments, reviewCategories, reviewedLines, reviewProvisions, unattachedByCategory, unclassifiedOperations, recurringPerPeriod, type PeriodSpend, type ProvisionReview } from './review.js';
import { dueDateShortfalls, type SmoothingPart } from './shortfall.js';
import { heaviestFirst, newVersion, spreadRecurring } from './version-besoin.js';
import { acceptFlowAdjustment } from './flux-contredits.js';
import type { LedgerKey } from './schema.js';
import type { ProposalNeed } from './propositions.js';

/** Un besoin récurrent que les dépenses contredisent : porter la dotation de sa tirelire à ce qu'elles demandent, ou l'arrêter. */
export interface RecurringAdjustmentProposal {
  tirelireId: Id;
  tirelireName: string;
  /** `D` : la dotation récurrente de la tirelire en vigueur à `from`, par période. */
  allotment: Cents;
  /** `S` : la dotation proposée, celle de la règle de calibrage ; 0 pour l'arrêter. */
  proposedAllotment: Cents;
  /** La moyenne des dépenses, hors ponctuelles, qui la fonde. */
  average: Cents;
  /** Le nombre de périodes complètes que cette moyenne lit. */
  periods: number;
  /** Aucune opération de la tirelire n'est lue sur ces périodes : ni ponctuelle, ni dépense remboursée. */
  noOperation: boolean;
  /** Le premier jour de la période suivante. */
  from: ISODate;
}

/** Une échéance payée à un autre montant que celui déclaré : le porter à ce qui a été payé. */
export interface DueDateAdjustmentProposal extends ProposalNeed {
  /** L'échéance payée. */
  dueDate: ISODate;
  declaredAmount: Cents;
  paidAmount: Cents;
  /** La dotation du besoin par période, avant et après. */
  cruise: Cents;
  proposedCruise: Cents;
  from: ISODate;
  /** La prochaine échéance, une fois la proposition acceptée ; absente si le besoin finit avant. */
  nextDueDate?: ISODate;
  /** Ce qui manquera à cette date sur le budget accepté ; 0 s'il n'y manquera rien. */
  shortfall: Cents;
  /** Le lissage qui le rattrape, tel qu'il se proposera, si l'échéance n'a pas de réponse. */
  smoothing?: SmoothingPart[];
}

/** Un placement que l'argent ne suit pas : le corriger à la position réelle. */
export interface PlacementAdjustmentProposal {
  tirelireId: Id;
  tirelireName: string;
  placement: PlacementPart[];
  proposedPlacement: PlacementPart[];
  /** L'écart qui dure : ce qu'il faudrait virer, d'où et vers où. */
  fromAccountId: Id;
  toAccountId: Id;
  amount: Cents;
  /** Rien n'est arrivé pour elle sur le compte où il manque depuis ce jour, au moins : le début de la période précédente. */
  since: ISODate;
}

/** Ce qu'une de ces propositions concerne : la tirelire, le besoin à échéance, ou le flux (#575). */
export type CorrectionSubject = { kind: 'recurringAdjustment'; tirelireId: Id } | { kind: 'placementAdjustment'; tirelireId: Id } | { kind: 'dueDateAdjustment'; needId: Id } | { kind: 'flowAdjustment'; flowId: Id };

/** Celles qui se refusent (#748) : toutes, sauf le flux. */
export type RefusableCorrection = Exclude<CorrectionSubject, { kind: 'flowAdjustment' }>;

/** Ce que l'acceptation écrit : l'appelant l'enregistre, tel quel (I10). Aucune réponse n'en fait partie ; un refus qui ne tient plus est retiré. */
export interface CorrectionWrite {
  /** Pour chaque besoin changé, la version close la veille de `from`, puis la nouvelle (D50). */
  needs: Need[];
  /** Le prélèvement de l'échéance, coupé de même (D51). */
  flows: PlannedFlow[];
  /** Les opérations qui reprenaient une occurrence passée à la nouvelle version du prélèvement (D24). */
  operations: Operation[];
  /** La tirelire dont le placement change (D38). */
  tirelires: Tirelire[];
  /** Pour un flux (#575) : la ventilation de l'opération rapprochée, et ce que l'arrêt d'un revenu réparti change ou retire (#682). */
  subOperations?: SubOperation[];
  categories?: Category[];
  removed?: Array<{ key: LedgerKey; id: Id }>;
}

/** Le nombre de périodes complètes que la règle de calibrage lit au plus, et qu'il faut pour arrêter une dotation. */
const FULL_CALIBRATION = 6;
/** Sur combien de mois se cherche la dernière échéance payée, comme au Bilan. */
const PROVISION_MONTHS = 24;

/** Sans budget (U5) ou sans opération (U1), le réel ne contredit rien. */
const nothingToSay = (ledger: Ledger): boolean => historyStart(ledger) === undefined || !hasBudget(ledger);

function readPeriods(ledger: Ledger, today: ISODate): { lue: Period; precedente: Period; suivante: Period } {
  const startDay = ledger.settings.periodStartDay;
  const lue = budgetPeriodContaining(today, startDay);
  return { lue, precedente: previousPeriod(lue, startDay), suivante: nextPeriod(lue, startDay) };
}

// ── Un besoin récurrent que les dépenses contredisent ─────────────────────────────────────────

/** De combien de périodes terminées l'import peut être en retard : au-delà, le réel est trop ancien pour rien proposer. */
const LATE_PERIODS = 1;

/** Les `count` périodes terminées qui précèdent `lue`, après les `skip` dernières, de la plus ancienne à la plus récente. */
function endedPeriods(ledger: Ledger, lue: Period, count: number, skip = 0): Period[] {
  const out: Period[] = [];
  let p = lue;
  for (let i = 0; i < skip + count; i++) {
    p = previousPeriod(p, ledger.settings.periodStartDay);
    if (i >= skip) out.unshift(p);
  }
  return out;
}

/**
 * Le jour jusqu'auquel les dépenses de chaque tirelire sont connues : le moins à jour des comptes qui en ont payé
 * pendant les six dernières périodes terminées ; à défaut, le compte de la dernière ; à défaut, le compte principal.
 * Un relevé ne prouve une absence que sur les jours qu'il couvre (D12), et un livret à jour ne dit rien du compte
 * courant. Un compte suivi est connu jusqu'à sa dernière opération importée (`knownUntil`), un compte sans suivi
 * jusqu'à sa dernière saisie, un compte sans opération jamais.
 */
function spendingKnownUntil(ledger: Ledger, idx: LedgerIndex, lue: Period, today: ISODate): (tirelireId: Id) => ISODate | undefined {
  const start = endedPeriods(ledger, lue, FULL_CALIBRATION)[0]!.start;
  const payers = new Map<Id, { recent: Set<Id>; lastDate: ISODate; last: Set<Id> }>();
  for (const { op, line } of reviewedLines(idx, ANY_DATE, today)) {
    if (!line.tirelireId || line.amount >= 0 || line.date > today) continue;
    const x = payers.get(line.tirelireId) ?? { recent: new Set(), lastDate: '', last: new Set() };
    if (line.date >= start && line.date < lue.start) x.recent.add(op.accountId);
    if (line.date > x.lastDate) [x.lastDate, x.last] = [line.date, new Set()];
    if (line.date === x.lastDate) x.last.add(op.accountId);
    payers.set(line.tirelireId, x);
  }
  const entered = new Map<Id, ISODate>();
  for (const o of alive(ledger.operations)) {
    if (o.origin === 'manual' && o.date <= today && !idx.smoothingOperations.has(o.id) && o.date > (entered.get(o.accountId) ?? '')) entered.set(o.accountId, o.date);
  }
  const accountKnownUntil = (id: Id) => knownUntil(ledger, id, today) ?? entered.get(id);
  return (tirelireId) => {
    const x = payers.get(tirelireId);
    const accounts = x ? [...(x.recent.size > 0 ? x.recent : x.last)] : idx.principal ? [idx.principal.id] : [];
    const dates = accounts.map(accountKnownUntil);
    return dates.includes(undefined) ? undefined : (dates as ISODate[]).sort()[0];
  };
}

/** Les périodes connues : les six dernières périodes complètes au plus, quand l'import a `late` périodes de retard. */
function knownPeriods(ledger: Ledger, lue: Period, late: number): Period[] {
  const first = historyStart(ledger)!;
  return endedPeriods(ledger, lue, FULL_CALIBRATION, late).filter((p) => p.start >= first);
}

/** Des besoins d'un autre genre que récurrent, en vigueur à `from` ou pendant ces périodes (#574). */
function hasOtherNeed(needs: Need[], read: Period[], from: ISODate): boolean {
  const overlaps = (n: Need) => (!n.activeFrom || n.activeFrom <= read.at(-1)!.end) && (!n.activeTo || n.activeTo >= read[0]!.start);
  return needs.some((n) => n.kind !== 'recurring' && (needActive(n, from) || overlaps(n)));
}

/** Un changement de dotation : la période `period` où il prend effet, la dotation d'avant et la nouvelle (0 : arrêtée). */
interface AllotmentChange {
  period: Period;
  previous: Cents;
  allotment: Cents;
}

/**
 * Le dernier changement de dotation de la tirelire, s'il est récent (#57) : l'une des deux dernières périodes connues
 * commence avant lui. La dotation d'une période est celle de ses besoins récurrents en vigueur à son premier jour ; elle
 * change quand elle diffère, de plus que le pas, de celle de la période précédente, qui devait en avoir une : un budget
 * qui naît n'est pas un budget qui évolue. Le plus tard qu'il prenne effet est la période qui suit la période lue.
 */
function recentChange(ledger: Ledger, e: Tirelire, read: Period[], suivante: Period): AllotmentChange | undefined {
  const startDay = ledger.settings.periodStartDay;
  for (let period = suivante; period.start > read.at(-2)!.start; period = previousPeriod(period, startDay)) {
    const before = recurringPerPeriod(ledger, e, previousPeriod(period, startDay).start);
    const after = recurringPerPeriod(ledger, e, period.start);
    if (before === undefined) {
      if (after !== undefined) return undefined;
    } else if (Math.abs((after ?? 0) - before) > ledger.settings.orderRounding) return { period, previous: before, allotment: after ?? 0 };
  }
  return undefined;
}

/** Ce que disent les six dernières périodes complètes au plus, quand l'import a `late` périodes de retard ; rien s'il y en a moins de deux. */
function readSpending(ledger: Ledger, idx: LedgerIndex, lue: Period, suivante: Period, late: number, today: ISODate) {
  const read = knownPeriods(ledger, lue, late);
  // Ce qui n'est pas classé ne se lit pas comme « sous le budget » (D32, #534).
  if (read.length < 2 || unclassifiedOperations(idx, read, -1, today).length > 0) return undefined;
  // La ligne « Budget » du Bilan, sur ces périodes ; sa cible est la dotation en vigueur à `from`.
  const periods = [...read, suivante];
  return {
    read,
    unattached: unattachedByCategory(ledger, idx, read, today),
    complete: new Set(completePeriods(ledger, periods, today)),
    lines: new Map(reviewCategories(ledger, periods, today).filter(isTirelireLine).map((r) => [r.tirelireId!, r])),
  };
}

export function recurringAdjustments(ledger: Ledger, today: ISODate): RecurringAdjustmentProposal[] {
  if (nothingToSay(ledger)) return [];
  const { lue, suivante } = readPeriods(ledger, today);
  const from = suivante.start;
  const idx = indexLedger(ledger);
  const known = spendingKnownUntil(ledger, idx, lue, today);
  // Un retard d'import par lecture ; toutes les tirelires au même retard lisent les mêmes périodes.
  const ended = endedPeriods(ledger, lue, LATE_PERIODS + 1).reverse();
  const readings = new Map<number, ReturnType<typeof readSpending>>();
  const out: RecurringAdjustmentProposal[] = [];
  for (const e of idx.tireliresById.values()) {
    const until = known(e.id);
    const late = until === undefined ? -1 : ended.findIndex((p) => p.end <= until);
    if (late < 0) continue;
    if (!readings.has(late)) readings.set(late, readSpending(ledger, idx, lue, suivante, late, today));
    const reading = readings.get(late);
    const line = reading?.lines.get(e.id);
    if (!reading || line?.target === undefined) continue;
    const { read, unattached, complete } = reading;
    const needs = idx.needsByTirelire.get(e.id) ?? [];
    if (hasOtherNeed(needs, read, from)) continue;
    // Un budget n'est contredit durablement que par des dépenses faites sous lui : le recalibrage attend (#57).
    if (recentChange(ledger, e, read, suivante)) continue;
    const linked = alive(ledger.categories).filter((c) => c.tirelireId === e.id);
    if (linked.some((c) => unattached.has(c.id))) continue;

    const allotment = line.target;
    const base = { tirelireId: e.id, tirelireName: e.name, allotment, from };
    const gapMatters = (proposed: Cents) => Math.abs(proposed - allotment) > ledger.settings.orderRounding && Math.abs(proposed - allotment) * 20 > allotment;
    if (line.periods.slice(0, read.length).every((p) => p.count === 0)) {
      // Jamais consommé : seules six périodes, toutes dotées, proposent d'arrêter.
      const everFunded = read.every((p) => e.openingDate <= p.start && needs.some((n) => n.kind === 'recurring' && needActive(n, p.start)));
      if (read.length === FULL_CALIBRATION && linked.length > 0 && everFunded && gapMatters(0)) out.push({ ...base, proposedAllotment: 0, average: 0, periods: read.length, noOperation: true });
      continue;
    }
    const c = calibrate(averagedSpending(line.periods, complete));
    if (!c) continue;
    const proposed = Math.max(0, c.amount);
    // Arrêter demande six périodes, même quand la règle de calibrage donne zéro plus tôt.
    if (proposed === 0 && c.periods < FULL_CALIBRATION) continue;
    const side = Math.sign(proposed - allotment);
    const lastTwo = line.periods.slice(read.length - 2, read.length).map((p) => p.spent - p.oneOff);
    if (side === 0 || [c.average, ...lastTwo].some((x) => Math.sign(x - allotment) !== side) || !gapMatters(proposed)) continue;
    out.push({ ...base, proposedAllotment: proposed, average: c.average, periods: c.periods, noOperation: false });
  }
  return out;
}

// ── Le train de vie à tenir (#57) ─────────────────────────────────────────────────────────────

/** Une dotation qui a changé et que les dépenses dépassent : ce qu'il faut dépenser en moins pour tenir le budget. Rien à écrire, ni à répondre. */
export interface LifestyleGap {
  tirelireId: Id;
  tirelireName: string;
  /** La dotation par période avant le changement, et la nouvelle ; 0 quand elle s'arrête. */
  previousAllotment: Cents;
  allotment: Cents;
  /** Le premier jour de la période où la nouvelle dotation prend effet, à venir ou passé. */
  from: ISODate;
  /** La dépense lue, hors ponctuelles : celle de la période `period`, sinon la moyenne de `periods` périodes connues d'avant le changement. */
  spending: Cents;
  periods: number;
  /** Présente quand la dépense est celle de la dernière période connue, sous le nouveau budget. */
  period?: Period;
  /** De combien dépenser en moins par période. */
  reduction: Cents;
  /** Le besoin récurrent en vigueur à `from` qui pèse le plus ; absent quand la dotation s'arrête. */
  needId?: Id;
  /**
   * La période lue, quand le changement a pris effet et que ses dépenses sont connues et toutes classées : ce qui a été
   * dépensé, hors ponctuelles, depuis son début, connu jusqu'à `knownUntil`, et ce qui reste de sa dotation (négatif : dépassée).
   */
  current?: { start: ISODate; end: ISODate; spent: Cents; knownUntil: ISODate; remaining: Cents };
}

/** Ce que les dépenses d'une tirelire, hors virement interne et lissage décidé, font dans chacune de ces périodes. */
function tirelireSpending(idx: LedgerIndex, tirelireId: Id, periods: Period[], today: ISODate): PeriodSpend[] {
  const out = periods.map((p) => ({ key: p.key, label: p.label, spent: 0, oneOff: 0, count: 0, partial: false }));
  for (const { op, line, period } of reviewedLines(idx, periods, today)) {
    if (line.tirelireId !== tirelireId) continue;
    out[period]!.spent -= line.amount;
    out[period]!.count++;
    if (op.oneOff) out[period]!.oneOff -= line.amount;
  }
  return out;
}

export function lifestyleGaps(ledger: Ledger, today: ISODate): LifestyleGap[] {
  if (nothingToSay(ledger)) return [];
  const { lue, suivante } = readPeriods(ledger, today);
  const idx = indexLedger(ledger);
  const known = spendingKnownUntil(ledger, idx, lue, today);
  const ended = endedPeriods(ledger, lue, LATE_PERIODS + 1).reverse();
  const out: LifestyleGap[] = [];
  for (const e of idx.tireliresById.values()) {
    const until = known(e.id);
    const late = until === undefined ? -1 : ended.findIndex((p) => p.end <= until);
    if (late < 0) continue;
    const read = knownPeriods(ledger, lue, late);
    const needs = idx.needsByTirelire.get(e.id) ?? [];
    if (read.length < 2 || hasOtherNeed(needs, read, suivante.start)) continue;
    const change = recentChange(ledger, e, read, suivante);
    if (!change) continue;
    const spends = tirelireSpending(idx, e.id, read, today);
    const from = change.period.start;
    const last = read.at(-1)!;
    const under = last.start >= from;
    const before = averagedSpending(spends, new Set(read.flatMap((p, i) => (p.end < from ? [i] : []))));
    if (!under && before.length < 2) continue;
    const spending = under ? spends.at(-1)!.spent - spends.at(-1)!.oneOff : Math.round(before.reduce((s, x) => s + x, 0) / before.length);
    const reduction = spending - change.allotment;
    if (reduction <= ledger.settings.orderRounding || reduction * 20 <= change.allotment) continue;
    const heaviest = heaviestFirst(alive(needs).filter((n) => n.kind === 'recurring' && needActive(n, from)))[0];
    out.push({
      tirelireId: e.id,
      tirelireName: e.name,
      previousAllotment: change.previous,
      allotment: change.allotment,
      from,
      spending,
      periods: under ? 1 : before.length,
      ...(under ? { period: last } : {}),
      reduction,
      ...(heaviest ? { needId: heaviest.id } : {}),
      ...currentSpending(ledger, idx, e, from, lue, until!, today),
    });
  }
  return out;
}

/** La période lue d'un changement qui a pris effet ; rien si ses dépenses ne sont pas connues, ou pas toutes classées. */
function currentSpending(ledger: Ledger, idx: LedgerIndex, e: Tirelire, from: ISODate, lue: Period, until: ISODate, today: ISODate): Pick<LifestyleGap, 'current'> {
  if (from > today || until < lue.start || unclassifiedOperations(idx, [lue], -1, today).length > 0) return {};
  const unattached = unattachedByCategory(ledger, idx, [lue], today);
  if (alive(ledger.categories).some((c) => c.tirelireId === e.id && unattached.has(c.id))) return {};
  const [read] = tirelireSpending(idx, e.id, [lue], today);
  const spent = read!.spent - read!.oneOff;
  return { current: { start: lue.start, end: lue.end, spent, knownUntil: until, remaining: (recurringPerPeriod(ledger, e, lue.start) ?? 0) - spent } };
}

// ── Une échéance payée à un autre montant ─────────────────────────────────────────────────────

/** Le besoin au montant payé, et son prélèvement s'il portait le montant déclaré, à partir de `from` (D50, D51). */
function repriced(ledger: Ledger, need: Need, paid: Cents, from: ISODate, id?: Id): CorrectionWrite {
  const needs = newVersion(ledger, need, from, { amount: paid }, id);
  const flow = payingFlow(ledger, need, from);
  if (!flow || !activeAt(flow, from) || flow.amount !== -(need.amount ?? 0)) return { needs, flows: [], operations: [], tirelires: [] };
  const flows =
    flow.activeFrom && flow.activeFrom >= from
      ? [{ ...flow, amount: -paid }]
      : [closeFlow(flow, addDays(from, -1)), { ...flow, id: newFlowVersionId(ledger, flow.id, from), activeFrom: from, amount: -paid }];
  const operations = flows.length > 1 ? carriedOperations(written(ledger, { needs, flows, operations: [], tirelires: [] })) : [];
  return { needs, flows, operations, tirelires: [] };
}

/** Le grand livre tel qu'il serait une fois l'acceptation écrite : une copie, en mémoire seulement. */
function written(ledger: Ledger, w: CorrectionWrite): Ledger {
  const put = <T extends { id: Id }>(rows: T[], changed: T[]): T[] => {
    const ids = new Set(changed.map((x) => x.id));
    return [...rows.filter((x) => !ids.has(x.id)), ...changed];
  };
  return { ...ledger, needs: put(ledger.needs, w.needs), plannedFlows: put(ledger.plannedFlows, w.flows), operations: put(ledger.operations, w.operations) };
}

/**
 * Ce que dit le paiement d'une échéance : au montant déclaré, ou à un autre. Rien quand il ne prouve ni l'un ni l'autre :
 * montant variable, prélèvement d'une autre échéance, opération ponctuelle, deux paiements, ou fenêtre encore ouverte.
 */
function readPayment(ledger: Ledger, idx: LedgerIndex, byId: Map<Id, Operation>, need: Need, r: ProvisionReview, today: ISODate): { declared: boolean } | undefined {
  if (r.paid === 0 || isVariableCharge(ledger, need, r.dueDate)) return undefined;
  const flow = dueDateFlowForNeed(need, ledger.plannedFlows, r.dueDate)!;
  // Deux échéances d'une tirelire à des dates voisines : ce prélèvement est peut-être celui de l'autre (D28).
  if (flow.variable || payingFlow(ledger, need, r.dueDate)?.id !== flow.id) return undefined;
  const payments = provisionPayments(idx, byId, r.tirelireId, flow.id, r.dueDate).map((x) => x.operation);
  if (payments.some((o) => o.oneOff)) return undefined;
  // Un rythme court met deux échéances dans la même fenêtre : leur somme n'est le montant d'aucune.
  const occurrences = [...new Set(payments.map((o) => realizedOccurrence(o, byId)!.date))];
  if (occurrences.length > 1) return undefined;
  const declared = Math.abs(r.variance) <= ledger.settings.orderRounding || amountWithinTolerance({ ...flow, amount: -r.target }, -r.paid).ok;
  // Un premier acompte n'est pas une baisse : la fenêtre doit être close.
  if (!declared && r.paid < r.target && today <= addDays(maxDate(r.dueDate, occurrences[0]!), flow.dateWindowDays)) return undefined;
  return { declared };
}

export function dueDateAdjustments(ledger: Ledger, today: ISODate): DueDateAdjustmentProposal[] {
  if (nothingToSay(ledger)) return [];
  const from = readPeriods(ledger, today).suivante.start;
  const idx = indexLedger(ledger);
  const byId = new Map(alive(ledger.operations).map((o) => [o.id, o]));
  const needsById = new Map(alive(ledger.needs).map((n) => [n.id, n]));
  const seen = new Set<Id>();
  const out: DueDateAdjustmentProposal[] = [];
  // De la plus récente à la plus ancienne : la première payée de chaque besoin est la dernière.
  for (const r of reviewProvisions(ledger, addMonths(today, -PROVISION_MONTHS), today)) {
    if (r.paid === 0 || seen.has(r.needId)) continue;
    seen.add(r.needId);
    const need = needsById.get(r.needId)!;
    const e = idx.tireliresById.get(r.tirelireId)!;
    if (!needActive(need, from) || isOnce(need)) continue;
    if (readPayment(ledger, idx, byId, need, r, today)?.declared !== false) continue;

    const accepted = repriced(ledger, need, r.paid, from, `${need.id}~proposé`);
    const opened = accepted.needs.at(-1)!;
    const next = nextOccurrence(need.periodicity!, from);
    const short = dueDateShortfalls(written(ledger, accepted), today).find((s) => s.needId === opened.id);
    out.push({
      needId: need.id,
      needName: needName(need, e),
      tirelireId: e.id,
      tirelireName: e.name,
      dueDate: r.dueDate,
      declaredAmount: r.target,
      paidAmount: r.paid,
      cruise: needCruise(need),
      proposedCruise: needCruise(opened),
      from,
      ...(need.activeTo && next > need.activeTo ? {} : { nextDueDate: next }),
      shortfall: short?.amount ?? 0,
      ...(short?.proposal ? { smoothing: short.proposal } : {}),
    });
  }
  return out;
}

// ── Un placement que l'argent ne suit pas ─────────────────────────────────────────────────────

type AccountPair = Pick<PlacementAdjustmentProposal, 'fromAccountId' | 'toAccountId'>;

/** Le placement que dit une position : « le reste » où il y a le plus, une part fixe sur chacun des autres comptes. */
function placementOf(components: Map<Id, Cents>): PlacementPart[] {
  const sorted = [...components].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1));
  return sorted.map(([accountId, amount], i) => ({ accountId, share: i === 0 ? { kind: 'variable' } : { kind: 'fixed', amount } }));
}

/** À cette position de la tirelire, l'écart entre ces deux comptes, dans ce sens (D20) ; rien s'il n'y en a pas. */
function gapBetween(ledger: Ledger, idx: LedgerIndex, e: Tirelire, position: Map<Id, Cents>, pair: AccountPair) {
  const gaps = pairGaps(e, placementGapsAt(e, position, idx).filter((g) => !withoutGap(e, g.accountId, idx)), ledger.settings.transferThreshold ?? 0);
  return gaps.find((g) => g.fromAccountId === pair.fromAccountId && g.toAccountId === pair.toAccountId);
}

/**
 * Cet écart y est-il « à faire » ? Ce qui a été viré en avance n'en est pas (D20, #845) : l'avance de la veille de `day`,
 * ou, `day` étant celui d'un virement, celle de ce jour, sans la dotation de sa période, que la position ne compte pas.
 */
function gapOpen(ledger: Ledger, idx: LedgerIndex, e: Tirelire, position: Map<Id, Cents> | undefined, pair: AccountPair, day: ISODate, arrival = false): boolean {
  const gap = position && gapBetween(ledger, idx, e, position, pair);
  if (gap?.status !== 'todo' || pair.toAccountId !== idx.principal?.id) return gap?.status === 'todo';
  const avant = addDays(arrival ? budgetPeriodContaining(day, idx.startDay).start : day, -1);
  const rest = gap.amount - transferAdvance(e, idx, pair.fromAccountId, arrival ? day : avant, avant);
  return rest > 0 && rest >= (ledger.settings.transferThreshold ?? 0);
}

/** L'écart est-il « à faire » au début de cette période, avant sa dotation ? */
const gapOpenBefore = (ledger: Ledger, idx: LedgerIndex, e: Tirelire, p: Period, pair: AccountPair): boolean => gapOpen(ledger, idx, e, componentsBeforeDotation(e, idx, p), pair, p.start);

export function placementAdjustments(ledger: Ledger, today: ISODate): PlacementAdjustmentProposal[] {
  if (nothingToSay(ledger) || !alive(ledger.tirelires).some((t) => t.placement.length > 0)) return [];
  const idx = indexLedger(ledger, today);
  // Sans compte principal, le premier compte du placement reçoit les dotations : le changer déplacerait l'argent.
  if (!idx.principal) return [];
  const { lue, precedente } = readPeriods(ledger, today);
  const known = (accountId: Id) => (knownUntil(ledger, accountId, today) ?? '') >= lue.start;
  const out: PlacementAdjustmentProposal[] = [];
  for (const g of computePlan(ledger, today, today).gaps) {
    const e = idx.tireliresById.get(g.tirelireId)!;
    if (g.status !== 'todo' || g.before || e.placement.length === 0 || out.some((x) => x.tirelireId === e.id)) continue;
    if (!known(g.fromAccountId) && !known(g.toAccountId)) continue;
    if (![lue, precedente].every((p) => gapOpenBefore(ledger, idx, e, p, g)) || arrivals(e, idx, g.toAccountId, precedente.start, today).length > 0) continue;
    // Un compte clos ne se propose pas au placement, même si l'argent y est encore (#12).
    const position = new Map([...tirelireComponents(e, idx, today)].filter(([id]) => !idx.closedAccounts.has(id)));
    if (position.size === 0 || [...position].some(([id, amount]) => amount < 0 || !idx.accountsById.has(id))) continue;
    out.push({
      tirelireId: e.id,
      tirelireName: e.name,
      placement: e.placement,
      proposedPlacement: placementOf(position),
      fromAccountId: g.fromAccountId,
      toAccountId: g.toAccountId,
      amount: g.amount,
      since: precedente.start,
    });
  }
  return out;
}

/** Les jours où un virement a apporté de l'argent de cette tirelire sur ce compte, entre ces deux dates comprises. */
function arrivals(e: Tirelire, idx: LedgerIndex, accountId: Id, from: ISODate, to: ISODate): ISODate[] {
  return (idx.entriesByTirelire.get(e.id) ?? [])
    .filter((x) => x.operation.transferAccountId && x.date >= from && x.date <= to && x.effects.some((y) => y.accountId === accountId && y.amount > 0))
    .map((x) => x.date);
}

// ── Un refus tient-il encore ? (#748) ─────────────────────────────────────────────────────────

/** Une de ces propositions, avec ce qu'elle concerne. */
export type RefusableProposal =
  | { kind: 'recurringAdjustment'; x: RecurringAdjustmentProposal }
  | { kind: 'dueDateAdjustment'; x: DueDateAdjustmentProposal }
  | { kind: 'placementAdjustment'; x: PlacementAdjustmentProposal };

/** La proposition qui se lit sur ce sujet à la date de lecture ; rien si elle ne naît pas. */
export function correctionNow(ledger: Ledger, today: ISODate, s: RefusableCorrection): RefusableProposal | undefined {
  switch (s.kind) {
    case 'recurringAdjustment': {
      const x = recurringAdjustments(ledger, today).find((y) => y.tirelireId === s.tirelireId);
      return x && { kind: s.kind, x };
    }
    case 'dueDateAdjustment': {
      const x = dueDateAdjustments(ledger, today).find((y) => y.needId === s.needId);
      return x && { kind: s.kind, x };
    }
    case 'placementAdjustment': {
      const x = placementAdjustments(ledger, today).find((y) => y.tirelireId === s.tirelireId);
      return x && { kind: s.kind, x };
    }
  }
}

/** Son ampleur, signée pour les deux premières : une baisse et une hausse ne se confondent pas. */
export function correctionMagnitude(p: RefusableProposal): Cents {
  switch (p.kind) {
    case 'recurringAdjustment':
      return p.x.proposedAllotment - p.x.allotment;
    case 'dueDateAdjustment':
      return p.x.paidAmount - p.x.declaredAmount;
    case 'placementAdjustment':
      return p.x.amount;
  }
}

/**
 * Le refus de cette proposition tient tant qu'elle ne change pas de fond (D96) : même sens, une ampleur qui ne
 * dépasse pas celle du geste de plus que le pas d'arrondi (pour un placement, hors les dotations versées depuis), et, depuis le geste, un réel qui n'a pas cessé de
 * contredire le budget. Ce qui ne se lit pas ne prouve rien (D12) : seul un constat fait tomber le refus.
 */
export function refusalStands(ledger: Ledger, today: ISODate, p: RefusableProposal, a: AdjustmentAnswer): boolean {
  const magnitude = correctionMagnitude(p);
  if (a.response !== 'refused' || Math.sign(magnitude) !== Math.sign(a.magnitude)) return false;
  const growth = p.kind === 'placementAdjustment' ? grownByDotations(ledger, today, p.x, a) : 0;
  if (Math.abs(magnitude) - growth > Math.abs(a.magnitude) + ledger.settings.orderRounding) return false;
  switch (p.kind) {
    case 'recurringAdjustment':
      return !backInAllotment(ledger, today, p.x, a);
    case 'dueDateAdjustment':
      return !paidAsDeclared(ledger, today, p.x, a);
    case 'placementAdjustment':
      return sameGap(ledger, today, p.x, a) && !gapFilled(ledger, today, p.x, a);
  }
}

/**
 * Une période complète est revenue dans la dotation depuis le geste : de celle qui précède le geste, que l'import
 * pouvait ne pas couvrir alors, à la dernière connue. La dotation est celle à quoi la proposition l'aurait comparée
 * une fois finie. Une dépense à classer ou à rattacher laisse la période sans conclusion.
 */
function backInAllotment(ledger: Ledger, today: ISODate, x: RecurringAdjustmentProposal, a: AdjustmentAnswer): boolean {
  const startDay = ledger.settings.periodStartDay;
  const idx = indexLedger(ledger);
  const { lue, suivante } = readPeriods(ledger, today);
  const known = spendingKnownUntil(ledger, idx, lue, today)(x.tirelireId);
  const since: Period[] = [];
  for (let p = previousPeriod(budgetPeriodContaining(a.date, startDay), startDay); p.start < lue.start; p = nextPeriod(p, startDay)) if (known !== undefined && p.end <= known) since.push(p);
  if (since.length === 0) return false;
  const e = idx.tireliresById.get(x.tirelireId)!;
  const linked = alive(ledger.categories).filter((c) => c.tirelireId === e.id);
  const complete = new Set(completePeriods(ledger, since, today));
  const line = reviewCategories(ledger, [...since, suivante], today).find((r) => isTirelireLine(r) && r.tirelireId === e.id);
  return since.some((p, i) => {
    const allotment = recurringPerPeriod(ledger, e, nextPeriod(nextPeriod(p, startDay), startDay).start);
    const read = line?.periods[i];
    if (!read || allotment === undefined || !complete.has(i) || unclassifiedOperations(idx, [p], -1, today).length > 0) return false;
    const unattached = unattachedByCategory(ledger, idx, [p], today);
    if (linked.some((c) => unattached.has(c.id))) return false;
    return Math.sign(read.spent - read.oneOff - allotment) !== Math.sign(a.magnitude);
  });
}

/**
 * L'échéance refusée, ou une échéance payée après elle, se lit au montant déclaré, ou l'écart y est dans l'autre sens.
 * L'échéance refusée elle-même s'y lit quand le montant déclaré a été corrigé à la main : le réel ne le contredit plus.
 */
function paidAsDeclared(ledger: Ledger, today: ISODate, x: DueDateAdjustmentProposal, a: AdjustmentAnswer): boolean {
  const idx = indexLedger(ledger);
  const byId = new Map(alive(ledger.operations).map((o) => [o.id, o]));
  const need = alive(ledger.needs).find((n) => n.id === x.needId)!;
  // De la plus récente à la plus ancienne. Sans `ceased`, l'échéance ne prouve rien : impayée, ponctuelle, fenêtre ouverte.
  const read = reviewProvisions(ledger, addMonths(a.date < today ? a.date : today, -PROVISION_MONTHS), today)
    .filter((r) => r.needId === need.id)
    .map((r) => {
      const payment = readPayment(ledger, idx, byId, need, r, today);
      const flow = dueDateFlowForNeed(need, ledger.plannedFlows, r.dueDate);
      const paidOn = flow && provisionPayments(idx, byId, r.tirelireId, flow.id, r.dueDate).map((e) => e.date).sort()[0];
      return { dueDate: r.dueDate, on: paidOn ?? r.dueDate, ceased: payment && (payment.declared || Math.sign(r.variance) !== Math.sign(a.magnitude)) };
    });
  // La dernière au jour du geste, payée ou non : un paiement importé après, même daté d'avant, se lit donc. Quand elle ne prouve
  // rien, une plus ancienne n’est pas prise pour elle : elle a pu être payée au montant déclaré dès avant le refus.
  const last = read.find((r) => r.on <= a.date);
  return read.some((r) => r.ceased === true && (!last || r.dueDate >= last.dueDate));
}

/**
 * L'écart refusé est-il entre les mêmes comptes, dans le même sens ? La réponse ne garde que la tirelire : l'écart se
 * relit au jour du geste, tel qu'il se proposait alors, ou, s'il ne s'y propose plus, au début de sa période ; ou encore,
 * quand l'argent n'est arrivé qu'après, ce jour-là : reprendre un compte refuse avant que la proposition naisse (#514).
 * Ce jour-là compte la dotation de la période, pas encore virée : un écart qui part de son compte ne s'y relit donc pas.
 */
function sameGap(ledger: Ledger, today: ISODate, x: PlacementAdjustmentProposal, a: AdjustmentAnswer): boolean {
  const then = a.date < today ? a.date : today;
  const refused = placementAdjustments(ledger, then).find((y) => y.tirelireId === x.tirelireId);
  if (refused) return refused.fromAccountId === x.fromAccountId && refused.toAccountId === x.toAccountId;
  const idx = indexLedger(ledger, today);
  const e = idx.tireliresById.get(x.tirelireId)!;
  return gapOpenBefore(ledger, idx, e, budgetPeriodContaining(then, ledger.settings.periodStartDay), x) || (x.fromAccountId !== dotationAccount(e, idx) && gapOpen(ledger, idx, e, tirelireComponents(e, idx, then), x, then));
}

/**
 * Ce que les dotations versées depuis le geste ajoutent à l'écart : lui, moins ce qu'il serait sans elles. Une dotation
 * arrive sur son compte au début de la période ; ce que la tirelire libère en fin de période en repart, comme ce qui
 * en est sorti, dépense ou virement : une dotation déjà dépensée ne creuse pas l'écart.
 */
function grownByDotations(ledger: Ledger, today: ISODate, x: PlacementAdjustmentProposal, a: AdjustmentAnswer): Cents {
  const idx = indexLedger(ledger, today);
  const e = idx.tireliresById.get(x.tirelireId)!;
  const dot = dotationAccount(e, idx);
  let paid = 0;
  for (const s of tirelireTimeline(e, idx, today)) {
    if (s.period.start > a.date && s.period.start <= today) paid += s.dotation;
    if (s.period.end >= a.date && s.period.end < today) paid -= s.releaseParts.get(dot) ?? 0;
  }
  for (const entry of idx.entriesByTirelire.get(e.id) ?? [])
    if (entry.date > a.date && entry.date <= today) for (const f of entry.effects) if (f.accountId === dot && f.amount < 0) paid += f.amount;
  if (paid <= 0) return 0;
  const position = tirelireComponents(e, idx, today);
  const gap = (c: Map<Id, Cents>) => gapBetween(ledger, idx, e, c, x)?.amount ?? 0;
  return Math.max(0, gap(position) - gap(new Map(position).set(dot, (position.get(dot) ?? 0) - paid)));
}

/**
 * L'écart a été comblé depuis le geste : au début d'une période, ou le jour où un virement est arrivé, toujours avant
 * la dotation de la période, qui n'a pas encore pu être virée. Un début de période que l'import n'atteint sur aucun des
 * deux comptes ne prouve rien.
 */
function gapFilled(ledger: Ledger, today: ISODate, x: PlacementAdjustmentProposal, a: AdjustmentAnswer): boolean {
  const startDay = ledger.settings.periodStartDay;
  const idx = indexLedger(ledger, today);
  const e = idx.tireliresById.get(x.tirelireId)!;
  const known = [x.fromAccountId, x.toAccountId].map((id) => knownUntil(ledger, id, today) ?? '').sort()[1]!;
  const geste = budgetPeriodContaining(a.date, startDay);
  for (let p = nextPeriod(geste, startDay); p.start <= today && p.start <= known; p = nextPeriod(p, startDay)) if (componentsBeforeDotation(e, idx, p) && !gapOpenBefore(ledger, idx, e, p, x)) return true;
  return arrivals(e, idx, x.toAccountId, geste.start, today).some((date) => {
    const p = budgetPeriodContaining(date, startDay);
    const position = componentsBeforeDotation(e, idx, p);
    if (!position) return false;
    for (const entry of idx.entriesByTirelire.get(e.id) ?? [])
      if (entry.date >= p.start && entry.date <= date) for (const f of entry.effects) position.set(f.accountId, (position.get(f.accountId) ?? 0) + f.amount);
    return !gapOpen(ledger, idx, e, position, x, date, true);
  });
}

// ── L'acceptation ─────────────────────────────────────────────────────────────────────────────

/** Ce qu'écrit l'acceptation, si la proposition se lit à la date de lecture ; sinon refusé, sans rien rendre à écrire. */
export function acceptCorrection(ledger: Ledger, today: ISODate, s: CorrectionSubject): CorrectionWrite {
  const found = <T>(x: T | undefined): T => {
    if (x === undefined) throw new EditError('Cette proposition ne se lit pas à cette date : rien n’a été écrit.');
    return x;
  };
  switch (s.kind) {
    case 'recurringAdjustment': {
      const x = found(recurringAdjustments(ledger, today).find((y) => y.tirelireId === s.tirelireId));
      const active = alive(ledger.needs).filter((n) => n.tirelireId === s.tirelireId && needActive(n, x.from));
      const needs = spreadRecurring(active, x.proposedAllotment).flatMap(({ need, amount }) => newVersion(ledger, need, x.from, { amount }));
      return { needs, flows: [], operations: [], tirelires: [] };
    }
    case 'dueDateAdjustment': {
      const x = found(dueDateAdjustments(ledger, today).find((y) => y.needId === s.needId));
      return repriced(ledger, alive(ledger.needs).find((n) => n.id === s.needId)!, x.paidAmount, x.from);
    }
    case 'flowAdjustment':
      return found(acceptFlowAdjustment(ledger, today, s.flowId));
    case 'placementAdjustment': {
      const x = found(placementAdjustments(ledger, today).find((y) => y.tirelireId === s.tirelireId));
      return { needs: [], flows: [], operations: [], tirelires: [{ ...alive(ledger.tirelires).find((t) => t.id === s.tirelireId)!, placement: x.proposedPlacement }] };
    }
  }
}
