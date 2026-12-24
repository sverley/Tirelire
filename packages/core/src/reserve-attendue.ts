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
import { budgetPeriodContaining, nextOccurrence, nextPeriod, previousOccurrence, type Period } from './periods.js';

/** Une échéance payée tombe à quinze jours au plus de sa date, comme partout où un prélèvement se lit. */
const NEAR_DAYS = 15;

/** Les reprises du grand livre, lues une fois par index. */
interface Reprises {
  byId: Map<Id, LedgerIndex['ledger']['operations'][number]>;
  dates: Map<Id, ISODate>;
  /** Le jour où chaque échéance a été payée, par besoin et par date ; `null` : elle ne l'est pas. */
  payees: Map<string, ISODate | null>;
}
const reprisesDe = new WeakMap<LedgerIndex, Reprises>();

function reprises(idx: LedgerIndex): Reprises {
  let r = reprisesDe.get(idx);
  if (!r) reprisesDe.set(idx, (r = { byId: new Map(alive(idx.ledger.operations).map((o) => [o.id, o])), dates: occurrenceDatesById(idx.ledger), payees: new Map() }));
  return r;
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
 * Le jour où l'échéance `due` du besoin a été payée sur sa tirelire : celui de la dépense qui rapproche
 * l'occurrence de son prélèvement, à défaut celui d'une dépense voisine que rien ne rapproche et qui
 * vaut au moins la moitié de son montant. Sans prélèvement, une échéance est réputée payée à sa date.
 */
function paidOn(n: Need, due: ISODate, idx: LedgerIndex): ISODate | null {
  const { byId, dates, payees } = reprises(idx);
  const cle = `${n.id}:${due}`;
  const connue = payees.get(cle);
  if (connue !== undefined) return connue;
  const flow = payingFlow(idx.ledger, n, due);
  let jour: ISODate | null = due;
  if (flow) {
    const depenses = (idx.entriesByTirelire.get(n.tirelireId) ?? []).filter((x) => x.effect < 0).map((x) => ({ ...x, occurrence: realizedOccurrence(x.operation, byId, dates) }));
    const paiement =
      depenses.find((x) => x.occurrence?.flowId === flow.id && Math.abs(diffDays(x.occurrence.date, due)) <= NEAR_DAYS) ??
      depenses.find((x) => !x.occurrence && Math.abs(diffDays(x.date, due)) <= NEAR_DAYS && -2 * x.effect >= (n.amount ?? 0));
    jour = paiement?.date ?? null;
  }
  payees.set(cle, jour);
  return jour;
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
