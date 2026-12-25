/**
 * La même opération importée de deux sources (#577, D88) : la dernière venue rapproche celle qui était
 * là — sa copie —, et compte à sa place. Partout ailleurs, elle **est** l'opération : les calculs, les
 * propositions et les gestes lisent le grand livre où elle porte ce que sa copie rapproche — l'occurrence
 * d'un flux, une saisie — et où la copie n'est pas (`lectureUnie`) ; ce qu'un geste y écrit revient sur
 * les lignes du fichier, le lien au bout de la chaîne, sans défaire la copie (`surLectureUnie`).
 */
import { partKey } from './ids.js';
import { gardeInconnu } from './protection.js';
import type { Patch } from './matching.js';
import { alive, crossedResumptions, withCountedOtherSides, type Id, type Ledger, type Operation, type SubOperation } from './model.js';
import { liveSubOperations } from './suboperations.js';

interface Union {
  ledger: Ledger;
  /** Pour chaque opération qui compte et en rapproche une d'une autre source, ses copies, de proche en proche. */
  copies: Map<Id, Operation[]>;
  /** Ces opérations, telles que le grand livre uni les porte. */
  unies: Map<Id, Operation>;
  /** Les opérations dont l'autre côté du virement se lit ailleurs que sur la ligne désignée : ce qui se lit, ce qui est écrit. */
  autresCotes: Map<Id, { lu: Id; ecrit: Id }>;
}

const cache = new WeakMap<Operation[], { operations: Operation[]; subOperations: SubOperation[]; empreinte: string; union: Union }>();
const memes = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((x, i) => x === b[i]);

const rapprocheEncore = (o: Operation) => !o.deletedAt && o.origin === 'imported' && !!o.resumedOperationId;

/** La copie qu'une opération importée rapproche directement : une opération importée vivante d'une autre source. */
export function copyOf(ledger: Ledger, op: Operation): Operation | undefined {
  return rapprocheEncore(op) ? copieLue(ledger)(op) : undefined;
}

/** `copyOf`, pour qui la lit de plusieurs opérations : le grand livre ne se parcourt qu'une fois (#792). */
function copieLue(ledger: Ledger): (op: Operation) => Operation | undefined {
  const ignorees = new Set(crossedResumptions(ledger.operations).map((c) => c.ignoredId));
  const importees = new Map(ledger.operations.flatMap((o) => (!o.deletedAt && o.origin === 'imported' ? [[o.id, o] as const] : [])));
  return (op) => (rapprocheEncore(op) && !ignorees.has(op.id) && op.resumedOperationId !== op.id ? importees.get(op.resumedOperationId!) : undefined);
}

/**
 * Supprimer `operationIds` referme la chaîne des copies (#577) : chaque opération qui reste et qui en
 * rapprochait une directement, avec la plus proche copie qui reste au-dessous, qu'elle rapproche désormais.
 * Sans copie restante au-dessous, elle n'y est pas : son rapprochement se défait.
 */
export function chainClosures(ledger: Ledger, operationIds: Iterable<Id>): Map<Id, Id> {
  const retirees = new Set(operationIds);
  const out = new Map<Id, Id>();
  const copieDe = copieLue(ledger);
  for (const o of ledger.operations) {
    if (retirees.has(o.id) || !o.resumedOperationId || !retirees.has(o.resumedOperationId)) continue;
    const vues = new Set<Id>([o.id]);
    let copie = copieDe(o);
    while (copie && retirees.has(copie.id) && !vues.has(copie.id)) {
      vues.add(copie.id);
      copie = copieDe(copie);
    }
    if (copie && !vues.has(copie.id)) out.set(o.id, copie.id);
  }
  return out;
}

/**
 * Des opérations s'en vont — supprimées, ou repartant de zéro — alors qu'une copie d'une autre source, ou celle
 * qui la rapproche, reste un virement vers le même compte (#578) : le virement tient. Ce qui désignait l'une
 * d'elles comme son autre côté désigne celle qui reste, et celles qui s'en vont ne portent plus de virement : les
 * défaire ensuite n'en retire à personne. Un côté dont rien ne reste n'y est pas : l'autre se libère (#488, point 5).
 */
export function transferSidesKept(ledger: Ledger, operationIds: Iterable<Id>): Operation[] {
  const partent = new Set(operationIds);
  const vivantes = new Map(alive(ledger.operations).map((o) => [o.id, o]));
  if (![...partent].some((id) => vivantes.has(id))) return [];
  const voisines = new Map<Id, Id[]>();
  const designent = new Map<Id, Id[]>();
  const ajouter = (m: Map<Id, Id[]>, a: Id, b: Id) => void (m.get(a)?.push(b) ?? m.set(a, [b]));
  const rapprochees = new Set<Id>();
  for (const o of vivantes.values()) {
    if (o.transferOperationId) ajouter(designent, o.transferOperationId, o.id);
    if (!rapprocheEncore(o) || vivantes.get(o.resumedOperationId!)?.origin !== 'imported') continue;
    ajouter(voisines, o.id, o.resumedOperationId!);
    ajouter(voisines, o.resumedOperationId!, o.id);
    rapprochees.add(o.resumedOperationId!);
  }
  // Les lignes d'un même mouvement, d'une source à l'autre.
  const memeMouvement = (ids: Iterable<Id>): Set<Id> => {
    const out = new Set(ids);
    for (const id of out) for (const v of voisines.get(id) ?? []) out.add(v);
    return out;
  };
  const enFace = (ids: Set<Id>): Set<Id> => memeMouvement([...ids].flatMap((id) => [vivantes.get(id)!.transferOperationId ?? '', ...(designent.get(id) ?? [])]).filter((id) => vivantes.has(id)));

  const ecrites = new Map<Id, Operation>();
  const lire = (id: Id) => ecrites.get(id) ?? vivantes.get(id)!;
  for (const id of partent) {
    const part = vivantes.get(id);
    if (!part || (!part.transferOperationId && !designent.has(id))) continue;
    const autres = enFace(memeMouvement([id]));
    if (!autres.size) continue;
    const compte = vivantes.get([...autres][0]!)!.accountId;
    // Le même côté, lu aussi depuis l'autre : deux sources dont seul l'autre côté est rapproché y ont chacune leur ligne.
    const restent = [...enFace(autres)].filter((x) => !partent.has(x) && vivantes.get(x)!.accountId === part.accountId && vivantes.get(x)!.transferAccountId === compte).sort();
    if (!restent.length) continue;
    const compteEncore = restent.find((x) => !rapprochees.has(x)) ?? restent[0]!;
    for (const a of autres) {
      const autre = lire(a);
      if (partent.has(a) || !autre.transferOperationId || !partent.has(autre.transferOperationId)) continue;
      const cote = restent.find((x) => lire(x).transferOperationId === a) ?? compteEncore;
      ecrites.set(a, { ...autre, transferOperationId: cote });
      if (!vivantes.has(lire(cote).transferOperationId ?? '')) ecrites.set(cote, { ...lire(cote), transferOperationId: a });
    }
    const { transferAccountId: _compte, transferOperationId: _autre, ...sans } = lire(id);
    ecrites.set(id, sans);
  }
  return [...ecrites.values()];
}

/** L'opération a une copie sous elle : ce qui se lit d'elle dans le grand livre uni. */
function union(ledger: Ledger): Union | undefined {
  const rapprochent = ledger.operations.filter(rapprocheEncore);
  if (!rapprochent.length) return undefined;
  const importees = new Map(ledger.operations.flatMap((o) => (!o.deletedAt && o.origin === 'imported' ? [[o.id, o] as const] : [])));
  const suivante = new Map<Id, Operation>();
  // Deux opérations qui se rapprochent l'une l'autre se lisent dans un seul sens (#578, point 6).
  const ignorees = new Set(crossedResumptions(rapprochent).map((c) => c.ignoredId));
  for (const o of rapprochent) {
    if (ignorees.has(o.id)) continue;
    const c = importees.get(o.resumedOperationId!);
    if (c && c.id !== o.id) suivante.set(o.id, c);
  }
  if (!suivante.size) return undefined;
  const empreinte = JSON.stringify([...suivante].map(([id, c]) => [importees.get(id), c]));
  const vu = cache.get(ledger.operations);
  if (vu && vu.empreinte === empreinte && memes(vu.operations, ledger.operations) && memes(vu.subOperations, ledger.subOperations)) return { ...vu.union, ledger: { ...ledger, operations: vu.union.ledger.operations, subOperations: vu.union.ledger.subOperations } };

  const copiees = new Set([...suivante.values()].map((c) => c.id));
  const copies = new Map<Id, Operation[]>();
  const unies = new Map<Id, Operation>();
  const ventilees = new Set(liveSubOperations(ledger.subOperations).map((s) => s.operationId));
  for (const id of suivante.keys()) {
    if (copiees.has(id)) continue;
    const chaine: Operation[] = [];
    for (let c = suivante.get(id); c && !chaine.includes(c); c = suivante.get(c.id)) chaine.push(c);
    const bout = chaine[chaine.length - 1]!;
    const unie: Operation = { ...importees.get(id)! };
    delete unie.resumedOperationId;
    if (bout.plannedFlowId && bout.plannedDate) Object.assign(unie, { plannedFlowId: bout.plannedFlowId, plannedDate: bout.plannedDate });
    if (bout.resumedOperationId && !ignorees.has(bout.id)) unie.resumedOperationId = bout.resumedOperationId;
    // Non traitée et sans ventilation, elle n'a rien gardé de sa copie, même classée (`undoOccurrence`).
    if (chaine[0]!.state !== 'untreated' && (unie.state !== 'untreated' || ventilees.has(id))) unie.takenOver = true;
    copies.set(id, chaine);
    unies.set(id, unie);
  }
  const restent = ledger.operations.flatMap((o) => (copiees.has(o.id) ? [] : [unies.get(o.id) ?? o]));
  const operations = withCountedOtherSides(ledger.operations, restent);
  const autresCotes = new Map<Id, { lu: Id; ecrit: Id }>();
  for (const [i, o] of operations.entries()) if (o !== restent[i]) autresCotes.set(o.id, { lu: o.transferOperationId!, ecrit: restent[i]!.transferOperationId! });
  const lu: Ledger = {
    ...ledger,
    operations,
    subOperations: ledger.subOperations.filter((s) => !copiees.has(s.operationId)),
  };
  const faite: Union = { ledger: lu, copies, unies, autresCotes };
  cache.set(ledger.operations, { operations: [...ledger.operations], subOperations: [...ledger.subOperations], empreinte, union: faite });
  return faite;
}

/** Le grand livre où une opération et ses copies d'autres sources n'en font qu'une ; le même, s'il n'y a aucune copie. */
export function lectureUnie(ledger: Ledger): Ledger {
  return union(ledger)?.ledger ?? ledger;
}

/** Pour chaque opération qui compte et en rapproche une d'une autre source, ses copies, de proche en proche. */
export function copiesByOperation(ledger: Ledger): Map<Id, Operation[]> {
  return union(ledger)?.copies ?? new Map<Id, Operation[]>();
}

/**
 * La ventilation de l'opération `from`, à tous ses niveaux, recopiée sur `to` (D88) : chaque copie a
 * l'identité établie de la part qu'elle recopie (`partKey` ; D09, amendé par #557).
 */
export function copiedVentilation(subs: SubOperation[], from: Id, to: Id): SubOperation[] {
  const siennes = subs.filter((s) => s.operationId === from);
  const ids = new Map(siennes.map((s) => [s.id, partKey(to, s.id)]));
  return siennes.map((s) => ({ ...s, id: ids.get(s.id)!, operationId: to, ...(s.parentId ? { parentId: ids.get(s.parentId)! } : {}) }));
}

type Liens = Pick<Operation, 'plannedFlowId' | 'plannedDate' | 'resumedOperationId'>;
const liensDe = ({ plannedFlowId, plannedDate, resumedOperationId }: Liens): Liens => ({
  ...(plannedFlowId ? { plannedFlowId } : {}),
  ...(plannedDate ? { plannedDate } : {}),
  ...(resumedOperationId ? { resumedOperationId } : {}),
});
export function withoutLinks<T extends Liens>(op: T): T {
  const next = { ...op };
  delete next.plannedFlowId;
  delete next.plannedDate;
  delete next.resumedOperationId;
  return next;
}

/**
 * Un geste, calculé sur le grand livre uni et rendu en lignes du fichier : l'opération qui a une copie la
 * garde ; ce que le geste lui fait rapprocher, ou ne plus rapprocher, s'écrit au bout de la chaîne. Une
 * copie que rien n'a classée prend alors ce que le geste a établi : défaire la copie laisse une opération
 * rapprochée et ventilée comme une autre.
 */
export function surLectureUnie<P extends Patch>(ledger: Ledger, geste: (uni: Ledger) => P): P {
  const u = union(ledger);
  if (!u) return geste(ledger);
  const patch = geste(u.ledger);
  const operations = new Map<Id, Operation>();
  const subOperations = [...patch.subOperations];
  for (const ecrite of patch.operations) {
    // L'autre côté du virement, que le geste n'a pas changé, reste écrit comme il l'était (#578).
    const cote = u.autresCotes.get(ecrite.id);
    const o = cote && ecrite.transferOperationId === cote.lu ? { ...ecrite, transferOperationId: cote.ecrit } : ecrite;
    const copies = u.copies.get(o.id);
    if (!copies) {
      operations.set(o.id, o);
      continue;
    }
    const brute = withoutLinks(o);
    delete brute.takenOver;
    operations.set(o.id, { ...brute, resumedOperationId: copies[0]!.id });
    const avant = liensDe(u.unies.get(o.id)!);
    const apres = liensDe(o);
    if (JSON.stringify(avant) === JSON.stringify(apres)) continue;
    const nouveau = Object.keys(apres).length > 0 && Object.keys(avant).length === 0;
    for (const [i, c] of copies.entries()) {
      const bout = i === copies.length - 1;
      const aClasser = nouveau && c.state === 'untreated';
      if (!bout && !aClasser) continue;
      const next: Operation = bout ? { ...withoutLinks(c), ...apres } : { ...c };
      if (aClasser) {
        next.state = o.state;
        if (o.transferAccountId && !next.transferAccountId) next.transferAccountId = o.transferAccountId;
        if (!liveSubOperations(ledger.subOperations).some((s) => s.operationId === c.id)) {
          const parts = new Map(liveSubOperations(u.ledger.subOperations).map((s) => [s.id, s]));
          for (const s of patch.subOperations) parts.set(s.id, gardeInconnu(parts.get(s.id), s));
          for (const id of patch.removedSubOperations ?? []) parts.delete(id);
          subOperations.push(...copiedVentilation([...parts.values()], o.id, c.id));
        }
      }
      operations.set(c.id, next);
    }
  }
  return { ...patch, operations: [...operations.values()], subOperations };
}

/**
 * L'opération importée `operation` rapproche `there`, déjà là, venue d'une autre source (#577, point 5) :
 * elle en prend la ventilation, l'état, la marque exceptionnelle, le virement et son appariement. Ce qui la
 * désignait comme l'autre côté de son virement désigne désormais l'opération.
 */
export function resumeCopy(ledger: Ledger, operation: Operation, there: Operation): Patch {
  const autreCote = alive(ledger.operations).some((o) => o.id === there.transferOperationId);
  const next: Operation = {
    ...operation,
    state: there.state,
    resumedOperationId: there.id,
    ...(there.oneOff ? { oneOff: true } : {}),
    ...(there.transferAccountId ? { transferAccountId: there.transferAccountId } : {}),
    ...(autreCote ? { transferOperationId: there.transferOperationId! } : {}),
  };
  const designent = alive(ledger.operations).filter((o) => o.transferOperationId === there.id && o.id !== operation.id);
  return {
    operations: [next, ...designent.map((o) => ({ ...o, transferOperationId: operation.id }))],
    subOperations: copiedVentilation(liveSubOperations(ledger.subOperations), there.id, operation.id),
    removedSubOperations: [],
  };
}

/**
 * `op` ne rapproche plus sa copie `there` : la copie retrouve l'autre côté de son virement, si `op` le
 * tenait d'elle ; s'il a changé de côté depuis, elle n'en désigne plus ; si l'autre côté la désigne toujours,
 * rien ne change. Ce que `op` devient d'autre est au
 * geste (`undoResumption`).
 */
export function releaseCopy(ledger: Ledger, op: Operation, there: Operation): Operation[] {
  const next: Operation = { ...op };
  delete next.resumedOperationId;
  if (!there.transferOperationId) return [next];
  // L'autre côté, ou celui qui l'a rapproché depuis.
  const vivantes = alive(ledger.operations);
  // Chacune avait son autre côté, et l'a gardé (#578) : la copie n'a rien à retrouver.
  if (vivantes.find((o) => o.id === there.transferOperationId)?.transferOperationId === there.id) return [next];
  const tete = (id: Id | undefined): Operation | undefined => {
    let o = vivantes.find((x) => x.id === id);
    const vues = new Set<Id>();
    while (o && !vues.has(o.id)) {
      vues.add(o.id);
      const par = vivantes.find((x) => x.origin === 'imported' && x.resumedOperationId === o!.id);
      if (!par) break;
      o = par;
    }
    return o;
  };
  const autre = tete(there.transferOperationId);
  if (autre && op.transferOperationId && tete(op.transferOperationId)?.id === autre.id) {
    delete next.transferOperationId;
    const designent = vivantes.filter((o) => o.transferOperationId === op.id && o.id !== there.id);
    return [next, { ...there, transferOperationId: autre.id }, ...designent.map((o) => ({ ...o, transferAccountId: there.accountId, transferOperationId: there.id }))];
  }
  if (autre?.transferOperationId === there.id) return [next];
  const libre: Operation = { ...there };
  delete libre.transferOperationId;
  return [next, libre];
}
