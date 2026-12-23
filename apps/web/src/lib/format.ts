import {
  activeAt,
  exceptMonths,
  formatCents,
  isOnce,
  onceLabel,
  parseCents,
  shortDate,
  validityState,
  type Account,
  type Cents,
  type Need,
  type NeedKind,
  type PlacementPart,
  type AccountKind,
  type PlannedFlowKind,
  type PeriodUnit,
  type Periodicity,
  type ValidityState,
} from '@tirelire/core';

export const money = (c: Cents, sign = false) => formatCents(c, { sign });

export function moneyClass(c: Cents): string {
  return c < 0 ? 'num neg' : c > 0 ? 'num pos' : 'num';
}

/** « 15 oct. 2026 » : écrite au cœur, qui compose aussi les messages des alertes (#463). */
export { shortDate };

export function centsToInput(c: Cents | undefined): string {
  if (c === undefined) return '';
  return (c / 100).toFixed(2).replace('.', ',');
}

export function inputToCents(s: string): Cents | undefined {
  return parseCents(s);
}

export const ACCOUNT_KINDS: Record<AccountKind, string> = {
  principal: 'Compte principal',
  courant: 'Compte courant',
  epargne: 'Épargne',
};

export const NEED_KINDS: Record<NeedKind, string> = {
  dueDate: 'Échéance (montant à une date)',
  recurring: 'Récurrent (tant par période)',
  goal: "Objectif (montant sans date)",
  payout: 'Versement (une réserve qui alimente le budget)',
};

/** Nom court pour la pastille d'une ligne de plan. */
export const NEED_KINDS_SHORT: Record<NeedKind, string> = {
  dueDate: 'échéance',
  recurring: 'courant',
  goal: 'objectif',
  payout: 'versement',
};

export const ROLLOVER_LABELS: Record<'none' | 'unlimited' | 'capped', string> = {
  none: 'Libéré en fin de période',
  unlimited: 'Reporté',
  capped: 'Reporté, plafonné',
};

export const FLOW_KINDS: Record<PlannedFlowKind, string> = {
  income: 'Revenu',
  fixedCharge: 'Charge fixe',
  dueDate: "Échéance payée par une tirelire",
  transfer: 'Virement interne attendu',
};

/** Titres des groupes de l'écran Flux prévus : le pluriel de chaque type. */
export const FLOW_GROUP_TITLES: Record<PlannedFlowKind, string> = {
  income: 'Revenus',
  fixedCharge: 'Charges fixes',
  dueDate: 'Échéances payées par une tirelire',
  transfer: 'Virements internes attendus',
};

export const STATUS_LABELS: Record<string, string> = {
  ok: 'croisière',
  ahead: 'en avance',
  catchUp: 'rattrapage',
  reduced: 'réduit',
  unfunded: 'non financé',
};

export const UNITS: Record<PeriodUnit, { un: string; pluriel: string }> = {
  day: { un: 'jour', pluriel: 'jours' },
  week: { un: 'semaine', pluriel: 'semaines' },
  month: { un: 'mois', pluriel: 'mois' },
  year: { un: 'an', pluriel: 'ans' },
};

export function periodicityLabel(p: Periodicity | undefined): string {
  if (!p) return '—';
  const when = shortDate(p.anchorDate);
  const { interval, unit } = p;
  if (interval === 1) {
    if (unit === 'month') return p.months ? `tous les mois${exceptMonths(p)} (dès le ${when})` : `chaque mois (dès le ${when})`;
    if (unit === 'year') return `chaque année le ${when.slice(0, -5)}`;
    return `chaque ${UNITS[unit].un} (dès le ${when})`;
  }
  return `tous les ${interval} ${UNITS[unit].pluriel} (dès le ${when})`;
}

/**
 * Période de validité d'un besoin (D50) ou d'un flux (D23), en clair. Vide quand il n'y en a pas :
 * la plupart des lignes n'ont pas de bornes, et l'écrire à chaque fois n'apprendrait rien.
 */
export function validityLabel(x: { id?: string; tirelireId?: string; kind?: string; periodicity?: Periodicity; activeFrom?: string; activeTo?: string }, needs?: readonly Need[]): string {
  // Une dépense unique n'a ni rythme ni période de validité à dire (#592).
  if (x.activeTo && isOnce(x, needs)) return onceLabel(x.activeTo);
  if (x.activeFrom && x.activeTo) return `en vigueur du ${shortDate(x.activeFrom)} au ${shortDate(x.activeTo)}`;
  if (x.activeFrom) return `à partir du ${shortDate(x.activeFrom)}`;
  if (x.activeTo) return `jusqu’au ${shortDate(x.activeTo)}`;
  return '';
}

/** Un placement voulu (D38), en clair : chaque part et son compte. */
export function placementLisible(placement: PlacementPart[], nomDuCompte: (id: string) => string): string {
  return placement
    .map(({ accountId, share }) => {
      const ou = nomDuCompte(accountId);
      if (share.kind === 'fixed') return `${money(share.amount)} sur ${ou}`;
      if (share.kind === 'percent') return `${share.pct} % sur ${ou}`;
      return `le reste sur ${ou}`;
    })
    .join(', ');
}

/** Nom de chaque état, tel qu'il s'écrit sur son interrupteur (D56). */
export const STATE_LABELS: Record<ValidityState, string> = {
  active: 'En cours',
  upcoming: 'À venir',
  closed: 'Clos',
};

/** Pastille d'état d'une ligne datée, à la date de travail : rien si elle est en vigueur. */
export function validityBadge(x: { activeFrom?: string; activeTo?: string }, asOf: string): string {
  const state = validityState(x, asOf);
  return state === 'active' ? '' : STATE_LABELS[state].toLowerCase();
}

/** Les comptes qu'offre un menu (D56) : au cœur depuis #544, et ce que les commandes du cœur refusent. */
export { openAccounts } from '@tirelire/core';
