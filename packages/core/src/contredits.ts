/**
 * Ce que le budget déclare et que le réel contredit durablement (D96, #574) : un besoin récurrent que les
 * dépenses dépassent ou n'atteignent pas, une échéance payée à un autre montant, un placement que l'argent
 * ne suit pas. Trois propositions d'ajustement de plus, à côté de celles de `propositions.ts` ; elles s'en
 * distinguent par leur réponse : l'accepter fait dire au budget ce que le réel dit, et la proposition cesse
 * de naître, si bien qu'aucune réponse ne s'enregistre. Leur refus ne s'offre pas. Une quatrième, un flux dont la
 * dernière occurrence contredit ce qu'il déclare (#575), se lit dans `flux-contredits.ts` et s'accepte ici.
 *
 * Aucun calcul propre du réel, hors le jour jusqu'auquel les dépenses d'une tirelire sont connues : la règle
 * de calibrage et les périodes complètes sont celles du Bilan (`calibrate`, `reviewCategories`), l'échéance
 * payée celle de `reviewProvisions`, l'écart de placement celui du plan (D20). Rien ne s'écrit (I10) : l'acceptation rend ce qu'il faut écrire, et l'appelant l'enregistre.
 *
 * Interne au cœur : `readAlerts` rend les propositions, `acceptAdjustment` les accepte.
 */
import type { Category, Cents, Id, ISODate, Ledger, Need, Operation, PlacementPart, PlannedFlow, SubOperation, Tirelire } from './model.js';
import { activeAt, alive, dueDateFlowForNeed, needActive, needName, realizedOccurrence } from './model.js';
import { componentsBeforeDotation, indexLedger, needCruise, placementGapsAt, settledForTirelire, tirelireComponents, type LedgerIndex } from './balances.js';
import { budgetPeriodContaining, nextOccurrence, nextPeriod, previousPeriod, type Period } from './periods.js';
import { addDays, addMonths, maxDate } from './dates.js';
import { isOnce } from './depense-unique.js';
import { isVariableCharge, payingFlow } from './charge-variable.js';
import { EditError } from './edit.js';
import { newFlowVersionId, closeFlow, carriedOperations } from './version-flux.js';
import { amountWithinTolerance, knownUntil } from './matching.js';
import { computePlan } from './plan.js';
import { hasBudget } from './lecture-budget.js';
import { pairGaps } from './retours-echeance.js';
import { ANY_DATE, averagedSpending, calibrate, completePeriods, historyStart, isTirelireLine, provisionPayments, reviewCategories, reviewedLines, reviewProvisions, unattachedByCategory, unclassifiedOperations } from './review.js';
import { dueDateShortfalls, type SmoothingPart } from './shortfall.js';
import { newVersion, spreadRecurring } from './version-besoin.js';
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
export type CorrectionSubject = { kind: 'recurringAdjustment' | 'placementAdjustment'; tirelireId: Id } | { kind: 'dueDateAdjustment'; needId: Id } | { kind: 'flowAdjustment'; flowId: Id };

/** Ce que l'acceptation écrit : l'appelant l'enregistre, tel quel (I10). Aucune réponse n'en fait partie. */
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

/** Ce que disent les six dernières périodes complètes au plus, quand l'import a `late` périodes de retard ; rien s'il y en a moins de deux. */
function readSpending(ledger: Ledger, idx: LedgerIndex, lue: Period, suivante: Period, late: number, today: ISODate) {
  const first = historyStart(ledger)!;
  const read = endedPeriods(ledger, lue, FULL_CALIBRATION, late).filter((p) => p.start >= first);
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
    const overlaps = (n: Need) => (!n.activeFrom || n.activeFrom <= read.at(-1)!.end) && (!n.activeTo || n.activeTo >= read[0]!.start);
    if (needs.some((n) => n.kind !== 'recurring' && (needActive(n, from) || overlaps(n)))) continue;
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
    if (!needActive(need, from) || isOnce(need) || isVariableCharge(ledger, need, r.dueDate)) continue;
    const flow = dueDateFlowForNeed(need, ledger.plannedFlows, r.dueDate)!;
    // Deux échéances d'une tirelire à des dates voisines : ce prélèvement est peut-être celui de l'autre (D28).
    if (flow.variable || payingFlow(ledger, need, r.dueDate)?.id !== flow.id) continue;
    if (Math.abs(r.variance) <= ledger.settings.orderRounding || amountWithinTolerance({ ...flow, amount: -r.target }, -r.paid).ok) continue;
    const payments = provisionPayments(idx, byId, e.id, flow.id, r.dueDate).map((x) => x.operation);
    if (payments.some((o) => o.oneOff)) continue;
    // Un rythme court met deux échéances dans la même fenêtre : leur somme n'est le montant d'aucune.
    const occurrences = [...new Set(payments.map((o) => realizedOccurrence(o, byId)!.date))];
    if (occurrences.length > 1) continue;
    // Un premier acompte n'est pas une baisse : la fenêtre doit être close.
    if (r.paid < r.target && today <= addDays(maxDate(r.dueDate, occurrences[0]!), flow.dateWindowDays)) continue;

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

/** Le placement que dit une position : « le reste » où il y a le plus, une part fixe sur chacun des autres comptes. */
function placementOf(components: Map<Id, Cents>): PlacementPart[] {
  const sorted = [...components].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1));
  return sorted.map(([accountId, amount], i) => ({ accountId, share: i === 0 ? { kind: 'variable' } : { kind: 'fixed', amount } }));
}

export function placementAdjustments(ledger: Ledger, today: ISODate): PlacementAdjustmentProposal[] {
  if (nothingToSay(ledger) || !alive(ledger.tirelires).some((t) => t.placement.length > 0)) return [];
  const idx = indexLedger(ledger);
  // Sans compte principal, le premier compte du placement reçoit les dotations : le changer déplacerait l'argent.
  if (!idx.principal) return [];
  const { lue, precedente } = readPeriods(ledger, today);
  const threshold = ledger.settings.transferThreshold ?? 0;
  const known = (accountId: Id) => (knownUntil(ledger, accountId, today) ?? '') >= lue.start;
  const lasting = (e: Tirelire, p: Period, from: Id, to: Id): boolean => {
    const position = componentsBeforeDotation(e, idx, p);
    if (!position) return false;
    const gaps = pairGaps(e, placementGapsAt(e, position, idx).filter((g) => !settledForTirelire(e, idx.accountsById.get(g.accountId))), threshold);
    return gaps.some((g) => g.fromAccountId === from && g.toAccountId === to && g.status === 'todo');
  };
  const out: PlacementAdjustmentProposal[] = [];
  for (const g of computePlan(ledger, today, today).gaps) {
    const e = idx.tireliresById.get(g.tirelireId)!;
    if (g.status !== 'todo' || g.before || e.placement.length === 0 || out.some((x) => x.tirelireId === e.id)) continue;
    if (!known(g.fromAccountId) && !known(g.toAccountId)) continue;
    if (![lue, precedente].every((p) => lasting(e, p, g.fromAccountId, g.toAccountId)) || arrived(e, idx, g.toAccountId, precedente.start, today)) continue;
    const position = tirelireComponents(e, idx, today);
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

/** Un virement a-t-il apporté de l'argent de cette tirelire sur ce compte, entre ces deux dates comprises ? */
function arrived(e: Tirelire, idx: LedgerIndex, accountId: Id, from: ISODate, to: ISODate): boolean {
  return (idx.entriesByTirelire.get(e.id) ?? []).some((x) => x.operation.transferAccountId && x.date >= from && x.date <= to && x.effects.some((y) => y.accountId === accountId && y.amount > 0));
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
