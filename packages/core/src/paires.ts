/**
 * La même opération importée de deux sources par deux instances, réunie par la synchronisation (#578 ; D88) :
 * la paire se propose au rapprochement, reconnue comme à l'import (`resemblanceOf`, #577) ; l'utilisateur
 * l'accepte ou la dit distincte. En attendant, les calculs retiennent le plus probable (D12, #539) : une paire
 * que rien d'autre ne dispute compte une fois (`lectureDesCalculs`). Rien ne s'écrit sans un geste (I10).
 */
import { applyAutomations } from './automations.js';
import { copiedVentilation, copiesByOperation, withoutLinks } from './copies.js';
import { ECART_MEME_OPERATION, bestCandidate, datesDe, distinctPairsBetween, marksOpposed, resemblanceOf, type Resemblance } from './importer.js';
import { toDayNumber } from './dates.js';
import { emptyPatch, type Patch } from './matching.js';
import { alive, distinctPair, isLocked, type DistinctPair, type Id, type Ledger, type Operation, type SubOperation } from './model.js';
import { liveSubOperations } from './suboperations.js';

/** Deux opérations importées qui se proposent au rapprochement l'une de l'autre. */
export interface SamePair {
  /** Les deux, la plus petite par son identifiant d'abord. */
  firstId: Id;
  secondId: Id;
  /** Celle qui rapproche l'autre, et compte à sa place, sauf si l'utilisateur doit choisir. */
  headId: Id;
  /** Les deux sont verrouillées et classées autrement : l'utilisateur garde l'un des deux classements. */
  choice: boolean;
  /** Les calculs la comptent une fois en attendant la réponse ; sinon, ils comptent deux opérations. */
  retained: boolean;
}

// ── Reconnaître ───────────────────────────────────────────────────────────────────────────────

type Voisines = Map<Id, Resemblance>;

interface Graphe {
  ops: Map<Id, Operation>;
  /** Chaque opération qui compte, elle d'abord, avec les copies qu'elle rapproche. */
  chaine: (id: Id) => Operation[];
  voisines: Map<Id, Voisines>;
}

/**
 * L'écart, en jours, jusqu'où l'import garde distinctes deux lignes d'un même relevé (#578, point 3) : la ligne
 * d'une autre source peut ressembler aux deux, trois jours après l'une et trois jours avant l'autre.
 */
const ECART_MEME_RELEVE = 2 * ECART_MEME_OPERATION;

/** Deux opérations que seul leur rang distingue (D09) : deux paiements d'une même source. */
const jumelles = (a: Operation, b: Operation) => a.date === b.date && a.normalizedLabel === b.normalizedLabel && a.amount === b.amount && a.accountId === b.accountId;

/** Les identifiants des paires dites distinctes. */
const ditesDistinctes = (ledger: Ledger): Set<Id> => new Set(alive(ledger.distinctPairs ?? []).map((p) => p.id));
const estDistincte = (distinctes: ReadonlySet<Id>, a: Id, b: Id) => distinctes.size > 0 && distinctes.has(distinctPair(a, b).id);

/** Une réponse, ou leur rang, sépare deux mouvements, chacun donné par ses lignes : une seule suffit. */
const separes = (as: Operation[], bs: Operation[], distinctes: ReadonlySet<Id>) => as.some((x) => bs.some((y) => jumelles(x, y) || estDistincte(distinctes, x.id, y.id)));

/**
 * Les couples d'un groupe assez proches en date pour être la même opération, chacun une fois, dans l'ordre du
 * groupe. Une opération se range à chacune de ses deux dates : le groupe se parcourt sans tout comparer.
 */
function* couplesProches(groupe: Operation[], ecart: number = ECART_MEME_OPERATION): Generator<[Operation, Operation]> {
  const jours = groupe.flatMap((o, i) => datesDe(o).map((d) => ({ jour: toDayNumber(d), i }))).sort((x, y) => x.jour - y.jour);
  const proches = groupe.map(() => new Set<number>());
  for (const [k, { jour, i }] of jours.entries())
    for (let n = k + 1; n < jours.length && jours[n]!.jour - jour <= ecart; n++) {
      const j = jours[n]!.i;
      if (i !== j) proches[Math.min(i, j)]!.add(Math.max(i, j));
    }
  for (const [i, autres] of proches.entries()) for (const j of [...autres].sort((x, y) => x - y)) yield [groupe[i]!, groupe[j]!];
}

/** Les opérations importées qui comptent, et, pour chacune, celles qui peuvent être la même. */
function graphe(ledger: Ledger): Graphe {
  const copies = copiesByOperation(ledger);
  const ops = new Map<Id, Operation>();
  const groupes = new Map<string, Operation[]>();
  const rapprochees = new Set([...copies.values()].flatMap((c) => c.map((o) => o.id)));
  for (const o of ledger.operations) {
    if (o.deletedAt || o.origin !== 'imported' || rapprochees.has(o.id)) continue;
    ops.set(o.id, o);
    const cle = `${o.accountId}|${o.amount}`;
    const g = groupes.get(cle);
    if (g) g.push(o);
    else groupes.set(cle, [o]);
  }
  const chaine = (id: Id) => [ops.get(id)!, ...(copies.get(id) ?? [])];
  const distinctes = ditesDistinctes(ledger);
  const voisines = new Map<Id, Voisines>();
  const relier = (a: Id, b: Id, r: Resemblance) => {
    const v = voisines.get(a);
    if (v) v.set(b, r);
    else voisines.set(a, new Map([[b, r]]));
  };
  for (const g of groupes.values()) {
    if (g.length < 2) continue;
    for (const [a, b] of couplesProches(g)) {
      const [as, bs] = [chaine(a.id), chaine(b.id)];
      if (separes(as, bs, distinctes)) continue;
      const r = resemblanceOf(as, bs);
      if (!r) continue;
      relier(a.id, b.id, r);
      relier(b.id, a.id, r);
    }
  }
  return { ops, chaine, voisines };
}

const reconnues = (v: Voisines | undefined): Id[] => [...(v ?? [])].flatMap(([id, r]) => (r.recognized ? [id] : []));

/** Celle que l'étape des doublons montrerait à côté de l'opération : la seule reconnue, sinon la mieux reconnue. */
function montree(g: Graphe, id: Id): Id | undefined {
  const v = g.voisines.get(id);
  if (!v?.size) return undefined;
  const seules = reconnues(v);
  if (seules.length === 1) return seules[0];
  return bestCandidate([...v].map(([autre, resemblance]) => ({ operation: g.ops.get(autre)!, resemblance })))!.operation.id;
}

/** Les paires dont chacune est celle que l'autre montre, dans l'ordre de leurs identifiants. */
function reciproques(g: Graphe): Array<[Id, Id]> {
  const vues = new Map<Id, Id>();
  for (const id of g.voisines.keys()) {
    const m = montree(g, id);
    if (m) vues.set(id, m);
  }
  const out: Array<[Id, Id]> = [];
  for (const [a, b] of vues) if (a < b && vues.get(b) === a) out.push([a, b]);
  return out.sort((x, y) => (x[0] < y[0] ? -1 : 1));
}

/**
 * Hypothèse (#578, question au porteur sans réponse) : un libellé écrit exactement pareil à deux dates est le signe
 * d'une même source, donc de deux opérations. La paire se propose, mais les calculs en comptent deux.
 * L'étape des doublons ne la lit pas : un paiement en attente y revient, au même libellé, à sa date comptabilisée (#622).
 */
const probablySameSource = (as: Operation[], bs: Operation[]): boolean => as.some((a) => bs.some((b) => a.label === b.label && a.date !== b.date));

/** Une case cochée d'avance (#577, point 4 a) : chacune ne reconnaît que l'autre ; et rien ne dit une même source. */
function retenue(g: Graphe, a: Id, b: Id): boolean {
  const [ra, rb] = [reconnues(g.voisines.get(a)), reconnues(g.voisines.get(b))];
  return ra.length === 1 && rb.length === 1 && ra[0] === b && rb[0] === a && !probablySameSource(g.chaine(a), g.chaine(b));
}

interface Lue {
  operations: Operation[];
  paires: DistinctPair[];
  resultat: Paires;
}
interface Paires {
  g: Graphe;
  toutes: Array<{ a: Id; b: Id; retained: boolean }>;
}
const cache = new WeakMap<Operation[], Lue>();
const memes = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((x, i) => x === b[i]);

function lirePaires(ledger: Ledger): Paires {
  const paires = ledger.distinctPairs ?? [];
  const vu = cache.get(ledger.operations);
  if (vu && memes(vu.operations, ledger.operations) && memes(vu.paires, paires)) return vu.resultat;
  const g = graphe(ledger);
  const resultat = { g, toutes: reciproques(g).map(([a, b]) => ({ a, b, retained: retenue(g, a, b) })) };
  cache.set(ledger.operations, { operations: [...ledger.operations], paires: [...paires], resultat });
  return resultat;
}

/**
 * Les paires qui se proposent (#578, point 2) : deux opérations importées qui comptent, que rien ne dit
 * distinctes ni ne distingue, chacune étant celle que l'étape des doublons montrerait à côté de l'autre. Une
 * opération se propose au plus avec une autre. Recalculées à chaque lecture, elles ne se gardent pas (D89).
 */
export function sameOperationPairs(ledger: Ledger): SamePair[] {
  const { toutes } = lirePaires(ledger);
  if (!toutes.length) return [];
  const livre = new Livre(ledger);
  return toutes.map(({ a, b, retained }) => ({ firstId: a, secondId: b, ...livre.sens(a, b), retained }));
}

// ── Rapprocher ────────────────────────────────────────────────────────────────────────────────

type Lien = Pick<Operation, 'plannedFlowId' | 'plannedDate' | 'resumedOperationId'>;

/** Le grand livre pendant qu'on y rapproche des paires, l'une après l'autre : ce qui change, et rien d'autre. */
class Livre {
  readonly ops: Map<Id, Operation>;
  private readonly parts = new Map<Id, SubOperation[]>();
  /** Les opérations qui désignent chacune comme l'autre côté de leur virement. */
  private readonly designent = new Map<Id, Set<Id>>();
  private readonly copies: Map<Id, Operation[]>;
  readonly ecrites = new Set<Id>();
  readonly posees = new Map<Id, SubOperation>();
  readonly retirees = new Set<Id>();

  constructor(private readonly ledger: Ledger) {
    this.ops = new Map(alive(ledger.operations).map((o) => [o.id, o]));
    for (const s of liveSubOperations(ledger.subOperations)) this.parts.set(s.operationId, [...(this.parts.get(s.operationId) ?? []), s]);
    for (const o of this.ops.values()) if (o.transferOperationId) this.designer(o.transferOperationId, o.id);
    this.copies = new Map(copiesByOperation(ledger));
  }

  private designer(vers: Id, par: Id): void {
    const s = this.designent.get(vers);
    if (s) s.add(par);
    else this.designent.set(vers, new Set([par]));
  }

  private ecrire(o: Operation): void {
    const avant = this.ops.get(o.id);
    if (avant?.transferOperationId !== o.transferOperationId) {
      if (avant?.transferOperationId) this.designent.get(avant.transferOperationId)?.delete(o.id);
      if (o.transferOperationId) this.designer(o.transferOperationId, o.id);
    }
    this.ops.set(o.id, o);
    this.ecrites.add(o.id);
  }

  private ventiler(operationId: Id, parts: SubOperation[]): void {
    for (const s of this.parts.get(operationId) ?? []) {
      this.retirees.add(s.id);
      this.posees.delete(s.id);
    }
    for (const s of parts) {
      this.retirees.delete(s.id);
      this.posees.set(s.id, s);
    }
    this.parts.set(operationId, parts);
  }

  private chaine(id: Id): Operation[] {
    return [this.ops.get(id)!, ...(this.copies.get(id) ?? []).map((c) => this.ops.get(c.id)!)];
  }

  /** L'occurrence ou la saisie que l'opération réalise, portée au bout de ses copies ; rien si elle n'en réalise pas. */
  private realise(id: Id): Lien | undefined {
    const bout = this.chaine(id).at(-1)!;
    if (bout.plannedFlowId && bout.plannedDate) return { plannedFlowId: bout.plannedFlowId, plannedDate: bout.plannedDate };
    if (bout.resumedOperationId && this.ops.get(bout.resumedOperationId)?.origin === 'manual') return { resumedOperationId: bout.resumedOperationId };
    return undefined;
  }

  /** Le classement d'une opération, sans les identifiants de ses parts : son virement et sa ventilation. */
  private classement(id: Id): string {
    const parts = this.parts.get(id) ?? [];
    const niveau = (parent?: Id): unknown[] =>
      parts
        .filter((s) => s.parentId === parent)
        .map((s) => JSON.stringify([s.categoryId ?? null, s.tirelireId ?? null, s.share.kind, s.share.kind === 'fixed' ? s.share.amount : s.share.kind === 'percent' ? s.share.pct : null, s.replenishment ?? null, s.date ?? null, niveau(s.id)]))
        .sort();
    return JSON.stringify([this.ops.get(id)!.transferAccountId ?? null, niveau()]);
  }

  /**
   * Laquelle rapproche l'autre (#578, point 4) : celle qui n'est pas verrouillée, quand l'autre l'est ;
   * l'utilisateur choisit entre deux classements verrouillés qui diffèrent ; sinon celle qui ne rapproche
   * rien, puis la plus ancienne, puis la plus petite par son identifiant — le même sens sur toute instance.
   */
  sens(a: Id, b: Id): { headId: Id; choice: boolean } {
    const [oa, ob] = [this.ops.get(a)!, this.ops.get(b)!];
    if (isLocked(oa) !== isLocked(ob)) return { headId: isLocked(oa) ? b : a, choice: false };
    const choice = isLocked(oa) && this.classement(a) !== this.classement(b);
    const [la, lb] = [a, b].map((id) => (this.copies.get(id)?.length ?? 0) > 0 || !!this.realise(id));
    if (la !== lb) return { headId: la ? b : a, choice };
    if (oa.date !== ob.date) return { headId: oa.date < ob.date ? a : b, choice };
    return { headId: a < b ? a : b, choice };
  }

  /**
   * L'opération `headId` rapproche `thereId` (#577, point 5 ; D88) : verrouillée, elle garde ce qui a été
   * décidé sur elle ; sinon elle prend de l'autre la ventilation, l'état, la marque exceptionnelle, le
   * virement et son appariement, comme à l'import. Quand les deux sont des virements vers le même compte, chacun
   * avec son autre côté — quatre lignes pour un virement —, les liens restent : l'autre côté se lit à travers
   * les copies (`withCountedOtherSides`). Une opération n'en rapproche qu'une : ce que `headId`
   * rapprochait déjà passe au bout de la chaîne.
   */
  rapprocher(headId: Id, thereId: Id): void {
    const head = this.ops.get(headId)!;
    const there = this.ops.get(thereId)!;
    const garde = isLocked(head);
    const partsThere = this.parts.get(thereId) ?? [];
    const classee = there.state !== 'untreated' || partsThere.length > 0;
    const [deHead, deThere] = [this.realise(headId), this.realise(thereId)];
    const lien = garde ? (deHead ?? deThere) : (deThere ?? deHead);
    const chaineHead = this.chaine(headId).slice(1);
    const chaineThere = this.chaine(thereId);

    const next: Operation = { ...withoutLinks(head), resumedOperationId: thereId };
    if (!garde && classee) {
      next.state = there.state;
      if (there.oneOff) next.oneOff = true;
      else delete next.oneOff;
      this.ventiler(headId, copiedVentilation(partsThere, thereId, headId));
    }
    // Le virement : celui de l'autre, avec son autre côté, sauf ce que l'opération verrouillée a décidé.
    const memeCompte = !!next.transferAccountId && next.transferAccountId === there.transferAccountId;
    const sonCote = !!next.transferOperationId && this.ops.has(next.transferOperationId);
    const prend = memeCompte ? !sonCote : !garde && (isLocked(there) || !!there.transferAccountId);
    if (prend) {
      for (const id of [...(this.designent.get(headId) ?? [])]) {
        if (id === there.transferOperationId) continue;
        const { transferOperationId: _autre, ...seule } = this.ops.get(id)!;
        // Verrouillé, l'autre côté reste le virement que l'utilisateur en a fait (D22).
        if (!isLocked(seule)) delete seule.transferAccountId;
        this.ecrire(seule);
      }
      delete next.transferAccountId;
      delete next.transferOperationId;
      if (there.transferAccountId) next.transferAccountId = there.transferAccountId;
      if (there.transferOperationId && this.ops.has(there.transferOperationId)) next.transferOperationId = there.transferOperationId;
    }
    this.ecrire(next);
    if (prend) for (const id of [...(this.designent.get(thereId) ?? [])]) if (id !== headId) this.ecrire({ ...this.ops.get(id)!, transferOperationId: headId });

    // Les copies se suivent : celles de l'autre, puis les siennes, puis ce que le mouvement réalise.
    const suite = [...chaineThere, ...chaineHead];
    for (const [i, c] of suite.entries()) {
      const apres: Lien = suite[i + 1] ? { resumedOperationId: suite[i + 1]!.id } : (lien ?? {});
      const suivi: Operation = { ...withoutLinks(c), ...apres };
      // Ce que l'opération réalisait lui donnait son classement : une copie que rien n'a classée le prend avec.
      if (!classee && deHead && c.state === 'untreated' && !(this.parts.get(c.id) ?? []).length) {
        suivi.state = next.state;
        if (next.transferAccountId && !suivi.transferAccountId) suivi.transferAccountId = next.transferAccountId;
        this.ventiler(c.id, copiedVentilation(this.parts.get(headId) ?? [], headId, c.id));
      }
      if (suivi.plannedFlowId !== c.plannedFlowId || suivi.plannedDate !== c.plannedDate || suivi.resumedOperationId !== c.resumedOperationId || suivi.state !== c.state) this.ecrire(suivi);
    }
    this.copies.set(headId, suite);
    this.copies.delete(thereId);
  }

  /**
   * Les automatismes repassent sur ces opérations, non verrouillées, comme à la fin d'un import (D33). Une
   * règle ne lit que l'opération : elles et leurs copies suffisent.
   */
  automatiser(ids: Id[]): void {
    const cibles = new Set(ids.filter((id) => !isLocked(this.ops.get(id)!)));
    if (!cibles.size) return;
    const operations = [...cibles].flatMap((id) => this.chaine(id));
    const p = applyAutomations({ ...this.ledger, operations, subOperations: operations.flatMap((o) => this.parts.get(o.id) ?? []) });
    for (const o of p.operations) if (cibles.has(o.id)) this.ecrire(o);
    const retirees = new Set(p.removedSubOperations ?? []);
    const nouvelles = new Map<Id, SubOperation[]>();
    for (const s of p.subOperations) if (cibles.has(s.operationId)) nouvelles.set(s.operationId, [...(nouvelles.get(s.operationId) ?? []), s]);
    for (const o of p.operations) {
      if (!cibles.has(o.id)) continue;
      const apres = new Map((this.parts.get(o.id) ?? []).filter((s) => !retirees.has(s.id)).map((s) => [s.id, s]));
      for (const s of nouvelles.get(o.id) ?? []) apres.set(s.id, s);
      this.ventiler(o.id, [...apres.values()]);
    }
  }

  patch(): Patch {
    return { operations: [...this.ecrites].map((id) => this.ops.get(id)!), subOperations: [...this.posees.values()], removedSubOperations: [...this.retirees] };
  }

  /** Le grand livre avec ce qui a changé, dans l'ordre de ses lignes. */
  lu(): Ledger {
    const { ledger } = this;
    return {
      ...ledger,
      operations: ledger.operations.map((o) => (this.ecrites.has(o.id) ? this.ops.get(o.id)! : o)),
      subOperations: [...ledger.subOperations.filter((s) => !this.retirees.has(s.id) && !this.posees.has(s.id)), ...this.posees.values()],
    };
  }
}

// ── Les calculs, en attendant la réponse ──────────────────────────────────────────────────────

const lues = new WeakSet<Operation[]>();
const lectures = new WeakMap<Operation[], { de: unknown[][]; empreinte: string; operations: Operation[]; subOperations: SubOperation[] }>();

/** Marque des opérations comme déjà lues par les calculs : les paires retenues n'y comptent plus qu'une fois. */
export function markCounted(operations: Operation[]): void {
  lues.add(operations);
}

/**
 * Le grand livre tel que les calculs le lisent (#578, point 1) : une paire retenue y compte une fois, comme
 * acceptée dans le sens de `sens` ; toute autre compte pour deux opérations. Rien ne s'écrit : le grand livre
 * reçu n'est pas modifié. Ce qui écrit, et ce qui montre les opérations une à une, lit le grand livre reçu.
 */
export function lectureDesCalculs(ledger: Ledger): Ledger {
  if (lues.has(ledger.operations)) return ledger;
  const { g, toutes } = lirePaires(ledger);
  const retenues = toutes.filter((p) => p.retained);
  if (!retenues.length) return ledger;
  const de = [ledger.operations, ledger.subOperations, ledger.automations, ledger.categories];
  const empreinte = JSON.stringify(retenues.map(({ a, b }) => [g.ops.get(a), g.ops.get(b)]));
  let vu = lectures.get(ledger.operations);
  if (!vu || vu.empreinte !== empreinte || !vu.de.every((x, i) => memes(x, de[i]!))) {
    const livre = new Livre(ledger);
    const tetes: Id[] = [];
    for (const { a, b } of retenues) {
      const { headId } = livre.sens(a, b);
      livre.rapprocher(headId, headId === a ? b : a);
      tetes.push(headId);
    }
    livre.automatiser(tetes);
    const lu = livre.lu();
    vu = { de: de.map((x) => [...x]), empreinte, operations: lu.operations, subOperations: lu.subOperations };
    lectures.set(ledger.operations, vu);
    lues.add(vu.operations);
  }
  return { ...ledger, operations: vu.operations, subOperations: vu.subOperations };
}

/** Le même grand livre, que les calculs lisent tel qu'il est écrit : pour un geste qui réécrit ce qu'il y lit. */
export function sansPairesRetenues(ledger: Ledger): Ledger {
  const operations = [...ledger.operations];
  lues.add(operations);
  return { ...ledger, operations };
}

// ── Les gestes ────────────────────────────────────────────────────────────────────────────────

const PLUS_PROPOSEE = 'Cette paire d’opérations n’est pas proposée.';

const proposee = (ledger: Ledger, a: Id, b: Id) => sameOperationPairs(ledger).find((p) => (p.firstId === a && p.secondId === b) || (p.firstId === b && p.secondId === a));

/**
 * L'utilisateur accepte la paire (#578, points 4 et 5) : l'une rapproche l'autre, et compte à sa place.
 * `keptId` : l'opération dont il garde le classement, demandée quand les deux sont verrouillées et classées
 * autrement, et alors seulement ; sans elle, `choice` le dit et rien ne se choisit d'office.
 */
export function acceptSamePair(ledger: Ledger, a: Id, b: Id, keptId?: Id): { ok: true; headId: Id; patch: Patch } | { ok: false; choice: boolean; message: string } {
  const p = proposee(ledger, a, b);
  if (!p) return { ok: false, choice: false, message: PLUS_PROPOSEE };
  if (p.choice && keptId !== a && keptId !== b) return { ok: false, choice: true, message: 'Les deux opérations sont verrouillées et classées autrement : dites laquelle garde son classement.' };
  if (!p.choice && keptId !== undefined && keptId !== p.headId) return { ok: false, choice: true, message: 'Il n’y a pas de classement à choisir entre ces deux opérations.' };
  const headId = p.choice ? keptId! : p.headId;
  const livre = new Livre(ledger);
  livre.rapprocher(headId, headId === a ? b : a);
  livre.automatiser([headId]);
  return { ok: true, headId, patch: livre.patch() };
}

/** Les lignes du mouvement d'une opération : elle, celles qui la rapprochent et leurs copies d'autres sources. */
function lignesDuMouvement(ledger: Ledger, id: Id): Operation[] {
  const ops = new Map(alive(ledger.operations).map((o) => [o.id, o]));
  const lignes = new Map<Id, Operation>();
  for (const [tete, copies] of copiesByOperation(ledger)) if (tete === id || copies.some((c) => c.id === id)) for (const o of [ops.get(tete)!, ...copies]) lignes.set(o.id, o);
  return lignes.size ? [...lignes.values()] : ops.has(id) ? [ops.get(id)!] : [];
}

/** L'utilisateur refuse la paire (#578, point 7) : ses lignes sont dites distinctes. Rien si elle n'est pas proposée. */
export function refuseSamePair(ledger: Ledger, a: Id, b: Id): Patch {
  if (!proposee(ledger, a, b)) return emptyPatch();
  const autour = (id: Id) => lignesDuMouvement(ledger, id).sort((x, y) => Number(y.id === id) - Number(x.id === id));
  return { ...emptyPatch(), distinctPairs: distinctPairsBetween(autour(a), autour(b)) };
}

/**
 * Les opérations dont l'opération est dite distincte (#578, point 8), de la plus récente à la plus ancienne. Les
 * lignes d'un même mouvement, d'une source à l'autre, n'y sont qu'une fois : celle qui compte, si elle en est.
 */
export function distinctOperationsOf(ledger: Ledger, operationId: Id): Array<{ pairId: Id; operation: Operation }> {
  const ops = new Map(alive(ledger.operations).map((o) => [o.id, o]));
  const autres = alive(ledger.distinctPairs ?? []).flatMap((p) => {
    const autre = p.firstOperationId === operationId ? p.secondOperationId : p.secondOperationId === operationId ? p.firstOperationId : undefined;
    const operation = autre && ops.get(autre);
    return operation ? [{ pairId: p.id, operation }] : [];
  });
  if (!autres.length) return [];
  const teteDe = new Map([...copiesByOperation(ledger)].flatMap(([tete, copies]) => copies.map((c) => [c.id, tete] as const)));
  const parMouvement = new Map<Id, (typeof autres)[number]>();
  for (const x of autres) {
    const tete = teteDe.get(x.operation.id) ?? x.operation.id;
    if (!parMouvement.has(tete) || x.operation.id === tete) parMouvement.set(tete, x);
  }
  return [...parMouvement.values()].sort((x, y) => y.operation.date.localeCompare(x.operation.date) || (x.operation.id < y.operation.id ? -1 : 1));
}

/**
 * L'utilisateur retire une paire dite distincte (#578, point 8) : plus rien de dit ne sépare les lignes de leurs
 * deux mouvements, et la paire se propose de nouveau si elle se reconnaît encore.
 */
export function withdrawDistinctPair(ledger: Ledger, a: Id, b: Id): Patch {
  const dites = ditesDistinctes(ledger);
  if (!estDistincte(dites, a, b)) return emptyPatch();
  const [as, bs] = [lignesDuMouvement(ledger, a), lignesDuMouvement(ledger, b)];
  const ids = new Set([distinctPair(a, b).id, ...as.flatMap((x) => bs.map((y) => distinctPair(x.id, y.id).id))]);
  return { ...emptyPatch(), removedDistinctPairs: [...ids].filter((id) => dites.has(id)) };
}

/**
 * Supprimer une ligne ne rend pas la même une opération que sa réponse, son rang ou son libellé disait différente
 * de son mouvement (#578) : les lignes du mouvement qui restent en sont dites distinctes à leur tour. Rien quand
 * la ligne n'a pas de copie. Les opérations se suppriment dans l'ordre donné.
 */
export function pairsKeptByRemoval(ledger: Ledger, operationIds: Id[]): DistinctPair[] {
  const copies = copiesByOperation(ledger);
  const avecCopie = new Set([...copies].flatMap(([tete, cs]) => [tete, ...cs.map((c) => c.id)]));
  if (!operationIds.some((id) => avecCopie.has(id))) return [];
  const { ops, chaine } = lirePaires(ledger).g;
  const distinctes = ditesDistinctes(ledger);
  const parties = new Set<Id>();
  const out = new Map<Id, DistinctPair>();
  const restantes = (tete: Id) => chaine(tete).filter((o) => !parties.has(o.id));
  for (const id of operationIds) {
    if (!avecCopie.has(id)) {
      parties.add(id);
      continue;
    }
    for (const tete of ops.keys()) {
      const avant = restantes(tete);
      const partie = avant.find((o) => o.id === id);
      const restent = avant.filter((o) => o.id !== id);
      if (!partie || !restent.length) continue;
      for (const autre of ops.keys()) {
        const { accountId, amount } = ops.get(autre)!;
        if (autre === tete || accountId !== partie.accountId || amount !== partie.amount) continue;
        const siennes = restantes(autre);
        if (siennes.some((o) => avant.includes(o))) continue;
        if (!separes([partie], siennes, distinctes) && !siennes.some((o) => marksOpposed(partie, o))) continue;
        for (const x of restent)
          for (const y of siennes) {
            if (estDistincte(distinctes, x.id, y.id) || jumelles(x, y) || (!estDistincte(distinctes, id, y.id) && !resemblanceOf([x], [y]))) continue;
            const p = distinctPair(x.id, y.id);
            out.set(p.id, p);
          }
      }
    }
    for (const p of out.keys()) distinctes.add(p);
    parties.add(id);
  }
  return [...out.values()].filter((p) => !parties.has(p.firstOperationId) && !parties.has(p.secondOperationId));
}

// ── L'import ──────────────────────────────────────────────────────────────────────────────────

/**
 * Les paires que cet import garde comme distinctes (#578, point 3), lues sur le grand livre où il vient
 * d'écrire : deux lignes du relevé, qui sont deux opérations, et une nouvelle ligne et chacune des opérations déjà
 * là que l'étape des doublons n'a pas dite la même, copies comprises. Elles se gardent de ligne à ligne, sans
 * s'arrêter à celles qu'une copie ou une autre réponse sépare déjà : un geste peut la leur retirer. Seules se
 * gardent celles qui se ressemblent, à trois jours au plus, et à six entre deux lignes du relevé. `statement` :
 * les opérations de toutes les lignes du relevé, déjà connues comprises ; `imported` : les nouvelles. Une paire
 * que la synchronisation proposait déjà, sans réponse, se propose encore quand une ligne en rapproche un côté.
 */
export function pairsAnsweredByImport(ledger: Ledger, statement: ReadonlySet<Id>, imported: ReadonlySet<Id>): DistinctPair[] {
  const distinctes = ditesDistinctes(ledger);
  const { ops, chaine } = lirePaires(ledger).g;
  // Chaque ligne, et les mouvements dont elle est : un seul, hors d'un double rapprochement (#481).
  const tetes = new Map<Id, Id[]>();
  const groupes = new Map<string, Operation[]>();
  for (const tete of ops.keys())
    for (const o of chaine(tete)) {
      const siennes = tetes.get(o.id);
      if (siennes) siennes.push(tete);
      else {
        tetes.set(o.id, [tete]);
        const cle = `${o.accountId}|${o.amount}`;
        const g = groupes.get(cle);
        if (g) g.push(o);
        else groupes.set(cle, [o]);
      }
    }
  /** La nouvelle ligne en rapproche une dont la synchronisation proposait déjà ce mouvement, sans réponse. */
  const enAttente = (ligne: Operation, autre: Operation): boolean => {
    const rapprochees = chaine(tetes.get(ligne.id)![0]!).filter((o) => o.id !== ligne.id);
    const siennes = chaine(tetes.get(autre.id)![0]!);
    if (!rapprochees.length || siennes.some((o) => statement.has(o.id))) return false;
    return !separes(rapprochees, siennes, distinctes) && !!resemblanceOf(rapprochees, siennes);
  };
  const out = new Map<Id, DistinctPair>();
  const garder = (a: Id, b: Id) => {
    const p = distinctPair(a, b);
    if (!distinctes.has(p.id)) out.set(p.id, p);
  };
  for (const g of groupes.values()) {
    if (g.length < 2) continue;
    for (const [a, b] of couplesProches(g, ECART_MEME_RELEVE)) {
      const duReleve = statement.has(a.id) && statement.has(b.id);
      if (!duReleve && !imported.has(a.id) && !imported.has(b.id)) continue;
      if (tetes.get(a.id)!.some((t) => tetes.get(b.id)!.includes(t)) || jumelles(a, b) || !resemblanceOf([a], [b], duReleve ? ECART_MEME_RELEVE : ECART_MEME_OPERATION)) continue;
      if (duReleve || !(imported.has(a.id) ? enAttente(a, b) : enAttente(b, a))) garder(a.id, b.id);
    }
  }
  // Deux lignes du relevé trop loin l'une de l'autre, que d'autres sources rapprochent de deux qui se ressemblent.
  const { voisines } = graphe({ ...ledger, distinctPairs: [...(ledger.distinctPairs ?? []), ...out.values()] });
  for (const [a, autres] of voisines)
    for (const b of autres.keys()) {
      const [la, lb] = [a, b].map((t) => chaine(t).find((o) => statement.has(o.id)));
      if (la && lb) garder(la.id, lb.id);
    }
  return [...out.values()];
}
