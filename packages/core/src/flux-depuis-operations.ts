/**
 * Faire d'opérations importées le flux prévu que l'historique propose, et repérer les séries qui se
 * répètent (#456 ; #16, U4).
 *
 * Un seul code pour ce qu'on désigne et pour ce qu'on repère (principe 13) : le flux d'une opération,
 * de plusieurs opérations désignées ensemble, ou d'une série que le repérage trouve de lui-même, se
 * fait par `buildProposal`. Le motif de libellé d'une série est ce qui est commun à ses opérations
 * (`commonLabelPattern`, #511) ; celui d'opérations qu'aucune série ne contient, celui d'un automatisme
 * créé depuis l'opération (`suggestPattern`, D24, D39) ; l'ordre permanent est celui que l'écran Plan décrit
 * (`newStandingOrder`, #434) ; la sélection du flux se lit comme le rapprochement la lit
 * (`amountWithinTolerance`, `labelMatcher`) ; les occurrences se servent comme celles de la reprise
 * groupée (`serveNearest`, #445) ; la reprise est celle d'une occurrence confirmée (`applyMatch`).
 *
 * Rien ne s'écrit ici (I10) : les propositions se calculent, elles ne se stockent pas (D89) ; seul
 * `recordFlowFromOperations` rend ce que l'application écrira au geste de l'utilisateur.
 */
import { lectureUnie, surLectureUnie } from './copies.js';
import type { AllocationLine, Cents, Id, ISODate, Ledger, Operation, Periodicity, PlannedFlow } from './model.js';
import { alive, monthsOf } from './model.js';
import { addDays, addMonths, diffDays, parseDate, shortDate, MONTHS_FR } from './dates.js';
import { monthCarried, occurrencesBetween } from './periods.js';
import { computePlan, newStandingOrder, proposedOrderAllocation, type AccountCharges, type Plan, type PlanTransfer } from './plan.js';
import { amountWithinTolerance, applyMatch, emptyPatch, labelMatcher, readLabelPattern, resumesSomething, type Patch } from './matching.js';
import { inferSelection, suggestPattern } from './automations.js';
import { transferTarget } from './ordre-depuis-virement.js';
import { serveNearest } from './reprise-occurrence.js';
import { commonLabelPattern, isCardOperation, nameFromCommonPattern, readCounterpart } from './contrepartie.js';
import { liveSubOperations } from './suboperations.js';

// ---------------------------------------------------------------------------
// Les écarts d'une série (point 3)
// ---------------------------------------------------------------------------

/** L'écart régulier d'une série : une semaine, un mois, trois mois ou un an (D47). */
export interface SeriesGap {
  interval: number;
  unit: 'week' | 'month' | 'year';
  /** Les mois que porte une série mensuelle qui saute les mêmes mois deux années de suite (#513, D95) ; absente, tous. */
  months?: number[];
}

const GAPS: readonly SeriesGap[] = [
  { interval: 1, unit: 'week' },
  { interval: 1, unit: 'month' },
  { interval: 3, unit: 'month' },
  { interval: 1, unit: 'year' },
];

/** À combien de jours de sa date une opération est encore de la série, et la fenêtre du flux qu'elle fonde : 1 jour pour une semaine, 5 sinon. */
function gapTolerance(g: SeriesGap): number {
  return g.unit === 'week' ? 1 : 5;
}

/** Le nombre d'opérations d'une série : trois, deux si l'écart est d'un an. */
function gapMinimum(g: SeriesGap): number {
  return g.unit === 'year' ? 2 : 3;
}

/**
 * La `k`-ième date d'un rythme qui passe par `anchor` (k négatif : avant lui), comptée depuis lui pour
 * ne pas dériver : le calendrier de D47, celui de `nextOccurrence` (le 31, puis le dernier jour des
 * mois courts).
 */
function rhythmDate(anchor: ISODate, p: { interval: number; unit: Periodicity['unit'] }, k: number): ISODate {
  if (p.unit === 'day') return addDays(anchor, k * p.interval);
  if (p.unit === 'week') return addDays(anchor, 7 * k * p.interval);
  return addMonths(anchor, k * p.interval * (p.unit === 'year' ? 12 : 1));
}

/**
 * La `k`-ième date, `k` ≥ 0, d'une série d'écart `g` dont la plus ancienne opération est du `debut` : la
 * `k`-ième du rythme, comptée sans les mois qu'elle saute (#513) — le mois du `debut` est porté.
 */
function seriesDate(debut: ISODate, g: SeriesGap, k: number): ISODate {
  if (!g.months) return rhythmDate(debut, g, k);
  let i = 0;
  for (let vues = 0; vues < k; ) if (monthCarried(g, rhythmDate(debut, g, ++i))) vues++;
  return rhythmDate(debut, g, i);
}

/** Les quatre écarts d'une série, dans l'ordre : une semaine, un mois, trois mois, un an. */
export const SERIES_GAPS: readonly SeriesGap[] = GAPS;

/**
 * Une série d'écart `g` peut-elle tenir entre `first` et `last` (#458, point 3) ? Il lui faut son
 * nombre d'opérations, la dernière à la date de l'écart à sa tolérance près : la plus courte commence
 * à `first`.
 */
export function seriesFitsBetween(g: SeriesGap, first: ISODate, last: ISODate): boolean {
  return addDays(rhythmDate(first, g, gapMinimum(g) - 1), -gapTolerance(g)) <= last;
}

/**
 * #532 : une série d'écart `gap` est-elle arrêtée, lue à `last`, la dernière opération importée vivante
 * de son compte ? Ses dates sont celles que fixe sa plus ancienne opération (D95), au calendrier de D47 :
 * sa `k`-ième opération réalise la `k`-ième. Elle est arrêtée quand la date qui suit celle que réalise
 * sa dernière opération, augmentée de sa tolérance, est antérieure à `last` : une occurrence attendue
 * manque, et l'absence se relève dès la première fois (porteur, 20/12). Arrêtée, la date de fin de son flux, F : la plus tardive de la date de sa dernière
 * opération et de celle de l'occurrence qu'elle réalise, pour que la dernière reprise tienne (D50, D88) ;
 * en cours, `undefined`. La date de lecture n'y entre pas : une série se constate (D95). Rien ne s'écrit.
 */
export function stoppedSeriesEnd(s: { operations: readonly Operation[]; gap: SeriesGap }, last: ISODate): ISODate | undefined {
  const n = s.operations.length;
  const debut = s.operations[0]!.date;
  if (addDays(seriesDate(debut, s.gap, n), gapTolerance(s.gap)) >= last) return undefined;
  const derniere = s.operations[n - 1]!.date;
  const occurrence = seriesDate(debut, s.gap, n - 1);
  return derniere > occurrence ? derniere : occurrence;
}

/** Les dates d'un rythme qui passe par `anchor`, de `from` à `to` comprises, vers l'arrière comme vers l'avant, sans les mois qu'il saute (#513). */
export function rhythmDates(anchor: ISODate, p: Pick<Periodicity, 'interval' | 'unit' | 'months'>, from: ISODate, to: ISODate): ISODate[] {
  if (p.interval < 1 || from > to) return [];
  let k: number;
  if (p.unit === 'day' || p.unit === 'week') k = Math.floor(diffDays(anchor, from) / (p.interval * (p.unit === 'week' ? 7 : 1))) - 1;
  else {
    const a = parseDate(anchor);
    const f = parseDate(from);
    k = Math.floor(((f.y - a.y) * 12 + (f.m - a.m)) / (p.interval * (p.unit === 'year' ? 12 : 1))) - 1;
  }
  const out: ISODate[] = [];
  for (let d = rhythmDate(anchor, p, k); d <= to; d = rhythmDate(anchor, p, ++k)) if (d >= from && monthCarried(p, d)) out.push(d);
  return out;
}

/** Le nombre de pas du rythme qui contiennent sûrement `n` de ses occurrences : `n`, davantage quand il saute des mois (#513). */
function stepsFor(p: Pick<Periodicity, 'months'>, n: number): number {
  return p.months ? 12 * Math.ceil(n / p.months.length) : n;
}

/**
 * Les dates d'un rythme qui passe par `anchor`, de `marge` pas avant la première des `dates` (dans
 * l'ordre) à `marge` pas après la dernière : `n + 1` de chaque côté suffisent à servir `n` opérations.
 */
function rhythmAround(anchor: ISODate, p: Pick<Periodicity, 'interval' | 'unit' | 'months'>, dates: ISODate[], marge: number): { date: ISODate }[] {
  if (!dates.length) return [];
  const pas = stepsFor(p, marge);
  return rhythmDates(anchor, p, rhythmDate(dates[0]!, p, -pas), rhythmDate(dates[dates.length - 1]!, p, pas)).map((date) => ({ date }));
}

// ---------------------------------------------------------------------------
// L'opération dont on fait un flux (point 1)
// ---------------------------------------------------------------------------

/** Une opération dont on peut faire un flux : son motif (point 2) et, pour un virement, le compte d'accueil de l'ordre (point 5). */
interface Source {
  op: Operation;
  pattern: string;
  target?: Id;
}

/** L'ordre de deux textes, le même partout : celui de leurs caractères. */
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Les opérations dans l'ordre des dates ; le même jour, par ce que la banque en écrit — montant, libellé,
 * libellé complet —, puis par compte, pour que le même relevé donne les mêmes séries à chaque import (#850,
 * point 5). L'identifiant ne départage que deux opérations que rien d'autre ne distingue.
 */
const byDate = (a: Operation, b: Operation) =>
  byText(a.date, b.date) || a.amount - b.amount || byText(a.label, b.label) || byText(a.details ?? '', b.details ?? '') || byText(a.accountId, b.accountId) || byText(a.id, b.id);

/**
 * Point 1 : l'opération peut-elle devenir un flux ? Bancaire (importée), vivante, sans reprise (D88),
 * d'un montant non nul — sans quoi elle n'a pas de sens —, et dont le libellé donne un motif (point 2) ;
 * reconnue comme virement interne, seulement le débit du principal vers un compte d'accueil vivant qui
 * n'a aucun ordre permanent vivant (`transferTarget`, #434). Son compte, son sens et son état n'y
 * changent rien.
 */
function sourceOf(ledger: Ledger, op: Operation, principalId: Id | undefined): Source | undefined {
  if (op.deletedAt || op.origin !== 'imported' || resumesSomething(op) || op.amount === 0) return undefined;
  const pattern = readLabelPattern(suggestPattern(op));
  if (!pattern) return undefined;
  if (!op.transferAccountId) return { op, pattern };
  const target = principalId ? transferTarget(ledger, op, principalId) : undefined;
  return target ? { op, pattern, target } : undefined;
}

/** Ce qui est désigné : les opérations, dans l'ordre des dates, leur motif commun et, pour des virements, leur compte d'accueil. */
interface Designation {
  ops: Operation[];
  pattern: string;
  /** Le nom du flux, quand il ne se tire pas du motif comme pour une opération seule : celui d'une série (#511, point 5). */
  name?: string;
  target?: Id;
  principalId?: Id;
}

function principalOf(ledger: Ledger): Id | undefined {
  return alive(ledger.accounts).find((a) => a.kind === 'principal')?.id;
}

/** Point 1 : les opérations désignées, chacune pouvant devenir un flux, toutes du même compte et du même sens, toutes des virements vers un même compte d'accueil ou aucune ; dans l'ordre des dates. */
function sourcesOf(ledger: Ledger, operationIds: Id[]): { ss: Source[]; principalId?: Id } | undefined {
  ledger = lectureUnie(ledger);
  const ids = new Set(operationIds);
  if (ids.size === 0) return undefined;
  const ops = alive(ledger.operations).filter((o) => ids.has(o.id));
  if (ops.length !== ids.size) return undefined;
  const principalId = principalOf(ledger);
  const sources = ops.map((o) => sourceOf(ledger, o, principalId));
  if (sources.some((s) => !s)) return undefined;
  const ss = (sources as Source[]).sort((a, b) => byDate(a.op, b.op));
  const first = ss[0]!;
  if (ss.some((s) => s.op.accountId !== first.op.accountId || Math.sign(s.op.amount) !== Math.sign(first.op.amount) || s.target !== first.target)) return undefined;
  return { ss, ...(principalId ? { principalId } : {}) };
}

/**
 * Point 1, pour plusieurs opérations (`sourcesOf`) qu'aucune série ne contient toutes : un même motif
 * les reconnaît toutes (point 2) : celui que l'application propose pour un automatisme créé depuis chacune (D39),
 * quand c'est le même pour toutes — la notion de ressemblance d'une série (« Tranché ») —, sinon le
 * motif commun que propose une sélection de plusieurs opérations (`inferSelection`, D26).
 */
function designationOf(ss: Source[], principalId: Id | undefined): Designation | undefined {
  const first = ss[0]!;
  const pattern = ss.every((s) => s.pattern === first.pattern) ? first.pattern : readLabelPattern(inferSelection(ss.map((s) => s.op)).labelPattern);
  if (!pattern) return undefined;
  const reconnait = labelMatcher(pattern);
  if (!ss.every((s) => reconnait(s.op))) return undefined;
  return { ops: ss.map((s) => s.op), pattern, ...(first.target ? { target: first.target } : {}), ...(principalId ? { principalId } : {}) };
}

/** Point 1 : le cœur propose-t-il un flux pour cette opération seule ? */
export function canBecomeFlow(ledger: Ledger, operationId: Id): boolean {
  ledger = lectureUnie(ledger);
  const op = ledger.operations.find((o) => o.id === operationId);
  return !!op && sourceOf(ledger, op, principalOf(ledger)) !== undefined;
}

// ---------------------------------------------------------------------------
// Les séries (point 3)
// ---------------------------------------------------------------------------

/** Une opération d'un groupe : de même compte, même sens, même contrepartie et même motif de paiement, sans reprise (#511, point 2). */
interface Member {
  op: Operation;
  /** Peut fonder une série : bancaire, non marquée ponctuelle, et, pour un virement interne, qui peut devenir un ordre. */
  founds: boolean;
  target?: Id;
  /** Une opération par carte (#511, point 4). */
  card: boolean;
}

/** Un groupe : sa contrepartie, s'il en a une, son motif de paiement stable, s'il en a un, et ses opérations, dans l'ordre des dates. */
interface Group {
  counterpart?: string;
  payment?: string;
  members: Member[];
}

/** Une série trouvée : ses opérations, dans l'ordre des dates, son écart, et la contrepartie de son groupe. */
interface FoundSeries {
  ops: Operation[];
  gap: SeriesGap;
  target?: Id;
  counterpart?: string;
}

/**
 * Les groupes où se cherchent les séries (#511, point 2) : les opérations vivantes, sans reprise, d'un
 * montant non nul, rangées par compte, sens, contrepartie et motif de paiement (`readCounterpart`),
 * chacune dans l'ordre des dates.
 *
 * - Le motif de paiement n'entre dans le groupe que s'il est stable : celui qu'une seule opération de
 *   même compte, même sens et même contrepartie porte ne compte pas.
 * - Une opération sans contrepartie lue rejoint le groupe de même compte, même sens et même motif de
 *   paiement qui en a une, quand il n'y en a qu'un ; sinon elle reste dans le sien.
 * - Une opération dont rien ne se lit n'entre dans aucun groupe : elle ne fonde aucune série.
 *
 * Seules les bancaires peuvent fonder une série ; une saisie du même groupe y est une « autre
 * opération », qui la coupe (point 3). `only`, s'il est donné, limite la lecture à un compte et un sens.
 */
function seriesGroups(ledger: Ledger, principalId: Id | undefined, only?: { accountId: Id; sign: number }): Group[] {
  ledger = lectureUnie(ledger);
  const lus: { op: Operation; sign: number; counterpart?: string; payment?: string }[] = [];
  for (const op of alive(ledger.operations)) {
    if (resumesSomething(op) || op.amount === 0) continue;
    const sign = Math.sign(op.amount);
    if (only && (op.accountId !== only.accountId || sign !== only.sign)) continue;
    const r = readCounterpart(op);
    if (!r.counterpart && !r.payment) continue;
    lus.push({ op, sign, ...r });
  }
  // Le motif de paiement stable : porté par deux opérations au moins de même compte, même sens et même contrepartie.
  const base = (l: (typeof lus)[number]) => `${l.op.accountId}|${l.sign}|${l.counterpart ?? ''}`;
  const portes = new Map<string, number>();
  for (const l of lus) if (l.payment) portes.set(`${base(l)}|${l.payment}`, (portes.get(`${base(l)}|${l.payment}`) ?? 0) + 1);
  for (const l of lus) if (l.payment && portes.get(`${base(l)}|${l.payment}`)! < 2) delete l.payment;
  // Les contreparties qui portent chaque motif de paiement stable, par compte et sens.
  const contreparties = new Map<string, Set<string>>();
  for (const l of lus) {
    if (!l.counterpart || !l.payment) continue;
    const k = `${l.op.accountId}|${l.sign}|${l.payment}`;
    contreparties.set(k, (contreparties.get(k) ?? new Set()).add(l.counterpart));
  }
  const groups = new Map<string, Group>();
  for (const l of lus) {
    let counterpart = l.counterpart;
    if (!counterpart && !l.payment) continue;
    if (!counterpart) {
      const seules = contreparties.get(`${l.op.accountId}|${l.sign}|${l.payment}`);
      if (seules?.size === 1) counterpart = [...seules][0]!;
    }
    const key = JSON.stringify([l.op.accountId, l.sign, counterpart ?? null, l.payment ?? null]);
    const g = groups.get(key) ?? { ...(counterpart ? { counterpart } : {}), ...(l.payment ? { payment: l.payment } : {}), members: [] };
    const op = l.op;
    const target = op.transferAccountId && principalId ? transferTarget(ledger, op, principalId) : undefined;
    g.members.push({ op, founds: op.origin === 'imported' && !op.oneOff && (!op.transferAccountId || !!target), ...(target ? { target } : {}), card: isCardOperation(op) });
    groups.set(key, g);
  }
  for (const g of groups.values()) g.members.sort((a, b) => byDate(a.op, b.op));
  return [...groups.values()];
}

/**
 * Les groupes où se cherchent les séries, une fois réuni ce que seul le motif de paiement sépare (#850,
 * point 3) : les opérations de même compte, même sens, même contrepartie et même montant, au centime, que
 * leurs motifs rangent dans plusieurs groupes, forment un groupe à elles quand, prises toutes ensemble,
 * elles font une seule série, et qu'aucune n'est, sans cette règle, d'une série qui la prolonge ou, à défaut,
 * d'une série plus longue (`withoutShortening`) ; sinon leurs motifs les séparent. Les opérations par carte restent où elles sont.
 */
function groupsForSeries(ledger: Ledger, principalId: Id | undefined, only?: { accountId: Id; sign: number }): Group[] {
  const groups = seriesGroups(ledger, principalId, only);
  const memes = new Map<string, { counterpart: string; members: Member[]; groups: Set<Group> }>();
  for (const g of groups) {
    if (!g.counterpart) continue;
    for (const m of g.members) {
      if (m.card) continue;
      // Le montant porte son signe : il dit aussi le sens.
      const key = JSON.stringify([m.op.accountId, g.counterpart, m.op.amount]);
      const e = memes.get(key) ?? { counterpart: g.counterpart, members: [], groups: new Set<Group>() };
      e.members.push(m);
      e.groups.add(g);
      memes.set(key, e);
    }
  }
  const candidates: FoundSeries[] = [];
  const touches = new Set<Group>();
  for (const e of memes.values()) {
    if (e.groups.size < 2) continue;
    const serie = wholeSeries(e.members.sort((a, b) => byDate(a.op, b.op)));
    if (!serie) continue;
    candidates.push({ ...serie, counterpart: e.counterpart });
    for (const g of e.groups) touches.add(g);
  }
  const reunies = withoutShortening(candidates, () => [...touches].flatMap(seriesOfGroup), true);
  if (!reunies.length) return groups;
  const parOperation = new Map(groups.flatMap((g) => g.members.map((m) => [m.op, m] as const)));
  const prises = new Set(reunies.flatMap((s) => s.ops));
  return [
    ...groups.map((g) => ({ ...g, members: g.members.filter((m) => !prises.has(m.op)) })).filter((g) => g.members.length),
    ...reunies.map((s) => ({ counterpart: s.counterpart!, members: s.ops.map((o) => parOperation.get(o)!) })),
  ];
}

/** Des opérations de même compte, même sens, même contrepartie et même motif de paiement stable (D95). */
export interface CounterpartGroup {
  counterpart?: string;
  payment?: string;
  /** Dans l'ordre des dates. */
  operations: Operation[];
}

/** Le groupement des séries (`seriesGroups`, D95), pour ce qui se constate d'autre des mêmes opérations : les automatismes proposés (#537). */
export function counterpartGroups(ledger: Ledger): CounterpartGroup[] {
  return seriesGroups(ledger, undefined).map(({ members, ...lu }) => ({ ...lu, operations: members.map((m) => m.op) }));
}

/**
 * Point 3 : les séries d'une suite d'opérations. Une série est une suite d'au moins trois opérations —
 * deux si l'écart est d'un an — qui peuvent toutes fonder une série, vers un même compte d'accueil ou
 * aucun, et se suivent dans la suite sans aucune autre entre la première et la dernière ; la plus
 * ancienne fixe les dates, et chacune des suivantes tombe à la date suivante de l'écart, à 1 jour près
 * pour une semaine, à 5 jours près sinon. Chaque opération fonde au plus une série : les séries se
 * prennent de la plus ancienne opération à la plus récente, la plus longue possible en partant de
 * chacune. Les tolérances des quatre écarts ne se recouvrent pas : la deuxième opération dit l'écart.
 * Une série mensuelle peut sauter les mêmes mois deux années de suite (`runSkippingMonths`, #513) ; à
 * longueur égale, un des quatre écarts l'emporte. `autres` : les opérations du groupe hors de la suite,
 * dont une seule à la date d'un mois manquant dit que ce mois n'est pas sauté.
 *
 * #850, point 1 : une opération ne fixe pas les dates d'une série quand la même série — le même écart —,
 * partie de l'opération suivante, va plus loin : un versement avancé n'en coupe pas la suite. Pas pour
 * les opérations par carte.
 */
function seriesOfRun(members: Member[], autres: Operation[] = []): Run[] {
  const out: Run[] = [];
  let i = 0;
  let best = longestFrom(members, i, autres);
  while (i < members.length) {
    if (!best) {
      best = longestFrom(members, ++i, autres);
      continue;
    }
    if (!members[i]!.card) {
      // La suivante est de la série : plus loin, c'est au moins autant d'opérations qu'en partant de celle-ci.
      const suivante = longestFrom(members, i + 1, autres);
      if (suivante && suivante.gap.unit === best.gap.unit && suivante.gap.interval === best.gap.interval && suivante.ops.length >= best.ops.length) {
        i++;
        best = suivante;
        continue;
      }
    }
    out.push(best);
    i += best.ops.length;
    best = longestFrom(members, i, autres);
  }
  return out;
}

/** Une série d'une suite d'opérations, vers son compte d'accueil s'il y en a un. */
type Run = Omit<FoundSeries, 'counterpart'>;

/** La plus longue série de la suite `members` qui part de sa `i`-ième opération ; `undefined` s'il n'y en a pas. */
function longestFrom(members: Member[], i: number, autres: Operation[]): Run | undefined {
  const start = members[i];
  if (!start?.founds) return undefined;
  let best: { run: Operation[]; gap: SeriesGap } | undefined;
  for (const gap of GAPS) {
    const run = [start.op];
    for (let j = i + 1; j < members.length; j++) {
      const m = members[j]!;
      if (!m.founds || m.target !== start.target) break;
      if (Math.abs(diffDays(rhythmDate(start.op.date, gap, run.length), m.op.date)) > gapTolerance(gap)) break;
      run.push(m.op);
    }
    if (run.length >= gapMinimum(gap) && (!best || run.length > best.run.length)) best = { run, gap };
  }
  const saute = runSkippingMonths(members, i, autres);
  if (saute && (!best || saute.run.length > best.run.length)) best = saute;
  return best && { ops: best.run, gap: best.gap, ...(start.target ? { target: start.target } : {}) };
}

/** La série que font toutes ces opérations, prises ensemble et seules ; `undefined` si l'une n'en est pas (#850). */
function wholeSeries(members: Member[]): Run | undefined {
  const s = longestFrom(members, 0, []);
  return s?.ops.length === members.length ? s : undefined;
}

/**
 * #513, point 6 : la plus longue série mensuelle qui saute des mois, de la suite `members` à partir de
 * `i`. Chaque opération tombe à 5 jours près d'une date du rythme mensuel de la première, une date n'en
 * portant qu'une ; les mois de ces dates sont ceux que la série porte, et chacun est servi à toutes ses
 * dates, de la première à la dernière ; chaque autre mois y tombe au moins deux fois, deux années de
 * suite, sans qu'aucune des opérations `autres` ne tombe à sa date — un mois qui ne manque qu'une année
 * est un trou, qui coupe la série. `undefined` s'il n'y en a pas.
 */
function runSkippingMonths(members: Member[], i: number, autres: Operation[]): { run: Operation[]; gap: SeriesGap } | undefined {
  const start = members[i]!;
  const mensuel = GAPS[1]!;
  const tolerance = gapTolerance(mensuel);
  const debut = parseDate(start.op.date);
  const pres = (k: number, d: ISODate) => Math.abs(diffDays(rhythmDate(start.op.date, mensuel, k), d)) <= tolerance;
  const rangs = [0];
  for (let j = i + 1; j < members.length; j++) {
    const m = members[j]!;
    if (!m.founds || m.target !== start.target) break;
    const d = parseDate(m.op.date);
    const proche = (d.y - debut.y) * 12 + (d.m - debut.m);
    const k = [proche - 1, proche, proche + 1].find((x) => pres(x, m.op.date));
    if (k === undefined || k <= rangs[rangs.length - 1]!) break;
    rangs.push(k);
  }
  const moisDe = (k: number) => ((debut.m - 1 + k) % 12) + 1;
  const servieAutrement = (k: number) => autres.some((o) => pres(k, o.date));
  for (let n = rangs.length; n >= gapMinimum(mensuel); n--) {
    const servis = new Set(rangs.slice(0, n));
    const months = [...new Set([...servis].map(moisDe))].sort((a, b) => a - b);
    if (months.length === 12) continue;
    const manques: number[] = [];
    for (let k = 1; k < rangs[n - 1]!; k++) if (!servis.has(k)) manques.push(k);
    if (manques.some((k) => months.includes(moisDe(k)))) continue;
    const sautes = manques.map(moisDe);
    if (months.length + new Set(sautes).size < 12 || sautes.some((m) => sautes.indexOf(m) === sautes.lastIndexOf(m))) continue;
    if (manques.some(servieAutrement)) continue;
    return { run: members.slice(i, i + n).map((m) => m.op), gap: { ...mensuel, months } };
  }
  return undefined;
}

/** Les opérations d'une suite rangées par ce que `key` en lit, dans l'ordre où elles paraissent. */
function gather(members: Member[], key: (op: Operation) => Cents | string): Member[][] {
  const out = new Map<Cents | string, Member[]>();
  for (const m of members) {
    const k = key(m.op);
    const g = out.get(k);
    if (g) g.push(m);
    else out.set(k, [m]);
  }
  return [...out.values()];
}

/** Les montants d'une suite d'opérations, chacun avec ses opérations, dans l'ordre où ils paraissent. */
const byAmount = (members: Member[]) => gather(members, (o) => o.amount);

/** Une de ces opérations tombe entre la première et la dernière d'une série, leurs deux jours compris : l'ordre d'un même jour ne décide de rien. */
const fallsWithin = (hors: Operation[], s: Run) => hors.some((o) => o.date >= s.ops[0]!.date && o.date <= s.ops[s.ops.length - 1]!.date);

/**
 * La série `c` prolonge-t-elle `s` ? Au même écart, elle en reprend toutes les opérations depuis sa propre
 * première, et va plus loin : un loyer augmenté, puis au motif changé. Une paire annuelle prise dans une
 * série mensuelle ne la prolonge pas.
 */
function extendsRun(c: Run, s: Run): boolean {
  const debut = c.ops[0]!.date;
  return (
    c.gap.unit === s.gap.unit &&
    c.gap.interval === s.gap.interval &&
    c.ops[c.ops.length - 1]!.date > s.ops[s.ops.length - 1]!.date &&
    s.ops.every((o) => o.date < debut || c.ops.includes(o))
  );
}

/**
 * #850, points 3 et 4 : parmi des séries `candidates` qu'une règle voudrait mettre à part, celles dont
 * aucune opération n'est, sans cette règle, d'une série plus longue (`sansRegle`) : la plus longue l'emporte,
 * sauf si la candidate la prolonge (`extendsRun`). Au point 3 (`motif`), une série que la règle couperait de
 * sa suite l'emporte aussi, même plus courte : un loyer au motif changé, puis augmenté, court encore. Pas au
 * point 4, où cette suite peut être l'opération d'un autre contrat. De la plus longue à la plus courte : une série déjà retenue ne retient plus les autres.
 */
function withoutShortening<S extends Run>(candidates: S[], sansRegle: () => Run[], motif = false): S[] {
  if (!candidates.length) return [];
  const actuelles = new Map<Operation, Run>();
  for (const s of sansRegle()) for (const o of s.ops) actuelles.set(o, s);
  const prises = new Set<Operation>();
  return candidates
    .sort((a, b) => b.ops.length - a.ops.length)
    .filter((c) => {
      const plusLongue = [...new Set(c.ops.map((o) => actuelles.get(o)))].some(
        (s) => s && ((motif && extendsRun(s, c)) || (s.ops.filter((x) => !prises.has(x)).length > c.ops.length && !extendsRun(c, s))),
      );
      if (!plusLongue) for (const o of c.ops) prises.add(o);
      return !plusLongue;
    });
}

/**
 * #850, point 4 : les séries que font les opérations au même libellé entier, chacune comme si elles
 * étaient seules, quand toutes s'y suivent à un écart régulier et que d'autres opérations de la suite
 * tombent entre elles — deux contrats du même créancier. Ce que le libellé dit d'un numéro peut aussi
 * n'être qu'un mois, qui revient d'une année à l'autre (« PAIE DE MARS ») : la série plus longue l'emporte
 * (`withoutShortening`).
 */
function seriesByLabel(members: Member[]): Run[] {
  const candidates = gather(members, (o) => o.label).flatMap((meme) => {
    if (meme.length < 2 || meme.length === members.length) return [];
    const s = wholeSeries(meme);
    if (!s) return [];
    const hors = members.filter((m) => m.op.label !== meme[0]!.op.label).map((m) => m.op);
    return fallsWithin(hors, s) ? [s] : [];
  });
  return withoutShortening(candidates, () => seriesByAmount(members));
}

/**
 * Les séries d'un groupe (#511, points 3 et 4).
 *
 * - Les opérations par carte ne fondent une série qu'avec des opérations par carte du même montant, au
 *   centime : elles se cherchent des séries montant par montant, les autres montants ne les coupant
 *   pas (point 4). Elles ne coupent pas, non plus, les séries des autres opérations du groupe.
 * - Les autres : d'abord celles d'un même libellé entier (`seriesByLabel`, #850) ; puis, sans elles, celles
 *   d'un même montant (`seriesByAmount`).
 */
function seriesOfGroup(g: Group): FoundSeries[] {
  const found: Run[] = [];
  const cartes = g.members.filter((m) => m.card);
  for (const meme of byAmount(cartes)) found.push(...seriesOfRun(meme));
  const autres = g.members.filter((m) => !m.card);
  const parLibelle = seriesByLabel(autres);
  const prises = new Set(parLibelle.flatMap((s) => s.ops));
  found.push(...parLibelle, ...seriesByAmount(autres.filter((m) => !prises.has(m.op))));
  return found.map((s) => ({ ...s, ...(g.counterpart ? { counterpart: g.counterpart } : {}) }));
}

/**
 * Les séries d'opérations d'un groupe, hors carte (#511, point 3) : les opérations d'un même montant
 * forment la série qu'elles formeraient seules quand d'autres opérations du groupe tombent entre leur
 * première et leur dernière, qui ne la coupent pas ; les séries du reste se cherchent ensuite, sans les
 * opérations déjà prises, qui n'y sont ni membres ni intrus. Un montant qui revient sauf aux mois où le
 * groupe en porte un autre ne saute pas ces mois : la série varie (#513) — sauf si cet autre montant
 * forme lui-même une telle série, comme une prime annuelle entre des paies fixes.
 */
function seriesByAmount(autres: Member[]): Run[] {
  const found: Run[] = [];
  const prises = new Set<Id>();
  const montants = byAmount(autres);
  /** Les séries de même montant entre lesquelles d'autres montants du groupe tombent. */
  const entremelees = (meme: Member[], aPart: Set<Id>) => {
    if (meme.length < 2) return [];
    const hors = autres.filter((m) => m.op.amount !== meme[0]!.op.amount).map((m) => m.op);
    return seriesOfRun(meme, hors.filter((o) => !aPart.has(o.id))).filter((s) => fallsWithin(hors, s));
  };
  const aPart = new Set(montants.flatMap((meme) => entremelees(meme, new Set())).flatMap((s) => s.ops.map((o) => o.id)));
  for (const meme of montants) {
    for (const s of entremelees(meme, aPart)) {
      found.push(s);
      for (const o of s.ops) prises.add(o.id);
    }
  }
  found.push(...seriesOfRun(autres.filter((m) => !prises.has(m.op.id))));
  return found;
}

/** Toutes les séries des groupes `groups`, dans l'ordre de leur première opération. */
function seriesOf(groups: Group[]): FoundSeries[] {
  return groups.flatMap(seriesOfGroup).sort((a, b) => byDate(a.ops[0]!, b.ops[0]!));
}

/**
 * #511, point 5 : le motif du flux d'une série, ce qui est commun à toutes ses opérations
 * (`commonLabelPattern`), et son nom, fait des mots de ce motif — pourvu que la sélection du flux
 * reconnaisse chacune d'elles (D12, D24). Sinon, le motif que propose un automatisme créé depuis
 * chacune, quand c'est le même pour toutes (D39), ou le motif commun d'une sélection (D26), s'il les
 * reconnaît toutes ; `undefined` si aucun ne les reconnaît. `matcher` : comment la sélection lit un
 * motif, celle d'un flux par défaut ; celle d'un automatisme pour un automatisme proposé (#537).
 */
export function seriesPattern(ops: Operation[], matcher: (pattern: string) => (op: Operation) => boolean = labelMatcher): { pattern: string; name?: string } | undefined {
  const commun = commonLabelPattern(ops);
  if (commun && ops.every(matcher(commun))) return { pattern: commun, name: nameFromCommonPattern(commun) };
  const propres = ops.map((o) => readLabelPattern(suggestPattern(o)));
  const pattern = propres.every((p) => p && p === propres[0]) ? propres[0] : readLabelPattern(inferSelection(ops).labelPattern);
  return pattern && ops.every(matcher(pattern)) ? { pattern } : undefined;
}

// ---------------------------------------------------------------------------
// Le flux proposé (points 2 à 5)
// ---------------------------------------------------------------------------

/**
 * Un flux proposé : un flux prévu dont le rythme peut être inconnu (point 3) — sa périodicité ne porte
 * alors que la date par laquelle passera le rythme que l'utilisateur donnera, celle de la plus ancienne
 * des opérations qui le fondent. Il ne s'enregistre pas tant que le rythme n'est pas donné (point 8).
 */
export type ProposedFlow = Omit<PlannedFlow, 'periodicity'> & { periodicity: Periodicity | { anchorDate: ISODate } };

/** Le rythme du flux proposé est-il connu ? */
export function rhythmKnown(flow: ProposedFlow): flow is PlannedFlow {
  const p = flow.periodicity;
  return 'unit' in p && 'interval' in p && Number.isInteger(p.interval) && p.interval >= 1;
}

/** Ce que le cœur propose pour des opérations désignées (points 1 à 5). */
export interface FlowProposal {
  flow: ProposedFlow;
  /** Les opérations désignées, dans l'ordre des dates : elles sont toujours proposées comme occurrences (point 6). */
  operations: Operation[];
  /** Ce qui fonde le flux (point 3) : la série qui contient toutes les opérations désignées, sinon elles ; dans l'ordre des dates. */
  founders: Operation[];
  /** L'écart de la série qui le fonde, s'il y en a une. */
  gap?: SeriesGap;
  /** D'un ordre que le plan ventile : la part des charges du compte d'accueil, par occurrence (D60, #588), que son non affecté sert d'abord. */
  charges?: AccountCharges;
}

/**
 * Point 4 : le montant de ce qui fonde le flux. Tous égaux au centime : fixe, à ce montant, sans
 * tolérance. Sinon variable, à leur moyenne au centime, avec la plus petite tolérance parmi 10 %, 20 %,
 * 30 %… qui reconnaît chacun, lue comme la sélection du flux la lit (`amountWithinTolerance`).
 */
function amountOf(founders: Operation[]): { amount: Cents; pct?: number } {
  const sign = Math.sign(founders[0]!.amount);
  const abs = founders.map((o) => Math.abs(o.amount));
  if (abs.every((a) => a === abs[0])) return { amount: founders[0]!.amount };
  const amount = sign * Math.round(abs.reduce((s, a) => s + a, 0) / abs.length);
  let pct = 10;
  while (!abs.every((a) => amountWithinTolerance({ amount, amountTolerance: { pct }, variable: true }, sign * a).ok)) pct += 10;
  return { amount, pct };
}

/** Les lignes de premier niveau de chaque opération, lues une fois. */
type TopLines = (opId: Id) => AllocationLine[];

function topLinesOf(ledger: Ledger, opIds: Set<Id>): TopLines {
  const par = new Map<Id, AllocationLine[]>();
  for (const s of liveSubOperations(ledger.subOperations, opIds)) {
    if (s.parentId) continue;
    const line: AllocationLine = { ...(s.categoryId ? { categoryId: s.categoryId } : {}), ...(s.tirelireId ? { tirelireId: s.tirelireId } : {}), share: { ...s.share } };
    par.set(s.operationId, [...(par.get(s.operationId) ?? []), line]);
  }
  return (opId) => par.get(opId) ?? [];
}

const lineKey = (l: AllocationLine) => JSON.stringify([l.categoryId ?? null, l.tirelireId ?? null, l.share]);

/**
 * Point 2 : la ventilation que portent les opérations, part pour part — la catégorie, la tirelire et
 * la part de chaque ligne de premier niveau (D24, D27). Pour plusieurs opérations, celle que portent
 * toutes, la même ; sinon aucune. Une opération qui n'en porte aucune n'en donne aucune : rien n'est
 * supposé (principe 4.4) ; des parts qui ne portent ni catégorie ni tirelire n'en sont pas une. La
 * catégorie que la banque suggère n'en est pas une (#230).
 */
function commonVentilation(ops: Operation[], lines: TopLines): AllocationLine[] {
  const first = lines(ops[0]!.id);
  if (!first.some((l) => l.categoryId || l.tirelireId)) return [];
  const key = first.map(lineKey).sort().join('\n');
  return ops.every((o) => lines(o.id).map(lineKey).sort().join('\n') === key) ? first.map((l) => ({ ...l, share: { ...l.share } })) : [];
}

/**
 * Point 2 : le nom tiré du libellé, par les mots qu'en garde le motif (`suggestPattern`, `inferSelection`) :
 * le même pour toutes les opérations d'une série, si bien que le flux d'une opération d'une série
 * porte le nom de celui de la série (point 7).
 */
function nameFromPattern(pattern: string): string {
  return pattern.split('.*').join(' ');
}

/**
 * Ce que le budget demande à chaque occurrence d'un ordre de rythme `rythme` vers le compte de
 * `transfer` : la dotation mensuelle de chaque tirelire et la part des charges du compte (#588), multipliées par l'équivalent en mois du rythme
 * (`monthsOf`, D47) — trois mois pour un trimestre. Le plan compare un ordre par son équivalent mensuel,
 * parts fixes comprises (point 10) : la ventilation qu'il propose pour un ordre de 900 € par trimestre,
 * quand le budget demande 300 € par mois, est d'une part fixe de 900 €, que la comparaison ramène à
 * 300 € par mois, sans écart. Un ordre mensuel, ou sans série, garde ce que le plan propose (#434).
 */
function perOccurrence(transfer: PlanTransfer, rythme: Periodicity | undefined): PlanTransfer {
  const mois = rythme ? monthsOf(rythme) : 1;
  if (mois === 1) return transfer;
  const parOccurrence = (montant: Cents) => Math.round(montant * mois);
  const lines = transfer.charges?.lines.map((l) => ({ ...l, amount: parOccurrence(l.amount) }));
  return {
    ...transfer,
    breakdown: transfer.breakdown.map((b) => ({ ...b, cruise: parOccurrence(b.cruise) })),
    ...(transfer.charges && lines ? { charges: { ...transfer.charges, lines, amount: lines.reduce((s, l) => s + l.amount, 0) } } : {}),
  };
}

/**
 * Points 2 à 5 : le flux que proposent des opérations désignées `d`, fondé par `founders` — la série
 * `gap` qui les contient toutes, ou elles. Un seul code pour le flux d'une opération, de plusieurs, et
 * d'une série du repérage (principe 13).
 *
 * - Son compte est celui des opérations ; son genre, un revenu pour un crédit, une charge fixe pour un
 *   débit, l'ordre permanent pour un virement du principal vers un compte d'accueil (D57) ; son motif,
 *   celui de la désignation (D39) ; sa ventilation, celle que portent les opérations désignées (D24).
 * - Fondé par une série : son écart pour rythme, sa fenêtre (1 jour pour une semaine, 5 sinon). Sans
 *   série : rythme inconnu, fenêtre de 5 jours ; un ordre, lui, est mensuel (D60).
 * - Son montant et sa tolérance, ceux de ce qui le fonde (point 4).
 * - Son rythme passe par la date de la plus ancienne des opérations qui le fondent.
 * - L'ordre (point 5) est décrit comme celui que l'écran Plan enregistre (`newStandingOrder`) : nom,
 *   fenêtre et tolérance d'un ordre que le plan propose, la tolérance du point 4 si elle est plus
 *   large ; sa ventilation, celle que le plan propose pour ce montant si le budget y demande un ordre —
 *   le plan lu à `today` (D52), ce qu'il demande compté par occurrence (`perOccurrence`) —, celle des
 *   opérations sinon.
 * - `corrected`, s'il est donné, est le montant que l'utilisateur valide, en positif, du sens des
 *   opérations : la ventilation que le plan propose se recalcule pour lui (#434, point 3).
 */
function buildProposal(ledger: Ledger, d: Designation, founders: Operation[], gap: SeriesGap | undefined, id: Id, plan: () => Plan, lines: TopLines, corrected?: Cents): FlowProposal {
  const anchorDate = founders[0]!.date;
  const constat = amountOf(founders);
  const amount = corrected === undefined ? constat.amount : Math.sign(founders[0]!.amount) * corrected;
  const pct = constat.pct;
  const ventilation = () => commonVentilation(d.ops, lines);
  const rythme = gap ? { interval: gap.interval, unit: gap.unit, anchorDate, ...(gap.months ? { months: [...gap.months] } : {}) } : undefined;
  let flow: ProposedFlow;
  let charges: AccountCharges | undefined;
  if (d.target && d.principalId) {
    const compte = ledger.accounts.find((a) => a.id === d.target)!;
    const lu = plan();
    const transfer = lu.transfers.find((t) => t.accountId === d.target);
    const demande = transfer?.proposal ? perOccurrence(transfer, rythme) : undefined;
    const allocation = demande ? proposedOrderAllocation(lu, demande, -amount) : ventilation();
    if (demande?.charges) charges = { amount: demande.charges.amount, lines: demande.charges.lines };
    const ordre = newStandingOrder(d.principalId, { id: compte.id, name: compte.name }, id, -amount, anchorDate, allocation, d.pattern);
    flow = { ...ordre, ...(rythme ? { periodicity: rythme } : {}), ...(pct !== undefined ? { variable: true, amountTolerance: { pct: Math.max(pct, ordre.amountTolerance?.pct ?? 0) } } : {}) };
  } else {
    const allocation = ventilation();
    flow = {
      id,
      name: d.name ?? nameFromPattern(d.pattern),
      kind: amount > 0 ? 'income' : 'fixedCharge',
      amount,
      accountId: d.ops[0]!.accountId,
      periodicity: rythme ?? { anchorDate },
      dateWindowDays: gap ? gapTolerance(gap) : 5,
      labelPattern: d.pattern,
      ...(pct !== undefined ? { variable: true, amountTolerance: { pct } } : {}),
      ...(allocation.length ? { action: { allocation } } : {}),
    };
  }
  return { flow, operations: d.ops, founders, ...(gap ? { gap } : {}), ...(charges ? { charges } : {}) };
}

/**
 * Points 1 à 5 : le flux que l'historique propose pour les opérations `operationIds`, désignées
 * ensemble — une seule, ou plusieurs —, d'identifiant `id`, le plan lu à `today` (D52) pour un ordre ;
 * `undefined` si elles ne peuvent pas devenir un flux (point 1). Ce qui le fonde est la série qui les
 * contient toutes, s'il y en a une (le repérage, `detectSeries`), sinon elles : si bien que le flux
 * proposé pour une opération d'une série est celui de la série, sa ventilation exceptée (point 7). Un
 * virement qu'aucune série ne fonde, vers un compte où le budget demande un ordre, donne l'ordre de
 * #434 (`orderFromTransfer`). `amount`, s'il est donné, est le montant que l'utilisateur valide, en
 * positif (`buildProposal`). Rien ne s'écrit (I10).
 */
export function flowFromOperations(ledger: Ledger, operationIds: Id[], today: ISODate, id: Id, amount?: Cents): FlowProposal | undefined {
  if (amount !== undefined && amount <= 0) return undefined;
  const sources = sourcesOf(ledger, operationIds);
  if (!sources) return undefined;
  const { ss, principalId } = sources;
  const first = ss[0]!.op;
  // La série qui les contient toutes : seul le groupe de la première peut la porter (#511, point 5).
  const groupe = groupsForSeries(ledger, principalId, { accountId: first.accountId, sign: Math.sign(first.amount) }).find((g) => g.members.some((m) => m.op.id === first.id));
  const serie = groupe && seriesOfGroup(groupe).find((s) => ss.every(({ op }) => s.ops.some((x) => x.id === op.id)));
  const motif = serie && seriesPattern(serie.ops);
  const d: Designation | undefined =
    serie && motif
      ? { ops: ss.map((s) => s.op), pattern: motif.pattern, ...(motif.name ? { name: motif.name } : {}), ...(ss[0]!.target ? { target: ss[0]!.target } : {}), ...(principalId ? { principalId } : {}) }
      : designationOf(ss, principalId);
  if (!d) return undefined;
  let plan: Plan | undefined;
  const fondee = serie && motif ? serie : undefined;
  return buildProposal(ledger, d, fondee?.ops ?? d.ops, fondee?.gap, id, () => (plan ??= computePlan(ledger, today)), topLinesOf(ledger, new Set(d.ops.map((o) => o.id))), amount);
}

/** Pourquoi des cibles concernées ne donnent, ensemble, aucun flux (#457, point 3). */
export type FlowTargetsRefusal = 'accountOrSign' | 'transfers' | 'pattern';

/** Le flux d'une sélection (#457, point 3) : les cibles concernées, et le flux qu'elles donnent ensemble, ou pourquoi aucun. */
export interface FlowForTargets {
  /** Les cibles pour lesquelles le cœur propose un flux, chacune seule (point 1), dans l'ordre des cibles. */
  concerned: Id[];
  /** Le flux que proposent les cibles concernées, désignées ensemble ; absent sans cible concernée ou s'il y a un refus. */
  proposal?: FlowProposal;
  /**
   * Des cibles sont concernées, mais ne donnent ensemble aucun flux : elles ne sont pas toutes du même
   * compte et du même sens (`accountOrSign`) ; elles mêlent des virements vers des comptes d'accueil et
   * d'autres opérations, ou des virements vers plusieurs comptes (`transfers`) ; aucun motif de libellé
   * ne les reconnaît toutes (`pattern`).
   */
  refusal?: FlowTargetsRefusal;
}

/**
 * #457, point 3 : parmi les cibles `targetIds` d'une action groupée, celles qui sont concernées — le
 * cœur propose un flux pour chacune seule (point 1) — et le flux qu'elles proposent, désignées ensemble
 * (`flowFromOperations`), ou la raison pour laquelle elles n'en donnent aucun. Les autres cibles ne
 * sont pas touchées : une saisie ou une opération déjà reprise qui se glisse dans la sélection ne la
 * fait pas refuser. Sans cible concernée, ni flux ni refus. Rien ne s'écrit (I10).
 */
export function flowForTargets(ledger: Ledger, targetIds: Id[], today: ISODate, id: Id): FlowForTargets {
  ledger = lectureUnie(ledger);
  const wanted = new Set(targetIds);
  const principalId = principalOf(ledger);
  const sources: Source[] = [];
  for (const op of alive(ledger.operations)) {
    if (!wanted.has(op.id)) continue;
    const s = sourceOf(ledger, op, principalId);
    if (s) sources.push(s);
  }
  if (!sources.length) return { concerned: [] };
  const order = new Map(targetIds.map((t, i) => [t, i]));
  const concerned = sources.map((s) => s.op.id).sort((a, b) => order.get(a)! - order.get(b)!);
  const first = sources[0]!;
  if (sources.some((s) => s.op.accountId !== first.op.accountId || Math.sign(s.op.amount) !== Math.sign(first.op.amount))) return { concerned, refusal: 'accountOrSign' };
  if (sources.some((s) => s.target !== first.target)) return { concerned, refusal: 'transfers' };
  const proposal = flowFromOperations(ledger, concerned, today, id);
  return proposal ? { concerned, proposal } : { concerned, refusal: 'pattern' };
}

// ---------------------------------------------------------------------------
// Le repérage (point 7)
// ---------------------------------------------------------------------------

/** Une série que le repérage trouve : ses opérations, dans l'ordre des dates, et le flux qu'elle deviendrait. */
export interface DetectedSeries {
  operations: Operation[];
  gap: SeriesGap;
  flow: PlannedFlow;
  /** La contrepartie de la série (`readCounterpart`, #511) ; absente quand aucune de ses opérations n'en porte. */
  counterpart?: string;
}

/**
 * Point 7 : toutes les séries des opérations importées, sans que l'utilisateur ait rien désigné, chacune
 * avec les opérations qui la fondent et le flux qu'elle deviendrait — celui que propose
 * `flowFromOperations` pour toutes ses opérations, par le même code (`buildProposal`). Les opérations
 * qu'un flux reprend déjà ne fondent aucune série. Le même historique rend la même liste, dans le même
 * ordre : par la date de la première opération, puis par ce que la banque en écrit (`byDate`) ; l'identifiant du flux, tiré
 * de cette opération, ne sert qu'à le désigner tant qu'il n'est pas enregistré : l'application lui en
 * donne un nouveau avant de l'enregistrer (`recordFlowFromOperations`). Sans opération
 * importée, la liste est vide ; sans budget ni tirelire, elle se rend quand même (I3). Le plan, lu à
 * `today`, ne se calcule qu'une fois, et seulement pour un ordre. Rien ne s'écrit (I10).
 */
export function detectSeries(ledger: Ledger, today: ISODate): DetectedSeries[] {
  const principalId = principalOf(ledger);
  const series = seriesOf(groupsForSeries(ledger, principalId)).flatMap((s) => {
    const motif = seriesPattern(s.ops);
    return motif ? [{ ...s, ...motif }] : [];
  });
  let plan: Plan | undefined;
  const lu = () => (plan ??= computePlan(ledger, today));
  const lines = topLinesOf(ledger, new Set(series.flatMap((s) => s.ops.map((o) => o.id))));
  return series.map((s) => {
    const d: Designation = { ops: s.ops, pattern: s.pattern, ...(s.name ? { name: s.name } : {}), ...(s.target ? { target: s.target } : {}), ...(principalId ? { principalId } : {}) };
    const { flow } = buildProposal(ledger, d, s.ops, s.gap, `serie-${s.ops[0]!.id}`, lu, lines);
    return { operations: s.ops, gap: s.gap, flow: flow as PlannedFlow, ...(s.counterpart ? { counterpart: s.counterpart } : {}) };
  });
}

// ---------------------------------------------------------------------------
// Les occurrences (point 6)
// ---------------------------------------------------------------------------

/** Une opération proposée comme occurrence d'un flux (point 6). */
export interface HistoryOccurrence {
  operation: Operation;
  /** La date du rythme qui lui est proposée ; absente au rythme inconnu. */
  expectedDate?: ISODate;
  /** L'écart de jours, en valeur absolue, entre l'opération et cette date. */
  days?: number;
  /** L'écart de montant : celui de l'opération, moins celui du flux. */
  gap: Cents;
  /** Désignée par l'utilisateur : proposée que le flux la reconnaisse ou non. */
  designated: boolean;
  /**
   * Le mois (1 à 12) de l'occurrence de cette opération désignée, que le rythme du flux ne porte pas
   * (#550, point 5) : elle reste montrée, sans occurrence à reprendre ; cochée, elle fait refuser
   * l'enregistrement (`uncheckedMonthRefusal`).
   */
  uncheckedMonth?: number;
}

/**
 * #550, point 5 : le mois où tombe l'occurrence d'une opération du `date` — la date la plus proche du même
 * rythme mensuel, lu sans sa liste ; à égalité, la plus ancienne —, quand la liste ne le porte pas ;
 * `undefined` s'il est porté, ou si le rythme n'a pas de liste.
 */
function uncheckedMonthOf(p: Periodicity, date: ISODate): number | undefined {
  if (!p.months) return undefined;
  let proche: ISODate | undefined;
  for (const d of rhythmDates(p.anchorDate, { interval: p.interval, unit: p.unit }, addDays(date, -31), addDays(date, 31)))
    if (!proche || Math.abs(diffDays(date, d)) < Math.abs(diffDays(date, proche))) proche = d;
  return proche && !monthCarried(p, proche) ? parseDate(proche).m : undefined;
}

/**
 * #550, point 5 : le refus d'enregistrer le flux `flow` avec les reprises `operationIds`, quand l'une est
 * d'un mois que le flux ne porte pas ; il nomme chacune, sa date et son mois. Vide si aucune.
 */
export function uncheckedMonthRefusal(ledger: Ledger, flow: ProposedFlow, operationIds: Id[]): string {
  if (!rhythmKnown(flow)) return '';
  const ids = new Set(operationIds);
  const dites = alive(ledger.operations)
    .filter((o) => ids.has(o.id))
    .sort(byDate)
    .flatMap((o) => {
      const m = uncheckedMonthOf(flow.periodicity, o.date);
      return m === undefined ? [] : [`« ${o.label} » du ${shortDate(o.date)} (${MONTHS_FR[m - 1]})`];
    });
  if (!dites.length) return '';
  return dites.length > 1
    ? `Ces opérations cochées sont de mois que le flux ne porte pas : ${dites.join(', ')}. Décochez-les, ou cochez leur mois.`
    : `Cette opération cochée est d’un mois que le flux ne porte pas : ${dites[0]}. Décochez-la, ou cochez son mois.`;
}

/**
 * Point 6 : les opérations proposées comme occurrences du flux `flow` — celui qu'on propose, ou celui
 * que l'utilisateur corrige (rythme, montant, tolérance, motif, fenêtre) —, sur tout l'historique
 * importé, avant comme après les opérations qui le fondent. Ce sont celles que sa sélection reconnaît
 * (D12, D24) : bancaires, vivantes, sans reprise, de son compte et de son sens, au libellé reconnu par
 * son motif, au montant dans sa tolérance, à une date dans sa fenêtre autour d'une date de son rythme,
 * qui passe par l'ancrage de sa périodicité (la plus ancienne des opérations qui le fondent), vers
 * l'avant comme vers l'arrière. Une opération n'est proposée que pour une date, et une date qu'à une
 * opération : les plus proches (`serveNearest`). Les opérations désignées `designatedIds` sont
 * proposées avec les autres : celles que le flux ne reconnaît pas, à la date libre de son rythme la
 * plus proche ; au rythme inconnu, elles seules, sans date. Une opération dont l'occurrence tombe dans un
 * mois que le rythme ne porte pas n'est proposée pour aucune date : désignée, elle reste montrée en le
 * disant (`uncheckedMonth`) ; sinon, elle ne l'est pas (#550, point 5). Dans l'ordre des dates ; aucune
 * n'est reprise (I10).
 */
export function historyOccurrences(ledger: Ledger, flow: ProposedFlow, designatedIds: Id[]): HistoryOccurrence[] {
  ledger = lectureUnie(ledger);
  const wanted = new Set(designatedIds);
  const designated = alive(ledger.operations).filter((o) => wanted.has(o.id));
  const horsMois = new Map<Id, number>();
  const out = (taken: Map<Id, { date: ISODate; days: number }>, ops: Operation[]): HistoryOccurrence[] =>
    ops.sort(byDate).map((operation) => {
      const t = taken.get(operation.id);
      return { operation, ...(t ? { expectedDate: t.date, days: t.days } : {}), gap: operation.amount - flow.amount, designated: wanted.has(operation.id), ...(horsMois.has(operation.id) ? { uncheckedMonth: horsMois.get(operation.id)! } : {}) };
    });
  if (!rhythmKnown(flow)) return out(new Map(), designated);
  const p = flow.periodicity;
  for (const o of designated) {
    const m = uncheckedMonthOf(p, o.date);
    if (m !== undefined) horsMois.set(o.id, m);
  }
  const motif = readLabelPattern(flow.labelPattern);
  // Sans motif, la sélection ne lit pas le libellé : celle du rapprochement non plus (`proposeMatches`).
  const reconnait = motif ? labelMatcher(motif) : () => true;
  const sign = Math.sign(flow.amount);
  const fenetre = Math.max(0, flow.dateWindowDays);
  const reconnues = alive(ledger.operations).filter(
    (o) =>
      o.origin === 'imported' &&
      !resumesSomething(o) &&
      o.accountId === flow.accountId &&
      o.amount !== 0 &&
      Math.sign(o.amount) === sign &&
      (!flow.activeFrom || o.date >= flow.activeFrom) &&
      (!flow.activeTo || o.date <= flow.activeTo) &&
      amountWithinTolerance(flow, o.amount).ok &&
      reconnait(o) &&
      uncheckedMonthOf(p, o.date) === undefined,
  );
  const taken = new Map<Id, { date: ISODate; days: number }>();
  if (reconnues.length) {
    const dates = reconnues.map((o) => o.date).sort();
    const slots = rhythmDates(p.anchorDate, p, addDays(dates[0]!, -fenetre), addDays(dates[dates.length - 1]!, fenetre)).map((date) => ({ date }));
    for (const [opId, { slot, days }] of serveNearest(reconnues, slots, fenetre)) taken.set(opId, { date: slot.date, days });
  }
  const restantes = designated.filter((o) => !taken.has(o.id) && !horsMois.has(o.id));
  if (restantes.length) {
    // Les dates prises sont entre les bornes : au-delà, n + 1 dates libres de chaque côté suffisent à n opérations.
    const pris = new Set([...taken.values()].map((t) => t.date));
    const dates = [...restantes.map((o) => o.date), ...pris].sort();
    const libres = rhythmAround(p.anchorDate, p, dates, restantes.length + 1).filter((s) => !pris.has(s.date));
    for (const [opId, { slot, days }] of serveNearest(restantes, libres)) taken.set(opId, { date: slot.date, days });
  }
  const proposees = new Map(reconnues.filter((o) => taken.has(o.id)).map((o) => [o.id, o]));
  for (const o of designated) proposees.set(o.id, o);
  return out(taken, [...proposees.values()]);
}

// ---------------------------------------------------------------------------
// Enregistrer (point 8)
// ---------------------------------------------------------------------------

/**
 * Point 8 : enregistrer le flux `flow`, tel que l'utilisateur l'a corrigé, et, dans le même geste, les
 * reprises `resumptionIds` qu'il désigne parmi les occurrences proposées (point 6) : un seul bloc, à
 * écrire tel quel, ou rien — `undefined` si le rythme est inconnu, si le montant est nul, si un flux
 * porte déjà son identifiant (c'est un flux nouveau, qui n'en réécrit aucun), ou si une des opérations
 * ne peut pas reprendre une occurrence du flux (bancaire, vivante, sans reprise, de son compte et de son
 * sens, et d'un mois que son rythme porte, #550).
 *
 * Le flux s'ancre sur la plus ancienne occurrence que l'utilisateur valide (D60) : la date de son
 * rythme proposé — celui du point 6, qui passe par l'ancrage proposé, la plus ancienne des opérations
 * qui le fondent — que reprend la plus ancienne opération désignée, et non la date de cette opération,
 * car une occurrence se désigne par son flux et sa date (D88) ; sans reprise désignée, sur l'ancrage
 * proposé. À partir de son ancrage, le flux enregistré a donc les dates du rythme proposé, sauf quand
 * cet ancrage est un jour qu'un mois plus court a ramené (le 30 novembre d'un rythme du 31) : ce jour
 * devient celui des dates suivantes, comme pour tout ancrage (D47). Chaque opération désignée reprend
 * l'occurrence du flux enregistré qui lui est la plus proche, une occurrence n'étant reprise qu'une
 * fois (`serveNearest`), désignée par son flux et sa date (D88), comme une occurrence confirmée
 * (`applyMatch`) : rapprochée, ou verrouillée si elle l'était (D22) ; la ventilation du flux si elle
 * n'en porte pas, la sienne sinon. Un virement seul, enregistré avec lui-même pour seule reprise, est
 * sa propre plus ancienne occurrence, et donne ce que #434 enregistre (`recordOrderFromTransfer`).
 * Rien ne s'écrit ici (I10).
 */
export function recordFlowFromOperations(ledger: Ledger, flow: ProposedFlow, resumptionIds: Id[]): { flow: PlannedFlow; patch: Patch } | undefined {
  let nouveau: PlannedFlow | undefined;
  const patch = surLectureUnie(ledger, (l) => {
    const r = fluxEtReprises(l, flow, resumptionIds);
    nouveau = r?.flow;
    return r?.patch ?? emptyPatch();
  });
  return nouveau && { flow: nouveau, patch };
}

function fluxEtReprises(ledger: Ledger, flow: ProposedFlow, resumptionIds: Id[]): { flow: PlannedFlow; patch: Patch } | undefined {
  if (!rhythmKnown(flow) || flow.amount === 0 || ledger.plannedFlows.some((f) => f.id === flow.id)) return undefined;
  const ids = new Set(resumptionIds);
  const ops = alive(ledger.operations).filter((o) => ids.has(o.id));
  if (ops.length !== ids.size) return undefined;
  if (ops.some((o) => o.origin !== 'imported' || resumesSomething(o) || o.accountId !== flow.accountId || Math.sign(o.amount) !== Math.sign(flow.amount))) return undefined;
  const propose = flow.periodicity;
  if (ops.some((o) => uncheckedMonthOf(propose, o.date) !== undefined)) return undefined;
  ops.sort(byDate);
  const patch = emptyPatch();
  if (!ops.length) return { flow: { ...flow, periodicity: { ...propose } }, patch };
  // Les occurrences du rythme proposé que reprennent les opérations désignées, chacune la plus proche :
  // l'ancrage est la plus ancienne, la plus ancienne occurrence que l'utilisateur valide (D60).
  const validees = serveNearest(ops, rhythmAround(propose.anchorDate, propose, ops.map((o) => o.date), ops.length + 1));
  if (validees.size !== ops.length) return undefined;
  const anchorDate = [...validees.values()].map((v) => v.slot.date).sort()[0]!;
  const nouveau: PlannedFlow = { ...flow, periodicity: { ...propose, anchorDate } };
  const dates = occurrencesBetween(nouveau.periodicity, anchorDate, rhythmDate(ops[ops.length - 1]!.date, nouveau.periodicity, stepsFor(nouveau.periodicity, ops.length + 1))).map((date) => ({ date }));
  const sous = new Map<Id, Ledger['subOperations']>();
  for (const s of ledger.subOperations) if (ids.has(s.operationId)) sous.set(s.operationId, [...(sous.get(s.operationId) ?? []), s]);
  const servies = serveNearest(ops, dates);
  if (servies.size !== ops.length) return undefined;
  for (const op of ops) {
    const reduit: Ledger = { ...ledger, operations: [op], subOperations: sous.get(op.id) ?? [], plannedFlows: [nouveau] };
    const p = applyMatch(reduit, { operationId: op.id, flowId: nouveau.id, expectedDate: servies.get(op.id)!.slot.date, expectedAmount: nouveau.amount, score: 1, auto: false, reasons: [] });
    patch.operations.push(...p.operations);
    patch.subOperations.push(...p.subOperations);
    patch.removedSubOperations!.push(...(p.removedSubOperations ?? []));
  }
  return { flow: nouveau, patch };
}
