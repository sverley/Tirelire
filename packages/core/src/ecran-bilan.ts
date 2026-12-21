/**
 * L'écran Bilan (#530) : ce qu'il calculait encore lui-même passe au cœur (D89), pour que la ligne de
 * commande en prenne le même calcul (principe 13). L'écran n'y ajoute que l'affichage : les textes, les
 * montants et les dates mis en forme, les blocs dépliés, le nombre de périodes choisi.
 */
import type { Cents, Id, ISODate, Ledger, Need } from './model.js';
import { alive, monthsOf, needActive } from './model.js';
import { needCruise } from './balances.js';
import { addMonths } from './dates.js';
import { reviewProvisions, type CategoryReview, type ProvisionReview } from './review.js';
import { readAlerts, type Alert, type DueDateShortfallAlert } from './alertes.js';
import { reviseNeed } from './ecran-tirelires.js';

/** Les nombres de périodes que l'écran offre, et celui qu'il choisit d'abord. */
export const REVIEW_HORIZONS = [3, 6, 12] as const;
export type ReviewHorizon = (typeof REVIEW_HORIZONS)[number];
export const DEFAULT_REVIEW_HORIZON: ReviewHorizon = 6;

/** La moyenne que l'écran retient pour un nombre de périodes : celle sur 3, 6 ou 12 périodes. */
export function reviewAverage(r: CategoryReview, horizon: number): Cents {
  return horizon <= 3 ? r.avg3 : horizon <= 6 ? r.avg6 : r.avg12;
}

/** L'écart de la moyenne retenue à la cible ; aucun sans cible. Positif : au-dessus du budget. */
export function reviewGap(r: CategoryReview, horizon: number): Cents | undefined {
  return r.target === undefined ? undefined : reviewAverage(r, horizon) - r.target;
}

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
  /** Les besoins que les revenus ne couvrent pas, ou qu'en partie, période par période. */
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
  const others = recurring.slice(1).reduce((s, n) => s + needCruise(n), 0);
  const interval = need.periodicity ? monthsOf(need.periodicity) : 1;
  const amount = Math.max(0, r.suggestion - others) * interval;
  const { closed, opened } = reviseNeed(ledger, need, asOf, id);
  return { ok: true, need, amount, interval, effectiveFrom: opened.activeFrom!, closed, opened: { ...opened, amount } };
}
