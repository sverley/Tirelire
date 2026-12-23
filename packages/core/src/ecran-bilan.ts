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
import { readAlerts, type Alert, type DueDateShortfallAlert, type MissingFlowAlert, type PlanWarningAlert, type ProvisionAtTargetAlert, type GoalReachedAlert, type PayoutAdjustmentAlert, type DeficitCatchUpAlert, type CushionCutAlert, type AwaitingReserveAlert } from './alertes.js';
import { computeForecast, type Forecast } from './forecast.js';
import { bilanPeriods, readReserves } from './reserves.js';
import { needCruise } from './balances.js';
import { addMonths, longDate } from './dates.js';
import { endsBeforeNextPeriod, reviseNeed } from './ecran-tirelires.js';
import { alive, monthsOf, needActive, type Cents, type Id, type ISODate, type Ledger, type Need } from './model.js';
import type { Period } from './periods.js';
import { computePlan, gapsBetweenOtherAccounts, periodReadingDate, principalNetOut, principalNetOutLeftAside, type PlacementGap, type Plan, type PlanTransfer } from './plan.js';
import { hasBudget } from './lecture-budget.js';
import { reviewProvisions, type CategoryReview, type ProvisionReview } from './review.js';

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
  /** Le non affecté du compte principal à la date de lecture, quelle que soit la période choisie. */
  principalUnallocated: Cents;
  /** Le solde du compte principal est inconnu à la date de lecture (#535) : son non affecté ne se dit pas. */
  principalUnknown: boolean;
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

/** « Où j'en suis » pour la période choisie (#473, point 2). */
export function readSituation(ledger: Ledger, period: Period, today: ISODate): Situation {
  const plan = computePlan(ledger, periodReadingDate(period, today), today);
  const principal = alive(ledger.accounts).find((a) => a.kind === 'principal')?.id;
  const enCours = plan.simulated ? computePlan(ledger, today, today) : plan;
  return {
    plan,
    forecast: plan.forecast ?? forecastFromReading(ledger, period, today),
    missing: readAlerts(ledger, { today, from: period.start }, ['missingFlow']),
    principalUnallocated: enCours.totals.principalUnallocated,
    principalUnknown: !!principal && (enCours.unknownBalances ?? []).includes(principal),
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
  /** Le nombre des autres périodes du Bilan où ce compte ou cette tirelire manque encore (#473, point 3, ii). */
  recurs: number;
}

export type RealProposal = ProvisionAtTargetAlert | GoalReachedAlert | PayoutAdjustmentAlert | DeficitCatchUpAlert | CushionCutAlert;

/** Les avertissements du plan qui se lisent sur un solde, et qui quittent le Plan (#473, point 3, v). */
export const BALANCE_WARNING_CODES = ['principalOverdrawn', 'payoutShort', 'settlementBlocked'] as const;
export type BalanceWarningAlert = Extract<PlanWarningAlert, { code: (typeof BALANCE_WARNING_CODES)[number] }>;

const REAL_PROPOSAL_CODES = ['provisionAtTarget', 'goalReached', 'payoutAdjustment', 'deficitCatchUp', 'cushionCut'] as const;

export interface ToAdjust {
  /** i. Les échéances en manque, ou déjà répondues, que le plan signale dans l'une des périodes, une fois chacune. */
  dueDates: DueDateShortfallAlert[];
  /** ii. Les manques des soldes prévus, un par compte ou tirelire, à sa première période ; période par période, comptes puis tirelires. */
  shortfalls: BalanceShortfall[];
  /** Les réserves en attente (#665) : un point chacune, sans geste ni réponse. */
  awaitingReserves: AwaitingReserveAlert[];
  /** iii. Les propositions que le réel fait au budget. */
  proposals: RealProposal[];
  /** iv. Pour la période en cours : son plan, les comptes qui ont un virement tiré du réel, le total net, les écarts entre deux comptes. */
  transfers: { plan: Plan; accounts: PlanTransfer[]; netOut: Cents; leftAside: Id[]; otherGaps: PlacementGap[] };
  /** v. Les avertissements qui se lisent sur un solde, avec leur période. */
  warnings: BalanceWarningAlert[];
  /** Le nombre de points (i à v, et les réserves en attente) ; les séries repérées (vi) et les tirelires proposées (vii) s'y ajoutent à l'écran, qui seul sait lesquelles sont écartées. */
  count: number;
}

/** Un compte a un virement tiré du réel : ce qu'il reste à virer pour une tirelire ou pour les charges du compte, un complément, un règlement, ou un non affecté à rapatrier ou à couvrir. */
export function hasRealTransfer(t: PlanTransfer): boolean {
  return t.orders.length > 0 || (t.charges?.remaining ?? 0) > 0 || t.exceptional > 0 || t.settlement !== 0 || t.surplus !== 0;
}

/** « À ajuster » (#473, point 3), sur la période en cours et les trois suivantes. */
export function readToAdjust(ledger: Ledger, today: ISODate): ToAdjust {
  const periods = bilanPeriods(ledger, today);
  const reading = { today, count: periods.length };
  const dueDates = readAlerts(ledger, reading, ['dueDateShortfall']).filter((a) => a.signaledIn.length > 0);
  // Un même compte ou une même tirelire en manque dans plusieurs périodes ne se propose qu'une fois, à
  // la première, avec le nombre des autres (#473, point 3, ii : pas de proposition intempestive).
  // Une réserve en attente n'est pas en manque : elle a son point à elle (#665, point 4).
  const { reserves } = readReserves(ledger, today, periods);
  const firsts = new Map<string, BalanceShortfall>();
  for (const p of periods) {
    const f = forecastFromReading(ledger, p, today);
    const lus = [
      ...f.accounts.map((a) => ({ kind: 'account' as const, b: a })),
      ...f.tirelires.map((t) => ({ kind: 'tirelire' as const, b: t })),
    ];
    for (const { kind, b } of lus) {
      if (!b.shortfall || (kind === 'tirelire' && reserves.get(b.id)?.awaiting)) continue;
      const key = `${kind}|${b.id}`;
      const first = firsts.get(key);
      if (first) first.recurs++;
      else firsts.set(key, { period: p, kind, id: b.id, name: b.name, amount: b.shortfall.amount, date: b.shortfall.date, recurs: 0 });
    }
  }
  const shortfalls = [...firsts.values()];
  const awaitingReserves = readAlerts(ledger, reading, ['awaitingReserve']);
  const proposals = readAlerts(ledger, reading, REAL_PROPOSAL_CODES);
  const plan = computePlan(ledger, today, today);
  const accounts = plan.transfers.filter(hasRealTransfer);
  const otherGaps = gapsBetweenOtherAccounts(ledger, plan);
  const warnings = readAlerts(ledger, reading, BALANCE_WARNING_CODES);
  const count =
    dueDates.filter((d) => !d.answer).length + shortfalls.length + awaitingReserves.length + proposals.filter((p) => !p.answer).length + accounts.length + otherGaps.length + warnings.length;
  return { dueDates, shortfalls, awaitingReserves, proposals, transfers: { plan, accounts, netOut: principalNetOut(plan), leftAside: principalNetOutLeftAside(ledger, plan), otherGaps }, warnings, count };
}

// ── Les groupes ou l'accueil (#705) ───────────────────────────────────────────────────────────

export interface BilanOpening {
  /** L'écran montre ses trois groupes ; sinon, son accueil. */
  showsGroups: boolean;
  /** Un budget a été commencé : un besoin ou un lissage décidé (`hasBudget`), ou un flux prévu. */
  budgetStarted: boolean;
}

/**
 * Ce que l'écran Bilan ouvre (#705) : ses trois groupes dès qu'il y a un besoin, un lissage décidé, une
 * opération, un flux prévu, ou un point que compte « À ajuster » (#473, point 3). Les séries et les
 * tirelires proposées, que ce compte ajoute à l'écran, supposent déjà une opération.
 */
export function readBilanOpening(ledger: Ledger, today: ISODate): BilanOpening {
  const budgetStarted = hasBudget(ledger) || alive(ledger.plannedFlows).length > 0;
  return { showsGroups: budgetStarted || alive(ledger.operations).length > 0 || readToAdjust(ledger, today).count > 0, budgetStarted };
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
export function adoptSuggestion(ledger: Ledger, r: CategoryReview, asOf: ISODate, id: Id): Adoption | { ok: false; message: string } {
  if (!r.tirelireId) return { ok: false, message: `« ${r.name} » n’est rattachée à aucune tirelire, ou la partage avec une autre catégorie : le Bilan n’y propose pas de cible.` };
  const tirelire = alive(ledger.tirelires).find((t) => t.id === r.tirelireId);
  if (!tirelire) return { ok: false, message: `La tirelire de « ${r.name} » n’existe plus.` };
  if (r.suggestion === undefined) return { ok: false, message: `« ${r.name} » n’a pas de cible suggérée : il faut au moins deux périodes de dépenses terminées, sans historique partiel.` };
  if (r.suggestion === r.target) return { ok: false, message: `La cible suggérée de « ${r.name} » est déjà celle du budget : il n’y a rien à adopter.` };
  const recurring = alive(ledger.needs)
    .filter((n) => n.tirelireId === tirelire.id && n.kind === 'recurring' && needActive(n, asOf))
    .sort((a, b) => needCruise(b) - needCruise(a));
  const need = recurring[0];
  if (!need) return { ok: false, message: `La tirelire « ${tirelire.name} » n’a aucun besoin récurrent en vigueur au ${asOf} : il n’y a rien à réviser.` };
  if (endsBeforeNextPeriod(ledger, need, asOf)) return { ok: false, message: `Le budget de « ${tirelire.name} » s’arrête le ${longDate(need.activeTo!)}, avant la période suivante : corrigez la version qui suit.` };
  const others = recurring.slice(1).reduce((s, n) => s + needCruise(n), 0);
  const interval = need.periodicity ? monthsOf(need.periodicity) : 1;
  const amount = Math.max(0, r.suggestion - others) * interval;
  const { closed, opened } = reviseNeed(ledger, need, asOf, id);
  return { ok: true, need, amount, interval, effectiveFrom: opened.activeFrom!, closed, opened: { ...opened, amount } };
}
