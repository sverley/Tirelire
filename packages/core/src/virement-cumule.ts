/**
 * Répartir un virement importé entre les tirelires de son compte d'accueil (D21, amendée par #817).
 *
 * Quand un virement du compte principal vers un compte qui héberge des tirelires n'est pas au montant de
 * l'ordre, l'application propose combien va à chacune : d'abord les charges fixes du compte, sans part ;
 * puis ce qui manque à chaque tirelire, dans l'ordre de financement (D06) ; puis le surplus, en avance, au
 * prorata de ce que le budget demande chaque mois. Aucun calcul propre du plan (principe 13) : ce qui manque
 * est ce que le suivi lit comme restant à virer (`remainingToTransfer`), à la date du virement, sans lui.
 *
 * Sur un compte au solde inconnu (#535), le suivi ne lit pas le retard : il se compte sur les ordres non
 * reçus, sans dépasser ce que le suivi lirait d'un solde de départ de 0 €, et le surplus ne se dit pas avance.
 *
 * Rien ne s'écrit ici (I10) : les gestes rendent ce que l'application écrira. Le résultat se fige sur
 * l'opération, qui se verrouille (D22, D27) ; une avance ne change le solde d'aucune tirelire (D29).
 */
import { lectureUnie, surLectureUnie, withoutLinks } from './copies.js';
import { accountBalanceStart } from './balances.js';
import { flowAllocation } from './automations.js';
import { shortDate } from './dates.js';
import { DivisionProtegee, editDivision, manualEdit, type SubOperationDraft } from './edit.js';
import {
  amountWithinTolerance,
  applyMatch,
  applyPatchToLedger,
  correctPlannedOperation,
  designateTransfer,
  emptyPatch,
  flowOccurrences,
  hasKnownBalance,
  occurrenceKey,
  occurrenceProposals,
  proposeMatches,
  recognizedDestinations,
  resumesSomething,
  tracksOperations,
  type MatchProposal,
  type Patch,
} from './matching.js';
import type { Account, Cents, Id, ISODate, Ledger, Operation, PlannedFlow, SubOperation, Tirelire } from './model.js';
import { alive, isLocked, standingOrderTarget } from './model.js';
import { formatCents } from './money.js';
import { occurrenceDateOf } from './correspondance.js';
import { budgetPeriodContaining } from './periods.js';
import { computePlan, financingOrder, remainingToTransfer } from './plan.js';
import { MESSAGE_PROTEGEE, ventilationsProtegees } from './protection.js';
import { transferDoubts } from './retours-virement.js';
import { REMAINDER_SUFFIX, countedLines, liveSubOperations, resolveShares } from './suboperations.js';

/** Ce que la répartition donne à une tirelire placée sur le compte, en positif. */
export interface TransferSplitPart {
  tirelireId: Id;
  tirelireName: string;
  /** Sa part : `filled` plus `advance` ; sur un compte clos (`closedAccount`), elle peut les dépasser, sans que le surplus se dise. */
  amount: Cents;
  /** Ce qui y comble un manque. */
  filled: Cents;
  /** Ce qui y est une avance sur les mois suivants ; si `unknownBalanceNote` est là, « en plus », sans dire si c'est une avance. */
  advance: Cents;
  /** Ce qui lui manque encore, une fois sa part reçue ; au moins, si `unknownBalanceNote` est là. */
  missing: Cents;
}

/** Une occurrence d'un ordre vers le compte que le virement couvre. */
export interface TransferSplitOccurrence {
  /** Ce qui la désigne au geste : son flux et sa date (`occurrenceKey`). */
  key: string;
  /** `resumed` : le virement la reprend ; `hidden` : elle « n'aura pas lieu ». */
  gesture: 'resumed' | 'hidden';
  flowId: Id;
  flowName: string;
  date: ISODate;
  /** Le montant déclaré, en positif. */
  amount: Cents;
  /** Le virement la reprend déjà. */
  already?: true;
}

/** La répartition proposée d'un virement ; tous les montants sont en positif. */
export interface TransferSplit {
  operationId: Id;
  operationLabel: string;
  date: ISODate;
  amount: Cents;
  accountId: Id;
  accountName: string;
  /** Une ligne par tirelire ouverte placée sur le compte, dans l'ordre de financement (D06), sa part fût-elle nulle. */
  parts: TransferSplitPart[];
  /** Ce qui reste non affecté sur le compte. */
  unallocated: Cents;
  /** Ce qui, dans `unallocated`, revient aux charges fixes du compte. */
  forCharges: Cents;
  /** Les occurrences que le virement couvre : celle qu'il reprend, puis celles qui n'auront pas lieu. */
  occurrences: TransferSplitOccurrence[];
  /** Il reprend une occurrence à un montant plus grand que l'ordre et hors de sa tolérance : l'opération sera « ponctuelle » (D96) ; plus petit, l'écart reste proposé (#835). */
  oneOff: boolean;
  /** Présente seulement sur un compte au solde inconnu (#535) : la phrase qui dit ce que la proposition ne sait pas. */
  unknownBalanceNote?: string;
  /** Présente seulement sur un compte clos après le virement (#12, point 17) : la proposition ne dit que les parts, ni avance, ni manque. */
  closedAccount?: true;
}

/** Une part corrigée ; `amount` absent : le montant ne se lit pas. */
export interface TransferSplitInput {
  tirelireId: Id;
  amount: Cents | undefined;
}

export type TransferSplitReading = { ok: true; unallocated: Cents; forCharges: Cents } | { ok: false; message: string };

/** Le virement, ses deux côtés quand l'autre est importé, et les tirelires qu'il peut servir. */
interface Virement {
  op: Operation;
  autre: Operation | undefined;
  compte: Account;
  tirelires: Tirelire[];
}

/** Une occurrence couverte, et ce qu'il faut pour la reprendre. */
interface Couverte extends TransferSplitOccurrence {
  flow: PlannedFlow;
  match?: MatchProposal;
}

interface Proposee {
  split: TransferSplit;
  virement: Virement;
  couvertes: Couverte[];
  /** La valider changerait une ventilation venue d'une version plus récente (D100) : elle ne se propose pas. */
  protegee?: true;
}

/** Les virements dont la répartition peut se proposer, du plus ancien au plus récent, avant de lire leurs parts. */
function virements(l: Ledger, today: ISODate): Virement[] {
  const comptes = new Map(alive(l.accounts).map((a) => [a.id, a]));
  const principal = [...comptes.values()].find((a) => a.kind === 'principal');
  const placees = new Map<Id, Tirelire[]>();
  for (const e of alive(l.tirelires)) for (const id of new Set(e.placement.map((p) => p.accountId))) placees.set(id, [...(placees.get(id) ?? []), e]);
  if (!principal || !placees.size) return [];
  const ops = new Map(alive(l.operations).map((o) => [o.id, o]));
  // Remise à zéro, une opération n'est plus écrite comme virement : le libellé de l'ordre la fait reconnaître, comme à l'import (D11).
  let reconnues: Map<Id, Id> | undefined;
  const destination = (o: Operation) => o.transferAccountId ?? (o.state === 'untreated' && !resumesSomething(o) ? (reconnues ??= recognizedDestinations(l)).get(o.id) : undefined);
  const out: Virement[] = [];
  for (const op of ops.values()) {
    if (op.origin !== 'imported' || op.accountId !== principal.id || op.amount >= 0 || isLocked(op) || op.date > today) continue;
    const vers = destination(op);
    const compte = vers === undefined || vers === principal.id ? undefined : comptes.get(vers);
    if (!compte || compte.tracksSettlement) continue;
    const tirelires = (placees.get(compte.id) ?? []).filter((e) => e.openingDate <= op.date);
    if (!tirelires.length) continue;
    out.push({ op, autre: op.transferOperationId ? ops.get(op.transferOperationId) : undefined, compte, tirelires });
  }
  return out.sort((a, b) => a.op.date.localeCompare(b.op.date) || (a.op.id < b.op.id ? -1 : 1));
}

/** Ce que chaque tirelire a déjà du virement, en positif, et ce qui n'a pas de part ; `verrouille` : l'autre côté porte des parts que l'utilisateur a arrêtées. */
function dejaReparti({ op, autre }: Virement, parts: Map<Id, SubOperation[]>): { parTirelire: Map<Id, Cents>; reste: Cents; verrouille: boolean } {
  const lire = (o: Operation) => {
    const parTirelire = new Map<Id, Cents>();
    let reste = 0;
    const siennes = parts.get(o.id) ?? [];
    for (const x of countedLines(o, siennes)) {
      const montant = Math.sign(o.amount) * x.amount;
      if (x.tirelireId) parTirelire.set(x.tirelireId, (parTirelire.get(x.tirelireId) ?? 0) + montant);
      if (x.id === `${o.id}${REMAINDER_SUFFIX}`) reste += montant;
    }
    return { parTirelire, reste };
  };
  const ici = lire(op);
  if (ici.parTirelire.size || !autre) return { ...ici, verrouille: false };
  const la = lire(autre);
  return la.parTirelire.size ? { ...la, verrouille: isLocked(autre) } : { ...ici, verrouille: false };
}

/** Le grand livre sans ce virement : ses deux côtés n'y portent plus ni montant, ni part, ni compte ; ce qu'ils reprennent reste repris. */
function sans(l: Ledger, { op, autre }: Virement): Ledger {
  const cotes = new Set([op.id, ...(autre ? [autre.id] : [])]);
  return {
    ...l,
    operations: l.operations.map((o) => {
      if (!cotes.has(o.id)) return o;
      const { transferAccountId: _compte, transferOperationId: _cote, details: _details, ...nue } = o;
      return { ...nue, amount: 0, label: '', normalizedLabel: '', state: 'locked' as const };
    }),
    subOperations: l.subOperations.filter((s) => !cotes.has(s.operationId)),
  };
}

/** L'occurrence que le virement reprend déjà, par l'un de ses côtés : le flux, sa date d'aujourd'hui, le montant de ce qu'il reprend. */
function dejaReprise(l: Ledger, { op, autre }: Virement): { flow: PlannedFlow; date: ISODate; amount: Cents } | undefined {
  for (const o of [op, autre]) {
    if (!o) continue;
    const saisie = o.resumedOperationId ? alive(l.operations).find((x) => x.id === o.resumedOperationId) : undefined;
    const porteuse = o.plannedFlowId ? o : saisie;
    const flow = porteuse?.plannedFlowId ? l.plannedFlows.find((f) => f.id === porteuse.plannedFlowId) : undefined;
    const date = porteuse && flow ? occurrenceDateOf(l, porteuse) : undefined;
    if (flow && date) return { flow, date, amount: Math.abs(saisie?.amount || flow.amount) };
  }
  return undefined;
}

/** Les ordres vers le compte du virement. */
const ordresVers = (l: Ledger, { op, compte }: Virement) => alive(l.plannedFlows).filter((f) => standingOrderTarget(f, op.accountId) === compte.id);

const couverte = (flow: PlannedFlow, date: ISODate, amount: Cents, gesture: TransferSplitOccurrence['gesture']): Couverte => ({ key: occurrenceKey(flow.id, date), gesture, flowId: flow.id, flowName: flow.name, date, amount: Math.abs(amount), flow });

/** Les occurrences des ordres vers le compte, « non reçues » à la date de lecture, de l'ouverture de ses tirelires au virement, de la plus ancienne à la plus récente. */
function occurrencesNonRecues(l: Ledger, v: Virement, today: ISODate): Couverte[] {
  const { op, tirelires } = v;
  const depuis = tirelires.reduce((d, e) => (e.openingDate < d ? e.openingDate : d), op.date);
  return ordresVers(l, v)
    .filter((f) => tracksOperations(l, f.accountId))
    .flatMap((f) => flowOccurrences(l, f, depuis, op.date, today).flatMap((o) => (o.status === 'nonRecue' ? [couverte(f, o.date, f.amount, 'hidden')] : [])))
    .sort((a, b) => a.date.localeCompare(b.date) || a.flowId.localeCompare(b.flowId));
}

/** Les occurrences que le virement couvre (#817, point 4 ; #835), parmi elles des « non reçues ». */
function occurrencesCouvertes(l: Ledger, v: Virement, nonRecues: Couverte[]): Couverte[] {
  const { op, autre } = v;
  const montant = -op.amount;
  const cotes = [op, ...(autre ? [autre] : [])];
  const ordres = ordresVers(l, v);

  const reprise = ((): Couverte | undefined => {
    const deja = dejaReprise(l, v);
    if (deja) return { ...couverte(deja.flow, deja.date, deja.amount, 'resumed'), already: true };
    const proposees = proposeMatches(l, '0000-01-01', '9999-12-31').filter((m) => cotes.some((c) => c.id === m.operationId));
    const flow = proposees.length === 1 ? ordres.find((f) => f.id === proposees[0]!.flowId) : undefined;
    // La seule occurrence proposée se reprend, le virement fût-il plus petit que l'ordre et hors tolérance (#835).
    if (flow) return { ...couverte(flow, proposees[0]!.expectedDate, flow.amount, 'resumed'), match: proposees[0]! };
    for (const o of [...nonRecues].reverse()) {
      const cote = cotes.find((c) => c.accountId === o.flow.accountId && !isLocked(c));
      if (!cote || o.amount > montant) continue;
      return { ...o, gesture: 'resumed', match: { operationId: cote.id, flowId: o.flowId, expectedDate: o.date, expectedAmount: o.flow.amount, score: 1, auto: false, reasons: [] } };
    }
    return undefined;
  })();
  if (!reprise) return [];
  let reste = montant - reprise.amount;
  const out = [reprise];
  for (const o of nonRecues) {
    if (o.key === reprise.key || o.date >= op.date) continue;
    if (o.amount > reste) break;
    out.push(o);
    reste -= o.amount;
  }
  return out;
}

/** Le même grand livre, le compte y ayant un solde de départ de 0 € : ce que ses virements ont apporté s'y lit (#817, point 15). */
const soldeDeDepartNul = (l: Ledger, id: Id): Ledger => ({ ...l, accounts: l.accounts.map((a) => (a.id === id ? { ...a, openingBalance: 0, openingDate: accountBalanceStart(a) } : a)) });

/** Une dépense, prévue ou saisie, est payée depuis ce compte : ce que le plan donne d'une part permanente peut alors changer avec son solde (#590). */
const paieUneDepense = (l: Ledger, id: Id): boolean =>
  alive(l.plannedFlows).some((f) => f.accountId === id && f.kind !== 'transfer' && f.amount < 0) || alive(l.operations).some((o) => o.accountId === id && o.origin === 'manual' && o.amount < 0 && !o.transferAccountId);

/** La part de chaque tirelire dans l'ordre, en positif, additionnée sur ces occurrences : celle qu'il pose à chaque virement (`flowAllocation`), lue dans son sens quel que soit le signe écrit (D60). */
function partsDesOrdres(l: Ledger, occurrences: Couverte[]): Map<Id, Cents> {
  const out = new Map<Id, Cents>();
  const categories = new Map(alive(l.categories).map((c) => [c.id, c]));
  for (const { flow } of occurrences) {
    const lignes = flowAllocation(flow, categories) ?? [];
    const montants = resolveShares(flow.amount, lignes.map((x, i) => ({ id: `p${i}`, operationId: flow.id, share: x.share })));
    lignes.forEach((x, i) => {
      if (x.tirelireId) out.set(x.tirelireId, (out.get(x.tirelireId) ?? 0) + Math.sign(flow.amount) * (montants.get(`p${i}`) ?? 0));
    });
  }
  return out;
}

/** Ce que la proposition dit d'un compte au solde inconnu (#817, point 15). */
const soldeInconnuDit = (compte: string, surplus: boolean): string =>
  `Le solde de départ de « ${compte} » n’est pas connu : seuls les virements prévus et non reçus comptent comme un retard.` +
  (surplus ? ' Pour ce qui vient en plus, l’application ne sait pas dire si c’est un retard plus ancien ou une avance.' : '');

/** Le surplus, au prorata de `cruise` : chaque part au centime inférieur, le reste d'arrondi à la plus grande et, à égalité, à la première. */
function prorata(surplus: Cents, rangs: Array<{ tirelireId: Id; cruise: Cents }>): Map<Id, Cents> {
  const total = rangs.reduce((s, r) => s + r.cruise, 0);
  if (total <= 0 || surplus <= 0) return new Map();
  const parts = rangs.map((r) => ({ id: r.tirelireId, amount: Math.floor((surplus * r.cruise) / total) }));
  const grande = parts.reduce((m, p) => (p.amount > m.amount ? p : m));
  grande.amount += surplus - parts.reduce((s, p) => s + p.amount, 0);
  return new Map(parts.map((p) => [p.id, p.amount]));
}

/** La répartition du virement, lue sur un grand livre où ceux d'avant sont répartis ; rien quand elle ne se propose pas. */
function repartir(l: Ledger, v: Virement, parts: Map<Id, SubOperation[]>, today: ISODate): Proposee | undefined {
  const { op, compte, tirelires } = v;
  const montant = -op.amount;
  const actuel = dejaReparti(v, parts);
  if (actuel.verrouille || actuel.reste === 0) return undefined;
  const reprise = dejaReprise(l, v);
  if (reprise && Math.abs(reprise.flow.amount) === montant) return undefined;

  const inconnu = !hasKnownBalance(l, compte);
  const livre = inconnu ? soldeDeDepartNul(sans(l, v), compte.id) : sans(l, v);
  const plan = computePlan(livre, op.date);
  const transfer = plan.transfers.find((t) => t.accountId === compte.id);
  const nonRecues = occurrencesNonRecues(l, v, today);
  const couvertes = occurrencesCouvertes(l, v, nonRecues);
  const debut = budgetPeriodContaining(op.date, l.settings.periodStartDay).start;
  const charges = (transfer?.charges?.remaining ?? 0) + (transfer?.charges?.amount ?? 0) * couvertes.filter((o) => o.date < debut).length;
  if (actuel.reste > 0 && actuel.reste <= charges) return undefined;

  // Clos depuis, le compte se lit à sa clôture (#12) : le plan n'y demande plus rien après elle, mais les parts restent celles d'avant.
  const clos = !!compte.activeTo && op.date <= compte.activeTo && compte.activeTo < today;
  const lu = clos ? compte.activeTo! : today;
  const lecture = lu === op.date ? transfer : computePlan(livre, lu).transfers.find((t) => t.accountId === compte.id);
  // Au solde inconnu, le retard se compte sur les ordres non reçus des périodes passées, celui que le virement reprend compris.
  const enRetard = inconnu ? partsDesOrdres(l, [...new Map([...nonRecues, ...couvertes].filter((o) => o.date < debut).map((o) => [o.key, o])).values()]) : undefined;
  // La part permanente est celle que le plan donne sur le solde inconnu ; un plan de plus seulement quand elle peut différer (point 16).
  const permanente = inconnu && paieUneDepense(l, compte.id) ? computePlan(sans(l, v), op.date).transfers.find((t) => t.accountId === compte.id) : transfer;
  const manque = (id: Id) => {
    const lire = (t: typeof transfer) => Math.max(0, (t && remainingToTransfer(t, id)?.amount) ?? 0);
    const lue = Math.min(lire(transfer), lire(lecture));
    if (!enRetard) return lue;
    // Un pourcentage négatif, qu'aucun geste n'écrit, ne retire rien à la tirelire.
    return Math.min(lue, (permanente?.orders.find((o) => o.tirelireId === id)?.standing ?? 0) + Math.max(0, enRetard.get(id) ?? 0));
  };
  const forCharges = Math.min(montant, charges);
  let reste = montant - forCharges;
  const rangs = financingOrder(tirelires.map((e) => ({ tirelireId: e.id, tirelireName: e.name, cruise: Math.max(0, transfer?.breakdown.find((b) => b.tirelireId === e.id)?.cruise ?? 0) })), plan.lines);
  const comblees = rangs.map((r) => {
    const du = manque(r.tirelireId);
    const filled = Math.min(du, reste);
    reste -= filled;
    return { r, filled, missing: du - filled };
  });
  const avances = prorata(reste, rangs.filter((r) => r.cruise > 0));
  const lignes = comblees.map(({ r, filled, missing }): TransferSplitPart => {
    const advance = avances.get(r.tirelireId) ?? 0;
    // Sur un compte clos, ni surplus ni manque ne se disent (point 17).
    return { tirelireId: r.tirelireId, tirelireName: r.tirelireName, amount: filled + advance, filled, advance: clos ? 0 : advance, missing: clos ? 0 : missing };
  });
  const proposees = new Map(lignes.map((p) => [p.tirelireId, p.amount]));
  if ([...new Set([...proposees.keys(), ...actuel.parTirelire.keys()])].every((id) => (proposees.get(id) ?? 0) === (actuel.parTirelire.get(id) ?? 0))) return undefined;
  const reprend = couvertes.find((o) => o.gesture === 'resumed');
  return {
    virement: v,
    couvertes,
    split: {
      operationId: op.id,
      operationLabel: op.label,
      date: op.date,
      amount: montant,
      accountId: compte.id,
      accountName: compte.name,
      parts: lignes,
      unallocated: montant - lignes.reduce((s, p) => s + p.amount, 0),
      forCharges,
      occurrences: couvertes.map(({ flow: _flow, match: _match, ...o }) => o),
      ...(inconnu ? { unknownBalanceNote: soldeInconnuDit(compte.name, lignes.some((p) => p.advance > 0)) } : {}),
      ...(clos ? { closedAccount: true as const } : {}),
      oneOff: !!reprend && montant > Math.abs(reprend.flow.amount) && !amountWithinTolerance(reprend.flow, Math.sign(reprend.flow.amount) * montant).ok,
    },
  };
}

/**
 * Le grand livre réduit aux opérations que lisent les calculs d'une répartition, pour ne pas en relire des années
 * à chaque virement : les virements à répartir ; celles qui portent un lien, un virement ou une part de tirelire ; celles qui se proposent à un
 * flux ou comme virement, avec les montants qui peuvent en être l'autre côté ; et la dernière importée de chaque
 * compte, qui dit jusqu'où il est connu. Les autres ne pèsent que sur le solde des comptes, que rien n'en lit ici.
 */
function allege(l: Ledger, candidats: Virement[]): Ledger {
  const gardees = new Set([...candidats.map((v) => v.op.id), ...[...occurrenceProposals(l).values()].flatMap((ps) => ps.map((p) => p.operationId))]);
  const tirelires = new Set(l.subOperations.flatMap((s) => (s.tirelireId ? [s.operationId] : [])));
  const doutes = new Set(transferDoubts(l).map((d) => d.operationId));
  const montantsDouteux = new Set<Cents>();
  const dernieres = new Map<Id, Operation>();
  for (const o of alive(l.operations)) {
    if (doutes.has(o.id)) montantsDouteux.add(Math.abs(o.amount));
    if (o.origin === 'imported' && o.date > (dernieres.get(o.accountId)?.date ?? '')) dernieres.set(o.accountId, o);
  }
  const operations = l.operations.filter(
    (o) => o.origin === 'manual' || !!o.transferAccountId || resumesSomething(o) || gardees.has(o.id) || tirelires.has(o.id) || montantsDouteux.has(Math.abs(o.amount)) || dernieres.get(o.accountId) === o,
  );
  const ids = new Set(operations.map((o) => o.id));
  return { ...l, operations, subOperations: l.subOperations.filter((s) => ids.has(s.operationId)) };
}

/** Les propositions, du virement le plus ancien au plus récent, chacune comme si les précédentes étaient validées telles quelles, sauf une protégée, dont le virement reste tel qu'il est ; jusqu'à `jusqua` comprise. */
function proposees(l: Ledger, today: ISODate, jusqua?: Id): Proposee[] {
  const candidats = virements(l, today);
  if (!candidats.length || (jusqua !== undefined && !candidats.some((v) => v.op.id === jusqua))) return [];
  const out: Proposee[] = [];
  const parts = new Map<Id, SubOperation[]>();
  for (const s of liveSubOperations(l.subOperations)) parts.set(s.operationId, [...(parts.get(s.operationId) ?? []), s]);
  let suite = allege(l, candidats);
  for (const v of candidats) {
    const p = repartir(suite, v, parts, today);
    const patch = p && ecrire(suite, p, montants(p.split), new Set());
    if (p) out.push(patch ? p : { ...p, protegee: true });
    if (v.op.id === jusqua) break;
    if (patch) suite = applyPatchToLedger(suite, patch);
  }
  return out;
}

const montants = (split: TransferSplit): Map<Id, Cents> => new Map(split.parts.map((p) => [p.tirelireId, p.amount]));

/**
 * Les virements importés dont la répartition se propose à la date de lecture `today` (#817), du plus ancien
 * au plus récent, chacun lu comme si les précédents étaient validés tels que proposés. Rien ne s'écrit (I10).
 */
export function transferSplits(ledger: Ledger, today: ISODate): TransferSplit[] {
  return proposees(lectureUnie(ledger), today).flatMap((p) => (p.protegee ? [] : [p.split]));
}

/** La part que la correction laisse à chaque tirelire, ou le refus qui dit ce qui ne va pas ; le non affecté se relit (#817, point 9). */
export function checkTransferSplit(split: TransferSplit, inputs: TransferSplitInput[]): TransferSplitReading {
  let somme = 0;
  const vues = new Set<Id>();
  for (const p of inputs) {
    const t = split.parts.find((x) => x.tirelireId === p.tirelireId);
    if (!t) return { ok: false, message: `Une part nomme une tirelire qui n’est pas placée sur « ${split.accountName} », ou qui n’était pas ouverte le ${shortDate(split.date)}.` };
    if (vues.has(t.tirelireId)) return { ok: false, message: `« ${t.tirelireName} » a deux parts : donnez-lui en une seule.` };
    vues.add(t.tirelireId);
    if (p.amount === undefined || !Number.isSafeInteger(p.amount)) return { ok: false, message: `La part de « ${t.tirelireName} » ne se lit pas : indiquez un montant en euros, ou zéro.` };
    if (p.amount < 0) return { ok: false, message: `La part de « ${t.tirelireName} » est négative : indiquez un montant à partir de zéro.` };
    somme += p.amount;
  }
  if (somme > split.amount) return { ok: false, message: `Les parts font ${formatCents(somme)}, plus que les ${formatCents(split.amount)} du virement.` };
  const unallocated = split.amount - somme;
  return { ok: true, unallocated, forCharges: Math.min(unallocated, split.forCharges) };
}

export interface TransferSplitChoice {
  /** Les parts corrigées, une par tirelire ; une tirelire que rien ne nomme n'a rien. Sans elles, celles de la proposition. */
  parts?: TransferSplitInput[];
  /** Les occurrences que l'utilisateur écarte, par leur `key` : elles ne sont pas touchées. */
  declined?: string[];
}

const PLUS_PROPOSEE = 'Aucune répartition ne se propose pour cette opération.';

/**
 * Valider la répartition proposée du virement `operationId`, telle quelle ou corrigée (#817, points 9 et 11) :
 * ses parts, les occurrences qu'il couvre sauf celles que l'utilisateur écarte, la marque « ponctuelle » s'il
 * en reprend une hors tolérance en étant plus grand que l'ordre (D96, #835). L'opération se verrouille (D22). Tout, ou rien avec le refus.
 */
export function acceptTransferSplit(ledger: Ledger, operationId: Id, today: ISODate, choice: TransferSplitChoice = {}): { ok: true; split: TransferSplit; patch: Patch } | { ok: false; message: string } {
  const p = proposees(lectureUnie(ledger), today, operationId).find((x) => x.split.operationId === operationId);
  if (!p) return { ok: false, message: PLUS_PROPOSEE };
  const protegee = { ok: false as const, message: MESSAGE_PROTEGEE };
  if (p.protegee) return protegee;
  const inconnue = (choice.declined ?? []).find((k) => !p.split.occurrences.some((o) => o.key === k));
  if (inconnue !== undefined) return { ok: false, message: 'Une occurrence écartée n’est pas de celles que la proposition couvre.' };
  let parts = montants(p.split);
  if (choice.parts) {
    const lu = checkTransferSplit(p.split, choice.parts);
    if (!lu.ok) return lu;
    parts = new Map(choice.parts.map((x) => [x.tirelireId, x.amount!]));
  }
  let ecrite = true;
  const patch = surLectureUnie(ledger, (l) => {
    const fait = ecrire(l, p, parts, new Set(choice.declined));
    ecrite = !!fait;
    return fait ?? emptyPatch();
  });
  if (!ecrite) return protegee;
  const refus = patch.refus?.[0];
  return refus ? { ok: false, message: refus.message } : { ok: true, split: p.split, patch };
}

/** « Laisser non affecté » (#817, point 9) : l'opération garde les parts qu'elle a, se verrouille, et ne se propose plus (D22). */
export function leaveTransferUnallocated(ledger: Ledger, operationId: Id, today: ISODate): { ok: true; patch: Patch } | { ok: false; message: string } {
  const p = proposees(lectureUnie(ledger), today, operationId).find((x) => x.split.operationId === operationId);
  if (!p || p.protegee) return { ok: false, message: PLUS_PROPOSEE };
  const { op } = p.virement;
  if (!op.transferAccountId) return { ok: true, patch: designateTransfer(ledger, op.id, p.split.accountId) };
  return { ok: true, patch: surLectureUnie(ledger, () => ({ ...emptyPatch(), operations: [manualEdit(op, {})] })) };
}

/**
 * Ce qu'écrit une répartition validée, sur le grand livre uni `l`, par les gestes qui existent ; rien si elle
 * changerait, d'un côté ou de l'autre, une ventilation venue d'une version plus récente (D100, #43).
 */
function ecrire(l: Ledger, { split, couvertes }: Proposee, parts: Map<Id, Cents>, ecartees: ReadonlySet<string>): Patch | undefined {
  let w = l;
  const appliquer = (p: Patch) => (w = applyPatchToLedger(w, p));
  const lire = (id: Id) => w.operations.find((o) => o.id === id)!;
  const siennes = (id: Id) => liveSubOperations(w.subOperations).filter((s) => s.operationId === id);
  const poser = (o: Operation, retirees: Id[] = []) => appliquer({ ...emptyPatch(), operations: [o], removedSubOperations: retirees });

  if (!lire(split.operationId).transferAccountId) appliquer(designateTransfer(w, split.operationId, split.accountId));
  const reprise = couvertes.find((o) => o.gesture === 'resumed');
  const gardee = reprise && !ecartees.has(reprise.key) ? reprise : undefined;
  if (reprise?.already && !gardee) {
    const op = lire(split.operationId);
    const autre = op.transferOperationId ? w.operations.find((o) => o.id === op.transferOperationId) : undefined;
    for (const o of [op, autre]) if (o && resumesSomething(o)) poser(withoutLinks(o));
  }
  if (gardee?.match) {
    const patch = applyMatch(w, gardee.match);
    if (patch.refus) return patch;
    appliquer(patch);
  }
  // Une seule répartition pour les deux côtés : l'autre n'en garde aucune, et ne se reclasse plus.
  const op = lire(split.operationId);
  const autre = op.transferOperationId ? w.operations.find((o) => o.id === op.transferOperationId) : undefined;
  if (autre) {
    const autres = siennes(autre.id);
    const reparties = autres.some((s) => s.tirelireId);
    if (reparties && ventilationsProtegees(autres).size) return undefined;
    if (reparties || gardee?.match?.operationId === autre.id) poser(manualEdit(autre, {}), reparties ? autres.map((s) => s.id) : []);
  }
  const avant = siennes(op.id);
  const drafts = [...parts].flatMap(([tirelireId, amount]): SubOperationDraft[] => {
    if (amount === 0) return [];
    // La part que la tirelire avait déjà reste la même ligne, avec sa catégorie (D09).
    const x = avant.find((s) => s.tirelireId === tirelireId && !s.parentId && !avant.some((y) => y.parentId === s.id));
    return [{ ...(x ? { id: x.id, ...(x.categoryId ? { categoryId: x.categoryId } : {}) } : {}), tirelireId, share: { kind: 'fixed', amount: -amount } }];
  });
  try {
    appliquer(editDivision(w, op.id, drafts, gardee && split.oneOff ? { oneOff: true } : {}));
  } catch (err) {
    if (err instanceof DivisionProtegee) return undefined;
    throw err;
  }
  for (const o of couvertes) {
    if (o.gesture !== 'hidden' || ecartees.has(o.key)) continue;
    const patch = correctPlannedOperation(w, o.flowId, o.date, 0, o.date);
    if (patch.refus) return patch;
    appliquer(patch);
  }
  return difference(l, w);
}

/** Les lignes qui changent d'un grand livre à l'autre. */
function difference(avant: Ledger, apres: Ledger): Patch {
  const operations = new Set(avant.operations);
  const subOperations = new Set(avant.subOperations);
  const restent = new Set(apres.subOperations.map((s) => s.id));
  return {
    operations: apres.operations.filter((o) => !operations.has(o)),
    subOperations: apres.subOperations.filter((s) => !subOperations.has(s)),
    removedSubOperations: avant.subOperations.filter((s) => !restent.has(s.id)).map((s) => s.id),
  };
}
