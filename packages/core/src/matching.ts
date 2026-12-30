/**
 * Après import : virements internes, rapprochement de flux prévus, virements vers
 * un compte reconnus par leur libellé, règles de catégorisation, flux attendus non reçus.
 *
 * Toutes les fonctions sont pures : elles reçoivent le grand livre et rendent
 * les lignes à écrire (`Patch`). L'application les enregistre dans le dépôt.
 */
import type { Account, SubOperation, Cents, DistinctPair, Id, ISODate, Ledger, Operation, PlannedFlow } from './model.js';
import { alive, crossedResumptions, hasOpeningBalance, isLocked, needActive, resumedOperationIds, standingOrderTarget, shownLabel } from './model.js';
import { diffDays, addDays, shortDate } from './dates.js';
import { formatCents } from './money.js';
import { validOccurrences } from './version-flux.js';
import { occurrenceDateOf, occurrenceDates, occurrenceDatesById, reprisesDuFlux } from './correspondance.js';
import { transferLabel } from './plan.js';
import { uuidv7, normalizeLabel, partKey } from './ids.js';
import { gardeInconnu } from './protection.js';
import { chainClosures, copiedVentilation, copiesByOperation, copyOf, lectureUnie, releaseCopy, resumeCopy, surLectureUnie, withoutLinks } from './copies.js';
import { applyAutomations, flowAllocation, previewAutomations } from './automations.js';
import { liveSubOperations } from './suboperations.js';
import { transferReader, verrouQuiRenverse } from './repartition-virement.js';
import { distinctPairsBetween } from './importer.js';
import { transferDoubts } from './retours-virement.js';
import { isSeasonal, nearestShare, seasonForecast, seasonOf, seasonRef, seasonalIncome, type SeasonRef, type SeasonalIncome } from './saison.js';
import { gardeParEtat, gardePendantLaLecture } from './lecture-gardee.js';

export interface Patch {
  operations: Operation[];
  subOperations: SubOperation[];
  /** Sous-opérations à retirer, à tous les niveaux (une édition manuelle ou une règle en retire, D27). */
  removedSubOperations?: Id[];
  /** Les paires d'opérations que le geste dit distinctes (#578). */
  distinctPairs?: DistinctPair[];
  /** Les paires qui ne sont plus dites distinctes. */
  removedDistinctPairs?: Id[];
  /**
   * Les gestes qui rapprocheraient une occurrence ou une saisie déjà rapprochée par une autre opération
   * vivante, refusés en le disant (#481, D12, D88) : le patch ne change alors rien pour eux. Absent ou
   * vide quand rien n'est refusé.
   */
  refus?: Refus[];
  /**
   * Les opérations que le geste laisse telles quelles, leur ventilation venant d'une version plus récente (D100) :
   * absent ou vide quand il n'en laisse aucune. Qui écrit le dit (`LedgerStore.laissees`).
   */
  protegees?: Id[];
}

/** Un rapprochement refusé : l'opération qui l'aurait fait, et l'opération qui rapproche déjà ce qu'il visait. */
export interface Refus {
  /** L'opération dont le geste est refusé ; absente quand le geste n'en a pas (corriger une opération prévue). */
  operationId?: Id;
  /** L'opération vivante qui rapproche déjà : sa date, son libellé, son montant. */
  rapprocheuse: { id: Id; date: ISODate; label: string; amount: Cents };
  /** La raison, telle que l'écran l'affiche. */
  message: string;
}

/**
 * Le motif de libellé d'une sélection — un flux, un ordre permanent, un automatisme (D24) — tel qu'il
 * se lit : sans les blancs qui le commencent ou le finissent, qu'une banque ne garde pas (#26, point 5).
 * Un motif fait de blancs seuls ne sélectionne rien de plus qu'aucun motif : `undefined`. Le motif
 * enregistré n'en est pas réécrit (D57, I10) : seule sa lecture les retire.
 */
export function readLabelPattern(pattern: string | undefined): string | undefined {
  const lu = pattern?.trim();
  return lu ? lu : undefined;
}

export function emptyPatch(): Patch {
  return { operations: [], subOperations: [], removedSubOperations: [] };
}

function subOperationsOf(ledger: Ledger, opId: Id): SubOperation[] {
  return liveSubOperations(ledger.subOperations).filter((a) => a.operationId === opId);
}

// ---------------------------------------------------------------------------
// Virements internes entre deux comptes importés : l'appariement (#488)
// ---------------------------------------------------------------------------

/**
 * Une paire possible de virement interne que l'appariement automatique n'a pas formée : un débit et un
 * crédit, à confirmer par l'utilisateur (`acceptInternalTransfer`, #488, point 3).
 */
export interface TransferPairProposal {
  debitId: Id;
  creditId: Id;
}

/**
 * Les destinations que les libellés des ordres et des comptes font reconnaître (`matchTirelireTransfers`).
 * Une désignation ne les change pas : qui en désigne plusieurs à la suite les lit une seule fois (#637).
 */
export function recognizedDestinations(ledger: Ledger): Map<Id, Id> {
  return new Map(matchTirelireTransfers(ledger).operations.map((o) => [o.id, o.transferAccountId!]));
}

/**
 * La destination connue de chaque opération qui en a une (#488, point 1 ; D11) : le compte vers lequel
 * (ou, pour un crédit, depuis lequel) elle est désignée comme virement, à la main ou par une
 * désignation déjà posée (`transferAccountId`) ; pour un débit, le compte que reconnaît le libellé
 * d'un ordre enregistré vers lui, ou « TIRELIRE <COMPTE> » vers un compte sans ordre
 * (`matchTirelireTransfers`). Rien d'autre : ni le nom ni le numéro d'un compte cités dans un libellé,
 * ni un montant égal.
 */
function knownDestinations(ledger: Ledger, reconnues = recognizedDestinations(ledger)): Map<Id, Id> {
  const out = new Map<Id, Id>(reconnues);
  for (const o of alive(ledger.operations)) if (o.transferAccountId) out.set(o.id, o.transferAccountId);
  return out;
}

/** Une opération qui peut être un côté d'un virement interne encore sans autre côté : importée, vivante, sans autre côté, d'un montant non nul. */
function sansAutreCote(o: Operation): boolean {
  return o.origin === 'imported' && !o.transferOperationId && o.amount !== 0;
}

/** Les opérations, par montant : un virement n'apparie que des montants opposés. */
function byAmount(ops: Operation[]): Map<Cents, Operation[]> {
  const out = new Map<Cents, Operation[]>();
  for (const o of ops) out.set(o.amount, [...(out.get(o.amount) ?? []), o]);
  return out;
}

/** Les deux opérations sont-elles les deux côtés possibles d'un même virement : deux comptes, montants opposés, à ± `windowDays` ? */
function cotesOpposes(a: Operation, b: Operation, windowDays: number): boolean {
  return a.id !== b.id && a.accountId !== b.accountId && a.amount === -b.amount && Math.abs(diffDays(a.date, b.date)) <= windowDays;
}

/**
 * Les deux opérations peuvent-elles s'apparier par la destination connue (#488, point 2) ? L'une a pour
 * destination connue le compte de l'autre ; aucune n'a pour destination connue un autre compte que
 * celui de l'autre ; une opération verrouillée n'entre que désignée (D22) : une désignation à la main
 * compte, même verrouillée, mais une opération que l'utilisateur a verrouillée sans la désigner reste
 * comme il l'a laissée.
 */
function parDestination(a: Operation, b: Operation, dest: Map<Id, Id>): boolean {
  const da = dest.get(a.id);
  const db = dest.get(b.id);
  if (da !== b.accountId && db !== a.accountId) return false;
  if ((da !== undefined && da !== b.accountId) || (db !== undefined && db !== a.accountId)) return false;
  if ((isLocked(a) && da === undefined) || (isLocked(b) && db === undefined)) return false;
  return true;
}

/** L'état d'un côté apparié par l'import : *classé*, ou *verrouillé* s'il l'était (D22, D33). */
function pairOf(a: Operation, b: Operation, state?: Operation['state']): Operation[] {
  return [
    { ...a, state: state ?? (isLocked(a) ? 'locked' : 'reconciled'), transferAccountId: b.accountId, transferOperationId: b.id },
    { ...b, state: state ?? (isLocked(b) ? 'locked' : 'reconciled'), transferAccountId: a.accountId, transferOperationId: a.id },
  ];
}

/**
 * Apparie les virements internes dont la destination est connue (#488, point 2 ; D11, D33), sur tout le
 * grand livre : une opération importée sans autre côté, dont la destination est connue
 * (`knownDestinations`), s'apparie à une opération importée du compte désigné, de montant opposé, à
 * ± `windowDays`, quand chacune est, pour l'autre, la plus proche en date et la seule à cette distance.
 * Les paires se forment par tours, chacun sur les opérations que les tours précédents ont laissées : le
 * résultat ne dépend pas de l'ordre des opérations. Les deux côtés deviennent *classés* ; un côté
 * verrouillé le reste ; aucune ventilation ne change. Une opération sans destination connue ne
 * s'apparie jamais ici : un montant égal ne suffit pas, une coïncidence formerait une fausse paire. Les
 * paires possibles que l'appariement ne forme pas se proposent (`proposeInternalTransfers`).
 */
export function pairInternalTransfers(ledger: Ledger, windowDays = 2): Patch {
  return surLectureUnie(ledger, (l) => apparier(l, windowDays));
}

function apparier(ledger: Ledger, windowDays: number): Patch {
  const patch = emptyPatch();
  const dest = knownDestinations(ledger);
  const ops = alive(ledger.operations).filter(sansAutreCote);
  const parMontant = byAmount(ops);
  const paires = pairesLesPlusProches(ops.filter((o) => dest.has(o.id)), (a) => (parMontant.get(-a.amount) ?? []).filter((b) => cotesOpposes(a, b, windowDays) && parDestination(a, b, dest)));
  for (const [d, c] of paires) patch.operations.push(...pairOf(d, c));
  return patch;
}

/**
 * Les deux côtés de chaque virement interne que désigne un relevé (#487, point 8), chacun un virement vers
 * le compte de l'autre et sans autre côté : appariés selon la même proximité que l'import, et verrouillés.
 */
export function pairDesignatedTransfers(operations: Operation[], windowDays = 2): Operation[] {
  const ops = operations.filter(sansAutreCote);
  const parMontant = byAmount(ops);
  const reciproque = (a: Operation, b: Operation) => a.transferAccountId === b.accountId && b.transferAccountId === a.accountId;
  return pairesLesPlusProches(ops, (a) => (parMontant.get(-a.amount) ?? []).filter((b) => cotesOpposes(a, b, windowDays) && reciproque(a, b))).flatMap(([d, c]) => pairOf(d, c, 'locked'));
}

/**
 * Les paires, le débit d'abord, que forment ces opérations avec leurs candidats : deux opérations vont
 * ensemble quand chacune est, pour l'autre, la plus proche en date et la seule à cette distance, par
 * tours, chacun sur les opérations que les tours précédents ont laissées (#488).
 */
function pairesLesPlusProches(ops: Operation[], candidats: (a: Operation) => Operation[]): Array<[Operation, Operation]> {
  const paires: Array<[Operation, Operation]> = [];
  const voisins = new Map<Id, Array<{ o: Operation; gap: number }>>();
  for (const a of ops) {
    for (const b of candidats(a)) {
      const gap = Math.abs(diffDays(a.date, b.date));
      for (const [x, y] of [[a, b], [b, a]] as const) {
        const vs = voisins.get(x.id) ?? [];
        if (!vs.some((v) => v.o.id === y.id)) vs.push({ o: y, gap });
        voisins.set(x.id, vs);
      }
    }
  }
  const pris = new Set<Id>();
  /** Le voisin libre le plus proche en date, s'il est seul à cette distance. */
  const plusProche = (id: Id): Operation | undefined => {
    const libres = (voisins.get(id) ?? []).filter((v) => !pris.has(v.o.id));
    const min = Math.min(...libres.map((v) => v.gap));
    const aMin = libres.filter((v) => v.gap === min);
    return aMin.length === 1 ? aMin[0]!.o : undefined;
  };
  for (;;) {
    const tour: Array<[Operation, Operation]> = [];
    for (const a of ops) {
      if (pris.has(a.id)) continue;
      const b = plusProche(a.id);
      if (!b || plusProche(b.id)?.id !== a.id) continue;
      if (tour.some(([x, y]) => x.id === b.id || y.id === b.id)) continue;
      tour.push(a.amount < 0 ? [a, b] : [b, a]);
    }
    if (!tour.length) break;
    for (const [d, c] of tour) {
      pris.add(d.id);
      pris.add(c.id);
      paires.push([d, c]);
    }
  }
  return paires;
}

/**
 * Les paires possibles de virement interne que l'appariement automatique n'a pas formées, à confirmer
 * (#488, point 3) : un débit et un crédit importés de deux comptes différents, de montants opposés, à
 * ± `windowDays`, ni l'un ni l'autre apparié, et soit tous deux non verrouillés et sans destination
 * connue, soit l'un à destination connue que l'appariement n'a pu départager — limité alors aux
 * opérations du compte désigné (`parDestination`). Une opération à plusieurs candidats en a autant de
 * propositions. Rien ne s'écrit (I10) : ne pas apparier laisse la proposition, sans rien enregistrer.
 * Dans l'ordre de la liste d'Opérations, par le débit, puis par le crédit.
 */
export function proposeInternalTransfers(ledger: Ledger, windowDays = 2): TransferPairProposal[] {
  ledger = lectureUnie(ledger);
  const dest = knownDestinations(ledger);
  const ops = alive(ledger.operations).filter(sansAutreCote);
  const parMontant = byAmount(ops);
  const out: Array<{ d: Operation; c: Operation }> = [];
  for (const d of ops) {
    if (d.amount > 0) continue;
    for (const c of parMontant.get(-d.amount) ?? []) {
      if (!cotesOpposes(d, c, windowDays)) continue;
      const libres = !dest.has(d.id) && !dest.has(c.id) && !isLocked(d) && !isLocked(c);
      if (libres || parDestination(d, c, dest)) out.push({ d, c });
    }
  }
  const parDate = (a: Operation, b: Operation) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id.localeCompare(b.id));
  return out.sort((x, y) => parDate(x.d, y.d) || parDate(x.c, y.c)).map(({ d, c }) => ({ debitId: d.id, creditId: c.id }));
}

/**
 * L'utilisateur apparie une paire proposée (#488, point 3) : les deux côtés se lient et se
 * verrouillent (D22), sans que leur ventilation change. Rien si la paire n'est plus proposée.
 */
export function acceptInternalTransfer(ledger: Ledger, p: TransferPairProposal, windowDays = 2): Patch {
  return surLectureUnie(ledger, (l) => accepterPaire(l, p, windowDays));
}

function accepterPaire(ledger: Ledger, p: TransferPairProposal, windowDays: number): Patch {
  const patch = emptyPatch();
  if (!proposeInternalTransfers(ledger, windowDays).some((x) => x.debitId === p.debitId && x.creditId === p.creditId)) return patch;
  const ops = new Map(alive(ledger.operations).map((o) => [o.id, o]));
  patch.operations.push(...pairOf(ops.get(p.debitId)!, ops.get(p.creditId)!, 'locked'));
  return patch;
}

/**
 * Défaire l'appariement de l'opération `operationId` (#488, point 5) : elle ne désigne plus d'autre
 * côté, et l'autre côté — celui qu'elle désigne, et toute opération qui la désigne — ne désigne plus
 * ni elle ni son compte, en gardant son état et sa ventilation. Ce que l'opération elle-même devient
 * d'autre (sa désignation, son état) est au geste qui la défait. Aucun côté ne reste à désigner comme
 * son autre côté une opération qui ne le désigne pas.
 */
export function unpairTransfer(ledger: Ledger, operationId: Id): Patch {
  return surLectureUnie(ledger, (l) => desapparier(l, operationId));
}

function desapparier(ledger: Ledger, operationId: Id): Patch {
  const patch = emptyPatch();
  const op = alive(ledger.operations).find((o) => o.id === operationId);
  if (!op) return patch;
  const autres = alive(ledger.operations).filter((o) => o.id !== op.id && (o.id === op.transferOperationId || o.transferOperationId === op.id));
  if (!op.transferOperationId && !autres.length) return patch;
  const next: Operation = { ...op };
  delete next.transferOperationId;
  patch.operations.push(next);
  for (const o of autres) {
    const libre: Operation = { ...o };
    delete libre.transferAccountId;
    delete libre.transferOperationId;
    patch.operations.push(libre);
  }
  return patch;
}

/**
 * L'utilisateur désigne l'opération comme virement vers (ou, pour un crédit, depuis) le compte
 * `accountId` (#488, point 4 ; D22) : elle se verrouille ; appariée à un autre compte, son appariement
 * se défait des deux côtés (`unpairTransfer`). Quand l'autre côté est importé et seul candidat — une
 * opération du compte désigné, sans autre côté, de montant opposé, à ± `windowDays`, qui peut
 * s'apparier par cette destination (`parDestination`) —, elle s'apparie à lui, les deux côtés
 * verrouillés. À plusieurs candidats, elle est désignée sans être appariée, et les candidats se
 * proposent ; sans candidat, elle est désignée seule, et l'import qui apporte l'autre côté l'apparie.
 */
export function designateTransfer(ledger: Ledger, operationId: Id, accountId: Id, windowDays = 2, reconnues?: Map<Id, Id>): Patch {
  return surLectureUnie(ledger, (l) => designer(l, operationId, accountId, windowDays, reconnues));
}

function designer(ledger: Ledger, operationId: Id, accountId: Id, windowDays: number, reconnues?: Map<Id, Id>): Patch {
  const op = alive(ledger.operations).find((o) => o.id === operationId);
  if (!op || accountId === op.accountId) return emptyPatch();
  if (op.transferOperationId && op.transferAccountId === accountId) {
    // Désigner le même compte ne tranche pas entre deux répartitions (#857, point 12).
    const verrouillee: Operation = { ...op, state: 'locked' };
    const t = isLocked(op) ? undefined : transferReader(ledger).read(op.id);
    const renverse = t && verrouQuiRenverse({ ...t.side, operation: verrouillee }, t.other, new Set([op.id]));
    return { ...emptyPatch(), operations: renverse ? [] : [verrouillee] };
  }
  const defait = unpairTransfer(ledger, op.id);
  const apres = applyPatchToLedger(ledger, defait);
  const next: Operation = { ...op, state: 'locked', transferAccountId: accountId };
  delete next.transferOperationId;
  const avec = applyPatchToLedger(apres, { ...emptyPatch(), operations: [next] });
  const patch: Patch = { ...emptyPatch(), operations: defait.operations.filter((o) => o.id !== op.id) };
  const dest = knownDestinations(avec, reconnues);
  const candidats =
    op.origin === 'imported'
      ? alive(avec.operations).filter((o) => o.accountId === accountId && sansAutreCote(o) && cotesOpposes(next, o, windowDays) && parDestination(next, o, dest))
      : [];
  if (candidats.length === 1) patch.operations.push(...pairOf(next, candidats[0]!, 'locked'));
  else patch.operations.push(next);
  return patch;
}

// ---------------------------------------------------------------------------
// Virements vers un compte, reconnus par le libellé de leur ordre ou « TIRELIRE <COMPTE> » (D11, D21)
// ---------------------------------------------------------------------------

/**
 * Une opération importée qui ne reprend rien, non verrouillée et pas encore reconnue comme virement,
 * est un virement interne vers un compte d'accueil (D11) :
 * - quand le motif de libellé d'un ordre enregistré vers ce compte (D57, D60) la reconnaît, comme la
 *   sélection de l'ordre le ferait (D12, D24), que l'ordre soit en cours, terminé ou à venir à sa date :
 *   seulement un débit du compte d'où part l'ordre, le compte principal (D24, D57) ;
 * - vers un compte sans ordre enregistré, quand elle contient le libellé tiré de son nom actuel
 *   (`transferLabel`). Celui d'un compte qui a un ordre ne reconnaît rien : renommer le compte ne
 *   change pas ce qui est reconnu (domaine plan et flux, hypothèse 3).
 * Entre plusieurs comptes, le libellé d'un ordre l'emporte sur un libellé tiré d'un nom. Le compte seul
 * dont un ordre reconnaît le libellé, exactement ou souplement (`labelRecognizer`), en est la
 * destination ; quand les ordres de plusieurs comptes le reconnaissent et que l'une de ces
 * reconnaissances au moins est souple, aucun compte : dans le doute, la paire se propose (#488,
 * point 8) ; quand elles sont toutes exactes, le plus long, et, à égalité, aucun compte, comme entre
 * libellés tirés d'un nom. Elle n'est pas ventilée d'office :
 * son montant y reste non affecté (D21 ; domaine rapprochement et bilan, hypothèse 1). Quand un ordre
 * vers ce compte la reprend (D12), c'est lui qui la ventile par son action (`applyMatch`), qu'il passe
 * avant ou après cette reconnaissance : elle ne pose aucune sous-opération.
 */
export function matchTirelireTransfers(ledger: Ledger): Patch {
  return surLectureUnie(ledger, (l) => reconnaitreVirements(l));
}

function reconnaitreVirements(ledger: Ledger): Patch {
  const patch = emptyPatch();
  const parOp = new Map(alive(ledger.operations).map((o) => [o.id, o]));
  for (const [id, hit] of transferRecognitions(ledger)) {
    if (hit === undefined) continue;
    patch.operations.push({ ...parOp.get(id)!, state: 'reconciled', transferAccountId: hit });
  }
  return patch;
}

/**
 * Ce que les libellés des ordres et des comptes reconnaissent (`matchTirelireTransfers`), pour chaque
 * opération qu'ils reconnaissent : le compte qui en est la destination, ou `undefined` quand plusieurs
 * le sont sans que rien les départage (#488, point 8). Une opération absente n'est reconnue par aucun.
 */
function transferRecognitions(ledger: Ledger): Map<Id, Id | undefined> {
  const out = new Map<Id, Id | undefined>();
  const principal = alive(ledger.accounts).find((a) => a.kind === 'principal');
  const ordres = new Map<Id, Array<{ length: number; reconnait: (op: Operation) => LabelRecognition }>>();
  for (const f of alive(ledger.plannedFlows)) {
    const vers = principal ? standingOrderTarget(f, principal.id) : undefined;
    if (vers === undefined) continue;
    const motif = readLabelPattern(f.labelPattern);
    ordres.set(vers, [...(ordres.get(vers) ?? []), ...(motif ? [{ length: motif.length, reconnait: labelRecognizer(motif) }] : [])]);
  }
  const accounts = alive(ledger.accounts).map((a) => ({
    a,
    patterns: ordres.get(a.id),
    name: transferLabel(a.name).replace(/^TIRELIRE ?/, ''),
  }));
  for (const op of alive(ledger.operations)) {
    if (op.origin !== 'imported') continue;
    if (isLocked(op) || op.transferAccountId || resumesSomething(op)) continue;
    const parOrdre: Array<{ id: Id; length: number; exacte: boolean }> = [];
    const parNom: Array<{ id: Id; length: number }> = [];
    const dansLeSensDeLOrdre = !!principal && op.accountId === principal.id && op.amount < 0;
    for (const { a, patterns, name } of accounts) {
      if (a.id === op.accountId) continue;
      if (patterns) {
        if (!dansLeSensDeLOrdre) continue;
        const lus = patterns.map((p) => ({ length: p.length, comment: p.reconnait(op) }));
        const exactes = lus.filter((p) => p.comment === 'exact');
        if (exactes.length) parOrdre.push({ id: a.id, length: Math.max(...exactes.map((p) => p.length)), exacte: true });
        else if (lus.some((p) => p.comment === 'souple')) parOrdre.push({ id: a.id, length: 0, exacte: false });
      } else if (name.length > 0 && /TIRELIRE/.test(op.normalizedLabel) && op.normalizedLabel.includes(name)) parNom.push({ id: a.id, length: name.length });
    }
    if (!parOrdre.length && !parNom.length) continue;
    // Un seul compte : le sien ; plusieurs, dont l'un souplement : aucun ; tous exactement : le plus long (#488, point 8).
    const hit = parOrdre.length === 1 ? parOrdre[0]!.id : parOrdre.length ? (parOrdre.every((h) => h.exacte) ? longestAlone(parOrdre) : undefined) : longestAlone(parNom);
    out.set(op.id, hit);
  }
  return out;
}

/** Le compte au libellé le plus long, s'il est seul à cette longueur. */
function longestAlone(hits: Array<{ id: Id; length: number }>): Id | undefined {
  const max = Math.max(-1, ...hits.map((h) => h.length));
  const best = hits.filter((h) => h.length === max);
  return best.length === 1 ? best[0]!.id : undefined;
}

// ---------------------------------------------------------------------------
// La reprise (D88) : rapprochement de flux (D12, D22, D24) et reprise d'une saisie
// ---------------------------------------------------------------------------

/** Clé d'une occurrence d'un flux : une opération prévue se désigne par son flux et sa date (D88). */
export function occurrenceKey(flowId: Id, date: ISODate): string {
  return `${flowId}|${date}`;
}

/** L'opération reprend-elle une autre opération, prévue ou saisie (D88) ? */
export function resumesSomething(op: Operation): boolean {
  return !!op.plannedFlowId || !!op.resumedOperationId;
}

const parId = (a: Operation, b: Operation) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Pour chaque occurrence reprise, les opérations vivantes qui la reprennent, rangées par identifiant : une
 * occurrence n'est reprise qu'une fois (D12), mais après une fusion deux instances ont pu en reprendre
 * chacune la leur (I8) ; le rangement fait que rien ne dépend de l'ordre des lignes (#481, point 4).
 * L'occurrence se lit au rythme d'aujourd'hui, même s'il a changé depuis la reprise (`occurrenceDates`, #681).
 */
function occurrenceTakers(ledger: Ledger): Map<string, Operation[]> {
  const out = new Map<string, Operation[]>();
  const dates = occurrenceDatesById(ledger);
  for (const o of ledger.operations.filter((x) => !x.deletedAt && x.plannedFlowId && x.plannedDate).sort(parId)) {
    const key = occurrenceKey(o.plannedFlowId!, dates.get(o.id)!);
    out.set(key, [...(out.get(key) ?? []), o]);
  }
  return out;
}

/** Pour chaque saisie reprise, les opérations vivantes qui la reprennent, rangées par identifiant. */
function entryResumers(ledger: Ledger): Map<Id, Operation[]> {
  const out = new Map<Id, Operation[]>();
  for (const o of ledger.operations.filter((x) => !x.deletedAt && x.resumedOperationId).sort(parId)) out.set(o.resumedOperationId!, [...(out.get(o.resumedOperationId!) ?? []), o]);
  return out;
}

/** Ce qui dit si une occurrence est libre (`freeOccurrence`), lu une fois sur le grand livre. */
export interface OccurrenceIndex {
  /** Pour chaque occurrence reprise, les opérations qui la reprennent, par identifiant : une seule, hors d'un double rapprochement. */
  takers: Map<string, Operation[]>;
  /** Pour chaque saisie reprise, les opérations qui la reprennent, par identifiant. */
  resumers: Map<Id, Operation[]>;
  /** Les opérations reprises par une opération vivante. */
  resumed: Set<Id>;
}

export function occurrenceIndex(ledger: Ledger): OccurrenceIndex {
  ledger = lectureUnie(ledger);
  return { takers: occurrenceTakers(ledger), resumers: entryResumers(ledger), resumed: resumedOperationIds(ledger.operations) };
}

/**
 * L'occurrence d'un flux à cette date est-elle libre (D12, D88) ? Aucune opération bancaire ne la
 * reprend, ni aucune saisie qu'une autre opération reprend : une occurrence n'est reprise qu'une fois.
 * Libre, elle se rend avec la saisie qui la corrige ou la masque, s'il y en a une : c'est cette saisie
 * qu'une opération bancaire reprendrait (D88). Non libre : `undefined`. Deux reprises à la fois (un
 * double rapprochement, #481) : non libre, quel que soit l'ordre des lignes.
 */
export function freeOccurrence(index: OccurrenceIndex, flowId: Id, date: ISODate): { entry?: Operation } | undefined {
  const takers = index.takers.get(occurrenceKey(flowId, date));
  if (!takers?.length) return {};
  const taker = takers[0]!;
  if (takers.length > 1 || taker.origin !== 'manual' || index.resumed.has(taker.id)) return undefined;
  return { entry: taker };
}

/**
 * Les opérations vivantes, hors `except`, qui rapprochent déjà ce qu'une opération rapprocherait (#481,
 * point 1), rangées par identifiant : l'occurrence que désignent son flux et sa date — par l'opération
 * qui la réalise, ou par la saisie qui la corrige ou la masque, remplacée alors par l'opération qui la
 * reprend —, ou la saisie `entryId`, qu'une autre opération reprend. La saisie que l'opération reprendrait
 * pour cette occurrence ne la rapproche pas contre elle.
 */
function rapprocheusesDeja(index: OccurrenceIndex, key: string, entryId: Id | undefined, except: Id | undefined): Operation[] {
  const out = new Map<Id, Operation>();
  const add = (o: Operation) => {
    if (o.id !== except) out.set(o.id, o);
  };
  for (const t of index.takers.get(key) ?? []) {
    if (t.id === except || t.id === entryId) continue;
    const reprises = index.resumers.get(t.id) ?? [];
    if (reprises.length) reprises.forEach(add);
    else add(t);
  }
  if (entryId) (index.resumers.get(entryId) ?? []).forEach(add);
  return [...out.values()].sort(parId);
}

const montantDit = (o: Operation) => formatCents(o.amount, { symbol: true });

/** Le refus d'un geste (#481, point 1) : ce qu'il visait, et l'opération qui le rapproche déjà (date, libellé, montant). */
function refuser(operationId: Id | undefined, quoi: string, par: Operation): Refus {
  return {
    ...(operationId ? { operationId } : {}),
    rapprocheuse: { id: par.id, date: par.date, label: shownLabel(par), amount: par.amount },
    message: `${quoi} est déjà rapprochée par l’opération du ${shortDate(par.date)} « ${shownLabel(par)} » (${montantDit(par)}).`,
  };
}

/** Un patch qui ne change rien et dit ce qu'il refuse (#481, point 1). */
export function refusPatch(...refus: Refus[]): Patch {
  return { ...emptyPatch(), refus };
}

/** « l'occurrence … du … » et « la saisie … » : ce qu'un refus dit avoir été visé. */
function occurrenceDit(ledger: Ledger, flowId: Id, date: ISODate): string {
  return `l’occurrence « ${ledger.plannedFlows.find((f) => f.id === flowId)?.name ?? '?'} » du ${shortDate(date)}`;
}
function saisieDit(ledger: Ledger, entryId: Id): string {
  const e = ledger.operations.find((o) => o.id === entryId);
  return e ? `la saisie « ${e.label} » du ${shortDate(e.date)}` : 'la saisie';
}

/**
 * Le refus du geste par lequel `op` rapprocherait l'occurrence du flux `flowId` à `date` (par la saisie
 * `entryId` qui la corrige, s'il y en a une) — ou la saisie `entryId` seule —, quand une autre opération
 * vivante la rapproche déjà (#481, point 1) ; sinon `undefined`.
 */
export function refusDeRapprochement(ledger: Ledger, op: Operation | undefined, target: { flowId?: Id; date?: ISODate; entryId?: Id }, index: OccurrenceIndex = occurrenceIndex(ledger)): Refus | undefined {
  const key = target.flowId && target.date ? occurrenceKey(target.flowId, target.date) : '';
  const par = rapprocheusesDeja(index, key, target.entryId, op?.id)[0];
  if (!par) return undefined;
  const quoi = target.flowId && target.date ? occurrenceDit(ledger, target.flowId, target.date) : saisieDit(ledger, target.entryId!);
  return refuser(op?.id, quoi, par);
}

export interface MatchProposal {
  operationId: Id;
  flowId: Id;
  /** Date de l'occurrence reconnue : avec le flux, elle désigne l'opération prévue reprise (D88). */
  expectedDate: ISODate;
  expectedAmount: Cents;
  /**
   * La saisie qui corrige ou masque déjà cette occurrence : c'est elle que l'opération reprend, et non
   * l'occurrence (D88).
   */
  resumedOperationId?: Id;
  /** 0-1 */
  score: number;
  /** Assez sûr pour être appliqué sans confirmation (D12). */
  auto: boolean;
  reasons: string[];
  /** La saison qu'elle réaliserait, avec d'autres (#626) : `expectedDate` en est alors la part la plus proche. */
  season?: SeasonRef;
}

/**
 * Le montant `amount` est-il dans la tolérance du flux (D12, D24) ? Du signe du flux, à l'écart permis
 * près : le plus grand de sa tolérance absolue et de sa tolérance en pourcentage — 30 % pour un flux
 * variable qui n'en dit pas. Une seule lecture de la sélection d'un flux, pour le rapprochement
 * (`proposeMatches`) comme pour les occurrences que l'historique propose (#456).
 */
export function amountWithinTolerance(flow: Pick<PlannedFlow, 'amount' | 'amountTolerance' | 'variable'>, amount: Cents): { ok: boolean; ratio: number; exact: boolean } {
  const expected = flow.amount;
  if (Math.sign(expected) !== Math.sign(amount)) return { ok: false, ratio: 0, exact: false };
  const diff = Math.abs(Math.abs(amount) - Math.abs(expected));
  const tolAbs = flow.amountTolerance?.abs ?? 0;
  const tolPct = flow.amountTolerance?.pct ?? (flow.variable ? 30 : 0);
  const allowed = Math.max(tolAbs, (Math.abs(expected) * tolPct) / 100);
  const ratio = expected === 0 ? 0 : 1 - Math.min(1, diff / Math.max(1, Math.abs(expected)));
  return { ok: diff <= allowed + 0.5, ratio, exact: diff === 0 };
}

/**
 * Une note de rapprochement élevée (`proposeMatches`, #488, point 8) : entre plusieurs flux qui retiennent
 * une opération, ou entre plusieurs opérations qui se disputent une occurrence, une autre note au moins
 * aussi haute, et proche de la meilleure, empêche le mieux noté de reprendre d'office (`seDistingue`).
 */
export const MATCH_SCORE_HIGH = 0.7;

/** L'écart de note au plus qui rend deux notes proches (`MATCH_SCORE_HIGH`, `seDistingue`). */
export const MATCH_SCORE_CLOSE = 0.1;

/** Deux notes égales, aux arrondis près (0,80 − 0,70). */
const noteEgale = (a: number, b: number) => Math.abs(a - b) <= 1e-9;

/**
 * Le mieux noté d'une liste, et s'il se distingue (#488, point 8) : aucun autre n'a la même note, ni une
 * note à la fois élevée, d'au moins `MATCH_SCORE_HIGH`, et proche de la sienne, à `MATCH_SCORE_CLOSE` près
 * au plus, bornes comprises. Une seule règle, dans les deux sens (principe 13) : entre les flux qui
 * retiennent une opération, et entre les opérations qui se disputent une occurrence. À égalité au plus
 * haut, même sous `MATCH_SCORE_HIGH`, aucun n'est « le mieux noté » : on ne peut pas déterminer qu'un seul
 * correspond vraiment (porteur, 16/10). Une dispute dont le mieux noté n'a pas de libellé reconnu — son
 * flux n'a pas de motif — n'a aucun candidat qui se distingue, quelles que soient les notes des autres :
 * les seuils ne départagent que celles dont le mieux noté a un libellé reconnu ; un candidat seul n'est
 * pas une dispute (#539, point 1 ; porteur, 20/12 : « le doute sur un rapprochement ne doit être levé que
 * par une action de l'utilisateur »).
 */
function seDistingue<T extends { score: number }>(notes: T[], libelleReconnu: (t: T) => boolean = () => true): { meilleur: T | undefined; distingue: boolean } {
  const meilleur = notes.reduce<T | undefined>((m, r) => (!m || r.score > m.score ? r : m), undefined);
  if (!meilleur) return { meilleur, distingue: false };
  // Sans libellé reconnu, le mieux noté d'une dispute ne se distingue pas, quelles que soient les notes (#539, point 1).
  if (notes.length > 1 && !libelleReconnu(meilleur)) return { meilleur, distingue: false };
  const eleve = (n: number) => n >= MATCH_SCORE_HIGH || noteEgale(n, MATCH_SCORE_HIGH);
  const proche = (n: number) => meilleur.score - n <= MATCH_SCORE_CLOSE || noteEgale(meilleur.score - n, MATCH_SCORE_CLOSE);
  const rival = (r: T) => r !== meilleur && (noteEgale(r.score, meilleur.score) || (eleve(r.score) && proche(r.score)));
  return { meilleur, distingue: !notes.some(rival) };
}

/** Le score minimal de la reconnaissance souple d'un motif littéral (`labelScore`, #488, point 8). */
export const LABEL_SCORE_MIN = 0.8;

/** Les mots d'un libellé, sans casse ni accents : la ponctuation et les blancs les séparent. */
function labelWords(s: string): string[] {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
}

/** Les mots des derniers libellés lus : une opération se lit contre beaucoup de motifs à la suite, et ses mots ne se découpent qu'une fois. */
const motsLus = new Map<string, string[]>();
function motsDuTexte(texte: string): string[] {
  let mots = motsLus.get(texte);
  if (!mots) {
    if (motsLus.size >= 64) motsLus.clear();
    motsLus.set(texte, (mots = labelWords(texte)));
  }
  return mots;
}

/**
 * La part des mots du motif que le texte contient, dans l'ordre, entre 0 et 1 (#488, point 8) : casse,
 * accents, ponctuation et blancs ignorés ; un préfixe ou un suffixe ajouté par la source ignoré ; au
 * plus deux mots insérés entre deux mots du motif. Un mot du texte qui commence par celui du motif le
 * reconnaît (« BOURSO » dans « BOURSORAMA ») ; le dernier mot du texte, tronqué par la source à trois
 * caractères au moins, reconnaît aussi le mot du motif qu'il commence. Ce que la reconnaissance en
 * tolère est `labelCutScore`.
 */
export function labelScore(motif: string, texte: string): number {
  const m = labelWords(motif);
  const t = labelWords(texte);
  if (!m.length) return 0;
  let best = 0;
  for (let start = 0; start < t.length && best < 1; start++) {
    let i = start;
    let n = 0;
    for (const mot of m) {
      const k = t.slice(i, i + 3).findIndex((w, j) => wordRecognizes(mot, t, i + j));
      if (k < 0) continue;
      n++;
      i += k + 1;
    }
    best = Math.max(best, n / m.length);
  }
  return best;
}

/** Le mot `t[ti]` reconnaît-il le mot du motif `mot` : il le commence, ou, dernier du texte, il en est la coupure à trois caractères au moins. */
function wordRecognizes(mot: string, t: string[], ti: number): boolean {
  const w = t[ti]!;
  return w.startsWith(mot) || (ti === t.length - 1 && w.length >= 3 && mot.startsWith(w));
}

/**
 * Le score de `labelScore` limité à la fin coupée (porteur, 16/10 ; #488, point 8) : 1 quand tous les
 * mots du motif sont reconnus ; sinon, la part des premiers mots du motif reconnus quand le texte
 * s'arrête au dernier d'entre eux — aucun mot du texte ne le suit —, les mots du motif qui le suivent
 * étant les seuls absents ; 0 autrement. Un mot remplacé par un autre (« … THOMAS » contre « … LEA »),
 * ou absent au début ou au milieu, n'est pas une coupure.
 */
export function labelCutScore(motif: string, texte: string): number {
  return cutScore(labelWords(motif), motsDuTexte(texte));
}

/** `labelCutScore`, sur les mots déjà découpés du motif et du texte. */
function cutScore(m: string[], t: string[]): number {
  if (!m.length) return 0;
  const memo = new Map<number, number>();
  // Le meilleur score quand les `mi` premiers mots du motif sont reconnus, et que le suivant se cherche
  // à partir du mot `ti` du texte, au plus deux mots plus loin.
  const suite = (mi: number, ti: number): number => {
    if (mi === m.length) return 1;
    const cle = mi * (t.length + 1) + ti;
    const connu = memo.get(cle);
    if (connu !== undefined) return connu;
    let best = ti === t.length ? mi / m.length : 0;
    for (let k = 0; k < 3 && ti + k < t.length && best < 1; k++) if (wordRecognizes(m[mi]!, t, ti + k)) best = Math.max(best, suite(mi + 1, ti + k + 1));
    memo.set(cle, best);
    return best;
  };
  let best = 0;
  for (let start = 0; start < t.length && best < 1; start++) if (wordRecognizes(m[0]!, t, start)) best = Math.max(best, suite(1, start + 1));
  return best;
}

/** Les parties d'un motif littéral, écrit « texte » ou « texte.*texte » ; `undefined` pour toute autre expression régulière. */
function literalParts(motif: string): string[] | undefined {
  const parts = motif
    .split(/\.[*+]/)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length && parts.every((p) => !/[\\^$|?*+()[\]{}]/.test(p)) ? parts : undefined;
}

/**
 * Comment un motif de libellé reconnaît une opération (#488, point 8) : `exact`, quand la lecture d'avant
 * la donnait — l'expression régulière du motif, sur le libellé, le libellé normalisé ou le libellé
 * complet ; `souple`, quand seul le score la donne, un score de 1 compris (« LEA », dernier mot du
 * libellé, reconnaît ainsi un motif qui a « LEANE ») ; `undefined`, pas du tout.
 */
export type LabelRecognition = 'exact' | 'souple' | undefined;

/**
 * La reconnaissance d'un motif de libellé, compilée une fois pour être lue sur beaucoup d'opérations
 * (#456, point 12) : le libellé, le libellé normalisé ou le libellé complet. Un motif illisible ne
 * reconnaît rien. Une seule lecture du motif d'une sélection de flux (D24), pour `proposeMatches`, pour
 * les ordres (`matchTirelireTransfers`, donc la destination connue) et pour les occurrences que
 * l'historique propose. Un motif littéral, « texte » ou « texte.*texte », reconnaît aussi l'opération
 * quand chacune de ses parties a un score d'au moins `LABEL_SCORE_MIN` sur le libellé ou le libellé
 * complet, les mots absents n'étant tolérés qu'à la fin coupée (`labelCutScore` ; #488, point 8) ; une
 * autre expression régulière garde sa seule lecture. La reconnaissance dit si elle est exacte ou souple :
 * entre les ordres de plusieurs comptes, une seule souple suffit à ce qu'aucun n'en soit la destination
 * (`matchTirelireTransfers`) ; entre les flux qui retiennent une opération, seule la note décide
 * (`proposeMatches`), où un libellé reconnu compte de même, exactement ou souplement.
 */
export function labelRecognizer(motif: string): (op: Operation) => LabelRecognition {
  let re: RegExp;
  try {
    re = new RegExp(motif, 'i');
  } catch {
    return () => undefined;
  }
  const parts = literalParts(motif)?.map(labelWords);
  const lire = (op: Operation): LabelRecognition => {
    if (re.test(op.label) || re.test(op.normalizedLabel) || re.test(op.details ?? '')) return 'exact';
    if (!parts) return undefined;
    // Chaque partie, sur le libellé ou le libellé complet, sa fin seule pouvant manquer ; la plus faible décide.
    const score = Math.min(...parts.map((p) => Math.max(cutScore(p, motsDuTexte(op.label)), op.details ? cutScore(p, motsDuTexte(op.details)) : 0)));
    return score >= LABEL_SCORE_MIN ? 'souple' : undefined;
  };
  return (op) => {
    const lues = reconnaissancesDe(op);
    if (!lues.has(motif)) lues.set(motif, lire(op));
    return lues.get(motif);
  };
}

/** Ce que les motifs déjà lus reconnaissent d'une opération, tant que ses libellés sont les mêmes : une répartition relit les mêmes à chaque virement (#823, point 15). */
const reconnaissances = new WeakMap<Operation, { label: string; normalizedLabel: string; details: string | undefined; lues: Map<string, LabelRecognition> }>();
function reconnaissancesDe(op: Operation): Map<string, LabelRecognition> {
  const vu = reconnaissances.get(op);
  if (vu && vu.label === op.label && vu.normalizedLabel === op.normalizedLabel && vu.details === op.details && vu.lues.size < 256) return vu.lues;
  const lues = new Map<string, LabelRecognition>();
  reconnaissances.set(op, { label: op.label, normalizedLabel: op.normalizedLabel, details: op.details, lues });
  return lues;
}

/**
 * Deux libellés de relevé se reconnaissent-ils (#577, point 3) : l'un, lu comme un motif littéral, reconnaît
 * l'autre, exactement ou souplement (D11, `cutScore`), sur le libellé ou le libellé complet de chacun.
 */
export function labelsRecognized(a: Pick<Operation, 'label' | 'details'>, b: Pick<Operation, 'label' | 'details'>): boolean {
  const textes = (o: Pick<Operation, 'label' | 'details'>) => [o.label, o.details].flatMap((t) => (t && labelWords(t).length ? [t.trim()] : []));
  const reconnait = (motif: string, texte: string) => texte.toLowerCase().includes(motif.toLowerCase()) || labelCutScore(motif, texte) >= LABEL_SCORE_MIN;
  return textes(a).some((x) => textes(b).some((y) => reconnait(x, y) || reconnait(y, x)));
}

/** Le motif de libellé reconnaît-il l'opération, exactement ou souplement (`labelRecognizer`) ? */
export function labelMatcher(motif: string): (op: Operation) => boolean {
  const reconnait = labelRecognizer(motif);
  return (op) => reconnait(op) !== undefined;
}

/**
 * La sélection des flux, la seule (D24), sur les opérations bancaires sans reprise, non verrouillées,
 * datées entre `from` et `to` : le compte du flux, son motif de libellé s'il en a un, sa tolérance de
 * montant et la fenêtre de ses occurrences (D12). Ce qu'elle ne reconnaît pas, le flux ne le reprend
 * ni ne le classe.
 *
 * C'est l'occurrence qui est dans la validité du flux, pas la date du paiement (#676) : un flux borné retient une
 * opération datée avant son début ou après sa fin, dans la fenêtre d'une de ses occurrences, et rien pour une date
 * hors de sa validité.
 *
 * Automatique selon D12 amendée (#501) — flux non variable, montant exact ou dans la tolérance, date dans
 * la fenêtre, libellé reconnu par le motif du flux, exactement ou souplement ; un flux sans motif ne
 * rapproche rien d'office —, proposée sinon. Une reprise automatique n'a qu'un candidat sérieux (#488, point 8 : dans
 * le doute, on propose) :
 * - un flux retient une opération quand sa sélection entière la reconnaît — son compte, son motif s'il en
 *   a un, exactement ou souplement (`labelRecognizer`), sa tolérance de montant, la fenêtre de ses
 *   occurrences — ; un flux sans motif dont le reste convient la retient donc ; un flux que le montant ou
 *   la fenêtre écarte n'est pas un candidat et ne compte pas (porteur, 16/10 : « on filtre les opérations
 *   avec les informations que l'automatisme ou le rapprochement contient ») ;
 * - chaque flux qui la retient lui donne sa note ; le mieux noté ne la reprend, ou ne se propose, que
 *   s'il se distingue : aucun autre flux qui la retient n'a une note à la fois élevée, d'au moins
 *   `MATCH_SCORE_HIGH`, et proche de la sienne, à `MATCH_SCORE_CLOSE` près, ni la même note que lui ;
 *   les autres ne se proposent pas. Sinon, aucun ne la reprend d'office, et la reprise se propose avec
 *   chacun (porteur, 16/10 : « si les 2 ont des score de rapprochement proches et élevés, ce n'est pas
 *   le meilleur qui gagne, on propose ») ;
 * - un virement n'est repris d'office que par un ordre du compte qui en est la destination connue
 *   (`transferRecognitions`, ou le compte déjà désigné) : un flux qui n'est pas un ordre vers elle ne
 *   fait que se proposer ; un virement que les ordres de plusieurs
 *   comptes reconnaissent sans que rien les départage n'est repris d'office par aucun, et se propose
 *   avec chacun ; un flux de virement vers un autre compte que sa destination connue ne le sélectionne
 *   pas : le flux qui reprend un virement et le compte qui en est la destination ne divergent pas.
 * La même règle dans l'autre sens (porteur, 16/10 : « Consigne la règle édictée et applique la aussi
 * dans l'autre sens ») : une occurrence, désignée par son flux et sa date (D88), que plusieurs opérations
 * se disputent — chacune la reprendrait, son flux étant le mieux noté qui se distingue, ou se la verrait
 * proposer, son flux étant l'un de ceux qui se proposent ensemble —, la mieux notée, avec la note qu'elle
 * reçoit de ce flux, la prend, d'office quand elle le peut par ailleurs, ou se la voit seule proposer, si
 * elle se distingue (`seDistingue`) ; les autres ne se la voient pas proposer. Sinon, aucune ne la prend
 * d'office, et la reprise se propose avec chacune. Dans un sens comme dans l'autre, une dispute dont le
 * mieux noté n'a pas de libellé reconnu — son flux n'a pas de motif — n'a aucun candidat qui se distingue :
 * chacun se propose, aucun d'office (#539, point 1). Une occurrence déjà reprise ne se dispute pas : elle
 * n'est plus proposée à personne. Une opération en reprend toujours au plus une : celle qui n'est pas
 * douteuse ne prétend qu'à une occurrence, celle de son mieux noté ; la douteuse ne reprend rien d'office.
 * Une occurrence qu'une saisie corrige ou masque déjà se reprend par cette saisie (D88).
 * Hors de la seule tolérance, une opération que la sélection d'aucun flux ne retient se propose encore
 * aux flux dont le motif la reconnaît (`horsToleranceDe`, D12 amendée, #512) : jamais d'office, jamais
 * parmi les candidats ci-dessus, et seulement pour une occurrence que rien d'autre ne prend ni ne se voit
 * proposer ; entre elles, la même règle, dans les deux sens.
 * Un revenu saisonnier n'a pas d'occurrence à disputer (#626, D48) : une saison reçoit autant d'opérations
 * qu'il en vient. Un crédit de son compte, daté dans une saison ou sa fenêtre, que son motif reconnaît et
 * qu'aucun autre flux ne retient par sa sélection entière, se propose pour elle, quel que soit son montant ;
 * jamais d'office, et jamais sans motif.
 */
export function proposeMatches(ledger: Ledger, from: ISODate, to: ISODate): MatchProposal[] {
  ledger = lectureUnie(ledger);
  const vivants = alive(ledger.plannedFlows);
  const saisonniers = vivants.flatMap((f) => seasonalIncome(ledger, f) ?? []);
  const flows = saisonniers.length ? vivants.filter((f) => !saisonniers.some((s) => s.flow.id === f.id)) : vivants;
  const index = occurrenceIndex(ledger);
  const resumed = index.resumed;
  const ops = alive(ledger.operations).filter((o) => o.origin === 'imported' && !isLocked(o) && !resumesSomething(o) && !resumed.has(o.id) && o.date >= from && o.date <= to);
  const lecteurs = new Map(vivants.map((f) => [f.id, readLabelPattern(f.labelPattern)] as const).flatMap(([id, motif]) => (motif ? [[id, labelRecognizer(motif)] as const] : [])));
  const reconnus = transferRecognitions(ledger);
  const candidates: MatchProposal[] = [];
  const douteuses = new Set<Id>();
  // Les propositions hors tolérance (#512, points 1 à 3) : jamais d'office, jamais candidates de D12.
  const horsTolerance: MatchProposal[] = [];
  const desSaisons: MatchProposal[] = [];
  for (const op of ops) {
    // La destination connue : le compte déjà désigné, ou celui que reconnaissent les libellés des ordres seuls.
    const destination = op.transferAccountId ?? reconnus.get(op.id);
    const sansDestination = !op.transferAccountId && reconnus.has(op.id) && destination === undefined;
    // Les flux qui retiennent l'opération, leur sélection entière (D24), motif ou non, avec leur note ; la
    // reprise de chacun, si son occurrence est libre.
    const retenus: { score: number; libelle: boolean; reprise?: MatchProposal }[] = [];
    for (const f of flows) {
      if (f.accountId !== op.accountId) continue;
      const vers = f.kind === 'transfer' ? f.counterpartAccountId : undefined;
      if (vers !== undefined && destination !== undefined && vers !== destination) continue;
      const amt = amountWithinTolerance(f, op.amount);
      if (!amt.ok) continue;
      const label = lecteurs.has(f.id) ? lecteurs.get(f.id)!(op) !== undefined : undefined;
      if (label === false) continue;
      const occ = validOccurrences(f, addDays(op.date, -f.dateWindowDays), addDays(op.date, f.dateWindowDays));
      if (occ.length === 0) continue;
      // La plus proche des occurrences libres de la fenêtre, à égale distance la plus ancienne ; aucune
      // n'étant libre, la plus proche, dont la note seule compte : le flux retient l'opération sans rien offrir.
      occ.sort((a, b) => Math.abs(diffDays(a, op.date)) - Math.abs(diffDays(b, op.date)) || (a < b ? -1 : a > b ? 1 : 0));
      let expectedDate = occ[0]!;
      let libre: { entry?: Operation } | undefined;
      for (const d of occ) {
        const l = freeOccurrence(index, f.id, d);
        if (l) {
          expectedDate = d;
          libre = l;
          break;
        }
      }
      const dateScore = 1 - Math.abs(diffDays(expectedDate, op.date)) / (f.dateWindowDays + 1);
      const score = 0.3 * dateScore + 0.3 * amt.ratio + 0.4 * (label ? 1 : 0.5);
      // Reprise par une opération bancaire, ou par une saisie déjà reprise : l'occurrence est servie.
      if (!libre) {
        retenus.push({ score, libelle: label === true });
        continue;
      }
      const taker = libre.entry;
      const reasons: string[] = [];
      reasons.push(`date à ${Math.abs(diffDays(expectedDate, op.date))} j`);
      if (label) reasons.push('libellé reconnu');
      reasons.push(amt.exact ? 'montant exact' : 'montant dans la tolérance');
      if (taker) reasons.push('déjà corrigée par une saisie');
      // Une destination connue n'est reprise d'office que par un ordre vers elle (#488, point 8).
      const auto = !f.variable && label === true && (destination === undefined || vers === destination);
      retenus.push({
        score,
        libelle: label === true,
        reprise: {
          operationId: op.id,
          flowId: f.id,
          expectedDate,
          expectedAmount: f.amount,
          ...(taker ? { resumedOperationId: taker.id } : {}),
          score,
          auto,
          reasons,
        },
      });
    }
    // Aucun flux ne la retient : les flux dont le motif la reconnaît, hors de leur tolérance seule, se proposent (#512).
    if (retenus.length === 0) horsTolerance.push(...horsToleranceDe(op, flows, lecteurs, index, destination));
    if (retenus.length === 0 && destination === undefined) desSaisons.push(...saisonniers.flatMap((s) => seasonProposal(s, op, lecteurs.get(s.flow.id)) ?? []));
    // Le mieux noté, s'il se distingue ; sinon, dans le doute, chacun se propose (#488, point 8).
    const { meilleur, distingue } = seDistingue(retenus, (r) => r.libelle);
    const douteuse = sansDestination || (retenus.length > 0 && !distingue);
    if (douteuse) {
      douteuses.add(op.id);
      candidates.push(...retenus.flatMap((r) => (r.reprise ? [{ ...r.reprise, auto: false }] : [])));
    } else if (meilleur?.reprise) candidates.push(meilleur.reprise);
  }
  // Dans l'autre sens : chaque occurrence libre, à ceux qui se la disputent, la même règle (#488, point 8).
  candidates.sort((a, b) => b.score - a.score);
  const pretendants = new Map<string, MatchProposal[]>();
  for (const c of candidates) {
    const key = occurrenceKey(c.flowId, c.expectedDate);
    pretendants.set(key, [...(pretendants.get(key) ?? []), c]);
  }
  // D'abord ce que prend une opération qui n'est pas douteuse, puis ce qui se propose, les mieux notés d'abord.
  const pris: MatchProposal[] = [];
  const proposes: MatchProposal[] = [];
  for (const ceux of pretendants.values()) {
    // Les prétendants d'une occurrence ont tous son flux : un libellé reconnu, s'il a un motif (#539, point 1).
    const { meilleur, distingue } = seDistingue(ceux, (c) => lecteurs.has(c.flowId));
    if (distingue) (douteuses.has(meilleur!.operationId) ? proposes : pris).push(meilleur!);
    else proposes.push(...ceux.map((c) => ({ ...c, auto: false })));
  }
  const parNote = (a: MatchProposal, b: MatchProposal) => b.score - a.score;
  // Hors tolérance, dans l'autre sens : seulement pour une occurrence que rien d'autre ne prend ni ne se
  // voit proposer, et entre elles, la même règle, sans jamais reprendre d'office (#512, point 3).
  const servies = new Set([...pris, ...proposes].map((c) => occurrenceKey(c.flowId, c.expectedDate)));
  const horsPretendants = new Map<string, MatchProposal[]>();
  for (const c of horsTolerance.sort(parNote)) {
    const key = occurrenceKey(c.flowId, c.expectedDate);
    if (!servies.has(key)) horsPretendants.set(key, [...(horsPretendants.get(key) ?? []), c]);
  }
  const horsProposes: MatchProposal[] = [];
  for (const ceux of horsPretendants.values()) {
    const { meilleur, distingue } = seDistingue(ceux);
    horsProposes.push(...(distingue ? [meilleur!] : ceux));
  }
  const apres = reconnuesParUnAutreFlux(ledger, proposes);
  proposes.sort((a, b) => Number(apres.has(a)) - Number(apres.has(b)) || parNote(a, b));
  const out = [...pris.sort(parNote), ...proposes, ...horsProposes.sort(parNote), ...desSaisons];
  return out;
}

/**
 * Celles qui viennent après les autres quand plusieurs opérations se proposent pour une occurrence d'un flux sans
 * motif (#951, D12) : l'opération que le motif d'un autre flux vivant, du même compte et du même sens, reconnaît est
 * moins probable, quelle que soit sa note. Seule, ou quand toutes le sont, rien ne change.
 */
function reconnuesParUnAutreFlux<T extends MatchProposal>(ledger: Ledger, propositions: T[]): Set<T> {
  const out = new Set<T>();
  const flows = new Map(alive(ledger.plannedFlows).map((f) => [f.id, f]));
  const parOccurrence = new Map<string, T[]>();
  for (const p of propositions) {
    if (readLabelPattern(flows.get(p.flowId)?.labelPattern)) continue;
    const key = occurrenceKey(p.flowId, p.expectedDate);
    parOccurrence.set(key, [...(parOccurrence.get(key) ?? []), p]);
  }
  const disputees = [...parOccurrence.values()].filter((ps) => ps.length > 1);
  if (!disputees.length) return out;
  const ops = new Map(ledger.operations.map((o) => [o.id, o]));
  const lecteurs = [...flows.values()].flatMap((f) => {
    const motif = readLabelPattern(f.labelPattern);
    return motif ? [{ f, reconnait: labelMatcher(motif) }] : [];
  });
  for (const ps of disputees) {
    const ailleurs = ps.filter((p) => {
      const op = ops.get(p.operationId)!;
      return lecteurs.some(({ f, reconnait }) => f.accountId === op.accountId && Math.sign(f.amount) === Math.sign(op.amount) && reconnait(op));
    });
    if (ailleurs.length < ps.length) for (const p of ailleurs) out.add(p);
  }
  return out;
}

/** Ce crédit, proposé pour une saison de ce revenu (#626, point 5), ou rien. */
function seasonProposal(s: SeasonalIncome, op: Operation, lire: ((op: Operation) => LabelRecognition) | undefined): MatchProposal | undefined {
  if (!lire || op.accountId !== s.flow.accountId || op.amount <= 0) return undefined;
  const season = seasonOf(s, op.date);
  if (!season || op.date < season.windowStart || op.date > season.windowEnd || lire(op) === undefined) return undefined;
  return {
    operationId: op.id,
    flowId: s.flow.id,
    expectedDate: nearestShare(season, op.date),
    expectedAmount: s.flow.amount,
    // Son libellé et ses dates la désignent ; son montant ne dit rien : elle passe avant une proposition hors tolérance.
    score: 1,
    auto: false,
    reasons: ['libellé reconnu', `dans la saison, ${season.label}`],
    season: seasonRef(season),
  };
}

/**
 * Ce qu'une opération que la sélection d'aucun flux ne retient se propose hors tolérance (#512, D12
 * amendée, points 1 à 3) : les flux qui ont un motif de libellé, et dont le motif la reconnaît, exactement
 * ou souplement ; elle est datée dans la fenêtre d'une de leurs occurrences de leur période de
 * validité, sur leur compte, d'un montant du même signe ; un virement dont la destination est connue
 * (D11) ne se propose qu'à un ordre vers ce compte. Seul le montant sort de la tolérance. Un flux sans
 * motif ne propose rien hors de sa tolérance. Jamais d'office : entre les flux qui la reconnaissent, le
 * mieux noté se propose seul s'il se distingue, sinon chacun (`seDistingue`, D12) ; une occurrence qui
 * n'est pas libre (`freeOccurrence`) n'est pas proposée, mais sa note compte pour départager.
 */
function horsToleranceDe(op: Operation, flows: PlannedFlow[], lecteurs: Map<Id, (op: Operation) => LabelRecognition>, index: OccurrenceIndex, destination: Id | undefined): MatchProposal[] {
  const reconnus: { score: number; reprise?: MatchProposal }[] = [];
  for (const f of flows) {
    const lire = lecteurs.get(f.id);
    if (!lire || f.accountId !== op.accountId) continue;
    if (op.amount === 0 || Math.sign(f.amount) !== Math.sign(op.amount)) continue;
    if (destination !== undefined && (f.kind !== 'transfer' || f.counterpartAccountId !== destination)) continue;
    if (lire(op) === undefined) continue;
    const amt = amountWithinTolerance(f, op.amount);
    const occ = validOccurrences(f, addDays(op.date, -f.dateWindowDays), addDays(op.date, f.dateWindowDays));
    if (occ.length === 0) continue;
    occ.sort((a, b) => Math.abs(diffDays(a, op.date)) - Math.abs(diffDays(b, op.date)) || (a < b ? -1 : a > b ? 1 : 0));
    let expectedDate = occ[0]!;
    let libre: { entry?: Operation } | undefined;
    for (const d of occ) {
      const l = freeOccurrence(index, f.id, d);
      if (l) {
        expectedDate = d;
        libre = l;
        break;
      }
    }
    const dateScore = 1 - Math.abs(diffDays(expectedDate, op.date)) / (f.dateWindowDays + 1);
    const score = 0.3 * dateScore + 0.3 * amt.ratio + 0.4;
    if (!libre) {
      reconnus.push({ score });
      continue;
    }
    const reasons = [`date à ${Math.abs(diffDays(expectedDate, op.date))} j`, `libellé reconnu, montant différent de ${formatCents(Math.abs(f.amount), { symbol: true })}`];
    if (libre.entry) reasons.push('déjà corrigée par une saisie');
    reconnus.push({
      score,
      reprise: { operationId: op.id, flowId: f.id, expectedDate, expectedAmount: f.amount, ...(libre.entry ? { resumedOperationId: libre.entry.id } : {}), score, auto: false, reasons },
    });
  }
  const { meilleur, distingue } = seDistingue(reconnus);
  if (distingue) return meilleur?.reprise ? [meilleur.reprise] : [];
  return reconnus.flatMap((r) => (r.reprise ? [r.reprise] : []));
}

/**
 * La ventilation d'un flux pour l'opération qui reprend une de ses occurrences, ou la saisie qui la
 * corrige (D24, D88) : celle de son action, par le même calcul que l'action d'un automatisme sur une
 * opération qu'il retient (`actionAllocation`), dans le sens de l'ordre pour un ordre permanent (`flowAllocation`), tirelire par défaut de la catégorie comprise (D32).
 * Les parts en pourcentage et la part variable se calculent sur le montant de l'opération ; ce que
 * les parts n'absorbent pas reste sans tirelire, le non affecté du compte (D21, D29). Aucune
 * ventilation ne se calcule depuis l'état du plan ou des tirelires au jour de l'opération (D27).
 * Chaque part a l'identité établie de son rang (`partKey` ; D09, amendé par #557).
 *
 * `paid` : l'opération, et la date de l'occurrence qu'elle réalise. Une charge fixe rattachée à un
 * matelas y prend son dépassement (D98, `overflowVentilation`) ; sans `paid`, il ne se prend pas.
 */
export function flowVentilation(ledger: Ledger, f: PlannedFlow, operationId: Id, paid?: { amount: Cents; date: ISODate; occurrence: ISODate }): SubOperation[] {
  const categories = new Map(alive(ledger.categories).map((c) => [c.id, c]));
  const parts = (flowAllocation(f, categories) ?? []).map((l, i): SubOperation => ({
    id: partKey(operationId, i),
    operationId,
    share: l.share,
    ...(l.categoryId ? { categoryId: l.categoryId } : {}),
    ...(l.tirelireId ? { tirelireId: l.tirelireId } : {}),
  }));
  return (paid && overflowVentilation(ledger, f, operationId, paid, parts)) ?? parts;
}

/**
 * Le dépassement d'une charge fixe rattachée (D98, #756) : son montant prévu reste sans tirelire, payé par
 * le budget, et le reste se prend sur la tirelire du matelas ; les deux gardent la catégorie du flux. Rien
 * si l'opération ne dépasse pas le montant prévu, si la charge passe déjà par une tirelire, ou si aucun
 * matelas, part arrêtée ou non, n'est en vigueur dans la tirelire à la date de l'occurrence. Un flux divisé
 * en parts garde sa division sous le montant prévu ; le reste prend la catégorie de sa part variable.
 */
function overflowVentilation(ledger: Ledger, f: PlannedFlow, operationId: Id, paid: { amount: Cents; date: ISODate; occurrence: ISODate }, parts: SubOperation[]): SubOperation[] | undefined {
  if (f.kind !== 'fixedCharge' || !f.bufferTirelireId || parts.some((p) => p.tirelireId)) return undefined;
  if (f.amount === 0 || Math.sign(paid.amount) !== Math.sign(f.amount) || Math.abs(paid.amount) <= Math.abs(f.amount)) return undefined;
  const e = alive(ledger.tirelires).find((t) => t.id === f.bufferTirelireId);
  if (!e || paid.date < e.openingDate || !alive(ledger.needs).some((n) => n.kind === 'buffer' && n.tirelireId === e.id && needActive(n, paid.occurrence))) return undefined;
  const seule = parts.length <= 1 ? parts[0]?.categoryId : undefined;
  const reste = parts.length <= 1 ? seule : parts.find((p) => p.share.kind === 'variable')?.categoryId;
  const prevu: SubOperation = { id: partKey(operationId, 0), operationId, share: { kind: 'fixed', amount: f.amount }, ...(seule ? { categoryId: seule } : {}) };
  const depassement: SubOperation = { id: partKey(operationId, 1), operationId, share: { kind: 'variable' }, tirelireId: e.id, ...(reste ? { categoryId: reste } : {}) };
  return [prevu, depassement, ...(parts.length > 1 ? parts.map((p, i) => ({ ...p, id: partKey(operationId, i + 2), parentId: prevu.id })) : [])];
}

/** Ce qu'un flux reprend devient rapproché (D22), verrouillé s'il le demande ; verrouillé, il le reste. */
function stateOnResumption(op: Operation, f: PlannedFlow | undefined): Operation['state'] {
  return isLocked(op) || f?.action?.state === 'lock' ? 'locked' : 'reconciled';
}

/**
 * Applique une proposition : l'opération reprend l'occurrence, désignée par son flux et sa date, ou la
 * saisie qui la corrige ou la masque déjà (D88). Elle devient rapprochée, verrouillée si le flux le
 * demande (D22, D24), et garde ce qui a été décidé sur elle : sa ventilation, si elle en a une ;
 * sinon, elle prend celle de ce qu'elle reprend. Reprise par un ordre vers un autre compte que celui
 * qu'elle désigne, son appariement se défait des deux côtés (`unpairTransfer` ; #488, point 5).
 */
export function applyMatch(ledger: Ledger, m: MatchProposal): Patch {
  return surLectureUnie(ledger, (l) => rapprocher(l, m));
}

function rapprocher(ledger: Ledger, m: MatchProposal): Patch {
  const patch = emptyPatch();
  const op = alive(ledger.operations).find((o) => o.id === m.operationId);
  const f = alive(ledger.plannedFlows).find((x) => x.id === m.flowId);
  if (!op || !f) return patch;
  // Une saison reçoit autant d'opérations qu'il en vient (#626) : rien ne la rapproche déjà.
  const refus = isSeasonal(ledger, f) ? undefined : refusDeRapprochement(ledger, op, { flowId: f.id, date: m.expectedDate, ...(m.resumedOperationId ? { entryId: m.resumedOperationId } : {}) });
  if (refus) return refusPatch(refus);
  if (m.resumedOperationId) return resumeEntryWith(ledger, op, m.resumedOperationId, f);
  const next: Operation = { ...op, state: stateOnResumption(op, f), plannedFlowId: f.id, plannedDate: m.expectedDate };
  delete next.resumedOperationId;
  if (f.kind === 'transfer' && f.counterpartAccountId && f.counterpartAccountId !== op.transferAccountId) {
    // Un ordre d'un autre compte que celui désigné : l'appariement se défait des deux côtés (#488, point 5).
    patch.operations.push(...unpairTransfer(ledger, op.id).operations.filter((o) => o.id !== op.id));
    next.transferAccountId = f.counterpartAccountId;
    delete next.transferOperationId;
  }
  patch.operations.push(next);
  // Une opération verrouillée ne se reventile pas (D22) : son dépassement ne se prend pas (D98).
  const paid = isLocked(op) ? undefined : { amount: op.amount, date: op.date, occurrence: m.expectedDate };
  if (subOperationsOf(ledger, op.id).length === 0) patch.subOperations.push(...flowVentilation(ledger, f, op.id, paid));
  return patch;
}

/**
 * Les saisies qu'une opération bancaire peut reprendre (D88, principe 4.4) : non reprises, du même
 * compte et du même sens, les plus proches en date, puis en montant. Une saisie de zéro n'a pas de
 * sens : elle ne se reprend que par l'occurrence qu'elle masque (`proposeMatches`) ; un lissage
 * décidé n'annonce aucun mouvement de la banque.
 */
export function entryCandidates(ledger: Ledger, operationId: Id): Operation[] {
  ledger = lectureUnie(ledger);
  const op = alive(ledger.operations).find((o) => o.id === operationId);
  if (!op || op.origin !== 'imported' || resumesSomething(op) || op.amount === 0) return [];
  const resumed = resumedOperationIds(ledger.operations);
  const smoothing = new Set([...alive(ledger.shortfallAnswers ?? []), ...alive(ledger.adjustmentAnswers ?? [])].flatMap((a) => (a.operationId ? [a.operationId] : [])));
  const distance = (e: Operation) => [Math.abs(diffDays(e.date, op.date)), Math.abs(e.amount - op.amount)] as const;
  return alive(ledger.operations)
    .filter(
      (e) =>
        e.origin === 'manual' &&
        e.id !== op.id &&
        e.accountId === op.accountId &&
        e.amount !== 0 &&
        Math.sign(e.amount) === Math.sign(op.amount) &&
        !e.resumedOperationId &&
        !resumed.has(e.id) &&
        !smoothing.has(e.id),
    )
    .sort((a, b) => {
      const [da, ma] = distance(a);
      const [db, mb] = distance(b);
      return da - db || ma - mb || a.id.localeCompare(b.id);
    });
}

/**
 * L'opération bancaire reprend la saisie qui annonçait le même mouvement, sur validation de
 * l'utilisateur (D88, principe 4.4). Elle devient rapprochée, garde ce qui a été décidé sur elle, et
 * prend sinon la ventilation de la saisie.
 */
export function resumeEntry(ledger: Ledger, operationId: Id, entryId: Id): Patch {
  return surLectureUnie(ledger, (l) => rapprocherSaisie(l, operationId, entryId));
}

function rapprocherSaisie(ledger: Ledger, operationId: Id, entryId: Id): Patch {
  const op = alive(ledger.operations).find((o) => o.id === operationId);
  if (!op) return emptyPatch();
  // Une saisie qu'une autre opération reprend déjà : refusé, en le disant (#481, point 1).
  const refus = op.origin === 'imported' && !resumesSomething(op) ? refusDeRapprochement(ledger, op, { entryId }) : undefined;
  if (refus) return refusPatch(refus);
  if (!entryCandidates(ledger, operationId).some((e) => e.id === entryId)) return emptyPatch();
  return resumeEntryWith(ledger, op, entryId, undefined);
}

function resumeEntryWith(ledger: Ledger, op: Operation, entryId: Id, flow: PlannedFlow | undefined): Patch {
  const patch = emptyPatch();
  const entry = alive(ledger.operations).find((o) => o.id === entryId);
  if (!entry) return patch;
  const next: Operation = { ...op, state: stateOnResumption(op, flow), resumedOperationId: entry.id };
  delete next.plannedFlowId;
  delete next.plannedDate;
  const target = flow?.counterpartAccountId ?? entry.transferAccountId;
  if (target && !next.transferAccountId) next.transferAccountId = target;
  patch.operations.push(next);
  if (subOperationsOf(ledger, op.id).length === 0) patch.subOperations.push(...entryVentilation(ledger, op, entry, subOperationsOf(ledger, entry.id)));
  return patch;
}

/**
 * La ventilation que la saisie `entry`, de parts vivantes `subs`, donne à l'opération qui la rapproche (D88) : la
 * sienne, à tous ses niveaux, celle qu'une saisie qui corrige une occurrence a prise du flux à sa création compris.
 * Chaque copie a l'identité établie de la part qu'elle recopie (`partKey` ; D09, amendé par #557).
 */
function entryVentilation(ledger: Ledger, op: Operation, entry: Operation, subs: SubOperation[]): SubOperation[] {
  const paidFlow = isLocked(op) ? undefined : alive(ledger.plannedFlows).find((f) => f.id === entry.plannedFlowId && f.bufferTirelireId);
  if (paidFlow && entry.plannedDate) {
    // La ventilation que le flux a donnée à la saisie se refait sur le montant de l'opération : le dépassement est le sien (D98).
    const occurrence = occurrenceDateOf(ledger, entry)!;
    const same = (a: SubOperation[]) => a.length === subs.length && a.every((x) => subs.some((s) => s.id === x.id && s.parentId === x.parentId && s.categoryId === x.categoryId && s.tirelireId === x.tirelireId && JSON.stringify(s.share) === JSON.stringify(x.share)));
    // Ce que ses parts portent d'une version plus récente se recopie avec elles (D100).
    if (!subs.some((s) => s.fromNewer) && same(flowVentilation(ledger, paidFlow, entry.id, { amount: entry.amount, date: entry.date, occurrence }))) return flowVentilation(ledger, paidFlow, op.id, { amount: op.amount, date: op.date, occurrence });
  }
  return copiedVentilation(subs, entry.id, op.id);
}

/**
 * Ce que sa source donne aujourd'hui à une opération non verrouillée du grand livre uni (D33, amendé par #802), à
 * tous les niveaux : la ventilation de sa copie d'une autre source, `copy`, si elle en a pris son classement (#577) ;
 * sinon celle du flux, ou de la saisie, qu'elle rapproche, comme si elle la rapprochait ce jour ; sinon rien. `parts`
 * rend les parts d'une opération du fichier telles que le geste les laisse, celles de la saisie comprises.
 */
export function sourceVentilation(ledger: Ledger, op: Operation, copy: Operation | undefined, parts: (id: Id) => SubOperation[]): SubOperation[] {
  if (op.takenOver && copy) return copiedVentilation(parts(copy.id), copy.id, op.id);
  if (op.plannedFlowId) {
    const f = ledger.plannedFlows.find((x) => x.id === op.plannedFlowId && !x.deletedAt);
    const occurrence = occurrenceDateOf(ledger, op);
    return f && occurrence ? flowVentilation(ledger, f, op.id, { amount: op.amount, date: op.date, occurrence }) : [];
  }
  const entry = op.resumedOperationId ? ledger.operations.find((o) => o.id === op.resumedOperationId && !o.deletedAt) : undefined;
  return entry ? entryVentilation(ledger, op, entry, parts(entry.id)) : [];
}

/**
 * Un double rapprochement (#481, point 3) : deux opérations vivantes ou plus rapprochent la même occurrence
 * d'un flux, ou la même saisie — deux instances qui ont rapproché chacune la leur, puis se sont
 * synchronisées (I8). Plusieurs opérations d'une même saison n'en sont pas un (#626). Il se lit sur l'état du fichier, ne s'enregistre pas (D58) et ne change aucun
 * format ; chacune des opérations garde son rapprochement et compte pour son propre montant, l'occurrence
 * ou la saisie rapprochée ne compte pas.
 */
export interface DoubleRapprochement {
  /** Ce qui est rapproché plusieurs fois : une occurrence (`flow`, `date`), ou une saisie (`entry`). */
  occurrence?: { flowId: Id; flow?: PlannedFlow; date: ISODate };
  entry?: Operation;
  /** Les opérations se rapprochent l'une l'autre (#578, point 6) : une seule compte, `countedId`, jusqu'à ce que l'utilisateur choisisse. */
  crossed?: { countedId: Id };
  /** Les opérations qui le rapprochent, au moins deux, rangées par identifiant. */
  operations: Operation[];
}

/**
 * Les doubles rapprochements du grand livre, rangés par ce qu'ils rapprochent : les occurrences, par flux
 * puis par date, avant les saisies, par identifiant. Aucune ne dépend de l'ordre des lignes (#481, point 4).
 */
export function doublesRapprochements(ledger: Ledger): DoubleRapprochement[] {
  const index = occurrenceIndex(ledger);
  const flows = new Map(ledger.plannedFlows.map((f) => [f.id, f]));
  const byId = new Map(alive(ledger.operations).map((o) => [o.id, o]));
  // Une opération importée que deux autres rapprochent (#577) : le double est sur elle, non sur ce qu'elle rapprochait.
  const copies = [...entryResumers(ledger)].filter(([id, ops]) => ops.length >= 2 && byId.get(id)?.origin === 'imported');
  const duCopies = (ops: Operation[]) => copies.some(([, c]) => ops.every((o) => c.some((x) => x.id === o.id)));
  const occurrences: DoubleRapprochement[] = [];
  for (const ops of index.takers.values()) {
    if (ops.length < 2 || duCopies(ops)) continue;
    const flowId = ops[0]!.plannedFlowId;
    const date = occurrenceDateOf(ledger, ops[0]!);
    const flow = flows.get(flowId!);
    if (flow && isSeasonal(ledger, flow)) continue;
    occurrences.push({ occurrence: { flowId: flowId!, ...(flow ? { flow } : {}), date: date! }, operations: ops });
  }
  occurrences.sort((a, b) => (a.occurrence!.flowId < b.occurrence!.flowId ? -1 : a.occurrence!.flowId > b.occurrence!.flowId ? 1 : a.occurrence!.date < b.occurrence!.date ? -1 : a.occurrence!.date > b.occurrence!.date ? 1 : 0));
  const saisies: DoubleRapprochement[] = [];
  for (const [entryId, ops] of [...index.resumers, ...copies]) {
    const entry = byId.get(entryId);
    if (ops.length >= 2 && entry && (entry.origin === 'imported' || !duCopies(ops))) saisies.push({ entry, operations: ops });
  }
  saisies.sort((a, b) => (a.entry!.id < b.entry!.id ? -1 : a.entry!.id > b.entry!.id ? 1 : 0));
  const croises = crossedResumptions(ledger.operations)
    .map((c): DoubleRapprochement => ({ crossed: { countedId: c.counted.id }, operations: [...c.operations].sort(parId) }))
    .sort((a, b) => parId(a.operations[0]!, b.operations[0]!));
  return [...occurrences, ...saisies, ...croises];
}

/**
 * Trancher un double rapprochement (#481, point 3) : `operationId` garde le sien ; le rapprochement de
 * chacune des autres opérations qui rapprochent la même chose se défait comme par `undoResumption` —
 * verrouillée, elle garde ce qui a été décidé sur elle ; sinon elle repart de ce que l'import a établi et
 * les automatismes la classent (D22, D33). Une écriture comme une autre : elle converge à la synchronisation.
 * Rien n'est rendu si l'opération ne fait pas partie d'un double rapprochement.
 */
export function trancherDoubleRapprochement(ledger: Ledger, operationId: Id): Patch {
  const patch = emptyPatch();
  const groupe = doublesRapprochements(ledger).find((d) => d.operations.some((o) => o.id === operationId));
  if (!groupe) return patch;
  if (groupe.crossed) return trancherCroisement(ledger, operationId);
  for (const o of groupe.operations) {
    if (o.id === operationId) continue;
    const p = groupe.entry?.origin === 'imported' ? undoResumption(ledger, o.id) : undoOccurrence(ledger, o.id);
    patch.operations.push(...p.operations);
    patch.subOperations.push(...p.subOperations);
    patch.removedSubOperations!.push(...(p.removedSubOperations ?? []));
    if (p.distinctPairs) patch.distinctPairs = [...(patch.distinctPairs ?? []), ...p.distinctPairs];
  }
  return patch;
}

/**
 * Des rapprochements qui se croisent, un seul sens reste (#578, point 6) : `operationId` rapproche toujours
 * l'autre, et compte ; celle qui la rapprochait ne le fait plus. L'autre côté de son virement la désigne.
 */
function trancherCroisement(ledger: Ledger, operationId: Id): Patch {
  const rond = crossedResumptions(ledger.operations).find((c) => c.operations.some((o) => o.id === operationId));
  if (!rond) return emptyPatch();
  const gardee = rond.operations.find((o) => o.id === operationId)!;
  const autres = new Set(rond.operations.map((o) => o.id));
  const designent = alive(ledger.operations).filter((o) => o.id === gardee.transferOperationId && !!o.transferOperationId && o.transferOperationId !== gardee.id && autres.has(o.transferOperationId));
  return {
    ...emptyPatch(),
    operations: [withoutLinks(rond.operations.find((o) => o.resumedOperationId === operationId)!), ...designent.map((o) => ({ ...o, transferOperationId: gardee.id }))],
  };
}

/**
 * Défaire une reprise (D88) : l'opération ne reprend plus rien, et ce qu'elle reprenait compte de
 * nouveau. Verrouillée, elle garde ce qui a été décidé sur elle (D22) ; sinon, elle repart de ce que
 * l'import a établi et les automatismes la reprennent (D33).
 */
export function undoResumption(ledger: Ledger, operationId: Id): Patch {
  // Rapprochées l'une par l'autre, elles se défont ensemble (#578, point 6).
  const sens = trancherCroisement(ledger, operationId);
  const lu = sens.operations.length ? applyPatchToLedger(ledger, sens) : ledger;
  const op = alive(lu.operations).find((o) => o.id === operationId);
  const there = op && copyOf(lu, op);
  if (op && there) {
    const p = defaireDansLaChaine(lu, op, there);
    const operations = [...new Map([...sens.operations, ...p.operations].map((o) => [o.id, o])).values()];
    // L'utilisateur dit que ce n'est pas la même opération : ni elle, ni ses copies (#578, point 7).
    const dessous = [there];
    for (let c = copyOf(lu, there); c && !dessous.includes(c); c = copyOf(lu, c)) dessous.push(c);
    return { ...p, operations, distinctPairs: distinctPairsBetween([op, ...chaineAuDessus(lu, op.id)], dessous) };
  }
  return undoOccurrence(ledger, operationId);
}

/** Les opérations importées qui rapprochent celle-ci, de proche en proche, de la plus proche à celle qui compte (#577). */
function chaineAuDessus(ledger: Ledger, operationId: Id): Operation[] {
  const out: Operation[] = [];
  const vues = new Set([operationId]);
  for (const id of vues)
    for (const o of resumersOf(ledger, id)) {
      if (o.origin !== 'imported' || vues.has(o.id)) continue;
      vues.add(o.id);
      out.push(o);
    }
  return out;
}

/**
 * `op` ne rapproche plus `there`. Copie elle-même (trois sources), elle reste rapprochée par celles qui la
 * suivent : non verrouillées, elles rendent ce qu'elles tenaient de `there` à travers elle, et prennent ce
 * que `op` est devenue, comme à l'import (`resumeCopy`).
 */
function defaireDansLaChaine(ledger: Ledger, op: Operation, there: Operation): Patch {
  const dessus = chaineAuDessus(ledger, op.id);
  if (!dessus.length) return defaireCopie(ledger, op, there);
  let l = ledger;
  const lire = (id: Id) => alive(l.operations).find((o) => o.id === id)!;
  for (const id of [...dessus.map((o) => o.id).reverse(), op.id]) l = applyPatchToLedger(l, defaireCopie(l, lire(id), copyOf(l, lire(id))!));
  for (const { id, resumedOperationId } of dessus) {
    const elle = lire(id);
    const copie = lire(resumedOperationId!);
    if (isLocked(elle) || copie.state === 'untreated') {
      l = applyPatchToLedger(l, { ...emptyPatch(), operations: [{ ...elle, resumedOperationId: copie.id }] });
      continue;
    }
    l = { ...l, subOperations: l.subOperations.filter((s) => s.operationId !== id) };
    l = applyPatchToLedger(l, resumeCopy(l, elle, copie));
  }
  const avant = new Set<unknown>([...ledger.operations, ...ledger.subOperations]);
  const restent = new Set(l.subOperations.map((s) => s.id));
  return {
    operations: l.operations.filter((o) => !avant.has(o)),
    subOperations: l.subOperations.filter((s) => !avant.has(s)),
    removedSubOperations: liveSubOperations(ledger.subOperations).flatMap((s) => (restent.has(s.id) ? [] : [s.id])),
  };
}

/**
 * Défaire ce qu'une opération réalise — l'occurrence d'un flux, une saisie —, et cela seul : quand elle
 * rapproche aussi sa copie d'une autre source (#577), la copie reste rapprochée. L'opération et ses copies
 * repartent chacune de ce que l'import établit (D33) ; verrouillée, chacune garde son classement (D22).
 * Demandé sur une copie, le geste est celui de la ligne qui compte et la rapproche.
 */
export function undoOccurrence(ledger: Ledger, operationId: Id): Patch {
  const lignes = [...copiesByOperation(ledger)].flatMap(([id, copies]) => (copies.some((c) => c.id === operationId) ? [id] : []));
  if (!lignes.length) return defaireOccurrence(ledger, operationId);
  // Une seule ligne, hors d'un double rapprochement de la copie (#481) : chacune repart alors.
  const patches = lignes.map((id) => defaireOccurrence(ledger, id));
  return {
    operations: [...new Map(patches.flatMap((p) => p.operations).map((o) => [o.id, o])).values()],
    subOperations: patches.flatMap((p) => p.subOperations),
    removedSubOperations: [...new Set(patches.flatMap((p) => p.removedSubOperations ?? []))],
  };
}

function defaireOccurrence(ledger: Ledger, operationId: Id): Patch {
  const patch = surLectureUnie(ledger, (l) => defaire(l, operationId));
  const copies = copiesByOperation(ledger).get(operationId);
  if (!copies || !patch.operations.length) return patch;
  const operations = new Map(patch.operations.map((o) => [o.id, o]));
  const removedSubOperations = [...(patch.removedSubOperations ?? [])];
  for (const c of copies) {
    // Un virement interne est lui aussi établi par l'import : il garde l'état et la ventilation, comme sans copie.
    if (isLocked(c) || c.transferAccountId) continue;
    operations.set(c.id, { ...(operations.get(c.id) ?? c), state: 'untreated' });
    removedSubOperations.push(...subOperationsOf(ledger, c.id).map((s) => s.id));
  }
  const suite: Patch = { ...patch, operations: [...operations.values()], removedSubOperations };
  // La marque se lit sur la copie (#793), que le grand livre uni de `defaire` ne montre pas : celle d'un passage.
  const passage = previewAutomations(applyPatchToLedger(ledger, suite)).find((d) => d.operation.id === operationId);
  if (!passage) return suite;
  const next: Operation = { ...operations.get(operationId)! };
  if (passage.after.oneOff) next.oneOff = true;
  else delete next.oneOff;
  operations.set(operationId, next);
  return { ...suite, operations: [...operations.values()] };
}

function defaire(ledger: Ledger, operationId: Id): Patch {
  const op = alive(ledger.operations).find((o) => o.id === operationId);
  if (!op || !resumesSomething(op)) return emptyPatch();
  const next = withoutLinks(op);
  // Ce qu'elle a pris de sa copie venait de ce qui se défait : ce n'est plus un acquis (#577).
  delete next.takenOver;
  return repartirDeLImport(ledger, op.id, [next]);
}

/**
 * Défaire le rapprochement d'une opération et de sa copie d'une autre source (#577, point 8) : les deux
 * comptent ; la copie garde ce qu'elle avait et retrouve l'autre côté de son virement (`releaseCopy`).
 * Verrouillée, l'opération garde ce qui a été décidé sur elle (D22) ; sinon, elle rend ce qu'elle tenait de
 * la copie, et repart de ce que l'import établit pour elle seule (D33).
 */
function defaireCopie(ledger: Ledger, op: Operation, there: Operation): Patch {
  const [next, ...autres] = releaseCopy(ledger, op, there);
  if (isLocked(op)) return { ...emptyPatch(), operations: [next!, ...autres] };
  const seule: Operation = { ...next!, state: 'untreated' };
  if (there.oneOff) delete seule.oneOff;
  if (!seule.transferOperationId) delete seule.transferAccountId;
  // Son propre virement, apparié, est établi par l'import : elle ne le tenait pas de la copie (#578).
  else seule.state = 'reconciled';
  const vers = recognizedDestinations(applyPatchToLedger(ledger, { ...emptyPatch(), operations: [seule, ...autres] })).get(op.id);
  if (vers) Object.assign(seule, { state: 'reconciled', transferAccountId: vers });
  // Ce qu'elle tenait de la copie s'en va, puis les automatismes la classent.
  const siennes = subOperationsOf(ledger, op.id).map((s) => s.id);
  const patch = repartirDeLImport({ ...ledger, subOperations: ledger.subOperations.filter((s) => s.operationId !== op.id) }, op.id, [seule, ...autres]);
  const posees = new Set(patch.subOperations.map((s) => s.id));
  return { ...patch, removedSubOperations: siennes.filter((id) => !posees.has(id)) };
}

/** Écrit `operations` ; la première, `operationId`, non verrouillée, reçoit ce que les automatismes lui donnent (D33). */
function repartirDeLImport(ledger: Ledger, operationId: Id, operations: Operation[]): Patch {
  const patch: Patch = { ...emptyPatch(), operations: [...operations] };
  if (isLocked(operations[0]!)) return patch;
  const automated = applyAutomations(applyPatchToLedger(ledger, patch));
  const mine = automated.operations.find((o) => o.id === operationId);
  if (mine) patch.operations[0] = mine;
  patch.subOperations.push(...automated.subOperations.filter((s) => s.operationId === operationId));
  const own = new Set(subOperationsOf(ledger, operationId).map((s) => s.id));
  patch.removedSubOperations!.push(...(automated.removedSubOperations ?? []).filter((id) => own.has(id)));
  // Repartir de l'import retire sa ventilation : venue d'une version plus récente, le dépôt refuse alors le geste (D100).
  if (automated.protegees?.includes(operationId)) patch.removedSubOperations!.push(...own);
  return patch;
}

/** Ce qu'une opération reprend (D88) : une occurrence d'un flux, ou une saisie, avec son montant et l'écart. */
export interface Resumption {
  /** L'occurrence reprise : son flux et sa date, celle d'aujourd'hui si le rythme a changé (#681). */
  flow?: PlannedFlow;
  date: ISODate;
  /** La saisie reprise. */
  operation?: Operation;
  /** Montant de ce qui est repris : celui du flux pour une occurrence, celui de la saisie sinon. */
  amount: Cents;
  /** Écart : le montant de l'opération qui reprend, moins celui de ce qu'elle reprend. */
  gap: Cents;
  /** La saison qu'elle réalise avec d'autres (#626) : elle y compte pour son montant, sans écart à dire. */
  season?: SeasonRef;
}

export function resumptionOf(ledger: Ledger, op: Operation): Resumption | undefined {
  if (op.plannedFlowId && op.plannedDate) {
    const flow = ledger.plannedFlows.find((f) => f.id === op.plannedFlowId);
    const saisonnier = flow && !flow.deletedAt ? seasonalIncome(ledger, flow) : undefined;
    const season = saisonnier && seasonOf(saisonnier, op.date);
    if (season) return { flow: flow!, date: op.plannedDate, amount: op.amount, gap: 0, season: seasonRef(season) };
    const amount = flow?.amount ?? 0;
    return { ...(flow ? { flow } : {}), date: occurrenceDateOf(ledger, op)!, amount, gap: op.amount - amount };
  }
  if (op.resumedOperationId) {
    const operation = ledger.operations.find((o) => o.id === op.resumedOperationId);
    const amount = operation?.amount ?? 0;
    return { ...(operation ? { operation } : {}), date: operation?.date ?? op.date, amount, gap: op.amount - amount };
  }
  return undefined;
}

/** Les opérations vivantes qui reprennent celle-ci, par identifiant : une seule, hors d'un double rapprochement (#481). */
export function resumersOf(ledger: Ledger, operationId: Id): Operation[] {
  return alive(ledger.operations)
    .filter((o) => o.resumedOperationId === operationId)
    .sort(parId);
}

/** L'opération vivante qui reprend celle-ci, s'il y en a une (D88) ; à défaut d'unique, la plus petite par son identifiant. */
export function resumerOf(ledger: Ledger, operationId: Id): Operation | undefined {
  return resumersOf(ledger, operationId)[0];
}

/**
 * Ce qui empêche de supprimer ces opérations (#306, point 9) : les opérations vivantes qui en
 * reprennent une. Tant que la reprise tient, la saisie reprise ne se supprime pas — sinon
 * l'occurrence qu'elle corrigeait redeviendrait libre, et le mouvement compterait deux fois.
 * Défaire d'abord la reprise (`undoResumption`) la rend supprimable. Une copie qui en rapproche elle-même
 * une autre, qui reste, n'est pas retenue : la supprimer referme la chaîne (`chainClosures`, #577).
 */
export function removalBlockers(ledger: Ledger, operationIds: Id[]): Operation[] {
  const ids = new Set(operationIds);
  const refermees = chainClosures(ledger, ids);
  return alive(ledger.operations).filter((o) => !!o.resumedOperationId && ids.has(o.resumedOperationId) && !ids.has(o.id) && !refermees.has(o.id));
}

/**
 * Corriger une opération prévue, ou la masquer (D88, porteur, 30/09) : une saisie qui la reprend —
 * elle vaudra `amount`, à `date` ; zéro, elle n'aura pas lieu. La saisie est un fait de l'utilisateur,
 * verrouillée (D22), et prend à sa création la ventilation de l'action du flux, calculée sur son
 * montant (`flowVentilation`). Un virement corrigé garde ses deux côtés, comme l'opération prévue qu'il
 * remplace (`withPlannedOperations`) ; masqué, il n'en a pas. La retirer fait compter de nouveau
 * l'opération prévue.
 */
export function correctPlannedOperation(ledger: Ledger, flowId: Id, occurrenceDate: ISODate, amount: Cents, date: ISODate): Patch {
  const patch = emptyPatch();
  const f = alive(ledger.plannedFlows).find((x) => x.id === flowId);
  // Une saison n'a pas d'occurrence à corriger ni à masquer (#626).
  if (!f || isSeasonal(ledger, f)) return patch;
  // Une occurrence que rapproche déjà une opération vivante ne se corrige ni ne se masque : refusé, en le disant (#481, point 1).
  const refus = refusDeRapprochement(ledger, undefined, { flowId: f.id, date: occurrenceDate });
  if (refus) return refusPatch(refus);
  const op: Operation = {
    id: uuidv7(),
    accountId: f.accountId,
    origin: 'manual',
    date,
    label: f.name,
    normalizedLabel: normalizeLabel(f.name),
    amount,
    state: 'locked',
    plannedFlowId: f.id,
    plannedDate: occurrenceDate,
  };
  const counterpart = f.kind === 'transfer' ? f.counterpartAccountId : undefined;
  if (counterpart) op.transferAccountId = counterpart;
  patch.operations.push(op);
  if (amount === 0) return patch;
  if (counterpart) {
    const twin: Operation = { ...op, id: uuidv7(), accountId: counterpart, amount: -amount, transferAccountId: f.accountId, transferOperationId: op.id };
    delete twin.plannedFlowId;
    delete twin.plannedDate;
    op.transferOperationId = twin.id;
    patch.operations.push(twin);
  }
  patch.subOperations.push(...flowVentilation(ledger, f, op.id, { amount, date, occurrence: occurrenceDate }));
  return patch;
}

/**
 * La saisie qui corrige ou masque une opération prévue (D88), lue sur l'un ou l'autre de ses côtés :
 * l'opération elle-même, ou, pour l'autre côté d'un virement corrigé (`correctPlannedOperation`), la
 * saisie appariée avec lui qui porte l'occurrence ; `undefined` pour toute autre opération.
 */
export function plannedCorrectionOf(ledger: Ledger, op: Operation): Operation | undefined {
  if (op.origin !== 'manual') return undefined;
  if (op.plannedFlowId && op.plannedDate) return op;
  const jumelle = otherManualSide(ledger, op);
  return jumelle?.plannedFlowId && jumelle.plannedDate ? jumelle : undefined;
}

/** L'autre côté saisi d'un virement, apparié dans les deux sens. */
function otherManualSide(ledger: Ledger, op: Operation): Operation | undefined {
  return op.transferOperationId ? alive(ledger.operations).find((o) => o.id === op.transferOperationId && o.origin === 'manual' && o.transferOperationId === op.id) : undefined;
}

/**
 * Ce que « Retirer la correction » retire, d'un côté comme de l'autre : la saisie, et l'autre côté d'un
 * virement corrigé — nés d'un seul geste, ils se retirent ensemble (#549, point 8) ; l'opération prévue
 * compte de nouveau. Pour toute autre opération, elle seule : une autre paire garde sa règle, l'autre
 * côté est libéré (#488, point 5).
 */
export function correctionRemovalIds(ledger: Ledger, op: Operation): Id[] {
  const jumelle = plannedCorrectionOf(ledger, op) ? otherManualSide(ledger, op) : undefined;
  return [op.id, ...(jumelle ? [jumelle.id] : [])];
}

/** Ce que supprime « Supprimer » ces opérations : elles, et l'autre côté de celles qui corrigent un virement prévu (`correctionRemovalIds`). */
export function removalScope(ledger: Ledger, operationIds: Id[]): Id[] {
  const ops = new Map(alive(ledger.operations).map((o) => [o.id, o]));
  return [...new Set([...operationIds, ...operationIds.flatMap((id) => (ops.has(id) ? correctionRemovalIds(ledger, ops.get(id)!) : []))])];
}

/** Ce que l'utilisateur a répondu à une occurrence attendue : une opération bancaire la reprend, une saisie la corrige, ou une saisie de zéro la masque (D88). */
export interface OccurrenceAnswer {
  gesture: 'resumed' | 'entered' | 'hidden';
  operation: Operation;
}

/** La réponse que porte l'occurrence du flux à cette date (#549, point 7), ou rien. */
export function occurrenceAnswer(ledger: Ledger, flowId: Id, date: ISODate): OccurrenceAnswer | undefined {
  ledger = lectureUnie(ledger);
  const operation = occurrenceTakers(ledger).get(occurrenceKey(flowId, date))?.[0];
  if (!operation) return undefined;
  return { gesture: operation.origin !== 'manual' ? 'resumed' : operation.amount === 0 ? 'hidden' : 'entered', operation };
}

// ---------------------------------------------------------------------------
// Flux attendus non reçus
// ---------------------------------------------------------------------------

export interface MissingFlow {
  flowId: Id;
  name: string;
  expectedDate: ISODate;
  amount: Cents;
  /** Fin de la fenêtre de rapprochement. */
  windowEnd: ISODate;
  /** Les opérations qui se proposent encore pour elle sans être retenues (#539, point 5), dans leur ordre ; absent sans proposition. */
  proposals?: OccurrenceProposal[];
}

/** Ce qu'est devenue une occurrence attendue d'un flux, au pointage de D12. */
export type OccurrenceStatus = 'pointee' | 'aConfirmer' | 'attendue' | 'nonRecue';

/** Une opération qui se propose pour une occurrence (`proposeMatches`), avec sa date et son montant (#512, point 7). */
export interface OccurrenceProposal extends MatchProposal {
  operationDate: ISODate;
  operationAmount: Cents;
  /**
   * Les calculs la retiennent, en attendant la décision de l'utilisateur (#539, point 4) : au plus une
   * par occurrence, au plus une par opération (`propositionsRetenues`).
   */
  retained: boolean;
}

/**
 * Les propositions que les calculs retiennent, en attendant la décision de l'utilisateur (#539, points 4
 * et 5 ; porteur, 20/12 : « le moteur garde l'opération la plus probable dans ses calculs ») : au plus une
 * opération par occurrence et au plus une occurrence par opération (D12, D88). Une reprise d'office est
 * retenue d'abord ; puis, de la mieux notée à la moins bien notée, une proposition l'est si ni son
 * opération ni son occurrence ne le sont déjà ; à note égale, l'opération la plus ancienne d'abord, puis
 * l'occurrence la plus ancienne ; celles d'`apres` ne le sont qu'après toutes les autres (#951). Rien ne se lie (principe 4.4, I10) : cela ne fait qu'éviter de compter
 * deux fois, ou pas du tout, une opération dans le solde prévu. Rend les propositions retenues, par leur
 * opération et leur occurrence (`occurrenceKey`).
 */
function propositionsRetenues(propositions: OccurrenceProposal[], apres: ReadonlySet<OccurrenceProposal>): Set<OccurrenceProposal> {
  const ordre = [...propositions].sort(
    (a, b) =>
      Number(b.auto) - Number(a.auto) ||
      Number(apres.has(a)) - Number(apres.has(b)) ||
      parNote(a, b) ||
      a.operationDate.localeCompare(b.operationDate) ||
      a.expectedDate.localeCompare(b.expectedDate) ||
      a.operationId.localeCompare(b.operationId) ||
      a.flowId.localeCompare(b.flowId),
  );
  const ops = new Set<Id>();
  const occurrences = new Set<string>();
  const retenues = new Set<OccurrenceProposal>();
  for (const p of ordre) {
    const key = occurrenceKey(p.flowId, p.expectedDate);
    // Une saison retient toutes celles qui se proposent pour elle (#626).
    if (ops.has(p.operationId) || (!p.season && occurrences.has(key))) continue;
    ops.add(p.operationId);
    occurrences.add(key);
    retenues.add(p);
  }
  return retenues;
}

/** L'ordre des options d'un doute (#539, point 6) : de la mieux notée à la moins bien notée, à note égale par date. Celles que le motif d'un autre flux reconnaît suivent, dans le même ordre (`reconnuesParUnAutreFlux`, #951). */
function parNoteDecroissante(a: { score: number; operationDate: ISODate; operationId: Id }, b: { score: number; operationDate: ISODate; operationId: Id }): number {
  return parNote(a, b) || a.operationDate.localeCompare(b.operationDate) || a.operationId.localeCompare(b.operationId);
}

/** De la mieux notée à la moins bien notée, deux notes égales aux arrondis près ne se départageant pas (`noteEgale`). */
function parNote(a: { score: number }, b: { score: number }): number {
  return noteEgale(a.score, b.score) ? 0 : b.score - a.score;
}

const toutesDates = { from: '0000-01-01' as ISODate, to: '9999-12-31' as ISODate };
/** Les parties d'un grand livre qui se lisent avec ce qui s'y propose déjà (`withProposalsOf`). */
const parties = new WeakMap<Operation[], { empreinte: unknown[]; byKey: Map<string, OccurrenceProposal[]> }>();

/** Ce que lit `proposeMatches`, champ par champ : ce que `withProposalsOf` a donné à une partie ne sert que sur le même. */
function empreinteDesPropositions(ledger: Ledger): unknown[] {
  // Des comptes, seuls comptent ceux qui vivent, leur nom et leur nature (`transferRecognitions`).
  const lus: unknown[] = [JSON.stringify(ledger.plannedFlows), JSON.stringify(ledger.accounts.map((a) => [a.id, a.name, a.kind, a.deletedAt]))];
  // Verrouillée et sans reprise, une opération ne se propose à rien et ne prend aucune occurrence.
  for (const o of ledger.operations)
    if (!isLocked(o) || resumesSomething(o))
      lus.push(o.id, o.date, o.amount, o.state, o.origin, o.accountId, o.label, o.normalizedLabel, o.details, o.plannedFlowId, o.plannedDate, o.resumedOperationId, o.transferAccountId, o.deletedAt);
  return lus;
}

/**
 * Les opérations qui se proposent pour chaque occurrence (#512, point 5), quelle que soit la raison de
 * la proposition — hors tolérance, flux sans motif, flux variable, doute de D12 —, quelle que soit leur
 * date : `proposeMatches` sur tout le grand livre, rangé par occurrence (`occurrenceKey`), de la mieux
 * notée à la moins bien notée, à note égale par date (#539, point 6 ; #951), chacune disant si les calculs la
 * retiennent (`propositionsRetenues`, #539, point 4). Une proposition qui reprendrait la saisie corrigeant
 * l'occurrence n'en dit rien : l'occurrence est déjà reprise par la saisie. Lu une fois par état du grand
 * livre.
 */
export function occurrenceProposals(ledger: Ledger): Map<string, OccurrenceProposal[]> {
  return propositionsDesOccurrences(ledger);
}

const propositionsDesOccurrences = gardeParEtat(lirePropositionsDesOccurrences);

function lirePropositionsDesOccurrences(ledger: Ledger): Map<string, OccurrenceProposal[]> {
  ledger = lectureUnie(ledger);
  const c = parties.get(ledger.operations);
  if (c) {
    const empreinte = empreinteDesPropositions(ledger);
    if (c.empreinte.length === empreinte.length && c.empreinte.every((x, i) => x === empreinte[i])) return c.byKey;
  }
  return proposalsByOccurrence(ledger, toutesLesPropositions(ledger));
}

/** Tout ce qui se propose, y compris par une saisie qui corrige l'occurrence. */
const toutesLesPropositions = gardeParEtat((ledger: Ledger): MatchProposal[] => proposeMatches(ledger, toutesDates.from, toutesDates.to));

/** `partie`, une partie d'un grand livre, se lira avec ce qui s'y propose, `byKey`, plutôt que de le relire (#823, point 15). */
export function withProposalsOf(partie: Ledger, byKey: Map<string, OccurrenceProposal[]>): Ledger {
  parties.set(partie.operations, { empreinte: empreinteDesPropositions(partie), byKey });
  return partie;
}

/** `occurrenceProposals`, de propositions déjà lues sur tout le grand livre (`proposeMatches`). */
export function proposalsByOccurrence(ledger: Ledger, matches: MatchProposal[]): Map<string, OccurrenceProposal[]> {
  const ops = new Map(ledger.operations.map((o) => [o.id, o]));
  const toutes: OccurrenceProposal[] = [];
  for (const m of matches) {
    if (m.resumedOperationId) continue;
    const op = ops.get(m.operationId)!;
    toutes.push({ ...m, operationDate: op.date, operationAmount: op.amount, retained: false });
  }
  const apres = reconnuesParUnAutreFlux(ledger, toutes);
  const retenues = propositionsRetenues(toutes, apres);
  const byKey = new Map<string, OccurrenceProposal[]>();
  for (const p of toutes) {
    p.retained = retenues.has(p);
    const key = occurrenceKey(p.flowId, p.expectedDate);
    byKey.set(key, [...(byKey.get(key) ?? []), p]);
  }
  for (const l of byKey.values()) l.sort((a, b) => Number(apres.has(a)) - Number(apres.has(b)) || parNoteDecroissante(a, b));
  return byKey;
}

export interface FlowOccurrence {
  /** Date attendue de l'occurrence. */
  date: ISODate;
  /** Fin de sa fenêtre de rapprochement. */
  windowEnd: ISODate;
  /**
   * `pointee` : une opération la reprend (D88) ; `aConfirmer` : sans reprise, les calculs retiennent pour
   * elle une opération qui se propose, que sa fenêtre coure encore ou soit close (#512, point 5 ; #539,
   * points 4 et 5) ; `attendue` : sans reprise ni proposition retenue, le compte du flux n'est pas connu
   * au-delà de sa fenêtre (`knownUntil`, #600 ; sans opération importée, la fenêtre court encore à
   * `asOf`) ; `nonRecue` : la fenêtre s'est fermée avant (D12).
   */
  status: OccurrenceStatus;
  /** Sur une occurrence `attendue` dont la fenêtre est close à `asOf` : la date jusqu'à laquelle le compte de son flux est connu (#600). */
  knownUntil?: ISODate;
  /** L'opération qui la reprend, s'il y en a une. */
  operationId?: Id;
  /**
   * Sans reprise, les opérations qui se proposent pour elle, de la mieux notée à la moins bien notée, à
   * note égale par date (#512, point 7 ; #539, point 6) ; une occurrence pour laquelle aucune n'est
   * retenue les garde, et reste attendue ou attendue non reçue (#539, point 5).
   */
  proposals?: OccurrenceProposal[];
  /** Ce qui reste attendu d'une saison à cette date (#626), à la place du montant du flux. */
  amount?: Cents;
  /** Sur une occurrence `nonRecue`, là où elle se montre (`withOutsideWindow`) : les opérations qui y répondent hors de la fenêtre (#951). */
  outsideWindow?: OutsideWindowOperation[];
}

/**
 * Le suivi des opérations d'un compte : il porte au moins une opération importée. Sans suivi
 * (U1), rien ne se pointe : une occurrence n'y est ni reçue ni manquante, et le plan n'en dit rien
 * (#183, point 6).
 */
export function tracksOperations(ledger: Ledger, accountId: Id): boolean {
  return alive(ledger.operations).some((o) => o.accountId === accountId && o.origin === 'imported');
}

/**
 * La date jusqu'à laquelle un compte suivi est connu, lue à `asOf` (#600) : celle de sa dernière
 * opération importée vivante, ou `asOf` si elle est antérieure ; rien pour un compte sans opération
 * importée. Une saisie, ou une opération d'un autre compte, n'y change rien. Une opération qu'une autre
 * source rapproche y compte : son relevé va jusqu'à elle, et reconnaître un doublon ne l'efface pas (#578).
 */
export function knownUntil(ledger: Ledger, accountId: Id, asOf: ISODate): ISODate | undefined {
  const last = dernierImport(ledger, accountId);
  return last === undefined || last < asOf ? last : asOf;
}

const dernierImport = gardePendantLaLecture((ledger: Ledger, accountId: Id): ISODate | undefined => {
  let last: ISODate | undefined;
  for (const o of alive(ledger.operations)) if (o.accountId === accountId && o.origin === 'imported' && (last === undefined || o.date > last)) last = o.date;
  return last;
});

/**
 * Le solde d'un compte est connu (#535) : son solde initial est saisi, 0 compris, ou il porte une
 * opération importée vivante (il est suivi, D88). Ni une saisie, ni un virement vu depuis un autre
 * compte, ni une opération prévue ne le font connaître. Sur un solde inconnu, rien ne se tire du réel
 * (D52) : ni complément, ni non affecté, ni manque.
 */
export function hasKnownBalance(ledger: Ledger, a: Account): boolean {
  return hasOpeningBalance(a) || tracksOperations(ledger, a.id);
}

/** Les comptes vivants au solde inconnu (#535), dans l'ordre du grand livre. */
export function unknownBalanceAccounts(ledger: Ledger): Account[] {
  return alive(ledger.accounts).filter((a) => !hasKnownBalance(ledger, a));
}

/**
 * Les occurrences d'un flux entre `from` et `to`, chacune avec ce qu'elle est devenue à `asOf`
 * (D12) : reprise, à confirmer quand les calculs retiennent pour elle une opération qui se propose (#512,
 * point 5 ; #539, point 4), attendue dans
 * sa fenêtre, ou attendue non reçue. Une opération reprend
 * l'occurrence que désignent son flux et sa date (D88), lue au rythme d'aujourd'hui (#681) : saisie qui la corrige ou la masque, ou
 * opération bancaire qui la réalise. Un revenu saisonnier n'a que ce que ses saisons laissent attendre
 * (`seasonForecast`, #626) : jamais « attendu, non reçu ». Un compte n'a pas de passé avant son jour
 * d'ouverture (`openingDate`, #830) : une occurrence datée d'avant qui serait « attendue, non reçue » n'est
 * pas rendue.
 */
export function flowOccurrences(ledger: Ledger, flow: PlannedFlow, from: ISODate, to: ISODate, asOf: ISODate, proposals: Map<string, OccurrenceProposal[]> = occurrenceProposals(ledger)): FlowOccurrence[] {
  // Un relevé ne prouve une absence que sur les jours qu'il couvre (#600) : sans opération importée, la date de lecture.
  const connu = knownUntil(ledger, flow.accountId, asOf) ?? asOf;
  const saisonnier = seasonalIncome(ledger, flow);
  if (saisonnier) return seasonForecast(ledger, saisonnier, from, to, asOf, proposals).map((p) => ({ date: p.date, windowEnd: p.season.windowEnd, status: 'attendue', amount: p.amount }));
  ledger = lectureUnie(ledger);
  const takers = new Map<ISODate, Operation>();
  // Deux opérations qui reprennent la même occurrence (un double rapprochement, #481) : la plus petite par son identifiant, quel que soit l'ordre des lignes.
  const reprises = reprisesDuFlux(ledger, flow.id);
  const dates = occurrenceDates(ledger, flow, reprises);
  for (const o of reprises.sort(parId).reverse()) takers.set(dates.get(o.plannedDate!)!, o);
  const opening = ledger.accounts.find((a) => a.id === flow.accountId)?.openingDate;
  const out: FlowOccurrence[] = [];
  for (const d of validOccurrences(flow, from, to)) {
    const windowEnd = addDays(d, flow.dateWindowDays);
    const op = takers.get(d);
    const proposees = proposals.get(occurrenceKey(flow.id, d));
    if (op) out.push({ date: d, windowEnd, status: 'pointee', operationId: op.id });
    else if (proposees?.some((p) => p.retained)) out.push({ date: d, windowEnd, status: 'aConfirmer', proposals: proposees });
    else {
      const status = windowEnd >= connu ? 'attendue' : 'nonRecue';
      // Rien ne peut manquer avant l'ouverture du compte (#830).
      if (status === 'nonRecue' && opening !== undefined && d < opening) continue;
      out.push({ date: d, windowEnd, status, ...(status === 'attendue' && windowEnd < asOf ? { knownUntil: connu } : {}), ...(proposees?.length ? { proposals: proposees } : {}) });
    }
  }
  return out;
}

/**
 * Ce qui compte, parmi les occurrences d'un flux (D12, D88) — un seul calcul, pour le solde prévu
 * (`withPlannedOperations`) comme pour ce qui n'est pas reçu (`notReceivedFlows`, `missingFlows`) :
 * - une occurrence reprise par une opération (son flux et sa date, `Operation.plannedFlowId` et
 *   `plannedDate`) ne compte plus, l'opération compte à sa place ;
 * - une occurrence à confirmer, pour laquelle les calculs retiennent une opération qui se propose
 *   (`occurrenceProposals`), ne compte pas non plus, l'opération proposée compte déjà à sa date, et n'est
 *   pas « attendue, non reçue » (#512, points 5 et 6) ; une occurrence pour laquelle des opérations se
 *   proposent sans qu'aucune ne soit retenue pour elle compte comme sans proposition (#539, point 5) ;
 * - sur un compte suivi (`tracksOperations`), une occurrence sans reprise dont la fenêtre se ferme avant
 *   la date jusqu'à laquelle le compte est connu (`knownUntil`, #600) est « attendue, non reçue », et ne
 *   compte plus ;
 * - sur un compte sans suivi (U1), rien ne se confronte : toute autre occurrence compte à sa date ;
 * - un revenu saisonnier compte pour ce que ses saisons laissent attendre (`FlowOccurrence.amount`, #626).
 */
export function flowOccurrencesThatCount(
  ledger: Ledger,
  flow: PlannedFlow,
  from: ISODate,
  to: ISODate,
  asOf: ISODate,
  tracked: boolean = tracksOperations(ledger, flow.accountId),
  proposals: Map<string, OccurrenceProposal[]> = occurrenceProposals(ledger),
): { counted: FlowOccurrence[]; notReceived: FlowOccurrence[] } {
  const counted: FlowOccurrence[] = [];
  const notReceived: FlowOccurrence[] = [];
  for (const o of flowOccurrences(ledger, flow, from, to, asOf, proposals)) {
    if (o.status === 'pointee' || o.status === 'aConfirmer') continue;
    if (o.status === 'nonRecue' && tracked) notReceived.push(o);
    else counted.push(o);
  }
  return { counted, notReceived };
}

// ---------------------------------------------------------------------------
// Arrivées hors de la fenêtre (#951)
// ---------------------------------------------------------------------------

/** Une opération répond à une occurrence non reçue à ce nombre de jours au plus de sa date : la demi-période d'un flux mensuel (#951, D12). */
export const OUTSIDE_WINDOW_DAYS = 15;

/** Une opération qui répond à une occurrence non reçue, hors de sa fenêtre (#951). */
export interface OutsideWindowOperation {
  operationId: Id;
  operationLabel: string;
  operationDate: ISODate;
  operationAmount: Cents;
  /** L'écart en jours, en valeur absolue, avec l'occurrence. */
  days: number;
  /** Le montant de l'opération moins celui du flux, quand il sort de sa tolérance. */
  gap?: Cents;
}

/** Une occurrence non reçue à laquelle une opération répond, la plus proche en jours d'abord (#951). */
export interface OutsideWindowFlow extends Omit<MissingFlow, 'proposals'> {
  operations: OutsideWindowOperation[];
}

/**
 * Les opérations qui répondent aux occurrences non reçues d'un flux entre `from` et `to`, lues à `asOf`, par date
 * d'occurrence (#951, D12) : importée, du compte et du sens du flux, qui peut encore reprendre une occurrence, que le
 * motif du flux reconnaît, datée au plus tard à `asOf`, hors de la fenêtre, à `OUTSIDE_WINDOW_DAYS` jours au plus,
 * sans autre occurrence non reçue du flux plus proche d'elle, et qui ne se propose à aucune autre occurrence. Son
 * montant ne compte pas. Rien ne se propose ni ne se lie : l'état de l'occurrence ne change pas.
 */
export function outsideWindowOperations(
  ledger: Ledger,
  flow: PlannedFlow,
  from: ISODate,
  to: ISODate,
  asOf: ISODate,
  proposals: Map<string, OccurrenceProposal[]> = occurrenceProposals(ledger),
): Map<ISODate, OutsideWindowOperation[]> {
  const out = new Map<ISODate, OutsideWindowOperation[]>();
  const motif = readLabelPattern(flow.labelPattern);
  if (!motif || !tracksOperations(ledger, flow.accountId)) return out;
  // Une occurrence plus proche de l'opération est au plus à deux fois cette distance de celle qu'on lit.
  const autour = 2 * OUTSIDE_WINDOW_DAYS;
  const nonRecues = flowOccurrences(ledger, flow, addDays(from, -autour), addDays(to, autour), asOf, proposals).flatMap((o) => (o.status === 'nonRecue' ? [o.date] : []));
  if (!nonRecues.some((d) => d >= from && d <= to)) return out;
  const lu = lectureUnie(ledger);
  const reconnait = labelMatcher(motif);
  const { resumed } = occurrenceIndex(lu);
  let propositions: MatchProposal[] | undefined;
  for (const op of alive(lu.operations)) {
    if (op.origin !== 'imported' || op.accountId !== flow.accountId || Math.sign(op.amount) !== Math.sign(flow.amount) || op.date > asOf) continue;
    if (isLocked(op) || op.oneOff || resumesSomething(op) || resumed.has(op.id)) continue;
    const jours = (d: ISODate) => Math.abs(diffDays(d, op.date));
    const plusPres = Math.min(...nonRecues.map(jours));
    if (plusPres > OUTSIDE_WINDOW_DAYS || plusPres <= flow.dateWindowDays || !reconnait(op)) continue;
    for (const d of nonRecues) {
      if (d < from || d > to || jours(d) !== plusPres) continue;
      const cle = occurrenceKey(flow.id, d);
      if ((propositions ??= toutesLesPropositions(ledger)).some((p) => p.operationId === op.id && occurrenceKey(p.flowId, p.expectedDate) !== cle)) continue;
      const lue: OutsideWindowOperation = {
        operationId: op.id,
        operationLabel: shownLabel(op),
        operationDate: op.date,
        operationAmount: op.amount,
        days: plusPres,
        ...(amountWithinTolerance(flow, op.amount).ok ? {} : { gap: op.amount - flow.amount }),
      };
      out.set(d, [...(out.get(d) ?? []), lue]);
    }
  }
  for (const l of out.values()) l.sort((a, b) => a.days - b.days || a.operationDate.localeCompare(b.operationDate) || a.operationId.localeCompare(b.operationId));
  return out;
}

/** Ces occurrences d'un flux, celles qui ne sont pas reçues avec les opérations qui y répondent hors de la fenêtre (#951) : leur état ne change pas. */
export function withOutsideWindow(ledger: Ledger, flow: PlannedFlow, occurrences: FlowOccurrence[], asOf: ISODate): FlowOccurrence[] {
  const dates = occurrences.flatMap((o) => (o.status === 'nonRecue' ? [o.date] : []));
  if (!dates.length) return occurrences;
  const reponses = outsideWindowOperations(ledger, flow, dates[0]!, dates.at(-1)!, asOf);
  return occurrences.map((o) => (o.status === 'nonRecue' && reponses.has(o.date) ? { ...o, outsideWindow: reponses.get(o.date)! } : o));
}

/** Les occurrences attendues, non reçues entre `from` et `asOf` auxquelles une opération répond hors de la fenêtre (#951) : elles se disent autrement que « non reçues ». */
export function outsideWindowFlows(ledger: Ledger, from: ISODate, asOf: ISODate): OutsideWindowFlow[] {
  return selonReponse(ledger, from, asOf).flatMap(({ m: { proposals: _, ...m }, operations }) => (operations ? [{ ...m, operations }] : []));
}

/** Occurrences de flux attendues, non reçues entre `from` et `asOf`, sauf celles auxquelles une opération répond hors de la fenêtre (`outsideWindowFlows`, #951). */
export function missingFlows(ledger: Ledger, from: ISODate, asOf: ISODate): MissingFlow[] {
  return selonReponse(ledger, from, asOf).flatMap(({ m, operations }) => (operations ? [] : [m]));
}

function selonReponse(ledger: Ledger, from: ISODate, asOf: ISODate): Array<{ m: MissingFlow; operations?: OutsideWindowOperation[] }> {
  const toutes = notReceivedFlows(ledger, from, asOf);
  const flows = new Map(ledger.plannedFlows.map((f) => [f.id, f]));
  const parFlux = new Map([...new Set(toutes.map((m) => m.flowId))].map((id) => [id, outsideWindowOperations(ledger, flows.get(id)!, from, asOf, asOf)]));
  return toutes.map((m) => {
    const operations = parFlux.get(m.flowId)!.get(m.expectedDate);
    return { m, ...(operations ? { operations } : {}) };
  });
}

/** Toutes les occurrences de flux dont l'état est « attendue, non reçue » entre `from` et `asOf` (`flowOccurrencesThatCount`), qu'une opération y réponde hors de la fenêtre ou non. */
export function notReceivedFlows(ledger: Ledger, from: ISODate, asOf: ISODate): MissingFlow[] {
  const out: MissingFlow[] = [];
  const accounts = new Set(alive(ledger.accounts).map((a) => a.id));
  const proposals = occurrenceProposals(ledger);
  for (const f of alive(ledger.plannedFlows)) {
    if (!accounts.has(f.accountId)) continue;
    for (const o of flowOccurrencesThatCount(ledger, f, from, asOf, asOf, undefined, proposals).notReceived)
      out.push({ flowId: f.id, name: f.name, expectedDate: o.date, amount: f.amount, windowEnd: o.windowEnd, ...(o.proposals?.length ? { proposals: o.proposals } : {}) });
  }
  return out.sort((a, b) => (a.expectedDate < b.expectedDate ? 1 : a.expectedDate > b.expectedDate ? -1 : 0));
}

/**
 * Les occurrences « à confirmer » qui seraient « attendues, non reçues » sans la proposition (#836) : entre `from` et
 * `asOf`, fenêtre close avant la date jusqu'à laquelle le compte est connu, et pas avant son ouverture (#830). Leur état
 * ne change pas : elles se signalent seulement avec ce qui se propose pour elles.
 */
export function doubtedOccurrences(ledger: Ledger, from: ISODate, asOf: ISODate): MissingFlow[] {
  const out: MissingFlow[] = [];
  const accounts = new Map(alive(ledger.accounts).map((a) => [a.id, a]));
  const proposals = occurrenceProposals(ledger);
  for (const f of alive(ledger.plannedFlows)) {
    const account = accounts.get(f.accountId);
    const known = account && knownUntil(ledger, f.accountId, asOf);
    if (!known) continue;
    for (const o of flowOccurrences(ledger, f, from, asOf, asOf, proposals))
      if (o.status === 'aConfirmer' && o.windowEnd < known && !(account.openingDate !== undefined && o.date < account.openingDate))
        out.push({ flowId: f.id, name: f.name, expectedDate: o.date, amount: f.amount, windowEnd: o.windowEnd, proposals: o.proposals! });
  }
  return out.sort((a, b) => (a.expectedDate < b.expectedDate ? 1 : a.expectedDate > b.expectedDate ? -1 : 0));
}

// ---------------------------------------------------------------------------
// Pipeline après import
// ---------------------------------------------------------------------------

/** Une opération que cet import a rapprochée d'office (D12), avec le flux et l'occurrence qu'elle reprend (#510). */
export interface AutoMatchedOperation {
  operationId: Id;
  date: ISODate;
  label: string;
  amount: Cents;
  flowId: Id;
  flowName: string;
  /** Date prévue de l'occurrence rapprochée. */
  expectedDate: ISODate;
}

export interface PipelineReport {
  /** Les virements internes appariés à cet import, par leur destination connue (#488, point 2). */
  transfersPaired: number;
  /** Les paires de virement interne à confirmer, après cet import (#488, points 3 et 7). */
  transferProposals: number;
  /** Les opérations proposées comme virement avec un compte du foyer que leur libellé désigne, après cet import (#533, point 10). */
  transferAccountProposals: number;
  tirelireTransfers: number;
  autoMatched: number;
  /** Ce que compte `autoMatched`, opération par opération (#510). */
  autoMatchedList: AutoMatchedOperation[];
  proposals: MatchProposal[];
  ruled: number;
}

/**
 * Enchaîne les étapes automatiques sur un grand livre déjà enrichi des nouvelles
 * opérations, et rend un patch cumulé ainsi qu'un rapport. `apply` reçoit chaque
 * patch intermédiaire pour que les étapes suivantes voient le résultat des précédentes. `sansRapprochement` :
 * les opérations que cet import fait rapprocher une copie d'une autre source, qu'il ne rapproche d'office de
 * rien d'autre (#577, point 5).
 */
export function runPipeline(ledger: Ledger, from: ISODate, to: ISODate, apply: (p: Patch) => Ledger, sansRapprochement: ReadonlySet<Id> = new Set()): PipelineReport {
  let l = ledger;
  const t = pairInternalTransfers(l);
  l = apply(t);
  const e = matchTirelireTransfers(l);
  l = apply(e);
  const proposals = proposeMatches(l, from, to).map((p) => (sansRapprochement.has(p.operationId) ? { ...p, auto: false } : p));
  const autoMatchedList: AutoMatchedOperation[] = [];
  for (const m of proposals.filter((p) => p.auto)) {
    const o = l.operations.find((x) => x.id === m.operationId);
    const f = l.plannedFlows.find((x) => x.id === m.flowId);
    const p = applyMatch(l, m);
    l = apply(p);
    if (o && f && p.operations.length)
      autoMatchedList.push({ operationId: o.id, date: o.date, label: shownLabel(o), amount: o.amount, flowId: f.id, flowName: f.name, expectedDate: m.expectedDate });
  }
  // Une opération que l'ordre d'un compte vient de reprendre a désormais sa destination connue.
  const t2 = pairInternalTransfers(l);
  if (t2.operations.length) l = apply(t2);
  const avantPassage = l;
  const r = applyAutomations(l);
  l = apply(r);
  return {
    transfersPaired: (t.operations.length + t2.operations.length) / 2,
    transferProposals: proposeInternalTransfers(l).length,
    transferAccountProposals: transferDoubts(l).length,
    tirelireTransfers: e.operations.length,
    autoMatched: autoMatchedList.length,
    autoMatchedList,
    proposals: proposals.filter((p) => !p.auto),
    // Une opération que les automatismes n'ont fait que nommer n'en est pas classée (#1052, D22).
    ruled: avantPassage.automations.some((a) => !a.deletedAt && a.action.userLabel !== undefined) ? previewAutomations(avantPassage).filter((d) => d.reclassified).length : r.operations.length,
  };
}

/** Applique un patch à un grand livre en mémoire (nouvel objet). */
export function applyPatchToLedger(ledger: Ledger, patch: Patch): Ledger {
  const ops = new Map(ledger.operations.map((o) => [o.id, o]));
  for (const o of patch.operations) ops.set(o.id, o);
  const subs = new Map(ledger.subOperations.map((a) => [a.id, a]));
  // Le fichier garde ce qu'une part a d'inconnu, qui que ce soit qui la réécrive (D100).
  for (const a of patch.subOperations) subs.set(a.id, gardeInconnu(subs.get(a.id), a));
  for (const id of patch.removedSubOperations ?? []) subs.delete(id);
  const next: Ledger = { ...ledger, operations: [...ops.values()], subOperations: [...subs.values()] };
  if (!patch.distinctPairs?.length && !patch.removedDistinctPairs?.length) return next;
  const paires = new Map((ledger.distinctPairs ?? []).map((p) => [p.id, p]));
  for (const p of patch.distinctPairs ?? []) paires.set(p.id, p);
  for (const id of patch.removedDistinctPairs ?? []) paires.delete(id);
  return { ...next, distinctPairs: [...paires.values()] };
}
