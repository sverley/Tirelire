/**
 * Un flux gardé dont la dernière occurrence contredit ce qu'il déclare (D96, #575) : arrivée à un autre montant,
 * à une autre date, ou pas arrivée. La correction se propose dès la première fois, au-delà de la tolérance et de
 * la fenêtre du flux (D12) ; l'accepter fait dire au flux ce que la banque fait, et la proposition cesse de naître.
 *
 * Aucun calcul propre du réel : ce qu'est devenue une occurrence vient de `flowOccurrences`, ce qui se propose pour
 * elle d'`occurrenceProposals`, ce qui s'offre à elle d'`offeredOperations`. L'acceptation rejoue, sur une copie du
 * grand livre, les écritures des gestes qui existent — « Confirmer », « Reprendre une opération », « N'aura pas
 * lieu », corriger « à partir de la période suivante » (D51), « Arrêter » (#682, #677), enregistrer l'ordre (D60) —
 * et rend ce qu'elles écrivent : rien ne s'enregistre ici (I10).
 *
 * Interne au cœur : `readAlerts` rend les propositions, `acceptAdjustment` les accepte.
 */
import type { Category, Cents, Id, ISODate, Ledger, Need, Operation, Periodicity, PlannedFlow, PlannedFlowKind, SubOperation, Tirelire } from './model.js';
import { activeAt, alive, flowTirelire, monthsOf, standingOrderTarget, shownLabel } from './model.js';
import { payingFlow } from './charge-variable.js';
import { occurrenceDates, reprisesDuFlux } from './correspondance.js';
import { addDays, addMonths, addUnits, diffDays, maxDate, minDate, parseDate } from './dates.js';
import { closeNeed, firstPeriodFrom, isOnce } from './depense-unique.js';
import { uuidv7 } from './ids.js';
import {
  amountWithinTolerance, applyMatch, correctPlannedOperation, flowOccurrences, labelMatcher, occurrenceKey, occurrenceProposals, proposeInternalTransfers, proposeMatches,
  outsideWindowOperations, readLabelPattern, tracksOperations, type FlowOccurrence, type Patch,
} from './matching.js';
import { budgetPeriodContaining, nextOccurrence, nextPeriod, type Period } from './periods.js';
import { resumeStandingOrderProposal } from './plan.js';
import { offeredOperations, resumeOccurrence, resumeOccurrenceOnce } from './reprise-occurrence.js';
import { transferDoubts } from './retours-virement.js';
import { carryOccurrences, openFlowVersion, stopSpread, writeIncome, writtenIncome, type SpreadTarget } from './revenu-reparti.js';
import { isSeasonal } from './saison.js';
import type { LedgerKey } from './schema.js';
import { newVersion, writeNeed } from './version-besoin.js';
import { closeFlow, inValidity, newFlowVersionId, versionsAfter } from './version-flux.js';

/** Les attendus non reçus se cherchent depuis ce nombre de jours avant la première période lue (D12). */
export const ATTENDUS_AVANT = 60;
/** Au-delà, la dernière occurrence constatée est trop ancienne pour rien proposer. */
const MOIS_LUS = 24;
/** Un prélèvement paie une échéance à quinze jours au plus de sa date, comme `payingFlow`. */
const JOURS_VOISINS = 15;

/** Un flux gardé que sa dernière occurrence contredit : corriger son montant, sa date, les deux, ou l'arrêter. */
export interface FlowAdjustmentProposal {
  flowId: Id;
  flowName: string;
  flowKind: PlannedFlowKind;
  /** L'occurrence constatée. */
  occurrenceDate: ISODate;
  /** Son montant déclaré, signé comme le flux. */
  declaredAmount: Cents;
  /** L'opération constatée ; absente quand rien n'est arrivé. */
  operationId?: Id;
  operationLabel?: string;
  observedAmount?: Cents;
  observedDate?: ISODate;
  /** L'accepter la rapproche de l'occurrence : elle ne l'est pas encore. */
  matchesOperation?: true;
  /** Le montant à écrire, signé ; absent si le montant ne se corrige pas. */
  proposedAmount?: Cents;
  /** La première occurrence à la nouvelle date ; absente si la date ne se corrige pas. */
  proposedDate?: ISODate;
  /** Le dernier jour du flux, quand il est proposé de l'arrêter. */
  stopsOn?: ISODate;
  /** Un ordre permanent (D60) : son montant s'enregistre aussitôt. */
  standingOrder?: true;
  /** Le besoin que le flux paie, quand il change avec lui (D53). */
  needId?: Id;
  /** L'occurrence n'était pas reçue, et la seule opération reconnue se propose à une autre date (#836) : elle peut aussi se reprendre cette fois seulement, et « non reçu » se tait. */
  once?: true;
  /** Le premier jour de la période suivante. */
  from: ISODate;
}

/** Ce que l'acceptation change du projet, à écrire tel quel. */
export interface FlowAdjustmentWrite {
  needs: Need[];
  flows: PlannedFlow[];
  operations: Operation[];
  tirelires: Tirelire[];
  subOperations: SubOperation[];
  categories: Category[];
  /** Les lignes à retirer : une saisie de moins, la réserve d'un revenu arrêté qui n'a jamais servi (#682). */
  removed: Array<{ key: LedgerKey; id: Id }>;
}

/** La nouvelle date d'un rythme : le jour où sa version s'ouvre, et ce qu'elle devient. */
interface Cut {
  /** Le premier jour de la nouvelle version : `from`, ou plus tard quand un cycle à cheval reste à l'ancienne. */
  opens: ISODate;
  periodicity: Periodicity;
  /** La première occurrence à la nouvelle date, et celle qu'elle remplace. */
  first: ISODate;
  replaces: ISODate;
}

/** La proposition, avec ce qu'il faut pour l'écrire. */
interface Found {
  x: FlowAdjustmentProposal;
  flow: PlannedFlow;
  operation?: Operation;
  need?: Need;
  cut?: Cut;
}

const monthIndex = (d: ISODate): number => {
  const { y, m } = parseDate(d);
  return y * 12 + m - 1;
};

/** Un rythme au jour où `observed` a réalisé `occurrence`, à partir de `from`, sans sauter ni compter deux fois un cycle ; rien si aucune coupure ne le permet. */
function shiftedRhythm(p: Periodicity, occurrence: ISODate, observed: ISODate, from: ISODate): Cut | undefined {
  const parMois = p.unit === 'month' || p.unit === 'year';
  const shift = parMois ? monthIndex(observed) - monthIndex(occurrence) : 0;
  const moved = (d: ISODate): ISODate => (parMois ? addMonths(observed, monthIndex(d) - monthIndex(occurrence)) : addDays(observed, diffDays(occurrence, d)));
  // Un cycle dont l'une ou l'autre date tombe avant `from` reste à l'ancienne version, avec sa date.
  let last = occurrence;
  let next = nextOccurrence(p, addDays(last, 1));
  while (next < from || moved(next) < from) {
    last = next;
    next = nextOccurrence(p, addDays(last, 1));
  }
  const first = moved(next);
  let opens = maxDate(from, addDays(last, 1));
  // L'ancrage est la première occurrence ; dans un mois trop court, un cycle d'avant, qui garde le jour constaté.
  let anchorDate = first;
  for (let d = last; parMois && parseDate(anchorDate).d !== parseDate(observed).d; ) {
    anchorDate = moved(d);
    opens = maxDate(opens, addDays(anchorDate, 1));
    d = addUnits(d, -p.interval, p.unit);
  }
  if (first < opens) return undefined;
  const months = p.months && shift % 12 !== 0 ? p.months.map((m) => ((((m - 1 + shift) % 12) + 12) % 12) + 1).sort((a, b) => a - b) : p.months;
  return { opens, periodicity: { ...p, anchorDate, ...(months ? { months } : {}) }, first, replaces: next };
}

/** Le même changement de date pour le besoin que ce flux paie, à partir de `from` ; rien si leurs rythmes ne se correspondent pas. */
function shiftedNeed(need: Need, cut: Cut, from: ISODate): Periodicity | undefined {
  const p = need.periodicity;
  if (!p || cut.opens !== from || isOnce(need) || p.months || cut.periodicity.months || monthsOf(p) !== monthsOf(cut.periodicity)) return undefined;
  return Math.abs(diffDays(nextOccurrence(p, from), cut.replaces)) <= JOURS_VOISINS ? { ...p, anchorDate: cut.periodicity.anchorDate } : undefined;
}

/** L'opération se propose-t-elle pour autre chose que cette occurrence ? Lu une fois, à la première demande. */
function otherProposals(ledger: Ledger): (operationId: Id, key: string) => boolean {
  let targets: Map<Id, Set<string>> | undefined;
  const read = () => {
    const out = new Map<Id, Set<string>>();
    const add = (id: Id, target: string) => void out.set(id, (out.get(id) ?? new Set()).add(target));
    for (const m of proposeMatches(ledger, '0000-01-01', '9999-12-31')) add(m.operationId, occurrenceKey(m.flowId, m.expectedDate));
    for (const p of proposeInternalTransfers(ledger)) for (const id of [p.debitId, p.creditId]) add(id, `paire|${p.debitId}|${p.creditId}`);
    for (const d of transferDoubts(ledger)) add(d.operationId, 'virement');
    return out;
  };
  return (operationId, key) => [...((targets ??= read()).get(operationId) ?? [])].some((t) => t !== key);
}

function findAdjustments(ledger: Ledger, today: ISODate): Found[] {
  const flows = alive(ledger.plannedFlows);
  if (!flows.length || !ledger.operations.some((o) => !o.deletedAt && o.origin === 'imported')) return [];
  const startDay = ledger.settings.periodStartDay;
  const current = budgetPeriodContaining(today, startDay);
  const next = nextPeriod(current, startDay);
  const accounts = new Set(alive(ledger.accounts).map((a) => a.id));
  const principalId = alive(ledger.accounts).find((a) => a.kind === 'principal')?.id;
  const operations = new Map(alive(ledger.operations).map((o) => [o.id, o]));
  const proposals = occurrenceProposals(ledger);
  const elsewhere = otherProposals(ledger);
  const out: Found[] = [];
  for (const f of flows) {
    if (!accounts.has(f.accountId) || !activeAt(f, next.start) || isOnce(f) || isSeasonal(ledger, f) || !tracksOperations(ledger, f.accountId)) continue;
    // Une version lui succède déjà dans la période suivante : il ne lui reste que son cycle à cheval.
    if (f.activeTo && versionsAfter(ledger, f).some((v) => v.activeFrom! <= next.end)) continue;
    const found = readFlow(f);
    if (found) out.push(found);
  }
  // Une opération que deux flux prendraient est une dispute (D12) : rien ne se propose.
  const taken = out.map(({ x }) => (x.matchesOperation ? x.operationId : undefined));
  return out.filter((_, i) => taken[i] === undefined || taken.indexOf(taken[i]) === taken.lastIndexOf(taken[i]));

  /**
   * Les occurrences constatées depuis 24 mois, de la plus ancienne à la plus récente ; une opération d'après la date
   * de lecture n'en constate aucune. Avec elles, celles encore attendues qu'une opération retenue ailleurs dispute.
   */
  function observedOccurrences(f: PlannedFlow): FlowOccurrence[] {
    const known = (id: Id | undefined) => !!id && operations.get(id)!.date <= today;
    const reached = [...occurrenceDates(ledger, f).values()].reduce(maxDate, addDays(today, f.dateWindowDays));
    return flowOccurrences(ledger, f, addMonths(today, -MOIS_LUS), reached, today, proposals).filter(
      (o) =>
        o.status === 'nonRecue' ||
        (o.status === 'attendue' && o.proposals?.some((p) => known(p.operationId))) ||
        (o.status === 'pointee' && known(o.operationId)) ||
        (o.status === 'aConfirmer' && known(o.proposals!.find((p) => p.retained)!.operationId)),
    );
  }

  function readFlow(f: PlannedFlow): Found | undefined {
    const seen = observedOccurrences(f);
    const o = seen.at(-1);
    // Une dispute : l'utilisateur lève d'abord le doute (D12).
    if (!o || o.status === 'attendue') return undefined;
    // Il lui reste une occurrence à corriger ou à arrêter, à partir de `from`.
    if (!inValidity(f, nextOccurrence(f.periodicity, maxDate(next.start, addDays(o.date, 1))))) return undefined;
    const need = provisionedNeed(f);
    if (need === 'doubtful') return undefined;
    const base = {
      flowId: f.id,
      flowName: f.name,
      flowKind: f.kind,
      occurrenceDate: o.date,
      declaredAmount: f.amount,
      ...(principalId && standingOrderTarget(f, principalId) ? { standingOrder: true as const } : {}),
      from: next.start,
    };
    if (o.status === 'nonRecue') return readMissing(f, o, need, base, seen.slice(0, -1).some((x) => x.status === 'nonRecue'));

    const operation = operations.get(o.status === 'pointee' ? o.operationId! : o.proposals!.find((p) => p.retained)!.operationId)!;
    if (operation.origin !== 'imported' || operation.oneOff) return undefined;
    if (o.status === 'pointee') {
      const dates = occurrenceDates(ledger, f);
      if (reprisesDuFlux(ledger, f.id).filter((r) => dates.get(r.plannedDate!) === o.date).length > 1) return undefined;
    } else if (o.proposals!.length > 1 || elsewhere(operation.id, occurrenceKey(f.id, o.date))) return undefined;
    const amount = !need && !f.variable && !amountWithinTolerance(f, operation.amount).ok && !alwaysChanges(f, seen) ? operation.amount : undefined;
    const cut = o.status === 'pointee' && outsideWindow(f, o, operation) ? cutAt(f, o, operation, need) : undefined;
    if (amount === undefined && !cut) return undefined;
    return corrected(f, base, operation, o.status !== 'pointee', amount, cut, need);
  }

  type Base = Pick<FlowAdjustmentProposal, 'flowId' | 'flowName' | 'flowKind' | 'occurrenceDate' | 'declaredAmount' | 'standingOrder' | 'from'>;

  function corrected(f: PlannedFlow, base: Base, operation: Operation, matches: boolean, amount: Cents | undefined, cut: Cut | undefined, need: Need | undefined): Found {
    const x: FlowAdjustmentProposal = {
      ...base,
      operationId: operation.id,
      operationLabel: shownLabel(operation),
      observedAmount: operation.amount,
      observedDate: operation.date,
      ...(matches ? { matchesOperation: true } : {}),
      ...(amount === undefined ? {} : { proposedAmount: amount }),
      ...(cut ? { proposedDate: cut.first } : {}),
      ...(need ? { needId: need.id } : {}),
    };
    return { x, flow: f, operation, ...(cut ? { cut } : {}), ...(need ? { need } : {}) };
  }

  /** Rien n'est arrivé dans la fenêtre : la seule opération reconnue, à une autre date, ou la fin. */
  function readMissing(f: PlannedFlow, o: FlowOccurrence, need: Need | undefined, base: Base, earlierMissing: boolean): Found | undefined {
    if (o.date < addDays(current.start, -ATTENDUS_AVANT)) return undefined;
    const pattern = readLabelPattern(f.labelPattern);
    const recognizes = pattern ? labelMatcher(pattern) : () => false;
    const offered = offeredOperations(ledger, f.id, o.date).map((x) => x.operation);
    const recognized = offered.filter(recognizes);
    const answers = outsideWindowOperations(ledger, f, o.date, o.date, today, proposals).get(o.date);
    if (recognized.length === 1) {
      const operation = recognized[0]!;
      if (operation.oneOff || operation.date > today || !outsideWindow(f, o, operation) || !amountWithinTolerance(f, operation.amount).ok || elsewhere(operation.id, occurrenceKey(f.id, o.date))) return undefined;
      const cut = cutAt(f, o, operation, need);
      const found = cut && corrected(f, base, operation, true, undefined, cut, need);
      // Arrivée avant la fenêtre quand un manque plus ancien reste : elle paie plus probablement celui-là, « non reçu » se dit (#836), sauf si elle répond à celle-ci (#951).
      return found && (earlierMissing && operation.date < o.date && !answers?.some((x) => x.operationId === operation.id) ? found : { ...found, x: { ...found.x, once: true } });
    }
    if (recognized.length || answers || offered.some((x) => amountWithinTolerance(f, x.amount).ok)) return undefined;
    return { x: { ...base, stopsOn: current.end, ...(need ? { needId: need.id } : {}) }, flow: f, ...(need ? { need } : {}) };
  }

  /** Trois occurrences de suite hors tolérance, à trois montants qui s'écartent deux à deux de plus que la tolérance : aucun n'est plus vrai qu'un autre. */
  function alwaysChanges(f: PlannedFlow, seen: FlowOccurrence[]): boolean {
    const amounts = seen.slice(-3).map((o) => {
      const operation = operations.get(o.operationId ?? o.proposals?.find((p) => p.retained)?.operationId ?? '');
      return operation?.origin === 'imported' ? operation.amount : undefined;
    });
    const [a, b, c] = amounts;
    if (a === undefined || b === undefined || c === undefined || amounts.some((x) => amountWithinTolerance(f, x!).ok)) return false;
    const apart = (x: Cents, y: Cents) => !amountWithinTolerance(f, f.amount + Math.sign(f.amount) * Math.abs(x - y)).ok;
    return apart(a, b) && apart(b, c) && apart(a, c);
  }

  function outsideWindow(f: PlannedFlow, o: FlowOccurrence, operation: Operation): boolean {
    return Math.abs(diffDays(o.date, operation.date)) > f.dateWindowDays;
  }

  function cutAt(f: PlannedFlow, o: FlowOccurrence, operation: Operation, need: Need | undefined): Cut | undefined {
    const cut = shiftedRhythm(f.periodicity, o.date, operation.date, next.start);
    // La fin de validité ne bouge pas (D51) : il faut qu'il reste une occurrence à la nouvelle date.
    if (!cut || !inValidity(f, cut.first) || !inValidity(f, cut.replaces) || (need && !shiftedNeed(need, cut, next.start))) return undefined;
    return cut;
  }

  /** Le besoin que ce prélèvement paie à `from` (D53) ; « doubtful » si sa tirelire a des échéances en vigueur dont aucune n'est la sienne. */
  function provisionedNeed(f: PlannedFlow): Need | 'doubtful' | undefined {
    const tirelireId = f.kind === 'dueDate' ? flowTirelire(f) : undefined;
    const needs = tirelireId ? alive(ledger.needs).filter((n) => n.tirelireId === tirelireId && n.kind === 'dueDate' && activeAt(n, next.start)) : [];
    return needs.length ? (needs.find((n) => payingFlow(ledger, n, next.start)?.id === f.id) ?? 'doubtful') : undefined;
  }
}

/** Les propositions à la date de lecture, une par flux au plus ; rien ne s'écrit (I10). */
export const flowAdjustments = (ledger: Ledger, today: ISODate): FlowAdjustmentProposal[] => findAdjustments(ledger, today).map(({ x }) => x);

// ── L'acceptation ─────────────────────────────────────────────────────────────────────────────

type Row = { id: Id };

/** Une copie du grand livre où des gestes s'écrivent, et ce qu'ils y ont changé. */
export function draft(ledger: Ledger, today: ISODate): { d: SpreadTarget; patch: (p: Patch) => void; written: () => FlowAdjustmentWrite } {
  const copy = { ...ledger } as unknown as Record<string, Row[]>;
  const touched = new Map<LedgerKey, Set<Id>>();
  const put = (key: LedgerKey, id: Id, row?: Row) => {
    touched.set(key, (touched.get(key) ?? new Set()).add(id));
    const rows = copy[key]!;
    copy[key] = !row ? rows.filter((r) => r.id !== id) : rows.some((r) => r.id === id) ? rows.map((r) => (r.id === id ? row : r)) : [...rows, row];
  };
  const d: SpreadTarget = {
    ledger: copy as unknown as Ledger,
    asOf: today,
    upsert: (key, row) => put(key, row.id, row),
    remove: (key, id) => put(key, id),
    newId: uuidv7,
    mainAccountId: () => alive(ledger.accounts).find((a) => a.kind === 'principal')?.id ?? '',
  };
  const rows = <K extends LedgerKey>(key: K): Ledger[K] => [...(touched.get(key) ?? [])].flatMap((id) => copy[key]!.filter((r) => r.id === id)) as unknown as Ledger[K];
  return {
    d,
    patch: (p) => {
      for (const o of p.operations) d.upsert('operations', o);
      for (const s of p.subOperations) d.upsert('subOperations', s);
      for (const id of p.removedSubOperations ?? []) d.remove('subOperations', id);
    },
    written: () => ({
      needs: rows('needs'),
      flows: rows('plannedFlows'),
      operations: rows('operations'),
      tirelires: rows('tirelires'),
      subOperations: rows('subOperations'),
      categories: rows('categories'),
      removed: [...touched].flatMap(([key, ids]) => [...ids].filter((id) => !copy[key]!.some((r) => r.id === id) && (ledger[key] as Row[]).some((r) => r.id === id)).map((id) => ({ key, id }))),
    }),
  };
}

/** Ce qu'écrit l'acceptation de la proposition qui se lit sur ce flux ; rien si aucune ne s'y lit. */
export function acceptFlowAdjustment(ledger: Ledger, today: ISODate, flowId: Id): FlowAdjustmentWrite | undefined {
  const found = findAdjustments(ledger, today).find(({ x }) => x.flowId === flowId);
  if (!found) return undefined;
  const { x, operation, need, cut } = found;
  const { d, patch, written } = draft(ledger, today);
  if (x.matchesOperation) patch(match(ledger, x, operation!));
  if (x.stopsOn) {
    patch(correctPlannedOperation(ledger, x.flowId, x.occurrenceDate, 0, x.occurrenceDate));
    if (need) stopNeed(d, need, x.stopsOn);
    stopSpread(d, found.flow, closeFlow(found.flow, x.stopsOn), true);
    return written();
  }
  let flow = found.flow;
  if (x.proposedAmount !== undefined && x.standingOrder) {
    // L'ordre enregistré dit ce que la banque exécute : aussitôt, et il n'est plus gardé tel quel (D60).
    flow = resumeStandingOrderProposal({ ...flow, amount: x.proposedAmount });
    d.upsert('plannedFlows', flow);
    if (!cut) return written();
  }
  const opens = cut?.opens ?? x.from;
  const changed: PlannedFlow = { ...flow, ...(x.proposedAmount === undefined ? {} : { amount: x.proposedAmount }), ...(cut ? { periodicity: cut.periodicity } : {}) };
  if (flow.activeFrom && flow.activeFrom >= opens) writeIncome(d, flow, changed);
  else {
    openFlowVersion(d, flow, { ...writtenIncome(d.ledger, flow, { ...changed, activeFrom: opens }, today, true), id: newFlowVersionId(ledger, flow.id, opens) });
    carryOccurrences(d);
  }
  if (need && cut) for (const n of newVersion(d.ledger, need, x.from, { periodicity: shiftedNeed(need, cut, x.from)! })) d.upsert('needs', n);
  return written();
}

/**
 * « Reprendre cette fois seulement » (#836) : l'opération nommée rapprochée de l'occurrence, comme par « Reprendre une
 * opération », et marquée « ponctuelle » (D22) ; le flux ne change pas. Rien si la proposition ne se lit pas, ou n'offre
 * pas ce geste.
 */
export function takeFlowOnce(ledger: Ledger, today: ISODate, flowId: Id): FlowAdjustmentWrite | undefined {
  const found = findAdjustments(ledger, today).find(({ x }) => x.flowId === flowId && x.once);
  if (!found) return undefined;
  const { patch, written } = draft(ledger, today);
  patch(resumeOccurrenceOnce(ledger, found.x.operationId!, flowId, found.x.occurrenceDate));
  return written();
}

/** Le rapprochement que l'acceptation fait : celui de « Confirmer » pour une opération qui se propose, sinon celui de « Reprendre une opération ». */
function match(ledger: Ledger, x: FlowAdjustmentProposal, operation: Operation): Patch {
  const proposal = occurrenceProposals(ledger).get(occurrenceKey(x.flowId, x.occurrenceDate))?.find((p) => p.operationId === operation.id);
  return proposal ? applyMatch(ledger, proposal) : resumeOccurrence(ledger, operation.id, x.flowId, x.occurrenceDate);
}

/** L'arrêt d'une échéance à la fin de la période en cours, comme à l'écran Tirelires (#677) : celle qui n'aurait encore rien doté se retire. */
function stopNeed(d: SpreadTarget, need: Need, end: Period['end']): void {
  const opening = alive(d.ledger.tirelires).find((t) => t.id === need.tirelireId)!.openingDate;
  const first = firstPeriodFrom(need.activeFrom ? maxDate(need.activeFrom, opening) : opening, d.ledger.settings.periodStartDay);
  if (first.start > end) d.remove('needs', need.id);
  else writeNeed(d, need, closeNeed(d.ledger, need, need.activeTo ? minDate(need.activeTo, end) : end));
}
