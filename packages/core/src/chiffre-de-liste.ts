/**
 * Le chiffre d'une liste (D110) : le nombre de ses lignes et leur total, montrés d'abord ; longue, elle se replie
 * dessous. Le seuil et la règle du total sont ici, et ici seulement, pour tout écran qui montre une liste.
 */
import type { Cents } from './model.js';

/** Au-delà de ce nombre de lignes, une liste est longue. */
export const LONG_LIST = 5;

/**
 * Le total de lignes d'un même sens, sans signe quand « of » nomme ce sens : `income`, `expense`, ce qui entre et ce
 * qui sort ; `setAside`, `takenBack`, ce qui est mis de côté et repris ; `averagePerPeriod`, des dépenses par période,
 * en moyenne, et `refundedPerPeriod`, des moyennes où les remboursements dépassent les dépenses.
 */
export interface ListTotal {
  of?: 'income' | 'expense' | 'setAside' | 'takenBack' | 'averagePerPeriod' | 'refundedPerPeriod';
  amount: Cents;
}

export interface ListFigure {
  /** Ce que le chiffre compte. */
  count: number;
  /** Les lignes de la liste : `count`, et celles qui ne se comptent pas — à surveiller, ou comprises dans une autre. */
  lines: number;
  /** La liste est longue : elle se replie sous son chiffre. */
  long: boolean;
  /** Un total, ou un par sens quand les lignes sont de sens opposés, jamais leur différence ; vide quand aucune ligne n'a de montant. */
  totals: ListTotal[];
  /** Les lignes comptées qui n'ont pas de montant, s'il y en a à côté d'autres. */
  withoutAmount?: number;
  /** Les lignes seulement à surveiller, comptées à part et sans total. */
  watch?: number;
}

const sum = (amounts: readonly Cents[]): Cents => amounts.reduce((s, x) => s + x, 0);

/** Le chiffre de `count` lignes et de leurs totaux. */
export function listFigure(count: number, totals: ListTotal[] = [], more: { lines?: number; withoutAmount?: number; watch?: number } = {}): ListFigure {
  const lines = more.lines ?? count;
  return { count, lines, long: lines > LONG_LIST, totals, ...(more.withoutAmount ? { withoutAmount: more.withoutAmount } : {}), ...(more.watch ? { watch: more.watch } : {}) };
}

/** Le total de montants d'un même sens, un par ligne ; une ligne sans montant (`null`) se compte à part. */
export function figureOfAmounts(amounts: ReadonlyArray<Cents | null>): ListFigure {
  const known = amounts.filter((x) => x !== null);
  return listFigure(amounts.length, known.length ? [{ amount: sum(known) }] : [], { withoutAmount: known.length ? amounts.length - known.length : 0 });
}

/** Le chiffre des objectifs : leur nombre et le total de leurs montants ; un objectif sans montant se compte à part. */
export const goalsFigure = (goals: ReadonlyArray<{ target: Cents | null }>): ListFigure => figureOfAmounts(goals.map((g) => g.target));

/** Les totaux de deux sens opposés, chacun nommé ; celui qui est nul ne se dit pas, sauf si tous deux le sont. */
export function twoWayTotals(first: Required<ListTotal>, second: Required<ListTotal>): ListTotal[] {
  const kept = [first, second].filter((t) => t.amount !== 0);
  return kept.length ? kept : [first];
}

/** Les totaux de montants signés : les positifs sous `up`, les négatifs, sans leur signe, sous `down`. */
export function signedTotals(amounts: readonly Cents[], up: NonNullable<ListTotal['of']>, down: NonNullable<ListTotal['of']>): ListTotal[] {
  return twoWayTotals({ of: up, amount: sum(amounts.filter((x) => x > 0)) }, { of: down, amount: -sum(amounts.filter((x) => x < 0)) || 0 });
}
