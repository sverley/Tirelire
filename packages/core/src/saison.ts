/**
 * Le revenu saisonnier (#626, D48) : une location d'été, déclarée par son total de l'année et ses mois,
 * sans date ni montant de chaque versement. Rien de neuf ne se stocke : c'est un revenu à montant variable
 * (D12), mensuel avec une liste de mois (#513) et réparti (#587) ; son montant est celui d'un mois, et le
 * total se recalcule (D89).
 *
 * Ici, ce que tout le cœur en lit : quand un revenu est saisonnier, ses saisons et leurs dates, ce qui est
 * reçu de chacune, ce qui en reste attendu, et la ligne que le Bilan en montre. Une saison est une seule
 * attente, que réalisent autant d'opérations qu'il en vient (D12, D88). Rien ne s'écrit (I10).
 */
import { flowAllocation } from './automations.js';
import { indexLedger } from './balances.js';
import { annualTotalOf } from './charge-variable.js';
import { MONTHS_FR, addDays, addMonths, diffDays, formatDate, daysInMonth, maxDate, minDate, parseDate } from './dates.js';
import { knownUntil, occurrenceProposals, tracksOperations, type OccurrenceProposal } from './matching.js';
import { alive, flowTirelireIds, needActive, realizedOccurrence, type Cents, type Id, type ISODate, type Ledger, type Need, type Operation, type PlannedFlow, type Tirelire } from './model.js';
import { plannedOperation, plannedSubOperations } from './operation-prevue.js';
import { ALL_MONTHS, budgetPeriodContaining, monthlyRhythm } from './periods.js';
import { countedLines } from './suboperations.js';
import { enLecture } from './lecture-gardee.js';

// ── Reconnaître un revenu saisonnier ──────────────────────────────────────────────────────────

/** Les tirelires où va ce flux, et s'il y va tout entier, comme son opération prévue s'y ventile (D24, D27, D32). */
export function flowDestinations(ledger: Ledger, f: PlannedFlow): { tirelires: Tirelire[]; whole: boolean } {
  const parts = flowAllocation({ ...f, amount: f.amount || 100 }, new Map(alive(ledger.categories).map((c) => [c.id, c])));
  if (!parts) return { tirelires: [], whole: false };
  const op = plannedOperation({ ...f, amount: f.amount || 100 }, f.periodicity.anchorDate);
  const lignes = countedLines(op, plannedSubOperations(op, parts)).filter((l) => l.amount !== 0);
  const tirelires = alive(ledger.tirelires).filter((t) => lignes.some((l) => l.tirelireId === t.id));
  return { tirelires, whole: tirelires.length === 1 && lignes.every((l) => l.tirelireId === tirelires[0]!.id) };
}

/** Le flux a-t-il la forme d'un revenu saisonnier : à montant variable, mensuel, avec une liste de mois ? Il l'est s'il est aussi réparti (`seasonReserve`). */
export const hasSeasonShape = (f: Pick<PlannedFlow, 'kind' | 'variable' | 'periodicity'>): boolean => f.kind === 'income' && !!f.variable && monthlyRhythm(f.periodicity) && !!f.periodicity.months;

/** La tirelire où un revenu saisonnier attend, celle qui le verse au budget ; rien pour tout autre flux. */
export function seasonReserve(ledger: Ledger, f: PlannedFlow): Tirelire | undefined {
  // Par la seule tirelire par défaut de sa catégorie (D32), ce n'est pas son action qui l'y envoie.
  if (!hasSeasonShape(f) || !flowTirelireIds(f).length) return undefined;
  const { tirelires, whole } = flowDestinations(ledger, f);
  return whole && alive(ledger.needs).some((n) => n.tirelireId === tirelires[0]!.id && n.kind === 'payout') ? tirelires[0] : undefined;
}

/** Ce flux est-il un revenu saisonnier ? */
export const isSeasonal = (ledger: Ledger, f: PlannedFlow): boolean => seasonReserve(ledger, f) !== undefined;

// ── Les mois d'une saison ─────────────────────────────────────────────────────────────────────

/**
 * Les mois cochés, dans l'ordre de la saison : elle commence après la plus longue suite de mois non cochés, à
 * égalité au plus tôt dans l'année civile. Rien sans mois, ou avec les douze.
 */
export function seasonMonths(months: readonly number[]): number[] {
  const coches = ALL_MONTHS.filter((m) => months.includes(m));
  if (!coches.length || coches.length === 12) return [];
  let debut = coches[0]!;
  let creux = 0;
  for (const m of coches) {
    let n = 0;
    while (!coches.includes(((m - 2 - n + 24) % 12) + 1)) n++;
    if (n > creux) [debut, creux] = [m, n];
  }
  return [...coches.filter((m) => m >= debut), ...coches.filter((m) => m < debut)];
}

const enMots = (l: string[]) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} et ${l.at(-1)}` : l[0]!);
const seSuivent = (l: number[]) => l.every((m, i) => i === 0 || m === (l[i - 1]! % 12) + 1);

/** Les mois d'une saison en toutes lettres : « de mai à août », « en mai » ; s'ils ne se suivent pas, un à un. */
export function seasonMonthsLabel(months: readonly number[]): string {
  const l = seasonMonths(months);
  const nom = (m: number) => MONTHS_FR[m - 1]!;
  if (!l.length) return '';
  if (l.length === 1 || !seSuivent(l)) return `en ${enMots(l.map(nom))}`;
  const de = nom(l[0]!);
  return `${/^[ao]/.test(de) ? 'd’' : 'de '}${de} à ${nom(l.at(-1)!)}`;
}

// ── Les saisons d'un revenu ───────────────────────────────────────────────────────────────────

/** Ce qui désigne une saison à l'écran, à la ligne de commande et dans une proposition. */
export interface SeasonRef {
  /** Du premier au dernier jour de ses mois. */
  start: ISODate;
  end: ISODate;
  /** « mai à août 2026 », « novembre 2026 à mars 2027 ». */
  label: string;
}

export interface Season extends SeasonRef {
  /** Les dates de ses parts : le dernier jour de chacun de ses mois comptés. */
  shares: ISODate[];
  /** Le nombre de ses mois, comptés ou non. */
  monthCount: number;
  /** Les dates où un versement est de cette saison : elle-même et sa fenêtre, depuis l'ouverture de la réserve. */
  windowStart: ISODate;
  windowEnd: ISODate;
}

/** Un mois, compté depuis l'an zéro : ils se comparent et s'enchaînent d'une année sur l'autre. */
const rang = (iso: ISODate): number => {
  const { y, m } = parseDate(iso);
  return y * 12 + m - 1;
};
const premierJour = (r: number): ISODate => formatDate({ y: Math.floor(r / 12), m: (r % 12) + 1, d: 1 });
const dernierJour = (r: number): ISODate => formatDate({ y: Math.floor(r / 12), m: (r % 12) + 1, d: daysInMonth(Math.floor(r / 12), (r % 12) + 1) });

/** Un revenu saisonnier et de quoi lire ses saisons ; rien pour tout autre flux. */
export interface SeasonalIncome {
  flow: PlannedFlow;
  reserve: Tirelire;
  /** La saison qui commence cette année-là, si un de ses mois compte. */
  startingIn(year: number): Season | undefined;
  /** Les années où une saison peut compter, autour d'une date. */
  yearsAround(date: ISODate): number[];
}

export function seasonalIncome(ledger: Ledger, f: PlannedFlow): SeasonalIncome | undefined {
  const reserve = seasonReserve(ledger, f);
  if (!reserve) return undefined;
  const months = seasonMonths(f.periodicity.months!);
  if (!months.length) return undefined;
  // Seuls comptent les mois à partir de celui de la période où la réserve s'ouvre, dans la validité du revenu, mois entiers.
  const ouverture = rang(`${budgetPeriodContaining(reserve.openingDate, ledger.settings.periodStartDay).key}-01`);
  const premier = Math.max(ouverture, rang(f.periodicity.anchorDate), ...(f.activeFrom ? [rang(f.activeFrom)] : []));
  const dernier = f.activeTo ? rang(f.activeTo) : Infinity;
  const startingIn = (year: number): Season | undefined => {
    const base = year * 12 + months[0]! - 1;
    const tous = months.map((m) => base + ((m - months[0]! + 12) % 12));
    const comptes = tous.filter((r) => r >= premier && r <= dernier);
    if (!comptes.length) return undefined;
    const start = premierJour(tous[0]!);
    const end = dernierJour(comptes.at(-1)!);
    const an = (r: number) => Math.floor(r / 12);
    const nom = (r: number) => MONTHS_FR[r % 12]!;
    const [un, der] = [tous[0]!, tous.at(-1)!];
    const label =
      tous.length === 1
        ? `${nom(un)} ${an(un)}`
        : seSuivent(months)
          ? `${nom(un)}${an(un) === an(der) ? '' : ` ${an(un)}`} à ${nom(der)} ${an(der)}`
          : enMots(tous.map((r, i) => nom(r) + (i < tous.length - 1 && an(r) === an(tous[i + 1]!) ? '' : ` ${an(r)}`)));
    return {
      start,
      end,
      label,
      shares: comptes.map(dernierJour),
      monthCount: tous.length,
      windowStart: maxDate(addDays(start, -f.dateWindowDays), reserve.openingDate),
      windowEnd: addDays(end, f.dateWindowDays),
    };
  };
  const yearsAround = (date: ISODate) => {
    const borne = Math.min(Math.max(rang(date), premier), dernier);
    const y = Math.floor(borne / 12);
    return [y - 1, y, y + 1];
  };
  return { flow: f, reserve, startingIn, yearsAround };
}

const seasonsAround = (s: SeasonalIncome, date: ISODate): Season[] => s.yearsAround(date).flatMap((y) => s.startingIn(y) ?? []);

/** La saison d'une date : celle qui la contient ; hors des dates, la plus proche, à égalité la plus ancienne (point 5). */
export function seasonOf(s: SeasonalIncome, date: ISODate): Season | undefined {
  const ecart = (x: Season) => (date < x.start ? diffDays(date, x.start) : date > x.end ? diffDays(x.end, date) : 0);
  return seasonsAround(s, date).sort((a, b) => ecart(a) - ecart(b) || a.start.localeCompare(b.start))[0];
}

/** La date de la part de la saison la plus proche d'une opération : ce que son rapprochement enregistre, avec le flux (D88). */
export const nearestShare = (season: Season, date: ISODate): ISODate =>
  [...season.shares].sort((a, b) => Math.abs(rang(a) - rang(date)) - Math.abs(rang(b) - rang(date)) || a.localeCompare(b))[0]!;

/** Ce qui désigne la saison, seul. */
export const seasonRef = ({ start, end, label }: SeasonRef): SeasonRef => ({ start, end, label });

/** Les dates des parts qu'une saison donne entre deux dates, comprises : ses mois comptés, chacun à son dernier jour. */
export function seasonShareDates(s: SeasonalIncome, from: ISODate, to: ISODate): ISODate[] {
  const out: ISODate[] = [];
  for (let y = parseDate(from).y - 1; y <= parseDate(to).y; y++) out.push(...(s.startingIn(y)?.shares ?? []).filter((d) => d >= from && d <= to));
  return out;
}

// ── Ce qui est reçu, et ce qui reste attendu ──────────────────────────────────────────────────

/** Un versement reçu : une opération, et ce qui en compte pour la saison. */
export interface SeasonReceipt {
  operation: Operation;
  season: Season;
  amount: Cents;
  /** Elle se propose pour la saison, et les calculs la retiennent en attendant la décision de l'utilisateur (D12). */
  toConfirm: boolean;
}

/**
 * Les versements d'un revenu saisonnier : les opérations qui en rapprochent une saison, pour leur montant ; celles
 * qui se proposent et que les calculs retiennent ; et les crédits rangés dans la réserve, dans les dates d'une
 * saison et sans autre flux, pour la part qui y va. Une opération d'avant l'ouverture de la réserve n'y compte pas.
 */
export function seasonReceipts(ledger: Ledger, s: SeasonalIncome, proposals: Map<string, OccurrenceProposal[]> = occurrenceProposals(ledger)): SeasonReceipt[] {
  const idx = indexLedger(ledger);
  const byId = new Map(alive(ledger.operations).map((o) => [o.id, o]));
  const flux = new Set(alive(ledger.plannedFlows).map((f) => f.id));
  const retenues = new Map([...proposals.values()].flat().flatMap((p) => (p.retained ? [[p.operationId, p.flowId] as const] : [])));
  const reserve = new Map<Id, Cents>();
  for (const e of idx.entriesByTirelire.get(s.reserve.id) ?? []) if (e.date >= s.reserve.openingDate) reserve.set(e.operation.id, (reserve.get(e.operation.id) ?? 0) + e.effect);
  const out: SeasonReceipt[] = [];
  for (const operation of idx.operationsById.values()) {
    if (operation.amount <= 0 || operation.date < s.reserve.openingDate) continue;
    const season = seasonOf(s, operation.date);
    if (!season) continue;
    const realise = realizedOccurrence(operation, byId)?.flowId;
    const flowId = realise && flux.has(realise) ? realise : retenues.get(operation.id);
    if (flowId === s.flow.id) out.push({ operation, season, amount: operation.amount, toConfirm: flowId !== realise });
    else if (!flowId && !operation.transferAccountId && operation.date >= season.windowStart && operation.date <= season.windowEnd) {
      const amount = reserve.get(operation.id) ?? 0;
      if (amount > 0) out.push({ operation, season, amount, toConfirm: false });
    }
  }
  return out;
}

/** La saison est-elle finie (point 7) : sa fenêtre est passée, et le relevé importé du compte va au-delà (D12, #600) ? */
export function seasonFinished(ledger: Ledger, s: SeasonalIncome, season: Season, asOf: ISODate): boolean {
  const connu = knownUntil(ledger, s.flow.accountId, asOf);
  return connu !== undefined && season.windowEnd < connu;
}

/** Une part attendue : sa date, son montant. */
export interface SeasonShare {
  date: ISODate;
  amount: Cents;
}

/**
 * Ce qu'une saison laisse attendre (point 3) : ses parts égales, dont ce qui est reçu couvre les plus anciennes ;
 * sur un compte suivi, ce qui reste d'un mois passé se reporte à la fin du mois en cours, au plus tard au dernier
 * jour de la saison, et une saison finie n'attend plus rien. Une saisie à venir couvre comme un versement reçu :
 * elle compte déjà à sa date.
 */
export function expectedShares(ledger: Ledger, s: SeasonalIncome, season: Season, asOf: ISODate, receipts: SeasonReceipt[], tracked: boolean = tracksOperations(ledger, s.flow.accountId)): SeasonShare[] {
  if (tracked && seasonFinished(ledger, s, season, asOf)) return [];
  let recu = receipts.filter((r) => r.season.start === season.start).reduce((t, r) => t + r.amount, 0);
  const out = new Map<ISODate, Cents>();
  for (const part of season.shares) {
    const reste = Math.max(0, s.flow.amount - recu);
    recu = Math.max(0, recu - s.flow.amount);
    if (!reste) continue;
    const date = tracked && rang(part) < rang(asOf) ? minDate(dernierJour(rang(asOf)), season.end) : part;
    out.set(date, (out.get(date) ?? 0) + reste);
  }
  return [...out].map(([date, amount]) => ({ date, amount }));
}

/**
 * Ce qui reste à recevoir d'une saison à la date de lecture (points 6 et 7) : une saisie datée d'après n'est pas
 * encore reçue. Sur un compte suivi, le déclaré moins le reçu ; sans relevé importé, les parts passées comptent
 * déjà à leur date (point 3) : restent celles à venir, et les saisies à venir qui en couvrent, sans dépasser le total.
 */
export function seasonRemaining(ledger: Ledger, s: SeasonalIncome, season: Season, asOf: ISODate, receipts: SeasonReceipt[]): Cents {
  const tracked = tracksOperations(ledger, s.flow.accountId);
  const somme = (xs: Array<{ amount: Cents }>) => xs.reduce((t, x) => t + x.amount, 0);
  const siens = receipts.filter((r) => r.season.start === season.start);
  const recus = siens.filter((r) => r.operation.date <= asOf);
  if (tracked) return somme(expectedShares(ledger, s, season, asOf, recus, true));
  const aVenir = somme(expectedShares(ledger, s, season, asOf, siens, false).filter((p) => p.date > asOf)) + somme(siens) - somme(recus);
  return Math.min(aVenir, Math.max(0, s.flow.amount * season.shares.length - somme(recus)));
}

/** Toutes les parts attendues d'un revenu saisonnier entre deux dates, avec leur saison : ses opérations prévues. */
export function seasonForecast(ledger: Ledger, s: SeasonalIncome, from: ISODate, to: ISODate, asOf: ISODate, proposals?: Map<string, OccurrenceProposal[]>, tracked?: boolean): Array<SeasonShare & { season: Season }> {
  const receipts = seasonReceipts(ledger, s, proposals);
  const out: Array<SeasonShare & { season: Season }> = [];
  for (let y = parseDate(maxDate(from, s.reserve.openingDate)).y - 1; y <= parseDate(to).y; y++) {
    const season = s.startingIn(y);
    if (season) out.push(...expectedShares(ledger, s, season, asOf, receipts, tracked).filter((p) => p.date >= from && p.date <= to).map((p) => ({ ...p, season })));
  }
  return out;
}

// ── La saison au Bilan ────────────────────────────────────────────────────────────────────────

/** Ce que la saison déclare : ce que le versement en vigueur à cette date demande pour l'année, pour la part de ses mois qui comptent (point 7). */
function declaredFor(ledger: Ledger, s: SeasonalIncome, season: Season, date: ISODate): Cents {
  const verse = payoutsAt(ledger, s, date).reduce((t, n) => t + (annualTotalOf(n.amount ?? 0, n.periodicity) ?? 0), 0);
  return Math.round((verse * season.shares.length) / season.monthCount);
}

/** Les versements de la réserve en vigueur à cette date (D50). */
export const payoutsAt = (ledger: Ledger, s: SeasonalIncome, date: ISODate): Need[] => alive(ledger.needs).filter((n) => n.tirelireId === s.reserve.id && n.kind === 'payout' && needActive(n, date));

/** La saison d'un revenu, reçu face à déclaré : une ligne du Bilan (#626, point 7). */
export interface SeasonReview {
  flowId: Id;
  name: string;
  tirelireId: Id;
  season: SeasonRef;
  /** Le nombre de versements comptés, dont ceux qui restent à confirmer. */
  payments: number;
  toConfirm: number;
  received: Cents;
  declared: Cents;
  /** Ce qui reste à recevoir, une saisie à venir comprise ; zéro une fois la saison finie. */
  expected: Cents;
  finished: boolean;
}

/**
 * Où en est la dernière saison commencée d'un revenu saisonnier, sur un compte suivi (D12) ; rien avant sa
 * première saison, ni sans relevé importé.
 */
export function readSeason(ledger: Ledger, s: SeasonalIncome, asOf: ISODate): (SeasonReview & { current: Season }) | undefined {
  if (!tracksOperations(ledger, s.flow.accountId)) return undefined;
  const current = seasonsAround(s, asOf).filter((x) => x.start <= asOf).at(-1);
  // Un revenu clos n'a plus de saison suivante : sa dernière se tait le jour où elle aurait commencé.
  if (!current || asOf >= addMonths(current.start, 12)) return undefined;
  const receipts = seasonReceipts(ledger, s);
  const siens = receipts.filter((r) => r.season.start === current.start && r.operation.date <= asOf);
  return {
    flowId: s.flow.id,
    name: s.flow.name,
    tirelireId: s.reserve.id,
    season: seasonRef(current),
    payments: siens.length,
    toConfirm: siens.filter((r) => r.toConfirm).length,
    received: siens.reduce((t, r) => t + r.amount, 0),
    declared: declaredFor(ledger, s, current, minDate(current.end, asOf)),
    expected: seasonRemaining(ledger, s, current, asOf, receipts),
    finished: seasonFinished(ledger, s, current, asOf),
    current,
  };
}

/** Les lignes du Bilan : une par revenu saisonnier dont une saison a commencé, jusqu'à la saison suivante. */
export function reviewSeasons(ledger: Ledger, asOf: ISODate): SeasonReview[] {
  return enLecture(ledger, () => lireLesSaisons(ledger, asOf));
}

function lireLesSaisons(ledger: Ledger, asOf: ISODate): SeasonReview[] {
  return alive(ledger.plannedFlows).flatMap((f) => {
    const s = seasonalIncome(ledger, f);
    const lue = s && readSeason(ledger, s, asOf);
    if (!lue) return [];
    const { current: _saison, ...ligne } = lue;
    return [ligne];
  });
}
