/**
 * Le rapport (#628, D101) : la lecture d'un projet à une date, selon un patron — une liste ordonnée de blocs
 * pris dans un catalogue, avec leurs options, et un périmètre facultatif. Un patron est une donnée : ajouter,
 * retirer ou déplacer un bloc ne demande pas de code ; un bloc nouveau en demande, dans `REPORT_BLOCKS`.
 *
 * Chaque valeur vient de la fonction du cœur qui la donne au Plan ou au Bilan (D89, principe 13) : les blocs
 * choisissent et rangent. Seuls l'évolution des tirelires et les versements réguliers se calculent ici, sur
 * les virements réels et leurs parts (D21), sans aucun montant du budget. Rien ne s'écrit (I10).
 */
import { missingFlowAlerts, readAlerts, type AwaitingReserveAlert, type LifestyleAlert, type DueDateShortfallAlert, type MissingFlowAlert, type TransferAccountProposalAlert, type TransferPairProposalAlert } from './alertes.js';
import { transferGroups, transfersAwaiting, type TransferGroup } from './virements-a-confirmer.js';
import { figureOfAmounts, goalsFigure, listFigure, signedTotals, twoWayTotals, type ListFigure } from './chiffre-de-liste.js';
import { indexLedger, needCruise, needSnapshots, periodSnapshot, tirelireBalance, type LedgerIndex } from './balances.js';
import { durationPeriods, readDurationTotals, type DurationTotals } from './bilan-duree.js';
import { readToAdjust, type BalanceShortfall, type BalanceWarningAlert, type RealProposal, type ToAdjust } from './ecran-bilan.js';
import { countOrderStates, orderCards, orderInstruction, proposalShown, proposedOrder, recordedOrders, signaledPartRequests, standingOrderState, type OrderCounts, type OrderInstruction, type StandingTransferState } from './ecran-plan.js';
import { detectSeries } from './flux-depuis-operations.js';
import { maxDate, shortDate } from './dates.js';
import { isOnce } from './depense-unique.js';
import { formatCents } from './money.js';
import { dueDateShortfalls } from './shortfall.js';
import { alive, needActive, needName, realizedOccurrence, standingOrderTarget, type Cents, type Id, type ISODate, type Ledger, type Need } from './model.js';
import { flowPartsReader, scopeOf, SCOPE_KINDS, type FlowPart, type Scope, type ScopeElements, type ScopeKind } from './perimetre.js';
import { budgetPeriodContaining, nextOccurrence, nextPeriod, type Period } from './periods.js';
import { computePlan, monthlyEquivalent, unknownBalanceProposals, type AccountCharges, type Plan, type PlanTransfer, type SurplusReading } from './plan.js';
import { completePeriods, dropLoneOwnRows, historyStart, isTirelireLine, MIN_CALIBRATION_PERIODS, readBudgetComparison, reviewAverage, reviewCategories, reviewedLines, type AttachmentGap, type BudgetVerdict, type PeriodSpend, type ToClassify } from './review.js';
import { accountTransfers, savingReader, type AccountTransfer, type TransferPart } from './virements-comptes.js';
import { enLecture } from './lecture-gardee.js';

export type { TransferGroup, TransferGroupSide } from './virements-a-confirmer.js';
export type { ListFigure, ListTotal } from './chiffre-de-liste.js';
export type { OrderCounts, StandingTransferState } from './ecran-plan.js';

// ── Le patron ─────────────────────────────────────────────────────────────────────────────────

/** Un patron, tel qu'une donnée le porte : un bloc, une option ou un genre de périmètre qu'il nomme peut être inconnu de cette version (C8). */
export interface ReportPattern {
  id: string;
  name: string;
  /** Une phrase qui dit à quoi il répond. */
  description: string;
  blocks: ReadonlyArray<{ block: string; options?: Readonly<Record<string, unknown>> }>;
  /** Des identifiants du projet, par genre (`categories`, `tirelires`, `accounts`, `flows`), chacun facultatif. */
  scope?: Readonly<Record<string, unknown>>;
  /** D'où il vient, posé par `reportPatterns` ; absent d'un patron composé hors du fichier. */
  origin?: PatternOrigin;
}

/** La sorte d'un patron (#630) : fourni avec l'application, ou de l'utilisateur, lié à un patron fourni ou personnel. */
export interface PatternOrigin {
  kind: 'provided' | 'linked' | 'personal';
  /** Lié : l'identifiant du patron fourni qu'il suit. */
  follows?: string;
  /** Lié : cette version ne fournit pas le patron qu'il suit. */
  missing?: true;
}

/** La durée qu'un bloc lit : un nombre de périodes jusqu'à celle de la date de lecture, ou tout l'historique. */
export type ReportPeriods = number | 'all';
/** Au-delà, les dates sortent du calendrier. */
const MAX_PERIODS = 12000;

/** Ce que le rapport a laissé de côté : ce que cette version ne connaît pas, ou un élément du périmètre qui n'est plus dans le projet. */
export type LeftAside =
  | { kind: 'pattern'; pattern: string; message: string }
  | { kind: 'block'; block: string; message: string }
  | { kind: 'option'; block: string; option: string; message: string }
  | { kind: 'field'; field: string; message: string }
  | { kind: 'scopeKind'; scopeKind: string; message: string }
  | { kind: 'scopeElement'; scopeKind: ScopeKind; id: Id; reason: 'unknown' | 'removed'; message: string };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Ce qu'une option vaut : « periods », une durée ; « countSpent », oui ou non. */
function optionRefusal(option: string, value: unknown): string | undefined {
  if (option === 'countSpent') return typeof value === 'boolean' ? undefined : `est true ou false : ${JSON.stringify(value)} n’en est pas un.`;
  if (value === 'all' || (Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MAX_PERIODS)) return undefined;
  return `est un nombre entier de périodes, d’au moins 1 (et d’au plus ${MAX_PERIODS}), ou "all" : ${JSON.stringify(value)} n’en est pas un.`;
}

/** Refuse un patron mal formé ou une valeur d'option impossible (`RangeError`), en disant laquelle ; rend ce que cette version n'en connaît pas. */
export function checkPattern(pattern: unknown, catalogue: ReportOffer['blocks'] = REPORT_BLOCKS): { pattern: ReportPattern; leftAside: LeftAside[] } {
  const refuse = (why: string): never => {
    throw new RangeError(`Ce modèle ne se lit pas : ${why}`);
  };
  if (!isRecord(pattern)) return refuse('un modèle est un objet qui porte « id », « name », « description » et « blocks ».');
  const leftAside: LeftAside[] = [];
  // Un patron du fichier peut n'avoir pas de phrase ; un patron composé dit la sienne.
  const texts = pattern['origin'] ? (['id', 'name'] as const) : (['id', 'name', 'description'] as const);
  for (const k of texts) if (typeof pattern[k] !== 'string' || !pattern[k].trim()) refuse(`« ${k} » est un texte non vide.`);
  for (const k of Object.keys(pattern))
    if (!['id', 'name', 'description', 'blocks', 'scope', 'origin'].includes(k)) leftAside.push({ kind: 'field', field: k, message: `Le champ « ${k} » du modèle est inconnu de cette version : il est laissé de côté.` });
  if (!Array.isArray(pattern['blocks'])) return refuse('« blocks » est une liste de blocs.');
  for (const [i, b] of (pattern['blocks'] as unknown[]).entries()) {
    const where = `le bloc ${i + 1}`;
    if (!isRecord(b) || typeof b['block'] !== 'string' || !b['block']) return refuse(`${where} est un objet dont « block » nomme un bloc du catalogue.`);
    if (b['options'] !== undefined && !isRecord(b['options'])) refuse(`les « options » de ${where}, « ${b['block']} », sont un objet.`);
    for (const k of Object.keys(b))
      if (k !== 'block' && k !== 'options') leftAside.push({ kind: 'field', field: `blocks[${i}].${k}`, message: `Le champ « ${k} » du bloc « ${b['block']} » est inconnu de cette version : il est laissé de côté.` });
    const known = catalogue.find((d) => d.id === b['block']);
    if (!known) {
      leftAside.push({ kind: 'block', block: b['block'], message: `Le bloc « ${b['block']} » est inconnu de cette version : il est laissé de côté.` });
      continue;
    }
    for (const [option, value] of Object.entries((b['options'] as Record<string, unknown> | undefined) ?? {})) {
      if (!Object.hasOwn(known.options, option)) leftAside.push({ kind: 'option', block: known.id, option, message: `L’option « ${option} » du bloc « ${known.name} » est inconnue de cette version : elle est laissée de côté.` });
      else {
        const why = optionRefusal(option, value);
        if (why) refuse(`l’option « ${option} » du bloc « ${known.name} » ${why}`);
      }
    }
  }
  const scope = pattern['scope'];
  if (scope !== undefined && !isRecord(scope)) return refuse('« scope » est un objet qui porte des listes d’identifiants.');
  for (const [k, v] of Object.entries(scope ?? {})) {
    if (!(SCOPE_KINDS as readonly string[]).includes(k)) leftAside.push({ kind: 'scopeKind', scopeKind: k, message: `Le genre « ${k} » du périmètre est inconnu de cette version : il est laissé de côté.` });
    else if (!Array.isArray(v) || !v.every((x) => typeof x === 'string')) refuse(`« ${k} », dans le périmètre, est une liste d’identifiants.`);
  }
  return { pattern: pattern as unknown as ReportPattern, leftAside };
}

export const SCOPE_NAMES: Record<ScopeKind, string> = { categories: 'La catégorie', tirelires: 'La tirelire', accounts: 'Le compte', flows: 'Le flux' };

/**
 * Le périmètre du patron sur ce projet, et ses éléments qui n'y sont plus. Sans aucun élément donné, il n'y en a
 * pas ; donné, il en reste un même si plus rien n'en existe, et ne retient alors rien : il ne redevient jamais le
 * projet entier. Un genre inconnu qui porte quelque chose compte comme donné.
 */
function readScope(ledger: Ledger, given: ReportPattern['scope']): { scope?: Scope; leftAside: LeftAside[] } {
  const leftAside: LeftAside[] = [];
  if (!Object.values(given ?? {}).some((v) => !Array.isArray(v) || v.length > 0)) return { leftAside };
  const rows: Record<ScopeKind, ReadonlyArray<{ id: Id; name: string; deletedAt?: string }>> = {
    categories: ledger.categories,
    tirelires: ledger.tirelires,
    accounts: ledger.accounts,
    flows: ledger.plannedFlows,
  };
  const elements = Object.fromEntries(
    SCOPE_KINDS.map((k) => [
      k,
      [...new Set((given![k] as Id[] | undefined) ?? [])].filter((id) => {
        const row = rows[k].find((x) => x.id === id);
        if (row && !row.deletedAt) return true;
        leftAside.push({ kind: 'scopeElement', scopeKind: k, id, reason: row ? 'removed' : 'unknown', message: `${SCOPE_NAMES[k]} « ${row?.name ?? id} » du périmètre ${row ? 'est retiré du projet' : 'n’existe pas dans ce projet'} : rien n’en est retenu.` });
        return false;
      }),
    ]),
  ) as unknown as ScopeElements;
  return { scope: scopeOf(ledger, elements), leftAside };
}

// ── Ce qu'un bloc rend ────────────────────────────────────────────────────────────────────────

/** Ce qui manque à un bloc pour conclure, ou pour conclure en entier. */
export interface ReportMissing {
  reason:
    | 'completePeriods'
    | 'unknownBalance'
    | 'unattributed'
    | 'withoutCategory'
    | 'toClassify'
    | 'unattached'
    | 'noCategory'
    | 'noSpending'
    | 'noneClassified'
    | 'wholeBudget'
    | 'noTarget'
    | 'noCruise'
    | 'endsBeforeReached'
    | 'tooFar'
    | 'sharedSpending';
  /** La phrase qui le dit, en français, au vouvoiement (D85). */
  message: string;
  accountId?: Id;
  tirelireId?: Id;
  needId?: Id;
  count?: number;
  total?: Cents;
}

type Reading<V> = { status: 'read'; values: V; missing: ReportMissing[]; actions: number } | { status: 'inconclusive' | 'notApplicable'; missing: ReportMissing[]; actions: 0 };

const read = <V>(values: V, more: { missing?: ReportMissing[]; actions?: number } = {}): Reading<V> => ({ status: 'read', values, missing: more.missing ?? [], actions: more.actions ?? 0 });
const inconclusive = (missing: ReportMissing[]): Reading<never> => ({ status: 'inconclusive', missing, actions: 0 });

/** Ce que les blocs lisent du projet, chaque calcul du cœur fait au plus une fois par rapport. */
interface Context {
  ledger: Ledger;
  today: ISODate;
  period: Period;
  scope?: Scope;
  idx(): LedgerIndex;
  plan(): Plan;
  toAdjust(): ToAdjust;
  transfers(): Array<{ transfer: AccountTransfer; sense: 'setAside' | 'takenBack' }>;
}

function contextOf(ledger: Ledger, today: ISODate, scope: Scope | undefined): Context {
  const once = <T>(f: () => T) => {
    let kept: { value: T } | undefined;
    return () => (kept ??= { value: f() }).value;
  };
  const idx = once(() => indexLedger(ledger));
  return {
    ledger,
    today,
    period: budgetPeriodContaining(today, ledger.settings.periodStartDay),
    ...(scope ? { scope } : {}),
    idx,
    plan: once(() => computePlan(ledger, today, today)),
    toAdjust: once(() => readToAdjust(ledger, today)),
    transfers: once(() => {
      const saving = savingReader(ledger);
      return [...accountTransfers(ledger, idx())].flatMap((transfer) => {
        const sense = transfer.date <= today ? saving(transfer) : undefined;
        return sense ? [{ transfer, sense }] : [];
      });
    }),
  };
}

const byDate = (a: ISODate, b: ISODate) => (a < b ? -1 : a > b ? 1 : 0);
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** Une opération qui compte à la date de lecture, dont le périmètre retient une part. */
function hasOperation(c: Context, scope: Scope | undefined): boolean {
  const idx = c.idx();
  const inTransfer = () => [...accountTransfers(c.ledger, idx)].some((t) => t.date <= c.today && t.parts.some((p) => scope!.transferPart(t, p)));
  for (const op of idx.operationsById.values()) {
    if (op.date > c.today || idx.smoothingOperations.has(op.id)) continue;
    if ((idx.linesByOperation.get(op.id) ?? []).some((l) => !scope || scope.part(op, l))) return true;
  }
  return !!scope && inTransfer();
}

/** D'où part une lecture d'opérations — la première connue du projet, ou le début de la durée si elle commence plus tard — et où elle s'arrête. */
export interface ReadSpan {
  from: ISODate;
  to: ISODate;
}

const spanOf = (c: Context, periods: Period[]): ReadSpan => ({ from: maxDate(historyStart(c.ledger) ?? periods[0]!.start, periods[0]!.start), to: c.today });

/** Moins de deux périodes terminées et complètes sur la durée (D25, #628, point 8). */
function tooFewPeriods(c: Context, periods: Period[]): ReportMissing[] {
  const count = completePeriods(c.ledger, periods, c.today).length;
  if (count >= MIN_CALIBRATION_PERIODS) return [];
  return [{ reason: 'completePeriods', count, message: `Il faut au moins ${MIN_CALIBRATION_PERIODS} périodes terminées et complètes : la durée lue en compte ${count}.` }];
}

// ── Les revenus et les virements à faire ──────────────────────────────────────────────────────

/** Les totaux du Plan de la période en cours. */
export interface IncomeSplit {
  period: Period;
  incomes: Cents;
  fixedCharges: Cents;
  /** Les dotations demandées, et ce que les revenus en couvrent. */
  requested: Cents;
  funded: Cents;
  margin: Cents;
  cushion: Cents;
  /** La marge est sous le coussin. */
  underCushion: boolean;
}

function incomeSplit(c: Context): Reading<IncomeSplit> | undefined {
  const { period, totals, incomes, fixedCharges, lines } = c.plan();
  if (!incomes.length && !fixedCharges.length && !lines.some((l) => l.requested !== 0)) return undefined;
  return read({ period, incomes: totals.incomes, fixedCharges: totals.fixedCharges, requested: totals.requested, funded: totals.funded, margin: totals.margin, cushion: totals.cushion, underCushion: totals.margin < totals.cushion });
}

/**
 * Les virements permanents : une carte par compte, ou par ordre quand ceux d'un compte se lisent un par un
 * (#844), et le nombre de celles dont l'ordre est à mettre à jour, en place ou gardé tel quel.
 */
export interface StandingTransfers {
  accounts: StandingTransferCard[];
  counts: OrderCounts;
  /** Les tirelires à qui le budget demande quelque chose vers un compte et qu'aucun de ses ordres rangés ne porte (#844) ; absent sans aucune. */
  inNoOrder?: Array<{ accountId: Id; accountName: string; tirelireId: Id; tirelireName: string; amount: Cents }>;
}

export interface StandingTransferCard {
  accountId: Id;
  accountName: string;
  /** L'ordre que dit la carte, quand les ordres du compte se lisent un par un (#844). */
  flowId?: Id;
  flowName?: string;
  /** Ce que le budget demande vers ce compte, ou à cet ordre, et de quoi c'est fait : une ligne par tirelire, la part des charges. Avec un périmètre qui ne porte pas le compte, ses seules lignes retenues. */
  requested: Cents;
  breakdown: PlanTransfer['breakdown'];
  charges: AccountCharges | null;
  /** L'ordre et son état ; absent quand le périmètre ne porte pas le compte : il vaut pour le compte entier. */
  order?: {
    state: StandingTransferState;
    /** La somme mensuelle des ordres enregistrés ; absente sans ordre. */
    recordedAmount?: Cents;
    /** Pour un ordre seul, ou lu pour lui-même, qui n'est pas mensuel (D47, #844) : le montant d'un de ses virements, et ce que le budget y demande ; « requested » de la carte est par mois. */
    occurrence?: { amount: Cents; requested: Cents };
    recorded: Array<{ flowId: Id; amount: Cents; instruction: OrderInstruction }>;
    /** Les parts fixes dont l'écart se signale, avec ce que le budget demande pour leur tirelire : par mois, ou par virement avec `occurrence`. */
    signaledParts: Array<{ tirelireId: Id; requested: Cents }>;
    /** Le montant d'un virement auquel créer ou corriger l'ordre, et sa consigne quand le Plan en propose un seul. */
    proposed?: { amount: Cents; instruction?: OrderInstruction };
  };
}

function standingTransfers(c: Context): Reading<StandingTransfers> | undefined {
  const { ledger, scope } = c;
  const plan = c.plan();
  const accounts = plan.transfers
    .filter((t) => t.permanent > 0 || t.bankOrder)
    .flatMap((t): StandingTransferCard[] => {
      const { accountId, accountName } = t;
      if (scope && !scope.account(accountId)) {
        const breakdown = t.breakdown.filter((b) => scope.tirelire(b.tirelireId));
        const charges = t.charges ? chargesWithin(c, scope, t.charges) : null;
        return breakdown.length || charges ? [{ accountId, accountName, requested: breakdown.reduce((s, b) => s + b.cruise, 0) + (charges?.amount ?? 0), breakdown, charges }] : [];
      }
      return orderCards(t).map((carte) => transferCard(ledger, plan, carte, !!t.perOrder));
    });
  if (!accounts.length) return undefined;
  const counts = countOrderStates(accounts.flatMap((a) => (a.order ? [a.order.state] : [])));
  const inNoOrder = plan.transfers
    .filter((t) => !scope || scope.account(t.accountId))
    .flatMap((t) => (t.inNoOrder ?? []).map((x) => ({ accountId: t.accountId, accountName: t.accountName, tirelireId: x.tirelireId, tirelireName: x.tirelireName, amount: x.amount })));
  return read({ accounts, counts, ...(inNoOrder.length ? { inNoOrder } : {}) }, { actions: counts.toUpdate });
}

/** La carte d'un compte, ou, `sole`, celle d'un de ses ordres (`orderCards`, #844) : ce que le budget demande, l'ordre et son état. */
function transferCard(ledger: Ledger, plan: Plan, t: PlanTransfer, sole: boolean): StandingTransferCard {
  const signaledParts = [...signaledPartRequests(t)].map(([tirelireId, requested]) => ({ tirelireId, requested }));
  const { state, amount } = standingOrderState(t, ledger.settings.orderRounding);
  const flow = proposalShown(t) ? proposedOrder(ledger, plan, t)?.flow : undefined;
  const recorded = recordedOrders(ledger, t);
  return {
    accountId: t.accountId,
    accountName: t.accountName,
    ...(sole ? { flowId: recorded[0]!.id, flowName: recorded[0]!.name } : {}),
    requested: t.permanent,
    breakdown: t.breakdown,
    charges: t.charges ? { amount: t.charges.amount, lines: t.charges.lines } : null,
    order: {
      state,
      ...(t.bankOrder ? { recordedAmount: t.bankOrder.amount } : {}),
      ...(t.bankOrder?.occurrence ? { occurrence: t.bankOrder.occurrence } : {}),
      recorded: recorded.map((f) => ({ flowId: f.id, amount: Math.abs(f.amount), instruction: orderInstruction(f) })),
      signaledParts,
      ...(amount !== undefined ? { proposed: { amount, ...(flow ? { instruction: orderInstruction(flow) } : {}) } } : {}),
    },
  };
}

/** La part des charges d'un compte que le périmètre retient : chaque ligne, ou ce qu'il retient de sa part directe. */
function chargesWithin(c: Context, scope: Scope, charges: AccountCharges): AccountCharges | null {
  const partsOf = flowPartsReader(c.ledger);
  const flows = new Map(c.ledger.plannedFlows.map((f) => [f.id, f]));
  const lines = charges.lines.flatMap((l) => {
    const f = flows.get(l.flowId)!;
    const direct = partsOf(f, nextOccurrence(f.periodicity, c.period.start)).filter((p) => !p.reserve);
    const kept = direct.filter((p) => scope.flowPart(f, p));
    if (!kept.length) return [];
    if (kept.length === direct.length) return [l];
    const amount = monthlyEquivalent(sumOf(kept), f);
    return [{ ...l, amount: sumOf(kept) < 0 ? amount : -amount }];
  });
  return lines.length ? { amount: sumOf(lines), lines } : null;
}

const sumOf = (parts: ReadonlyArray<{ amount: Cents }>): Cents => parts.reduce((s, p) => s + p.amount, 0);

/**
 * Un virement à faire une seule fois. `kind` : `exceptional`, le complément d'une tirelire, au-delà de son ordre
 * permanent ; `settlement`, le règlement d'un compte tiers ; `toReturn`, `uncovered` et `negativeBalance`, ce que
 * dit le non affecté d'un compte (`surplusReading`) ; `back`, ce qui est à ramener (D20) ; `betweenAccounts`, un
 * autre écart entre deux comptes. Deux ne sont pas à faire (#845) : `waitingSplit`, un virement déjà passé dont la
 * répartition attend, et que les autres lignes lisent comme réparti ; `advance`, ce qui a été viré en avance.
 */
export interface OneOffTransfer {
  kind: 'exceptional' | 'settlement' | SurplusReading['kind'] | 'back' | 'betweenAccounts' | 'waitingSplit' | 'advance';
  fromAccountId: Id;
  toAccountId: Id;
  amount: Cents;
  /** `watch` : un petit écart, à surveiller ; toujours pour `waitingSplit` et `advance`, qui ne sont pas à faire. */
  status: 'todo' | 'watch';
  tirelireId?: Id;
  /** Pour `waitingSplit` : l'opération qui attend sa répartition, sa date et son libellé. */
  operationId?: Id;
  date?: ISODate;
  label?: string;
  /** La date limite, avant un paiement à venir ; `late` : elle est passée. */
  before?: ISODate;
  late?: true;
}

function oneOffTransfers(c: Context): Reading<{ transfers: OneOffTransfer[] }> | undefined {
  const { scope } = c;
  const { plan, accounts, back, otherGaps, waiting, advances, surplusReadings } = c.toAdjust().transfers;
  const principal = c.idx().principal?.id ?? '';
  const ofAccount = (id: Id) => !scope || scope.account(id);
  const ofTirelire = (id: Id) => !scope || scope.tirelire(id);
  const transfers: OneOffTransfer[] = [];
  /** Positif : du compte principal vers ce compte. */
  const add = (accountId: Id, amount: Cents, x: Omit<OneOffTransfer, 'fromAccountId' | 'toAccountId' | 'amount'>) =>
    transfers.push({ ...x, fromAccountId: amount > 0 ? principal : accountId, toAccountId: amount > 0 ? accountId : principal, amount: Math.abs(amount) });
  for (const t of accounts) {
    for (const o of t.orders) {
      // Ce qui est à ramener a sa propre ligne, et ce qui reste à virer de l'ordre permanent n'est pas exceptionnel.
      const amount = o.exceptional + (o.back ?? 0);
      if (amount > 0 && ofTirelire(o.tirelireId))
        add(t.accountId, amount, { kind: 'exceptional', status: o.status, tirelireId: o.tirelireId, ...(!o.back && o.before ? { before: o.before, ...(o.late ? { late: o.late } : {}) } : {}) });
    }
    if (!ofAccount(t.accountId)) continue;
    if (t.settlement !== 0) add(t.accountId, t.settlement, { kind: 'settlement', status: 'todo' });
    const surplus = surplusReadings[t.accountId];
    if (surplus) add(t.accountId, -t.surplus, surplus);
  }
  for (const [kind, gaps] of [['back', back], ['betweenAccounts', otherGaps]] as const)
    for (const g of gaps)
      if (ofTirelire(g.tirelireId))
        transfers.push({ kind, fromAccountId: g.fromAccountId, toAccountId: g.toAccountId, amount: g.amount, status: g.status, tirelireId: g.tirelireId, ...(g.before ? { before: g.before } : {}), ...(g.late ? { late: g.late } : {}) });
  for (const { accountId, splits } of waiting)
    for (const s of splits)
      if (ofAccount(accountId) || s.parts.some((p) => p.amount > 0 && ofTirelire(p.tirelireId)))
        add(accountId, s.takenBack ? -s.amount : s.amount, { kind: 'waitingSplit', status: 'watch', operationId: s.operationId, date: s.date, label: s.operationLabel });
  for (const x of advances) if (ofTirelire(x.tirelireId)) add(x.accountId, x.amount, { kind: 'advance', status: 'watch', tirelireId: x.tirelireId });
  const missing = unknownBalances(c, plan);
  if (!transfers.length) return missing.length ? inconclusive(missing) : undefined;
  return read({ transfers }, { missing, actions: transfers.filter((x) => x.status !== 'watch').length });
}

/** Les comptes au solde inconnu que le Plan propose de renseigner (#535) ; avec un périmètre, les siens et ceux où ses tirelires ont ou attendent de l'argent. */
function unknownBalances(c: Context, plan: Plan): ReportMissing[] {
  const { ledger, scope } = c;
  const { principal, tireliresById } = c.idx();
  const siennes = scope ? [...tireliresById.values()].filter((t) => scope.tirelire(t.id)) : [];
  const concerns = (id: Id) => !scope || scope.account(id) || siennes.some((t) => id === principal?.id || [...t.placement, ...t.openingBalances].some((p) => p.accountId === id));
  return unknownBalanceProposals(ledger, plan)
    .filter(concerns)
    .map((id) => ({ reason: 'unknownBalance', accountId: id, message: `Le solde de « ${ledger.accounts.find((a) => a.id === id)?.name ?? id} » est inconnu : ce qui serait à y virer ou à en ramener ne peut pas se dire.` }));
}

export interface UpcomingDueDate {
  needId: Id;
  name: string;
  tirelireId: Id;
  tirelireName: string;
  dueDate: ISODate;
  amount: Cents;
  /** Ce que la tirelire retient pour lui à la date de lecture, comme pour un objectif (`heldToday`). */
  held: Cents;
  /** Ce qui manquera à sa date (D88), tel que « À ajuster » l'annonce ; zéro quand le solde prévu y suffit. */
  shortfall: Cents;
}

/** Ce que la tirelire d'un besoin retient pour lui à la date de lecture : son solde réel, partagé entre ses besoins en vigueur (D29). */
function heldToday(c: Context, n: Need): Cents {
  const idx = c.idx();
  const tirelire = idx.tireliresById.get(n.tirelireId)!;
  const actifs = (idx.needsByTirelire.get(tirelire.id) ?? []).filter((x) => needActive(x, c.today));
  return needSnapshots(tirelire, actifs, tirelireBalance(tirelire, idx, c.today), c.period, idx.startDay).find((x) => x.needId === n.id)?.held ?? 0;
}

/**
 * La prochaine date de chaque besoin à échéance en vigueur. Révisé (D51), un besoin en vigueur se clôt et sa
 * version suivante porte la date : c'est elle qui se lit, avec ce que retient celle qui la précède.
 */
function upcomingDueDates(c: Context): Reading<{ dueDates: UpcomingDueDate[] }> | undefined {
  const lines = dueDateLines(c);
  return lines.length ? read({ dueDates: lines.map((x) => x.dueDate) }) : undefined;
}

/** Les mêmes, chacune avec le besoin en vigueur dont elle dit le retenu : le sien, ou la version qui le précède. */
function dueDateLines(c: Context): Array<{ dueDate: UpcomingDueDate; currentId: Id }> {
  const { ledger, today, scope } = c;
  const { tireliresById } = c.idx();
  const besoins = alive(ledger.needs).filter((n) => n.kind === 'dueDate' && !!n.periodicity && tireliresById.has(n.tirelireId) && (!scope || scope.tirelire(n.tirelireId)));
  if (!besoins.length) return [];
  const shortfalls = new Map(dueDateShortfalls(ledger, today).map((s) => [s.needId, s.amount]));
  const lines = besoins.flatMap((n) => {
    const tirelire = tireliresById.get(n.tirelireId)!;
    const name = needName(n, tirelire);
    const current = needActive(n, today) ? n : besoins.find((x) => needActive(x, today) && !!x.activeTo && !!n.activeFrom && x.activeTo < n.activeFrom && x.tirelireId === n.tirelireId && needName(x, tirelire) === name);
    if (!current) return [];
    const dueDate = nextOccurrence(n.periodicity!, maxDate(today, n.activeFrom ?? today));
    if (n.activeTo && dueDate > n.activeTo) return [];
    const line: UpcomingDueDate = { needId: n.id, name, tirelireId: tirelire.id, tirelireName: tirelire.name, dueDate, amount: n.amount ?? 0, held: heldToday(c, current), shortfall: shortfalls.get(n.id) ?? 0 };
    return [{ dueDate: line, currentId: current.id }];
  });
  return lines.sort(({ dueDate: a }, { dueDate: b }) => byDate(a.dueDate, b.dueDate) || a.name.localeCompare(b.name, 'fr'));
}

/** Les prochaines échéances de tout le projet à la date de lecture : le bloc `upcomingDueDates`, que « Où j'en suis » montre aussi (#1043). Vide sans échéance. */
export function readUpcomingDueDates(ledger: Ledger, today: ISODate): UpcomingDueDate[] {
  return enLecture(ledger, () => dueDateLines(contextOf(ledger, today, undefined)).map((x) => x.dueDate));
}

/** L'avancement d'un besoin objectif ou d'une dépense unique (D50), à la date de lecture. */
export interface GoalAdvance {
  needId: Id;
  name: string;
  tirelireId: Id;
  tirelireName: string;
  /** Le montant de l'objectif ou de la dépense ; nul s'il n'en a pas. */
  target: Cents | null;
  /** Ce que la tirelire retient pour lui ce jour-là : son solde réel, partagé entre ses besoins en vigueur (D29). */
  held: Cents;
  /** Ce qu'elle a dépensé depuis son ouverture, remboursements déduits, hors virement interne et lissage. */
  spent: Cents;
  /** `target` moins `held`, et moins `spent` avec `countSpent`, jamais moins de zéro ; nul sans montant. */
  remaining: Cents | null;
  /** Sa croisière. */
  perPeriod: Cents;
  /** Plus rien ne reste à réunir : ni période ni nombre de périodes. */
  reached: boolean;
  /** La première période au début de laquelle ses dotations déclarées auront comblé `remaining`, et leur nombre. */
  reachedOn: Period | null;
  periodsLeft: number | null;
  /** Le jour où il s'arrête, s'il finit avant d'être réuni. */
  endsOn: ISODate | null;
}

export interface GoalProgress {
  goals: GoalAdvance[];
  /** La phrase qui dit ce que la date suppose. */
  note: string;
}

/** Au-delà, cent ans de dotations : la date ne se dit pas. */
const MAX_GOAL_PERIODS = 1200;

/** Les parts de dépense qu'une tirelire porte jusqu'à la date de lecture, remboursements déduits. Un revenu ventilé sur elle n'en est pas. */
function spentBy(c: Context, tirelireId: Id, openingDate: ISODate): Cents {
  const idx = c.idx();
  const expenses = new Set(c.ledger.categories.filter((x) => x.nature === 'expense').map((x) => x.id));
  let spent = 0;
  for (const { operation: op, line, date } of idx.entriesByTirelire.get(tirelireId) ?? []) {
    if (date < openingDate || date > c.today || op.date > c.today || op.transferAccountId || idx.smoothingOperations.has(op.id) || line.replenishment) continue;
    if (line.amount < 0 || (line.categoryId && expenses.has(line.categoryId))) spent -= line.amount;
  }
  return spent;
}

function goalProgress(c: Context, _periods: Period[], options: ReportBlockOptions): Reading<GoalProgress> | undefined {
  const { ledger, today, scope } = c;
  const idx = c.idx();
  const { tireliresById } = idx;
  const concerned = alive(ledger.needs).filter((n) => (n.kind === 'goal' || (n.kind === 'dueDate' && isOnce(n))) && needActive(n, today) && tireliresById.has(n.tirelireId) && (!scope || scope.tirelire(n.tirelireId)));
  if (!concerned.length) return undefined;
  const missing: ReportMissing[] = [];
  const goals = concerned.map((n): GoalAdvance => {
    const tirelire = tireliresById.get(n.tirelireId)!;
    const name = needName(n, tirelire);
    const actifs = (idx.needsByTirelire.get(tirelire.id) ?? []).filter((x) => needActive(x, today));
    const held = heldToday(c, n);
    const spent = spentBy(c, tirelire.id, tirelire.openingDate);
    const counted = options.countSpent === true && actifs.length === 1 ? spent : 0;
    const target = n.amount ?? null;
    const remaining = target === null ? null : Math.max(0, target - held - counted);
    const perPeriod = needCruise(n);
    const say = (reason: ReportMissing['reason'], message: string) => missing.push({ reason, message, needId: n.id, tirelireId: tirelire.id });
    const of = `« ${name} »${name !== tirelire.name ? ` dans « ${tirelire.name} »` : ''}`;
    if (options.countSpent === true && actifs.length > 1 && spent !== 0)
      say('sharedSpending', `${of} : la tirelire porte un autre objectif, rien ne dit auquel va ce qu’elle a dépensé (${formatCents(spent)}) ; ce qui reste à réunir ne le compte pas.`);
    const out: GoalAdvance = { needId: n.id, name, tirelireId: tirelire.id, tirelireName: tirelire.name, target, held, spent, remaining, perPeriod, reached: remaining === 0, reachedOn: null, periodsLeft: null, endsOn: null };
    if (remaining === null) say('noTarget', `${of} n’a pas de montant : ni reste à réunir ni date.`);
    else if (remaining === 0) return out;
    else if (perPeriod <= 0) say('noCruise', `${of} ne reçoit rien par période : pas de date.`);
    else Object.assign(out, dateReached(c, n, remaining, say, of));
    return out;
  });
  if (goals.every((g) => g.target === null)) return inconclusive(missing);
  goals.sort((a, b) => a.name.localeCompare(b.name, 'fr') || a.tirelireName.localeCompare(b.tirelireName, 'fr'));
  return read({ goals, note: 'La date suit les mises de côté que le budget déclare et ne suppose aucune dépense à venir.' }, { missing });
}

/**
 * L'avancement des objectifs de tout le projet à la date de lecture, sans compter ce qui est déjà dépensé : le bloc
 * `goalProgress` avec ses options par défaut, que le Bilan montre aussi (#475). Absent sans objectif en vigueur.
 */
export function readGoalProgress(ledger: Ledger, today: ISODate): Exclude<Reading<GoalProgress>, { status: 'notApplicable' }> | undefined {
  return enLecture(ledger, () => lireLesObjectifs(ledger, today));
}

function lireLesObjectifs(ledger: Ledger, today: ISODate): Exclude<Reading<GoalProgress>, { status: 'notApplicable' }> | undefined {
  const c = contextOf(ledger, today, undefined);
  return goalProgress(c, [c.period], { countSpent: false }) as ReturnType<typeof readGoalProgress>;
}

/** Ce qu'une tirelire doit contenir, par un seul de ses besoins : ce qu'il a réuni face à son montant (#1043). */
export interface TirelireGauge {
  needId: Id;
  /** Le nom du besoin. */
  name: string;
  held: Cents;
  /** Positif. */
  amount: Cents;
  /** La date d'une échéance ; absente d'un objectif. */
  dueDate?: ISODate;
  /** Ce qui manquera à cette date ; zéro pour un objectif. */
  shortfall: Cents;
  /** Le nombre des autres échéances et objectifs de la tirelire. */
  others: number;
}

/**
 * Pour chaque tirelire, le besoin que l'accueil montre : ses échéances en manque d'abord, puis les autres, la date la
 * plus proche en tête, puis ses objectifs, dans leur ordre. Les valeurs sont celles des blocs `upcomingDueDates` et
 * `goalProgress`. Absente quand aucun de ces besoins n'a de montant. Une dépense unique, que les deux blocs disent, compte une fois.
 */
export function readTirelireGauges(ledger: Ledger, today: ISODate): Map<Id, TirelireGauge> {
  return enLecture(ledger, () => {
    const c = contextOf(ledger, today, undefined);
    const lines = dueDateLines(c);
    const dues = lines.map((x) => x.dueDate);
    const enDate = new Set(lines.flatMap((x) => [x.dueDate.needId, x.currentId]));
    const goals = goalProgress(c, [c.period], { countSpent: false });
    const all: Array<Pick<UpcomingDueDate, 'needId' | 'name' | 'tirelireId' | 'held' | 'shortfall'> & { amount: Cents | null; dueDate?: ISODate }> = [
      ...dues.filter((d) => d.shortfall > 0),
      ...dues.filter((d) => d.shortfall <= 0),
      ...(goals?.status === 'read' ? goals.values.goals : []).filter((g) => !enDate.has(g.needId)).map((g) => ({ needId: g.needId, name: g.name, tirelireId: g.tirelireId, held: g.held, amount: g.target, shortfall: 0 })),
    ];
    const gauges = new Map<Id, TirelireGauge>();
    for (const x of all) {
      if (gauges.has(x.tirelireId) || !x.amount || x.amount <= 0) continue;
      const others = all.filter((y) => y.tirelireId === x.tirelireId).length - 1;
      gauges.set(x.tirelireId, { needId: x.needId, name: x.name, held: x.held, amount: x.amount, ...(x.dueDate ? { dueDate: x.dueDate } : {}), shortfall: x.shortfall, others });
    }
    return gauges;
  });
}

/** La première période suivante au début de laquelle les dotations déclarées du besoin auront comblé `remaining` (D29, D96). */
function dateReached(c: Context, n: Need, remaining: Cents, say: (reason: ReportMissing['reason'], message: string) => void, of: string): Partial<GoalAdvance> {
  const idx = c.idx();
  const tirelire = idx.tireliresById.get(n.tirelireId)!;
  let sum = 0;
  let p = c.period;
  for (let k = 1; k <= MAX_GOAL_PERIODS; k++) {
    p = nextPeriod(p, idx.startDay);
    if (!needActive(n, p.start) && p.start >= (n.activeFrom ?? p.start)) {
      say('endsBeforeReached', `${of} s’arrête le ${shortDate(n.activeTo!)}, avant d’être réuni : pas de date.`);
      return { endsOn: n.activeTo! };
    }
    sum += periodSnapshot(tirelire, idx, p.start)?.needs.find((x) => x.needId === n.id)?.requested ?? 0;
    if (sum >= remaining) return { reachedOn: p, periodsLeft: k };
  }
  say('tooFar', `${of} ne serait pas réuni avant cent ans : pas de date.`);
  return {};
}

// ── Ce que disent les comptes ─────────────────────────────────────────────────────────────────

function durationTotals(c: Context, periods: Period[]): Reading<ReadSpan & DurationTotals> | undefined {
  if (!hasOperation(c, c.scope)) return undefined;
  const missing = tooFewPeriods(c, periods);
  return missing.length ? inconclusive(missing) : read({ ...spanOf(c, periods), ...readDurationTotals(c.ledger, periods, c.today, c.scope) });
}

/** Un virement mis de côté ou repris sur la durée, avec ses parts retenues, dont une au moins n'est pas nulle. */
function keptTransfers(c: Context, periods: Period[]): Array<{ transfer: AccountTransfer; sense: 'setAside' | 'takenBack'; parts: TransferPart[] }> {
  const { scope } = c;
  return c
    .transfers()
    .filter(({ transfer: t }) => t.date >= periods[0]!.start)
    .map((x) => ({ ...x, parts: scope ? x.transfer.parts.filter((p) => scope.transferPart(x.transfer, p)) : x.transfer.parts }))
    .filter((x) => x.parts.length > 0)
    .sort((a, b) => byDate(a.transfer.date, b.transfer.date));
}

/** Ce qui a été mis de côté pour une tirelire et repris, et leur différence : une évolution depuis une date, jamais un solde (I3). */
export interface TirelireEvolution {
  tirelireId: Id;
  name: string;
  setAside: Cents;
  takenBack: Cents;
  difference: Cents;
  /** S'il y a eu une reprise : la suite datée du cumul, un point par jour où un virement a eu lieu, avec ces virements. */
  points?: Array<{ date: ISODate; change: Cents; cumulative: Cents; operationIds: Id[] }>;
}

export interface TirelireTransfers extends ReadSpan {
  tirelires: TirelireEvolution[];
  /** Les virements dont une part ne porte aucune tirelire : leur nombre, et ce que ces parts ont mis de côté et repris. */
  unattributed: { count: number; setAside: Cents; takenBack: Cents };
}

function tirelireTransfers(c: Context, periods: Period[]): Reading<TirelireTransfers> | undefined {
  const kept = keptTransfers(c, periods);
  if (!kept.length) return undefined;
  const evolutions = new Map<Id, TirelireEvolution & { points: NonNullable<TirelireEvolution['points']> }>();
  const unattributed = { count: 0, setAside: 0, takenBack: 0 };
  for (const { transfer, sense, parts } of kept) {
    const without = parts.filter((p) => !p.tirelireId);
    if (without.length) {
      unattributed.count++;
      unattributed[sense] += sumOf(without);
    }
    for (const { tirelireId, amount } of parts) {
      if (!tirelireId) continue;
      const e = evolutions.get(tirelireId) ?? { tirelireId, name: c.idx().tireliresById.get(tirelireId)!.name, setAside: 0, takenBack: 0, difference: 0, points: [] };
      evolutions.set(tirelireId, e);
      const change = sense === 'setAside' ? amount : -amount;
      e[sense] += amount;
      e.difference += change;
      const id = transfer.sides[0]!.id;
      const last = e.points.at(-1);
      if (last?.date === transfer.date) {
        last.change += change;
        last.cumulative = e.difference;
        if (!last.operationIds.includes(id)) last.operationIds.push(id);
      } else e.points.push({ date: transfer.date, change, cumulative: e.difference, operationIds: [id] });
    }
  }
  const tirelires = [...evolutions.values()]
    .sort((a, b) => b.setAside + b.takenBack - a.setAside - a.takenBack || a.name.localeCompare(b.name, 'fr'))
    .map(({ points, ...e }): TirelireEvolution => ({ ...e, ...(e.takenBack !== 0 ? { points } : {}) }));
  const missing: ReportMissing[] = unattributed.count
    ? [{ reason: 'unattributed', count: unattributed.count, total: unattributed.setAside + unattributed.takenBack, message: `${plural(unattributed.count, 'virement ne porte aucune tirelire', 'virements ne portent aucune tirelire')}, en tout ou en partie : ${formatCents(unattributed.setAside + unattributed.takenBack)} ne sont attribués à aucune.` }]
    : [];
  return read({ ...spanOf(c, periods), tirelires, unattributed }, { missing });
}

/** Ce qu'une destination a reçu des virements réguliers : la tirelire que porte la part, sinon le compte d'arrivée. */
export type RegularDestination = ({ tirelireId: Id } | { accountId: Id }) & { name: string; periods: Array<{ key: string; label: string; amount: Cents }>; total: Cents };

/**
 * Les virements mis de côté qui sont réguliers : l'un des côtés rapproche une occurrence d'un ordre permanent, ou
 * fonde une série que l'historique constate (D95). Les reprises ne s'en déduisent pas.
 */
function regularTransfers(c: Context, periods: Period[]): Reading<ReadSpan & { destinations: RegularDestination[] }> | undefined {
  const { ledger, today } = c;
  const { principal, tireliresById, accountsById } = c.idx();
  const kept = keptTransfers(c, periods).filter((x) => x.sense === 'setAside');
  if (!kept.length || !principal) return undefined;
  const operations = new Map(alive(ledger.operations).map((o) => [o.id, o]));
  const orders = new Set(alive(ledger.plannedFlows).filter((f) => standingOrderTarget(f, principal.id)).map((f) => f.id));
  const inSeries = new Set(detectSeries(ledger, today).flatMap((s) => s.operations.map((o) => o.id)));
  const destinations = new Map<string, RegularDestination>();
  for (const { transfer, parts } of kept) {
    if (!transfer.sides.some((o) => orders.has(realizedOccurrence(o, operations)?.flowId ?? '') || inSeries.has(o.id))) continue;
    const period = periods.findIndex((p) => transfer.date >= p.start && transfer.date <= p.end);
    for (const p of parts) {
      const key = p.tirelireId ? `t:${p.tirelireId}` : `a:${transfer.to}`;
      let d = destinations.get(key);
      if (!d) {
        const to = p.tirelireId ? { tirelireId: p.tirelireId, name: tireliresById.get(p.tirelireId)!.name } : { accountId: transfer.to, name: accountsById.get(transfer.to)?.name ?? transfer.to };
        destinations.set(key, (d = { ...to, periods: periods.map(({ key, label }) => ({ key, label, amount: 0 })), total: 0 }));
      }
      d.periods[period]!.amount += p.amount;
      d.total += p.amount;
    }
  }
  if (!destinations.size) return undefined;
  return read({ ...spanOf(c, periods), destinations: [...destinations.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'fr')) });
}

export interface CategorySpending extends ReadSpan {
  /**
   * Les lignes du Bilan, dans son ordre : une catégorie compte ses sous-catégories, qui la suivent (#566).
   * Une somme ne prend que celles du premier niveau (`level` à 1).
   */
  categories: Array<{ categoryId: Id; name: string; level: number; parentId?: Id; withoutSubcategory?: true; periods: PeriodSpend[]; total: Cents; average: Cents }>;
  unclassified: ToClassify;
}

function categorySpending(c: Context, periods: Period[]): Reading<CategorySpending> | undefined {
  const { ledger, today, scope } = c;
  // Une ligne sans opération n'a rien à dire ici ; la retirer peut laisser seule une ligne « sans sous-catégorie ».
  const spent = reviewCategories(ledger, periods, today, scope).filter((r) => r.nature === 'expense' && r.periods.some((p) => p.count > 0));
  const categories = dropLoneOwnRows(spent).flatMap((r) =>
    r.categoryId
      ? [{ categoryId: r.categoryId, name: r.name, level: r.level, ...(r.parentId ? { parentId: r.parentId } : {}), ...(r.withoutSubcategory ? { withoutSubcategory: r.withoutSubcategory } : {}), periods: r.periods, total: r.totalSpent, average: reviewAverage(r, periods.length) }]
      : [],
  );
  const unclassified = readDurationTotals(ledger, periods, today, scope).total.unclassifiedExpense;
  // Une dépense qu'une tirelire porte sans catégorie est classée (#534), mais aucune ligne d'ici ne la compte : le bloc le dit.
  const idx = c.idx();
  const known = new Set(alive(ledger.categories).map((x) => x.id));
  const without = [...reviewedLines(idx, periods, today, scope)].filter(({ line: l }) => l.amount < 0 && (l.categoryId ? !known.has(l.categoryId) : !!l.tirelireId));
  if (!categories.length && !unclassified.count && !without.length) return undefined;
  const missing = tooFewPeriods(c, periods);
  if (without.length) {
    const count = new Set(without.map((x) => x.op.id)).size;
    const total = -sumOf(without.map((x) => x.line));
    missing.push({ reason: 'withoutCategory', count, total, message: `${plural(count, 'dépense n’a pas de catégorie', 'dépenses n’ont pas de catégorie')} alors qu’une tirelire ou une catégorie retirée les porte : ${formatCents(total)} ne se lisent dans aucune ligne.` });
  }
  if (missing.some((m) => m.reason === 'completePeriods') || (!categories.length && !unclassified.count)) return inconclusive(missing);
  return read({ ...spanOf(c, periods), categories, unclassified }, { missing });
}

export interface TirelireComparison {
  tirelireId: Id;
  name: string;
  average: Cents;
  target: Cents;
  /** Positif : au-dessus du budget ; absent quand la ligne ne se compare pas. */
  gap?: Cents;
  verdict: Exclude<BudgetVerdict, undefined> | null;
  suggestion?: Cents;
}

function budgetComparison(c: Context, periods: Period[]): Reading<ReadSpan & { tirelires: TirelireComparison[] }> | undefined {
  const { ledger, today, scope } = c;
  const { lines, toClassify } = readBudgetComparison(ledger, periods, periods.length, today);
  const siennes = lines.filter((l) => isTirelireLine(l.review) && l.review.target !== undefined && (!scope || scope.tirelire(l.review.tirelireId!)));
  // Les tirelires du périmètre se comparent sur toutes leurs dépenses : une opération du projet suffit.
  if (!siennes.length || !hasOperation(c, undefined)) return undefined;
  const missing: ReportMissing[] = tooFewPeriods(c, periods);
  if (toClassify) missing.push({ reason: 'toClassify', ...toClassify, message: `${plural(toClassify.count, 'dépense reste', 'dépenses restent')} à classer, ${formatCents(toClassify.total)} : aucune tirelire ne peut se dire sous son budget.` });
  const name = (tirelireId: Id) => c.idx().tireliresById.get(tirelireId)!.name;
  for (const l of siennes) {
    const why = whyNotCompared(name(l.review.tirelireId!), l.attachment, l.gap !== undefined);
    if (why) missing.push({ ...why, tirelireId: l.review.tirelireId! });
  }
  if (siennes.every((l) => l.gap === undefined)) return inconclusive(missing);
  const tirelires = siennes.map((l) => ({
    tirelireId: l.review.tirelireId!,
    name: name(l.review.tirelireId!),
    average: l.average,
    target: l.review.target!,
    ...(l.gap !== undefined ? { gap: l.gap } : {}),
    verdict: l.verdict ?? null,
    ...(l.suggestion !== undefined ? { suggestion: l.suggestion } : {}),
  }));
  return read({ ...spanOf(c, periods), tirelires }, { missing });
}

/** Pourquoi la ligne d'une tirelire ne se compare pas, ou pas en entier (#623). */
function whyNotCompared(name: string, gap: AttachmentGap | undefined, compared: boolean): ReportMissing | undefined {
  if (gap?.reason === 'unattached')
    return { reason: 'unattached', count: gap.count, total: gap.total, message: `${plural(gap.count, 'dépense', 'dépenses')} de ${gap.categories.map((x) => `« ${x.name} »`).join(', ')}, ${formatCents(gap.total)}, ne ${gap.count > 1 ? 'sont pas rattachées' : 'est pas rattachée'} à « ${name} ».` };
  if (gap?.reason === 'no-category') return { reason: 'noCategory', message: `Aucune catégorie n’est reliée à « ${name} », et aucune dépense ne lui est rattachée.` };
  if (gap?.reason === 'no-spending') return { reason: 'noSpending', message: `Rien n’a été dépensé pour « ${name} » sur ces périodes.` };
  return compared ? undefined : { reason: 'noneClassified', message: `Aucune dépense classée ne revient à « ${name} » sur ces périodes.` };
}

/** Les virements entre comptes que l'application propose de confirmer, tels que `readAlerts` les rend, et leurs groupes. */
export interface TransfersToConfirm {
  pairs: TransferPairProposalAlert[];
  accounts: TransferAccountProposalAlert[];
  /** Les mêmes, par couple de comptes et par sens (D110). */
  groups: TransferGroup[];
}

function transfersToConfirm(c: Context): Reading<TransfersToConfirm> | undefined {
  const { operationsById, linesByOperation } = c.idx();
  const kept = (id: Id) => {
    const op = operationsById.get(id);
    return !c.scope || (!!op && (linesByOperation.get(id) ?? []).some((l) => c.scope!.part(op, l)));
  };
  const awaiting = transfersAwaiting(c.ledger, c.today);
  const pairs = awaiting.pairs.filter((a) => kept(a.debitId) || kept(a.creditId));
  const accounts = awaiting.accounts.filter((a) => kept(a.operationId));
  return pairs.length + accounts.length ? read({ pairs, accounts, groups: transferGroups(c.ledger, pairs, accounts) }, { actions: pairs.length + accounts.length }) : undefined;
}

/** Un attendu non reçu ; `flowAmount`, le montant de l'occurrence entière quand le périmètre n'en retient qu'une part. */
export type ReportMissingFlow = MissingFlowAlert & { flowAmount?: Cents };

/** La date de la première opération importée de chaque compte : avant elle, aucun relevé ne prouve une absence. */
function statementStarts(ledger: Ledger): Map<Id, ISODate> {
  const out = new Map<Id, ISODate>();
  for (const o of alive(ledger.operations)) if (o.origin === 'imported' && o.date < (out.get(o.accountId) ?? '9999-12-31')) out.set(o.accountId, o.date);
  return out;
}

function missingFlows(c: Context, periods: Period[]): Reading<{ flows: ReportMissingFlow[] }> | undefined {
  const { ledger, scope } = c;
  const partsOf = flowPartsReader(ledger);
  // Sans « periods », ce que « Où j’en suis » montre pour la période en cours (`readSituation`) ; avec, les
  // occurrences datées depuis le premier jour de la première de ces périodes, qu'un relevé couvre.
  const from = periods[0]?.start;
  const starts = from ? statementStarts(ledger) : undefined;
  const flowsById = new Map(ledger.plannedFlows.map((f) => [f.id, f]));
  const alerts = missingFlowAlerts(ledger, c.today, from ?? c.period.start).filter(
    (m) => !from || (m.expectedDate >= from && m.expectedDate >= (starts!.get(flowsById.get(m.flowId)!.accountId) ?? '9999-12-31')),
  );
  const flows = alerts.flatMap((m): ReportMissingFlow[] => {
    if (!scope) return [m];
    const f = ledger.plannedFlows.find((x) => x.id === m.flowId)!;
    const parts: FlowPart[] = partsOf(f, m.expectedDate);
    const kept = parts.filter((p) => scope.flowPart(f, p));
    return kept.length === parts.length ? [m] : kept.length ? [{ ...m, amount: sumOf(kept), flowAmount: m.amount }] : [];
  });
  return flows.length ? read({ flows }, { actions: flows.length }) : undefined;
}

// ── À ajuster ─────────────────────────────────────────────────────────────────────────────────

/** Les points d'« À ajuster » qui portent sur les montants du budget, tels que `readToAdjust` les rend. */
export interface Adjustments {
  dueDates: DueDateShortfallAlert[];
  shortfalls: BalanceShortfall[];
  awaitingReserves: AwaitingReserveAlert[];
  lifestyle: LifestyleAlert[];
  proposals: RealProposal[];
  warnings: BalanceWarningAlert[];
}

function adjustments(c: Context): Reading<Adjustments> | undefined {
  const { scope } = c;
  const a = c.toAdjust();
  const ofTirelire = (x: { tirelireId: Id }) => !scope || scope.tirelire(x.tirelireId);
  // La correction d'un flux (#575) ne se partage pas : elle entre entière dès que le périmètre retient une part de son occurrence.
  const partsOf = flowPartsReader(c.ledger);
  const ofFlow = (x: { flowId: Id; occurrenceDate: ISODate }) => {
    if (!scope) return true;
    const f = c.ledger.plannedFlows.find((y) => y.id === x.flowId)!;
    return partsOf(f, x.occurrenceDate).some((p) => scope.flowPart(f, p));
  };
  const values: Adjustments = {
    dueDates: a.dueDates.filter(ofTirelire),
    shortfalls: a.shortfalls.filter((x) => !scope || scope[x.kind](x.id)),
    awaitingReserves: a.awaitingReserves.filter(ofTirelire),
    lifestyle: a.lifestyle.filter(ofTirelire),
    // La marge est celle du budget entier : un périmètre laisse de côté ce qui la remonte.
    proposals: a.proposals.filter((x) => (x.code === 'cushionCut' ? !scope : x.code === 'flowAdjustment' ? ofFlow(x) : ofTirelire(x))),
    warnings: a.warnings.filter((x) => (x.code === 'payoutShort' ? ofTirelire(x) : !scope || scope.account(x.accountId))),
  };
  if (!Object.values(values).some((v) => v.length > 0)) return undefined;
  const unanswered = (xs: ReadonlyArray<{ answer?: unknown }>) => xs.filter((x) => !x.answer).length;
  return read(values, { actions: unanswered(values.dueDates) + values.shortfalls.length + values.lifestyle.length + unanswered(values.proposals) + values.warnings.length });
}

// ── Le catalogue ──────────────────────────────────────────────────────────────────────────────

/** Les parties du rapport, dans l'ordre. */
export const REPORT_PARTS = { observed: 'Ce qui se constate', toDo: 'À faire', toAdjust: 'À ajuster' } as const;
export type ReportPart = keyof typeof REPORT_PARTS;

/** Les options d'un bloc, telles qu'il les lit : défauts compris. */
export interface ReportBlockOptions {
  periods?: ReportPeriods;
  countSpent?: boolean;
}

/** Un bloc du catalogue. Son identifiant ne change pas, et n'est jamais réemployé. */
export interface ReportBlockDefinition<I extends string = string, V = unknown> {
  id: I;
  part: ReportPart;
  name: string;
  /** Ce qu'il lit. */
  reads: string;
  /** La condition où il se montre. */
  shownWhen: string;
  /** Ce qu'il dit quand il ne peut pas conclure ; absent, il conclut toujours. */
  inconclusiveWhen?: string;
  /** Ses options, avec leur valeur par défaut ; `periods` nul : sans elle, la période en cours. */
  options: { periods?: ReportPeriods | null; countSpent?: boolean };
  /**
   * Les options qui peuvent rester sans valeur. Un patron personnel qui n'en porte pas la lit sans valeur, même
   * si une version ultérieure lui donne un défaut (#630) : une option entrée ici n'en sort plus.
   */
  mayStayUnset?: ReadonlyArray<keyof ReportBlockOptions>;
  /** Faux : ses valeurs sont celles du budget entier, et un périmètre ne s'y applique pas. */
  acceptsScope: boolean;
  /** Sa lecture ; `undefined` quand il n'a rien à dire. `periods` : les périodes de sa durée, s'il en lit une. */
  read(c: Context, periods: Period[], options: ReportBlockOptions): Reading<V> | undefined;
  /** Le chiffre de sa liste (D110) ; absent, ses valeurs portent déjà le sien. */
  figure?(values: V): ListFigure;
}

const define = <const I extends string, V>(d: ReportBlockDefinition<I, V>): ReportBlockDefinition<I, V> => d;

const TWO_PERIODS = 'La durée lue a moins de deux périodes terminées et complètes : il dit combien il y en a.';

/** Le catalogue des blocs, dans l'ordre du patron général, partie par partie : un bloc nouveau se déclare ici, et ici seulement. */
export const REPORT_BLOCKS = [
  define({
    id: 'incomeSplit',
    part: 'observed',
    name: 'Répartition des revenus prévus',
    reads: 'Les totaux du Plan de la période en cours : revenus, charges fixes, mises de côté demandées et couvertes, reste disponible, minimum à garder.',
    shownWhen: 'Le plan de la période en cours a un revenu, une charge fixe ou une mise de côté.',
    options: {},
    acceptsScope: false,
    read: incomeSplit,
  }),
  define({
    id: 'upcomingDueDates',
    part: 'observed',
    name: 'Prochaines échéances',
    reads: 'La prochaine date de chaque dépense à échéance, son montant, ce que sa tirelire retient pour elle à la date de la situation et ce qui manquera à cette date.',
    shownWhen: 'Une dépense à échéance en vigueur a une date à venir.',
    options: {},
    acceptsScope: true,
    read: upcomingDueDates,
    figure: ({ dueDates }) => figureOfAmounts(dueDates.map((d) => d.amount)),
  }),
  define({
    id: 'goalProgress',
    part: 'observed',
    name: 'Avancement des objectifs d’épargne',
    reads: 'Chaque objectif d’épargne et chaque dépense unique à venir : le montant, ce que sa tirelire retient à la date de la situation et ce qu’elle a dépensé, ce qui reste à réunir et la période où ce sera réuni par ses mises de côté déclarées. « countSpent » : ce qui est déjà dépensé compte dans ce qui reste.',
    shownWhen: 'Une tirelire porte un objectif d’épargne, ou une dépense unique dont la date n’est pas passée, en vigueur à la date de la situation.',
    inconclusiveWhen: 'Aucun objectif d’épargne n’a de montant.',
    options: { countSpent: false },
    acceptsScope: true,
    read: goalProgress,
    figure: ({ goals }) => goalsFigure(goals),
  }),
  define({
    id: 'durationTotals',
    part: 'observed',
    name: 'Entré, dépensé, mis de côté',
    reads: 'Le Bilan sur la durée : par période et sur la durée, entrées, sorties, solde, mis de côté, repris, non classé.',
    shownWhen: 'Il y a une opération.',
    inconclusiveWhen: TWO_PERIODS,
    options: { periods: 6 },
    acceptsScope: true,
    read: durationTotals,
  }),
  define({
    id: 'tirelireTransfers',
    part: 'observed',
    name: 'Évolution des tirelires',
    reads: 'Les virements réels vers les autres comptes et ceux qui en reviennent, par leur ventilation : une évolution depuis une date, pas un solde.',
    shownWhen: 'De l’argent a été mis de côté ou repris sur la durée.',
    options: { periods: 'all' },
    acceptsScope: true,
    read: tirelireTransfers,
    figure: ({ tirelires }) =>
      listFigure(tirelires.length, tirelires.length ? twoWayTotals({ of: 'setAside', amount: sumOf(tirelires.map((t) => ({ amount: t.setAside }))) }, { of: 'takenBack', amount: sumOf(tirelires.map((t) => ({ amount: t.takenBack }))) }) : []),
  }),
  define({
    id: 'regularTransfers',
    part: 'observed',
    name: 'Versements réguliers',
    reads: 'Les virements mis de côté qui rapprochent un ordre permanent ou fondent une série, par destination et par période, reprises non déduites.',
    shownWhen: 'Un virement régulier est reconnu sur la durée.',
    options: { periods: 'all' },
    acceptsScope: true,
    read: regularTransfers,
    figure: ({ destinations }) => figureOfAmounts(destinations.map((d) => d.total)),
  }),
  define({
    id: 'categorySpending',
    part: 'observed',
    name: 'Où part l’argent',
    reads: 'Le Bilan sur la durée : par catégorie de dépense, chacune comptant ses sous-catégories, qui la suivent avec leur niveau, chaque période, le total et la moyenne ; et la part non classée.',
    shownWhen: 'Il y a une dépense sur la durée.',
    inconclusiveWhen: `${TWO_PERIODS} Ou aucune dépense n’a de catégorie, alors qu’une tirelire les porte.`,
    options: { periods: 6 },
    acceptsScope: true,
    read: categorySpending,
    figure: ({ categories }) => {
      const first = categories.filter((x) => x.level === 1);
      return listFigure(first.length, first.length ? [{ of: 'averagePerPeriod', amount: sumOf(first.map((x) => ({ amount: x.average }))) }] : [], { lines: categories.length });
    },
  }),
  define({
    id: 'budgetComparison',
    part: 'observed',
    name: 'Tirelires, budget face au réel',
    reads: 'Les lignes « Budget » du Bilan : moyenne, montant par période, écart, verdict, montant par période suggéré.',
    shownWhen: 'Une tirelire a un montant par période, et il y a une opération.',
    inconclusiveWhen: 'Aucune ligne ne se compare : il dit pourquoi, tirelire par tirelire.',
    options: { periods: 6 },
    acceptsScope: true,
    read: budgetComparison,
    figure: ({ tirelires }) => listFigure(tirelires.length, signedTotals(tirelires.map((t) => t.average), 'averagePerPeriod', 'refundedPerPeriod')),
  }),
  define({
    id: 'standingTransfers',
    part: 'toDo',
    name: 'Virements permanents',
    reads: 'La carte de chaque compte au Plan, ou de chaque ordre quand ceux du compte se lisent un par un : le montant demandé et ce qu’il finance, les ordres enregistrés, leur jour, et l’état de l’ordre.',
    shownWhen: 'Le budget demande un ordre vers un compte, ou un ordre y est enregistré.',
    options: {},
    acceptsScope: true,
    read: standingTransfers,
    figure: ({ accounts }) => listFigure(accounts.length),
  }),
  define({
    id: 'oneOffTransfers',
    part: 'toDo',
    name: 'À faire une seule fois',
    reads: 'Les virements d’« À ajuster » : compléments exceptionnels, règlements, trop-pleins, manques à couvrir, sommes à ramener, autres écarts entre deux comptes ; et, sans être à faire, les virements dont la répartition attend et ce qui a été viré en avance.',
    shownWhen: 'Un tel virement est à faire, une répartition attend, de l’argent a été viré en avance, ou un solde inconnu empêche de le dire.',
    inconclusiveWhen: 'Aucun virement ne se lit et un solde est inconnu : il nomme les comptes dont le solde est à renseigner.',
    options: {},
    acceptsScope: true,
    read: oneOffTransfers,
    figure: ({ transfers }) => {
      const todo = transfers.filter((t) => t.status === 'todo');
      return listFigure(todo.length, todo.length ? [{ amount: sumOf(todo) }] : [], { lines: transfers.length, watch: transfers.length - todo.length });
    },
  }),
  define({
    id: 'transfersToConfirm',
    part: 'toDo',
    name: 'Virements entre comptes à confirmer',
    reads: 'Les paires de virement interne et les comptes que l’application propose.',
    shownWhen: 'Une proposition attend une réponse.',
    options: {},
    acceptsScope: true,
    read: transfersToConfirm,
    figure: ({ groups }) => listFigure(groups.reduce((n, g) => n + g.count, 0), [{ amount: groups.reduce((n, g) => n + g.total, 0) }]),
  }),
  define({
    id: 'missingFlows',
    part: 'toDo',
    name: 'Attendu, pas reconnu',
    reads: 'Les attendus non reçus de « Où j’en suis », pour la période en cours ; avec « periods », ceux datés depuis le début de ces périodes qu’un relevé couvre.',
    shownWhen: 'Un flux prévu n’a pas son opération.',
    options: { periods: null },
    mayStayUnset: ['periods'],
    acceptsScope: true,
    read: missingFlows,
    figure: ({ flows }) => listFigure(flows.length, signedTotals(flows.map((f) => f.amount), 'income', 'expense')),
  }),
  define({
    id: 'adjustments',
    part: 'toAdjust',
    name: 'Montants du budget à revoir',
    reads: '« À ajuster » : échéances en manque, manques des soldes prévus, réserves en attente, train de vie à tenir, propositions du réel, avertissements.',
    shownWhen: '« À ajuster » a l’un de ces points.',
    options: {},
    acceptsScope: true,
    read: adjustments,
    figure: (points) => listFigure(Object.values(points).reduce((n, x) => n + x.length, 0)),
  }),
] as const;

type Definition = (typeof REPORT_BLOCKS)[number];
export type ReportBlockId = Definition['id'];

/** Un bloc du rapport : ce qu'il est, ses options lues, défauts compris, et ce qu'il dit. */
export type ReportBlock = {
  [D in Definition as D['id']]: { block: D['id']; name: string; part: Definition['part']; options: ReportBlockOptions; /** Le chiffre de la liste d'un bloc lu (D110) ; absent d'`incomeSplit` et de `durationTotals`, dont les valeurs le portent. */ figure?: ListFigure } & (D extends ReportBlockDefinition<string, infer V> ? Reading<V> : never);
}[ReportBlockId];

// ── Les patrons livrés ────────────────────────────────────────────────────────────────────────

/** Les patrons livrés avec l'application, le patron général d'abord. Ils ne portent rien d'un projet, et l'identifiant d'un patron livré n'est jamais réemployé pour un autre. */
export const REPORT_PATTERNS: readonly ReportPattern[] = [
  {
    id: 'general',
    name: 'Rapport général',
    description: 'Où en sont le budget et les comptes, ce qui est à faire à la banque ou dans l’application, et ce qu’il y aurait à ajuster.',
    blocks: REPORT_BLOCKS.map((d) => ({ block: d.id })),
  },
  {
    id: 'works',
    name: 'Travaux',
    description: 'Combien est mis de côté, combien est dépensé, ce qui reste à réunir, et quand ce sera réuni au rythme du budget.',
    blocks: [
      { block: 'goalProgress', options: { countSpent: true } },
      { block: 'durationTotals', options: { periods: 'all' } },
      { block: 'categorySpending', options: { periods: 'all' } },
      { block: 'tirelireTransfers', options: { periods: 'all' } },
      { block: 'upcomingDueDates' },
      { block: 'standingTransfers' },
      { block: 'oneOffTransfers' },
      { block: 'adjustments' },
    ],
  },
  {
    id: 'rental',
    name: 'Gestion immobilière',
    description: 'Ce que le bien rapporte et coûte, crédit compris (l’argent entré moins l’argent sorti, pas un résultat fiscal), par période et sur l’année ; les loyers attendus et non reçus ; les échéances à venir.',
    blocks: [
      { block: 'durationTotals', options: { periods: 12 } },
      { block: 'categorySpending', options: { periods: 12 } },
      { block: 'budgetComparison', options: { periods: 12 } },
      { block: 'upcomingDueDates' },
      { block: 'missingFlows', options: { periods: 12 } },
      { block: 'standingTransfers' },
      { block: 'oneOffTransfers' },
      { block: 'adjustments' },
    ],
  },
  {
    id: 'children',
    name: 'Enfants',
    description: 'Ce que coûtent les activités, la scolarité et l’épargne, par période et sur l’année ; les échéances à venir.',
    blocks: [
      { block: 'durationTotals', options: { periods: 12 } },
      { block: 'categorySpending', options: { periods: 12 } },
      { block: 'budgetComparison', options: { periods: 12 } },
      { block: 'upcomingDueDates' },
      { block: 'goalProgress' },
      { block: 'regularTransfers', options: { periods: 12 } },
      { block: 'tirelireTransfers', options: { periods: 'all' } },
      { block: 'standingTransfers' },
      { block: 'adjustments' },
    ],
  },
];

/** Les patrons livrés qui ne se lisent qu'avec un périmètre. L'identifiant d'un patron livré n'étant réemployé pour aucun autre, il suffit à le dire. */
export const SCOPED_REPORT_PATTERNS: ReadonlySet<string> = new Set(['works', 'rental', 'children']);

/** Ce que cette version fournit : son catalogue de blocs, ses patrons, et ceux qui demandent un périmètre. Une autre version en fournit d'autres. */
export interface ReportOffer {
  blocks: readonly ReportBlockDefinition[];
  patterns: readonly ReportPattern[];
  requiresScope: ReadonlySet<string>;
}
export const REPORT_OFFER: ReportOffer = { blocks: REPORT_BLOCKS as unknown as readonly ReportBlockDefinition[], patterns: REPORT_PATTERNS, requiresScope: SCOPED_REPORT_PATTERNS };

/** Ce patron demande-t-il un périmètre ? Lié, comme celui qu'il suit ; personnel, jamais. */
export function patternRequiresScope(pattern: Pick<ReportPattern, 'id' | 'origin'>, offer: ReportOffer = REPORT_OFFER): boolean {
  if (pattern.origin?.kind === 'personal') return false;
  return offer.requiresScope.has(pattern.origin?.follows ?? pattern.id);
}

/** Les options d'un bloc telles qu'il les lit, défauts compris ; `frozen` : celles d'un patron personnel, où une option sans valeur le reste. */
export function optionsRead(d: ReportBlockDefinition, given: Readonly<Record<string, unknown>> | undefined, frozen: boolean): ReportBlockOptions {
  return Object.fromEntries(
    Object.entries(d.options).flatMap(([k, byDefault]) => {
      const value = given?.[k] ?? (frozen && (d.mayStayUnset as readonly string[] | undefined)?.includes(k) ? null : byDefault);
      return value === null ? [] : [[k, value]];
    }),
  );
}

/** Ce dont un patron se compose, en données : les parties, les blocs du catalogue sans leur lecture, et les patrons livrés. */
export const reportCatalogue = () => ({
  parts: REPORT_PARTS,
  blocks: REPORT_BLOCKS.map(({ read: _read, figure: _figure, ...b }: ReportBlockDefinition) => b),
  patterns: REPORT_PATTERNS.map((p) => ({ ...p, requiresScope: SCOPED_REPORT_PATTERNS.has(p.id) })),
});

// ── Le rapport ────────────────────────────────────────────────────────────────────────────────

/**
 * L'essentiel d'un rapport, en tête (#629, point 2). `state` : `toDo`, des points sont à faire ou à ajuster ;
 * `allInPlace`, aucun, et les virements permanents du budget sont en place, tous les soldes utiles connus ; `nothingKnown`,
 * aucun d'après ce que l'application connaît. Sans budget, ou quand un solde inconnu empêche de le savoir, tout
 * n'est jamais dit en place.
 */
export interface ReportHeadline {
  state: 'toDo' | 'allInPlace' | 'nothingKnown';
  /** Les blocs qui ont des points, dans l'ordre du rapport, chacun une fois, avec la partie qui dit leur nature. */
  blocks: Array<{ block: ReportBlockId; name: string; part: ReportPart; actions: number }>;
  /** Les points à faire et les points à ajuster, comptés à part (D101) ; leur somme est `actions` du rapport. */
  toDo: number;
  toAdjust: number;
  /** Ce qui manque pour en dire plus : les soldes inconnus, que le patron porte ou non le bloc qui les nomme, et ce qui manque aux blocs qui ne concluent pas. */
  missing: ReportMissing[];
}

function headlineOf(c: Context, blocks: ReportBlock[]): ReportHeadline {
  const withActions = [...new Map(blocks.map((b) => [b.block, b])).values()].filter((b) => b.actions > 0).map(({ block, name, part, actions }) => ({ block, name, part, actions }));
  const count = (part: ReportPart) => withActions.reduce((s, b) => s + (b.part === part ? b.actions : 0), 0);
  const unknown = unknownBalances(c, c.plan());
  const missing = [...new Map([...unknown, ...blocks.flatMap((b) => (b.status === 'inconclusive' ? b.missing : []))].map((m) => [m.message, m])).values()];
  const orders = blocks.some((b) => b.block === 'standingTransfers' && b.status === 'read' && b.values.accounts.some((a) => a.order));
  return { state: withActions.length ? 'toDo' : orders && !unknown.length ? 'allInPlace' : 'nothingKnown', blocks: withActions, toDo: count('toDo'), toAdjust: count('toAdjust'), missing };
}

export interface Report {
  pattern: ReportPattern;
  /** La sorte du patron lu, et celui qu'il suit ; absente d'un patron composé hors du fichier. */
  origin?: PatternOrigin;
  readingDate: ISODate;
  /** L'essentiel, en tête. */
  headline: ReportHeadline;
  /** Les blocs qui ont quelque chose à dire, dans l'ordre du patron. */
  blocks: ReportBlock[];
  leftAside: LeftAside[];
  /** Le nombre de points, à faire et à ajuster ; un bloc que le patron porte deux fois ne les compte qu'une. */
  actions: number;
}

const readOne = (c: Context, d: ReportBlockDefinition, options: ReportBlockOptions) =>
  d.read(c, options.periods ? durationPeriods(c.ledger, c.today, options.periods === 'all' ? { all: true } : { periods: options.periods }) : [], options);

/**
 * Pour chaque bloc d'un patron, dans son ordre : a-t-il quelque chose à dire à cette date (#733, point 4) ? Vrai
 * pour un bloc que le catalogue ne connaît pas, qui ne se lit pas : rien n'en est à dire ici.
 */
export function silentBlocks(ledger: Ledger, pattern: ReportPattern, today: ISODate, offer: ReportOffer = REPORT_OFFER): boolean[] {
  const checked = checkPattern(pattern, offer.blocks).pattern;
  const { scope } = readScope(ledger, checked.scope);
  const c = contextOf(ledger, today, scope);
  return checked.blocks.map(({ block, options }) => {
    const d = offer.blocks.find((x) => x.id === block);
    return !!d && !readOne(c, d, optionsRead(d, options, pattern.origin?.kind === 'personal'));
  });
}

/**
 * Le rapport d'un patron sur ce projet, lu à `today`. Ce que cette version ne connaît pas, et ce que le projet n'a
 * plus, se nomme dans `leftAside` ; un patron mal formé ou une option impossible : `RangeError`, dont le message
 * dit pourquoi. Un patron de l'utilisateur (`reportPatterns`) et un patron fourni se lisent par cette même voie
 * (#630) ; `offer` : ce que fournit la version qui lit.
 */
export function readReport(ledger: Ledger, pattern: ReportPattern, today: ISODate, offer: ReportOffer = REPORT_OFFER): Report {
  return enLecture(ledger, () => lireLeRapport(ledger, pattern, today, offer));
}

function lireLeRapport(ledger: Ledger, pattern: ReportPattern, today: ISODate, offer: ReportOffer): Report {
  const checked = checkPattern(pattern, offer.blocks);
  const { origin: given, ...shown } = checked.pattern;
  const provided = offer.patterns.find((p) => p.id === shown.id);
  const origin: PatternOrigin | undefined = given ?? (provided && JSON.stringify(provided.blocks) === JSON.stringify(shown.blocks) ? { kind: 'provided' } : undefined);
  if (origin?.missing) checked.leftAside.push({ kind: 'pattern', pattern: origin.follows!, message: `« ${shown.name} » suit le modèle « ${origin.follows} », que cette version de l’application ne fournit pas : il n’a pas de bloc à montrer. Une mise à jour peut le ramener : ce modèle n’est pas perdu.` });
  const { scope, leftAside } = readScope(ledger, checked.pattern.scope);
  if (!scope && patternRequiresScope(checked.pattern, offer))
    throw new RangeError(`Le modèle « ${checked.pattern.name} » demande un périmètre : au moins une catégorie, une tirelire, un compte ou un flux (« categories », « tirelires », « accounts », « flows »).`);
  const c = contextOf(ledger, today, scope);
  const blocks = checked.pattern.blocks.flatMap(({ block, options: given }): ReportBlock[] => {
    const d = offer.blocks.find((x) => x.id === block);
    if (!d) return [];
    const options = optionsRead(d, given, origin?.kind === 'personal');
    let reading = readOne(c, d, options);
    if (!reading) return [];
    if (scope && !d.acceptsScope) reading = { status: 'notApplicable', missing: [{ reason: 'wholeBudget', message: `« ${d.name} » vaut pour le budget entier : le périmètre ne s’y applique pas.` }], actions: 0 };
    return [{ block: d.id, name: d.name, part: d.part, options, ...(reading.status === 'read' && d.figure ? { figure: d.figure(reading.values) } : {}), ...reading } as ReportBlock];
  });
  const headline = headlineOf(c, blocks);
  return {
    pattern: shown,
    ...(origin ? { origin } : {}),
    readingDate: today,
    headline,
    blocks,
    leftAside: [...checked.leftAside, ...leftAside],
    actions: headline.blocks.reduce((s, b) => s + b.actions, 0),
  };
}
