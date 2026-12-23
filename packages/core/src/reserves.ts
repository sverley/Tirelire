/**
 * La réserve en attente (D48, D96, #665) : une réserve qui verse au budget avance l'argent de la prime
 * ou de la saison qu'elle attend. Son solde prévu (D88) passe sous zéro, puis l'arrivée tracée l'y
 * ramène : elle tient, et le suivi le dit une fois, sans proposer de défaire un budget qui tient.
 *
 * Une seule règle (principe 13), que lisent le plan (`payoutShort`), les propositions, les alertes et
 * « À ajuster ». Seul le solde prévu décide : opérations enregistrées, saisies à venir, opérations
 * prévues ; une prime « attendue, non reçue » n'y compte plus (D12). Rien ne s'écrit (I10).
 */
import type { Cents, Id, ISODate, Ledger, Need, Tirelire } from './model.js';
import { alive, needActive, openingTotal } from './model.js';
import { indexLedger, needCruise, type LedgerIndex } from './balances.js';
import { budgetPeriodContaining, nextPeriod, type Period } from './periods.js';
import { addMonths, addUnits, maxDate } from './dates.js';
import { isPlannedOperation, tirelirePath, withPlannedOperations, type DayBalance } from './forecast.js';
import { seasonForecast, seasonMonthsLabel, seasonReceipts, seasonRef, seasonRemaining, seasonalIncome, type SeasonRef } from './saison.js';

/** Les périodes que le Bilan lit (#473, points 2 et 3) : la période en cours et les trois suivantes. */
export const BILAN_PERIODS = 4;

/** Les périodes du Bilan, la première contenant la date de lecture. */
export function bilanPeriods(ledger: Ledger, today: ISODate): Period[] {
  const startDay = ledger.settings.periodStartDay;
  const out = [budgetPeriodContaining(today, startDay)];
  while (out.length < BILAN_PERIODS) out.push(nextPeriod(out.at(-1)!, startDay));
  return out;
}

/** Un passage sous zéro : une suite de jours où le solde prévu de la tirelire est négatif. */
export interface ReservePassage {
  /** Son premier jour ; la date de lecture pour celui qui est en cours. */
  start: ISODate;
  /** Le point le plus bas, négatif, et sa première date. */
  lowest: { date: ISODate; amount: Cents };
  /** Le jour où il finit, avec ce qui entre ce jour-là dans la tirelire ; absent s'il ne finit pas dans ce qui est lu. */
  arrival?: { date: ISODate; amount: Cents };
}

/** Les passages sous zéro d'un solde prévu, dans l'ordre. */
export function passagesBelowZero(path: readonly DayBalance[]): ReservePassage[] {
  const out: ReservePassage[] = [];
  let enCours: ReservePassage | undefined;
  for (const { date, amount, received } of path) {
    if (amount >= 0) {
      if (enCours) enCours.arrival = { date, amount: received };
      enCours = undefined;
    } else if (!enCours) out.push((enCours = { start: date, lowest: { date, amount } }));
    else if (amount < enCours.lowest.amount) enCours.lowest = { date, amount };
  }
  return out;
}

/** La fin du cycle qui commence à `from` : douze mois, ou le plus long rythme de ces versements s'il est plus long. */
export function reserveCycleEnd(payouts: readonly Need[], from: ISODate): ISODate {
  return payouts.reduce((m, n) => (n.periodicity ? maxDate(m, addUnits(from, n.periodicity.interval, n.periodicity.unit)) : m), addMonths(from, 12));
}

/**
 * Ce que disent les passages d'une réserve : elle ne passe pas sous zéro dans le cycle qui suit la date
 * de lecture (`above`) ; elle est en attente (`awaiting`), chacun de ceux qui y commencent revenant à zéro
 * ou au-dessus dans le cycle qui suit son début ; ou elle ne tiendra pas (`short`).
 */
export function reserveOutlook(passages: readonly ReservePassage[], payouts: readonly Need[], today: ISODate): 'above' | 'awaiting' | 'short' {
  const fin = reserveCycleEnd(payouts, today);
  const duCycle = passages.filter((p) => p.start <= fin);
  if (duCycle.length === 0) return 'above';
  return duCycle.every((p) => p.arrival && p.arrival.date <= reserveCycleEnd(payouts, p.start)) ? 'awaiting' : 'short';
}

/** Une réserve : une tirelire dont un versement de part non nulle est en vigueur dans l'une des périodes lues. */
export interface Reserve {
  tirelire: Tirelire;
  /** Ces versements. */
  payouts: Need[];
  passages: ReservePassage[];
  awaiting: boolean;
}

export interface ReserveReading {
  reserves: Map<Id, Reserve>;
  /** Le grand livre prévu, indexé, jusqu'au bout de ce que la règle lit ; absent sans réserve. */
  idx?: LedgerIndex;
}

/** Les réserves des périodes lues, et celles qui sont en attente à la date de lecture. */
export function readReserves(ledger: Ledger, today: ISODate, periods: readonly Period[]): ReserveReading {
  const parTirelire = new Map<Id, Need[]>();
  for (const n of alive(ledger.needs))
    if (n.kind === 'payout' && needCruise(n) > 0 && periods.some((p) => needActive(n, p.start))) parTirelire.set(n.tirelireId, [...(parTirelire.get(n.tirelireId) ?? []), n]);
  const reserves = new Map<Id, Reserve>();
  if (parTirelire.size === 0) return { reserves };
  // Un passage commence au plus tard à la fin du premier cycle, ou des périodes lues, et a un cycle pour finir.
  const dernier = periods.reduce((m, p) => maxDate(m, p.end), today);
  const jusqua = (payouts: Need[]) => reserveCycleEnd(payouts, maxDate(reserveCycleEnd(payouts, today), dernier));
  const fin = [...parTirelire.values()].reduce((m, ns) => maxDate(m, jusqua(ns)), today);
  const idx = indexLedger(withPlannedOperations(ledger, today, fin).ledger);
  for (const [id, payouts] of parTirelire) {
    const tirelire = idx.tireliresById.get(id);
    if (!tirelire) continue;
    const passages = passagesBelowZero(tirelirePath(tirelire, idx, today, jusqua(payouts)));
    reserves.set(id, { tirelire, payouts, passages, awaiting: reserveOutlook(passages, payouts, today) === 'awaiting' });
  }
  return { reserves, idx };
}

/** Ce que le point unique dit d'une réserve en attente (#665, points 1, 2 et 11). */
export interface AwaitingReserve {
  tirelireId: Id;
  tirelireName: string;
  /** La part qu'elle avance par période : celle des versements en vigueur au point le plus bas. */
  part: Cents;
  /** Ce qu'elle avancera au plus, en positif. */
  advance: Cents;
  /** La date de cette avance la plus haute. */
  advanceDate: ISODate;
  /** Le jour où le passage finit, et ce qui entre ce jour-là dans la tirelire. */
  arrival: { date: ISODate; amount: Cents };
  /** L'arrivée est une part d'une saison (#626, point 6) : la saison, ses mois en toutes lettres, et ce qui en reste à recevoir. Aucun versement n'a de date. */
  season?: SeasonRef & { flowId: Id; months: string; remaining: Cents };
  /** Elle n'a rien reçu depuis son ouverture : on peut indiquer ce qui est « Déjà de côté ». */
  canSetAside: boolean;
}

/** Les réserves en attente dont un passage sous zéro touche une des périodes lues : le premier, une fois par réserve. */
export function awaitingReserves(ledger: Ledger, lues: ReserveReading, today: ISODate, periods: readonly Period[]): AwaitingReserve[] {
  const out: AwaitingReserve[] = [];
  for (const { tirelire: e, payouts, passages, awaiting } of lues.reserves.values()) {
    if (!awaiting) continue;
    const passage = passages.find((x) => periods.some((p) => x.start <= p.end && (!x.arrival || x.arrival.date > p.start)));
    if (!passage?.arrival) continue;
    const partLe = (date: ISODate) => payouts.filter((n) => needActive(n, date)).reduce((s, n) => s + needCruise(n), 0);
    const part =
      partLe(budgetPeriodContaining(passage.lowest.date, lues.idx!.startDay).start) || periods.reduce((s, p) => partLe(p.start) || s, 0);
    const aRecu = (lues.idx!.entriesByTirelire.get(e.id) ?? []).some((x) => x.effect > 0 && x.date >= e.openingDate && x.date <= today && !isPlannedOperation(x.operation));
    const saison = awaitedSeason(ledger, e, passage.arrival.date, today);
    out.push({
      tirelireId: e.id,
      tirelireName: e.name,
      part,
      advance: -passage.lowest.amount,
      advanceDate: passage.lowest.date,
      arrival: passage.arrival,
      ...(saison ? { season: saison } : {}),
      canSetAside: openingTotal(e) === 0 && !aRecu,
    });
  }
  return out;
}

/**
 * La saison qu'une réserve attend, quand une de ses parts, ou un versement saisi à l'avance, la ramène à zéro ce
 * jour-là : ce qui en reste à recevoir en entier. Une saison dont il ne reste rien à recevoir n'est plus attendue.
 */
function awaitedSeason(ledger: Ledger, reserve: Tirelire, date: ISODate, today: ISODate): AwaitingReserve['season'] {
  for (const f of alive(ledger.plannedFlows)) {
    const s = seasonalIncome(ledger, f);
    if (s?.reserve.id !== reserve.id) continue;
    const receipts = seasonReceipts(ledger, s);
    const season =
      seasonForecast(ledger, s, date, date, today).find((p) => p.date === date)?.season ?? receipts.find((r) => r.operation.date === date && date > today)?.season;
    const remaining = season ? seasonRemaining(ledger, s, season, today, receipts) : 0;
    if (season && remaining > 0) return { flowId: f.id, ...seasonRef(season), months: seasonMonthsLabel(f.periodicity.months!), remaining };
  }
  return undefined;
}
