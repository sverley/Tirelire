/**
 * Diviser le virement permanent d'un compte en plusieurs ordres, et les regrouper (#25, D21, D60).
 *
 * Un compte a des **éléments** : ses tirelires à qui le budget y demande quelque chose, et la part des charges
 * s'il en a une. Le panneau de la carte range chaque élément dans un ordre et un seul ; il s'ouvre sur les
 * ordres enregistrés, ou sur l'ordre que le plan propose. Le rangement se lit dans les ventilations
 * enregistrées (`orderArrangement`) et ne se stocke pas : l'enregistrer, c'est écrire les parts des ordres.
 *
 * Rien ne s'écrit ici (I10) : `checkDivision` rend ce que l'écran et la ligne de commande écriront ensemble
 * (`writeDivision`), avec ce qui est à faire chez la banque, ou le refus. Un ordre dont ni le rangement ni le
 * montant ne changent n'est pas réécrit ; un ordre vidé s'arrête la veille de la date de lecture, et ne se
 * supprime que s'il n'a ni passé ni opération qui en reprenne une occurrence.
 */
import { reprisesDuFlux } from './correspondance.js';
import { addDays, addMonths, dateInMonth, maxDate, parseDate } from './dates.js';
import { newOrderPostponement, orderInstruction, recordedOrders, type PostponedStart } from './ecran-plan.js';
import { normalizeLabel } from './ids.js';
import { flowOccurrences, labelRecognizer, readLabelPattern, tracksOperations } from './matching.js';
import { alive, standingOrderTarget, validityState, type AllocationLine, type Cents, type Id, type ISODate, type Ledger, type Operation, type PlannedFlow } from './model.js';
import { formatCents } from './money.js';
import { budgetPeriodContaining, nextPeriod, type Period } from './periods.js';
import { financingOrder, namedTirelires, newStandingOrder, occurrenceRequest, orderArrangement, orderProposal, requestAllocation, transferLabel, type OrderRequest, type Plan, type PlanTransfer } from './plan.js';
import type { LedgerStore } from './store.js';
import { withOrderAllocation } from './ventilation-ordre.js';
import { closeFlow, validOccurrences, withLaterVersions } from './version-flux.js';

/** L'élément qui n'est pas une tirelire : la part des charges du compte (D60). */
export const CHARGES_ELEMENT = '@charges';

/** Un ordre du panneau : l'ordre enregistré `flowId`, ou un ordre nouveau. */
export interface DraftOrder {
  /** Ce qui le désigne dans le brouillon : l'identifiant de l'ordre enregistré, ou un nom de travail. */
  key: string;
  flowId?: Id;
  /** Les éléments rangés là : des tirelires, par leur identifiant, et `CHARGES_ELEMENT`. */
  elements: string[];
  /** Le montant d'un virement, saisi ; absent, il suit : celui de l'ordre enregistré tant que son rangement ne change pas, sinon celui qui se propose. `null` : il ne se lit pas. */
  amount?: Cents | null;
  /** Pour un ordre nouveau, son libellé saisi ; absent, celui qui se propose. */
  label?: string;
  /** Pour un ordre nouveau, son jour du mois saisi ; absent, celui qui se propose. `null` : il ne se lit pas. */
  day?: number | null;
  /** « Regrouper » l'a vidé : il s'arrête, même s'il ne nommait que des tirelires à qui le budget ne demande rien. */
  emptied?: true;
}
export type DivisionDraft = DraftOrder[];

export interface DivisionElement {
  id: string;
  name: string;
  /** Ce que le budget demande pour lui, par période. */
  requested: Cents;
  /** L'ordre du brouillon où il est rangé ; absent : il est à ranger. */
  orderKey?: string;
}

export interface DividedOrder {
  key: string;
  flowId?: Id;
  name: string;
  elements: DivisionElement[];
  /** `kept` : ni son rangement ni son montant ne changent ; `ended` : vidé, il s'arrête ; `empty` : un ordre nouveau où rien n'est rangé, qui ne s'enregistre pas. */
  status: 'kept' | 'changed' | 'new' | 'ended' | 'empty';
  /** Ce que le budget lui demande, par période. */
  requested: Cents;
  /** Pour un ordre qui n'est pas mensuel, ce que le budget demande à chaque virement (D47). */
  requestedPerOccurrence?: Cents;
  /** Le montant d'un virement ; absent s'il ne se lit pas. */
  amount?: Cents;
  /** Son libellé, à recopier chez la banque ; absent d'un ordre enregistré qui n'en a pas de simple. */
  label?: string;
  day?: number;
  /** Pour un ordre nouveau : la date de son premier virement, et pourquoi elle est à la période suivante. */
  start?: ISODate;
  /** Le virement de la période que le relevé ne montre pas (#28), ou celui que l'ordre qu'on divise a déjà fait (`alreadySent`). */
  missed?: ISODate;
  alreadySent?: ISODate;
}

export interface DivisionReading {
  accountId: Id;
  accountName: string;
  /** Ce que le budget demande au compte, par période : la somme des demandes des ordres et de ce qui est à ranger. */
  requested: Cents;
  elements: DivisionElement[];
  orders: DividedOrder[];
}

/** Ce qui est à faire chez la banque, avant ou après avoir enregistré. */
export type BankStep =
  | { kind: 'change'; flowId: Id; name: string; label?: string; from: Cents; to: Cents }
  | { kind: 'create'; name: string; label: string; day: number; amount: Cents; start: ISODate }
  | { kind: 'end'; flowId: Id; name: string; label?: string; amount: Cents };

export type DivisionCheck =
  | {
      ok: true;
      bank: BankStep[];
      /** Les ordres à écrire : ceux qui changent, les nouveaux, et ceux qui s'arrêtent. */
      flows: PlannedFlow[];
      /** Les ordres vidés sans passé, à supprimer. */
      removed: Id[];
      reading: DivisionReading;
    }
  | { ok: false; message: string };

// ── Le brouillon ──────────────────────────────────────────────────────────────────────────────

const demandeDuCompte = (t: PlanTransfer): OrderRequest => ({ permanent: t.permanent, breakdown: t.breakdown, ...(t.charges ? { charges: t.charges } : {}) });

/** Les éléments du compte, ses tirelires dans l'ordre de financement (D06), puis la part des charges. */
function elementsDe(plan: Plan, t: PlanTransfer): DivisionElement[] {
  return [
    ...financingOrder(t.breakdown.filter((b) => b.cruise > 0), plan.lines).map((b) => ({ id: b.tirelireId, name: b.tirelireName, requested: b.cruise })),
    ...(t.charges && t.charges.amount > 0 ? [{ id: CHARGES_ELEMENT, name: 'Part des charges', requested: t.charges.amount }] : []),
  ];
}

/** La carte offre « Diviser en plusieurs ordres » (#25, point 2) : le compte a deux éléments, ou deux ordres, et le budget y demande quelque chose ; jamais sur une période passée, d'où rien ne se date. */
export function divisionOffered(plan: Plan, t: PlanTransfer): boolean {
  if (plan.past) return false;
  const n = elementsDe(plan, t).length;
  return n >= 2 || (n > 0 && (t.bankOrder?.flowIds.length ?? 0) >= 2);
}

/** Ce que chaque ordre enregistré du compte porte : les éléments qu'il nomme, et la part des charges pour un seul (D60, #844). */
function rangementEnregistre(ledger: Ledger, plan: Plan, t: PlanTransfer): Map<Id, Set<string>> {
  const ordres = recordedOrders(ledger, t);
  const elements = elementsDe(plan, t);
  const porteur = elements.some((e) => e.id === CHARGES_ELEMENT) && ordres.length ? orderArrangement(ordres, demandeDuCompte(t), ledger).bearerId : undefined;
  return new Map(
    ordres.map((f) => {
      const nommees = namedTirelires(f, ledger);
      return [f.id, new Set(elements.filter((e) => (e.id === CHARGES_ELEMENT ? f.id === porteur : nommees.has(e.id))).map((e) => e.id))];
    }),
  );
}

/** Le panneau à son ouverture (#25, point 3) : les ordres enregistrés, ou l'ordre proposé s'il n'y en a pas ; un élément qu'aucun ordre ne porte, ou que deux nomment, est à ranger. */
export function divisionStart(ledger: Ledger, plan: Plan, t: PlanTransfer): DivisionDraft {
  const portes = rangementEnregistre(ledger, plan, t);
  if (!portes.size) return [{ key: 'propose', elements: elementsDe(plan, t).map((e) => e.id) }];
  const fois = (id: string) => [...portes.values()].filter((s) => s.has(id)).length;
  return [...portes].map(([flowId, s]) => ({ key: flowId, flowId, elements: [...s].filter((id) => fois(id) === 1) }));
}

/** Range un élément dans un ordre du brouillon, et le retire des autres ; sans ordre, il est à ranger. */
export function placeElement(draft: DivisionDraft, element: string, key?: string): DivisionDraft {
  return draft.map((o) => {
    if (o.key !== key) return { ...o, elements: o.elements.filter((x) => x !== element) };
    const { emptied: _vide, ...garde } = o;
    return { ...garde, elements: [...o.elements.filter((x) => x !== element), element] };
  });
}

/** Un ordre nouveau, vide, à la fin du brouillon. */
export function addDraftOrder(draft: DivisionDraft): DivisionDraft {
  let n = 1;
  while (draft.some((o) => o.key === `nouveau-${n}`)) n++;
  return [...draft, { key: `nouveau-${n}`, elements: [] }];
}

/** La date de départ d'un ordre : son ancrage, ou le début de sa validité s'il vient après. */
const depart = (f: PlannedFlow): ISODate => maxDate(f.periodicity.anchorDate, f.activeFrom ?? f.periodicity.anchorDate);

/** L'ordre enregistré à la date de départ la plus ancienne, le premier par identifiant à égalité. */
function lePlusAncien(ordres: PlannedFlow[]): PlannedFlow | undefined {
  return [...ordres].sort((x, y) => depart(x).localeCompare(depart(y)) || x.id.localeCompare(y.id))[0];
}

/** « Regrouper en un seul ordre » (#25, point 13) : tout dans l'ordre enregistré le plus ancien, à défaut dans l'ordre proposé ; les autres sont vidés. */
export function regroupOrders(ledger: Ledger, plan: Plan, t: PlanTransfer): DivisionDraft {
  const elements = elementsDe(plan, t).map((e) => e.id);
  const ordres = recordedOrders(ledger, t);
  const garde = lePlusAncien(ordres);
  if (!garde) return [{ key: 'propose', elements }];
  return ordres.map((f) => (f.id === garde.id ? { key: f.id, flowId: f.id, elements } : { key: f.id, flowId: f.id, elements: [], emptied: true }));
}

// ── Le libellé d'un ordre nouveau (points 7 et 8) ─────────────────────────────────────────────

const LONGUEUR_MAX = 35;

/** Un libellé tel que la banque le rendrait : une opération qui ne porte que lui. */
const commeOperation = (label: string): Operation => ({ id: 'libelle', accountId: '', origin: 'imported', date: '2000-01-01', label, normalizedLabel: normalizeLabel(label), amount: -1, state: 'untreated' });

/** Le motif reconnaît-il ce libellé, exactement ou souplement (D11) ? */
const reconnait = (motif: string, label: string): boolean => labelRecognizer(motif)(commeOperation(label)) !== undefined;

/** Deux ordres se confondent quand l'un des deux reconnaît le libellé de l'autre. D'un motif « texte.*texte », le libellé se lit sans ce qui les sépare. */
const seConfondent = (a: string, b: string): boolean => reconnait(a, b.replace(/\.[*+]/g, ' ')) || reconnait(b, a.replace(/\.[*+]/g, ' '));

interface Libelle {
  name: string;
  label: string;
}

/** Les libellés des ordres en vigueur ou à venir à cette date, de tous les comptes. */
function libellesEnVigueur(ledger: Ledger, today: ISODate): Libelle[] {
  const principal = alive(ledger.accounts).find((a) => a.kind === 'principal');
  if (!principal) return [];
  return alive(ledger.plannedFlows).flatMap((f) => {
    const motif = readLabelPattern(f.labelPattern);
    return motif && standingOrderTarget(f, principal.id) !== undefined && validityState(f, today) !== 'closed' ? [{ name: f.name, label: motif }] : [];
  });
}

/**
 * Le libellé tiré de ce nom (D11), qui ne se confond avec aucun de `pris` (point 8) : à défaut, le nom sans les mots
 * que portent déjà les libellés qui se confondraient — « TIRELIRE CHARGES » à côté de « TIRELIRE LIVRET » —, puis le
 * nom d'un seul tenant, précédé d'un nombre.
 */
function libellePropose(nom: string, pris: Libelle[]): string {
  const libre = (label: string) => !pris.some((p) => seConfondent(p.label, label));
  const direct = transferLabel(nom);
  if (libre(direct)) return direct;
  const mots = direct.split(' ').slice(1);
  const dejaDits = new Set(pris.filter((p) => seConfondent(p.label, direct)).flatMap((p) => transferLabel(p.label).split(' ')));
  const propres = mots.filter((m) => !dejaDits.has(m));
  if (propres.length && libre(transferLabel(propres.join(' ')))) return transferLabel(propres.join(' '));
  const numeros = Array.from({ length: 98 }, (_, i) => transferLabel(`${i + 2}${mots.join('')}`));
  // Un ordre au libellé trop court — « TIRELIRE » — reconnaît tout ce qui le contient : le premier mot change alors.
  return [...numeros, ...numeros.map((x) => x.replace(/^TIRELIRE /, 'EPARGNE '))].find(libre) ?? direct;
}

/** Le refus d'un libellé d'ordre nouveau, ou rien. */
function refusDuLibelle(name: string, label: string, pris: Libelle[]): string | undefined {
  if (!label) return `« ${name} » n’a pas de libellé : indiquez celui que le virement portera chez votre banque.`;
  if (label.length > LONGUEUR_MAX) return `Le libellé « ${label} » a ${label.length} caractères : une banque n’en garde que ${LONGUEUR_MAX}. Raccourcissez-le.`;
  if (!reconnait(label, label)) return `Le libellé « ${label} » porte un signe que l’import ne sait pas lire : gardez des lettres, des chiffres et des espaces.`;
  const autre = pris.find((p) => seConfondent(p.label, label));
  return autre && `Le libellé « ${label} » se confond avec « ${autre.label} », celui de « ${autre.name} » : l’import ne saurait pas quel ordre a viré. Choisissez-en un autre.`;
}

// ── Le premier virement d'un ordre nouveau (points 9 et 10) ───────────────────────────────────

/** Ce jour du mois dans la période : le dernier du mois quand il n'existe pas. */
function jourDans(p: Period, day: number): ISODate {
  const { y, m } = parseDate(p.start);
  const ici = dateInMonth(y, m, day);
  if (ici >= p.start) return ici;
  const suivant = parseDate(addMonths(dateInMonth(y, m, 1), 1));
  return dateInMonth(suivant.y, suivant.m, day);
}

interface Demarrage extends Pick<DividedOrder, 'missed' | 'alreadySent'> {
  start: ISODate;
}

/** La date du premier virement d'un ordre nouveau (`flow`, à ce jour du mois), divisé de `source`. */
function premierVirement(ledger: Ledger, flow: PlannedFlow, day: number, source: PlannedFlow | undefined, today: ISODate): Demarrage {
  const periode = budgetPeriodContaining(today, ledger.settings.periodStartDay);
  const ici = jourDans(periode, day);
  const ensuite = jourDans(nextPeriod(periode, ledger.settings.periodStartDay), day);
  // Sans suivi des opérations (U1), rien ne se dit « attendu, non reçu » (D12) : le virement compte à sa date.
  const suivi = !!source && tracksOperations(ledger, source.accountId);
  const parti = source && flowOccurrences(ledger, source, periode.start, today, today).find((o) => !suivi || o.status !== 'nonRecue');
  if (parti) return { start: ensuite, alreadySent: parti.date };
  const reporte: PostponedStart | undefined = newOrderPostponement(ledger, flow, today, ici, ensuite);
  return reporte ? { start: reporte.start, missed: reporte.missed } : { start: ici };
}

/** L'ordre commence à cette date : un jour que ce mois n'a pas (le 31 en février) garde son ancrage, et la validité dit le départ. */
function demarre(f: PlannedFlow, start: ISODate, day: number): PlannedFlow {
  if (parseDate(start).d === day) return { ...f, periodicity: { ...f.periodicity, anchorDate: start } };
  const { y, m } = parseDate(start);
  const avant = [1, 2].map((k) => parseDate(addMonths(dateInMonth(y, m, 1), -k))).map((x) => dateInMonth(x.y, x.m, day));
  return { ...f, periodicity: { ...f.periodicity, anchorDate: avant.find((d) => parseDate(d).d === day) ?? start }, activeFrom: start };
}

// ── La lecture du brouillon ───────────────────────────────────────────────────────────────────

/** La demande de ces éléments (D60) : ce que le budget demande aux tirelires rangées là, et la part des charges si elle y est. */
function demandeDe(t: PlanTransfer, elements: string[]): OrderRequest {
  const breakdown = t.breakdown.filter((b) => b.cruise > 0 && elements.includes(b.tirelireId));
  const charges = elements.includes(CHARGES_ELEMENT) && t.charges ? { amount: t.charges.amount, lines: t.charges.lines } : undefined;
  return { permanent: breakdown.reduce((s, b) => s + b.cruise, 0) + (charges?.amount ?? 0), breakdown, ...(charges ? { charges } : {}) };
}

interface Lu {
  ordre: DividedOrder;
  demande: OrderRequest;
  existant?: PlannedFlow;
  /** L'ordre nouveau, à son montant et à son départ, sans sa ventilation. */
  nouveau?: PlannedFlow;
}

/** Chaque ordre du brouillon, lu : son état, sa demande, son montant, et, pour un ordre nouveau, son nom, son libellé et son départ. */
function lire(ledger: Ledger, plan: Plan, t: PlanTransfer, draft: DivisionDraft): Lu[] {
  const enregistres = recordedOrders(ledger, t);
  const portes = rangementEnregistre(ledger, plan, t);
  const elements = elementsDe(plan, t);
  const pas = ledger.settings.orderRounding;
  const principal = alive(ledger.accounts).find((a) => a.kind === 'principal')!;
  // Une tirelire à qui le budget ne demande rien n'est pas un élément : nommée par deux ordres, le premier seul la garde (D60).
  const autresNommees = new Set<Id>();
  const pris: Libelle[] = [...libellesEnVigueur(ledger, plan.today), ...draft.flatMap((o) => (!o.flowId && o.label?.trim() ? [{ name: 'un autre ordre nouveau', label: o.label.trim() }] : []))];
  return draft.map((o): Lu => {
    const siens = elements.filter((e) => o.elements.includes(e.id)).map((e) => ({ ...e, orderKey: o.key }));
    const demande = demandeDe(t, o.elements);
    const existant = o.flowId ? enregistres.find((f) => f.id === o.flowId) : undefined;
    const base = { key: o.key, elements: siens, requested: demande.permanent };
    if (existant) {
      const avant = portes.get(existant.id)!;
      const nommees = namedTirelires(existant, ledger);
      const autres = [...nommees].filter((id) => !elements.some((e) => e.id === id));
      const enDouble = autres.some((id) => autresNommees.has(id));
      const memeRangement = !o.emptied && !enDouble && siens.length === avant.size && siens.every((e) => avant.has(e.id)) && (siens.length > 0 || nommees.size > 0);
      const montantEnregistre = Math.abs(existant.amount);
      const propose = memeRangement ? montantEnregistre : orderProposal(demande, plan.lines, pas, existant.periodicity)?.amount;
      const amount = o.amount === undefined ? propose : (o.amount ?? undefined);
      const status = memeRangement && (amount === montantEnregistre || !siens.length) ? 'kept' : siens.length === 0 ? 'ended' : 'changed';
      if (status === 'kept') for (const id of autres) autresNommees.add(id);
      const consigne = orderInstruction(existant);
      const parVirement = occurrenceRequest(demande, existant.periodicity).permanent;
      return {
        ordre: {
          ...base,
          flowId: existant.id,
          name: existant.name,
          status,
          ...(parVirement !== demande.permanent ? { requestedPerOccurrence: parVirement } : {}),
          ...(status === 'ended' ? { amount: montantEnregistre } : amount !== undefined ? { amount } : {}),
          ...(consigne.label ? { label: consigne.label } : {}),
          day: consigne.day,
        },
        demande,
        existant,
      };
    }
    // Un ordre nouveau : tout le compte dans l'ordre proposé garde le nom et le libellé que le plan lui donne ; sinon, ceux de sa première tirelire (D06).
    const seul = siens.length === elements.length && !enregistres.length;
    const premiere = siens.find((e) => e.id !== CHARGES_ELEMENT)?.name;
    const quoi = seul ? t.accountName : (premiere ?? `Charges ${t.accountName}`);
    if (!siens.length) return { ordre: { ...base, name: 'Nouvel ordre', status: 'empty', ...(o.label !== undefined ? { label: o.label } : {}) }, demande };
    const label = o.label === undefined ? libellePropose(quoi, pris) : o.label.trim();
    if (o.label === undefined) pris.push({ name: `Virement ${quoi}`, label });
    const amount = o.amount === undefined ? orderProposal(demande, plan.lines, pas)?.amount : (o.amount ?? undefined);
    // L'ordre qu'on divise : celui qui portait le premier de ses éléments, à défaut le plus ancien du compte.
    const source = siens.flatMap((e) => enregistres.filter((f) => portes.get(f.id)!.has(e.id)))[0] ?? lePlusAncien(enregistres);
    const day = o.day === undefined ? parseDate(source?.periodicity.anchorDate ?? budgetPeriodContaining(plan.today, ledger.settings.periodStartDay).start).d : (o.day ?? undefined);
    const jourValide = day !== undefined && Number.isInteger(day) && day >= 1 && day <= 31;
    const nu = newStandingOrder(principal.id, { id: t.accountId, name: t.accountName }, 'ordre-a-poser', amount ?? demande.permanent, plan.today, [], label);
    const debut = jourValide ? premierVirement(ledger, nu, day, source, plan.today) : undefined;
    return {
      ordre: { ...base, name: `Virement ${quoi}`, status: 'new', ...(amount !== undefined ? { amount } : {}), label, ...(day !== undefined ? { day } : {}), ...debut },
      demande,
      ...(debut ? { nouveau: demarre({ ...nu, name: `Virement ${quoi}` }, debut.start, day!) } : {}),
    };
  });
}

function rendue(plan: Plan, t: PlanTransfer, draft: DivisionDraft, lus: Lu[]): DivisionReading {
  const ou = new Map(draft.flatMap((o) => o.elements.map((id) => [id, o.key])));
  return {
    accountId: t.accountId,
    accountName: t.accountName,
    requested: t.permanent,
    elements: elementsDe(plan, t).map((e) => ({ ...e, ...(ou.has(e.id) ? { orderKey: ou.get(e.id)! } : {}) })),
    orders: lus.map((l) => l.ordre),
  };
}

/** Ce que le panneau montre du brouillon (#25, points 3, 4, 7, 9 et 10) : rien n'y est refusé, `checkDivision` seule décide de ce qui s'écrit. */
export function readDivision(ledger: Ledger, plan: Plan, t: PlanTransfer, draft: DivisionDraft): DivisionReading {
  return rendue(plan, t, draft, lire(ledger, plan, t, draft));
}

// ── Enregistrer ───────────────────────────────────────────────────────────────────────────────

/** Un ordre vidé (#25, point 14) : arrêté la veille de `today`, ses versions suivantes comprises ; supprimé quand il n'a ni occurrence avant ce jour ni opération qui en reprenne une. */
export function endStandingOrder(ledger: Ledger, f: PlannedFlow, today: ISODate): { flows: PlannedFlow[]; removed: Id[] } {
  const veille = addDays(today, -1);
  const out = { flows: [] as PlannedFlow[], removed: [] as Id[] };
  for (const x of withLaterVersions(ledger, f)) {
    const passe = validOccurrences(x, depart(x), veille).length > 0;
    if (!passe && !reprisesDuFlux(ledger, x.id).length) {
      out.removed.push(x.id);
      continue;
    }
    const { kept: _garde, ...clos } = closeFlow(x, veille);
    if (clos.activeFrom && clos.activeFrom > veille) delete clos.activeFrom;
    out.flows.push(clos);
  }
  return out;
}

const cites = (noms: string[]) => noms.map((n) => `« ${n} »`).join(', ');

/**
 * « Enregistrer » (#25, points 4 à 14) : ce qui s'écrirait, ensemble, et ce qui est à faire chez la banque ; ou le
 * refus, qui nomme ce qui ne va pas. `newId` donne l'identifiant de chaque ordre nouveau.
 */
export function checkDivision(ledger: Ledger, plan: Plan, t: PlanTransfer, draft: DivisionDraft, newId: () => Id): DivisionCheck {
  const refus = (message: string): DivisionCheck => ({ ok: false, message });
  if (plan.past) return refus('Cette période est passée : les ordres se divisent et se regroupent depuis la période en cours, ou une période à venir.');
  if (!divisionOffered(plan, t)) return refus(`« ${t.accountName} » n’a pas de quoi se diviser : il faut deux tirelires à qui le budget y demande quelque chose, ou une et la part des charges, ou deux ordres enregistrés.`);
  const connus = recordedOrders(ledger, t).map((f) => f.id);
  if (draft.filter((o) => o.flowId).length !== connus.length || !connus.every((id) => draft.some((o) => o.flowId === id))) return refus(`Les ordres vers « ${t.accountName} » ont changé entre-temps : annulez, puis rouvrez ce panneau.`);
  const elements = elementsDe(plan, t);
  const nomDe = (id: string) => (id === CHARGES_ELEMENT ? 'la part des charges' : `« ${elements.find((e) => e.id === id)!.name} »`);
  const ranges = draft.flatMap((o) => o.elements);
  if (ranges.some((id) => !elements.some((e) => e.id === id))) return refus(`Le budget ne demande rien vers « ${t.accountName} » pour l’un des éléments rangés : il ne se range dans aucun ordre.`);
  const enDouble = elements.find((e) => ranges.filter((id) => id === e.id).length > 1);
  if (enDouble) return refus(`${majuscule(nomDe(enDouble.id))} est dans deux ordres : rangez cet élément dans un seul.`);
  const aRanger = elements.filter((e) => !ranges.includes(e.id));
  if (aRanger.length) return refus(`Encore à ranger : ${aRanger.map((e) => nomDe(e.id)).join(', ')}. Choisissez un ordre avant d’enregistrer.`);

  const lus = lire(ledger, plan, t, draft);
  const enVigueur = libellesEnVigueur(ledger, plan.today);
  const flows: PlannedFlow[] = [];
  const removed: Id[] = [];
  const bank: BankStep[] = [];
  /** Les ordres du compte une fois enregistrés, avec leur place au brouillon. */
  const restent: Array<{ flow: PlannedFlow; ordre: DividedOrder }> = [];
  for (const { ordre: o, demande, existant, nouveau } of lus) {
    if (o.status === 'empty') continue;
    const label = o.label ? { label: o.label } : {};
    if (existant && o.status === 'kept') {
      restent.push({ flow: existant, ordre: o });
      continue;
    }
    if (existant && o.status === 'ended') {
      const fin = endStandingOrder(ledger, existant, plan.today);
      flows.push(...fin.flows);
      removed.push(...fin.removed);
      bank.push({ kind: 'end', flowId: existant.id, name: o.name, ...label, amount: Math.abs(existant.amount) });
      continue;
    }
    if (o.amount === undefined || !Number.isSafeInteger(o.amount) || o.amount <= 0) return refus(`« ${o.name} » : indiquez son montant, en euros, plus grand que zéro.`);
    const parts: AllocationLine[] = requestAllocation(existant ? occurrenceRequest(demande, existant.periodicity) : demande, plan.lines, o.amount, 1);
    const sansRien = demande.breakdown.filter((b) => !parts.some((p) => p.tirelireId === b.tirelireId)).map((b) => b.tirelireName);
    if (sansRien.length) return refus(`« ${o.name} » : ${formatCents(o.amount)} ne laisseraient rien à ${cites(sansRien)}. Augmentez son montant, ou rangez cette tirelire ailleurs.`);
    if (existant) {
      const flow = withOrderAllocation(existant, o.amount, parts);
      flows.push(flow);
      restent.push({ flow, ordre: o });
      if (o.amount !== Math.abs(existant.amount)) bank.push({ kind: 'change', flowId: existant.id, name: o.name, ...label, from: Math.abs(existant.amount), to: o.amount });
      continue;
    }
    const autres = [...enVigueur, ...lus.filter((x) => x.ordre !== o && x.ordre.status === 'new').map((x) => ({ name: x.ordre.name, label: x.ordre.label! })).filter((x) => x.label)];
    const mal = refusDuLibelle(o.name, o.label ?? '', autres);
    if (mal) return refus(mal);
    if (!nouveau) return refus(`« ${o.name} » : indiquez son jour du mois, de 1 à 31.`);
    const flow = withOrderAllocation({ ...nouveau, id: newId() }, o.amount, parts);
    flows.push(flow);
    restent.push({ flow, ordre: o });
    bank.push({ kind: 'create', name: o.name, label: o.label!, day: o.day!, amount: o.amount, start: o.start! });
  }

  // Le rangement ne se stocke pas (D60) : ce que l'utilisateur a rangé doit se relire dans les parts des ordres.
  if (restent.length > 1) {
    const lu = orderArrangement(restent.map((r) => r.flow).sort((x, y) => x.id.localeCompare(y.id)), demandeDuCompte(t), ledger);
    const voulu = restent.find((r) => r.ordre.elements.some((e) => e.id === CHARGES_ELEMENT))?.ordre;
    const porteur = restent.find((r) => r.flow.id === lu.bearerId)?.ordre;
    if (voulu && porteur && voulu !== porteur)
      return refus(`La part des charges se lirait dans « ${porteur.name} », qui garde plus d’argent sans part que « ${voulu.name} » : augmentez le montant de « ${voulu.name} », ou baissez celui de « ${porteur.name} ».`);
  }
  return { ok: true, bank, flows, removed, reading: rendue(plan, t, draft, lus) };
}

/** Ces deux lectures disent et écrivent la même chose (#25, point 5) ; un ordre nouveau n'a d'identifiant qu'à l'écriture. */
export function sameDivision(ledger: Ledger, a: Extract<DivisionCheck, { ok: true }>, b: Extract<DivisionCheck, { ok: true }>): boolean {
  const connus = new Set(ledger.plannedFlows.map((f) => f.id));
  const dit = (d: typeof a) => JSON.stringify([d.bank, d.removed, d.flows.map((f) => (connus.has(f.id) ? f : { ...f, id: '' }))]);
  return dit(a) === dit(b);
}

const majuscule = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Écrit la division, tout ou rien : les ordres qui changent, les nouveaux, ceux qui s'arrêtent et ceux qui se suppriment. */
export function writeDivision(store: Pick<LedgerStore, 'upsert' | 'remove' | 'toutOuRien'>, d: Extract<DivisionCheck, { ok: true }>): void {
  store.toutOuRien(() => {
    for (const f of d.flows) store.upsert('plannedFlows', f);
    for (const id of d.removed) store.remove('plannedFlows', id);
  });
}
