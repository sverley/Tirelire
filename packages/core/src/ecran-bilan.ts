/**
 * Ce que l'écran Bilan lit dans ses groupes « Où j'en suis » et « À ajuster » (#473, D96) : le suivi
 * que le Plan montrait, rassemblé par période, sur les fonctions que le Plan appelait pour le montrer
 * (D89, principe 13). Aucun calcul du plan, des alertes, des propositions ni du solde prévu n'est
 * repris ici : chaque valeur vient de `computePlan`, `computeForecast` ou `readAlerts`, et ces
 * fonctions ne font que les choisir et les ranger.
 *
 * Rien ne s'écrit ici (I10).
 */
import { readAlerts, readPeriods, type DueDateShortfallAlert, type MissingFlowAlert, type PlanWarningAlert, type ProvisionAtTargetAlert, type GoalReachedAlert, type PayoutAdjustmentAlert, type DeficitCatchUpAlert, type CushionCutAlert } from './alertes.js';
import { computeForecast, type Forecast } from './forecast.js';
import { alive, type Cents, type Id, type ISODate, type Ledger } from './model.js';
import type { Period } from './periods.js';
import { computePlan, gapsBetweenOtherAccounts, periodReadingDate, principalNetOut, principalNetOutLeftAside, type PlacementGap, type Plan, type PlanTransfer } from './plan.js';

/** Les périodes que le Bilan lit (#473, points 2 et 3) : la période en cours et les trois suivantes. */
export const BILAN_PERIODS = 4;

/** Les périodes du Bilan, la première contenant la date de lecture. */
export function bilanPeriods(ledger: Ledger, today: ISODate): Period[] {
  return readPeriods(ledger, { today, count: BILAN_PERIODS });
}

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
  /** iii. Les propositions que le réel fait au budget. */
  proposals: RealProposal[];
  /** iv. Pour la période en cours : son plan, les comptes qui ont un virement tiré du réel, le total net, les écarts entre deux comptes. */
  transfers: { plan: Plan; accounts: PlanTransfer[]; netOut: Cents; leftAside: Id[]; otherGaps: PlacementGap[] };
  /** v. Les avertissements qui se lisent sur un solde, avec leur période. */
  warnings: BalanceWarningAlert[];
  /** Le nombre de points (i à v) ; les séries repérées (vi) s'y ajoutent à l'écran, qui seul sait lesquelles sont écartées. */
  count: number;
}

/** Un compte a un virement tiré du réel : ce qu'il reste à virer pour une tirelire, un complément, un règlement, ou un non affecté à rapatrier ou à couvrir. */
export function hasRealTransfer(t: PlanTransfer): boolean {
  return t.orders.length > 0 || t.exceptional > 0 || t.settlement !== 0 || t.surplus !== 0;
}

/** « À ajuster » (#473, point 3), sur la période en cours et les trois suivantes. */
export function readToAdjust(ledger: Ledger, today: ISODate): ToAdjust {
  const periods = bilanPeriods(ledger, today);
  const reading = { today, count: periods.length };
  const dueDates = readAlerts(ledger, reading, ['dueDateShortfall']).filter((a) => a.signaledIn.length > 0);
  // Un même compte ou une même tirelire en manque dans plusieurs périodes ne se propose qu'une fois, à
  // la première, avec le nombre des autres (#473, point 3, ii : pas de proposition intempestive).
  const firsts = new Map<string, BalanceShortfall>();
  for (const p of periods) {
    const f = forecastFromReading(ledger, p, today);
    const lus = [
      ...f.accounts.map((a) => ({ kind: 'account' as const, b: a })),
      ...f.tirelires.map((t) => ({ kind: 'tirelire' as const, b: t })),
    ];
    for (const { kind, b } of lus) {
      if (!b.shortfall) continue;
      const key = `${kind}|${b.id}`;
      const first = firsts.get(key);
      if (first) first.recurs++;
      else firsts.set(key, { period: p, kind, id: b.id, name: b.name, amount: b.shortfall.amount, date: b.shortfall.date, recurs: 0 });
    }
  }
  const shortfalls = [...firsts.values()];
  const proposals = readAlerts(ledger, reading, REAL_PROPOSAL_CODES);
  const plan = computePlan(ledger, today, today);
  const accounts = plan.transfers.filter(hasRealTransfer);
  const otherGaps = gapsBetweenOtherAccounts(ledger, plan);
  const warnings = readAlerts(ledger, reading, BALANCE_WARNING_CODES);
  const count =
    dueDates.filter((d) => !d.answer).length + shortfalls.length + proposals.filter((p) => !p.answer).length + accounts.length + otherGaps.length + warnings.length;
  return { dueDates, shortfalls, proposals, transfers: { plan, accounts, netOut: principalNetOut(plan), leftAside: principalNetOutLeftAside(ledger, plan), otherGaps }, warnings, count };
}

