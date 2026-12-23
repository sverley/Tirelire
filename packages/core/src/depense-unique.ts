/**
 * La dépense qui n'arrive qu'une fois (#592, D50 amendée) : un besoin à échéance, ou un flux, dont la fin
 * de validité (`activeTo`) est la date de son ancrage, sa première occurrence (D48). Rien de neuf ne se
 * stocke : le rythme d'un tel besoin compte autant de mois que sa répartition compte de périodes, et sa
 * croisière (D29) est alors le montant réparti de sa déclaration à sa date.
 *
 * Ici : ce qui la reconnaît, sa répartition, la correction qui la refait, et le prélèvement qui la paie.
 */
import { alive, flowTirelire, needName, type Cents, type Id, type ISODate, type Ledger, type Need, type Periodicity, type PlannedFlow } from './model.js';
import { addDays, addUnits, maxDate, shortDate } from './dates.js';
import { divideCents } from './money.js';
import { budgetPeriodContaining, monthCarried, nextPeriod, occurrencesBetween, periodsUntil, type Period } from './periods.js';

/**
 * Un besoin à échéance ou un flux « une seule fois » : sa fin de validité est sa première occurrence. Un besoin
 * qui vaut depuis un cycle ou plus avant elle se répète (D50, #591) : celui d'une dépense unique compte ses
 * périodes, et un cycle avant sa date tombe avant son début.
 */
export function isOnce(x: { kind?: string; tirelireId?: Id; periodicity?: Periodicity; activeFrom?: ISODate; activeTo?: ISODate }): boolean {
  if (x.kind === 'recurring' || x.kind === 'goal' || x.kind === 'payout') return false;
  if (!x.periodicity || x.activeTo !== x.periodicity.anchorDate || !monthCarried(x.periodicity, x.activeTo)) return false;
  // `tirelireId` : un besoin ; un flux porte sa tirelire dans son action.
  return !(x.tirelireId && x.activeFrom && cycleSince(x.periodicity, x.activeFrom));
}

/**
 * L'occurrence d'un cycle avant l'ancrage tombe-t-elle à `start` ou après ? Celle qui tombe à `start` même ne
 * compte pas au dernier jour d'un mois de moins de 31 jours : un projet dont les périodes commencent le 29, le
 * 30 ou le 31 en ouvre une le 28 février, et une dépense au 28 mars n'y tient qu'une période.
 */
function cycleSince({ interval, unit, anchorDate }: Periodicity, start: ISODate): boolean {
  const avant = addUnits(anchorDate, -interval, unit);
  return avant > start || (avant === start && (start.endsWith('-31') || !addDays(start, 1).endsWith('-01')));
}

/** Ce qu'une dépense unique dit à la place d'un rythme et d'une période de validité. */
export const onceLabel = (date: ISODate): string => `une seule fois, le ${shortDate(date)}`;

/**
 * Le dernier jour où une opération peut réaliser une occurrence du flux : sa fin de validité (D23) ; pour un
 * flux unique, la fin de la fenêtre de sa seule occurrence (D12), qui reconnaît ainsi un paiement en retard.
 */
export function lastMatchDate(f: PlannedFlow): ISODate | undefined {
  return f.activeTo && isOnce(f) ? addDays(f.activeTo, f.dateWindowDays) : f.activeTo;
}

/** Ce qu'une dépense unique demande : dès quand, sur combien de périodes, et combien par période. */
export interface OnceReading {
  /** Le premier jour de la première période qui la dote. */
  from: ISODate;
  /** Les périodes qui la dotent, de celle-là à celle de sa date, comprises. */
  periods: number;
  /** Sa dotation par période ; celle de la période de sa date porte le reste d'arrondi (D29). */
  perPeriod: Cents;
}

/** La première période qui commence à cette date ou après. */
export function firstPeriodFrom(date: ISODate, startDay: number): Period {
  const p = budgetPeriodContaining(date, startDay);
  return p.start < date ? nextPeriod(p, startDay) : p;
}

/**
 * La répartition d'un montant de `start` à `date` : une période dote un besoin en vigueur à son premier jour
 * (D50), dans une tirelire ouverte ce jour-là. Quand aucune ne commence entre les deux, la seule période de
 * `start` : rien ne se dote, et le manque s'annonce.
 */
function spread(ledger: Ledger, amount: Cents, date: ISODate, start: ISODate): OnceReading {
  const { periodStartDay } = ledger.settings;
  const dotee = firstPeriodFrom(start, periodStartDay);
  const p = dotee.start <= date ? dotee : budgetPeriodContaining(start, periodStartDay);
  const periods = Math.max(1, periodsUntil(p, date, periodStartDay));
  return { from: p.start, periods, perPeriod: divideCents(amount, periods) };
}

const opening = (ledger: Ledger, tirelireId: Id | undefined): ISODate | undefined => alive(ledger.tirelires).find((t) => t.id === tirelireId)?.openingDate;

/**
 * Le besoin clos à `end`, ce jour compris, quand une nouvelle version le suit (D50, #591, point 6). Une
 * échéance répétée close le jour de son ancrage aurait les champs d'une dépense unique : son ancrage recule
 * alors d'un cycle — d'autant de cycles qu'il en faut pour garder son jour, un 31 ou un 29 février —, et elle
 * finit sur une occurrence qui n'est plus son ancrage. Son début s'écrit, celui de sa tirelire à défaut, pour
 * qu'aucune occurrence d'avant ne se lise. Si une occurrence de plus tombait dans sa validité, plus longue
 * que son cycle, son reste d'arrondi (D29) et ses échéances changeraient : l'ancrage ne bouge pas, et le début
 * écrit suffit à la dire répétée (`isOnce`). Quand il n'y suffit pas, l'occurrence d'avant tombant à ce début
 * même, le début s'écrit au premier jour de la première période dotée (D50), et l'ancrage recule.
 */
export function closeNeed(ledger: Ledger, n: Need, end: ISODate): Need {
  const closed: Need = { ...n, activeTo: end };
  if (isOnce(n) || !isOnce(closed)) return closed;
  const { interval, unit, anchorDate } = n.periodicity!;
  let cycles = 1;
  const recule = () => addUnits(anchorDate, -cycles * interval, unit);
  while (addUnits(recule(), cycles * interval, unit) !== anchorDate) cycles++;
  const periodicity: Periodicity = { ...n.periodicity!, anchorDate: recule() };
  const ouverte = opening(ledger, n.tirelireId) ?? n.activeFrom ?? anchorDate;
  const activeFrom = maxDate(n.activeFrom ?? ouverte, ouverte);
  const sansOccurrence = (start: ISODate) => !occurrencesBetween(periodicity, start, addDays(anchorDate, -1)).length;
  if (sansOccurrence(activeFrom)) return { ...closed, periodicity, activeFrom };
  const dated: Need = { ...closed, activeFrom };
  const dotee = firstPeriodFrom(activeFrom, ledger.settings.periodStartDay).start;
  return isOnce(dated) && sansOccurrence(dotee) ? { ...closed, periodicity, activeFrom: dotee } : dated;
}

/**
 * Ce que demande une dépense unique déclarée à `asOf`, avant d'enregistrer, ou ce qui la refuse. `tirelireId` :
 * la tirelire qui existe déjà et qui la portera ; sans elle, une tirelire ouverte au début de la période.
 */
export function readOnce(ledger: Ledger, asOf: ISODate, amount: Cents | undefined, date: ISODate | '', tirelireId?: Id): { ok: true; reading: OnceReading } | { ok: false; message: string } {
  const non = (message: string) => ({ ok: false as const, message });
  if (amount === undefined || amount <= 0) return non('Indiquez le montant de la dépense.');
  if (!date) return non('Indiquez la date de la dépense.');
  if (date < asOf) return non(`La date de la dépense est passée : choisissez-la à partir du ${shortDate(asOf)}.`);
  const periode = budgetPeriodContaining(asOf, ledger.settings.periodStartDay).start;
  return { ok: true, reading: spread(ledger, amount, date, maxDate(periode, opening(ledger, tirelireId) ?? periode)) };
}

/** La répartition d'un besoin unique, telle qu'il la porte : son rythme compte ses périodes. */
const rhythm = (periods: number, anchorDate: ISODate): Periodicity => ({ interval: periods, unit: 'month', anchorDate });

/** Le besoin unique que déclare une saisie lue par `readOnce`. */
export function onceValidity(reading: OnceReading, date: ISODate): Pick<Need, 'periodicity' | 'activeFrom' | 'activeTo'> {
  return { periodicity: rhythm(reading.periods, date), activeFrom: reading.from, activeTo: date };
}

/** Le rythme et la validité d'un flux unique, à sa date : sa seule occurrence y tombe. */
export function onceFlow(f: PlannedFlow, date: ISODate): PlannedFlow {
  const { activeFrom, ...sans } = f;
  const { months: _mois, ...rythme } = f.periodicity;
  return { ...sans, periodicity: { ...rythme, anchorDate: date }, ...(activeFrom && activeFrom <= date ? { activeFrom } : {}), activeTo: date };
}

/** Ce que demande un besoin unique tel qu'il est enregistré : ses périodes, et sa dotation. */
export function onceReadingOf(n: Need): { periods: number; perPeriod: Cents } | undefined {
  if (!isOnce(n)) return undefined;
  const { interval, unit } = n.periodicity!;
  const periods = unit === 'year' ? interval * 12 : interval;
  return { periods, perPeriod: divideCents(n.amount ?? 0, periods) };
}

/**
 * Le montant ou la date d'un besoin unique, corrigés sur place (D50 amendée, D51) : la répartition se refait
 * depuis le début de sa validité, qui ne change pas — sans début, depuis la première période que sa tirelire
 * dote —, et le prélèvement attendu suit, tant qu'aucune opération ne l'a repris. Le même montant à la même
 * date ne refait rien. Un début qui précède d'un cycle la première période dotée la ferait lire répétée : c'est
 * alors cette période qui s'écrit pour début, sans rien changer aux dotations. Rend ce qu'il faut écrire, ou le
 * refus.
 */
export function correctOnce(ledger: Ledger, n: Need, change: { amount?: Cents | undefined; date?: ISODate | undefined }): { ok: true; need: Need; flows: PlannedFlow[] } | { ok: false; message: string } {
  const avant = n.periodicity!.anchorDate;
  const amount = change.amount ?? n.amount ?? 0;
  const date = change.date ?? avant;
  if (amount === (n.amount ?? 0) && date === avant) return { ok: true, need: n, flows: [] };
  const ouverte = opening(ledger, n.tirelireId) ?? n.activeFrom ?? date;
  const debut = n.activeFrom ?? firstPeriodFrom(ouverte, ledger.settings.periodStartDay).start;
  if (date < debut) return { ok: false, message: `La date de la dépense est avant le début de sa validité, le ${shortDate(debut)}.` };
  const reading = spread(ledger, amount, date, maxDate(debut, ouverte));
  const pris = new Set(alive(ledger.operations).map((o) => o.plannedFlowId));
  const flows = onceFlowsOf(ledger, n)
    .filter((f) => !pris.has(f.id))
    .map((f) => ({ ...onceFlow({ ...f, periodicity: rhythm(reading.periods, date) }, date), amount: amount === (n.amount ?? 0) ? f.amount : -amount }));
  const need: Need = { ...n, amount, periodicity: rhythm(reading.periods, date), activeTo: date };
  return { ok: true, need: isOnce(need) ? need : { ...need, activeFrom: reading.from }, flows };
}

/**
 * Le prélèvement de chaque dépense unique d'une tirelire : parmi ses flux d'échéance uniques, celui de même
 * date et de même montant, puis de même date, puis de même montant, puis le dernier qui reste à la dernière
 * dépense qui reste — un flux déplacé par son panneau reste le sien. La seule échéance d'une tirelire garde
 * aussi son seul flux, à sa date, quand il a été laissé sans fin.
 */
function onceFlows(ledger: Ledger, tirelireId: Id): Map<Id, PlannedFlow> {
  const echeances = alive(ledger.needs).filter((n) => n.tirelireId === tirelireId && n.kind === 'dueDate');
  const tous = alive(ledger.plannedFlows).filter((f) => f.kind === 'dueDate' && flowTirelire(f) === tirelireId);
  const besoins = echeances.filter(isOnce);
  const out = new Map<Id, PlannedFlow>();
  const pris = new Set<Id>();
  const servir = (convient: (n: Need, f: PlannedFlow) => boolean, flux = tous.filter(isOnce)) => {
    for (const n of besoins) {
      const f = out.has(n.id) ? undefined : flux.find((x) => !pris.has(x.id) && convient(n, x));
      if (f) out.set(n.id, f), pris.add(f.id);
    }
  };
  const memeDate = (n: Need, f: PlannedFlow) => f.periodicity.anchorDate === n.periodicity!.anchorDate;
  const memeMontant = (n: Need, f: PlannedFlow) => f.amount === -(n.amount ?? 0);
  servir((n, f) => memeDate(n, f) && memeMontant(n, f));
  servir(memeDate);
  servir(memeMontant);
  if (besoins.length - out.size === 1 && tous.filter(isOnce).length - pris.size === 1) servir(() => true);
  if (echeances.length === 1 && tous.length === 1) servir(memeDate, tous);
  return out;
}

/** Le prélèvement d'une dépense unique : un flux au plus. */
function onceFlowsOf(ledger: Ledger, n: Need): PlannedFlow[] {
  const f = onceFlows(ledger, n.tirelireId).get(n.id);
  return f ? [f] : [];
}

/** Les prélèvements attendus d'une échéance : le sien pour une dépense unique ; pour une autre, ceux de sa tirelire qui ne paient pas une dépense unique (D40). */
export function dueDateFlowsOf(ledger: Ledger, n: Need): PlannedFlow[] {
  if (isOnce(n)) return onceFlowsOf(ledger, n);
  const uniques = new Set([...onceFlows(ledger, n.tirelireId).values()].map((f) => f.id));
  return alive(ledger.plannedFlows).filter((f) => f.kind === 'dueDate' && flowTirelire(f) === n.tirelireId && !uniques.has(f.id));
}

/** Le prélèvement attendu d'une dépense unique : un flux d'une seule occurrence, à sa date (#592, point 4). */
export function onceDueDateFlow(ledger: Ledger, n: Need, id: Id, accountId: Id): PlannedFlow {
  const nom = needName(n, alive(ledger.tirelires).find((t) => t.id === n.tirelireId));
  const { anchorDate } = n.periodicity!;
  return onceFlow({ id, name: nom, kind: 'dueDate', amount: -(n.amount ?? 0), accountId, action: { tirelireId: n.tirelireId }, periodicity: n.periodicity!, dateWindowDays: 7 }, anchorDate);
}
