/**
 * Répartir un virement importé entre les tirelires de son compte d'accueil (D21, amendée par #817), ou un
 * retour de ce compte vers le compte principal (#823).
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
 * Un retour se prend sur ce que le suivi dit à rapatrier, sans part ; puis sur ce qu'il dit à ramener de chaque
 * tirelire ; puis sur ce qu'elles tiennent encore là, la dernière financée d'abord. Aucune ne cède plus que
 * ce qu'elle tient sur le compte.
 *
 * Un geste qui écrit un virement et le verrouille montre la même répartition avant d'écrire (#877) : elle se lit
 * comme si l'opération n'était pas verrouillée.
 *
 * Rien ne s'écrit ici (I10) : les gestes rendent ce que l'application écrira. Le résultat se fige sur
 * l'opération, qui se verrouille (D22, D27) ; une avance ne change le solde d'aucune tirelire (D29).
 */
import { lectureUnie, surLectureUnie, withoutLinks } from './copies.js';
import { accountBalanceStart, indexLedger, tirelireComponents } from './balances.js';
import { flowAllocation } from './automations.js';
import { maxDate, shortDate } from './dates.js';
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
  labelMatcher,
  occurrenceKey,
  occurrenceProposals,
  proposalsByOccurrence,
  proposeMatches,
  readLabelPattern,
  recognizedDestinations,
  resumesSomething,
  tracksOperations,
  withProposalsOf,
  type MatchProposal,
  type OccurrenceProposal,
  type Patch,
} from './matching.js';
import type { Account, Cents, Id, ISODate, Ledger, Operation, PlannedFlow, SubOperation, Tirelire } from './model.js';
import { alive, countedOperations, isLocked, monthsOf, realizedOccurrence, standingOrderTarget, shownLabel } from './model.js';
import { formatCents } from './money.js';
import { occurrenceDateOf } from './correspondance.js';
import { budgetPeriodContaining, nextOccurrence, nextPeriod } from './periods.js';
import { computePlan, financingOrder, monthlyEquivalent, namedTirelires, occurrenceRequest, requestAllocation, remainingToTransfer, type Plan, type PlanTransfer } from './plan.js';
import { MESSAGE_PROTEGEE, ventilationsProtegees } from './protection.js';
import { operationsAsRead, readPartAs, transferDoubts } from './retours-virement.js';
import { retainedSide, transferPairs, transferReader, uneSeuleRepartition } from './repartition-virement.js';
import { REMAINDER_SUFFIX, countedLines, liveSubOperations, resolveShares } from './suboperations.js';
import { enLecture } from './lecture-gardee.js';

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
  /** Sur un retour : ce que le suivi disait à ramener du compte pour elle, au jour du retour (D20) ; les trois montants ci-dessus y sont nuls. */
  toReturn?: Cents;
  /** Sur un retour : ce qu'elle tient sur le compte, au plus bas du jour du retour à la date de lecture ; sa part ne le dépasse pas. */
  held?: Cents;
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

/** La répartition proposée d'un virement, ou d'un retour (`takenBack`) ; tous les montants sont en positif. */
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
  /**
   * Présente seulement sur un retour vers le compte principal (#823) ; `accountId` est alors le compte d'où l'argent
   * revient. `unallocated` en est la somme : ce qui revient de l'argent non affecté du compte, et ce que ses
   * tirelires ne peuvent pas donner.
   */
  takenBack?: { fromUnallocated: Cents; uncovered: Cents };
  /** Sur un retour dont une part dépasse ce qui était à ramener, ce qu'il faut en savoir ; jamais sur un compte clos. */
  beyondReturnNote?: string;
}

/** Une part corrigée ; `amount` absent : le montant ne se lit pas. */
export interface TransferSplitInput {
  tirelireId: Id;
  amount: Cents | undefined;
}

/** `beyondReturnNote` : celle de la proposition (`TransferSplit`), relue sur ces parts. */
export type TransferSplitReading = { ok: true; unallocated: Cents; forCharges: Cents; beyondReturnNote?: string } | { ok: false; message: string };

/** Le virement, ses deux côtés quand l'autre est importé, et les tirelires qu'il peut servir. */
interface Virement {
  op: Operation;
  autre: Operation | undefined;
  /** Le compte qui héberge les tirelires : celui où l'argent arrive, ou d'où il revient. */
  compte: Account;
  /** Sur un retour, celles qui y sont placées ; celles qui y tiennent encore quelque chose s'y ajoutent à la lecture. */
  tirelires: Tirelire[];
  retour: boolean;
}

/** Une occurrence couverte, et ce qu'il faut pour la reprendre. */
interface Couverte extends TransferSplitOccurrence {
  flow: PlannedFlow;
  match?: MatchProposal;
}

interface Proposee {
  /** Le grand livre réduit au compte, avec le virement, où la proposition s'est lue. */
  reduit: Ledger;
  split: TransferSplit;
  virement: Virement;
  couvertes: Couverte[];
  /** La valider changerait une ventilation venue d'une version plus récente (D100) : elle ne se propose pas. */
  protegee?: true;
}

/** Les virements et les retours dont la répartition peut se proposer, du plus ancien au plus récent, un retour après les virements de son jour, avant de lire leurs parts. */
function virements(l: Ledger, today: ISODate): Virement[] {
  const comptes = new Map(alive(l.accounts).map((a) => [a.id, a]));
  const principal = [...comptes.values()].find((a) => a.kind === 'principal');
  const placees = new Map<Id, Tirelire[]>();
  for (const e of alive(l.tirelires)) for (const id of new Set(e.placement.map((p) => p.accountId))) placees.set(id, [...(placees.get(id) ?? []), e]);
  if (!principal || !alive(l.tirelires).length) return [];
  const ops = new Map(alive(l.operations).map((o) => [o.id, o]));
  // Remise à zéro, une opération n'est plus écrite comme virement : le libellé de l'ordre la fait reconnaître, comme à l'import (D11).
  let reconnues: Map<Id, Id> | undefined;
  const destination = (o: Operation) => o.transferAccountId ?? (o.state === 'untreated' && !resumesSomething(o) ? (reconnues ??= recognizedDestinations(l)).get(o.id) : undefined);
  const paires = transferPairs(countedOperations(l.operations));
  const out: Virement[] = [];
  for (const op of ops.values()) {
    if (op.origin !== 'imported' || op.accountId !== principal.id || op.amount === 0 || isLocked(op) || op.date > today) continue;
    const vers = destination(op);
    const compte = vers === undefined || vers === principal.id ? undefined : comptes.get(vers);
    if (!compte || compte.tracksSettlement) continue;
    const tirelires = (placees.get(compte.id) ?? []).filter((e) => e.openingDate <= op.date);
    const retour = op.amount > 0;
    if (retour ? !!compte.activeTo && op.date > compte.activeTo : !tirelires.length) continue;
    out.push({ op, autre: ops.get(paires.get(op.id) ?? ''), compte, tirelires, retour });
  }
  return out.sort((a, b) => a.op.date.localeCompare(b.op.date) || Number(a.retour) - Number(b.retour) || (a.op.id < b.op.id ? -1 : 1));
}

/** Ce que chaque tirelire a déjà du virement, en positif, et ce qui n'a pas de part, lus sur la ligne qui porte sa répartition (#857) ; `verrouille` : l'autre côté porte des parts que l'utilisateur a arrêtées. */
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
  if (!autre) return { ...ici, verrouille: false };
  const la = lire(autre);
  const porteuse = retainedSide({ operation: op, repartie: ici.parTirelire.size > 0 }, { operation: autre, repartie: la.parTirelire.size > 0 });
  return porteuse === autre ? { ...la, verrouille: isLocked(autre) } : { ...ici, verrouille: false };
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

/** Les occurrences des ordres vers le compte, « non reçues » à la date de lecture, de l'ouverture de ses tirelires au virement, de la plus ancienne à la plus récente. `parOccurrence` : ce qui se propose à chacune. */
function occurrencesNonRecues(l: Ledger, v: Virement, today: ISODate, parOccurrence: () => Map<string, OccurrenceProposal[]>): Couverte[] {
  const { op, tirelires } = v;
  const depuis = tirelires.reduce((d, e) => (e.openingDate < d ? e.openingDate : d), op.date);
  return ordresVers(l, v)
    .filter((f) => tracksOperations(l, f.accountId))
    .flatMap((f) => flowOccurrences(l, f, depuis, op.date, today, parOccurrence()).flatMap((o) => (o.status === 'nonRecue' ? [couverte(f, o.date, f.amount, 'hidden')] : [])))
    .sort((a, b) => a.date.localeCompare(b.date) || a.flowId.localeCompare(b.flowId));
}

/** L'ordre rangé qui a fait le virement, quand on le sait (#25, point 12), et ce qu'il sert sur le compte. */
interface OrdreDuVirement {
  flowId: Id;
  /** Les tirelires qu'il nomme. */
  tirelires: Set<Id>;
  /** Il porte la part des charges du compte. */
  charges: boolean;
}

/**
 * L'ordre qui a fait le virement (#25, point 12), quand les ordres du compte sont rangés (D60) : celui dont il
 * reprend déjà une occurrence, le seul dont une occurrence se propose à lui, ou le seul dont le libellé le
 * reconnaît (D11). Rien quand on ne le sait pas : le virement se répartit alors entre toutes les tirelires.
 */
function ordreDuVirement(l: Ledger, v: Virement, transfer: PlanTransfer | undefined, propositions: MatchProposal[]): OrdreDuVirement | undefined {
  if (!transfer?.ranged) return undefined;
  const cotes = [v.op, ...(v.autre ? [v.autre] : [])];
  const ordres = ordresVers(l, v).filter((f) => transfer.perOrder!.some((o) => o.flowId === f.id));
  const proposes = propositions.filter((m) => cotes.some((c) => c.id === m.operationId));
  const reconnus = () =>
    ordres.filter((f) => {
      const motif = readLabelPattern(f.labelPattern);
      const cote = cotes.find((c) => c.accountId === f.accountId);
      return !!motif && !!cote && labelMatcher(motif)(cote);
    });
  const id = dejaReprise(l, v)?.flow.id ?? (proposes.length ? (new Set(proposes.map((m) => m.flowId)).size === 1 ? proposes[0]!.flowId : undefined) : [reconnus()].flatMap((r) => (r.length === 1 ? r : []))[0]?.id);
  const f = ordres.find((x) => x.id === id);
  return f && { flowId: f.id, tirelires: namedTirelires(f, l), charges: !!transfer.perOrder!.find((o) => o.flowId === f.id)!.charges };
}

/** L'ordre tel qu'il était quand il a fait un virement d'avant la division (#25, point 12). */
interface OrdreDAlors extends OrdreDuVirement {
  flow: PlannedFlow;
  /** Les ordres nés de lui depuis. */
  nes: PlannedFlow[];
  /** Ce que valait chacune de ses occurrences, en positif : la sienne d'aujourd'hui, et la part des ordres nés de lui. */
  montant: Cents;
}

/** Le premier virement d'un ordre. */
const premierVirement = ({ periodicity: p, activeFrom }: PlannedFlow): ISODate => nextOccurrence(p, maxDate(p.anchorDate, activeFrom ?? p.anchorDate));

/** Les tirelires que les virements d'un ordre ont servies jusqu'à celui-ci, sans lui ; aucune quand rien n'en reste. */
function serviesAvant(l: Ledger, { op, autre }: Virement, parts: Map<Id, SubOperation[]>, flowId: Id): Set<Id> {
  const ops = countedOperations(l.operations).filter((o) => o.id !== op.id && o.id !== autre?.id);
  const parId = new Map(alive(l.operations).map((o) => [o.id, o]));
  const siennes = ops.filter((o) => o.date <= op.date && realizedOccurrence(o, parId)?.flowId === flowId);
  const paires = transferPairs(ops);
  return new Set(siennes.flatMap((o) => [o.id, paires.get(o.id) ?? '']).flatMap((id) => (parts.get(id) ?? []).flatMap((x) => x.tirelireId ?? [])));
}

/**
 * L'ordre d'alors, quand le virement est parti avant que son ordre soit divisé (#25, point 12) : cet ordre, et ceux du
 * compte qui sont nés de lui depuis. Rien ne stocke la division : elle se lit au premier virement de ces ordres,
 * postérieur au virement, dans une période d'après l'occurrence `reprise`. Un ordre dont les virements d'avant n'ont
 * jamais servi les tirelires n'est pas né de lui. Rien quand l'ordre n'a pas changé depuis : le virement est de son
 * montant, ou n'est que l'avance de son premier.
 */
function ordreDAlors(l: Ledger, v: Virement, transfer: PlanTransfer, connu: OrdreDuVirement, reprise: ISODate, parts: Map<Id, SubOperation[]>): OrdreDAlors | undefined {
  const { op } = v;
  const flow = l.plannedFlows.find((f) => f.id === connu.flowId)!;
  if (Math.abs(op.amount) === Math.abs(flow.amount) || premierVirement(flow) > op.date) return undefined;
  const depuis = budgetPeriodContaining(reprise, l.settings.periodStartDay).end;
  const suivants = transfer.perOrder!.flatMap((o) => {
    const f = l.plannedFlows.find((x) => x.id === o.flowId)!;
    const premier = premierVirement(f);
    return f.id !== flow.id && premier > op.date && premier > depuis ? [{ f, tirelires: namedTirelires(f, l), charges: !!o.charges }] : [];
  });
  if (!suivants.length) return undefined;
  const servies = serviesAvant(l, v, parts, flow.id);
  const nes = suivants.filter((x) => !servies.size || !x.tirelires.size || [...x.tirelires].some((id) => servies.has(id)));
  if (!nes.length) return undefined;
  return {
    flowId: flow.id,
    flow,
    nes: nes.map((x) => x.f),
    montant: Math.abs(flow.amount) + Math.round(nes.reduce((s, x) => s + monthlyEquivalent(x.f.amount, x.f), 0) * monthsOf(flow.periodicity)),
    tirelires: new Set([connu, ...nes].flatMap((x) => [...x.tirelires])),
    charges: connu.charges || nes.some((x) => x.charges),
  };
}

/** Les occurrences que le virement couvre (#817, point 4 ; #835), parmi elles des « non reçues » ; celles du seul `flowId`, l'ordre qu'on sait l'avoir fait (#25, point 12), dont chacune valait `alors` avant la division. */
function occurrencesCouvertes(l: Ledger, v: Virement, toutes: Couverte[], propositions: MatchProposal[], flowId?: Id, alors = 0): Couverte[] {
  const { op, autre } = v;
  const montant = -op.amount;
  const cotes = [op, ...(autre ? [autre] : [])];
  const ordres = ordresVers(l, v);
  const nonRecues = flowId === undefined ? toutes : toutes.filter((o) => o.flowId === flowId);

  const reprise = ((): Couverte | undefined => {
    const deja = dejaReprise(l, v);
    if (deja) return { ...couverte(deja.flow, deja.date, deja.amount, 'resumed'), already: true };
    const proposees = propositions.filter((m) => cotes.some((c) => c.id === m.operationId));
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
  let reste = montant - Math.max(reprise.amount, alors);
  const out = [reprise];
  for (const o of nonRecues) {
    if (o.key === reprise.key || o.date >= op.date) continue;
    const valait = Math.max(o.amount, alors);
    if (valait > reste) break;
    out.push(o);
    reste -= valait;
  }
  return out;
}

/** Le même grand livre, le compte y ayant un solde de départ de 0 € : ce que ses virements ont apporté s'y lit (#817, point 15). */
export const withZeroOpening = (l: Ledger, id: Id): Ledger => ({ ...l, accounts: l.accounts.map((a) => (a.id === id ? { ...a, openingBalance: 0, openingDate: accountBalanceStart(a) } : a)) });

/** Une dépense, prévue ou saisie, est payée depuis ce compte : ce que le plan donne d'une part permanente peut alors changer avec son solde (#590). */
const paieUneDepense = (l: Ledger, id: Id): boolean =>
  alive(l.plannedFlows).some((f) => f.accountId === id && f.kind !== 'transfer' && f.amount < 0) || alive(l.operations).some((o) => o.accountId === id && o.origin === 'manual' && o.amount < 0 && !o.transferAccountId);

/** La part de chaque tirelire dans l'ordre, en positif, additionnée sur ces occurrences : celle qu'il pose à chaque virement (`flowAllocation`), lue dans son sens quel que soit le signe écrit (D60) ; celles de l'ordre d'avant la division portent aussi les parts des ordres nés de lui (#25). */
function partsDesOrdres(l: Ledger, occurrences: Couverte[], alors?: OrdreDAlors): Map<Id, Cents> {
  const out = new Map<Id, Cents>();
  const categories = new Map(alive(l.categories).map((c) => [c.id, c]));
  const portees = occurrences.flatMap(({ flow }) => [{ flow, fois: 1 }, ...(alors?.flowId === flow.id ? alors.nes.map((f) => ({ flow: f, fois: monthsOf(flow.periodicity) / monthsOf(f.periodicity) })) : [])]);
  for (const { flow, fois } of portees) {
    const lignes = flowAllocation(flow, categories) ?? [];
    const montants = resolveShares(flow.amount, lignes.map((x, i) => ({ id: `p${i}`, operationId: flow.id, share: x.share })));
    lignes.forEach((x, i) => {
      if (x.tirelireId) out.set(x.tirelireId, (out.get(x.tirelireId) ?? 0) + Math.sign(flow.amount) * Math.round(fois * (montants.get(`p${i}`) ?? 0)));
    });
  }
  return out;
}

/** Ce que la proposition dit d'un compte au solde inconnu (#817, point 15). */
const soldeInconnuDit = (compte: string, surplus: boolean): string =>
  `Le solde initial de « ${compte} » n’est pas connu : seuls les virements prévus et non reçus comptent comme un retard.` +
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

/** Les tirelires que concerne le compte : placées là, dont une écriture ou le solde initial y porte une part, ou que paie un flux de ce compte. */
function hebergees(l: Ledger, compte: Id, tirelires: (f: PlannedFlow) => Id[]): Set<Id> {
  const out = new Set(alive(l.tirelires).flatMap((e) => (e.placement.some((p) => p.accountId === compte) || e.openingBalances.some((o) => o.accountId === compte) ? [e.id] : [])));
  const surLeCompte = new Set(l.operations.flatMap((o) => (o.accountId === compte || o.transferAccountId === compte ? [o.id] : [])));
  for (const s of l.subOperations) if (s.tirelireId && surLeCompte.has(s.operationId)) out.add(s.tirelireId);
  for (const f of alive(l.plannedFlows)) if (f.accountId === compte) for (const id of tirelires(f)) out.add(id);
  return out;
}

/**
 * Le grand livre réduit à ce que les calculs lisent d'un seul compte d'accueil (#823, point 15) : ses tirelires ; les
 * flux et les opérations qui les touchent, ou qui touchent le compte, telles que tout le grand livre les lit (`lues`) ;
 * ce qui se propose à ces flux (`propositions`) ; et la dernière importée de chaque compte. Le plan qui s'y calcule est celui de tous
 * (principe 13) ; seul ce qu'il dit de ce compte et des besoins de ses tirelires s'y lit.
 */
function reduitAuCompte(l: Ledger, compte: Id, propositions: OccurrenceProposal[], lues: Map<Id, Operation>): Ledger {
  const categories = new Map(alive(l.categories).map((c) => [c.id, c]));
  const tirelires = (f: PlannedFlow) => (flowAllocation(f, categories) ?? []).flatMap((x) => (x.tirelireId ? [x.tirelireId] : []));
  const siennes = hebergees(l, compte, tirelires);
  const flux = new Set(
    l.plannedFlows.flatMap((f) =>
      f.accountId === compte || f.counterpartAccountId === compte || tirelires(f).some((id) => siennes.has(id)) ? [f.id] : [],
    ),
  );
  const parts = new Set(l.subOperations.flatMap((s) => (s.tirelireId && siennes.has(s.tirelireId) ? [s.operationId] : [])));
  const seProposent = new Set(propositions.flatMap((p) => (flux.has(p.flowId) ? [p.operationId] : [])));
  const dernieres = dernieresImportees(l);
  const gardees = new Set(
    l.operations.flatMap((o) =>
      o.accountId === compte || o.transferAccountId === compte || parts.has(o.id) || (o.plannedFlowId && flux.has(o.plannedFlowId)) || seProposent.has(o.id) || lues.get(o.id)?.transferAccountId === compte || dernieres.has(o) ? [o.id] : [],
    ),
  );
  // Ce qu'une opération gardée reprend, ce qui la reprend, et l'autre côté de son virement, restent avec elle.
  for (let avant = -1; avant !== gardees.size; ) {
    avant = gardees.size;
    for (const o of l.operations)
      for (const lien of [o.resumedOperationId, o.transferOperationId]) {
        if (!lien) continue;
        if (gardees.has(o.id)) gardees.add(lien);
        else if (gardees.has(lien)) gardees.add(o.id);
      }
  }
  const operations = l.operations.filter((o) => gardees.has(o.id));
  for (const o of operations) if (o.plannedFlowId) flux.add(o.plannedFlowId);
  return {
    ...l,
    tirelires: l.tirelires.filter((e) => siennes.has(e.id)),
    plannedFlows: l.plannedFlows.filter((f) => flux.has(f.id)),
    operations,
    subOperations: l.subOperations.filter((s) => gardees.has(s.operationId)),
  };
}

/** Ce que la proposition dit d'un retour d'un compte au solde inconnu (#823, point 13). */
const retourInconnuDit = (compte: string): string => `Le solde initial de « ${compte} » n’est pas connu : ce qui y était déjà n’est pas compté, et aurait pu revenir d’abord.`;

/** La phrase d'un retour qui prend à une tirelire plus que ce qui était à ramener (#823, point 10), sur ces parts ; rien sur un compte clos. */
function auDelaDuRetour(split: Pick<TransferSplit, 'parts' | 'closedAccount'>, parts: Map<Id, Cents>): { beyondReturnNote?: string } {
  const noms = split.parts.filter((p) => (parts.get(p.tirelireId) ?? 0) > (p.toReturn ?? 0)).map((p) => `« ${p.tirelireName} »`);
  if (!noms.length || split.closedAccount) return {};
  return { beyondReturnNote: `Ce retour prend plus que ce qui était à ramener pour ${noms.join(', ')} : ${noms.length > 1 ? 'ces tirelires ne contiennent' : 'cette tirelire ne contient'} pas moins, et ce qui n’était pas à ramener se lira de nouveau comme à virer.` };
}

/** Ce qu'une tirelire tient sur le compte, au plus bas des jours de `depuis` à `jusqua` : les jours où une écriture ou un début de période le change. */
export function lowestHeld(idx: ReturnType<typeof indexLedger>, e: Tirelire, compte: Id, depuis: ISODate, jusqua: ISODate): Cents {
  const jours = new Set([depuis]);
  for (const { date } of idx.entriesByTirelire.get(e.id) ?? []) if (date > depuis && date <= jusqua) jours.add(date);
  for (let p = nextPeriod(budgetPeriodContaining(depuis, idx.startDay), idx.startDay); p.start <= jusqua; p = nextPeriod(p, idx.startDay)) jours.add(p.start);
  return Math.max(0, Math.min(...[...jours].map((d) => tirelireComponents(e, idx, d).get(compte) ?? 0)));
}

/** L'occurrence qu'un retour reprend (#823, point 12) : la sienne, ou la seule qui se propose, d'un flux de virement qui revient de ce compte. */
function occurrenceDuRetour(l: Ledger, v: Virement, propositions: MatchProposal[]): Couverte[] {
  const { op, autre, compte } = v;
  const deja = dejaReprise(l, v);
  if (deja) return [{ ...couverte(deja.flow, deja.date, deja.amount, 'resumed'), already: true }];
  const revient = alive(l.plannedFlows).filter(
    (f) => f.kind === 'transfer' && ((f.accountId === compte.id && f.counterpartAccountId === op.accountId && f.amount < 0) || (f.accountId === op.accountId && f.counterpartAccountId === compte.id && f.amount > 0)),
  );
  if (!revient.length) return [];
  const proposees = propositions.filter((m) => m.operationId === op.id || m.operationId === autre?.id);
  const flow = proposees.length === 1 ? revient.find((f) => f.id === proposees[0]!.flowId) : undefined;
  return flow ? [{ ...couverte(flow, proposees[0]!.expectedDate, flow.amount, 'resumed'), match: proposees[0]! }] : [];
}

/** La répartition d'un retour (#823, point 8), lue au jour du retour, sans lui (`nu`), sur un grand livre où ceux d'avant sont répartis. */
function repartirRetour(l: Ledger, nu: Ledger, v: Virement, actuel: Map<Id, Cents>, propositions: MatchProposal[], today: ISODate): Proposee | undefined {
  const { op, compte } = v;
  const inconnu = !hasKnownBalance(l, compte);
  const livre = inconnu ? withZeroOpening(nu, compte.id) : nu;
  const idx = indexLedger(livre);
  const placees = new Set(v.tirelires.map((e) => e.id));
  const tirelires = alive(livre.tirelires).filter((e) => e.openingDate <= op.date);
  const tenus = new Map(tirelires.map((e) => [e.id, lowestHeld(idx, e, compte.id, op.date, today)]));
  const concernees = tirelires.filter((e) => placees.has(e.id) || tenus.get(e.id)! > 0);
  if (!concernees.length) return undefined;

  const plan = computePlan(livre, op.date);
  const transfer = plan.transfers.find((t) => t.accountId === compte.id);
  const ordre = (id: Id) => transfer?.orders.find((o) => o.tirelireId === id);
  // Ce qui est de trop ici, viré en avance ou non (#845) : un retour reprend l'un comme l'autre.
  const deTrop = (id: Id) => (ordre(id)?.back ?? 0) + (plan.advances ?? []).reduce((s, x) => (x.tirelireId === id && x.accountId === compte.id ? s + x.amount : s), 0);
  const rangs = financingOrder(concernees.map((e) => ({ tirelireId: e.id, tirelireName: e.name, toReturn: deTrop(e.id), before: ordre(e.id)?.back ? ordre(e.id)?.before : undefined })), plan.lines);
  const fromUnallocated = Math.min(op.amount, Math.max(0, transfer?.surplus ?? 0));
  let reste = op.amount - fromUnallocated;
  const parts = new Map<Id, Cents>();
  const prendre = (id: Id, auPlus: Cents) => {
    const deja = parts.get(id) ?? 0;
    const pris = Math.min(reste, auPlus, tenus.get(id)! - deja);
    parts.set(id, deja + pris);
    reste -= pris;
  };
  // Ce qui est à ramener avant une date limite d'abord, la plus proche en tête ; le tri garde l'ordre de financement à égalité.
  for (const r of [...rangs].sort((a, b) => (a.before ?? '9999-12-31').localeCompare(b.before ?? '9999-12-31'))) prendre(r.tirelireId, r.toReturn);
  for (const r of [...rangs].reverse()) prendre(r.tirelireId, reste);

  if ([...new Set([...parts.keys(), ...actuel.keys()])].every((id) => (parts.get(id) ?? 0) === (actuel.get(id) ?? 0))) return undefined;
  const couvertes = occurrenceDuRetour(l, v, propositions);
  const clos = !!compte.activeTo && compte.activeTo < today;
  const lignes = rangs.map((r): TransferSplitPart => ({ tirelireId: r.tirelireId, tirelireName: r.tirelireName, amount: parts.get(r.tirelireId)!, filled: 0, advance: 0, missing: 0, toReturn: r.toReturn, held: tenus.get(r.tirelireId)! }));
  return {
    reduit: l,
    virement: v,
    couvertes,
    split: {
      operationId: op.id,
      operationLabel: shownLabel(op),
      date: op.date,
      amount: op.amount,
      accountId: compte.id,
      accountName: compte.name,
      parts: lignes,
      unallocated: fromUnallocated + reste,
      forCharges: 0,
      occurrences: couvertes.map(sansFlux),
      ...(inconnu ? { unknownBalanceNote: retourInconnuDit(compte.name) } : {}),
      ...(clos ? { closedAccount: true as const } : {}),
      oneOff: ponctuelle(couvertes, op.amount),
      takenBack: { fromUnallocated, uncovered: reste },
      ...auDelaDuRetour({ parts: lignes, ...(clos ? { closedAccount: true as const } : {}) }, parts),
    },
  };
}

const sansFlux = ({ flow: _flow, match: _match, ...o }: Couverte): TransferSplitOccurrence => o;

/** Le virement reprend une occurrence, plus grand que son flux et hors de sa tolérance (D96, #835). */
function ponctuelle(couvertes: Couverte[], montant: Cents): boolean {
  const flow = couvertes.find((o) => o.gesture === 'resumed')?.flow;
  return !!flow && montant > Math.abs(flow.amount) && !amountWithinTolerance(flow, Math.sign(flow.amount) * montant).ok;
}

/** Ce qui se propose sur tout le grand livre, et ne se relit pas tant qu'aucun virement réparti ne le change (#823, point 15). */
interface Lectures {
  /** Ce qui se propose aux flux (`proposeMatches`). */
  propositions: () => MatchProposal[];
  /** Les mêmes, par occurrence (`proposalsByOccurrence`). */
  parOccurrence: () => Map<string, OccurrenceProposal[]>;
}

/** La répartition du virement, lue sur un grand livre où ceux d'avant sont répartis ; rien quand elle ne se propose pas. `lectures` : ce qui s'y propose aux flux. */
function repartir(tout: Ledger, v: Virement, parts: Map<Id, SubOperation[]>, { propositions, parOccurrence }: Lectures, today: ISODate): Proposee | undefined {
  const { op, compte } = v;
  const montant = Math.abs(op.amount);
  const actuel = dejaReparti(v, parts);
  if (actuel.verrouille || actuel.reste === 0) return undefined;
  const reprise = dejaReprise(tout, v);
  if (reprise && Math.abs(reprise.flow.amount) === montant) return undefined;
  // Le plan se calcule sans le virement : ce qui se propose alors aux flux, et les virements qu'un libellé fait supposer, se lisent sur tout le grand livre.
  const sansLui = sans(tout, v);
  const seProposentSansLui = proposalsByOccurrence(sansLui, proposeMatches(pourLesFlux(sansLui), '0000-01-01', '9999-12-31'));
  const lues = new Map(operationsAsRead(sansLui).flatMap((o, i) => (o === sansLui.operations[i] ? [] : [[o.id, o] as const])));
  const l = reduitAuCompte(tout, compte.id, [...parOccurrence().values(), ...seProposentSansLui.values()].flat(), lues);
  const nu = readPartAs(withProposalsOf(sans(l, v), seProposentSansLui), lues);
  if (v.retour) return repartirRetour(l, nu, v, actuel.parTirelire, propositions(), today);

  const inconnu = !hasKnownBalance(l, compte);
  const livre = inconnu ? withZeroOpening(nu, compte.id) : nu;
  const plan = computePlan(livre, op.date);
  const transfer = plan.transfers.find((t) => t.accountId === compte.id);
  const nonRecues = occurrencesNonRecues(l, v, today, parOccurrence);
  // L'ordre qui l'a fait, s'il en reprend une occurrence, ne sert que ses tirelires (#25, point 12) ; sinon, tout le compte.
  const connu = ordreDuVirement(l, v, transfer, propositions());
  const siennes = connu && occurrencesCouvertes(l, v, nonRecues, propositions(), connu.flowId);
  // Parti avant que son ordre soit divisé, il sert ce que cet ordre servait, et chaque occurrence compte pour ce qu'elle valait.
  const alors = siennes?.length ? ordreDAlors(l, v, transfer!, connu!, siennes[0]!.date, parts) : undefined;
  const ordre = alors ?? (siennes?.length ? connu : undefined);
  const couvertes = alors ? occurrencesCouvertes(l, v, nonRecues, propositions(), alors.flowId, alors.montant) : ordre ? siennes! : occurrencesCouvertes(l, v, nonRecues, propositions());
  const debut = budgetPeriodContaining(op.date, l.settings.periodStartDay).start;
  const charges = ordre && !ordre.charges ? 0 : (transfer?.charges?.remaining ?? 0) + (transfer?.charges?.amount ?? 0) * couvertes.filter((o) => o.date < debut).length;
  if (actuel.reste > 0 && actuel.reste <= charges) return undefined;

  const tirelires = ordre ? v.tirelires.filter((e) => ordre.tirelires.has(e.id)) : v.tirelires;
  // Clos depuis, le compte se lit à sa clôture (#12) : le plan n'y demande plus rien après elle, mais les parts restent celles d'avant.
  const clos = !!compte.activeTo && op.date <= compte.activeTo && compte.activeTo < today;
  const lu = clos ? compte.activeTo! : today;
  const sien = (plan: Plan) => plan.transfers.find((t) => t.accountId === compte.id);
  // Rien ne manque au jour du virement : rien n'est à comparer à la date de lecture, et le plan ne s'y calcule pas (#823, point 15).
  const manqueQuelquePart = tirelires.some((e) => transfer && remainingToTransfer(transfer, e.id));
  const lecture = lu === op.date || !manqueQuelquePart ? transfer : sien(computePlan(livre, lu));
  // Au solde inconnu, le retard se compte sur les ordres non reçus des périodes passées, celui que le virement reprend compris.
  const enRetard = inconnu ? partsDesOrdres(l, [...new Map([...nonRecues, ...couvertes].filter((o) => o.date < debut).map((o) => [o.key, o])).values()], alors) : undefined;
  // La part permanente est celle que le plan donne sur le solde inconnu ; un plan de plus seulement quand elle peut différer, et compter (point 16 ; #823, point 15).
  let permanente = paieUneDepense(l, compte.id) ? undefined : { t: transfer };
  const manque = (id: Id) => {
    const lire = (t: typeof transfer) => Math.max(0, (t && remainingToTransfer(t, id)?.amount) ?? 0);
    const lue = Math.min(lire(transfer), lire(lecture));
    // Un pourcentage négatif, qu'aucun geste n'écrit, ne retire rien à la tirelire.
    const retard = Math.max(0, enRetard?.get(id) ?? 0);
    if (!enRetard || lue <= retard) return lue;
    permanente ??= { t: sien(computePlan(nu, op.date)) };
    return Math.min(lue, (permanente.t?.orders.find((o) => o.tirelireId === id)?.standing ?? 0) + retard);
  };
  const forCharges = Math.min(montant, charges);
  let reste = montant - forCharges;
  const rangs = financingOrder(tirelires.map((e) => ({ tirelireId: e.id, tirelireName: e.name, cruise: Math.max(0, transfer?.breakdown.find((b) => b.tirelireId === e.id)?.cruise ?? 0) })), plan.lines);
  // Parti avant la division, il sert d'abord chaque tirelire comme l'ordre d'alors, qui portait toute leur demande ; puis ce qui manque.
  const demande = alors && transfer && occurrenceRequest({ permanent: 0, breakdown: transfer.breakdown.filter((b) => rangs.some((r) => r.tirelireId === b.tirelireId)) }, alors.flow.periodicity);
  const dAlors = new Map((demande ? requestAllocation(demande, plan.lines, reste, 1) : []).flatMap((x) => (x.tirelireId && x.share.kind === 'fixed' ? [[x.tirelireId, x.share.amount] as const] : [])));
  reste -= [...dAlors.values()].reduce((s, x) => s + x, 0);
  const comblees = rangs.map((r) => {
    const du = manque(r.tirelireId);
    const servi = dAlors.get(r.tirelireId) ?? 0;
    const enPlus = Math.min(Math.max(0, du - servi), reste);
    reste -= enPlus;
    const filled = Math.min(du, servi) + enPlus;
    return { r, filled, missing: du - filled, dejaEnAvance: servi - Math.min(du, servi) };
  });
  const avances = prorata(reste, rangs.filter((r) => r.cruise > 0));
  const lignes = comblees.map(({ r, filled, missing, dejaEnAvance }): TransferSplitPart => {
    const advance = dejaEnAvance + (avances.get(r.tirelireId) ?? 0);
    // Sur un compte clos, ni surplus ni manque ne se disent (point 17).
    return { tirelireId: r.tirelireId, tirelireName: r.tirelireName, amount: filled + advance, filled, advance: clos ? 0 : advance, missing: clos ? 0 : missing };
  });
  const proposees = new Map(lignes.map((p) => [p.tirelireId, p.amount]));
  if ([...new Set([...proposees.keys(), ...actuel.parTirelire.keys()])].every((id) => (proposees.get(id) ?? 0) === (actuel.parTirelire.get(id) ?? 0))) return undefined;
  return {
    reduit: l,
    virement: v,
    couvertes,
    split: {
      operationId: op.id,
      operationLabel: shownLabel(op),
      date: op.date,
      amount: montant,
      accountId: compte.id,
      accountName: compte.name,
      parts: lignes,
      unallocated: montant - lignes.reduce((s, p) => s + p.amount, 0),
      forCharges,
      occurrences: couvertes.map(sansFlux),
      ...(inconnu ? { unknownBalanceNote: soldeInconnuDit(compte.name, lignes.some((p) => p.advance > 0)) } : {}),
      ...(clos ? { closedAccount: true as const } : {}),
      oneOff: ponctuelle(couvertes, montant),
    },
  };
}

/** Le grand livre sans les opérations qu'aucun flux ne lit : verrouillées, elles ne reprennent rien et rien ne les reprend. */
function pourLesFlux(l: Ledger): Ledger {
  const reprises = new Set(l.operations.flatMap((o) => (o.resumedOperationId ? [o.resumedOperationId] : [])));
  return { ...l, operations: l.operations.filter((o) => !isLocked(o) || resumesSomething(o) || reprises.has(o.id)), subOperations: [] };
}

/** Les montants des opérations qui se proposent seulement comme virement : l'autre côté peut en être une du même montant. */
function montantsDouteux(l: Ledger): Set<Cents> {
  const doutes = new Set(transferDoubts(l).map((d) => d.operationId));
  return doutes.size ? new Set(alive(l.operations).flatMap((o) => (doutes.has(o.id) ? [Math.abs(o.amount)] : []))) : new Set();
}

/** La dernière opération importée de chaque compte, qui dit jusqu'où il est connu. */
function dernieresImportees(l: Ledger): Set<Operation> {
  const out = new Map<Id, Operation>();
  for (const o of alive(l.operations)) if (o.origin === 'imported' && o.date > (out.get(o.accountId)?.date ?? '')) out.set(o.accountId, o);
  return new Set(out.values());
}

/**
 * Le grand livre réduit aux opérations que lisent les calculs d'une répartition, pour ne pas en relire des années
 * à chaque virement : les virements à répartir ; celles qui portent un lien, un virement ou une part de tirelire ; celles qui se proposent à un
 * flux ou comme virement, avec les montants qui peuvent en être l'autre côté ; et la dernière importée de chaque
 * compte, qui dit jusqu'où il est connu ; et celles d'un compte d'où revient un retour, dont le solde se lit. Les autres
 * ne pèsent que sur le solde des comptes, que rien n'en lit ici. `gestes` : les opérations qu'un geste va écrire comme
 * virements avec `compte` (#877), à garder comme les virements à répartir.
 */
function allege(l: Ledger, candidats: Virement[], gestes?: { ids: Id[]; compte: Id }): Ledger {
  const gardees = new Set([...(gestes?.ids ?? []), ...candidats.map((v) => v.op.id), ...[...occurrenceProposals(l).values()].flatMap((ps) => ps.map((p) => p.operationId))]);
  const tirelires = new Set(l.subOperations.flatMap((s) => (s.tirelireId ? [s.operationId] : [])));
  const doutes = montantsDouteux(l);
  const dernieres = dernieresImportees(l);
  const rendent = new Set([...(gestes ? [gestes.compte] : []), ...candidats.flatMap((v) => (v.retour ? [v.compte.id] : []))]);
  const operations = l.operations.filter(
    (o) => o.origin === 'manual' || !!o.transferAccountId || resumesSomething(o) || gardees.has(o.id) || tirelires.has(o.id) || doutes.has(Math.abs(o.amount)) || dernieres.has(o) || rendent.has(o.accountId),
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
  let lues: MatchProposal[] | undefined;
  let rangees: Map<string, OccurrenceProposal[]> | undefined;
  // Les propositions des flux ne se relisent qu'une fois un virement réparti.
  const propositions = () => (lues ??= proposeMatches(pourLesFlux(suite), '0000-01-01', '9999-12-31'));
  const lectures: Lectures = { propositions, parOccurrence: () => (rangees ??= proposalsByOccurrence(suite, propositions())) };
  for (const v of candidats) {
    const p = repartir(suite, v, parts, lectures, today);
    // Désigner un compte apparie sur tout le grand livre ; le reste ne touche que ce qui est réduit au compte.
    const patch = p && ecrire(v.op.transferAccountId ? p.reduit : suite, p, montants(p.split), new Set());
    if (p) out.push(patch ? p : { ...p, protegee: true });
    if (v.op.id === jusqua) break;
    if (!patch) continue;
    suite = applyPatchToLedger(suite, patch);
    lues = rangees = undefined;
  }
  return out;
}

const montants = (split: TransferSplit): Map<Id, Cents> => new Map(split.parts.map((p) => [p.tirelireId, p.amount]));

/**
 * Les virements et les retours importés dont la répartition se propose à la date de lecture `today` (#817, #823), du plus ancien
 * au plus récent, chacun lu comme si les précédents étaient validés tels que proposés. Rien ne s'écrit (I10).
 */
export function transferSplits(ledger: Ledger, today: ISODate): TransferSplit[] {
  return enLecture(ledger, () => lireLesRepartitions(ledger, today));
}

function lireLesRepartitions(ledger: Ledger, today: ISODate): TransferSplit[] {
  return proposees(lectureUnie(ledger), today).flatMap((p) => (p.protegee ? [] : [p.split]));
}

/**
 * Ces répartitions, et le grand livre où elles sont validées telles que proposées (#845) : « Virements à faire ce
 * mois-ci » s'y lit, pour ne pas redemander ce qui est déjà viré. Rien ne s'écrit (I10) ; une répartition qu'on ne
 * pourrait pas valider n'y compte pas.
 */
export function withProposedSplits(ledger: Ledger, today: ISODate): { splits: TransferSplit[]; ledger: Ledger } {
  const uni = lectureUnie(ledger);
  const retenues = proposees(uni, today).filter((p) => !p.protegee);
  let lu = uni;
  for (const p of retenues) {
    const patch = ecrire(lu, p, montants(p.split), new Set());
    if (patch && !patch.refus?.length) lu = applyPatchToLedger(lu, patch);
  }
  return { splits: retenues.map((p) => p.split), ledger: retenues.length ? lu : ledger };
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
  for (const p of split.takenBack ? inputs : []) {
    const t = split.parts.find((x) => x.tirelireId === p.tirelireId)!;
    if (p.amount! > t.held!) return { ok: false, message: `« ${t.tirelireName} » ne tient que ${formatCents(t.held!)} sur « ${split.accountName} » : sa part ne peut pas les dépasser.` };
  }
  if (somme > split.amount) return { ok: false, message: `Les parts font ${formatCents(somme)}, plus que les ${formatCents(split.amount)} du virement.` };
  const unallocated = split.amount - somme;
  return { ok: true, unallocated, forCharges: Math.min(unallocated, split.forCharges), ...(split.takenBack ? auDelaDuRetour(split, new Map(inputs.map((p) => [p.tirelireId, p.amount!]))) : {}) };
}

export interface TransferSplitChoice {
  /** Les parts corrigées, une par tirelire ; une tirelire que rien ne nomme n'a rien. Sans elles, celles de la proposition. */
  parts?: TransferSplitInput[];
  /** Les occurrences que l'utilisateur écarte, par leur `key` : elles ne sont pas touchées. */
  declined?: string[];
}

const nommerOperation = (label: string, date: ISODate, amount: Cents): string => `« ${label} » du ${shortDate(date)}, de ${formatCents(Math.abs(amount))}`;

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

/**
 * Valider ensemble plusieurs répartitions proposées (#823, partie A), telles quelles : celles que `operationIds`
 * nomme, dans leur ordre, de la plus ancienne à la plus récente, chacune comme `transferSplits` la rend. Celles
 * qui ne sont pas nommées ne sont pas touchées, et ne changent pas les parts des autres. Tout, ou rien avec le refus, qui
 * nomme l'opération.
 */
export function acceptTransferSplits(ledger: Ledger, operationIds: Id[], today: ISODate): { ok: true; splits: TransferSplit[]; patch: Patch } | { ok: false; message: string } {
  if (!operationIds.length) return { ok: false, message: 'Aucune répartition n’est choisie.' };
  const choisies = new Set(operationIds);
  const retenues = proposees(lectureUnie(ledger), today).filter((p) => choisies.has(p.split.operationId));
  if (retenues.length < choisies.size) {
    const absente = operationIds.find((id) => !retenues.some((p) => p.split.operationId === id));
    const op = ledger.operations.find((o) => o.id === absente);
    return { ok: false, message: op ? `Aucune répartition ne se propose pour ${nommerOperation(shownLabel(op), op.date, op.amount)}.` : PLUS_PROPOSEE };
  }
  let refus: string | undefined;
  const patch = surLectureUnie(ledger, (l) => {
    let w = l;
    for (const p of retenues) {
      const ecrit = p.protegee ? undefined : ecrire(w, p, montants(p.split), new Set());
      if (!ecrit || ecrit.refus?.length) {
        refus = `${nommerOperation(p.split.operationLabel, p.split.date, p.split.amount)} : ${ecrit?.refus?.[0]?.message ?? MESSAGE_PROTEGEE}`;
        return emptyPatch();
      }
      w = applyPatchToLedger(w, ecrit);
    }
    return difference(l, w);
  });
  return refus === undefined ? { ok: true, splits: retenues.map((p) => p.split), patch } : { ok: false, message: refus };
}

/** « Laisser non affecté » (#817, point 9) : l'opération garde les parts qu'elle a, se verrouille, et ne se propose plus (D22). */
export function leaveTransferUnallocated(ledger: Ledger, operationId: Id, today: ISODate): { ok: true; patch: Patch } | { ok: false; message: string } {
  const p = proposees(lectureUnie(ledger), today, operationId).find((x) => x.split.operationId === operationId);
  if (!p || p.protegee) return { ok: false, message: PLUS_PROPOSEE };
  const { op } = p.virement;
  let refusee = false;
  const patch = surLectureUnie(ledger, (l) => {
    // Celle que le virement a déjà, s'il en a une, reste la seule, et plus aucun automatisme n'y touche (#857, point 9).
    const porteuse = transferReader(l).read(op.id)?.carrierId;
    let w = applyPatchToLedger(l, op.transferAccountId ? { ...emptyPatch(), operations: [manualEdit(l.operations.find((o) => o.id === op.id)!, {})] } : designateTransfer(l, op.id, p.split.accountId));
    const virement = transferReader(w).read(op.id);
    if (virement) {
      const seule = uneSeuleRepartition(virement, porteuse ?? virement.carrierId, (x) => ventilationsProtegees(x).size > 0);
      if (!seule) {
        refusee = true;
        return emptyPatch();
      }
      w = applyPatchToLedger(w, { operations: w.operations.filter((o) => seule.verrouillees.includes(o.id) && !isLocked(o)).map((o) => manualEdit(o, {})), subOperations: seule.subOperations, removedSubOperations: seule.removed });
    }
    return difference(l, w);
  });
  return refusee ? { ok: false, message: MESSAGE_PROTEGEE } : { ok: true, patch };
}

// ── La répartition dans le geste qui écrit un virement (#877) ─────────────────────────────────

/** Une ligne d'un virement porte-t-elle une part d'une tirelire vivante ? */
const portePart = (l: Ledger, o: Operation): boolean => {
  const vivantes = new Set(alive(l.tirelires).map((e) => e.id));
  return liveSubOperations(l.subOperations).some((s) => s.operationId === o.id && !!s.tirelireId && vivantes.has(s.tirelireId));
};

/**
 * Le grand livre où le virement `operationId`, désigné par l'une ou l'autre de ses lignes, n'est pas verrouillé, et sa
 * ligne du compte principal, celle dont la répartition se propose. Une ligne verrouillée qui porte une part de
 * tirelire le reste : l'utilisateur l'a arrêtée.
 */
function commeDeverrouille(ledger: Ledger, operationId: Id): { ledger: Ledger; ligne: Id } | undefined {
  const uni = lectureUnie(ledger);
  const principal = alive(uni.accounts).find((a) => a.kind === 'principal');
  const op = uni.operations.find((o) => o.id === operationId && !o.deletedAt);
  if (!principal || !op) return undefined;
  const autreId = transferPairs(countedOperations(uni.operations)).get(op.id);
  const lignes = [op, ...uni.operations.filter((o) => o.id === autreId)];
  const ligne = lignes.find((o) => o.accountId === principal.id);
  if (!ligne) return undefined;
  const rendues = new Set(lignes.filter((o) => isLocked(o) && !portePart(uni, o)).map((o) => o.id));
  if (!rendues.size) return { ledger, ligne: ligne.id };
  return { ledger: { ...ledger, operations: ledger.operations.map((o) => (rendues.has(o.id) ? { ...o, state: 'reconciled' as const } : o)) }, ligne: ligne.id };
}

/**
 * La répartition que `transferSplits` proposerait pour ce virement, ou ce retour, s'il n'était pas verrouillé (#877) :
 * les mêmes règles et les mêmes exclusions, les répartitions en attente d'avant étant lues comme validées. L'opération
 * est déjà écrite comme virement ; elle se désigne par l'une ou l'autre de ses lignes. Une ligne verrouillée qui porte
 * une part de tirelire n'a rien à proposer. Rien ne s'écrit (I10).
 */
export function unlockedTransferSplit(ledger: Ledger, operationId: Id, today: ISODate): TransferSplit | undefined {
  const lu = commeDeverrouille(ledger, operationId);
  if (!lu) return undefined;
  const p = proposees(lectureUnie(lu.ledger), today, lu.ligne).find((x) => x.split.operationId === lu.ligne);
  return p && !p.protegee ? p.split : undefined;
}

/** Le grand livre une fois le geste écrit, où les lignes du virement qu'il vient de verrouiller ne le sont pas ; rien quand le geste n'interroge pas : il ne change pas ce virement, ou une ligne déjà verrouillée porte une part de tirelire. */
function gesteLu(ledger: Ledger, geste: Patch, operationId: Id): { ecrit: Ledger; lu: Ledger } | undefined {
  const avant = lectureUnie(ledger);
  const ecrit = applyPatchToLedger(ledger, geste);
  const apres = lectureUnie(ecrit);
  const op = apres.operations.find((o) => o.id === operationId);
  if (!op?.transferAccountId) return undefined;
  const autre = transferPairs(countedOperations(apres.operations)).get(op.id);
  const etaient = avant.operations.filter((o) => o.id === op.id || o.id === autre);
  if (etaient.some((o) => isLocked(o) && portePart(avant, o))) return undefined;
  const meme = (o: Operation) => {
    const next = apres.operations.find((x) => x.id === o.id);
    return isLocked(o) && next?.transferAccountId === o.transferAccountId && next?.transferOperationId === o.transferOperationId;
  };
  if (etaient.every(meme)) return undefined;
  const ouvertes = new Set(etaient.flatMap((o) => (isLocked(o) ? [] : [o.id])));
  return { ecrit, lu: { ...ecrit, operations: ecrit.operations.map((o) => (ouvertes.has(o.id) && isLocked(o) ? { ...o, state: 'reconciled' as const } : o)) } };
}

/**
 * La répartition à montrer avant d'écrire un geste qui fait de l'opération un virement et la verrouille (#877, points 1 à
 * 4) — `confirmTransferAccount`, `designateTransfer` ou `acceptInternalTransfer`, dont `gesture` est ce qu'il écrirait :
 * celle qui se proposerait si le geste ne verrouillait pas. Rien : le geste s'écrit aussitôt. Rien ne s'écrit ici (I10).
 */
export function transferGestureSplit(ledger: Ledger, gesture: Patch, operationId: Id, today: ISODate): TransferSplit | undefined {
  const g = gesteLu(ledger, gesture, operationId);
  return g && unlockedTransferSplit(g.lu, operationId, today);
}

/**
 * Écrire ce geste avec sa répartition, telle quelle ou corrigée (#877, points 5 et 6), en une fois : le résultat du
 * virement écrit sans être verrouillé, puis réparti (`acceptTransferSplit`), avec les mêmes refus ; ce que le geste
 * verrouille l'est. Sur un refus, `split` dit que la répartition se proposait.
 */
export function acceptTransferGesture(ledger: Ledger, gesture: Patch, operationId: Id, today: ISODate, choice: TransferSplitChoice = {}): { ok: true; split: TransferSplit; patch: Patch } | { ok: false; message: string; split?: TransferSplit } {
  const g = gesteLu(ledger, gesture, operationId);
  const lu = g && commeDeverrouille(g.lu, operationId);
  if (!lu) return { ok: false, message: PLUS_PROPOSEE };
  const r = acceptTransferSplit(lu.ledger, lu.ligne, today, choice);
  if (!r.ok) {
    const split = unlockedTransferSplit(g.lu, operationId, today);
    return split ? { ...r, split } : { ok: false, message: PLUS_PROPOSEE };
  }
  const verrouillees = new Map(g.ecrit.operations.flatMap((o) => (isLocked(o) ? [[o.id, o] as const] : [])));
  const changees = new Set(r.patch.operations.map((o) => o.id));
  const reparti = applyPatchToLedger(lu.ledger, r.patch);
  const operations = reparti.operations.map((o) => (isLocked(o) || !verrouillees.has(o.id) ? o : changees.has(o.id) ? { ...o, state: 'locked' as const } : verrouillees.get(o.id)!));
  return { ok: true, split: r.split, patch: difference(ledger, { ...reparti, operations }) };
}

/** Plusieurs opérations écrites comme virements, avec leurs répartitions (#877, points 9 et 10). */
export interface TransferGesturesSplits {
  /** La répartition de chaque opération qui en a une, par l'opération désignée. */
  splits: Map<Id, TransferSplit>;
  /** Ce que les virements et leurs répartitions écrivent, en une fois ; rien quand l'une est refusée. */
  patch: Patch;
  /** Le refus, qui nomme l'opération. */
  refusal?: string;
}

/**
 * Désigner ces opérations comme virements avec ce compte (`designateTransfer`), l'une après l'autre dans l'ordre donné,
 * chacune avec sa répartition, lue une fois les précédentes validées (#877, point 10). `recognized` : ce que rend
 * `recognizedDestinations`. Tout, ou rien avec le refus.
 */
export function designateTransfersWithSplits(ledger: Ledger, operationIds: Id[], accountId: Id, today: ISODate, recognized?: Map<Id, Id>): TransferGesturesSplits {
  const splits = new Map<Id, TransferSplit>();
  let refusal: string | undefined;
  const patch = surLectureUnie(ledger, (l) => {
    // La suite relit le grand livre à chaque geste : sur des copies simples, l'écran n'attend pas (#637).
    const copie: Ledger = { ...l, operations: l.operations.map((o) => ({ ...o })), subOperations: l.subOperations.map((s) => ({ ...s })) };
    const depart = allege(copie, virements(copie, today), { ids: operationIds, compte: accountId });
    let courant = depart;
    for (const operationId of operationIds) {
      const geste = designateTransfer(courant, operationId, accountId, undefined, recognized);
      const r = acceptTransferGesture(courant, geste, operationId, today);
      if (r.split) splits.set(operationId, r.split);
      if (!r.ok && r.split) refusal ??= `${nommerOperation(r.split.operationLabel, r.split.date, r.split.amount)} : ${r.message}`;
      courant = applyPatchToLedger(courant, r.ok ? r.patch : geste);
    }
    return refusal === undefined ? difference(depart, courant) : emptyPatch();
  });
  return { splits, patch, ...(refusal === undefined ? {} : { refusal }) };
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
  const poser = (o: Operation) => appliquer({ ...emptyPatch(), operations: [o] });

  if (!lire(split.operationId).transferAccountId) appliquer(designateTransfer(w, split.operationId, split.accountId));
  const reprise = couvertes.find((o) => o.gesture === 'resumed');
  const gardee = reprise && !ecartees.has(reprise.key) ? reprise : undefined;
  if (reprise?.already && !gardee) {
    const autre = transferPairs(countedOperations(w.operations)).get(split.operationId);
    for (const o of [lire(split.operationId), ...(autre ? [lire(autre)] : [])]) if (resumesSomething(o)) poser(withoutLinks(o));
  }
  if (gardee?.match) {
    const patch = applyMatch(w, gardee.match);
    if (patch.refus) return patch;
    appliquer(patch);
  }
  // La division pose la répartition du virement sur cette ligne, et la retire de l'autre (`editDivision`, #857).
  const op = lire(split.operationId);
  const autreId = transferPairs(countedOperations(w.operations)).get(op.id);
  if (autreId !== undefined && gardee?.match?.operationId === autreId) poser(manualEdit(lire(autreId), {}));
  const avant = siennes(op.id);
  const drafts = [...parts].flatMap(([tirelireId, amount]): SubOperationDraft[] => {
    if (amount === 0) return [];
    // La part que la tirelire avait déjà reste la même ligne, avec sa catégorie (D09).
    const x = avant.find((s) => s.tirelireId === tirelireId && !s.parentId && !avant.some((y) => y.parentId === s.id));
    return [{ ...(x ? { id: x.id, ...(x.categoryId ? { categoryId: x.categoryId } : {}) } : {}), tirelireId, share: { kind: 'fixed', amount: Math.sign(op.amount) * amount } }];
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
