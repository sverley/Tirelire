/**
 * Ce qui a été viré en avance pour une tirelire (glossaire, « Avance » ; D20, #845). Interne au cœur : le plan
 * (`computePlan`) en montre la lecture, et la proposition de corriger un placement l'écarte (D96, #574).
 *
 * L'avance se lit sur les virements, pas sur l'écart : l'écart est le même quand une dépense a été payée du compte
 * principal, qui est, elle, à ramener. Rien ne s'écrit (I10).
 */
import { componentsBeforeDotation, needCruise, placementGapsAt, placementShares, tirelireComponents, tirelireTimeline, type LedgerIndex } from './balances.js';
import type { Cents, Id, ISODate, Tirelire } from './model.js';
import { budgetPeriodContaining, nextPeriod } from './periods.js';

/** Une dotation à venir ira-t-elle encore sur ce compte ? Sinon, rien ne rattrapera ce qui y est de trop : c'est à ramener. */
function awaitsAllotment(e: Tirelire, idx: LedgerIndex, accountId: Id, asOf: ISODate): boolean {
  const next = nextPeriod(budgetPeriodContaining(asOf, idx.startDay), idx.startDay).start;
  const cruise = (idx.needsByTirelire.get(e.id) ?? []).reduce((s, n) => (n.kind === 'payout' || (n.activeTo && n.activeTo < next) ? s : s + needCruise(n)), 0);
  if (cruise <= 0) return false;
  const balance = [...tirelireComponents(e, idx, asOf).values()].reduce((s, v) => s + v, 0);
  return (placementShares(e, balance, cruise, idx.principal!.id, idx).get(accountId) ?? 0) > 0;
}

/**
 * L'avance de `e` sur `accountId` à `asOf` : ce que des virements du compte principal y ont apporté de plus que ce
 * qu'elle avait à y mettre au jour de chacun, moins ce que ses dotations suivantes en ont rattrapé. Ce qu'un
 * retour reprend se prend d'abord sur ce qui n'est pas une avance. La part d'un lissage décidé compte avec la dotation. `allotted` : la dernière dotation comptée ;
 * sans elle, celles jusqu'à `asOf`.
 *
 * Le placement est celui d'aujourd'hui, le seul enregistré. Dans une journée, la dotation compte d'abord, puis les
 * virements vers le compte, puis les autres, puis les dépenses.
 */
export function transferAdvance(e: Tirelire, idx: LedgerIndex, accountId: Id, asOf: ISODate, allotted: ISODate = asOf): Cents {
  const principal = idx.principal?.id;
  if (!principal || principal === accountId || !awaitsAllotment(e, idx, accountId, asOf)) return 0;
  const brought = (effects: Array<{ accountId: Id; amount: Cents }>) => (effects.some((x) => x.accountId === principal && x.amount < 0) ? (effects.find((x) => x.accountId === accountId && x.amount > 0)?.amount ?? 0) : 0);
  const transfers = (idx.entriesByTirelire.get(e.id) ?? []).filter((x) => x.operation.transferAccountId && x.date >= e.openingDate && x.date <= asOf && x.effects.some((y) => y.accountId === accountId));
  const first = transfers.find((x) => brought(x.effects) > 0);
  if (!first) return 0;
  /** Ce qui est de trop sur le compte à cette position ; négatif, ce qui y manque. */
  const excess = (position: Map<Id, Cents>) => placementGapsAt(e, position, idx).find((g) => g.accountId === accountId)?.amount ?? 0;
  const allotments = new Map(tirelireTimeline(e, idx, asOf).flatMap((s) => (s.dotation + s.smoothing > 0 && s.period.start > first.date && s.period.start <= allotted ? [[s.period.start, { period: s.period, amount: s.dotation + s.smoothing }] as const] : [])));
  let advance = 0;
  for (const day of [...new Set([...allotments.keys(), ...transfers.map((x) => x.date)])].sort()) {
    const allotment = allotments.get(day);
    if (allotment) {
      const before = componentsBeforeDotation(e, idx, allotment.period)!;
      const after = new Map(before).set(principal, (before.get(principal) ?? 0) + allotment.amount);
      advance = Math.max(0, Math.min(advance - Math.max(0, excess(before) - excess(after)), excess(after)));
    }
    if (day < first.date) continue;
    const ofDay = transfers.filter((x) => x.date === day);
    if (!ofDay.length) continue;
    const position = tirelireComponents(e, idx, day);
    const add = (effects: Array<{ accountId: Id; amount: Cents }>, sign: 1 | -1) => {
      for (const x of effects) position.set(x.accountId, (position.get(x.accountId) ?? 0) + sign * x.amount);
    };
    for (const x of idx.entriesByTirelire.get(e.id) ?? []) if (x.date === day && (x.operation.transferAccountId || (x.effect < 0 && !idx.smoothingOperations.has(x.operation.id)))) add(x.effects, -1);
    for (const x of [...ofDay].sort((a, b) => Number(brought(b.effects) > 0) - Number(brought(a.effects) > 0))) {
      const amount = brought(x.effects);
      const before = excess(position);
      add(x.effects, 1);
      if (amount > 0) advance = Math.min(advance, Math.max(0, before)) + Math.max(0, amount + Math.min(0, before));
      else advance = Math.min(advance, Math.max(0, excess(position)));
    }
  }
  return advance;
}
