/**
 * La charge à montant variable (#624) : une échéance (D53) dont le prélèvement — son flux — est marqué
 * « montant variable » (D12). Elle se déclare par son total de l'année et son rythme ; le montant par
 * facture en est la moyenne, et la réserve de la tirelire absorbe les factures fortes et faibles.
 *
 * Rien de neuf ne se stocke : le besoin garde son montant par échéance, et le total de l'année se
 * recalcule du montant et du rythme (D89). Trois lectures : ce que vaut un total saisi, quelle échéance
 * est une charge variable, et ce que ses factures payées ont coûté sur douze mois.
 */
import type { Cents, Id, ISODate, Ledger, Need, Periodicity, PlannedFlow } from './model.js';
import { activeAt, alive, flowTirelire, monthsOf, needName, realizedOccurrence } from './model.js';
import { addDays, addMonths, diffDays } from './dates.js';
import { nextOccurrence, occurrencesBetween } from './periods.js';
import { divideCents } from './money.js';
import { indexLedger } from './balances.js';
import { isOnce } from './depense-unique.js';
import { occurrenceDatesById } from './correspondance.js';
import { enLecture } from './lecture-gardee.js';

/** L'écart, en jours, au-delà duquel une occurrence du flux n'est plus celle d'une échéance (D53). */
const NEAR_DAYS = 15;

/** Le refus d'un total de l'année absent, nul ou négatif. */
export const ANNUAL_TOTAL_REFUSAL = 'Indiquez le total de l’année, en positif.';

/** Le total de l'année d'une échéance : son montant × 12 ÷ le nombre de mois de son rythme ; rien pour un rythme en jours ou en semaines. */
export function annualTotalOf(amount: Cents, p: Periodicity | undefined): Cents | undefined {
  if (!p || p.unit === 'day' || p.unit === 'week') return undefined;
  return Math.round((amount * 12) / monthsOf(p));
}

/** Ce que donne un total de l'année saisi, avant d'enregistrer. */
export interface AnnualTotalReading {
  /** Le montant par facture, en moyenne, au centime le plus proche : ce qui s'enregistre. */
  amount: Cents;
  /** Ce qu'il faut mettre de côté par mois. */
  perMonth: Cents;
  /** Le total de l'année que donne ce montant ; il diffère du total saisi quand celui-ci ne se divise pas au centime. */
  annualTotal: Cents;
}

/** Lit un total de l'année pour une facture tous les `months` mois ; rien s'il est absent, nul ou négatif, ou trop petit pour une facture. */
export function readAnnualTotal(total: Cents | undefined, months: number): AnnualTotalReading | undefined {
  if (total === undefined || !(total > 0)) return undefined;
  const m = Math.max(1, months || 1);
  const amount = Math.round((total * m) / 12);
  if (amount <= 0) return undefined;
  return { amount, perMonth: divideCents(amount, m), annualTotal: Math.round((amount * 12) / m) };
}

/** Deux versions d'une même échéance (D50) : l'une s'ouvre le lendemain de la clôture de l'autre, sous le même nom. */
const suit = (a: Need, b: Need): boolean => a.tirelireId === b.tirelireId && b.kind === 'dueDate' && !!a.activeTo && b.activeFrom === addDays(a.activeTo, 1) && a.name === b.name;

/**
 * Le flux qui paie chaque échéance d'une tirelire à une date : parmi les besoins et les flux en vigueur
 * — à défaut de flux en vigueur, tous, comme `dueDateFlowForNeed` —, du couple le plus proche au plus
 * éloigné, par la date, puis le rythme, puis le montant, chacun une seule fois. Une tirelire porte
 * plusieurs échéances (D28) : un flux n'en paie qu'une. Une échéance que rien ne paie n'en prend pas
 * une autre : le flux doit avoir, dans l'année qui vient, une occurrence à quinze jours au plus d'une
 * des siennes ; et une échéance close sans suite garde le flux resté ouvert qui lui ressemble le plus.
 */
function payingFlows(ledger: Ledger, tirelireId: Id, date: ISODate): Map<Id, PlannedFlow> {
  const echeances = alive(ledger.needs).filter((n) => n.kind === 'dueDate' && n.tirelireId === tirelireId && !!n.periodicity);
  const needs = echeances.filter((n) => activeAt(n, date) || (!!n.activeTo && n.activeTo < date && !echeances.some((b) => suit(n, b))));
  const tous = alive(ledger.plannedFlows).filter((f) => f.kind === 'dueDate' && flowTirelire(f) === tirelireId);
  const enVigueur = tous.filter((f) => activeAt(f, date));
  const couples = needs.flatMap((n) => {
    // L'année entière, pas la seule prochaine échéance : un rythme corrigé sans son flux ne doit pas changer la réponse d'un mois à l'autre.
    const prochaine = nextOccurrence(n.periodicity!, date);
    const unAn = addMonths(date, 12);
    // Une dépense unique n'a que la sienne (#592).
    const dues = isOnce(n) ? [n.periodicity!.anchorDate] : occurrencesBetween(n.periodicity!, date, prochaine > unAn ? prochaine : unAn);
    return (enVigueur.length ? enVigueur : tous).flatMap((f) => {
      const ecarts = dues.flatMap((due) => occurrencesBetween(f.periodicity, addDays(due, -NEAR_DAYS), addDays(due, NEAR_DAYS)).filter((o) => !isOnce(f) || o === f.activeTo).map((o) => Math.abs(diffDays(o, due))));
      if (!ecarts.length) return [];
      return [{ n, f, jours: Math.min(...ecarts), rythme: Math.abs(monthsOf(f.periodicity) - monthsOf(n.periodicity!)), close: activeAt(n, date) ? 0 : 1, montant: Math.abs(Math.abs(f.amount) - (n.amount ?? 0)) }];
    });
  });
  // À date et rythme égaux, l'échéance en vigueur passe avant celle qui est close.
  couples.sort((a, b) => a.jours - b.jours || a.rythme - b.rythme || a.close - b.close || a.montant - b.montant);
  const out = new Map<Id, PlannedFlow>();
  const pris = new Set<Id>();
  for (const { n, f } of couples) {
    if (out.has(n.id) || pris.has(f.id)) continue;
    out.set(n.id, f);
    pris.add(f.id);
  }
  return out;
}

/** La date où lire un besoin : celle demandée, ramenée dans sa période de validité (D50). */
const dateInForce = (n: Need, date: ISODate): ISODate => (n.activeFrom && date < n.activeFrom ? n.activeFrom : n.activeTo && date > n.activeTo ? n.activeTo : date);

/** Le flux qui paie cette échéance à une date, chacun n'en payant qu'une ; rien si aucun ne la paie. */
export const payingFlow = (ledger: Ledger, n: Need, date: ISODate): PlannedFlow | undefined => (n.kind === 'dueDate' ? payingFlows(ledger, n.tirelireId, dateInForce(n, date)).get(n.id) : undefined);

/** Une échéance dont le prélèvement est marqué « montant variable ». */
export function isVariableCharge(ledger: Ledger, n: Need, date: ISODate): boolean {
  return !!payingFlow(ledger, n, date)?.variable;
}

/** Le total de l'année d'une charge à montant variable ; rien pour tout autre besoin, ni pour une dépense unique, qui n'a pas d'année (#592). */
export function variableChargeTotal(ledger: Ledger, n: Need, date: ISODate): Cents | undefined {
  return !isOnce(n) && isVariableCharge(ledger, n, date) ? annualTotalOf(n.amount ?? 0, n.periodicity) : undefined;
}

/** Une charge à montant variable, sur les douze mois qui finissent à la date de lecture. */
export interface VariableChargeReview {
  /** Le besoin en vigueur à la date de lecture ; à défaut, le dernier dont une facture est payée. */
  needId: Id;
  tirelireId: Id;
  name: string;
  /** Les douze mois lus, bornes comprises. */
  from: ISODate;
  to: ISODate;
  /** Le nombre de factures payées dont l'échéance y tombe. */
  bills: number;
  /** Leur somme, en positif. */
  paid: Cents;
  /** Ce qui était prévu pour ces mêmes factures : le montant en vigueur à l'échéance de chacune (D50). */
  planned: Cents;
  /** Payé − prévu. */
  variance: Cents;
  /** Le total de l'année déclaré, en vigueur à la date de lecture ; null quand la charge n'est plus en vigueur. */
  annualTotal: Cents | null;
}

/**
 * L'année de chaque charge à montant variable, une ligne par charge (#624, point 5) : les versions
 * d'un besoin révisé (D50) n'en font qu'une, qu'elles se suivent ou que le même flux les paie. Une
 * échéance sans facture n'entre ni dans le payé ni dans le prévu ; sans facture payée, pas de ligne.
 */
export function reviewVariableCharges(ledger: Ledger, asOf: ISODate): VariableChargeReview[] {
  return enLecture(ledger, () => lireLesChargesVariables(ledger, asOf));
}

function lireLesChargesVariables(ledger: Ledger, asOf: ISODate): VariableChargeReview[] {
  const idx = indexLedger(ledger);
  const byId = new Map(alive(ledger.operations).map((o) => [o.id, o]));
  const dates = occurrenceDatesById(ledger);
  const from = addDays(addMonths(asOf, -12), 1);
  const out: VariableChargeReview[] = [];
  for (const e of idx.tireliresById.values()) {
    const needs = alive(ledger.needs).filter((n) => n.tirelireId === e.id && n.kind === 'dueDate' && !!n.periodicity && !isOnce(n));
    if (!needs.length || !alive(ledger.plannedFlows).some((f) => f.variable && f.kind === 'dueDate' && flowTirelire(f) === e.id)) continue;

    // Les versions d'une même charge se réunissent par le flux qui les paie, ou parce qu'elles se suivent.
    const parent = new Map<string, string>();
    const racine = (x: string): string => {
      const p = parent.get(x);
      return p === undefined ? x : racine(p);
    };
    const unir = (a: string, b: string) => {
      const [ra, rb] = [racine(a), racine(b)];
      if (ra !== rb) parent.set(ra, rb);
    };
    for (const a of needs) {
      const suites = needs.filter((b) => suit(a, b));
      if (suites.length === 1 && needs.filter((x) => suit(x, suites[0]!)).length === 1) unir(a.id, suites[0]!.id);
      const f = payingFlow(ledger, a, asOf);
      if (f) unir(a.id, `flux:${f.id}`);
    }

    const factures: Array<{ need: Need; due: ISODate; flow: PlannedFlow; paid: Cents }> = [];
    for (const n of needs) {
      const debut = n.activeFrom && n.activeFrom > from ? n.activeFrom : from;
      const fin = n.activeTo && n.activeTo < asOf ? n.activeTo : asOf;
      for (const due of occurrencesBetween(n.periodicity!, debut, fin)) {
        const flow = payingFlows(ledger, e.id, due).get(n.id);
        if (!flow) continue;
        const paid = (idx.entriesByTirelire.get(e.id) ?? [])
          .filter((x) => {
            if (x.effect >= 0 || x.date > asOf) return false;
            const o = realizedOccurrence(x.operation, byId, dates);
            return o?.flowId === flow.id && Math.abs(diffDays(o.date, due)) <= NEAR_DAYS;
          })
          .reduce((s, x) => s - x.effect, 0);
        if (paid === 0) continue;
        unir(n.id, `flux:${flow.id}`);
        factures.push({ need: n, due, flow, paid });
      }
    }
    factures.sort((a, b) => (a.due < b.due ? -1 : 1));

    for (const charge of new Set(needs.map((n) => racine(n.id)))) {
      const siennes = factures.filter((x) => racine(x.need.id) === charge);
      const derniere = siennes.at(-1);
      if (!derniere) continue;
      const courant = needs.find((n) => racine(n.id) === charge && activeAt(n, asOf));
      if (!(courant ? isVariableCharge(ledger, courant, asOf) : derniere.flow.variable)) continue;
      const need = courant ?? derniere.need;
      const paid = siennes.reduce((s, x) => s + x.paid, 0);
      const planned = siennes.reduce((s, x) => s + (x.need.amount ?? 0), 0);
      const annualTotal = courant ? annualTotalOf(courant.amount ?? 0, courant.periodicity) ?? null : null;
      out.push({ needId: need.id, tirelireId: e.id, name: needName(need, e), from, to: asOf, bills: siennes.length, paid, planned, variance: paid - planned, annualTotal });
    }
  }
  return out;
}
