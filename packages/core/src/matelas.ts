/**
 * Le matelas (D98, #756) : ce qu'il couvre, ce qu'il retient et ce qu'il a absorbé, la charge fixe qui s'y
 * rattache, et le refus d'un second matelas dans la même tirelire. Rien ne s'en stocke que le besoin et le
 * rattachement : tout le reste se calcule (D89).
 */
import { listFigure, type ListFigure } from './chiffre-de-liste.js';
import { alive, activeAt, flowTirelireIds, monthsOf, needActive, needName, realizedOccurrence, validityState, shownLabel, type Cents, type Id, type ISODate, type Ledger, type Need, type Periodicity, type PlannedFlow, type Tirelire } from './model.js';
import { flowAllocation } from './automations.js';
import { attribution, indexLedger, needCruise, tirelireBalance, type LedgerIndex, type TirelireEntry } from './balances.js';
import { divideCents } from './money.js';
import { occurrenceDatesById } from './correspondance.js';
import { addDays } from './dates.js';
import { isOnce } from './depense-unique.js';
import { withPlannedOperations } from './forecast.js';
import { budgetPeriodContaining, previousPeriod } from './periods.js';
import { expectedReserves } from './reserve-attendue.js';
import { enLecture } from './lecture-gardee.js';

// ── Ce qui se déclare ─────────────────────────────────────────────────────────────────────────

/** Le refus d'un second matelas en vigueur le même jour dans la même tirelire (D98) ; vide si rien ne l'empêche. `row` remplace la ligne de même identifiant. */
export function secondBufferRefusal(ledger: Pick<Ledger, 'needs' | 'tirelires'>, row: Need): string {
  if (row.kind !== 'buffer' || row.deletedAt) return '';
  const autre = alive(ledger.needs).find(
    (n) => n.kind === 'buffer' && n.id !== row.id && n.tirelireId === row.tirelireId && !(n.activeTo && row.activeFrom && n.activeTo < row.activeFrom) && !(row.activeTo && n.activeFrom && row.activeTo < n.activeFrom),
  );
  if (!autre) return '';
  const e = ledger.tirelires.find((t) => t.id === row.tirelireId);
  return `La tirelire${e ? ` « ${e.name} »` : ''} porte déjà un matelas à cette date : une tirelire n’en porte qu’un à la fois.`;
}

/** Le flux sans rattachement : le même s'il n'en a pas. */
export function withoutBuffer(f: PlannedFlow): PlannedFlow {
  if (!f.bufferTirelireId) return f;
  const { bufferTirelireId: _detachee, ...sans } = f;
  return sans;
}

/** Une charge fixe passe-t-elle par une tirelire, par son action ou par sa catégorie (D32, D96) ? */
const paidFromTirelire = (ledger: Ledger, f: PlannedFlow): boolean =>
  flowTirelireIds(f).length > 0 || (flowAllocation(f, new Map(alive(ledger.categories).map((c) => [c.id, c]))) ?? []).some((l) => !!l.tirelireId);

/** La charge fixe est-elle couverte par le matelas de sa tirelire : rattachée, et payée directement par le budget ? */
export const isAttached = (ledger: Ledger, f: PlannedFlow): boolean => f.kind === 'fixedCharge' && !!f.bufferTirelireId && !paidFromTirelire(ledger, f);

/**
 * Rattache une charge fixe à la tirelire dont le matelas la couvre, ou la détache (`undefined`) : la ligne
 * à écrire, ou le refus (D98). Seule une charge fixe qui compte directement au budget se rattache. Les
 * opérations déjà rapprochées restent telles quelles.
 */
export function attachCharge(ledger: Ledger, flowId: Id, tirelireId: Id | undefined): { ok: true; row: PlannedFlow } | { ok: false; message: string } {
  const non = (message: string) => ({ ok: false as const, message });
  const f = alive(ledger.plannedFlows).find((x) => x.id === flowId);
  if (!f) return non('Flux introuvable.');
  if (tirelireId === undefined) return f.bufferTirelireId ? { ok: true, row: withoutBuffer(f) } : non(`« ${f.name} » n’est rattachée à aucune tirelire.`);
  if (!alive(ledger.tirelires).some((t) => t.id === tirelireId)) return non('Tirelire introuvable.');
  if (f.kind !== 'fixedCharge') return non(`« ${f.name} » n’est pas une charge fixe : seule une charge fixe se rattache à un matelas.`);
  if (paidFromTirelire(ledger, f)) return non(`« ${f.name} » est déjà payée par une tirelire, par son action ou par sa catégorie : seule une charge qui compte directement au budget se rattache à un matelas.`);
  return { ok: true, row: { ...f, bufferTirelireId: tirelireId } };
}

/** La part par mois d'un matelas de ce montant pour l'année (D98) : son douzième. */
export const bufferPart = (amount: Cents): Cents => divideCents(amount, 12);

/** La tirelire porte-t-elle un matelas, en vigueur ou à venir, part arrêtée ou non ? */
const carriesBuffer = (ledger: Ledger, tirelireId: Id, asOf: ISODate): boolean => alive(ledger.needs).some((n) => n.kind === 'buffer' && n.tirelireId === tirelireId && !(n.activeTo && n.activeTo < asOf));

/** Ce que l'écran Flux prévus dit et offre pour le matelas d'une charge fixe (D98, #757). */
export interface ChargeBuffer {
  /** La tirelire à laquelle elle est rattachée. */
  tirelireId?: Id;
  tirelireName?: string;
  /** Le matelas de cette tirelire la couvre : la tirelire en porte un, et la charge compte directement au budget. */
  covered: boolean;
  /** Les tirelires où la rattacher, celle où elle l'est comprise ; vide quand elle ne peut pas l'être. */
  tirelires: Array<{ tirelireId: Id; tirelireName: string }>;
}

/** Le matelas d'une charge fixe ; rien pour un autre flux, ni pour une charge qui n'est pas rattachée et ne peut pas l'être. */
export function readChargeBuffer(ledger: Ledger, f: PlannedFlow, asOf: ISODate): ChargeBuffer | undefined {
  if (f.kind !== 'fixedCharge') return undefined;
  const directe = !paidFromTirelire(ledger, f);
  const ici = alive(ledger.tirelires).find((t) => t.id === f.bufferTirelireId);
  const tirelires = directe ? alive(ledger.tirelires).filter((t) => t.id === ici?.id || carriesBuffer(ledger, t.id, asOf)) : [];
  if (!ici && !tirelires.length) return undefined;
  return {
    ...(ici ? { tirelireId: ici.id, tirelireName: ici.name } : {}),
    covered: !!ici && directe && carriesBuffer(ledger, ici.id, asOf),
    tirelires: tirelires.map((t) => ({ tirelireId: t.id, tirelireName: t.name })),
  };
}

// ── Ce qui se lit ─────────────────────────────────────────────────────────────────────────────

/** Une charge que couvre un matelas : une échéance de sa tirelire, ou une charge fixe rattachée. */
export interface CoveredCharge {
  kind: 'dueDate' | 'fixedCharge';
  /** Le besoin d'une échéance, le flux d'une charge fixe. */
  id: Id;
  name: string;
  /** Son total de l'année. */
  annualTotal: Cents;
}

/** Un dépassement que le matelas a absorbé, en tout ou en partie. */
export interface AbsorbedOverrun {
  operationId: Id;
  /** La charge : le nom de son flux, à défaut le libellé de l'opération. */
  name: string;
  date: ISODate;
  /** Ce que le matelas en a pris. */
  amount: Cents;
}

/** Un total de l'année : les charges couvertes, la part que le budget met au matelas, et les deux. */
export interface YearTotals {
  charges: Cents;
  buffer: Cents;
  total: Cents;
}

/** Le suivi d'un matelas à une date (D98). */
export interface BufferReading {
  needId: Id;
  needName: string;
  tirelireId: Id;
  tirelireName: string;
  /** Son plafond : le montant pour l'année. */
  cap: Cents;
  /** Sa part par période ; 0 quand elle est arrêtée. */
  part: Cents;
  stopped: boolean;
  /** Ce qu'il retient à la date de lecture. */
  held: Cents;
  charges: CoveredCharge[];
  /** Le total de l'année de ce qu'il couvre ; une part arrêtée n'y met rien. */
  year: YearTotals;
  /** Ce qu'il a absorbé sur les douze dernières périodes, celle de la date de lecture comprise. */
  absorbed: { from: ISODate; to: ISODate; total: Cents; overruns: AbsorbedOverrun[] };
}

export interface BuffersReading {
  buffers: BufferReading[];
  /** Ce que retiennent tous les matelas ensemble, à part des objectifs. */
  held: Cents;
  /** Le chiffre de la liste des matelas (D110) : leur nombre et ce qu’ils retiennent ensemble. */
  figure: ListFigure;
  year: YearTotals;
}

/** Le total de l'année d'un montant à ce rythme (D47). */
const annual = (amount: Cents, p: Periodicity | undefined): Cents => Math.round((Math.abs(amount) * 12) / (p ? monthsOf(p) : 12));

const somme = (xs: readonly YearTotals[]): YearTotals => {
  const charges = xs.reduce((s, x) => s + x.charges, 0);
  const buffer = xs.reduce((s, x) => s + x.buffer, 0);
  return { charges, buffer, total: charges + buffer };
};

/** Ce que retiennent les matelas d'une tirelire au jour `date`, pour ce solde, les paiements comptant jusqu'au soir de `lu`. */
function heldByBuffer(e: Tirelire, idx: LedgerIndex, date: ISODate, balance: Cents, lu: ISODate): Cents {
  const needs = (idx.needsByTirelire.get(e.id) ?? []).filter((n) => needActive(n, date));
  const held = attribution(e, needs, balance, budgetPeriodContaining(date, idx.startDay).start, expectedReserves(e, needs, idx, date, true, lu));
  return needs.reduce((s, n) => (n.kind === 'buffer' ? s + held.get(n.id)! : s), 0);
}

/** Les échéances d'une tirelire en vigueur à cette date, et son total de l'année. */
const dueDateCharges = (needs: readonly Need[], e: Tirelire): CoveredCharge[] =>
  needs.filter((n) => n.kind === 'dueDate' && !isOnce(n)).map((n) => ({ kind: 'dueDate' as const, id: n.id, name: needName(n, e), annualTotal: annual(n.amount ?? 0, n.periodicity) }));

/** Une charge fixe et son total de l'année. */
const fixedCharge = (f: PlannedFlow): CoveredCharge => ({ kind: 'fixedCharge', id: f.id, name: f.name, annualTotal: annual(f.amount, f.periodicity) });

/** Ce que couvre le matelas d'une tirelire à une date (D98) : ses échéances, puis les charges fixes qu'on lui rattache. */
function coveredCharges(ledger: Ledger, e: Tirelire, date: ISODate): CoveredCharge[] {
  return [
    ...dueDateCharges(alive(ledger.needs).filter((n) => n.tirelireId === e.id && needActive(n, date)), e),
    ...alive(ledger.plannedFlows).filter((f) => f.bufferTirelireId === e.id && isAttached(ledger, f) && activeAt(f, date) && !isOnce(f)).map(fixedCharge),
  ];
}

/**
 * Ce que couvre cette version d'un matelas, lue à cette date (D98) : à venir, ce qu'elle couvrira à son
 * début ; close, ce qu'elle couvrait à sa fin. Vide pour un autre besoin.
 */
export function bufferCharges(ledger: Ledger, n: Need, asOf: ISODate): CoveredCharge[] {
  const e = ledger.tirelires.find((t) => t.id === n.tirelireId);
  if (n.kind !== 'buffer' || !e) return [];
  const etat = validityState(n, asOf);
  return coveredCharges(ledger, e, etat === 'upcoming' ? n.activeFrom! : etat === 'closed' ? n.activeTo! : asOf);
}

/**
 * Les matelas en vigueur à la date de lecture : ce que chacun couvre, retient et a absorbé (D98, points 4
 * et 8 de #633). Les soldes sont ceux du solde prévu à cette date, comme les propositions les lisent.
 */
export function readBuffers(ledger: Ledger, today: ISODate): BuffersReading {
  return enLecture(ledger, () => lireLesMatelas(ledger, today));
}

function lireLesMatelas(ledger: Ledger, today: ISODate): BuffersReading {
  const prevu = withPlannedOperations(ledger, today, today).ledger;
  const idx = indexLedger(prevu);
  const startDay = ledger.settings.periodStartDay;
  const courante = budgetPeriodContaining(today, startDay);
  let debut = courante;
  for (let i = 0; i < 11; i++) debut = previousPeriod(debut, startDay);
  const buffers: BufferReading[] = [];
  for (const e of idx.tireliresById.values()) {
    const needs = (idx.needsByTirelire.get(e.id) ?? []).filter((n) => needActive(n, today));
    const matelas = needs.filter((n) => n.kind === 'buffer');
    if (matelas.length === 0 || e.openingDate > today) continue;
    const parts = attribution(e, needs, tirelireBalance(e, idx, today), courante.start, expectedReserves(e, needs, idx, today, true));
    const charges = coveredCharges(ledger, e, today);
    const overruns = absorbedOverruns(e, idx, debut.start, today);
    for (const [i, n] of matelas.entries()) {
      const stopped = n.monthlyAmount === 0;
      buffers.push({
        needId: n.id,
        needName: needName(n, e),
        tirelireId: e.id,
        tirelireName: e.name,
        cap: n.amount ?? 0,
        part: needCruise(n),
        stopped,
        held: parts.get(n.id)!,
        // Deux matelas dans la même tirelire ne naissent que d'une synchronisation : le premier porte les charges et l'absorbé.
        charges: i === 0 ? charges : [],
        year: somme([{ charges: i === 0 ? charges.reduce((s, c) => s + c.annualTotal, 0) : 0, buffer: stopped ? 0 : (n.amount ?? 0), total: 0 }]),
        absorbed: { from: debut.start, to: today, total: i === 0 ? overruns.reduce((s, x) => s + x.amount, 0) : 0, overruns: i === 0 ? overruns : [] },
      });
    }
  }
  const held = buffers.reduce((s, b) => s + b.held, 0);
  return { buffers, held, figure: listFigure(buffers.length, buffers.length ? [{ amount: held }] : []), year: somme(buffers.map((b) => b.year)) };
}

/**
 * Ce que le matelas d'une tirelire a absorbé entre deux dates : chaque jour de dépense, ce qu'il retenait
 * avant elle moins ce qu'il retient après, attribué aux dépenses qui dépassent ce qui était prévu.
 */
function absorbedOverruns(e: Tirelire, idx: LedgerIndex, from: ISODate, to: ISODate): AbsorbedOverrun[] {
  const { ledger } = idx;
  const byId = new Map(alive(ledger.operations).map((o) => [o.id, o]));
  const dates = occurrenceDatesById(ledger);
  const flows = new Map(ledger.plannedFlows.map((f) => [f.id, f]));
  const parJour = new Map<ISODate, TirelireEntry[]>();
  for (const x of idx.entriesByTirelire.get(e.id) ?? [])
    if (x.date >= from && x.date <= to && x.date >= e.openingDate) parJour.set(x.date, [...(parJour.get(x.date) ?? []), x]);
  const out: AbsorbedOverrun[] = [];
  for (const [jour, entrees] of parJour) {
    const depenses = entrees.filter((x) => x.effect < 0);
    if (depenses.length === 0) continue;
    const apres = tirelireBalance(e, idx, jour);
    const avant = apres - entrees.reduce((s, x) => s + x.effect, 0);
    let pris = heldByBuffer(e, idx, jour, avant, addDays(jour, -1)) - heldByBuffer(e, idx, jour, apres, jour);
    const lues = depenses.map((x) => {
      const flow = flows.get(realizedOccurrence(x.operation, byId, dates)?.flowId ?? '');
      // Une charge fixe rattachée n'y prend que son dépassement ; le prélèvement d'une échéance, ce qui passe son montant.
      return { x, flow, depasse: flow?.kind === 'dueDate' ? Math.max(0, -x.effect - Math.abs(flow.amount)) : -x.effect };
    });
    for (const { x, flow, depasse } of lues) {
      const amount = Math.min(pris, depasse);
      if (amount <= 0) continue;
      pris -= amount;
      out.push({ operationId: x.operation.id, name: flow?.name ?? shownLabel(x.operation), date: jour, amount });
    }
    // Ce qui reste sans dépassement en face — une échéance payée avant d'être réunie — va à la plus forte dépense.
    const [forte] = lues.sort((a, b) => a.x.effect - b.x.effect);
    if (pris > 0 && forte) {
      const deja = out.find((o) => o.operationId === forte.x.operation.id && o.date === jour);
      if (deja) deja.amount += pris;
      else out.push({ operationId: forte.x.operation.id, name: forte.flow?.name ?? shownLabel(forte.x.operation), date: jour, amount: pris });
    }
  }
  return out;
}

// ── Ce qui se propose (D98, #757) ─────────────────────────────────────────────────────────────

/** Le taux du montant proposé, en pour cent du total de l'année des charges que ce matelas couvrira : une hypothèse (D98), écrite ici seulement. */
export const BUFFER_RATE_PCT = 5;
/** Le montant proposé s'arrondit à la dizaine d'euros, et ne descend pas en dessous. */
const BUFFER_STEP: Cents = 1000;

/** Une charge sans matelas ; une échéance dit la tirelire qui la provisionne. */
export interface UncoveredCharge extends CoveredCharge {
  tirelireId?: Id;
  tirelireName?: string;
}

/** Les charges sans matelas à une date, et le matelas proposé pour elles. */
export interface BufferProposal {
  charges: UncoveredCharge[];
  /** Leur total de l'année. */
  annualTotal: Cents;
  ratePct: number;
  /** Le total de l'année des charges qu'il couvrira dans la tirelire proposée, toutes les charges fixes retenues. */
  coveredTotal: Cents;
  /** Le montant proposé pour l'année. */
  amount: Cents;
  /** Les tirelires qui peuvent le porter : celles de ces échéances ; à défaut, une nouvelle tirelire. */
  tirelires: Array<{ tirelireId: Id; tirelireName: string }>;
  /** Celle où il en couvre le plus, sur l'année : le choix de départ ; absente, une nouvelle tirelire. */
  tirelireId?: Id;
}

/**
 * Le montant proposé d'un matelas porté par cette tirelire — aucune : une nouvelle — : le taux, sur les
 * seules charges qu'il couvrira, les échéances de cette tirelire et les charges fixes retenues (toutes,
 * sans `flowIds`). Ce qu'il compte est la réponse du porteur ; le taux, une hypothèse (D98). Rien à couvrir : 0.
 */
export function proposedBufferAmount(charges: readonly UncoveredCharge[], tirelireId: Id | undefined, flowIds?: readonly Id[]): Pick<BufferProposal, 'coveredTotal' | 'amount'> {
  const coveredTotal = charges
    .filter((c) => (c.kind === 'fixedCharge' ? !flowIds || flowIds.includes(c.id) : c.tirelireId === tirelireId))
    .reduce((s, c) => s + c.annualTotal, 0);
  return { coveredTotal, amount: coveredTotal && Math.max(BUFFER_STEP, Math.round((coveredTotal * BUFFER_RATE_PCT) / 100 / BUFFER_STEP) * BUFFER_STEP) };
}

/** Le nom proposé pour la tirelire que le matelas crée. */
export const BUFFER_TIRELIRE_NAME = 'Matelas des charges';

/**
 * Les charges — échéances et charges fixes en vigueur à cette date — qu'aucun matelas ne couvre, leur
 * total de l'année, et le matelas proposé, commun par défaut (D98, #757). Rien quand toutes en ont un.
 * Une charge fixe déjà payée par une tirelire n'y est pas : c'est l'échéance de cette tirelire qui compte.
 */
export function readBufferProposal(ledger: Ledger, asOf: ISODate): BufferProposal | undefined {
  const sans = alive(ledger.tirelires).filter((t) => !carriesBuffer(ledger, t.id, asOf));
  const idsSans = new Set(sans.map((t) => t.id));
  const parTirelire = sans.map((t) => ({
    tirelireId: t.id,
    tirelireName: t.name,
    charges: dueDateCharges(alive(ledger.needs).filter((n) => n.tirelireId === t.id && needActive(n, asOf)), t).filter((c) => c.annualTotal > 0),
  })).filter((t) => t.charges.length > 0);
  const total = (cs: readonly CoveredCharge[]) => cs.reduce((s, c) => s + c.annualTotal, 0);
  const attachees = alive(ledger.tirelires).map((t) => t.id).filter((id) => !idsSans.has(id));
  const charges: UncoveredCharge[] = [
    ...parTirelire.flatMap(({ tirelireId, tirelireName, charges }) => charges.map((c) => ({ ...c, tirelireId, tirelireName }))),
    ...alive(ledger.plannedFlows)
      .filter((f) => f.kind === 'fixedCharge' && activeAt(f, asOf) && !isOnce(f) && !paidFromTirelire(ledger, f) && !attachees.includes(f.bufferTirelireId ?? ''))
      .map(fixedCharge)
      .filter((c) => c.annualTotal > 0),
  ];
  if (!charges.length) return undefined;
  const annualTotal = total(charges);
  const choisie = parTirelire.reduce<(typeof parTirelire)[number] | undefined>((m, t) => (m && total(m.charges) >= total(t.charges) ? m : t), undefined);
  return {
    charges,
    annualTotal,
    ratePct: BUFFER_RATE_PCT,
    ...proposedBufferAmount(charges, choisie?.tirelireId),
    tirelires: parTirelire.map(({ tirelireId, tirelireName }) => ({ tirelireId, tirelireName })),
    ...(choisie ? { tirelireId: choisie.tirelireId } : {}),
  };
}

/** Ce qu'un matelas porté par cette tirelire — aucune : une nouvelle — ferait d'une charge sans matelas. */
export interface BufferReach {
  charge: UncoveredCharge;
  /** `own` : une échéance de cette tirelire, couverte d'office ; `attach` : une charge fixe, à retenir ou non ; `other` : l'échéance d'une autre tirelire, qui ne peut pas l'être. */
  reach: 'own' | 'attach' | 'other';
  reason?: string;
}
export function bufferReach(p: BufferProposal, tirelireId: Id | undefined): BufferReach[] {
  return p.charges.map((charge) =>
    charge.kind === 'fixedCharge'
      ? { charge, reach: 'attach' }
      : charge.tirelireId === tirelireId
        ? { charge, reach: 'own' }
        : { charge, reach: 'other', reason: `Provisionnée par une autre tirelire, « ${charge.tirelireName} » : pour partager ce matelas, il faudrait réunir les deux tirelires.` },
  );
}
