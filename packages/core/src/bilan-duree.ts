/**
 * Le Bilan sur une durée libre (#560, D89) : les périodes qu'elle prend, et ce qui est entré, sorti,
 * mis de côté, repris et resté à classer, par période et sur la durée. La lecture par catégorie sur la
 * même durée est `reviewCategories`. Rien ne s'écrit ici.
 */
import { alive, type Account, type Cents, type Id, type ISODate, type Ledger, type Operation } from './model.js';
import { indexLedger } from './balances.js';
import { lectureDesCalculs } from './paires.js';
import { budgetPeriodContaining, nextPeriod, type Period } from './periods.js';
import { historyStart, lastPeriods, unclassifiedOperations, type ToClassify } from './review.js';

/** Les trois formes d'une durée : un nombre de périodes jusqu'à celle de la date de lecture, tout l'historique, ou de date à date. */
export type Duration = { periods: number } | { all: true } | { from: ISODate; to: ISODate };

/** Les périodes budgétaires consécutives d'une durée, de la plus ancienne à la plus récente ; une durée qui ne se lit pas : `RangeError`, dont le message dit pourquoi. */
export function durationPeriods(ledger: Ledger, asOf: ISODate, duration: Duration): Period[] {
  const startDay = ledger.settings.periodStartDay;
  const current = budgetPeriodContaining(asOf, startDay);
  if ('periods' in duration) {
    if (!Number.isInteger(duration.periods) || duration.periods < 1) throw new RangeError(`Le nombre de périodes est un entier d’au moins 1 : « ${duration.periods} » n’en est pas un.`);
    return lastPeriods(ledger, asOf, duration.periods);
  }
  let first: Period;
  let last: Period;
  if ('all' in duration) {
    const start = historyStart(ledger);
    first = start === undefined || start > current.end ? current : budgetPeriodContaining(start, startDay);
    last = current;
  } else {
    if (duration.from > duration.to) throw new RangeError(`Les deux dates sont dans le mauvais ordre : ${duration.from} est après ${duration.to}.`);
    first = budgetPeriodContaining(duration.from, startDay);
    last = budgetPeriodContaining(duration.to, startDay);
    if (last.start > current.start) throw new RangeError(`La durée ne va pas au-delà de la période de la date de lecture : ${duration.to} est après le ${current.end}.`);
  }
  const out = [first];
  while (out[out.length - 1]!.start < last.start) out.push(nextPeriod(out[out.length - 1]!, startDay));
  return out;
}

/** Ce qui est entré, sorti, mis de côté, repris et resté à classer, sur une période ou sur la durée. Tous les montants sont positifs, sauf le solde. */
export interface Totals {
  income: Cents;
  expense: Cents;
  /** Entrées moins sorties. */
  balance: Cents;
  /** Virements d'un compte qui n'est pas d'accueil vers un compte d'accueil. */
  setAside: Cents;
  /** Virements d'un compte d'accueil vers un compte qui ne l'est pas. */
  takenBack: Cents;
  unclassifiedIncome: ToClassify;
  unclassifiedExpense: ToClassify;
}

export interface PeriodTotals extends Totals {
  key: string;
  label: string;
  /** La période commence avant la première opération connue (D25). */
  partial: boolean;
  /** Elle contient la date de lecture. */
  current: boolean;
}

export interface DurationTotals {
  periods: PeriodTotals[];
  total: Totals & { partialPeriods: number; currentLast: boolean };
}

type Role = 'principal' | 'third' | 'home';

/** Le compte principal, un compte tiers (qui suit un solde à régler), ou, sinon, un compte d'accueil. */
function role(a: Account | undefined): Role {
  if (!a || a.kind === 'principal') return 'principal';
  return a.tracksSettlement ? 'third' : 'home';
}

function emptyTotals(): Totals {
  return { income: 0, expense: 0, balance: 0, setAside: 0, takenBack: 0, unclassifiedIncome: { count: 0, total: 0 }, unclassifiedExpense: { count: 0, total: 0 } };
}

/**
 * Les virements internes de la durée, une fois chacun : le côté débiteur, à sa date ; le côté
 * créditeur seulement quand aucun côté débiteur ne lui est apparié, à la sienne. Un côté repris par
 * une autre opération (D88) reste apparié par elle.
 */
function* transfers(ledger: Ledger, operations: Map<Id, Operation>): Generator<{ date: ISODate; from: Id; to: Id; amount: Cents }> {
  const all = new Map(alive(ledger.operations).map((o) => [o.id, o]));
  const chain = (id: Id | undefined): Id[] => {
    const out: Id[] = [];
    for (let i = id; i && !out.includes(i); i = all.get(i)?.resumedOperationId) out.push(i);
    return out;
  };
  const sides = [...operations.values()].filter((o) => o.transferAccountId && o.amount !== 0);
  const covered = new Set<Id>();
  for (const d of sides) if (d.amount < 0) for (const id of [...chain(d.id), ...chain(d.transferOperationId)]) covered.add(id);
  for (const o of sides) {
    if (o.amount < 0) yield { date: o.date, from: o.accountId, to: o.transferAccountId!, amount: -o.amount };
    else if (![...chain(o.id), ...chain(o.transferOperationId)].some((id) => covered.has(id))) yield { date: o.date, from: o.transferAccountId!, to: o.accountId, amount: o.amount };
  }
}

/**
 * La synthèse de la durée (#560, points 2 à 7), sur les périodes de `durationPeriods`. Une opération
 * compte si elle n'est pas reprise (D88) et datée au plus tard de `asOf`. Les entrées et les sorties se
 * lisent par part, à sa date, hors virement interne, lissage décidé (D88) et renflouement interne (D49).
 */
export function readDurationTotals(ledger: Ledger, periods: Period[], asOf: ISODate): DurationTotals {
  ledger = lectureDesCalculs(ledger);
  const idx = indexLedger(ledger);
  const start = historyStart(ledger);
  const out: PeriodTotals[] = periods.map((p) => ({ key: p.key, label: p.label, partial: start === undefined || p.start < start, current: asOf >= p.start && asOf <= p.end, ...emptyTotals() }));
  const at = (date: ISODate) => periods.findIndex((p) => date >= p.start && date <= p.end);

  for (const op of idx.operationsById.values()) {
    if (op.date > asOf || op.transferAccountId || idx.smoothingOperations.has(op.id)) continue;
    for (const line of idx.linesByOperation.get(op.id) ?? []) {
      const t = out[at(line.date)];
      if (!t || line.replenishment === 'internal') continue;
      if (line.amount > 0) t.income += line.amount;
      else t.expense -= line.amount;
    }
  }

  const accounts = new Map(ledger.accounts.map((a) => [a.id, a]));
  for (const v of transfers(ledger, idx.operationsById)) {
    const t = out[at(v.date)];
    if (!t || v.date > asOf) continue;
    const from = role(accounts.get(v.from));
    const to = role(accounts.get(v.to));
    if (from === 'third' || to === 'third') continue;
    if (to === 'home' && from !== 'home') t.setAside += v.amount;
    else if (from === 'home' && to !== 'home') t.takenBack += v.amount;
  }

  for (const [i, p] of periods.entries()) {
    const t = out[i]!;
    t.balance = t.income - t.expense;
    for (const [sign, unclassified] of [[1, t.unclassifiedIncome], [-1, t.unclassifiedExpense]] as const) {
      for (const x of unclassifiedOperations(idx, [p], sign, asOf)) {
        unclassified.count++;
        unclassified.total += sign * x.amount;
      }
    }
  }

  const total = { ...emptyTotals(), partialPeriods: out.filter((t) => t.partial).length, currentLast: out.at(-1)?.current ?? false };
  for (const t of out) {
    for (const k of ['income', 'expense', 'balance', 'setAside', 'takenBack'] as const) total[k] += t[k];
    for (const k of ['unclassifiedIncome', 'unclassifiedExpense'] as const) {
      total[k].count += t[k].count;
      total[k].total += t[k].total;
    }
  }
  return { periods: out, total };
}
