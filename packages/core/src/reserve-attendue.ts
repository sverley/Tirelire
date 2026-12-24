/**
 * Ce qu'une échéance devrait avoir à une date (D98, #756) : dans une tirelire qui porte un matelas,
 * c'est ce qui sépare l'argent des charges de celui du matelas. Une lecture : rien ne s'en stocke, et
 * aucune dotation n'en dépend (D29, D89).
 */
import type { LedgerIndex } from './balances.js';
import { needCruise, needRoundingIn } from './balances.js';
import { payingFlow } from './charge-variable.js';
import { occurrenceDatesById } from './correspondance.js';
import { addDays, diffDays } from './dates.js';
import { alive, needActive, realizedOccurrence, type Cents, type Id, type ISODate, type Need, type Tirelire } from './model.js';
import { budgetPeriodContaining, nextOccurrence, nextPeriod, occurrencesBetween, previousOccurrence, type Period } from './periods.js';

/** Une échéance payée tombe à quinze jours au plus de sa date, comme partout où un prélèvement se lit. */
const NEAR_DAYS = 15;

/** Le jour où chaque échéance d'une tirelire a été payée, par besoin et par date, lu une fois par index. */
const paiementsDe = new WeakMap<LedgerIndex, Map<Id, Map<string, ISODate>>>();

const cleDe = (n: Need, due: ISODate): string => `${n.id}:${due}`;

/** Un paiement possible : son jour, ce qu'il prend à la tirelire, et l'occurrence qu'il rapproche s'il en rapproche une. */
interface Depense {
  date: ISODate;
  amount: Cents;
  occurrence?: { flowId: Id; date: ISODate } | undefined;
}

/** Les dépenses d'une tirelire : une par occurrence rapprochée, une par opération que rien ne rapproche. */
function depensesDe(tirelireId: Id, idx: LedgerIndex): Depense[] {
  const byId = new Map(alive(idx.ledger.operations).map((o) => [o.id, o]));
  const dates = occurrenceDatesById(idx.ledger);
  const out = new Map<string, Depense>();
  for (const x of idx.entriesByTirelire.get(tirelireId) ?? []) {
    if (x.effect >= 0) continue;
    const occurrence = realizedOccurrence(x.operation, byId, dates);
    const cle = occurrence ? `${occurrence.flowId}:${occurrence.date}` : x.operation.id;
    const deja = out.get(cle);
    if (deja) deja.amount -= x.effect;
    else out.set(cle, { date: x.date, amount: -x.effect, occurrence });
  }
  return [...out.values()];
}

/**
 * Qui paie quoi dans une tirelire (D98) : une dépense ne paie qu'une échéance, et une échéance n'est payée
 * que par une dépense, du couple le plus proche au plus éloigné. D'abord les dépenses qui rapprochent une
 * occurrence du prélèvement ; puis celles que rien ne rapproche, si elles valent au moins la moitié du
 * montant prévu. À distance égale, le montant le plus proche, puis l'échéance la plus ancienne.
 */
function paiements(tirelireId: Id, idx: LedgerIndex): Map<string, ISODate> {
  let parTirelire = paiementsDe.get(idx);
  if (!parTirelire) paiementsDe.set(idx, (parTirelire = new Map()));
  const connus = parTirelire.get(tirelireId);
  if (connus) return connus;
  const out = new Map<string, ISODate>();
  parTirelire.set(tirelireId, out);
  const depenses = depensesDe(tirelireId, idx);
  const couples = (idx.needsByTirelire.get(tirelireId) ?? []).flatMap((n) => {
    if (n.kind !== 'dueDate' || !n.periodicity) return [];
    const flux = new Map<ISODate, Id | undefined>();
    const fluxDe = (due: ISODate): Id | undefined => {
      if (!flux.has(due)) flux.set(due, payingFlow(idx.ledger, n, due)?.id);
      return flux.get(due);
    };
    return depenses.flatMap((x) => {
      const pres = x.occurrence?.date ?? x.date;
      if (!x.occurrence && (!n.amount || 2 * x.amount < n.amount)) return [];
      return occurrencesBetween(n.periodicity!, addDays(pres, -NEAR_DAYS), addDays(pres, NEAR_DAYS))
        .filter((due) => needActive(n, due) && (!x.occurrence || fluxDe(due) === x.occurrence.flowId))
        .map((due) => ({ x, due, cle: cleDe(n, due), rapproche: x.occurrence ? 0 : 1, jours: Math.abs(diffDays(pres, due)), ecart: Math.abs(x.amount - (n.amount ?? 0)) }));
    });
  });
  couples.sort((a, b) => a.rapproche - b.rapproche || a.jours - b.jours || a.ecart - b.ecart || (a.due < b.due ? -1 : a.due > b.due ? 1 : 0));
  const prises = new Set<Depense>();
  for (const { x, cle } of couples) {
    if (prises.has(x) || out.has(cle)) continue;
    prises.add(x);
    out.set(cle, x.date);
  }
  return out;
}

/** Les versions qui se suivent d'une même échéance (D50), de la plus ancienne à la plus récente. */
function versions(n: Need, needs: readonly Need[]): Need[] {
  const suit = (a: Need, b: Need): boolean => b.kind === 'dueDate' && b.id !== a.id && !!a.activeTo && b.activeFrom === addDays(a.activeTo, 1) && a.name === b.name;
  const out = [n];
  for (let avant = needs.find((x) => x.kind === 'dueDate' && suit(x, n)); avant && !out.includes(avant); avant = needs.find((x) => x.kind === 'dueDate' && suit(x, out[0]!))) out.unshift(avant);
  for (let apres = needs.find((x) => suit(n, x)); apres && !out.includes(apres); apres = needs.find((x) => suit(out.at(-1)!, x))) out.push(apres);
  return out;
}

/**
 * Le jour où l'échéance `due` du besoin a été payée sur sa tirelire (`paiements`) ; `null` : elle ne l'est
 * pas. Sans prélèvement, une échéance est réputée payée à sa date.
 */
function paidOn(n: Need, due: ISODate, idx: LedgerIndex): ISODate | null {
  const jour = paiements(n.tirelireId, idx).get(cleDe(n, due));
  return payingFlow(idx.ledger, n, due) ? (jour ?? null) : due;
}

/**
 * Ce que chaque échéance d'une tirelire qui porte un matelas devrait avoir à cette date (D98) : le
 * montant de sa prochaine échéance non payée, moins ce que les périodes qui restent à doter jusqu'à
 * elle y mettront. Une échéance passée que rien n'a payée est due entière. `doted` : la période de
 * `date` est déjà dotée et les opérations du jour comptent ; sinon, la lecture se fait à son premier
 * jour, avant sa dotation. `lu` : le jour dont le soir compte les paiements, celui de la lecture par
 * défaut. Undefined sans matelas : rien ne se sépare.
 */
export function expectedReserves(e: Tirelire, needs: readonly Need[], idx: LedgerIndex, date: ISODate, doted: boolean, lu: ISODate = doted ? date : addDays(date, -1)): Map<Id, Cents> | undefined {
  if (!needs.some((n) => n.kind === 'buffer')) return undefined;
  const tous = idx.needsByTirelire.get(e.id) ?? [];
  const courante = budgetPeriodContaining(date, idx.startDay);
  const premiere = doted ? nextPeriod(courante, idx.startDay) : courante;
  const out = new Map<Id, Cents>();
  for (const n of needs) {
    if (n.kind !== 'dueDate' || !n.periodicity) continue;
    const suite = versions(n, tous).filter((v) => !!v.periodicity);
    const enVigueur = (d: ISODate): Need | undefined => suite.find((v) => needActive(v, d));
    const du = prochaineNonPayee(e, suite, enVigueur, lu, idx);
    if (!du) {
      out.set(n.id, 0);
      continue;
    }
    let reste = du.version.amount ?? 0;
    for (let p: Period = premiere; p.start <= du.date && reste > 0; p = nextPeriod(p, idx.startDay)) {
      const v = enVigueur(p.start);
      if (v) reste -= needCruise(v) + needRoundingIn(v, p);
    }
    out.set(n.id, Math.min(Math.max(0, reste), n.amount ?? 0));
  }
  return out;
}

/**
 * La première échéance que rien n'a payée au soir de `lu` : la dernière passée, depuis l'ouverture de la
 * tirelire, ou une suivante — chacune avec la version en vigueur à sa date, son rythme et son montant.
 */
function prochaineNonPayee(e: Tirelire, suite: Need[], enVigueur: (d: ISODate) => Need | undefined, lu: ISODate, idx: LedgerIndex): { version: Need; date: ISODate } | undefined {
  let depuis = addDays(lu, 1);
  for (const v of suite.slice().reverse()) {
    if (v.activeFrom && v.activeFrom > lu) continue;
    const passee = previousOccurrence(v.periodicity!, addDays(v.activeTo && v.activeTo < lu ? v.activeTo : lu, 1));
    if (passee === undefined || (v.activeFrom && passee < v.activeFrom)) continue;
    if (passee >= e.openingDate) depuis = passee;
    break;
  }
  // Chaque tour avance d'une échéance, ou d'une version ; une échéance payée d'avance laisse la place à la suivante.
  for (let tour = 0; tour < 60; tour++) {
    const jour = depuis;
    const version = enVigueur(jour) ?? suite.find((v) => v.activeFrom !== undefined && v.activeFrom > jour);
    if (!version) return undefined;
    const date = nextOccurrence(version.periodicity!, version.activeFrom && version.activeFrom > jour ? version.activeFrom : jour);
    if (version.activeTo && date > version.activeTo) {
      depuis = addDays(version.activeTo, 1);
      continue;
    }
    const paiement = paidOn(version, date, idx);
    if (paiement === null || paiement > lu) return { version, date };
    depuis = addDays(date, 1);
  }
  return undefined;
}
