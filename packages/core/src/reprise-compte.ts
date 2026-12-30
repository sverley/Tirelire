/**
 * Reprendre sur le compte principal les tirelires d'un compte réel (#514, D38) : leur placement, les retours de ce
 * compte et les factures qu'ils ont remboursées, les ordres permanents que le budget ne demande plus, et ce qui est
 * à faire chez la banque.
 *
 * Aucun calcul propre du plan ni du suivi (principe 13) : les ordres se comparent, et l'argent à ramener se lit,
 * comme au Plan et à « À ajuster », sur le grand livre où les lignes cochées sont écrites. L'histoire ne se réécrit
 * pas : ce qui dort encore sur le compte y reste jusqu'à ce qu'il soit viré.
 *
 * Rien ne s'écrit ici (I10) : la lecture rend l'écriture de ce qu'elle montre (`writeConsolidation`).
 */
import { adjustmentSubjectAnswerId } from './ajustements.js';
import { indexLedger, lineEffects, tirelireBalance, tirelireComponents, type LedgerIndex, type TirelireEntry } from './balances.js';
import { closedAccountRemainders } from './comptes-clos.js';
import { placementAdjustments } from './contredits.js';
import { lectureUnie, surLectureUnie } from './copies.js';
import { diffDays } from './dates.js';
import { endStandingOrder } from './division-ordres.js';
import { orderInstruction, recordedOrders } from './ecran-plan.js';
import { writeEcriture } from './ecran-operations.js';
import { editDivision, type SubOperationDraft } from './edit.js';
import { normalizeLabel } from './ids.js';
import { applyPatchToLedger, emptyPatch, type Patch } from './matching.js';
import { adjustmentAnswerId, alive, countedOperations, isLocked, realizedOccurrence, standingOrderTarget, validityState, shownLabel, type Account, type AdjustmentAnswer, type Cents, type Id, type ISODate, type Ledger, type Operation, type PlacementPart, type PlannedFlow, type SubOperation, type Tirelire } from './model.js';
import { computePlan, surplusReading } from './plan.js';
import { ventilationsProtegees } from './protection.js';
import { estRepartie, transferPairs } from './repartition-virement.js';
import { transferDoubts } from './retours-virement.js';
import type { LedgerStore } from './store.js';
import { countedLines, liveSubOperations, type CountedLine } from './suboperations.js';
import { lowestHeld, unlockedTransferSplit, withProposedSplits, withZeroOpening } from './virement-cumule.js';

/** Au plus tant de jours entre un retour et la facture qu'il rembourse. */
const JOURS_FACTURE = 31;

/** Ce que l'utilisateur change à la proposition ; absent, la ligne reste telle que proposée. */
export interface ConsolidationChoices {
  /** Les tirelires cochées ou décochées, par leur identifiant. */
  tirelires?: Record<Id, boolean>;
  /** Les retours cochés ou décochés, et la tirelire choisie à la place de celle qui se propose, par l'identifiant de l'opération. */
  returns?: Record<Id, { checked?: boolean; tirelireId?: Id }>;
}

/** Une tirelire placée sur le compte, et le placement qu'elle prendrait. */
export interface ConsolidationTirelire {
  tirelireId: Id;
  tirelireName: string;
  checked: boolean;
  placement: PlacementPart[];
  /** Absent : un montant fixe et un pourcentage ne se réunissent pas, et la ligne ne se coche pas. */
  proposedPlacement?: PlacementPart[];
}

/** La part qu'un retour donne à une tirelire, en positif : ce qu'il lui reprend sur le compte. */
export interface ConsolidationPart {
  tirelireId: Id;
  tirelireName: string;
  amount: Cents;
}

/** Un retour du compte vers le compte principal, confirmé et sans répartition. */
export interface ConsolidationReturn {
  operationId: Id;
  label: string;
  date: ISODate;
  amount: Cents;
  checked: boolean;
  /** Cochée, la ligne n'écrirait rien : elle ne se coche pas, tant qu'une autre tirelire n'est pas choisie. */
  nothingToWrite?: true;
  /** La facture qu'il rembourse ; `assigned` : elle a déjà sa tirelire, et ne change pas. */
  expense?: { operationId: Id; label: string; date: ISODate; assigned?: true };
  /** Plusieurs factures lui répondent également : aucune n'est retenue. */
  severalExpenses?: true;
  /** La tirelire trouvée, ou choisie ; absente, `parts` est la répartition que l'application proposerait (#823). */
  tirelireId?: Id;
  /** Les tirelires du compte entre lesquelles choisir ; vide quand la facture en porte déjà une. */
  options: Array<{ tirelireId: Id; tirelireName: string }>;
  parts: ConsolidationPart[];
  /** Ce qui reste sans part : `fromUnallocated`, de l'argent non affecté du compte, et le reste, que ses tirelires ne tiennent pas. */
  withoutPart: Cents;
  fromUnallocated: Cents;
}

/** Un ordre permanent vers le compte, au montant d'un virement. */
export interface ConsolidationOrder {
  flowId: Id;
  name: string;
  /** Son libellé chez la banque ; absent quand il n'en a pas de simple. */
  label?: string;
  amount: Cents;
}

/** La reprise d'un compte, telle que le panneau la montre ; ce qui suit les lignes se lit comme si celles qui sont cochées étaient écrites. */
export interface Consolidation {
  accountId: Id;
  accountName: string;
  principalId: Id;
  principalName: string;
  /** La date de lecture. */
  date: ISODate;
  tirelires: ConsolidationTirelire[];
  returns: ConsolidationReturn[];
  /** Les virements avec ce compte qui attendent d'être confirmés (#533) : ils ne se proposent pas ici. */
  toConfirm: number;
  /** Le solde, à la date de lecture, de chaque tirelire que les lignes cochées touchent. */
  balances: Array<{ tirelireId: Id; tirelireName: string; before: Cents; after: Cents }>;
  /** Les ordres que le budget ne demande plus : ils s'arrêtent ici, et sont à supprimer chez la banque. */
  endedOrders: ConsolidationOrder[];
  /** Ceux qu'il demande encore, à un autre montant ; plusieurs ordres qui ne se lisent pas un par un se comparent en somme, par mois. */
  changedOrders: Array<{ flowIds: Id[]; names: string[]; amount: Cents; requested: Cents }>;
  /**
   * Ce qui sera à ramener du compte : la part de chaque tirelire, et le non affecté à rapatrier. `estimated` : un solde
   * est inconnu (#535), et les parts se lisent sur les seuls virements ; `enterBalance` : les comptes dont le saisir.
   */
  toReturn: { total: Cents; parts: ConsolidationPart[]; unallocated: Cents; estimated: boolean; enterBalance: Array<{ accountId: Id; accountName: string }> };
  /** Les flux qui se paient encore de ce compte. */
  flows: Array<{ flowId: Id; name: string; amount: Cents }>;
  /** Ce que les retours cochés gardent sans part et que les tirelires ne tiennent pas : un solde de départ manque peut-être. */
  missing: Cents;
  /** Les tirelires pour lesquelles la reprise répond « je vais les virer » (#930) : la question ne se pose pas aussitôt. La valeur enregistrée reste `refused`. */
  refused: Array<{ tirelireId: Id; tirelireName: string }>;
  /** Ce que « Enregistrer » écrira ; absent quand rien n'est coché. */
  write?: ConsolidationWrite;
}

/** Ce que la reprise écrit, ensemble. */
export interface ConsolidationWrite {
  tirelires: Tirelire[];
  patch: Patch;
  plannedFlows: PlannedFlow[];
  /** Les ordres sans passé, à supprimer. */
  removedFlows: Id[];
  answers: AdjustmentAnswer[];
}

// ── Les tirelires (point 3) ───────────────────────────────────────────────────────────────────

/** Le placement sans le compte `de`, sa part passée au compte `vers` ; rien quand les deux parts ne se réunissent pas. */
function placementRepris(placement: PlacementPart[], de: Id, vers: Id): PlacementPart[] | undefined {
  if (placement.every((p) => p.accountId === de || p.accountId === vers)) return [{ accountId: vers, share: { kind: 'variable' } }];
  let reunie: PlacementPart['share'] | undefined;
  for (const { accountId, share } of placement) {
    if (accountId !== de && accountId !== vers) continue;
    if (!reunie) reunie = share;
    else if (reunie.kind === 'variable' || share.kind === 'variable') reunie = { kind: 'variable' };
    else if (reunie.kind === 'fixed' && share.kind === 'fixed') reunie = { kind: 'fixed', amount: reunie.amount + share.amount };
    // Deux pourcentages décimaux s'additionnent sans la poussière du calcul en virgule flottante.
    else if (reunie.kind === 'percent' && share.kind === 'percent') reunie = { kind: 'percent', pct: Math.round((reunie.pct + share.pct) * 1e6) / 1e6 };
    else return undefined;
  }
  const place = placement.findIndex((p) => p.accountId === de || p.accountId === vers);
  return placement.flatMap((p, i) => (i === place ? [{ accountId: vers, share: reunie! }] : p.accountId === de || p.accountId === vers ? [] : [p]));
}

// ── Les retours et leurs factures (points 4 à 7) ──────────────────────────────────────────────

const mots = (texte: string): string[] => normalizeLabel(texte).split(' ').filter(Boolean);

/** Les tirelires dont le nom se lit dans le libellé : tous ses mots en sont des mots. */
function nommees(o: Operation, tirelires: Tirelire[]): Tirelire[] {
  const lus = new Set(mots(`${o.label} ${o.details ?? ''}`));
  return tirelires.filter((e) => {
    const siens = mots(e.name);
    return siens.length > 0 && siens.every((m) => lus.has(m));
  });
}

const seule = <T>(xs: T[]): T | undefined => (xs.length === 1 ? xs[0] : undefined);

/** Une ligne de retour avant de lire ce qu'elle écrirait : la facture et la tirelire ne dépendent d'aucun choix. */
interface Retour {
  op: Operation;
  subs: SubOperation[];
  facture?: { op: Operation; subs: SubOperation[]; tirelireId?: Id };
  plusieurs?: true;
  tirelireId?: Id;
}

/** Le grand livre uni, et ce que chaque ligne en lit. */
interface Lecture {
  ledger: Ledger;
  idx: LedgerIndex;
  compte: Account;
  principal: Account;
  /** Les tirelires placées sur le compte, ou qui y tiennent quelque chose à la date de lecture. */
  tirelires: Tirelire[];
}

/** Rien quand le compte ne se reprend pas (point 1) : le compte principal, un compte tiers, ou un compte sans tirelire. */
function lire(ledger: Ledger, accountId: Id, today: ISODate): Lecture | undefined {
  const uni = lectureUnie(ledger);
  const compte = alive(uni.accounts).find((a) => a.id === accountId);
  const principal = alive(uni.accounts).find((a) => a.kind === 'principal');
  if (!compte || !principal || compte.id === principal.id || compte.tracksSettlement || !alive(uni.tirelires).length) return undefined;
  const idx = indexLedger(uni);
  const tirelires = alive(uni.tirelires).filter((e) => e.placement.some((p) => p.accountId === compte.id) || (tirelireComponents(e, idx, today).get(compte.id) ?? 0) > 0);
  return tirelires.length ? { ledger: uni, idx, compte, principal, tirelires } : undefined;
}

/** Les retours à reprendre, du plus ancien au plus récent, chacun avec sa facture et sa tirelire. */
function retours({ ledger, idx, compte, principal, tirelires }: Lecture, today: ISODate): Retour[] {
  const comptent = new Map(countedOperations(ledger.operations).map((o) => [o.id, o]));
  const paires = transferPairs(comptent.values());
  const parId = new Map(alive(ledger.operations).map((o) => [o.id, o]));
  const depuis = [...comptent.values()].filter((o) => o.origin === 'imported' && o.accountId === principal.id && o.amount > 0 && o.date <= today && o.transferAccountId === compte.id);
  if (!depuis.length) return [];
  const subs = new Map<Id, SubOperation[]>();
  for (const s of liveSubOperations(ledger.subOperations, new Set(comptent.keys()))) subs.set(s.operationId, [...(subs.get(s.operationId) ?? []), s]);
  const lignes = (o: Operation) => countedLines(o, subs.get(o.id) ?? []);
  const repartie = (o: Operation) => estRepartie(lignes(o), idx.tireliresById);
  const cotes = (o: Operation) => [o, comptent.get(paires.get(o.id) ?? '')].filter((x): x is Operation => !!x);
  depuis.sort((a, b) => a.date.localeCompare(b.date) || (a.id < b.id ? -1 : 1));

  const siennes = new Map(tirelires.map((e) => [e.id, e]));
  const montants = new Set(depuis.map((o) => o.amount));
  // Une dépense s'y lit comme les calculs la lisent : une opération qui se propose comme virement (#533) n'en est pas une.
  const depenses = [...idx.operationsById.values()].flatMap((o) => {
    if (o.accountId !== principal.id || o.amount >= 0 || o.transferAccountId || o.date > today || !montants.has(-o.amount)) return [];
    const parts = lignes(o);
    if (parts.length !== 1) return [];
    const tirelireId = parts[0]!.tirelireId && idx.tireliresById.has(parts[0]!.tirelireId) ? parts[0]!.tirelireId : undefined;
    if (tirelireId ? !siennes.has(tirelireId) : ventilationsProtegees(subs.get(o.id) ?? []).size) return [];
    return [{ op: ledger.operations.find((x) => x.id === o.id)!, subs: subs.get(o.id) ?? [], ...(tirelireId ? { tirelireId } : {}) }];
  });
  const prises = new Set<Id>();
  const ecart = (f: { op: Operation }, r: Operation) => Math.abs(diffDays(f.op.date, r.date));
  const proches = (r: Operation) => depenses.filter((f) => !prises.has(f.op.id) && f.op.amount === -r.amount && ecart(f, r) <= JOURS_FACTURE);

  // Une facture ne sert qu'à un retour, déjà réparti ou non : celle d'une reprise précédente n'est plus à rembourser.
  for (const r of depuis) {
    const donnees = cotes(r).filter(repartie).flatMap((o) => lignes(o).flatMap((x) => x.tirelireId ?? []));
    const f = proches(r).filter((x) => x.tirelireId && donnees.includes(x.tirelireId)).sort((x, y) => ecart(x, r) - ecart(y, r))[0];
    if (f) prises.add(f.op.id);
  }

  const out: Retour[] = [];
  for (const r of depuis) {
    const deux = cotes(r);
    if (deux.some((o) => repartie(o) || realizedOccurrence(o, parId) || ventilationsProtegees(subs.get(o.id) ?? []).size)) continue;
    const ouvertes = tirelires.filter((e) => e.openingDate <= r.date);
    if (!ouvertes.length) continue;
    const nommee = seule(nommees(r, ouvertes));
    const candidates = proches(r)
      .filter((f) => {
        const pour = f.tirelireId ? [siennes.get(f.tirelireId)!] : nommee ? [nommee] : ouvertes;
        return pour.some((e) => e.openingDate <= f.op.date && e.openingDate <= r.date);
      })
      .map((f) => ({ f, rang: f.tirelireId || (nommee && nommees(f.op, ouvertes).includes(nommee)) ? 0 : 1, jours: ecart(f, r) }))
      .sort((x, y) => x.rang - y.rang || x.jours - y.jours);
    const [une, autre] = candidates;
    const plusieurs = !!une && !!autre && une.rang === autre.rang && une.jours === autre.jours;
    const facture = plusieurs ? undefined : une?.f;
    if (facture) prises.add(facture.op.id);
    const tirelireId = facture?.tirelireId ?? nommee?.id ?? (facture && seule(nommees(facture.op, ouvertes.filter((e) => e.openingDate <= facture.op.date)))?.id);
    out.push({ op: ledger.operations.find((o) => o.id === r.id)!, subs: subs.get(r.id) ?? [], ...(facture ? { facture } : {}), ...(plusieurs ? { plusieurs } : {}), ...(tirelireId ? { tirelireId } : {}) });
  }
  return out;
}

/** La ventilation de l'opération où ces parts, en positif, vont à leurs tirelires : chaque ligne garde sa catégorie, le reste n'a pas de tirelire. */
function ventilation(op: Operation, subs: SubOperation[], parts: ConsolidationPart[]): SubOperationDraft[] {
  const sens = Math.sign(op.amount);
  const file = parts.map((p) => ({ ...p }));
  return countedLines(op, subs).flatMap((ligne) => {
    const source = subs.find((s) => s.id === ligne.subOperationId);
    const garde = { ...(ligne.categoryId ? { categoryId: ligne.categoryId } : {}), ...(source?.date ? { date: source.date } : {}) };
    const out: SubOperationDraft[] = [];
    let reste = ligne.amount * sens;
    while (reste > 0 && file.length) {
      const p = file[0]!;
      const montant = Math.min(reste, p.amount);
      if (montant > 0) out.push({ ...garde, tirelireId: p.tirelireId, share: { kind: 'fixed', amount: sens * montant } });
      reste -= montant;
      if (!(p.amount -= montant)) file.shift();
    }
    // Sans catégorie, le reste d'une opération n'a pas besoin d'une part : il est son non affecté (D27).
    if (reste !== 0 && source) out.push({ ...garde, share: { kind: 'fixed', amount: sens * reste } });
    if (source && !source.parentId && out[0]) out[0].id = source.id;
    return out;
  });
}

/** La même dépense, d'une seule part, sur cette tirelire : elle garde sa catégorie et ce que sa part porte. */
function factureDonnee(subs: SubOperation[], ligne: CountedLine, tirelireId: Id): SubOperationDraft[] {
  const source = subs.find((s) => s.id === ligne.subOperationId);
  return [{ ...(source && !source.parentId ? { id: source.id } : {}), ...(ligne.categoryId ? { categoryId: ligne.categoryId } : {}), ...(source?.date ? { date: source.date } : {}), ...(source?.replenishment ? { replenishment: source.replenishment } : {}), tirelireId, share: source && !source.parentId ? source.share : { kind: 'variable' } }];
}

/** L'index, une opération ayant pris ces parts : les autres tirelires n'en changent pas. */
function avecEcritures(idx: LedgerIndex, op: Operation, parts: Array<{ tirelireId: Id; amount: Cents }>): LedgerIndex {
  const entriesByTirelire = new Map(idx.entriesByTirelire);
  const timelines = new Map(idx.timelines);
  for (const { tirelireId, amount } of parts) {
    const line: CountedLine = { id: `${op.id}:${tirelireId}`, operationId: op.id, amount: Math.sign(op.amount) * amount, date: op.date, tirelireId };
    const effects = lineEffects(op, line);
    const entry: TirelireEntry = { operation: op, line, date: op.date, effects, effect: effects.reduce((s, x) => s + x.amount, 0) };
    entriesByTirelire.set(tirelireId, [...(entriesByTirelire.get(tirelireId) ?? []), entry].sort((a, b) => a.date.localeCompare(b.date)));
    timelines.delete(tirelireId);
  }
  return { ...idx, entriesByTirelire, timelines };
}

/** Les lignes des retours, chacune lue comme si celles qui sont cochées avant elle étaient écrites, et ce qu'elles écrivent. */
function lireRetours(l: Lecture, today: ISODate, choix: NonNullable<ConsolidationChoices['returns']>, premiere = false): { lignes: ConsolidationReturn[]; patch: Patch; ledger: Ledger } {
  const { compte, tirelires } = l;
  const nom = new Map(alive(l.ledger.tirelires).map((e) => [e.id, e.name]));
  const siens = retours(l, today);
  const enAttente = new Set(siens.map((r) => r.op.id));
  let { idx, ledger } = l;
  const patch: Patch & { removedSubOperations: Id[] } = { operations: [], subOperations: [], removedSubOperations: [] };
  const lignes: ConsolidationReturn[] = [];
  const ecrire = (p: Patch) => {
    patch.operations.push(...p.operations);
    patch.subOperations.push(...p.subOperations);
    patch.removedSubOperations.push(...(p.removedSubOperations ?? []));
    ledger = applyPatchToLedger(ledger, p);
  };
  for (const r of siens) {
    const { op } = r;
    const options = r.facture?.tirelireId ? [] : tirelires.filter((e) => e.openingDate <= op.date).map((e) => ({ tirelireId: e.id, tirelireName: e.name }));
    const choisie = options.find((o) => o.tirelireId === choix[op.id]?.tirelireId)?.tirelireId;
    const tirelireId = choisie ?? r.tirelireId;
    // Une facture d'avant l'ouverture de la tirelire choisie ne se propose pas pour elle.
    const facture = r.facture && tirelireId && l.idx.tireliresById.get(tirelireId)!.openingDate > r.facture.op.date ? undefined : r.facture;
    const aDonner = !!facture && !facture.tirelireId && !!tirelireId;
    const idxFacture = aDonner ? avecEcritures(idx, facture.op, [{ tirelireId, amount: -facture.op.amount }]) : idx;
    const tenu = (id: Id) => lowestHeld(idxFacture, l.idx.tireliresById.get(id)!, compte.id, op.date, today);

    let parts: ConsolidationPart[];
    let fromUnallocated = 0;
    let sure = true;
    if (tirelireId) parts = [{ tirelireId, tirelireName: nom.get(tirelireId)!, amount: Math.min(op.amount, tenu(tirelireId)) }];
    else {
      // Les autres retours du panneau n'y comptent que s'ils sont cochés, et déjà écrits ici.
      const autres = (o: Operation) => o.id !== op.id && enAttente.has(o.id) && !isLocked(o);
      const split = unlockedTransferSplit(ledger.operations.some(autres) ? { ...ledger, operations: ledger.operations.map((o) => (autres(o) ? { ...o, state: 'locked' as const } : o)) } : ledger, op.id, today);
      parts = (split?.parts ?? []).map(({ tirelireId: id, tirelireName, amount }) => ({ tirelireId: id, tirelireName, amount }));
      fromUnallocated = split?.takenBack?.fromUnallocated ?? 0;
      sure = !!split && split.takenBack?.uncovered === 0 && split.parts.every((p) => p.amount <= (p.toReturn ?? 0));
    }
    parts = parts.filter((p) => p.amount > 0);
    const rien = !parts.length && !aDonner;
    // Rien à écrire, quelle que soit la tirelire choisie : le retour ne se propose pas.
    if (rien && !options.some((o) => tenu(o.tirelireId) > 0)) continue;
    const checked = !rien && (choix[op.id]?.checked ?? (sure || !!choisie));
    lignes.push({
      operationId: op.id,
      label: shownLabel(op),
      date: op.date,
      amount: op.amount,
      checked,
      ...(rien ? { nothingToWrite: true as const } : {}),
      ...(facture ? { expense: { operationId: facture.op.id, label: shownLabel(facture.op), date: facture.op.date, ...(facture.tirelireId ? { assigned: true as const } : {}) } } : {}),
      ...(r.plusieurs ? { severalExpenses: true as const } : {}),
      ...(tirelireId ? { tirelireId } : {}),
      options,
      parts,
      withoutPart: op.amount - parts.reduce((s, p) => s + p.amount, 0),
      fromUnallocated,
    });
    if (premiere) break;
    if (!checked) continue;
    if (aDonner) {
      ecrire(editDivision(ledger, facture.op.id, factureDonnee(facture.subs, countedLines(facture.op, facture.subs)[0]!, tirelireId)));
      idx = idxFacture;
    }
    if (parts.length) {
      ecrire(editDivision(ledger, op.id, ventilation(op, r.subs, parts)));
      idx = avecEcritures(idx, op, parts);
    }
  }
  return { lignes, patch, ledger };
}

// ── La lecture ────────────────────────────────────────────────────────────────────────────────

/** Le compte offre-t-il de reprendre ses tirelires (points 1 et 17) ? Quand il reste une ligne à proposer. */
export function consolidationOffered(ledger: Ledger, accountId: Id, today: ISODate): boolean {
  const compte = alive(ledger.accounts).find((a) => a.id === accountId);
  if (!compte || compte.kind === 'principal' || compte.tracksSettlement || !alive(ledger.accounts).some((a) => a.kind === 'principal')) return false;
  if (alive(ledger.tirelires).some((e) => e.placement.some((p) => p.accountId === accountId))) return true;
  const l = lire(ledger, accountId, today);
  return !!l && lireRetours(l, today, {}, true).lignes.length > 0;
}

/** Les ordres permanents vers le compte, en vigueur ou à venir. */
const ordresVers = (l: Ledger, principal: Id, compte: Id, today: ISODate) => alive(l.plannedFlows).filter((f) => standingOrderTarget(f, principal) === compte && validityState(f, today) !== 'closed');

/** Un ordre comme la banque l'exécute : son libellé, à y retrouver, et le montant d'un virement. */
function ordreLu(f: PlannedFlow): ConsolidationOrder {
  const { label } = orderInstruction(f);
  return { flowId: f.id, name: f.name, ...(label ? { label } : {}), amount: Math.abs(f.amount) };
}

/** Les ordres vers le compte, comparés à ce que le budget demande une fois les lignes cochées écrites (`l`), comme au Plan (D60, point 9). */
function lireLesOrdres(l: Ledger, principal: Id, compte: Id, today: ISODate): { arretes: PlannedFlow[]; changes: Consolidation['changedOrders'] } {
  const t = computePlan(l, today).transfers.find((x) => x.accountId === compte);
  const enVigueur = t ? recordedOrders(l, t) : [];
  // Un ordre plus demandé que l'utilisateur garde tel quel (#205) reste ce qu'il a choisi.
  const gardes = new Set([...(t?.perOrder?.flatMap((o) => (o.bankOrder.kept ? [o.flowId] : [])) ?? []), ...(t?.bankOrder?.kept ? t.bankOrder.flowIds : [])]);
  if (!t || t.permanent === 0) {
    // Un ordre à venir ne s'arrête que si rien n'est plus placé ici : une tirelire peut n'y demander quelque chose que plus tard.
    const placee = alive(l.tirelires).some((e) => e.placement.some((p) => p.accountId === compte));
    return { arretes: (placee ? enVigueur : ordresVers(l, principal, compte, today)).filter((f) => !gardes.has(f.id)), changes: [] };
  }
  const change = (flows: PlannedFlow[], b: NonNullable<typeof t.bankOrder>, permanent: Cents) =>
    b.signaled ? [{ flowIds: flows.map((f) => f.id), names: flows.map((f) => f.name), amount: b.occurrence?.amount ?? b.amount, requested: b.occurrence?.requested ?? permanent }] : [];
  if (!t.perOrder) return { arretes: [], changes: t.bankOrder ? change(enVigueur, t.bankOrder, t.permanent) : [] };
  const flux = (id: Id) => enVigueur.filter((f) => f.id === id);
  return {
    arretes: t.perOrder.flatMap((o) => (o.permanent === 0 && !gardes.has(o.flowId) ? flux(o.flowId) : [])),
    changes: t.perOrder.flatMap((o) => (o.permanent === 0 ? [] : change(flux(o.flowId), o.bankOrder, o.permanent))),
  };
}

/** Ce que le suivi dira à ramener du compte (points 10 et 12), lu comme « À ajuster » le lit ; sur un solde inconnu, d'après les seuls virements. */
function aRamener(ledger: Ledger, compte: Account, principal: Account, today: ISODate): Consolidation['toReturn'] {
  const inconnus = computePlan(ledger, today).unknownBalances ?? [];
  const enterBalance = [compte, principal].filter((a) => inconnus.includes(a.id)).map((a) => ({ accountId: a.id, accountName: a.name }));
  const estimated = enterBalance.length > 0;
  const lu = withProposedSplits(enterBalance.reduce((l, a) => withZeroOpening(l, a.accountId), ledger), today).ledger;
  const plan = computePlan(lu, today);
  const t = plan.transfers.find((x) => x.accountId === compte.id);
  const clos = closedAccountRemainders(lu, today).find((x) => x.accountId === compte.id);
  const parts = clos
    ? clos.parts.filter((p) => p.amount > 0)
    : (t?.orders ?? []).flatMap((o) => (o.back ? [{ tirelireId: o.tirelireId, tirelireName: o.tirelireName, amount: o.back }] : []));
  const desTirelires = parts.reduce((s, p) => s + p.amount, 0);
  const unallocated = estimated ? 0 : clos ? Math.max(0, clos.balance - desTirelires) : t && surplusReading(lu, plan, t)?.kind === 'toReturn' ? t.surplus : 0;
  return { total: desTirelires + unallocated, parts, unallocated, estimated, enterBalance };
}

/**
 * La réponse « je vais les virer » (#930), à la date de lecture, pour l'argent de ces tirelires qui dort encore sur le
 * compte (#514, point 15 ; D96) : la question ne naît pas aussitôt, et revient par sa règle si rien n'est viré. Une
 * question qui porterait sur deux autres comptes ne reçoit pas de réponse.
 */
function aVirer(ledger: Ledger, reprises: Tirelire[], compte: Id, today: ISODate): AdjustmentAnswer[] {
  if (!reprises.length) return [];
  const nees = new Map(placementAdjustments(ledger, today).map((x) => [x.tirelireId, x]));
  const idx = indexLedger(ledger);
  return reprises.flatMap((e): AdjustmentAnswer[] => {
    const nee = nees.get(e.id);
    if (nee && nee.fromAccountId !== compte) return [];
    const magnitude = nee?.amount ?? tirelireComponents(e, idx, today).get(compte) ?? 0;
    const sujet = { kind: 'placementAdjustment', tirelireId: e.id } as const;
    return magnitude > 0 ? [{ id: adjustmentAnswerId(sujet.kind, e.id), ...sujet, response: 'refused', magnitude, date: today }] : [];
  });
}

/**
 * La reprise des tirelires de ce compte sur le compte principal (#514, points 2 à 12), à la date de lecture `today`,
 * avec les choix de l'utilisateur ; rien quand le compte n'a pas de tirelire à reprendre, ni de retour. Rien ne s'écrit (I10).
 */
export function readConsolidation(ledger: Ledger, accountId: Id, today: ISODate, choices: ConsolidationChoices = {}): Consolidation | undefined {
  const l = lire(ledger, accountId, today);
  if (!l) return undefined;
  const { compte, principal } = l;
  const tirelires = l.tirelires.flatMap((e): ConsolidationTirelire[] => {
    if (!e.placement.some((p) => p.accountId === compte.id)) return [];
    const proposedPlacement = placementRepris(e.placement, compte.id, principal.id);
    return [{ tirelireId: e.id, tirelireName: e.name, checked: !!proposedPlacement && (choices.tirelires?.[e.id] ?? true), placement: e.placement, ...(proposedPlacement ? { proposedPlacement } : {}) }];
  });
  let lus!: ReturnType<typeof lireRetours>;
  const patch = surLectureUnie(ledger, () => (lus = lireRetours(l, today, choices.returns ?? {})).patch);
  if (!tirelires.length && !lus.lignes.length) return undefined;

  const nouveaux = new Map(tirelires.flatMap((t) => (t.checked ? [[t.tirelireId, t.proposedPlacement!] as const] : [])));
  const reprises = l.tirelires.flatMap((e) => (nouveaux.has(e.id) ? [{ ...e, placement: nouveaux.get(e.id)! }] : []));
  const coche = reprises.length > 0 || lus.lignes.some((r) => r.checked);
  const parId = new Map(reprises.map((e) => [e.id, e]));
  const ecrit: Ledger = { ...applyPatchToLedger(ledger, patch), tirelires: ledger.tirelires.map((e) => parId.get(e.id) ?? e) };

  const { arretes, changes } = coche ? lireLesOrdres(ecrit, principal.id, compte.id, today) : { arretes: [], changes: [] };
  const plannedFlows = new Map<Id, PlannedFlow>();
  const removedFlows = new Set<Id>();
  for (const f of arretes) {
    const fin = endStandingOrder(ecrit, f, today);
    for (const x of fin.flows) plannedFlows.set(x.id, x);
    for (const id of fin.removed) removedFlows.add(id);
  }
  const apres: Ledger = { ...ecrit, plannedFlows: ecrit.plannedFlows.flatMap((f) => (removedFlows.has(f.id) ? [] : [plannedFlows.get(f.id) ?? f])) };
  const answers = aVirer(apres, reprises, compte.id, today);

  const idx = coche ? indexLedger(apres) : l.idx;
  const touchees = new Set([...nouveaux.keys(), ...lus.lignes.flatMap((r) => (r.checked ? [...r.parts.map((p) => p.tirelireId), ...(r.tirelireId ? [r.tirelireId] : [])] : []))]);
  const nommer = (e: Tirelire) => ({ tirelireId: e.id, tirelireName: e.name });
  return {
    accountId: compte.id,
    accountName: compte.name,
    principalId: principal.id,
    principalName: principal.name,
    date: today,
    tirelires,
    returns: lus.lignes,
    toConfirm: transferDoubts(ledger).filter((d) => d.proposals.some((p) => p.accountId === compte.id)).length,
    balances: alive(l.ledger.tirelires).flatMap((e) => (touchees.has(e.id) ? [{ ...nommer(e), before: tirelireBalance(e, l.idx, today), after: tirelireBalance(idx.tireliresById.get(e.id)!, idx, today) }] : [])),
    endedOrders: arretes.map(ordreLu),
    changedOrders: changes,
    toReturn: aRamener(apres, compte, principal, today),
    flows: alive(ledger.plannedFlows).flatMap((f) => (f.accountId === compte.id && f.kind !== 'transfer' && f.amount < 0 && validityState(f, today) !== 'closed' ? [{ flowId: f.id, name: f.name, amount: -f.amount }] : [])),
    missing: lus.lignes.reduce((s, r) => (r.checked ? s + r.withoutPart - r.fromUnallocated : s), 0),
    refused: reprises.filter((e) => answers.some((a) => a.tirelireId === e.id)).map(nommer),
    ...(coche ? { write: { tirelires: reprises, patch, plannedFlows: [...plannedFlows.values()], removedFlows: [...removedFlows], answers } } : {}),
  };
}

/** Ces deux lectures montrent-elles la même chose (point 13) ? Une part neuve n'a d'identifiant qu'à l'écriture. */
export function sameConsolidation(a: Consolidation | undefined, b: Consolidation | undefined): boolean {
  const dit = (c: Consolidation | undefined) => c && JSON.stringify({ ...c, write: undefined });
  return dit(a) === dit(b);
}

/** Écrit la reprise, tout ou rien ; rend faux quand rien n'est coché. */
export function writeConsolidation(store: LedgerStore, { write }: Pick<Consolidation, 'write'>): boolean {
  if (!write) return false;
  store.toutOuRien(() => {
    // Le placement d'abord : le changer retire la réponse que le fichier gardait à la question de ce placement (#930).
    writeEcriture(store, { ...emptyPatch(), ...write.patch, tirelires: write.tirelires, plannedFlows: write.plannedFlows });
    for (const id of write.removedFlows) store.remove('plannedFlows', id);
    for (const a of write.answers) store.upsert('adjustmentAnswers', a);
  });
  return true;
}
