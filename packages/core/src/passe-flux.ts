/**
 * Ce qu'un geste change au passé des flux prévus (#721, D51) : une seule mesure, pour corriger ou supprimer un flux,
 * changer le lien d'une catégorie (#684), la date du solde initial d'une tirelire, ou la supprimer.
 *
 * Le passé d'un flux, ce sont ses occurrences des périodes closes, dans sa validité : ce que chacune compte directement
 * au budget, ce qu'elle apporte ou prend à une tirelire (D96), sa date et son compte. Que des opérations l'aient reprise
 * ou non n'y change rien. Une occurrence qui ne compte nulle part ne compte pas ici ; celle d'un virement non plus (D60).
 */
import { addDays, longDate } from './dates.js';
import { currentPeriodStart } from './ecran-tirelires.js';
import { alive, type Cents, type Id, type ISODate, type Ledger, type PlannedFlow } from './model.js';
import { formatCents } from './money.js';
import { nextOccurrence } from './periods.js';
import { reservePartsReader } from './plan.js';
import { seasonShareDates, seasonalIncome } from './saison.js';
import { inValidity, validOccurrences } from './version-flux.js';

/**
 * Un flux prévu qu'un geste touche (#684) : `count` et `total`, ses occurrences touchées tombées dans une période close
 * et leur montant prévu, sans signe ; une fois écrit, s'il se coupe, le flux clos et celui qui s'ouvre.
 */
export interface TouchedFlow {
  flowId: Id;
  name: string;
  income?: true;
  /** Le jour où il finit : ce qui distingue deux versions du même nom. */
  activeTo?: ISODate;
  count: number;
  total: Cents;
  closedFlowId?: Id;
  openedFlowId?: Id;
}

/** Ce flux, avec `count` occurrences touchées. */
export const touchedFlow = (f: PlannedFlow, count: number): TouchedFlow => ({
  flowId: f.id,
  name: f.name,
  ...(f.kind === 'income' ? { income: true as const } : {}),
  ...(f.activeTo ? { activeTo: f.activeTo } : {}),
  count,
  total: count * Math.abs(f.amount),
});

const effectOf = (direct: Cents, tirelires: Array<[Id, Cents]>) => JSON.stringify([direct, tirelires]);
/** Une occurrence qui ne compte nulle part. */
const NO_EFFECT = effectOf(0, []);

/** Ce qui compte directement au budget d'une occurrence, et ce qu'elle apporte ou prend à chaque tirelire (D96), sous une forme qui se compare. */
export function occurrenceEffectReader(ledger: Ledger): (f: PlannedFlow, date: ISODate) => string {
  const parts = reservePartsReader(ledger);
  return (f, date) => {
    const reserve = parts(f, date);
    const direct = f.kind === 'dueDate' ? 0 : f.amount - reserve.reduce((s, p) => s + p.amount, 0);
    const paye = new Map<Id, Cents>();
    for (const p of reserve) paye.set(p.tirelireId, (paye.get(p.tirelireId) ?? 0) + p.amount);
    return effectOf(direct, [...paye].filter(([, m]) => m !== 0).sort());
  };
}

/** Le flux a un passé (#676) : au moins une occurrence de sa validité tombe dans une période close, reprise ou non. */
export function flowHasPast(ledger: Ledger, f: PlannedFlow, asOf: ISODate): boolean {
  const premiere = nextOccurrence(f.periodicity, f.activeFrom ?? f.periodicity.anchorDate);
  return premiere < currentPeriodStart(ledger, asOf) && inValidity(f, premiere);
}

/** Les occurrences des périodes closes qui comptent, une à une : date, compte, effet. */
function* countedPast(effet: ReturnType<typeof occurrenceEffectReader>, f: PlannedFlow, fin: ISODate): Generator<string, undefined> {
  if (f.kind === 'transfer') return undefined;
  for (let d = nextOccurrence(f.periodicity, f.activeFrom ?? f.periodicity.anchorDate); d < fin && inValidity(f, d); d = nextOccurrence(f.periodicity, addDays(d, 1))) {
    const e = effet(f, d);
    if (e !== NO_EFFECT) yield [d, f.accountId, e].join('|');
  }
  return undefined;
}

/** Les deux flux ont-ils le même passé dans ce grand livre ? La lecture s'arrête à la première différence. */
export function samePast(ledger: Ledger, a: PlannedFlow, b: PlannedFlow, asOf: ISODate): boolean {
  const effet = occurrenceEffectReader(ledger);
  const fin = currentPeriodStart(ledger, asOf);
  const x = countedPast(effet, a, fin);
  const y = countedPast(effet, b, fin);
  for (;;) {
    const u = x.next().value;
    if (u !== y.next().value) return false;
    if (u === undefined) return true;
  }
}

/** Les occurrences du flux tombées dans une période close ; d'un revenu saisonnier, les parts de ses mois comptés (#626). */
export function closedOccurrences(ledger: Ledger, f: PlannedFlow, asOf: ISODate): ISODate[] {
  const fin = addDays(currentPeriodStart(ledger, asOf), -1);
  const saison = seasonalIncome(ledger, f);
  return fin < f.periodicity.anchorDate ? [] : saison ? seasonShareDates(saison, f.periodicity.anchorDate, fin) : validOccurrences(f, f.periodicity.anchorDate, fin);
}

/**
 * Les flux dont un geste changerait le passé, `apres` étant le grand livre qu'il laisserait : un flux y manque s'il
 * l'emporte. `compte` : ce flux entre-t-il dans la question ? Un flux que le projet n'enregistre pas encore, dans
 * l'assistant, n'y entre pas (#676, point 8).
 */
export function touchedPast(avant: Ledger, apres: Ledger, asOf: ISODate, compte: (id: Id) => boolean): TouchedFlow[] {
  const effet = { avant: occurrenceEffectReader(avant), apres: occurrenceEffectReader(apres) };
  const suite = new Map(alive(apres.plannedFlows).map((f) => [f.id, f]));
  return alive(avant.plannedFlows).flatMap((f) => {
    if (f.kind === 'transfer' || !compte(f.id)) return [];
    const devenu = suite.get(f.id);
    const count = closedOccurrences(avant, f, asOf).filter((d) => effet.avant(f, d) !== (devenu ? effet.apres(devenu, d) : NO_EFFECT)).length;
    return count ? [touchedFlow(f, count)] : [];
  });
}

/** Un nombre d'occurrences, et leur montant prévu. */
export const occurrencesText = (count: number, total: Cents): string => `${count} occurrence${count > 1 ? 's' : ''}, pour un montant prévu de ${formatCents(total)}`;

/** Chaque flux nommé, avec ses occurrences touchées ; deux versions du même nom se distinguent par leur fin. */
export function touchedPastText(flows: readonly TouchedFlow[]): string {
  const doubles = flows.filter((f, i) => flows.some((x, j) => i !== j && x.name === f.name));
  return flows.map((f) => `« ${f.name} »${doubles.includes(f) && f.activeTo ? ` jusqu’au ${longDate(f.activeTo)}` : ''}, ${occurrencesText(f.count, f.total)}`).join(' ; ');
}
