/**
 * Ce que l'écran Bilan lit dans ses groupes « Où j'en suis » et « À ajuster » (#473, D96) : le suivi
 * que le Plan montrait, rassemblé par période, sur les fonctions que le Plan appelait pour le montrer
 * (D89, principe 13). Aucun calcul du plan, des alertes, des propositions ni du solde prévu n'est
 * repris ici : chaque valeur vient de `computePlan`, `computeForecast` ou `readAlerts`, et ces
 * fonctions ne font que les choisir et les ranger.
 *
 * Puis ce qu'il lit dans « Ce qui a été dépensé », et ce que le Plan lit au bas de son écran, le budget
 * période par période (#530, #473) : ce que l'écran calculait encore lui-même est au cœur, pour que la
 * ligne de commande en prenne le même calcul (principe 13). L'écran n'y ajoute que l'affichage : les
 * textes, les montants et les dates mis en forme, les blocs dépliés, le nombre de périodes choisi.
 *
 * Rien ne s'écrit ici (I10).
 */
import { readAlerts, type Alert, type DueDateShortfallAlert, type MissingFlowAlert, type MissingFlowOption, type OutsideWindowAlert, type PlanWarningAlert, type ProvisionAtTargetAlert, type GoalReachedAlert, type PayoutAdjustmentAlert, type DeficitCatchUpAlert, type BufferFullAlert, type BufferSpentAlert, type CushionCutAlert, type AwaitingReserveAlert, type RecurringAdjustmentAlert, type DueDateAdjustmentAlert, type PlacementAdjustmentAlert, type FlowAdjustmentAlert, type LifestyleAlert } from './alertes.js';
import { figureOfAmounts, goalsFigure, listFigure, signedTotals, type ListFigure } from './chiffre-de-liste.js';
import { balancePoints, computeForecast, lowestPoint, type BalancePoint, type Forecast, type ForecastBalance, type Shortfall } from './forecast.js';
import { bilanPeriods, readReserves } from './reserves.js';
import { accountBalanceStart, indexLedger, needCruise, tirelireBalance, tirelireTimeline, transferEffectOn, type LedgerIndex } from './balances.js';
import { addDays, addMonths, longDate } from './dates.js';
import { ATTENDUS_AVANT, flowAdjustments } from './flux-contredits.js';
import { doubtedOccurrences, occurrenceKey, tracksOperations, type MissingFlow } from './matching.js';
import { endsBeforeNextPeriod, reviseNeed } from './ecran-tirelires.js';
import { alive, hasOpeningBalance, monthsOf, needActive, shownLabel, type Account, type Cents, type Id, type ISODate, type Ledger, type Need, type Tirelire } from './model.js';
import { budgetPeriodContaining, previousPeriod, type Period } from './periods.js';
import { computePlan, gapsBetweenOtherAccounts, periodReadingDate, principalNetOut, principalNetOutLeftAside, surplusReading, transfersBack, type PlacementGap, type Plan, type PlanTransfer, type SurplusReading, type TransferAdvance } from './plan.js';
import { returnsForPeriod } from './retours-echeance.js';
import { hasBudget } from './lecture-budget.js';
import { ANY_DATE, isTirelireLine, reviewCategories, reviewedLines, reviewProvisions, unattachedByCategory, unclassifiedOperations, type BudgetLine, type CategoryReview, type ProvisionReview, type ToClassify } from './review.js';
import { hasOtherNeed, spendingKnownUntil } from './contredits.js';
import { durationPeriods } from './bilan-duree.js';
import { withProposedSplits, type TransferSplit } from './virement-cumule.js';
import { heaviestFirst, recurringAmount } from './version-besoin.js';
import { enLecture } from './lecture-gardee.js';

// ── Où j'en suis ──────────────────────────────────────────────────────────────────────────────

export interface Situation {
  /** Le plan de la période choisie, lu à la date de lecture (D52) : comme le Plan le calculait pour elle. */
  plan: Plan;
  /**
   * Le solde prévu des comptes et des tirelires à la fin de la période choisie (D88) : le réel à la
   * date de lecture, plus les opérations saisies à une date future et les opérations prévues qui
   * comptent jusqu'à la fin de la période — pour la période en cours comme pour une période à venir.
   */
  forecast: Forecast;
  /** Les attendus non reçus, comme le Plan les lisait pour cette période. */
  missing: MissingFlowAlert[];
  /** Les attendus auxquels une opération répond hors de la fenêtre (#951), avec le geste qui la reprend cette fois seulement. */
  outsideWindow: OutsideWindowAlert[];
  /**
   * Les attendus « à confirmer » qui seraient non reçus sans leur proposition (#836), avec les opérations
   * proposées ; sans ceux que le Bilan dit déjà : une occurrence d'ordre permanent de la période, ou une
   * correction du flux qui nomme l'opération retenue.
   */
  toConfirm: ToConfirmOccurrence[];
  /** Le non affecté du compte principal à la date de lecture, quelle que soit la période choisie. */
  principalUnallocated: Cents;
  /** Le solde du compte principal est inconnu à la date de lecture (#535) : son non affecté ne se dit pas. */
  principalUnknown: boolean;
  /** Pour chaque compte en manque dans la période, les virements qui le couvrent (#590, point 8) ; absent des autres. */
  covers: Array<ShortfallCover & { accountId: Id }>;
  /** Le solde prévu jour par jour des comptes ; absent d'un solde inconnu, et d'un compte où rien ne bouge sur ces jours (#475). */
  paths: BalancePath[];
  /** Le solde dans le temps, réel puis prévu, des comptes puis des tirelires ; absent d'un solde inconnu, et là où rien ne bouge (#1044). */
  curves: BalanceCurve[];
}

/**
 * Le solde prévu d'une période du Bilan, lu depuis la date de lecture (D88) : pour une période à venir,
 * celui de `computeForecast` ; pour la période en cours, le même calcul pris sur ce qui reste de la
 * période, du jour de lecture à sa fin, pour que son point le plus bas, le manque, ne se date pas
 * avant la date de lecture (#473, audit R1). Ce qui précède ce jour — le réel, et les opérations
 * prévues datées d'avant et pas encore reçues — y est compté au jour de lecture. `computeForecast` ne
 * change pas : seul le premier jour qu'on lui donne change, et la période rendue reste la période lue.
 */
export function forecastFromReading(ledger: Ledger, period: Period, today: ISODate): Forecast {
  if (period.start >= today) return computeForecast(ledger, period, today);
  return { ...computeForecast(ledger, { ...period, start: today }, today), period };
}

/** Un virement qu'appelle un paiement à venir, avec sa date limite (D20, #590), tel qu'un manque le nomme. */
export interface CoveringTransfer {
  tirelireId: Id;
  tirelireName: string;
  fromAccountId: Id;
  fromAccountName: string;
  amount: Cents;
  before: ISODate;
  late?: true;
  /** Il part du compte principal : il est à virer, et non à ramener. */
  fromPrincipal: boolean;
}

/** Ce qui couvre le manque d'un compte (D88, #590, point 8). */
export interface ShortfallCover {
  /** Les virements qui amènent de l'argent sur le compte d'ici la date du manque. */
  transfers: CoveringTransfer[];
  /** Le point le plus bas du solde prévu une fois ces virements faits, s'il reste négatif ; absent : le manque est couvert. */
  remaining?: Shortfall;
}

/**
 * Le remède des manques, période par période (#590, point 8) : pour chaque période de `periods`, une
 * lecture d'un compte à partir de son solde prévu. Les virements d'une période sont ceux du plan dans la
 * période en cours, et ceux que sa position prévue appelle dans une période à venir. Une période à venir
 * ne les suppose pas faits, et compte donc de nouveau ce qu'une précédente appelait déjà : seul ce qu'elle
 * y ajoute, pour une même tirelire et les deux mêmes comptes, s'additionne.
 */
function readCovers(ledger: Ledger, today: ISODate, periods: Period[]): Array<(b: ForecastBalance) => { cover?: ShortfallCover; remains: boolean }> {
  const comptes = new Map(ledger.accounts.map((a) => [a.id, a]));
  const appeles: Array<CoveringTransfer & { toAccountId: Id }> = [];
  return periods.map((p) => {
    const gaps = p.start <= today ? computePlan(ledger, today, today).gaps : returnsForPeriod(ledger, p, today);
    for (const g of gaps) {
      if (!g.before) continue;
      const deja = appeles.reduce((s, x) => (x.tirelireId === g.tirelireId && x.fromAccountId === g.fromAccountId && x.toAccountId === g.toAccountId ? s + x.amount : s), 0);
      if (g.amount <= deja) continue;
      const from = comptes.get(g.fromAccountId);
      appeles.push({
        tirelireId: g.tirelireId,
        tirelireName: g.tirelireName,
        fromAccountId: g.fromAccountId,
        fromAccountName: from?.name ?? g.fromAccountId,
        toAccountId: g.toAccountId,
        amount: g.amount - deja,
        before: g.before,
        ...(g.late ? { late: g.late } : {}),
        fromPrincipal: from?.kind === 'principal',
      });
    }
    const connus = [...appeles];
    return (b) => {
      if (!b.shortfall) return { remains: false };
      const arrivent = connus.filter((x) => x.toAccountId === b.id);
      const bas = lowestWith(b, p.start > today ? p.start : today, arrivent);
      const transfers = arrivent.filter((x) => x.before <= b.shortfall!.date).map(({ toAccountId: _, ...x }) => x);
      return { remains: bas.amount < 0, ...(transfers.length ? { cover: { transfers, ...(bas.amount < 0 ? { remaining: bas } : {}) } } : {}) };
    };
  });
}

/** Le point le plus bas d'un solde prévu depuis `from`, chaque virement de `transfers` arrivé à sa date limite. */
function lowestWith(b: ForecastBalance, from: ISODate, transfers: CoveringTransfer[]): Shortfall {
  return lowestPoint(balancePoints(b.start, [...b.movements, ...transfers.map((x) => ({ date: x.before, amount: x.amount }))], from));
}

/**
 * Le solde prévu d'un compte sur les jours où se cherche son manque (#475) : de la date de lecture à la fin de la
 * période en cours, du début à la fin d'une période à venir. Le dernier point vaut son solde prévu, et le plus bas,
 * quand il est négatif, est son manque.
 */
export interface BalancePath {
  accountId: Id;
  from: ISODate;
  to: ISODate;
  /** Le solde à la fin de `from`, puis à la fin de chaque jour où il y a un mouvement. */
  points: BalancePoint[];
  lowest: BalancePoint;
}

/** Les comptes au solde connu dont un mouvement tombe sur ces jours. */
function balancePaths(forecast: Forecast, period: Period, today: ISODate): BalancePath[] {
  const from = period.start > today ? period.start : today;
  return forecast.accounts.flatMap((a): BalancePath[] => {
    if (a.unknownBalance || !a.movements.some((m) => m.date >= from)) return [];
    const points = balancePoints(a.start, a.movements, from);
    return [{ accountId: a.id, from, to: period.end, points, lowest: lowestPoint(points) }];
  });
}

/**
 * Le solde d'un compte ou d'une tirelire dans le temps (#1044) : réel du premier jour à la date de lecture, prévu
 * (D88) de la date de lecture à la fin de la période choisie. Les points sont donnés au premier jour de chaque tracé,
 * puis à chaque jour où le solde bouge ; entre deux, il ne change pas.
 */
export interface BalanceCurve {
  kind: 'account' | 'tirelire';
  id: Id;
  /** Le premier jour : celui de la période qui précède celle où l'on lit, ou le premier où le solde est connu s'il est plus tardif ; la date de lecture sans partie réelle. */
  from: ISODate;
  to: ISODate;
  /** Le solde réel à la fin du premier jour, puis de chaque jour où il bouge, jusqu'à la date de lecture ; vide quand le premier jour n'est pas avant elle. */
  real: BalancePoint[];
  /** Le solde prévu : à la date de lecture, opérations prévues encore attendues comprises, puis à la fin de chaque jour où il bouge. */
  planned: BalancePoint[];
  /** Les jours où se cherche le manque, et le point le plus bas du solde prévu sur ces jours : négatif, c'est le manque. */
  searched: { from: ISODate; to: ISODate };
  lowest: BalancePoint;
}

/** Sans les jours dont les mouvements s'annulent : le premier point, puis ceux où le solde change. */
const whereItMoves = (points: BalancePoint[]): BalancePoint[] => points.filter((p, i) => i === 0 || p.amount !== points[i - 1]!.amount);

/** Le premier jour où le solde d'un compte est connu : celui de son solde initial, à défaut celui de sa première opération importée. */
function firstKnownDay(ledger: Ledger, a: Account): ISODate | undefined {
  if (hasOpeningBalance(a)) return a.openingDate;
  let first: ISODate | undefined;
  for (const o of alive(ledger.operations)) if (o.accountId === a.id && o.origin === 'imported' && o.date >= accountBalanceStart(a) && (first === undefined || o.date < first)) first = o.date;
  return first;
}

/** Ce qui a fait bouger le solde réel d'un compte après `from`, jusqu'à la date de lecture (`accountBalance`). */
function realAccountMovements(ledger: Ledger, idx: LedgerIndex, a: Account, from: ISODate, today: ISODate): BalancePoint[] {
  const imported = tracksOperations(ledger, a.id);
  return [...idx.operationsById.values()].flatMap((o) => (o.date > from && o.date <= today ? [{ date: o.date, amount: transferEffectOn(o, a.id, imported) }] : []));
}

/**
 * Ce qui a fait bouger le solde réel d'une tirelire après `from`, jusqu'à la date de lecture : ses écritures, ses
 * dotations au premier jour de leur période, et ses libérations au lendemain de la leur, le jour où
 * `tirelireComponents` cesse de les compter (I2, D29).
 */
function realTirelireMovements(idx: LedgerIndex, t: Tirelire, from: ISODate, today: ISODate): BalancePoint[] {
  return [
    ...(idx.entriesByTirelire.get(t.id) ?? []).map((x) => ({ date: x.date, amount: x.effect })),
    ...tirelireTimeline(t, idx, today).flatMap((s) => [
      { date: s.period.start, amount: s.dotation },
      { date: addDays(s.period.end, 1), amount: -s.release },
    ]),
  ].filter((m) => m.date > from && m.date <= today);
}

/** Les comptes au solde connu, puis les tirelires, dont le solde bouge entre le premier jour et la fin de la période. */
function balanceCurves(ledger: Ledger, forecast: Forecast, period: Period, today: ISODate): BalanceCurve[] {
  const idx = indexLedger(ledger);
  const remonte = previousPeriod(budgetPeriodContaining(today, idx.startDay), idx.startDay).start;
  const searched = { from: period.start > today ? period.start : today, to: period.end };
  const curve = (kind: BalanceCurve['kind'], b: ForecastBalance, known: ISODate | undefined, atReading: () => Cents, movements: (from: ISODate) => BalancePoint[]): BalanceCurve[] => {
    const first = known !== undefined && known > remonte ? known : remonte;
    let real: BalancePoint[] = [];
    if (known !== undefined && first < today) {
      const ms = movements(first);
      real = whereItMoves(balancePoints(atReading() - ms.reduce((s, m) => s + m.amount, 0), ms, first));
    }
    const planned = whereItMoves(balancePoints(b.start, b.movements, today));
    if (real.length < 2 && planned.length < 2 && planned[0]!.amount === (real[0]?.amount ?? b.start)) return [];
    return [{ kind, id: b.id, from: real[0]?.date ?? today, to: period.end, real, planned, searched, lowest: lowestPoint(balancePoints(b.start, b.movements, searched.from)) }];
  };
  return [
    ...forecast.accounts.flatMap((b) => {
      if (b.unknownBalance) return [];
      const a = idx.accountsById.get(b.id)!;
      return curve('account', b, firstKnownDay(ledger, a), () => b.start, (from) => realAccountMovements(ledger, idx, a, from, today));
    }),
    ...forecast.tirelires.flatMap((b) => {
      const t = idx.tireliresById.get(b.id)!;
      return curve('tirelire', b, t.openingDate, () => tirelireBalance(t, idx, today), (from) => realTirelireMovements(idx, t, from, today));
    }),
  ];
}

/** Un attendu « à confirmer » (#836) : l'occurrence, et ce qui se propose pour elle. */
export interface ToConfirmOccurrence extends MissingFlow {
  proposals: MissingFlowOption[];
}

function readToConfirm(ledger: Ledger, plan: Plan, period: Period, today: ISODate): ToConfirmOccurrence[] {
  const ordres = new Set(plan.transfers.flatMap((t) => (t.occurrences ?? []).map((o) => occurrenceKey(o.flowId, o.date))));
  const lues = doubtedOccurrences(ledger, addDays(period.start, -ATTENDUS_AVANT), today).filter((o) => !ordres.has(occurrenceKey(o.flowId, o.expectedDate)));
  if (!lues.length) return [];
  const corrections = flowAdjustments(ledger, today);
  const libelles = new Map(ledger.operations.map((o) => [o.id, shownLabel(o)]));
  return lues
    .filter((o) => !corrections.some((x) => x.flowId === o.flowId && o.proposals!.some((p) => p.retained && p.operationId === x.operationId)))
    .map((o) => ({ ...o, proposals: o.proposals!.map((p) => ({ ...p, operationLabel: libelles.get(p.operationId) ?? '' })) }));
}

/** « Où j'en suis » pour la période choisie (#473, point 2). */
export function readSituation(ledger: Ledger, period: Period, today: ISODate): Situation {
  return enLecture(ledger, () => lireLaSituation(ledger, period, today));
}

function lireLaSituation(ledger: Ledger, period: Period, today: ISODate): Situation {
  const plan = computePlan(ledger, periodReadingDate(period, today), today);
  const principal = alive(ledger.accounts).find((a) => a.kind === 'principal')?.id;
  const enCours = plan.simulated ? computePlan(ledger, today, today) : plan;
  const forecast = plan.forecast ?? forecastFromReading(ledger, period, today);
  const enManque = forecast.accounts.filter((a) => a.shortfall);
  // Un virement qu'appelle une période précédente du Bilan compte aussi dans celle-ci.
  const lire = enManque.length ? readCovers(ledger, today, bilanPeriods(ledger, today).filter((p) => p.start <= period.start)).at(-1) : undefined;
  return {
    plan,
    forecast,
    covers: enManque.flatMap((a) => {
      const cover = lire?.(a).cover;
      return cover ? [{ accountId: a.id, ...cover }] : [];
    }),
    paths: balancePaths(forecast, period, today),
    curves: balanceCurves(ledger, forecast, period, today),
    missing: readAlerts(ledger, { today, from: period.start }, ['missingFlow']),
    outsideWindow: readAlerts(ledger, { today, from: period.start }, ['outsideWindow']),
    toConfirm: readToConfirm(ledger, plan, period, today),
    principalUnallocated: enCours.totals.principalUnallocated,
    principalUnknown: !!principal && (enCours.unknownBalances ?? []).includes(principal),
  };
}

/** Les états d'une occurrence d'ordre, dans l'ordre où le chiffre les dit. */
export const ORDER_STATES = ['matched', 'awaited', 'toConfirm', 'outsideWindow', 'missing'] as const;
export type OrderState = (typeof ORDER_STATES)[number];

/** Le chiffre d'une liste de soldes prévus : en plus, le nombre de ses lignes en manque dans la période. */
export type BalanceFigure = ListFigure & { short: number };

/** Le chiffre de chaque liste d'« Où j'en suis » (D110, #1030). Les matelas portent le leur (`readBuffers`). */
export interface SituationFigures {
  accounts: BalanceFigure;
  tirelires: BalanceFigure;
  /** Les prochaines échéances de tout le projet à la date de lecture, total de leurs montants (#1043) : le chiffre du bloc du rapport. */
  dueDates: ListFigure;
  /** Absent quand les objectifs ne peuvent pas conclure, ou qu'il n'y en a pas. */
  goals: ListFigure | null;
  /** Le total reçu. */
  seasons: ListFigure;
  missing: ListFigure;
  /** Sans total. */
  outsideWindow: ListFigure;
  toConfirm: ListFigure;
  /** Les occurrences de tous les comptes, chacune une fois, et leur nombre par état ; sans total. */
  standingOrders: ListFigure & { byState: Record<OrderState, number> };
}

/** Des soldes s'additionnent avec leur signe (D110) ; un solde inconnu est une ligne sans montant. */
function balanceFigure(lines: ReadonlyArray<{ end: Cents; unknownBalance?: boolean; shortfall?: Shortfall }>): BalanceFigure {
  const known = lines.filter((l) => !l.unknownBalance);
  const totals = known.length ? [{ amount: known.reduce((s, l) => s + l.end, 0) }] : [];
  return { ...listFigure(lines.length, totals, { withoutAmount: lines.length - known.length }), short: lines.filter((l) => l.shortfall).length };
}

/** Une liste d'attendus : leur nombre et leurs totaux par sens. */
function expectedFigure(expected: ReadonlyArray<{ amount: Cents }>): ListFigure {
  return listFigure(expected.length, expected.length ? signedTotals(expected.map((m) => m.amount), 'income', 'expense') : []);
}

function orderState(o: NonNullable<PlanTransfer['occurrences']>[number]): OrderState {
  if (o.status === 'pointee') return 'matched';
  if (o.status === 'attendue') return 'awaited';
  if (o.status === 'aConfirmer') return 'toConfirm';
  return o.outsideWindow ? 'outsideWindow' : 'missing';
}

/** Les chiffres d'« Où j'en suis », sur ce que la lecture montre : la situation, les objectifs, les saisons et les prochaines échéances. */
export function situationFigures(
  s: Situation,
  goals: ReadonlyArray<{ target: Cents | null }> | null,
  seasons: ReadonlyArray<{ received: Cents }>,
  dueDates: ReadonlyArray<{ amount: Cents }>,
): SituationFigures {
  const occurrences = new Map(s.plan.transfers.flatMap((t) => (t.occurrences ?? []).map((o) => [occurrenceKey(o.flowId, o.date), o] as const)));
  const byState: Record<OrderState, number> = { matched: 0, awaited: 0, toConfirm: 0, outsideWindow: 0, missing: 0 };
  for (const o of occurrences.values()) byState[orderState(o)]++;
  return {
    accounts: balanceFigure(s.forecast.accounts),
    tirelires: balanceFigure(s.forecast.tirelires),
    dueDates: figureOfAmounts(dueDates.map((d) => d.amount)),
    goals: goals ? goalsFigure(goals) : null,
    seasons: listFigure(seasons.length, seasons.length ? [{ amount: seasons.reduce((n, x) => n + x.received, 0) }] : []),
    missing: expectedFigure(s.missing),
    outsideWindow: listFigure(s.outsideWindow.length),
    toConfirm: expectedFigure(s.toConfirm),
    standingOrders: { ...listFigure(occurrences.size), byState },
  };
}

// ── Les dépenses de la période en cours (#1045) ───────────────────────────────────────────────

/** Ce qu'une ligne a lu de la période en cours ; « il reste » et « dépassé » s'excluent, et aucun ne se dit quand rien ne se conclut. */
export interface CurrentSpendingReading {
  /** Le dépensé à ce jour, dépenses ponctuelles déduites ; négatif quand un remboursement l'emporte. */
  spent: Cents;
  /** Le ponctuel, que `spent` ne compte pas. */
  oneOff: Cents;
  /** Ce qui reste du montant jusqu'à la fin de la période. */
  remaining?: Cents;
  /** De combien le montant est dépassé. */
  exceeded?: Cents;
}

export interface CurrentSpendingRow {
  tirelireId: Id;
  name: string;
  /** Le montant par période de la ligne « Budget ». */
  perPeriod: Cents;
  /** Le jour jusqu'auquel les dépenses de la tirelire sont connues (D96) ; absent, aucune dépense n'est connue. */
  knownUntil?: ISODate;
  /** Absente quand les dépenses ne sont pas connues jusque dans la période : la ligne n'a pas de barre. */
  reading?: CurrentSpendingReading;
  /** Les dépenses de la période à rattacher à la tirelire, quand elles empêchent de dire ce qui reste. */
  unattached?: { count: number; total: Cents };
}

export interface CurrentSpending {
  /** La période en cours. */
  period: Period;
  today: ISODate;
  rows: CurrentSpendingRow[];
  /** Les dépenses de la période à classer, quand il y en a. */
  toClassify?: ToClassify;
  /** Le bout de l'échelle commune des barres : le plus grand des dépensés et des montants tracés. */
  scale: Cents;
  /** Le chiffre de la section (D110) : ses lignes, et les deux totaux de celles qui ont une barre ; null sans aucune. */
  figure: ListFigure & { spent: Cents | null; budget: Cents | null };
}

/**
 * Ce qui est dépensé, dans la période en cours, sur le montant que le budget donne à chaque tirelire qui n'a que
 * des besoins récurrents (#1045). Les montants et l'ordre sont ceux des lignes « Budget » de « Ce qui a été
 * dépensé » ; le jour jusqu'auquel les dépenses sont connues, celui du train de vie (D96). Rien sans budget,
 * sans opération ou sans ligne.
 */
export function readCurrentSpending(ledger: Ledger, today: ISODate): CurrentSpending | undefined {
  return enLecture(ledger, () => lireLaPeriodeEnCours(ledger, today));
}

function lireLaPeriodeEnCours(ledger: Ledger, today: ISODate): CurrentSpending | undefined {
  if (!hasBudget(ledger) || alive(ledger.operations).length === 0) return undefined;
  const periods = durationPeriods(ledger, today, { periods: DEFAULT_REVIEW_HORIZON });
  const lue = periods.at(-1)!;
  const idx = indexLedger(ledger);
  const linked = alive(ledger.categories).filter((c) => c.tirelireId);
  const attached = new Set<Id>();
  for (const { line } of reviewedLines(idx, ANY_DATE)) if (line.tirelireId) attached.add(line.tirelireId);
  const known = spendingKnownUntil(ledger, idx, lue, today);
  const unclassified = unclassifiedOperations(idx, [lue], -1, today);
  const unattached = unattachedByCategory(ledger, idx, [lue], today);

  const rows = reviewCategories(ledger, periods, today)
    .filter(isTirelireLine)
    .flatMap((r): CurrentSpendingRow[] => {
      const tirelire = idx.tireliresById.get(r.tirelireId!)!;
      const siennes = linked.filter((c) => c.tirelireId === tirelire.id);
      if (hasOtherNeed(idx.needsByTirelire.get(tirelire.id) ?? [], [lue], lue.start) || (!siennes.length && !attached.has(tirelire.id))) return [];
      const perPeriod = r.target!;
      const until = known(tirelire.id);
      const row: CurrentSpendingRow = { tirelireId: tirelire.id, name: tirelire.name, perPeriod, ...(until ? { knownUntil: until } : {}) };
      if (!until || until < lue.start) return [row];
      const { spent: all, oneOff } = r.periods.at(-1)!;
      const spent = all - oneOff;
      const aRattacher = siennes.flatMap((c) => unattached.get(c.id) ?? []);
      const exceeded = spent > perPeriod;
      const conclut = !unclassified.length && !aRattacher.length;
      row.reading = { spent, oneOff, ...(exceeded ? { exceeded: spent - perPeriod } : conclut ? { remaining: perPeriod - spent } : {}) };
      if (!exceeded && aRattacher.length) row.unattached = { count: aRattacher.reduce((s, c) => s + c.count, 0), total: aRattacher.reduce((s, c) => s + c.total, 0) };
      return [row];
    });
  if (rows.length === 0) return undefined;

  const read = rows.filter((l) => l.reading);
  return {
    period: lue,
    today,
    rows,
    ...(unclassified.length ? { toClassify: { count: unclassified.length, total: unclassified.reduce((s, x) => s - x.amount, 0) } } : {}),
    scale: Math.max(0, ...read.flatMap((l) => [l.reading!.spent, l.perPeriod])),
    figure: {
      ...listFigure(rows.length, [], { withoutAmount: rows.length - read.length }),
      spent: read.length ? read.reduce((s, l) => s + l.reading!.spent, 0) : null,
      budget: read.length ? read.reduce((s, l) => s + l.perPeriod, 0) : null,
    },
  };
}

// ── À ajuster ─────────────────────────────────────────────────────────────────────────────────

/** Le manque d'un solde prévu, d'un compte ou d'une tirelire, dans une période du Bilan (#473, point 3, ii). */
export interface BalanceShortfall {
  period: Period;
  kind: 'account' | 'tirelire';
  id: Id;
  name: string;
  /** Le point le plus bas du solde prévu, négatif, dans la première période où il manque. */
  amount: Cents;
  date: ISODate;
  /**
   * Le nombre des autres périodes du Bilan où ce compte ou cette tirelire manque encore (#473, point 3,
   * ii), une fois comptés les virements qui couvrent les manques (#590, point 8).
   */
  recurs: number;
  /** Pour un compte, les virements qui couvrent ce manque, et ce qu'il en reste (#590) ; absent sans virement. */
  cover?: ShortfallCover;
}

export type RealProposal = ProvisionAtTargetAlert | GoalReachedAlert | PayoutAdjustmentAlert | DeficitCatchUpAlert | BufferFullAlert | BufferSpentAlert | RecurringAdjustmentAlert | DueDateAdjustmentAlert | PlacementAdjustmentAlert | FlowAdjustmentAlert | CushionCutAlert;

/** Les avertissements du plan qui se lisent sur un solde, et qui quittent le Plan (#473, point 3, v). */
export const BALANCE_WARNING_CODES = ['principalOverdrawn', 'payoutShort', 'settlementBlocked', 'closedAccountBalance'] as const;
export type BalanceWarningAlert = Extract<PlanWarningAlert, { code: (typeof BALANCE_WARNING_CODES)[number] }>;

const REAL_PROPOSAL_CODES = ['provisionAtTarget', 'goalReached', 'payoutAdjustment', 'deficitCatchUp', 'bufferFull', 'bufferSpent', 'recurringAdjustment', 'dueDateAdjustment', 'placementAdjustment', 'flowAdjustment', 'cushionCut'] as const;

/** Les répartitions qui attendent sur un compte (#845), de la plus ancienne à la plus récente. */
export interface WaitingSplits {
  accountId: Id;
  accountName: string;
  splits: TransferSplit[];
}

export interface ToAdjust {
  /** i. Les échéances en manque, ou déjà répondues, que le plan signale dans l'une des périodes, une fois chacune. */
  dueDates: DueDateShortfallAlert[];
  /** ii. Les manques des soldes prévus, un par compte ou tirelire, à sa première période ; période par période, comptes puis tirelires. */
  shortfalls: BalanceShortfall[];
  /** Les réserves en attente (#665) : un point chacune, sans geste ni réponse. */
  awaitingReserves: AwaitingReserveAlert[];
  /** Le train de vie à tenir (#57) : les dotations qui ont changé et que les dépenses dépassent ; ni réponse, ni écriture. */
  lifestyle: LifestyleAlert[];
  /** iii. Les propositions que le réel fait au budget. */
  proposals: RealProposal[];
  /**
   * iv. Pour la période en cours : son plan, les comptes qui ont un virement tiré du réel, le total net, ce qui est à ramener (`transfersBack`, #590), les autres écarts entre deux comptes.
   * Quand des répartitions se proposent (#817, #823), tout se lit comme si elles étaient validées telles que proposées (#845) ; `waiting` les nomme, par compte. `advances` : ce qui a été viré en avance, à surveiller. `surplusReadings` : ce que dit le non affecté de chaque compte où il n'est pas nul (`surplusReading`).
   */
  transfers: { plan: Plan; accounts: PlanTransfer[]; netOut: Cents; leftAside: Id[]; back: PlacementGap[]; otherGaps: PlacementGap[]; waiting: WaitingSplits[]; advances: TransferAdvance[]; surplusReadings: Record<Id, SurplusReading> };
  /** v. Les avertissements qui se lisent sur un solde, avec leur période. */
  warnings: BalanceWarningAlert[];
  /** Le nombre de points (i à v, les réserves en attente et le train de vie à tenir) ; les séries repérées (vi) et les tirelires proposées (vii) s'y ajoutent à l'écran, qui seul sait lesquelles sont écartées. */
  count: number;
}

/** Un compte a un virement tiré du réel : ce qu'il reste à virer pour une tirelire ou pour les charges du compte, un complément, un règlement, ou un non affecté à rapatrier ou à couvrir. */
export function hasRealTransfer(t: PlanTransfer): boolean {
  return t.orders.length > 0 || (t.charges?.remaining ?? 0) > 0 || t.exceptional > 0 || t.settlement !== 0 || t.surplus !== 0;
}

/** Les propositions que le réel fait au budget, dans l'ordre d'« À ajuster », sur la période en cours et les trois suivantes. */
export function readRealProposals<C extends RealProposal['code'] = RealProposal['code']>(ledger: Ledger, today: ISODate, only: readonly C[] = REAL_PROPOSAL_CODES as unknown as readonly C[]): Array<Extract<RealProposal, { code: C }>> {
  return readAlerts(ledger, { today, count: bilanPeriods(ledger, today).length }, only) as unknown as Array<Extract<RealProposal, { code: C }>>;
}

/** « À ajuster » (#473, point 3), sur la période en cours et les trois suivantes. */
export function readToAdjust(ledger: Ledger, today: ISODate): ToAdjust {
  return enLecture(ledger, () => lireAAjuster(ledger, today));
}

function lireAAjuster(ledger: Ledger, today: ISODate): ToAdjust {
  const periods = bilanPeriods(ledger, today);
  const reading = { today, count: periods.length };
  const dueDates = readAlerts(ledger, reading, ['dueDateShortfall']).filter((a) => a.signaledIn.length > 0);
  // Un même compte ou une même tirelire en manque dans plusieurs périodes ne se propose qu'une fois, à
  // la première, avec le nombre des autres (#473, point 3, ii : pas de proposition intempestive).
  // Une réserve en attente n'est pas en manque : elle a son point à elle (#665, point 4).
  const { reserves } = readReserves(ledger, today, periods);
  const firsts = new Map<string, BalanceShortfall>();
  const covers = readCovers(ledger, today, periods);
  for (const [i, p] of periods.entries()) {
    const f = forecastFromReading(ledger, p, today);
    const lus = [
      ...f.accounts.map((a) => ({ kind: 'account' as const, b: a })),
      ...f.tirelires.map((t) => ({ kind: 'tirelire' as const, b: t })),
    ];
    for (const { kind, b } of lus) {
      if (!b.shortfall || (kind === 'tirelire' && reserves.get(b.id)?.awaiting)) continue;
      const key = `${kind}|${b.id}`;
      const first = firsts.get(key);
      const { cover, remains } = kind === 'account' ? covers[i]!(b) : { cover: undefined, remains: true };
      if (first) first.recurs += remains ? 1 : 0;
      else firsts.set(key, { period: p, kind, id: b.id, name: b.name, amount: b.shortfall.amount, date: b.shortfall.date, recurs: 0, ...(cover ? { cover } : {}) });
    }
  }
  const shortfalls = [...firsts.values()];
  const awaitingReserves = readAlerts(ledger, reading, ['awaitingReserve']);
  const lifestyle = readAlerts(ledger, reading, ['lifestyle']);
  const proposals = readRealProposals(ledger, today);
  const { splits, ledger: lu } = withProposedSplits(ledger, today);
  const plan = computePlan(lu, today, today);
  const waiting = [...new Map(splits.map((s) => [s.accountId, s.accountName]))].map(([accountId, accountName]): WaitingSplits => ({ accountId, accountName, splits: splits.filter((s) => s.accountId === accountId) }));
  const accounts = plan.transfers.filter(hasRealTransfer);
  const surplusReadings = Object.fromEntries(accounts.flatMap((t) => {
    const reading = surplusReading(lu, plan, t);
    return reading ? [[t.accountId, reading]] : [];
  }));
  const back = transfersBack(lu, plan);
  const otherGaps = gapsBetweenOtherAccounts(lu, plan).filter((g) => !back.includes(g));
  // Ce qui revient au compte principal est déjà dans le virement de son compte : il ne compte pas deux fois.
  const entreAutres = back.filter((g) => !accounts.some((t) => t.accountId === g.fromAccountId && t.orders.some((o) => o.tirelireId === g.tirelireId && o.back)));
  const warnings = readAlerts(ledger, reading, BALANCE_WARNING_CODES);
  const count =
    dueDates.filter((d) => !d.answer).length + shortfalls.length + awaitingReserves.length + lifestyle.length + proposals.filter((p) => !p.answer).length + new Set([...accounts, ...waiting].map((t) => t.accountId)).size + entreAutres.length + otherGaps.length + warnings.length;
  return { dueDates, shortfalls, awaitingReserves, lifestyle, proposals, transfers: { plan, accounts, netOut: principalNetOut(plan), leftAside: principalNetOutLeftAside(lu, plan), back, otherGaps, waiting, advances: plan.advances ?? [], surplusReadings }, warnings, count };
}

// ── Les groupes ou l'accueil (#705) ───────────────────────────────────────────────────────────

export interface BilanOpening {
  /** L'écran montre ses trois groupes ; sinon, son accueil. */
  showsGroups: boolean;
  /** Un budget a été commencé : un besoin ou un lissage décidé (`hasBudget`), ou un flux prévu. */
  budgetStarted: boolean;
  /**
   * Aucun budget (U5, #39) : ni tirelire, ni besoin, ni flux prévu, ni lissage décidé vivants. Une tirelire
   * sans besoin suffit à ce qu'il y en ait un, sans qu'il soit commencé. Le Plan et Opérations le lisent aussi.
   */
  withoutBudget: boolean;
}

/**
 * Ce que l'écran Bilan ouvre (#705) : ses trois groupes dès qu'il y a un besoin, un lissage décidé, une
 * opération, un flux prévu, ou un point que compte « À ajuster » (#473, point 3). Les séries et les
 * tirelires proposées, que ce compte ajoute à l'écran, supposent déjà une opération.
 */
export function readBilanOpening(ledger: Ledger, today: ISODate): BilanOpening {
  return enLecture(ledger, () => lireLOuverture(ledger, today));
}

function lireLOuverture(ledger: Ledger, today: ISODate): BilanOpening {
  const budgetStarted = hasBudget(ledger) || alive(ledger.plannedFlows).length > 0;
  return {
    showsGroups: budgetStarted || alive(ledger.operations).length > 0 || readToAdjust(ledger, today).count > 0,
    budgetStarted,
    withoutBudget: !budgetStarted && alive(ledger.tirelires).length === 0 && alive(ledger.needs).length === 0,
  };
}

// ── Ce qui a été dépensé, et le budget période par période (#530) ─────────────────────────────

/** Les nombres de périodes que l'écran offre, et celui qu'il choisit d'abord. */
export const REVIEW_HORIZONS = [3, 6, 12] as const;
export type ReviewHorizon = (typeof REVIEW_HORIZONS)[number];
export const DEFAULT_REVIEW_HORIZON: ReviewHorizon = 6;

/** Une ligne de « Ce qui a été dépensé » se montre : une dépense toujours, un revenu avec les revenus. */
export function reviewRowShown(r: CategoryReview, withIncome: boolean): boolean {
  return withIncome || r.nature === 'expense';
}

/** Les provisions que le Bilan compare, prévu face à payé : celles des 24 mois avant la date de lecture. */
export function reviewProvisionsAt(ledger: Ledger, asOf: ISODate): ProvisionReview[] {
  return reviewProvisions(ledger, addMonths(asOf, -24), asOf);
}

/** Ce que le Bilan signale sur son horizon (#463). */
export interface ReviewAlerts {
  /** Les lignes que les revenus ne couvrent pas, ou qu'en partie, chacune dans sa période. */
  uncovered: Array<Extract<Alert, { code: 'unfunded' | 'reduced' }>>;
  /** Les échéances en manque, ou déjà répondues, dont la date tombe dans l'horizon. */
  dueDateShortfalls: DueDateShortfallAlert[];
}

/**
 * Les alertes du budget période par période, sur `count` périodes depuis celle qui contient `today` ;
 * aucune sans budget à lire (`hasBudget` faux), comme l'écran les tait alors.
 */
export function readReviewAlerts(ledger: Ledger, today: ISODate, count: number, hasBudget: boolean): ReviewAlerts {
  if (!hasBudget) return { uncovered: [], dueDateShortfalls: [] };
  const alertes = readAlerts(ledger, { today, count }, ['unfunded', 'reduced', 'dueDateShortfall']);
  return {
    uncovered: alertes.filter((a): a is Extract<Alert, { code: 'unfunded' | 'reduced' }> => a.code !== 'dueDateShortfall'),
    dueDateShortfalls: alertes.filter((a): a is DueDateShortfallAlert => a.code === 'dueDateShortfall' && a.inReading),
  };
}

/** Le geste « Adopter » d'une suggestion, tel que l'écran le demande puis l'écrit. */
export interface Adoption {
  ok: true;
  /** Le besoin révisé : le récurrent en vigueur à la date de lecture qui pèse le plus. */
  need: Need;
  /** Son montant nouveau, pour son rythme. */
  amount: Cents;
  /** Son rythme, en mois. */
  interval: number;
  /** Le jour où il prend effet : le début de la période suivante. */
  effectiveFrom: ISODate;
  /** Le besoin clos à la fin de la période courante, et le besoin pareil ouvert au début de la suivante. */
  closed: Need;
  opened: Need;
}

/**
 * « Adopter » une cible suggérée (D50, D51) : la suggestion porte sur la dotation par période, donc
 * sur les besoins récurrents de la tirelire (D28) ; s'il y en a plusieurs, celui qui pèse le plus est
 * ajusté, au montant qui porte leur somme à la suggestion. On ne calibre que sur un besoin en vigueur à
 * la date de lecture, et on ne change pas son montant en place : la coupure est celle de « Réviser »
 * (`reviseNeed`), à la frontière de période. Refusé, en le disant, pour une ligne sans tirelire, sans
 * suggestion, dont la suggestion est la cible, ou sans besoin récurrent en vigueur.
 */
export function adoptSuggestion(ledger: Ledger, r: CategoryReview, asOf: ISODate, id?: Id): Adoption | { ok: false; message: string } {
  if (!r.tirelireId) return { ok: false, message: `« ${r.name} » n’est rattachée à aucune tirelire, ou la partage avec une autre catégorie, ou a une sous-catégorie rattachée à une autre tirelire : le Bilan n’y propose pas de montant par période.` };
  const tirelire = alive(ledger.tirelires).find((t) => t.id === r.tirelireId);
  if (!tirelire) return { ok: false, message: `La tirelire de « ${r.name} » n’existe plus.` };
  if (r.suggestion === undefined) return { ok: false, message: `« ${r.name} » n’a pas de montant par période suggéré : il faut au moins deux périodes de dépenses terminées, sans historique partiel.` };
  if (r.suggestion === r.target) return { ok: false, message: `Le montant par période suggéré de « ${r.name} » est déjà celui du budget : il n’y a rien à adopter.` };
  const recurring = heaviestFirst(alive(ledger.needs).filter((n) => n.tirelireId === tirelire.id && needActive(n, asOf)));
  const need = recurring[0];
  if (!need) return { ok: false, message: `La tirelire « ${tirelire.name} » n’a aucun budget par période en vigueur au ${asOf} : il n’y a rien à réviser.` };
  if (endsBeforeNextPeriod(ledger, need, asOf)) return { ok: false, message: `Le budget de « ${tirelire.name} » s’arrête le ${longDate(need.activeTo!)}, avant la période suivante : corrigez la version qui suit.` };
  const others = recurring.slice(1).reduce((s, n) => s + needCruise(n), 0);
  const interval = need.periodicity ? monthsOf(need.periodicity) : 1;
  const amount = recurringAmount(need, Math.max(0, r.suggestion - others));
  const { closed, opened } = reviseNeed(ledger, need, asOf, id);
  return { ok: true, need, amount, interval, effectiveFrom: opened.activeFrom!, closed, opened: { ...opened, amount } };
}

/** Ce que la ligne offre à la place d'« Adopter », ou « Adopter » lui-même (#570, point 12). */
export type AdoptionOffer = { kind: 'adopt' } | { kind: 'proposal'; proposal: RecurringAdjustmentAlert } | { kind: 'refused'; message: string };

/**
 * Le geste d'une cible suggérée : la proposition de recalibrage qui se lit pour la même tirelire (#574), qui écrit
 * la même chose (principe 13) ; sinon « Adopter », ou la raison pour laquelle il serait refusé. Rien sans
 * suggestion, ou quand elle est déjà la cible.
 */
export function readAdoption(ledger: Ledger, l: Pick<BudgetLine, 'review' | 'suggestion'>, proposals: readonly RealProposal[], asOf: ISODate): AdoptionOffer | undefined {
  const { tirelireId, target } = l.review;
  if (l.suggestion === undefined || !tirelireId || l.suggestion === target) return undefined;
  const proposal = proposals.find((p): p is RecurringAdjustmentAlert => p.code === 'recurringAdjustment' && p.tirelireId === tirelireId);
  if (proposal) return { kind: 'proposal', proposal };
  const a = adoptSuggestion(ledger, l.review, asOf, '');
  return a.ok ? { kind: 'adopt' } : { kind: 'refused', message: a.message };
}
