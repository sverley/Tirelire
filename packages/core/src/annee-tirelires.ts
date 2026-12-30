/**
 * « Vos tirelires, période par période » (#816, D89) : pour chaque tirelire et chaque période d'une durée,
 * ce qu'elle avait au début, ce qu'elle a reçu, payé et rendu, et ce qu'elle contient à la fin. Rien n'est
 * un second calcul : le solde au début et ce qui est rendu viennent de la chronologie des soldes
 * (`tirelireTimeline`, D29), les mouvements sont les écritures qu'elle compte. Rien ne se stocke ni ne s'écrit (I10).
 */
import { indexLedger, tirelireTimeline, type LedgerIndex } from './balances.js';
import { alive, needActive, needName, openingTotal, shownLabel, type Cents, type Id, type ISODate, type Ledger, type Need, type Tirelire } from './model.js';
import type { Period } from './periods.js';
import { enLecture } from './lecture-gardee.js';

/** Ce qui fait un reçu, un payé ou un rendu : une dotation, une part d'un lissage décidé, une part d'opération, ce qui est rendu. */
export interface TirelireYearLine {
  kind: 'dotation' | 'smoothing' | 'operation' | 'returned';
  /** Dans quel total elle compte : reçu (signé), payé (positif) ou rendu (signé). */
  total: 'received' | 'paid' | 'returned';
  date: ISODate;
  /** Le nom du besoin d'une dotation, le libellé de l'opération ; vide pour ce qui est rendu et le lissage. */
  label: string;
  /** Signé comme dans son total : un payé est positif, un déficit effacé est un rendu négatif. */
  amount: Cents;
  operationId?: Id;
  needId?: Id;
}

export interface TirelireYearPeriod {
  key: string;
  label: string;
  start: ISODate;
  end: ISODate;
  before: Cents;
  received: Cents;
  paid: Cents;
  /** Rendu au non affecté à la fin de la période ; négatif : déficit effacé ; 0 tant que la période n'est pas finie. */
  returned: Cents;
  after: Cents;
  details: TirelireYearLine[];
}

export interface TirelireYear {
  tirelireId: Id;
  name: string;
  /** Sur les périodes montrées. */
  received: Cents;
  paid: Cents;
  returned: Cents;
  /** À la fin de la dernière période montrée. */
  balance: Cents;
  /** De la plus ancienne à la plus récente. */
  periods: TirelireYearPeriod[];
}

/**
 * Chaque tirelire sur les périodes de la durée (`durationPeriods`), lue à `asOf`, par nom. Ses périodes vont
 * de la première à la dernière où elle est ouverte et porte un solde, un mouvement ou un besoin en vigueur ;
 * une tirelire qui n'en a aucune ne paraît pas.
 */
export function readTirelireYears(ledger: Ledger, periods: Period[], asOf: ISODate): TirelireYear[] {
  return enLecture(ledger, () => lireLesAnnees(ledger, periods, asOf));
}

function lireLesAnnees(ledger: Ledger, periods: Period[], asOf: ISODate): TirelireYear[] {
  const idx = indexLedger(ledger);
  return alive(ledger.tirelires)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
    .flatMap((e) => {
      // Ses besoins se montrent par priorité, puis dans l'ordre du grand livre (#879) ; `needsByTirelire` a le sien, que les calculs suivent.
      const needs = alive(ledger.needs)
        .filter((n) => n.tirelireId === e.id)
        .sort((a, b) => a.priority - b.priority);
      const lues = periods.map((p) => readPeriod(e, needs, idx, p, asOf));
      const premiere = lues.findIndex((x) => x?.shown);
      if (premiere < 0) return [];
      let derniere = lues.length - 1;
      while (!lues[derniere]?.shown) derniere--;
      const montrees = lues.slice(premiere, derniere + 1).flatMap((x) => (x ? [x.read] : []));
      const somme = (k: 'received' | 'paid' | 'returned') => montrees.reduce((s, x) => s + x[k], 0);
      return [{ tirelireId: e.id, name: e.name, received: somme('received'), paid: somme('paid'), returned: somme('returned'), balance: montrees.at(-1)!.after, periods: montrees }];
    });
}

function readPeriod(e: Tirelire, needs: Need[], idx: LedgerIndex, p: Period, asOf: ISODate): { read: TirelireYearPeriod; shown: boolean } | undefined {
  const from = p.start > e.openingDate ? p.start : e.openingDate;
  const to = p.end < asOf ? p.end : asOf;
  if (from > to) return undefined;
  const chronologie = tirelireTimeline(e, idx, p.start);
  const snap = chronologie.find((s) => s.period.start === p.start);
  // La période d'une ouverture après son premier jour n'est pas dans la chronologie : le solde initial, rien de doté ni de rendu.
  const before = snap?.balanceBefore ?? openingTotal(e);

  const details: TirelireYearLine[] = [];
  for (const need of needs) {
    const s = snap?.needs.find((x) => x.needId === need.id);
    const part = s ? s.requested - s.smoothing : 0;
    if (part === 0) continue;
    details.push({ kind: 'dotation', total: part > 0 ? 'received' : 'paid', date: p.start, label: needName(need, e), amount: Math.abs(part), needId: need.id });
  }

  // Un virement interne ne change pas le solde d'une tirelire (D19, #857) : son effet est nul, et ne se lit pas.
  const operations: TirelireYearLine[] = [];
  for (const x of idx.entriesByTirelire.get(e.id) ?? []) {
    if (x.date < from || x.date > to || x.effect === 0) continue;
    const op = x.operation;
    const lissage = idx.smoothingOperations.has(op.id);
    const total = lissage || x.effect > 0 ? 'received' : 'paid';
    const line: TirelireYearLine = { kind: lissage ? 'smoothing' : 'operation', total, date: x.date, label: lissage ? '' : shownLabel(op), amount: total === 'paid' ? -x.effect : x.effect, operationId: op.id };
    operations.push(line);
  }
  details.push(...operations.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)));

  // La libération est datée du dernier jour de la période : elle ne compte qu'une fois ce jour passé.
  const returned = snap && p.end < asOf ? snap.release : 0;
  if (returned !== 0) details.push({ kind: 'returned', total: 'returned', date: p.end, label: '', amount: returned });

  const somme = (t: TirelireYearLine['total']) => details.reduce((s, l) => (l.total === t ? s + l.amount : s), 0);
  const received = somme('received');
  const paid = somme('paid');
  const after = before + received - paid - returned;
  const shown = before !== 0 || after !== 0 || details.length > 0 || needs.some((n) => needActive(n, from) || (n.activeFrom !== undefined && n.activeFrom > from && n.activeFrom <= to));
  return { read: { key: p.key, label: p.label, start: p.start, end: p.end, before, received, paid, returned, after, details }, shown };
}
