/**
 * Périodes budgétaires (d'une paie à la suivante) et occurrences d'une périodicité
 * « tous les N jours, semaines, mois ou années à partir d'une date » (D47).
 */
import { type ISODate, type Periodicity } from './model.js';
import { addDays, addMonths, addUnits, dateInMonth, daysInMonth, diffDays, parseDate, MONTHS_FR, formatDate } from './dates.js';

export interface Period {
  /** Premier jour inclus. */
  start: ISODate;
  /** Dernier jour inclus. */
  end: ISODate;
  /** Libellé humain : « septembre 2026 ». */
  label: string;
  /** Clé de tri et d'identité : `AAAA-MM` du mois de référence. */
  key: string;
}

/**
 * Période de paie contenant `date`, pour un jour de paie `startDay` (1-31).
 * `startDay = 1` redonne le mois calendaire.
 *
 * Le mois de référence (libellé, clé) est le mois qui contient le milieu de la
 * période : une période du 28 août au 27 septembre s'appelle « septembre ».
 */
export function budgetPeriodContaining(date: ISODate, startDay: number): Period {
  const { y, m } = parseDate(date);
  let start = dateInMonth(y, m, startDay);
  if (start > date) {
    const prev = addMonths(formatDate({ y, m, d: 1 }), -1);
    const p = parseDate(prev);
    start = dateInMonth(p.y, p.m, startDay);
  }
  return periodFromStart(start, startDay);
}

/** Les périodes déjà calculées, par jour de paie et premier jour : elles ne dépendent de rien d'autre (#877). */
const calculees = new Map<string, Period>();

/** La période qui commence ce jour ; chaque lecture en rend une copie. */
function periodFromStart(start: ISODate, startDay: number): Period {
  const cle = `${startDay} ${start}`;
  let p = calculees.get(cle);
  if (!p) calculees.set(cle, (p = calculerPeriode(start, startDay)));
  return { ...p };
}

function calculerPeriode(start: ISODate, startDay: number): Period {
  const s = parseDate(start);
  const nextMonth = addMonths(formatDate({ y: s.y, m: s.m, d: 1 }), 1);
  const n = parseDate(nextMonth);
  const nextStart = dateInMonth(n.y, n.m, startDay);
  const end = addDays(nextStart, -1);
  const mid = addDays(start, Math.floor((daysInMonth(s.y, s.m) - 1) / 2));
  const ref = parseDate(mid);
  return {
    start,
    end,
    label: `${MONTHS_FR[ref.m - 1]} ${ref.y}`,
    key: `${ref.y}-${String(ref.m).padStart(2, '0')}`,
  };
}

/** Période suivante / précédente. */
export function nextPeriod(p: Period, startDay: number): Period {
  return periodFromStart(addDays(p.end, 1), startDay);
}

export function previousPeriod(p: Period, startDay: number): Period {
  return budgetPeriodContaining(addDays(p.start, -1), startDay);
}

/**
 * Nombre de périodes de `from` (incluse) jusqu'à celle qui contient `date` (incluse).
 * Vaut 1 si `date` est dans `from`, 0 si `date` est avant `from`.
 */
export function periodsUntil(from: Period, date: ISODate, startDay: number): number {
  if (date < from.start) return 0;
  let n = 1;
  let p = from;
  while (date > p.end) {
    p = nextPeriod(p, startDay);
    n++;
    if (n > 1200) throw new Error('periodsUntil : boucle trop longue');
  }
  return n;
}

// ---------------------------------------------------------------------------
// Périodicités
// ---------------------------------------------------------------------------

/** Le mois de cette date porte-t-il une occurrence du rythme (#513) ? Sans liste de mois, tous. */
export function monthCarried(p: { months?: number[] }, date: ISODate): boolean {
  return !p.months || p.months.includes(parseDate(date).m);
}

/** Les mois que saute un rythme qui porte une liste (#513), en toutes lettres, dans l'ordre de l'année ; aucun sans liste. */
function skippedMonths(p: { months?: number[] }): string[] {
  const { months } = p;
  return months ? MONTHS_FR.filter((_, i) => !months.includes(i + 1)) : [];
}

/**
 * Ce que les écrans et la ligne de commande ajoutent aux mots d'un rythme mensuel qui saute des mois (#513) :
 * la plus courte des deux listes (#550) — les mois sautés tant qu'il en porte six ou plus, « sauf août et
 * septembre », précédé d'une espace ; ceux qu'il porte sinon, « , seulement en janvier, avril et octobre »,
 * qui commence par sa virgule. Vide sans liste.
 */
export function exceptMonths(p: { months?: number[] }): string {
  const s = skippedMonths(p);
  if (!s.length) return '';
  const portes = p.months!;
  const enMots = (m: string[]) => `${m.length > 1 ? `${m.slice(0, -1).join(', ')} et ` : ''}${m[m.length - 1]}`;
  return portes.length >= 6 ? ` sauf ${enMots(s)}` : `, seulement en ${enMots(MONTHS_FR.filter((_, i) => portes.includes(i + 1)))}`;
}

/** Les douze mois, de janvier à décembre : les cases du champ « Mois » (#550). */
export const ALL_MONTHS: readonly number[] = MONTHS_FR.map((_, i) => i + 1);

/** Ce rythme est-il « tous les 1 mois », le seul qui choisisse ses mois (#513, #550) ? */
export function monthlyRhythm(p: { interval: number; unit: Periodicity['unit'] | '' }): boolean {
  return p.unit === 'month' && p.interval === 1;
}

/** Les cases cochées du champ « Mois » pour un rythme (#550, point 2) : ses mois s'il porte une liste, toutes sinon. */
export function checkedMonths(p: { anchorDate: ISODate; months?: number[] }): number[] {
  return [...(p.months ?? ALL_MONTHS)];
}

/**
 * Le rythme `p` avec cet intervalle et cette unité, à la même date d'ancrage : sa liste de mois reste
 * quand ils ne changent pas, et disparaît sinon (#513). Une seule règle pour tout ce qui modifie un flux.
 */
export function withRhythm(p: { anchorDate: ISODate } | Periodicity, interval: number, unit: Periodicity['unit']): Periodicity {
  const months = 'months' in p && p.interval === interval && p.unit === unit ? p.months : undefined;
  return { interval, unit, anchorDate: p.anchorDate, ...(months ? { months: [...months] } : {}) };
}

/**
 * Le rythme qu'enregistre un panneau où se choisissent les mois (#550, point 3) : celui de `withRhythm`,
 * et, « tous les 1 mois », les mois cochés `months` pour liste — douze s'écrivent sans liste, aucun est
 * refusé. Un autre rythme n'en porte pas, quoi qui soit coché ; `months` absents, la liste se garde ou se
 * retire comme sans le champ.
 */
export function withCheckedMonths(
  p: { anchorDate: ISODate } | Periodicity,
  interval: number,
  unit: Periodicity['unit'],
  months: readonly number[] | undefined,
): { ok: true; periodicity: Periodicity } | { ok: false; message: string } {
  if (months === undefined || !monthlyRhythm({ interval, unit })) return { ok: true, periodicity: withRhythm(p, interval, unit) };
  const coches = ALL_MONTHS.filter((m) => months.includes(m));
  if (!coches.length) return { ok: false, message: 'Cochez au moins un mois.' };
  return { ok: true, periodicity: { interval, unit, anchorDate: p.anchorDate, ...(coches.length < ALL_MONTHS.length ? { months: coches } : {}) } };
}

/** Première occurrence de `p` à une date ≥ `from`. */
export function nextOccurrence(p: Periodicity, from: ISODate): ISODate {
  let d = nextRhythmDate(p, from);
  // Une liste porte au moins un mois : douze dates mensuelles suffisent à le trouver (#513).
  for (let i = 0; !monthCarried(p, d); i++) {
    if (i >= 12) throw new Error('la liste de mois ne porte aucun mois');
    d = nextRhythmDate(p, addDays(d, 1));
  }
  return d;
}

/** Première date ≥ `from` du calendrier de `p` depuis son ancrage, sa liste de mois non lue. */
function nextRhythmDate(p: Periodicity, from: ISODate): ISODate {
  const { interval, unit } = p;
  if (interval < 1) throw new Error('interval doit être ≥ 1');
  if (p.anchorDate >= from) return p.anchorDate;

  // Jours et semaines : un pas de longueur fixe, donc un simple quotient de jours.
  if (unit === 'day' || unit === 'week') {
    const pas = unit === 'week' ? interval * 7 : interval;
    return addDays(p.anchorDate, Math.ceil(diffDays(p.anchorDate, from) / pas) * pas);
  }

  // Mois et années : on repart toujours de l'ancrage pour ne pas dériver (31 → 30 → 30…).
  const pas = unit === 'year' ? interval * 12 : interval;
  const a = parseDate(p.anchorDate);
  const f = parseDate(from);
  let k = Math.floor(((f.y - a.y) * 12 + (f.m - a.m)) / pas);
  let candidate = addMonths(p.anchorDate, k * pas);
  while (candidate < from) {
    k++;
    candidate = addMonths(p.anchorDate, k * pas);
  }
  return candidate;
}

/** Toutes les occurrences de `p` dans [start, end]. */
export function occurrencesBetween(p: Periodicity, start: ISODate, end: ISODate): ISODate[] {
  const out: ISODate[] = [];
  let d = nextOccurrence(p, start);
  while (d <= end) {
    out.push(d);
    // on repart de l'ancrage à chaque pas pour ne pas dériver (31 → 30 → 30…)
    d = nextOccurrence(p, addDays(d, 1));
  }
  return out;
}

/** Dernière occurrence strictement avant `date` (ou undefined). */
export function previousOccurrence(p: Periodicity, date: ISODate): ISODate | undefined {
  const { interval, unit } = p;
  let d = nextRhythmDate(p, date);
  for (;;) {
    const prev = nextRhythmDate(p, addUnits(d, -interval, unit));
    // Avant l'ancrage, il n'y a plus de date.
    if (prev >= d || prev >= date) return undefined;
    if (monthCarried(p, prev)) return prev;
    d = prev;
  }
}
