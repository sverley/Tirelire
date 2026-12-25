/**
 * Les écarts de placement d'une tirelire qui a un paiement à venir (D20, D52, #590) : ils se lisent
 * comme si ce paiement était fait, pour que l'argent revienne avant l'échéance, et non après coup.
 *
 * Un paiement à venir est la part qu'une opération prévue de sortie, hors virement interne, prend sur
 * une tirelire, sur le compte qui paie ; il compte tant que l'opération prévue compte (D12, D88,
 * `withPlannedOperations`). La saisie à une date future qui corrige une opération prévue tient sa place.
 * Rien ne s'écrit (I10), et aucun retour n'est supposé fait. Interne au cœur : le plan (`computePlan`)
 * et le Bilan (`ecran-bilan.ts`) en montrent la lecture.
 */
import { actionAllocation } from './automations.js';
import {
  closedAccountIds,
  indexLedger,
  placementGaps,
  placementGapsAt,
  withoutGap,
  tirelireComponents,
  type ComponentEffect,
  type LedgerIndex,
} from './balances.js';
import { isPlannedOperation, withPlannedOperations } from './forecast.js';
import { hasKnownBalance, tracksOperations } from './matching.js';
import { alive, type Cents, type Id, type ISODate, type Ledger, type Tirelire } from './model.js';
import { nextPeriod, type Period } from './periods.js';
import type { PlacementGap } from './plan.js';

/** Un paiement à venir d'une tirelire : le compte qui paie, et le jour. */
interface UpcomingPayment {
  accountId: Id;
  date: ISODate;
}

/** Les paiements à venir lus pour une période, et le grand livre prévu où les positions se lisent. */
export interface PaymentsReading {
  /** L'index du grand livre prévu, jusqu'à la fin de la période suivante. */
  idx: LedgerIndex;
  period: Period;
  /** Le premier jour que la lecture regarde : la date de lecture, ou le début d'une période à venir. */
  from: ISODate;
  today: ISODate;
  /** La fin de la période suivante. */
  nextEnd: ISODate;
  tracked: (accountId: Id) => boolean;
  /** Un compte au solde inconnu, ou clos : aucun retour ne s'y propose. */
  unknown: (accountId: Id) => boolean;
  /** Par tirelire, sur les seuls comptes au solde connu : ceux de la période, et ceux de la suivante. */
  current: Map<Id, UpcomingPayment[]>;
  next: Map<Id, UpcomingPayment[]>;
}

/** Apparie ce qui est de trop sur un compte et ce qui manque sur un autre (D38), le plus grand d'abord. */
export function pairGaps(e: Tirelire, excess: ComponentEffect[], threshold: Cents): PlacementGap[] {
  const surplus = excess.filter((g) => g.amount > 0).sort((a, b) => b.amount - a.amount);
  const missing = excess.filter((g) => g.amount < 0).sort((a, b) => a.amount - b.amount).map((g) => ({ ...g }));
  const gaps: PlacementGap[] = [];
  let mi = 0;
  for (const from of surplus) {
    let left = from.amount;
    while (left > 0 && mi < missing.length) {
      const to = missing[mi]!;
      const amount = Math.min(left, -to.amount);
      gaps.push({ tirelireId: e.id, tirelireName: e.name, fromAccountId: from.accountId, toAccountId: to.accountId, amount, status: amount >= threshold ? 'todo' : 'watch' });
      left -= amount;
      to.amount += amount;
      if (to.amount === 0) mi++;
    }
  }
  return gaps;
}

/**
 * Les paiements à venir de la période `period`, lue depuis `from` : ceux qui y tombent et, dans la
 * période où l'on lit, ceux d'avant qu'un compte suivi attend encore. Ceux de la période suivante ne se
 * lisent que pour la période où l'on lit. Rien si aucune tirelire n'en a, ou si le solde du compte
 * principal est inconnu (#535).
 */
export function readUpcomingPayments(ledger: Ledger, period: Period, from: ISODate, today: ISODate): PaymentsReading | undefined {
  const accounts = new Map(alive(ledger.accounts).map((a) => [a.id, a]));
  const principal = [...accounts.values()].find((a) => a.kind === 'principal');
  if (!principal || !hasKnownBalance(ledger, principal)) return undefined;
  const categories = new Map(alive(ledger.categories).map((c) => [c.id, c]));
  const pays = alive(ledger.plannedFlows).some((f) => f.kind !== 'transfer' && f.amount < 0 && (actionAllocation(f.action, categories) ?? []).some((p) => p.tirelireId));
  if (!pays) return undefined;

  const reading = period.start <= today;
  const nextEnd = reading ? nextPeriod(period, ledger.settings.periodStartDay).end : period.end;
  // Un ordre enregistré vers ou depuis un compte clos ne se suppose pas exécuté : la position prévue ne le compte pas (#12).
  const closed = closedAccountIds(ledger, from);
  const read = closed.size ? { ...ledger, plannedFlows: ledger.plannedFlows.filter((f) => f.kind !== 'transfer' || ![f.accountId, f.counterpartAccountId].some((id) => id && closed.has(id))) } : ledger;
  const idx = indexLedger(withPlannedOperations(read, today, nextEnd).ledger, from);
  const memo = <T>(f: (id: Id) => T) => {
    const lus = new Map<Id, T>();
    return (id: Id): T => {
      if (!lus.has(id)) lus.set(id, f(id));
      return lus.get(id)!;
    };
  };
  const tracked = memo((id) => tracksOperations(ledger, id));
  const unknown = memo((id) => closed.has(id) || !accounts.has(id) || !hasKnownBalance(ledger, accounts.get(id)!));
  const current = new Map<Id, UpcomingPayment[]>();
  const next = new Map<Id, UpcomingPayment[]>();
  for (const e of idx.tireliresById.values()) {
    for (const { operation: op, date, effect } of idx.entriesByTirelire.get(e.id) ?? []) {
      if (op.amount >= 0 || op.transferAccountId || effect >= 0 || date < e.openingDate || date > nextEnd || unknown(op.accountId)) continue;
      const planned = isPlannedOperation(op);
      if (!planned && !(op.origin === 'manual' && op.plannedFlowId && op.plannedDate && date > today)) continue;
      if (date < period.start && !(reading && planned && tracked(op.accountId))) continue;
      const list = date > period.end ? next : current;
      list.set(e.id, [...(list.get(e.id) ?? []), { accountId: op.accountId, date }]);
    }
  }
  return current.size || next.size ? { idx, period, from, today, nextEnd, tracked, unknown, current, next } : undefined;
}

/** Les écarts d'une tirelire, ses paiements à venir compris, et les ordres permanents que cette lecture a comptés. */
export interface GapsWithPayments {
  gaps: PlacementGap[];
  /** Par compte d'accueil, la part de la tirelire dans les ordres enregistrés qui doivent encore passer. */
  orders: Map<Id, Cents>;
}

/**
 * Les écarts de placement de `e` compte tenu de ses paiements à venir, ou rien si elle n'en a pas : ils
 * se lisent alors comme toujours. `real` est l'index du réel, lu au premier jour de la lecture.
 *
 * - Un paiement dans la période : la position est la position prévue du jour où la tirelire tient le
 *   moins sur le compte qui paie (le dernier de ces jours) ; à plusieurs comptes qui paient, sur leur somme.
 *   Ce qui revient à un compte qui paie porte sa date limite : le jour du premier paiement que la
 *   tirelire n'y couvre pas.
 * - Un paiement dans la période suivante : ce que le compte qui paie tient ne se propose ailleurs que
 *   pour ce qui dépasse ces paiements, s'il y suffit.
 * - Jamais plus, d'un compte, que ce que la tirelire y tient : à la première date limite, sinon au premier jour de la lecture.
 */
export function gapsWithPayments(e: Tirelire, lu: PaymentsReading, real: LedgerIndex, threshold: Cents): GapsWithPayments | undefined {
  const { idx, from, period } = lu;
  const now = lu.current.get(e.id) ?? [];
  const later = lu.next.get(e.id) ?? [];
  if (now.length === 0 && later.length === 0) return undefined;
  const at = (day: ISODate) => tirelireComponents(e, idx, day);
  const limits = new Map<Id, ISODate>();
  const orders = new Map<Id, Cents>();
  let excess: ComponentEffect[];
  if (now.length > 0) {
    const payers = new Set(now.map((p) => p.accountId));
    const first = e.openingDate > from ? e.openingDate : from;
    const entries = idx.entriesByTirelire.get(e.id) ?? [];
    let day = first;
    let least = Infinity;
    for (const d of new Set([first, ...entries.map((x) => x.date).filter((d) => d > first && d <= period.end)])) {
      const held = at(d);
      const sum = [...payers].reduce((s, id) => s + (held.get(id) ?? 0), 0);
      if (sum <= least) [day, least] = [d, sum];
    }
    for (const { accountId, date } of now) if (!limits.has(accountId) && (at(date > first ? date : first).get(accountId) ?? 0) < 0) limits.set(accountId, date);
    const limit = [...limits.values()].sort()[0] ?? first;
    const held = at(limit > first ? limit : first);
    excess = placementGapsAt(e, at(day), idx).map((g) => (g.amount > 0 ? { ...g, amount: Math.min(g.amount, Math.max(0, held.get(g.accountId) ?? 0)) } : g));
    // Ce qui reste à virer compte aussi les ordres que cette position a comptés avant qu'ils passent.
    for (const { operation: op, date, effects } of entries) {
      if (!isPlannedOperation(op) || !op.transferAccountId || date > day || !(date > lu.today || lu.tracked(op.accountId))) continue;
      if (!effects.some((x) => x.accountId === idx.principal?.id && x.amount < 0)) continue;
      for (const x of effects) if (x.amount > 0) orders.set(x.accountId, (orders.get(x.accountId) ?? 0) + x.amount);
    }
  } else excess = placementGaps(e, real, from);
  // Avec un compte tiers hors du placement, le règlement couvre tout (D04, #701) ; avec un compte clos, rien ne se vire (#12).
  excess = excess.filter((g) => !withoutGap(e, g.accountId, idx));
  if (later.length > 0) {
    const end = at(lu.nextEnd);
    const payers = new Set(later.map((p) => p.accountId));
    excess = excess.map((g) => (g.amount > 0 && payers.has(g.accountId) && (end.get(g.accountId) ?? 0) >= 0 ? { ...g, amount: Math.min(g.amount, end.get(g.accountId) ?? 0) } : g));
  }
  const gaps = pairGaps(e, excess, threshold).map((g) => {
    const before = limits.get(g.toAccountId);
    return before ? { ...g, before, ...(before < lu.today ? { late: true as const } : {}) } : g;
  });
  // Rien de neuf entre des comptes dont l'un a un solde inconnu (#535) : tout se lit alors comme sans paiement.
  const returns = gaps.filter((g) => g.before);
  if (returns.length > 0 && returns.every((g) => lu.unknown(g.fromAccountId) || lu.unknown(g.toAccountId))) return undefined;
  return { gaps, orders };
}

/**
 * Les virements qu'appellent les paiements d'une période à venir (#590, point 8), sur sa position
 * prévue, sans rien supposer fait : chacun avec sa date limite.
 */
export function returnsForPeriod(ledger: Ledger, period: Period, today: ISODate): PlacementGap[] {
  const lu = readUpcomingPayments(ledger, period, period.start, today);
  if (!lu) return [];
  const threshold = ledger.settings.transferThreshold ?? 0;
  return [...lu.idx.tireliresById.values()]
    .flatMap((e) => (lu.current.has(e.id) ? (gapsWithPayments(e, lu, lu.idx, threshold)?.gaps ?? []) : []))
    .filter((g) => g.before && !lu.unknown(g.fromAccountId) && !lu.unknown(g.toAccountId));
}
