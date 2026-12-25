/**
 * L'occurrence que rapproche une opération, quand le rythme de son flux a changé (D88 amendée, #681). Une opération
 * désigne l'occurrence par son flux et sa date ; si le rythme ne donne plus cette date, elle vaut pour une autre, qui
 * se retrouve ici, à chaque lecture. Rien ne s'enregistre et aucune opération n'est réécrite (D24, D89) : le rythme
 * d'avant remis, chacune retrouve la sienne. Interne au cœur.
 */
import { copiesByOperation, lectureUnie } from './copies.js';
import { addDays, addMonths, addUnits, diffDays, parseDate, toDayNumber } from './dates.js';
import { isOnce } from './depense-unique.js';
import { alive, type Id, type ISODate, type Ledger, type Operation, type Periodicity, type PlannedFlow } from './model.js';
import { isSeasonal } from './saison.js';
import { validOccurrences } from './version-flux.js';
import { gardePendantLaLecture } from './lecture-gardee.js';

/** Le pas du rythme, en mois ou en jours : une date du rythme est à un nombre entier de pas de l'ancrage, avant comme après. */
const parMois = ({ unit }: Periodicity): boolean => unit === 'month' || unit === 'year';
const pasDe = ({ interval, unit }: Periodicity): number => interval * (unit === 'year' ? 12 : unit === 'week' ? 7 : 1);
/** Les mois, comptés du mois de l'une à celui de l'autre. */
function moisEntre(a: ISODate, b: ISODate): number {
  const x = parseDate(a);
  const y = parseDate(b);
  return (y.y - x.y) * 12 + (y.m - x.m);
}

/** La date du rythme du même mois que `date`, pour un rythme en mois ou en années, s'il en donne une. */
function duMois(p: Periodicity, date: ISODate): ISODate | undefined {
  const k = moisEntre(p.anchorDate, date);
  return k % pasDe(p) === 0 ? addMonths(p.anchorDate, k) : undefined;
}

/** Celle de la même semaine, du lundi au dimanche, pour un rythme en semaines. */
function deLaSemaine(p: Periodicity, date: ISODate): ISODate | undefined {
  // Le jour 0 est un jeudi.
  const lundi = addDays(date, -((((toDayNumber(date) + 3) % 7) + 7) % 7));
  const d = addDays(p.anchorDate, Math.ceil(diffDays(p.anchorDate, lundi) / pasDe(p)) * pasDe(p));
  return diffDays(lundi, d) < 7 ? d : undefined;
}

/** Cette date est-elle une date du rythme, ni les mois décochés ni la validité n'étant lus ? */
function duRythme(p: Periodicity, date: ISODate): boolean {
  return parMois(p) ? duMois(p, date) === date : diffDays(p.anchorDate, date) % pasDe(p) === 0;
}

/** La date du rythme la plus proche ; à égale distance, la plus ancienne. */
function laPlusProche(p: Periodicity, date: ISODate): ISODate {
  const pas = pasDe(p);
  const k = Math.floor((parMois(p) ? moisEntre(p.anchorDate, date) : diffDays(p.anchorDate, date)) / pas);
  const dates = [-1, 0, 1].map((i) => (parMois(p) ? addMonths(p.anchorDate, (k + i) * pas) : addDays(p.anchorDate, (k + i) * pas)));
  return dates.reduce((m, d) => (Math.abs(diffDays(d, date)) < Math.abs(diffDays(m, date)) ? d : m));
}

/** La date à trois quarts d'un rythme après celle-ci : en mois, les mois entiers se comptent au calendrier, le reste en jours, trente par mois. */
function troisQuartsApres(p: Periodicity, date: ISODate): ISODate {
  const n = pasDe(p) * 0.75;
  return parMois(p) ? addDays(addMonths(date, Math.floor(n)), Math.ceil((n % 1) * 30)) : addUnits(date, Math.ceil(n), 'day');
}

function ajouter<T>(m: Map<string, T[]>, cle: string, x: T): void {
  const deja = m.get(cle);
  if (deja) deja.push(x);
  else m.set(cle, [x]);
}

/** Les opérations vivantes qui désignent une occurrence de ce flux. */
export function reprisesDuFlux(ledger: Ledger, flowId: Id): Operation[] {
  ledger = lectureUnie(ledger);
  return ledger.operations.filter((o) => !o.deletedAt && o.plannedFlowId === flowId && !!o.plannedDate);
}

/**
 * Pour chaque date que désignent ces opérations du flux, la date de son rythme pour laquelle elle vaut (#681, points 3
 * et 5), qu'une occurrence y tombe ou non ; une date sans correspondance n'y est pas. Chaque étape sert toutes les
 * dates, de la plus ancienne à la plus récente, avant la suivante, et une date du rythme ne sert qu'une fois. Les
 * opérations qui désignent la même date, un double rapprochement (#481), vont ensemble. L'opération bancaire qui
 * reprend la saisie d'une occurrence réalise cette occurrence (D88) : sa date se lit comme celle d'une reprise directe.
 * `voisines` : d'autres dates reprises, qui ne se servent pas ici, ne donnent pas le décalage, mais comptent pour juger
 * si une reprise est seule.
 */
export function rhythmDates(ledger: Ledger, f: PlannedFlow, reprises: Operation[], voisines: ISODate[] = []): Map<ISODate, ISODate> {
  ledger = lectureUnie(ledger);
  const p = f.periodicity;
  const anciennes = [...new Set(reprises.map((o) => o.plannedDate!))].sort();
  const out = new Map<ISODate, ISODate>();
  // Un flux qui n'arrive qu'une fois n'a qu'une occurrence : la seule reprise vaut pour elle (point 5).
  if (anciennes.length === 1 && isOnce(f)) return out.set(anciennes[0]!, p.anchorDate);
  for (const d of anciennes) if (duRythme(p, d)) out.set(d, d);
  if (out.size === anciennes.length) return out;

  const prises = new Set(out.values());
  const etape = (trouver: (ancienne: ISODate) => ISODate | undefined) => {
    for (const d of anciennes) {
      const trouvee = out.has(d) ? undefined : trouver(d);
      if (trouvee === undefined || prises.has(trouvee)) continue;
      out.set(d, trouvee);
      prises.add(trouvee);
    }
  };
  // Un rythme rallongé laisse des reprises en trop : trop proches d'une autre, elles ne prennent pas une occurrence à venir.
  const toutes = [...new Set([...anciennes, ...voisines])].sort();
  const isolees = new Set(toutes.filter((d, i) => (i === 0 || d >= troisQuartsApres(p, toutes[i - 1]!)) && (i === toutes.length - 1 || toutes[i + 1]! >= troisQuartsApres(p, d))));
  const saisies = new Map(reprises.map((o) => [o.id, o.plannedDate!]));
  const payees = new Map<ISODate, ISODate[]>();
  for (const o of alive(ledger.operations)) {
    const d = o.origin !== 'imported' ? undefined : (saisies.get(o.id) ?? (o.resumedOperationId ? saisies.get(o.resumedOperationId) : undefined));
    if (d) ajouter(payees, d, o.date);
  }
  // Les prélèvements tombaient-ils déjà au nouveau jour ? La dernière reprise bancaire le dit, et toutes se décalent comme elle.
  const derniere = anciennes.filter((d) => !out.has(d) && payees.has(d)).at(-1);
  if (derniere && isolees.has(derniere)) {
    const ecart = (x: { jour: ISODate; date: ISODate }) => Math.abs(diffDays(x.jour, x.date));
    const lue = payees.get(derniere)!.map((jour) => ({ jour, date: laPlusProche(p, jour) })).sort((a, b) => ecart(a) - ecart(b) || (a.jour < b.jour ? -1 : 1))[0]!;
    if (ecart(lue) <= Math.abs(diffDays(derniere, lue.jour)) && ecart(lue) <= f.dateWindowDays) {
      const decalage = diffDays(derniere, lue.date);
      etape((d) => (isolees.has(d) ? laPlusProche(p, addDays(d, decalage)) : undefined));
    }
  }
  if (parMois(p)) etape((d) => duMois(p, d));
  else if (p.unit === 'week') etape((d) => deLaSemaine(p, d));
  etape((d) => (isolees.has(d) ? laPlusProche(p, d) : undefined));
  return out;
}

/**
 * Pour chaque date que désignent ces opérations du flux, celle de l'occurrence qu'elles rapprochent aujourd'hui ;
 * l'ancienne, quand aucune ne lui correspond (#681, point 4) : le rythme n'y a pas d'occurrence, elle ne prend donc la
 * place d'aucune. Une saison n'a pas d'occurrence à retrouver (#626).
 */
export function occurrenceDates(ledger: Ledger, f: PlannedFlow, reprises: Operation[] = reprisesDuFlux(ledger, f.id)): Map<ISODate, ISODate> {
  const memes = () => new Map(reprises.map((o) => [o.plannedDate!, o.plannedDate!]));
  if (!reprises.length || f.deletedAt || isSeasonal(ledger, f)) return memes();
  const out = memes();
  for (const [ancienne, date] of rhythmDates(ledger, f, reprises)) if (date !== ancienne && validOccurrences(f, date, date).length) out.set(ancienne, date);
  return out;
}

/** La date de l'occurrence que rapproche aujourd'hui cette opération, par son flux et sa date ; rien pour une autre. */
export function occurrenceDateOf(ledger: Ledger, op: Operation): ISODate | undefined {
  if (!op.plannedFlowId || !op.plannedDate) return undefined;
  const f = ledger.plannedFlows.find((x) => x.id === op.plannedFlowId);
  // Le rythme la donne toujours : elle ne change pas, sans lire les autres reprises.
  if (!f || (!isOnce(f) && duRythme(f.periodicity, op.plannedDate))) return op.plannedDate;
  return occurrenceDates(ledger, f).get(op.plannedDate) ?? op.plannedDate;
}

/** Ces dates, pour toutes les opérations vivantes qui en désignent une, par leur identifiant : une seule lecture du grand livre. */
export function occurrenceDatesById(ledger: Ledger): Map<Id, ISODate> {
  return datesDesOccurrences(ledger);
}

const datesDesOccurrences = gardePendantLaLecture(lireDatesDesOccurrences);

function lireDatesDesOccurrences(ledger: Ledger): Map<Id, ISODate> {
  const parFlux = new Map<Id, Operation[]>();
  for (const o of alive(lectureUnie(ledger).operations)) if (o.plannedFlowId && o.plannedDate) ajouter(parFlux, o.plannedFlowId, o);
  const flux = new Map(ledger.plannedFlows.map((f) => [f.id, f]));
  const out = new Map<Id, ISODate>();
  for (const [id, reprises] of parFlux) {
    const f = flux.get(id);
    const dates = f && occurrenceDates(ledger, f, reprises);
    for (const o of reprises) out.set(o.id, dates?.get(o.plannedDate!) ?? o.plannedDate!);
  }
  // La copie d'une autre source qui porte l'occurrence se lit comme l'opération qui la rapproche (#577).
  for (const [id, copies] of copiesByOperation(ledger)) if (out.has(id)) for (const c of copies) out.set(c.id, out.get(id)!);
  return out;
}
