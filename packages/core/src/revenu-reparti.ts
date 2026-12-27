/**
 * Un revenu réparti sur l'année (#587, D48) : la prime de juin que le budget compte à chaque période. Rien
 * de neuf ne se stocke : « réparti » se lit de l'action du revenu, qui envoie tout son montant à une
 * tirelire, et du versement de cette tirelire.
 *
 * Ici, ce que les sections Revenus et charges fixes et Tirelires en partagent : les revenus concernés, la
 * lecture d'une répartition, sa création, le versement qui suit le revenu, et son arrêt. Interne au cœur :
 * ces sections le rendent à l'interface et à la ligne de commande.
 */
import { lectureUnie } from './copies.js';
import { homeAccount, needCruise } from './balances.js';
import { occurrenceDates, reprisesDuFlux } from './correspondance.js';
import { addDays, maxDate, minDate } from './dates.js';
import { carriedOperations, closeFlow, newFlowVersionId, validOccurrences, versionBefore, withCarriedOperations } from './version-flux.js';
import { directPartReader, reservePartsReader } from './plan.js';
import { isOnce } from './depense-unique.js';
import { closedAccountRefusal, type SectionTarget } from './ecran-configuration.js';
import { newTirelire, reviseNeed, tirelirePlaceeSur } from './ecran-tirelires.js';
import { newNeedVersionId, writeNeed } from './version-besoin.js';
import {
  DEFAULT_PRIORITY,
  alive,
  flowTirelireIds,
  monthsOf,
  type Cents,
  type FlowAction,
  type Id,
  type ISODate,
  type Ledger,
  type Need,
  type Periodicity,
  type PlannedFlow,
  type Tirelire,
} from './model.js';
import { divideCents } from './money.js';
import { budgetPeriodContaining, monthlyRhythm, nextOccurrence, nextPeriod, previousPeriod, type Period } from './periods.js';
import { flowDestinations, hasSeasonShape, seasonReserve } from './saison.js';

/** Où une répartition s'écrit : le brouillon de l'assistant, ou le projet, à une date de lecture. */
export interface SpreadTarget extends SectionTarget {
  readonly asOf: ISODate;
  mainAccountId(): Id;
  /** La tirelire est-elle portée par le projet (#483) ? Absent : la destination est le projet, où toute tirelire l'est. */
  tirelireEnregistree?(id: Id): boolean;
  /** Le flux est-il porté par le projet (#676) ? Absent : la destination est le projet, où tout flux l'est, et où ses opérations s'écrivent. */
  fluxEnregistre?(id: Id): boolean;
}

/** Ce qu'une réserve verse par période, à partir d'une période ; sans date, dès la période en cours. */
export interface SpreadStep {
  from?: ISODate;
  perPeriod: Cents;
}

/** Ce que la ligne d'un revenu concerné dit de sa répartition (#587, points 2, 7 et 11). */
export type SpreadReading =
  /** Il ne va à aucune tirelire : le répartir donnerait cela. */
  | { status: 'offered'; perPeriod: Cents }
  /** Il est réparti : ce que le versement de sa réserve donne, et ce qu'il donnera ensuite. */
  | { status: 'spread'; tirelire: Tirelire; steps: SpreadStep[] }
  /** Il va déjà, en tout ou partie, à ces tirelires, sans que ce soit une répartition. */
  | { status: 'elsewhere'; tirelires: Tirelire[] };

/** Un revenu dont le rythme se compte en mois ou en années et saute des mois. */
function rhythmSkipsMonths({ kind, periodicity }: Pick<PlannedFlow, 'kind' | 'periodicity'>): boolean {
  if (kind !== 'income' || (periodicity.unit !== 'month' && periodicity.unit !== 'year')) return false;
  return !monthlyRhythm(periodicity) || !!periodicity.months;
}

/** Un revenu concerné : son rythme se compte en mois ou en années et saute des mois, et il arrive plus d'une fois. */
function skipsMonths(f: PlannedFlow): boolean {
  if (!rhythmSkipsMonths(f)) return false;
  if (!f.activeTo) return true;
  const { anchorDate } = f.periodicity;
  const premiere = nextOccurrence(f.periodicity, f.activeFrom ?? anchorDate);
  return nextOccurrence(f.periodicity, addDays(premiere, 1)) <= f.activeTo;
}

const currentPeriod = (ledger: Ledger, asOf: ISODate) => budgetPeriodContaining(asOf, ledger.settings.periodStartDay);

/** Le flux a-t-il fini à cette date ? */
const endsBy = (f: PlannedFlow, date: ISODate): boolean => !!f.activeTo && f.activeTo <= date;

/** Le premier jour de la première période qui commence à cette date ou après. */
function firstPeriodStart(ledger: Ledger, date: ISODate): ISODate {
  const { periodStartDay } = ledger.settings;
  const p = budgetPeriodContaining(date, periodStartDay);
  return p.start < date ? nextPeriod(p, periodStartDay).start : p.start;
}

// ── Ce que le revenu donne au versement ───────────────────────────────────────────────────────

/**
 * Ce que le versement tient du revenu (#587, point 5) : le montant d'un cycle, ce cycle en mois — douze pour
 * une liste de mois, qu'un besoin ne porte jamais (D47) —, et la date du revenu pour ancrage. Un revenu qui
 * a une fin de validité ne se répartit pas au-delà de la période où il finit.
 */
function payoutOf(ledger: Ledger, f: PlannedFlow): { amount: Cents; periodicity: Periodicity; activeTo?: ISODate } {
  const { months, anchorDate } = f.periodicity;
  return {
    amount: f.amount * (months?.length ?? 1),
    periodicity: { interval: months ? 12 : monthsOf(f.periodicity), unit: 'month', anchorDate },
    ...(f.activeTo ? { activeTo: currentPeriod(ledger, f.activeTo).end } : {}),
  };
}

/** Ce que donnerait, par période, ce revenu réparti. */
const perPeriodOf = (ledger: Ledger, f: PlannedFlow): Cents => {
  const p = payoutOf(ledger, f);
  return divideCents(p.amount, p.periodicity.interval);
};

/**
 * Un revenu dont la réserve peut suivre : au rythme d'un revenu concerné, ou une saison, même close dans sa première
 * année (#626). Une version d'un revenu réparti peut n'avoir qu'une occurrence dans sa validité (#676, point 9) : sa
 * réserve la suit encore. Un flux unique (D50) n'en a pas.
 */
const followed = (f: PlannedFlow): boolean => hasSeasonShape(f) || (rhythmSkipsMonths(f) && !isOnce(f));

/** Un revenu qui se répartit : un revenu concerné, ou une saison. */
const spreadable = (f: PlannedFlow): boolean => skipsMonths(f) || hasSeasonShape(f);

/** Les occurrences du flux déjà reprises — réalisées, corrigées ou masquées — par une opération qui ne met rien dans cette réserve. */
function takenElsewhere(enregistre: Ledger, f: PlannedFlow, reserveId?: Id): Set<ISODate> {
  const origine = lectureUnie(enregistre);
  // Dans le brouillon, une version n'a pas encore reçu les occurrences déjà reprises sous celle d'avant (D24).
  const ledger = versionBefore(origine, f) ? withCarriedOperations(origine) : origine;
  const reprises = reprisesDuFlux(ledger, f.id);
  if (!reprises.length) return new Set();
  const siennes = new Set(alive(ledger.subOperations).filter((s) => reserveId && s.tirelireId === reserveId).map((s) => s.operationId));
  // Une saisie qu'une opération bancaire reprend à son tour ne compte plus : c'est celle-ci qui dit où va l'argent (D88).
  const suivante = new Map(alive(ledger.operations).flatMap((o) => (o.resumedOperationId ? [[o.resumedOperationId, o.id] as const] : [])));
  const quiCompte = (id: Id): Id => {
    const vues = new Set([id]);
    for (let s = suivante.get(id); s && !vues.has(s); s = suivante.get(s)) vues.add((id = s));
    return id;
  };
  const dates = occurrenceDates(ledger, f, reprises);
  return new Set(reprises.filter((o) => !siennes.has(quiCompte(o.id))).map((o) => dates.get(o.plannedDate!)!));
}

/** La première occurrence, depuis `start`, premier jour d'une période, qu'aucune opération n'a déjà reprise hors de cette réserve. */
function nextIncome(ledger: Ledger, f: PlannedFlow, start: ISODate, reserveId?: Id): ISODate | undefined {
  const debut = maxDate(start, f.activeFrom ?? '');
  // Une saison verse dès la période en cours, quelle que soit la date de ses versements (#626, point 2) ; close, elle garde sa réserve.
  if (hasSeasonShape(f)) return f.activeTo && f.activeTo < debut && !seasonReserve(ledger, f) ? undefined : debut;
  const ailleurs = takenElsewhere(ledger, f, reserveId);
  let d = nextOccurrence(f.periodicity, debut);
  while (ailleurs.has(d)) d = nextOccurrence(f.periodicity, addDays(d, 1));
  return f.activeTo && d > f.activeTo ? undefined : d;
}

/**
 * La première période où cette répartition peut commencer : celle en cours, ou, d'une version du revenu qui s'ouvre plus
 * tard (#676), la sienne — rien ne change avant elle, qu'on la répartisse dans la correction qui l'ouvre ou ensuite
 * (#715). Quand la version d'avant va déjà à cette réserve, celle-ci a commencé avec elle.
 */
function earliestSpread(ledger: Ledger, f: PlannedFlow, asOf: ISODate, reserveId?: Id): Period {
  const enCours = currentPeriod(ledger, asOf);
  const avant = versionBefore(ledger, f);
  if (!avant || f.activeFrom! <= enCours.end) return enCours;
  const suit = !!reserveId && flowTirelireIds(f).includes(reserveId) && flowTirelireIds(avant).includes(reserveId);
  return suit ? enCours : currentPeriod(ledger, f.activeFrom!);
}

/**
 * La période où commence une répartition (#715) : la première possible (`earliestSpread`), ou celle qui suit la dernière
 * occurrence de la période en cours ou de la suivante qu'une opération a déjà reprise hors de la réserve, sous cette
 * version du revenu ou sous celle d'avant. Cette occurrence compte directement au budget, et le reste. Une saison
 * n'attend aucune occurrence (#626).
 */
function spreadPeriod(ledger: Ledger, f: PlannedFlow, asOf: ISODate, reserveId?: Id): Period {
  const debut = earliestSpread(ledger, f, asOf, reserveId);
  if (hasSeasonShape(f)) return debut;
  const { periodStartDay } = ledger.settings;
  const avant = versionBefore(ledger, f);
  const versions = (avant ? [f, avant] : [f]).map((v) => ({ v, ailleurs: takenElsewhere(ledger, v, reserveId) }));
  const enCours = currentPeriod(ledger, asOf);
  const suivante = nextPeriod(enCours, periodStartDay);
  const reprise = [suivante, enCours].find((p) => versions.some(({ v, ailleurs }) => validOccurrences(v, p.start, p.end).some((d) => ailleurs.has(d))));
  const apres = reprise && nextPeriod(reprise, periodStartDay);
  return apres && apres.start > debut.start ? apres : debut;
}

/** La première période que cette réserve peut verser aujourd'hui : celle en cours, ou celle où elle s'ouvre si elle s'ouvre plus tard. */
const reserveStart = (ledger: Ledger, t: Tirelire, asOf: ISODate): ISODate => currentPeriod(ledger, maxDate(asOf, t.openingDate)).start;

/**
 * Le premier jour de la première période qui verse (#587, point 6) : la période en cours, ou, si le revenu est
 * plus loin qu'un cycle, celle d'où un cycle de périodes mène à la sienne. Rien s'il n'arrive plus. `start` : le
 * premier jour de la première période qui puisse verser (`spreadPeriod`, `reserveStart`).
 */
function payoutStart(ledger: Ledger, f: PlannedFlow, start: ISODate, reserveId?: Id): ISODate | undefined {
  const arrivee = nextIncome(ledger, f, start, reserveId);
  if (arrivee === undefined) return undefined;
  const cycle = payoutOf(ledger, f).periodicity.interval;
  // Les périodes d'un cycle, comptées en arrière depuis celle du revenu, comprise.
  let p = currentPeriod(ledger, arrivee);
  for (let i = 1; i < cycle && p.start > start; i++) p = previousPeriod(p, ledger.settings.periodStartDay);
  return maxDate(start, p.start);
}

// ── Lire une répartition ──────────────────────────────────────────────────────────────────────

const payoutsOf = (ledger: Ledger, tirelireId: Id): Need[] => alive(ledger.needs).filter((n) => n.tirelireId === tirelireId && n.kind === 'payout');

/** La première période que ce versement dote : en vigueur à son premier jour (D50), dans une tirelire ouverte (D29). */
const firstPaid = (ledger: Ledger, t: Tirelire, n: Need): ISODate => firstPeriodStart(ledger, maxDate(n.activeFrom ?? t.openingDate, t.openingDate));

/** Le revenu envoie-t-il tout son montant, par son action, à une tirelire qui a porté un versement ? */
function reserveOf(ledger: Ledger, f: PlannedFlow): Tirelire | undefined {
  // Par la seule tirelire par défaut de sa catégorie (D32), ce n'est pas son action qui l'y envoie.
  if (!followed(f) || !flowTirelireIds(f).length) return undefined;
  const { tirelires, whole } = flowDestinations(ledger, f);
  return whole && payoutsOf(ledger, tirelires[0]!.id).length ? tirelires[0] : undefined;
}

/** Les versements de la réserve d'un revenu réparti qui versent encore, du plus ancien au plus récent ; rien s'il n'est pas réparti. */
function spreadOf(ledger: Ledger, f: PlannedFlow, asOf: ISODate): { tirelire: Tirelire; payouts: Need[] } | undefined {
  const tirelire = reserveOf(ledger, f);
  if (!tirelire) return undefined;
  const { start } = currentPeriod(ledger, asOf);
  const payouts = payoutsOf(ledger, tirelire.id)
    .filter((n) => !n.activeTo || (n.activeTo >= start && n.activeTo >= firstPaid(ledger, tirelire, n)))
    .sort((a, b) => firstPaid(ledger, tirelire, a).localeCompare(firstPaid(ledger, tirelire, b)));
  return payouts.length ? { tirelire, payouts } : undefined;
}

/** Ce que la réserve verse par période, maintenant, puis à chaque version qui vient (D50). */
function spreadSteps(ledger: Ledger, t: Tirelire, payouts: Need[], asOf: ISODate): SpreadStep[] {
  const { start } = currentPeriod(ledger, asOf);
  const at = (d: ISODate) => payouts.filter((n) => firstPaid(ledger, t, n) <= d && (!n.activeTo || n.activeTo >= d));
  const somme = (ns: Need[]) => ns.reduce((s, n) => s + needCruise(n), 0);
  const suites = [...new Set(payouts.map((n) => firstPaid(ledger, t, n)))].filter((d) => d > start).sort();
  return [...(at(start).length ? [{ perPeriod: somme(at(start)) }] : []), ...suites.map((from) => ({ from, perPeriod: somme(at(from)) }))];
}

/** Ce que la ligne d'un revenu dit de sa répartition ; rien pour un flux non concerné, ni pour un revenu qui n'arrive plus. */
export function readSpread(ledger: Ledger, f: PlannedFlow, asOf: ISODate): SpreadReading | undefined {
  if (!followed(f)) return undefined;
  const reparti = spreadOf(ledger, f, asOf);
  if (reparti) return { status: 'spread', tirelire: reparti.tirelire, steps: spreadSteps(ledger, reparti.tirelire, reparti.payouts, asOf) };
  const arretee = stoppedReserve(ledger, f, asOf);
  // Une version qui n'a plus qu'une occurrence ne se répartit pas, mais reprend la réserve qu'elle vient d'arrêter (#587, point 18).
  if (!skipsMonths(f) && !arretee) return undefined;
  const { tirelires } = flowDestinations(ledger, f);
  if (tirelires.length) return { status: 'elsewhere', tirelires };
  return nextIncome(ledger, f, spreadPeriod(ledger, f, asOf, arretee?.tirelire.id).start, arretee?.tirelire.id) === undefined ? undefined : { status: 'offered', perPeriod: perPeriodOf(ledger, f) };
}

// ── Répartir ──────────────────────────────────────────────────────────────────────────────────

/** L'action du revenu, tout son montant envoyé à cette tirelire : sa catégorie, ses parts et son verrouillage restent. */
function sentTo(f: PlannedFlow, tirelireId: Id): PlannedFlow {
  const parts = f.action?.allocation;
  if (!parts) return { ...f, action: { ...f.action, tirelireId } };
  const allocation = parts.map((l) => ({ ...l, tirelireId }));
  if (!allocation.some((l) => l.share.kind === 'variable')) allocation.push({ tirelireId, share: { kind: 'variable' } });
  return { ...f, action: { ...f.action, allocation } };
}

/** Le revenu qui n'envoie plus rien à cette tirelire ; le reste de son action ne change pas. */
export function withoutReserve(f: PlannedFlow, tirelireId: Id): PlannedFlow {
  const { action, ...sans } = f;
  const { tirelireId: cible, allocation, ...reste } = action ?? {};
  const parts = allocation?.flatMap((l) => {
    if (l.tirelireId !== tirelireId) return [l];
    const { tirelireId: _retiree, ...part } = l;
    return part.categoryId ? [part] : [];
  });
  const garde: FlowAction = { ...reste, ...(cible && cible !== tirelireId ? { tirelireId: cible } : {}), ...(parts?.length ? { allocation: parts } : {}) };
  return Object.keys(garde).length ? { ...sans, action: garde } : sans;
}

/**
 * La réserve qu'une répartition arrêtée dans la période en cours a laissée à ce revenu (#587, point 18). Rien ne
 * garde ce lien : elle se reconnaît à son nom, celui du revenu, à son seul besoin encore en vigueur, un versement
 * clos à la fin de cette période, et à ce qu'aucun flux n'y envoie plus rien après elle — la version close de ce
 * revenu (#676) y reste. De plusieurs, celle dont le versement a commencé le plus tard.
 */
function stoppedReserve(ledger: Ledger, f: PlannedFlow, asOf: ISODate): { tirelire: Tirelire; payout: Need } | undefined {
  const { start, end } = currentPeriod(ledger, asOf);
  const flux = alive(ledger.plannedFlows).filter((x) => !endsBy(x, end));
  return alive(ledger.tirelires)
    .filter((t) => t.name.trim() === f.name.trim())
    .flatMap((tirelire) => {
      const [payout, ...autres] = alive(ledger.needs).filter((n) => n.tirelireId === tirelire.id && (!n.activeTo || n.activeTo >= start));
      return payout?.kind === 'payout' && payout.activeTo === end && !autres.length ? [{ tirelire, payout }] : [];
    })
    .filter(({ tirelire: t }) => !flux.some((x) => flowTirelireIds(x).includes(t.id) || flowDestinations(ledger, x).tirelires.some((y) => y.id === t.id)))
    .sort((a, b) => firstPaid(ledger, b.tirelire, b.payout).localeCompare(firstPaid(ledger, a.tirelire, a.payout)))[0];
}

/** Une répartition qui commence à cette période laisse-t-elle au budget une occurrence d'avant (#715) ? */
const startsLater = (ledger: Ledger, f: PlannedFlow, asOf: ISODate, from: ISODate, reserveId: Id): boolean => from > earliestSpread(ledger, f, asOf, reserveId).start;

/**
 * Le revenu tel que le répartir de nouveau l'écrirait : vers la réserve arrêtée dans la période en cours, s'il en a une.
 * Tel quel quand la répartition reprend plus tard : une autre version y va alors, et celle-ci reste ce qu'elle est (#715).
 */
export function respreadIncome(ledger: Ledger, f: PlannedFlow, asOf: ISODate): PlannedFlow {
  const arretee = stoppedReserve(ledger, f, asOf);
  if (!arretee || startsLater(ledger, f, asOf, spreadPeriod(ledger, f, asOf, arretee.tirelire.id).start, arretee.tirelire.id)) return f;
  return sentTo(f, arretee.tirelire.id);
}

/** Ce qu'une répartition écrit : sa réserve, et `openedId`, la version du revenu qui y va quand une autre garde ses occurrences directes (#715). */
export interface SpreadWritten {
  tirelire: Tirelire;
  openedId?: Id;
}

/**
 * Répartit ce revenu (#587). Arrêté dans la période en cours, il reprend sa réserve : le versement perd sa fin, puis
 * suit ce que le revenu donne maintenant (points 8 et 18). Sinon, une réserve neuve (points 5 et 6) : une tirelire à
 * son nom, ouverte au début de la période où la répartition commence, à zéro, sans placement, qui garde son reliquat ;
 * son versement ; et l'action du revenu. Écrit le tout. Le revenu est de ceux dont `readSpread` offre la répartition.
 *
 * Une occurrence déjà reprise hors de la réserve reste au budget (#715, `spreadPeriod`) : la réserve neuve s'ouvre après
 * elle ; celle qui reprend est déjà ouverte, et une nouvelle version du revenu y va à partir de cette période (#676).
 * D'une version qui s'ouvre plus tard (#676), la réserve et son versement ne commencent pas avant elle.
 */
export function spreadIncome(d: SpreadTarget, f: PlannedFlow): SpreadWritten {
  const arretee = stoppedReserve(d.ledger, f, d.asOf);
  const { start } = spreadPeriod(d.ledger, f, d.asOf, arretee?.tirelire.id);
  if (arretee) {
    const { tirelire, payout } = arretee;
    const versee = sentTo(f, tirelire.id);
    if (startsLater(d.ledger, f, d.asOf, start, tirelire.id)) {
      resumePayout(d, payout, payoutOf(d.ledger, f), start);
      const openedId = newFlowVersionId(d.ledger, f.id, start);
      openFlowVersion(d, f, { ...versee, id: openedId, activeFrom: start });
      carryOccurrences(d);
      return { tirelire, openedId };
    }
    const opened = start > currentPeriod(d.ledger, d.asOf).start;
    if (opened) resumePayout(d, payout, payoutOf(d.ledger, f), start);
    else d.upsert('needs', withoutEnd(payout));
    d.upsert('plannedFlows', versee);
    if (!opened && !samePayout(withoutEnd(payout), payoutOf(d.ledger, f))) followIncome(d, tirelire, withoutEnd(payout), f, true);
    return { tirelire };
  }
  const tirelire = newTirelire(d.newId(), f.name, start, true);
  const versement: Need = {
    id: d.newId(),
    tirelireId: tirelire.id,
    kind: 'payout',
    ...payoutOf(d.ledger, f),
    priority: DEFAULT_PRIORITY.payout,
    activeFrom: payoutStart(d.ledger, f, start) ?? start,
  };
  d.upsert('tirelires', tirelire);
  d.upsert('needs', versement);
  d.upsert('plannedFlows', sentTo(f, tirelire.id));
  return { tirelire };
}

function withoutEnd({ activeTo: _fin, ...n }: Need): Need {
  return n;
}

/** Le versement `n`, arrêté à la fin de la période en cours, reprend à `from` : il perd sa fin s'il ne change pas et que rien ne les sépare ; sinon, un autre lui succède. */
function resumePayout(d: SpreadTarget, n: Need, attendu: Payout, from: ISODate): void {
  const rouvert = withoutEnd(n);
  if (samePayout(rouvert, attendu) && from === addDays(n.activeTo!, 1)) return d.upsert('needs', rouvert);
  d.upsert('needs', { ...follows(n, attendu), id: newNeedVersionId(d.ledger, n.id, from), activeFrom: from });
}

// ── La réserve suit le revenu ─────────────────────────────────────────────────────────────────

/** Une période finie a-t-elle déjà reçu un versement de cette réserve ? */
function hasPaid(ledger: Ledger, t: Tirelire, asOf: ISODate): boolean {
  const { start } = currentPeriod(ledger, asOf);
  return payoutsOf(ledger, t.id).some((n) => {
    const p = firstPaid(ledger, t, n);
    return p < start && (!n.activeTo || n.activeTo >= p);
  });
}

type Payout = ReturnType<typeof payoutOf>;
const sameRhythm = (a: Periodicity | undefined, b: Periodicity) => !!a && a.unit !== 'day' && a.unit !== 'week' && !a.months && monthsOf(a) === b.interval;
const sameDate = (a: Periodicity | undefined, b: Periodicity) => a?.anchorDate === b.anchorDate;
const samePayout = (n: Pick<Need, 'amount' | 'periodicity' | 'activeTo'>, p: Payout) =>
  n.amount === p.amount && sameRhythm(n.periodicity, p.periodicity) && sameDate(n.periodicity, p.periodicity) && n.activeTo === p.activeTo;

/** Le versement `n`, tel que le revenu le donne maintenant. */
function follows(n: Need, p: Payout): Need {
  const { activeTo: _fin, ...sans } = n;
  return { ...sans, ...p };
}

/**
 * Le versement `n` suit le revenu tel qu'il est maintenant (#587, point 8) : sur place, son début compris s'il était
 * celui que le revenu donnait (`debutDonne`), si aucune période finie n'a été versée ; sinon, à partir de la période
 * suivante, comme par « Réviser » (D50, D51). `veille` : une version du revenu s'ouvre le lendemain (#676), et le
 * versement ne change qu'à partir de la période qui suit, versée ou non.
 */
function followIncome(d: SpreadTarget, tirelire: Tirelire, n: Need, f: PlannedFlow, debutDonne: boolean, veille?: ISODate): void {
  const attendu = payoutOf(d.ledger, f);
  const suivi = follows(n, attendu);
  if (!veille && !hasPaid(d.ledger, tirelire, d.asOf)) {
    const unique = payoutsOf(d.ledger, tirelire.id).length === 1;
    const nouveau = payoutStart(d.ledger, f, reserveStart(d.ledger, tirelire, d.asOf), tirelire.id);
    return writeNeed(d, n, unique && nouveau && debutDonne && nouveau !== firstPaid(d.ledger, tirelire, n) ? { ...suivi, activeFrom: nouveau } : suivi);
  }
  const date = veille ?? d.asOf;
  const { end } = currentPeriod(d.ledger, date);
  // Sur place aussi, ce qui ne change aucune période passée : une version à venir, la seule fin, ou la seule date d'un montant sans reste d'arrondi (D29).
  const memePart = n.amount === attendu.amount && sameRhythm(n.periodicity, attendu.periodicity);
  const sansReste = needCruise(suivi) * attendu.periodicity.interval === attendu.amount;
  if (firstPaid(d.ledger, tirelire, n) > end || (memePart && (sansReste || sameDate(n.periodicity, attendu.periodicity)))) return writeNeed(d, n, suivi);
  const { closed, opened } = reviseNeed(d.ledger, n, date);
  if (attendu.activeTo && attendu.activeTo <= end) return writeNeed(d, n, { ...n, activeTo: attendu.activeTo });
  d.upsert('needs', closed);
  d.upsert('needs', follows(opened, attendu));
}

/**
 * Écrit un revenu corrigé, et sa réserve avec lui (#587, points 8 et 9). Le versement suit tant qu'il est celui
 * que le revenu donnait (`followIncome`). Un revenu qui n'est plus concerné n'est plus réparti.
 * Un flux non réparti s'écrit tel quel.
 */
export function writeIncome(d: SpreadTarget, avant: PlannedFlow, apres: PlannedFlow): void {
  const reparti = spreadOf(d.ledger, avant, d.asOf);
  if (!reparti) return d.upsert('plannedFlows', apres);
  const { tirelire } = reparti;
  if (endsSpread(d.ledger, tirelire, avant, apres, d.asOf)) return stopSpread(d, avant, apres);
  const n = followingPayout(d.ledger, reparti, avant, apres);
  const debut = payoutStart(d.ledger, avant, reserveStart(d.ledger, tirelire, d.asOf), tirelire.id);
  d.upsert('plannedFlows', apres);
  if (n) followIncome(d, tirelire, n, apres, debut === firstPaid(d.ledger, tirelire, n));
}

/** Cette correction arrête-t-elle la répartition (#587, point 9) : un revenu qui n'est plus concerné, qui n'arrive plus, ou plus qu'une fois ? */
function endsSpread(ledger: Ledger, t: Tirelire, avant: PlannedFlow, apres: PlannedFlow, asOf: ISODate): boolean {
  return versionEndsSpread(ledger, t, avant, apres, asOf) || (spreadable(avant) && !spreadable(apres));
}

/** De même pour une version qui succède à `avant` (#676, point 9) : n'avoir plus qu'une occurrence devant elle ne l'arrête pas. */
function versionEndsSpread(ledger: Ledger, t: Tirelire, avant: PlannedFlow, apres: PlannedFlow, asOf: ISODate): boolean {
  const arrive = (f: PlannedFlow) => nextIncome(ledger, f, reserveStart(ledger, t, asOf), t.id) !== undefined;
  return !followed(apres) || (arrive(avant) && !arrive(apres));
}

/** Le versement qui suit cette correction du revenu : le dernier, tant qu'il est celui que le revenu donnait ; rien s'il n'a pas à changer. */
function followingPayout(ledger: Ledger, { tirelire, payouts }: { tirelire: Tirelire; payouts: Need[] }, avant: PlannedFlow, apres: PlannedFlow): Need | undefined {
  const donnait = payoutOf(ledger, avant);
  const n = payouts.at(-1)!;
  const seul = payouts.every((x) => x === n || (x.activeTo && x.activeTo < firstPaid(ledger, tirelire, n)));
  return seul && !samePayout(donnait, payoutOf(ledger, apres)) && samePayout(n, donnait) ? n : undefined;
}

// ── À partir de la période suivante (#676) ────────────────────────────────────────────────────

/**
 * Le revenu tel que `writeIncome` l'écrirait : sans sa réserve quand la correction arrête sa répartition. `version` :
 * `apres` est la version qui lui succède, à son jour d'ouverture.
 */
export function writtenIncome(ledger: Ledger, avant: PlannedFlow, apres: PlannedFlow, asOf: ISODate, version = false): PlannedFlow {
  const reparti = spreadOf(ledger, avant, asOf);
  return reparti && (version ? versionEndsSpread : endsSpread)(ledger, reparti.tirelire, avant, apres, asOf) ? withoutReserve(apres, reparti.tirelire.id) : apres;
}

/** Le revenu qui n'est plus réparti ; tel quel s'il ne l'est pas. */
export function unspreadIncome(ledger: Ledger, f: PlannedFlow, asOf: ISODate): PlannedFlow {
  const reparti = spreadOf(ledger, f, asOf);
  return reparti ? withoutReserve(f, reparti.tirelire.id) : f;
}

/**
 * Clôt le flux `f` la veille du jour où s'ouvre sa version `opened`, et écrit celle-ci (#676, D51). L'ancienne garde
 * sa réserve. La nouvelle y va encore : le versement la suit à partir de la période d'après. Elle n'y va plus : il
 * se clôt avec l'ancienne, à la fin de sa période (#587, point 9), sauf si un autre revenu l'alimente encore.
 */
export function openFlowVersion(d: SpreadTarget, f: PlannedFlow, opened: PlannedFlow): void {
  const { ledger } = d;
  const veille = addDays(opened.activeFrom!, -1);
  const reparti = spreadOf(ledger, f, d.asOf);
  const fin = currentPeriod(ledger, veille).end;
  const garde = !!reparti && flowTirelireIds(opened).includes(reparti.tirelire.id);
  const n = reparti && garde ? followingPayout(ledger, reparti, f, opened) : undefined;
  const partagee = !!reparti && fedByAnother(ledger, reparti.tirelire, f, fin);
  d.upsert('plannedFlows', closeFlow(f, veille));
  d.upsert('plannedFlows', opened);
  if (n) followIncome(d, reparti!.tirelire, n, opened, false, veille);
  else if (reparti && !garde && !partagee) closePayouts(d, reparti.tirelire, reparti.payouts, fin);
}

/**
 * Les occurrences d'après une coupure déjà reprises, corrigées ou masquées passent à la version qui s'ouvre (D24) ;
 * dans le brouillon de l'assistant, qui ne porte aucune opération, à sa validation.
 */
export function carryOccurrences(d: SpreadTarget): void {
  if (!d.fluxEnregistre) for (const o of carriedOperations(d.ledger)) d.upsert('operations', o);
}

// ── Ne plus répartir ──────────────────────────────────────────────────────────────────────────

/** La réserve a-t-elle déjà servi (#587, point 9) : une opération, un montant déjà de côté, une période finie versée ? */
function hasServed(ledger: Ledger, t: Tirelire, asOf: ISODate): boolean {
  const operations = new Set(alive(ledger.operations).map((o) => o.id));
  return t.openingBalances.some((p) => p.amount !== 0) || alive(ledger.subOperations).some((s) => s.tirelireId === t.id && operations.has(s.operationId)) || hasPaid(ledger, t, asOf);
}

/** La tirelire a-t-elle un autre emploi que cette réserve : un autre besoin, un autre flux, un automatisme ? */
function hasOtherUse(ledger: Ledger, t: Tirelire, f: PlannedFlow): boolean {
  return (
    alive(ledger.needs).some((n) => n.tirelireId === t.id && n.kind !== 'payout') ||
    alive(ledger.plannedFlows).some((x) => x.id !== f.id && flowTirelireIds(x).includes(t.id)) ||
    alive(ledger.automations).some((a) => a.action.tirelireId === t.id || a.action.allocation?.some((l) => l.tirelireId === t.id))
  );
}

/** La réserve de ce revenu se retire-t-elle avec sa répartition : elle n'a jamais servi, et ne sert à rien d'autre (#587, point 9) ? */
const neverUsed = (ledger: Ledger, t: Tirelire, f: PlannedFlow, asOf: ISODate): boolean => !hasServed(ledger, t, asOf) && !hasOtherUse(ledger, t, f);

/** Ce revenu a-t-il envoyé à cette tirelire une occurrence tombée entre ces dates (D96) ? */
function hasSent(ledger: Ledger, f: PlannedFlow, tirelireId: Id, from: ISODate, to: ISODate): boolean {
  const parts = reservePartsReader(ledger);
  return validOccurrences(f, maxDate(f.periodicity.anchorDate, from), to).some((date) => parts(f, date).some((p) => p.tirelireId === tirelireId && p.amount !== 0));
}

/** Ce qu'un retrait rendrait au budget des périodes closes (#715) : les revenus, le nombre d'occurrences allées à la réserve, et le montant prévu qui y était allé. */
export interface ReturnedIncomes {
  names: string[];
  count: number;
  total: Cents;
}

/**
 * Ce que le retrait d'un versement de cette réserve, écrit dans `apres`, rendrait au budget des périodes closes ; rien
 * s'il n'y change aucune occurrence. `compte` : ce revenu entre-t-il dans la question ? Un revenu que le projet
 * n'enregistre pas encore, dans l'assistant, n'y entre pas.
 */
export function returnedIncomes(ledger: Ledger, apres: Ledger, t: Tirelire, asOf: ISODate, compte: (f: PlannedFlow) => boolean): ReturnedIncomes | undefined {
  const veille = addDays(currentPeriod(ledger, asOf).start, -1);
  const allees = reservePartsReader(ledger);
  const directe = [directPartReader(ledger), directPartReader(apres)] as const;
  const names = new Set<string>();
  let count = 0;
  let total = 0;
  for (const f of alive(ledger.plannedFlows)) {
    if (f.kind !== 'income' || !compte(f)) continue;
    const ecrit = apres.plannedFlows.find((x) => x.id === f.id) ?? f;
    for (const date of validOccurrences(f, f.periodicity.anchorDate, veille)) {
      if (!allees(f, date).some((p) => p.tirelireId === t.id && p.amount !== 0)) continue;
      const rendu = directe[1](ecrit, date) - directe[0](f, date);
      if (rendu === 0) continue;
      names.add(f.name);
      count++;
      total += rendu;
    }
  }
  return count ? { names: [...names], count, total } : undefined;
}

/** La réserve se retire-t-elle quand ce revenu s'arrête (#682, point 7) ? Non si une occurrence d'une période close y est allée : la retirer changerait cette période. */
const removedWithIncome = (ledger: Ledger, t: Tirelire, f: PlannedFlow, asOf: ISODate): boolean =>
  neverUsed(ledger, t, f, asOf) && !hasSent(ledger, f, t.id, f.periodicity.anchorDate, addDays(currentPeriod(ledger, asOf).start, -1));

/** Ce que l'arrêt d'un revenu réparti fait de sa réserve (#682) : `removed`, elle se retire ; sinon son versement se clôt. `changesPeriod` : le retrait change le budget de la période en cours. */
export interface StoppedReserve {
  name: string;
  removed: boolean;
  changesPeriod: boolean;
}

/** Ce que l'arrêt de ce revenu fait de sa réserve ; rien s'il n'est pas réparti, ou si un autre revenu l'alimente encore. */
export function reserveStoppedWith(ledger: Ledger, f: PlannedFlow, asOf: ISODate): StoppedReserve | undefined {
  const reparti = spreadOf(ledger, f, asOf);
  const { start, end } = currentPeriod(ledger, asOf);
  if (!reparti || fedByAnother(ledger, reparti.tirelire, f, end)) return undefined;
  const { tirelire: t, payouts } = reparti;
  const removed = removedWithIncome(ledger, t, f, asOf);
  return { name: t.name, removed, changesPeriod: removed && (payouts.some((n) => firstPaid(ledger, t, n) <= start) || hasSent(ledger, f, t.id, start, end)) };
}

/** Un revenu coupé par l'arrêt de sa réserve (#682) : le flux clos, et celui qui s'ouvre le lendemain. */
export interface CutIncome {
  closedId: Id;
  openedId: Id;
}

/**
 * Le versement de la réserve `tirelireId` s'arrête à `end`, dernier jour de la période en cours : ce revenu n'y va
 * plus à partir du lendemain (#682, D48, D51). Une version lui succède, comme par « Ne plus répartir » « à partir de la
 * période suivante » (#676) ; s'il n'y a envoyé aucune occurrence jusque-là, il perd sa destination sur place. La
 * tirelire reste (D56).
 */
export function stopSpreadAfter(d: SpreadTarget, f: PlannedFlow, tirelireId: Id, end: ISODate): CutIncome | undefined {
  if (!hasSent(d.ledger, f, tirelireId, f.periodicity.anchorDate, end)) return void d.upsert('plannedFlows', withoutReserve(f, tirelireId));
  const from = addDays(end, 1);
  const openedId = newFlowVersionId(d.ledger, f.id, from);
  openFlowVersion(d, f, { ...withoutReserve(f, tirelireId), id: openedId, activeFrom: from });
  carryOccurrences(d);
  return { closedId: f.id, openedId };
}

/**
 * Arrête la répartition de ce revenu (#587, point 9), et écrit `apres`, qui n'envoie plus rien à la réserve —
 * ou retire le revenu, sans `apres`. La réserve se retire si elle n'a jamais servi ; sinon son versement se clôt
 * à la fin de la période en cours, et elle reste avec son solde (D56). Celle qu'un autre revenu alimente
 * encore ne change pas. `garde` : le revenu s'arrête avec elle (#682) ; elle reste aussi dès qu'une occurrence d'une
 * période close y est allée, et ce qui arrive du revenu jusqu'à sa fin y va encore, tant qu'elle ne se retire pas.
 */
export function stopSpread(d: SpreadTarget, f: PlannedFlow, apres?: PlannedFlow, garde = false): void {
  const reparti = spreadOf(d.ledger, f, d.asOf);
  const { ledger } = d;
  const retirer = !!reparti && (garde ? removedWithIncome : neverUsed)(ledger, reparti.tirelire, f, d.asOf);
  const ecrire = () => (apres ? d.upsert('plannedFlows', reparti && (retirer || !garde) ? withoutReserve(apres, reparti.tirelire.id) : apres) : d.remove('plannedFlows', f.id));
  if (!reparti) return ecrire();
  const { tirelire, payouts } = reparti;
  const { end } = currentPeriod(ledger, d.asOf);
  const partagee = fedByAnother(ledger, tirelire, f, end);
  const siens = payoutsOf(ledger, tirelire.id);
  ecrire();
  if (partagee) return;
  if (retirer) return removeReserve(d, tirelire, siens);
  closePayouts(d, tirelire, payouts, end);
}

/** Un autre revenu alimente-t-il encore cette réserve après cette date ? La version close d'un revenu (#676) ne l'alimente plus. */
const fedByAnother = (ledger: Ledger, t: Tirelire, f: PlannedFlow, end: ISODate): boolean => alive(ledger.plannedFlows).some((x) => x.id !== f.id && !endsBy(x, end) && reserveOf(ledger, x)?.id === t.id);

/** Clôt les versements d'une réserve à cette date ; une version qui n'a pas commencé n'a rien à clore. */
function closePayouts(d: SpreadTarget, t: Tirelire, payouts: Need[], end: ISODate): void {
  for (const n of payouts) {
    if (firstPaid(d.ledger, t, n) > end) d.remove('needs', n.id);
    else writeNeed(d, n, { ...n, activeTo: n.activeTo ? minDate(n.activeTo, end) : end });
  }
}

function removeReserve(d: SpreadTarget, t: Tirelire, besoins: Need[]): void {
  for (const n of besoins) d.remove('needs', n.id);
  for (const c of alive(d.ledger.categories).filter((c) => c.tirelireId === t.id)) {
    const { tirelireId: _retiree, ...sans } = c;
    d.upsert('categories', sans);
  }
  d.remove('tirelires', t.id);
}

/** Les revenus que cette réserve reçoit et que son retrait, ou celui de son dernier versement, ne répartit plus (#587, point 10). */
export function incomesOfReserve(ledger: Ledger, t: Tirelire): PlannedFlow[] {
  return alive(ledger.plannedFlows).filter((f) => reserveOf(ledger, f)?.id === t.id);
}

/** Après le retrait de ce versement, la réserve verse-t-elle encore au-delà de la période en cours ? */
export function stillPays(ledger: Ledger, retire: Need, asOf: ISODate): boolean {
  const { end } = currentPeriod(ledger, asOf);
  return payoutsOf(ledger, retire.tirelireId).some((n) => n.id !== retire.id && (!n.activeTo || n.activeTo > end));
}

// ── Où l'argent attend ────────────────────────────────────────────────────────────────────────

/** Le placement tient-il en un seul choix — aucun, ou tout sur un compte ? Sinon il se lit sans se modifier là (#587, point 7). */
export const placedAsOne = (t: Tirelire): boolean => t.placement.length === 0 || (t.placement.length === 1 && t.placement[0]!.share.kind === 'variable');

/** Où l'argent de cette réserve attend : son placement voulu (D38), tout sur ce compte, ou « Peu importe » sans compte. Rend le refus, ou rien. */
export function placeReserve(d: SpreadTarget, t: Tirelire, accountId: Id | ''): string {
  if (!placedAsOne(t)) return `L’argent de « ${t.name} » attend sur plusieurs comptes : cela se modifie dans l’écran Tirelires.`;
  if (accountId === (homeAccount(t) ?? '')) return '';
  const refus = closedAccountRefusal(d.ledger, d.asOf, accountId || undefined);
  if (refus) return refus;
  d.upsert('tirelires', tirelirePlaceeSur(t, accountId, d.tirelireEnregistree?.(t.id) === false ? { principalId: d.mainAccountId() } : undefined));
  return '';
}

/**
 * La réserve que l'assistant vient de créer, recalée sur la période qu'il retient maintenant : le jour de début se
 * choisit à la même étape que les revenus (D44). Elle s'ouvre là où la répartition commence (`spreadPeriod`), jamais
 * avant la version du revenu avec laquelle elle s'est ouverte (#676). Rend ce qui change, ou rien.
 */
export function realignReserve(ledger: Ledger, f: PlannedFlow, asOf: ISODate): { tirelire: Tirelire; need?: Need } | undefined {
  const reparti = spreadOf(ledger, f, asOf);
  if (!reparti) return undefined;
  const { tirelire, payouts } = reparti;
  const { start } = spreadPeriod(ledger, f, asOf, tirelire.id);
  if (tirelire.openingDate === start) return undefined;
  const n = payouts[0]!;
  const { activeTo: _fin, ...attendu } = payoutOf(ledger, f);
  const suit = payouts.length === 1 && samePayout({ ...n, activeTo: undefined } as unknown as Need, attendu);
  return { tirelire: { ...tirelire, openingDate: start }, ...(suit ? { need: { ...follows(n, payoutOf(ledger, f)), activeFrom: payoutStart(ledger, f, start, tirelire.id) ?? start } } : {}) };
}
