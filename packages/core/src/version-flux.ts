/**
 * Un flux et sa nouvelle version (#676, D51) : corriger un flux « à partir de la période suivante », c'est clore
 * l'ancien la veille et en ouvrir un nouveau ce jour-là. Ici, ce qui fait qu'une occurrence d'après la coupure,
 * déjà reprise, corrigée ou masquée, le reste sous la nouvelle version (D24) : l'opération qui la reprend désigne
 * alors la nouvelle version. Rien d'autre d'elle ne change.
 *
 * Le lien entre les deux versions ne se stocke pas : l'identifiant de la nouvelle se déduit de celui de l'ancienne
 * et du jour où elle s'ouvre (`flowVersionKey`). L'assistant, dont le brouillon ne porte aucune opération, le relit
 * ainsi à sa validation, budget JSON enregistré puis repris compris. Interne au cœur.
 */
import { surLectureUnie } from './copies.js';
import type { Ecriture } from './ecran-operations.js';
import { rhythmDates } from './correspondance.js';
import { addUnits, maxDate } from './dates.js';
import { isOnce } from './depense-unique.js';
import { flowVersionKey } from './ids.js';
import { alive, type Id, type ISODate, type Ledger, type Operation, type PlannedFlow } from './model.js';
import { occurrencesBetween } from './periods.js';

/** Cette date est-elle dans la validité du flux, bornes comprises (D23) ? */
export const inValidity = (f: Pick<PlannedFlow, 'activeFrom' | 'activeTo'>, date: ISODate): boolean => (!f.activeFrom || date >= f.activeFrom) && (!f.activeTo || date <= f.activeTo);

/** Les occurrences du flux entre deux dates, dans sa validité : les seules qu'il reconnaisse (D12). */
export const validOccurrences = (f: PlannedFlow, from: ISODate, to: ISODate): ISODate[] => occurrencesBetween(f.periodicity, from, to).filter((d) => inValidity(f, d));

/** Un flux arrêté à `end`, ou à sa propre fin si elle vient avant, sans se lire « une seule fois » : clos à son ancrage, celui-ci recule d'un cycle. */
export function closeFlow(f: PlannedFlow, end: ISODate): PlannedFlow {
  if (f.activeTo && f.activeTo <= end) return f;
  const closed: PlannedFlow = { ...f, activeTo: end };
  if (!isOnce(closed)) return closed;
  const { interval, unit, anchorDate } = f.periodicity;
  let cycles = 1;
  const recule = () => addUnits(anchorDate, -cycles * interval, unit);
  while (addUnits(recule(), cycles * interval, unit) !== anchorDate) cycles++;
  return { ...closed, periodicity: { ...f.periodicity, anchorDate: recule() }, activeFrom: f.activeFrom ? maxDate(f.activeFrom, anchorDate) : anchorDate };
}

/** L'identifiant de la version qui s'ouvre à cette date : le premier que ne porte encore aucune ligne, retirée comprise. */
export function newFlowVersionId(ledger: Ledger, flowId: Id, from: ISODate): Id {
  const pris = new Set(ledger.plannedFlows.map((f) => f.id));
  let rang = 0;
  while (pris.has(flowVersionKey(flowId, from, rang))) rang++;
  return flowVersionKey(flowId, from, rang);
}

/** Les versions vivantes qui suivent ce flux clos. */
export function versionsAfter(ledger: Ledger, f: PlannedFlow): PlannedFlow[] {
  const lignes = new Map(ledger.plannedFlows.map((x) => [x.id, x]));
  const dates = new Set(alive(ledger.plannedFlows).flatMap((x) => (x.activeFrom && x.activeFrom > f.activeTo! ? [x.activeFrom] : [])));
  const out: PlannedFlow[] = [];
  for (const d of dates)
    for (let rang = 0, x: PlannedFlow | undefined; (x = lignes.get(flowVersionKey(f.id, d, rang))); rang++) if (!x.deletedAt) out.push(x);
  return out;
}

/** Ce flux et toutes les versions vivantes qui lui succèdent, de proche en proche (D51, #628). */
export function withLaterVersions(ledger: Ledger, f: PlannedFlow): PlannedFlow[] {
  const out = [f];
  for (const x of out) if (x.activeTo) out.push(...versionsAfter(ledger, x).filter((y) => !out.includes(y)));
  return out;
}

/** Les flux vivants, chacun avec ses versions, la première d'abord (D51). */
export function versionsOfFlows(ledger: Ledger): PlannedFlow[][] {
  const flows = alive(ledger.plannedFlows);
  const followers = new Set(flows.flatMap((f) => (f.activeTo ? versionsAfter(ledger, f).map((x) => x.id) : [])));
  return flows.filter((f) => !followers.has(f.id)).map((f) => withLaterVersions(ledger, f));
}

/** La version vivante à laquelle ce flux succède, close avant qu'il s'ouvre ; rien s'il n'en suit aucune. */
export const versionBefore = (ledger: Ledger, f: PlannedFlow): PlannedFlow | undefined =>
  f.activeFrom ? alive(ledger.plannedFlows).find((x) => !!x.activeTo && x.activeTo < f.activeFrom! && versionsAfter(ledger, x).some((y) => y.id === f.id)) : undefined;

/**
 * Les opérations dont l'occurrence passe à la version suivante de leur flux (D24) : elles désignent une date d'après
 * sa fin, et cette version a une occurrence qui lui correspond (D88, #681). Leur date, leur montant, leur ventilation,
 * leur catégorie et leur état restent ; seul le flux qu'elles désignent change.
 */
export function carriedOperations(ledger: Ledger): Operation[] {
  return surLectureUnie(ledger, (l) => ({ operations: portees(l), subOperations: [] })).operations;
}

function portees(ledger: Ledger): Operation[] {
  const suites = new Map<Id, PlannedFlow[]>();
  const vers = new Map<Id, PlannedFlow>();
  const voisines = new Map<Id, ISODate[]>();
  const reprises = new Map<Id, Operation[]>();
  for (const o of alive(ledger.operations)) {
    if (!o.plannedFlowId || !o.plannedDate) continue;
    const siennes = reprises.get(o.plannedFlowId);
    if (siennes) siennes.push(o);
    else reprises.set(o.plannedFlowId, [o]);
  }
  for (const depart of alive(ledger.plannedFlows)) {
    const siennes = depart.activeTo ? reprises.get(depart.id) : undefined;
    if (!siennes) continue;
    // Le jour de l'ancienne version a pu changer lui aussi : l'occurrence est après la coupure là où elle se lit aujourd'hui.
    const dates = rhythmDates(ledger, depart, siennes);
    for (const op of siennes) {
      const date = dates.get(op.plannedDate!) ?? op.plannedDate!;
      let f: PlannedFlow | undefined = depart;
      while (f?.activeTo && date > f.activeTo) {
        if (!suites.has(f.id)) suites.set(f.id, versionsAfter(ledger, f));
        f = suites.get(f.id)!.find((x) => date >= x.activeFrom!);
      }
      if (!f || f === depart) continue;
      vers.set(op.id, f);
      if (!voisines.has(f.id)) voisines.set(f.id, []);
      voisines.get(f.id)!.push(...siennes.map((o) => o.plannedDate!));
    }
  }
  // Celles qui n'y trouvent pas d'occurrence restent à l'ancienne version : les autres se relisent alors sans elles.
  // Les reprises de l'ancienne version comptent comme voisines : une reprise qu'un rythme rallongé laisse en trop ne
  // prend pas plus une occurrence à venir qu'en corrigeant sur place.
  for (const f of new Set(vers.values())) {
    const sur = (reprises.get(f.id) ?? []).filter((o) => !vers.has(o.id));
    for (let encore = true; encore; ) {
      const venues = [...reprises.values()].flat().filter((o) => vers.get(o.id) === f);
      const dates = rhythmDates(ledger, f, [...sur, ...venues], voisines.get(f.id));
      const sans = venues.filter((o) => {
        const d = dates.get(o.plannedDate!);
        return !d || !validOccurrences(f, d, d).length;
      });
      for (const o of sans) vers.delete(o.id);
      encore = sans.length > 0;
    }
  }
  return alive(ledger.operations).flatMap((o) => (vers.has(o.id) ? [{ ...o, plannedFlowId: vers.get(o.id)!.id }] : []));
}

/** Le grand livre avec ces occurrences passées à leur version suivante ; le même, s'il n'y en a pas. */
export function withCarriedOperations(ledger: Ledger): Ledger {
  const passees = new Map(carriedOperations(ledger).map((o) => [o.id, o]));
  return passees.size ? { ...ledger, operations: ledger.operations.map((o) => passees.get(o.id) ?? o) } : ledger;
}

/** L'écriture qui coupe des flux, avec les opérations dont l'occurrence passe à leur version suivante (D24) ; la même, si elle n'en coupe aucun. */
export function withCarriedInto(ledger: Ledger, ecriture: Ecriture): Ecriture {
  if (!ecriture.plannedFlows?.length) return ecriture;
  const flux = new Map(ecriture.plannedFlows.map((f) => [f.id, f]));
  const operations = new Map(ledger.operations.map((o) => [o.id, o]));
  for (const o of ecriture.operations) operations.set(o.id, o);
  const passees = carriedOperations({ ...ledger, operations: [...operations.values()], plannedFlows: [...ledger.plannedFlows.filter((f) => !flux.has(f.id)), ...flux.values()] });
  const ids = new Set(passees.map((o) => o.id));
  return { ...ecriture, operations: [...ecriture.operations.filter((o) => !ids.has(o.id)), ...passees] };
}
