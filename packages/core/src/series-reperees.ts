/**
 * Les séries repérées, telles que l'écran Bilan les propose (#458) : le repérage de #456 (`detectSeries`),
 * moins ce que le budget porte déjà, dans l'ordre de ce qui pèse le plus par mois, avec la profondeur de
 * l'historique importé (D25). Le cœur calcule, l'écran affiche (D89) ; rien ne s'écrit ici (I10).
 */
import { lectureUnie } from './copies.js';
import type { ISODate, Ledger, Operation, PlannedFlow } from './model.js';
import { alive, realizedOccurrence } from './model.js';
import { occurrenceDatesById } from './correspondance.js';
import { addDays } from './dates.js';
import { monthlyEquivalent } from './plan.js';
import { amountWithinTolerance, labelMatcher, readLabelPattern } from './matching.js';
import { detectSeries, rhythmDates, SERIES_GAPS, seriesFitsBetween, stoppedSeriesEnd, type DetectedSeries, type SeriesGap } from './flux-depuis-operations.js';

/** Un rythme de série, par son écart : une semaine, un mois, trois mois, un an (D47). */
export type SeriesRhythm = 'weekly' | 'monthly' | 'quarterly' | 'yearly';

function rhythmOf(g: SeriesGap): SeriesRhythm {
  if (g.unit === 'week') return 'weekly';
  if (g.unit === 'year') return 'yearly';
  return g.interval === 3 ? 'quarterly' : 'monthly';
}

/** Ce que le bloc « Séries repérées » lit (#458). */
export interface SeriesReading {
  /**
   * Les séries proposées en cours, de la plus lourde à la plus légère (point 6), sans celles que le budget
   * porte (point 7) ni les séries arrêtées (#532).
   */
  series: DetectedSeries[];
  /**
   * Les séries arrêtées (#532, point 1), dans le même ordre, sans celles que le budget porte : leur flux
   * porte sa date de fin (`activeTo`, D50), la plus tardive de la date de leur dernière opération et de
   * celle de l'occurrence qu'elle réalise (point 3). Rien ne l'enregistre : elle se recalcule.
   */
  stopped: DetectedSeries[];
  /** La première et la dernière opération importée vivante ; absentes sans opération importée. */
  first?: ISODate;
  last?: ISODate;
  /** Les rythmes pour lesquels l'historique importé est trop court (point 3), dans l'ordre des écarts. */
  tooShortFor: SeriesRhythm[];
}

/** Le sens d'un flux : un crédit pour un revenu, un débit pour une charge, une échéance ou un ordre (point 7). */
function senseOf(f: PlannedFlow): number {
  return f.kind === 'income' ? 1 : -1;
}

/** Un flux enregistré vivant et la reconnaissance de son motif de libellé (D24). */
export interface FlowMatcher {
  f: PlannedFlow;
  reconnait: ReturnType<typeof labelMatcher>;
}

/** Les flux enregistrés vivants qui ont un motif de libellé, chacun avec sa reconnaissance, compilée une fois. */
export function flowMatchers(ledger: Ledger): FlowMatcher[] {
  return alive(ledger.plannedFlows).flatMap((f) => {
    const motif = readLabelPattern(f.labelPattern);
    return motif ? [{ f, reconnait: labelMatcher(motif) }] : [];
  });
}

/**
 * Un de ces flux reconnaît toutes ces opérations, d'un même compte et d'un même sens : il est de leur
 * compte et de leur sens, et son motif reconnaît chaque libellé — quels que soient le montant, les dates
 * et la tolérance (#458, point 7 ; #459, point 4).
 */
export function recognizedByFlow(operations: Operation[], matchers: FlowMatcher[]): boolean {
  const { accountId, amount } = operations[0]!;
  const sens = Math.sign(amount);
  return matchers.some(({ f, reconnait }) => f.accountId === accountId && senseOf(f) === sens && operations.every(reconnait));
}

/** Les dates des occurrences d'un flux, à sa fenêtre près, qu'une opération de cette date peut réaliser (D12). */
function occurrencesAt(f: PlannedFlow, date: ISODate): ISODate[] {
  return rhythmDates(f.periodicity.anchorDate, f.periodicity, addDays(date, -f.dateWindowDays), addDays(date, f.dateWindowDays));
}

/** Les opérations à lui d'un flux (#849), sous la date de l'occurrence ; `reprises`, celles qui le rapprochent (#861). */
interface OwnOperations {
  toutes: Map<ISODate, Operation[]>;
  reprises: Map<ISODate, Operation[]>;
}

/**
 * Les opérations à lui de chaque flux (#849), sous la date de l'occurrence : les opérations importées
 * vivantes qui le rapprochent, à l'occurrence qu'elles réalisent (D88), et, sans reprise, celles de son
 * compte, de son sens, de son libellé et de son montant, aux occurrences de leur date. Calculées une fois
 * par flux, et seulement pour un flux qui reconnaît une série.
 */
function ownOperations(ledger: Ledger): (m: FlowMatcher) => OwnOperations {
  const lus = new Map<PlannedFlow, OwnOperations>();
  let importees: { o: Operation; reprise: ReturnType<typeof realizedOccurrence> }[] | undefined;
  return ({ f, reconnait }) => {
    let out = lus.get(f);
    if (out) return out;
    if (!importees) {
      const byId = new Map(ledger.operations.map((o) => [o.id, o]));
      const dates = occurrenceDatesById(ledger);
      importees = alive(ledger.operations)
        .filter((o) => o.origin === 'imported')
        .map((o) => ({ o, reprise: realizedOccurrence(o, byId, dates) }));
    }
    lus.set(f, (out = { toutes: new Map(), reprises: new Map() }));
    const ajouter = (par: Map<ISODate, Operation[]>, d: ISODate, o: Operation) => par.set(d, [...(par.get(d) ?? []), o]);
    for (const { o, reprise } of importees) {
      if (reprise) {
        if (reprise.flowId !== f.id) continue;
        ajouter(out.toutes, reprise.date, o);
        ajouter(out.reprises, reprise.date, o);
      } else if (o.accountId === f.accountId && amountWithinTolerance(f, o.amount).ok && reconnait(o)) {
        for (const d of occurrencesAt(f, o.date)) ajouter(out.toutes, d, o);
      }
    }
    return out;
  };
}

/**
 * Point 7 de #458, précisé par #849 et #861 (D95) : un flux enregistré vivant, de son compte et de son
 * sens, dont le motif de libellé reconnaît toutes les opérations de la série (D24), la porte — sauf quand
 * elle est une autre charge. Elle l'est quand le montant du flux ne la reconnaît pas (D12) et qu'aux mêmes
 * occurrences il a déjà d'autres opérations à lui ; ou, quel que soit son montant, quand aux occurrences
 * de la plupart de ses opérations d'autres opérations le rapprochent déjà.
 */
function carriedByBudget(s: DetectedSeries, matchers: FlowMatcher[], siennes: ReturnType<typeof ownOperations>): boolean {
  const deLaSerie = new Set(s.operations);
  return matchers.some((m) => {
    if (!recognizedByFlow(s.operations, [m])) return false;
    const autresA = (par: Map<ISODate, Operation[]>, o: Operation) => occurrencesAt(m.f, o.date).some((d) => par.get(d)?.some((x) => !deLaSerie.has(x)));
    const { toutes, reprises } = siennes(m);
    if (s.operations.some((o) => !amountWithinTolerance(m.f, o.amount).ok && autresA(toutes, o))) return false;
    return s.operations.filter((o) => autresA(reprises, o)).length * 2 <= s.operations.length;
  });
}

/** L'identité d'une série, tant que les opérations qui la fondent ne changent pas (point 10). */
export function seriesKey(s: DetectedSeries): string {
  return s.operations.map((o) => `${o.id}@${o.date}@${o.amount}@${o.label}`).join('|');
}

/** Ce qu'une série pèse par mois : l'équivalent mensuel du montant du flux proposé, en valeur absolue (D47). */
export function seriesWeight(s: DetectedSeries): number {
  return monthlyEquivalent(s.flow.amount, s.flow);
}

/**
 * Point 6 : du plus lourd au plus léger, puis la série qui compte le plus d'opérations, puis le nom,
 * puis la date de sa plus ancienne opération, puis l'ordre du repérage, qui ne tient pas aux identifiants
 * (#850, point 5) : le même historique rend le même ordre.
 */
function compareSeries(a: DetectedSeries, b: DetectedSeries): number {
  return (
    seriesWeight(b) - seriesWeight(a) ||
    b.operations.length - a.operations.length ||
    (a.flow.name < b.flow.name ? -1 : a.flow.name > b.flow.name ? 1 : 0) ||
    (a.operations[0]!.date < b.operations[0]!.date ? -1 : a.operations[0]!.date > b.operations[0]!.date ? 1 : 0)
  );
}

/**
 * Le Bilan ne propose ses séries (#458, point 1) et ses tirelires (#459, point 1), et ne les compte
 * au bouton « À ajuster » (#473, point 3), que dès qu'une opération importée vivante existe.
 */
export function hasImportedOperations(ledger: Ledger): boolean {
  return alive(ledger.operations).some((o) => o.origin === 'imported');
}

/**
 * #458 : les séries que le Bilan propose, lues à `today` (le plan d'un ordre, D52). Toute
 * l'histoire importée est lue, quelle que soit la date de lecture (#456, point 7). La profondeur va de
 * la première à la dernière opération importée vivante, saisies exclues : elle est trop courte pour un
 * rythme quand aucune série de ce rythme n'y tiendrait (point 3). Les séries arrêtées se rangent à part
 * (#532), mesurées chacune à la dernière opération importée de son compte, non à `today`. Rien ne
 * s'écrit (I10).
 */
export function readDetectedSeries(ledger: Ledger, today: ISODate): SeriesReading {
  ledger = lectureUnie(ledger);
  const importees = alive(ledger.operations).filter((o) => o.origin === 'imported');
  if (!importees.length) return { series: [], stopped: [], tooShortFor: [] };
  let first = importees[0]!.date;
  let last = first;
  // #532, point 1 : une série se mesure à la dernière opération importée vivante de son compte.
  const dernieres = new Map<string, ISODate>();
  for (const o of importees) {
    if (o.date < first) first = o.date;
    if (o.date > last) last = o.date;
    const d = dernieres.get(o.accountId);
    if (!d || o.date > d) dernieres.set(o.accountId, o.date);
  }
  const tooShortFor = SERIES_GAPS.filter((g) => !seriesFitsBetween(g, first, last)).map(rhythmOf);
  const matchers = flowMatchers(ledger);
  const siennes = ownOperations(ledger);
  const series: DetectedSeries[] = [];
  const stopped: DetectedSeries[] = [];
  for (const s of detectSeries(ledger, today).filter((x) => !carriedByBudget(x, matchers, siennes)).sort(compareSeries)) {
    const fin = stoppedSeriesEnd(s, dernieres.get(s.operations[0]!.accountId)!);
    if (fin) stopped.push({ ...s, flow: { ...s.flow, activeTo: fin } });
    else series.push(s);
  }
  return { series, stopped, first, last, tooShortFor };
}
