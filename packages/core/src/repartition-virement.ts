/**
 * Un virement entre deux comptes n'a qu'une répartition entre les tirelires (#857 ; D19), même quand il a
 * deux lignes, une par relevé, appariées (D88) : celle d'une seule de ses lignes, à la date de cette ligne,
 * pour les deux comptes. L'autre ligne ne compte dans aucune tirelire ; elle se lit avec la répartition
 * retenue, dans son propre signe, et ses propres catégories.
 *
 * Le choix ne lit que ce que porte le fichier : le même sur tous les appareils (I8), quel que soit l'ordre
 * des imports. Rien ne s'écrit à la lecture (I10).
 */
import { lectureUnie } from './copies.js';
import { countedOperations, isLocked, type Cents, type Id, type Ledger, type Operation, type SubOperation } from './model.js';
import { countedLines, liveSubOperations, type CountedLine } from './suboperations.js';

/**
 * L'autre ligne de chaque virement apparié, dans les deux sens, parmi des opérations qui comptent
 * (`countedOperations`) : celles qui se désignent l'une l'autre, puis celles dont le lien n'est posé que d'un
 * côté ; si plusieurs désignent la même, la première par son identifiant.
 */
export function transferPairs(operations: Iterable<Operation>): Map<Id, Id> {
  const parId = new Map<Id, Operation>();
  for (const o of operations) parId.set(o.id, o);
  const liens = [...parId.values()].filter((o) => {
    const autre = o.transferOperationId ? parId.get(o.transferOperationId) : undefined;
    return !!autre && autre.accountId !== o.accountId;
  });
  const out = new Map<Id, Id>();
  const lier = (a: Id, b: Id) => {
    if (out.has(a) || out.has(b)) return;
    out.set(a, b);
    out.set(b, a);
  };
  for (const o of liens) if (parId.get(o.transferOperationId!)!.transferOperationId === o.id) lier(o.id, o.transferOperationId!);
  for (const o of [...liens].sort((a, b) => (a.id < b.id ? -1 : 1))) lier(o.id, o.transferOperationId!);
  return out;
}

/** Une ligne d'un virement : l'opération, telle que le grand livre uni la porte, et si l'une de ses parts porte une tirelire. */
export interface TransferSide {
  operation: Operation;
  repartie: boolean;
}

/** Ce que vaut la répartition d'une ligne devant celle de l'autre : verrouillée, puis qui rapproche une occurrence ou une saisie, puis toute autre. */
function rang(o: Operation): number {
  if (isLocked(o)) return 2;
  return o.plannedFlowId || o.resumedOperationId ? 1 : 0;
}

/** La ligne dont la répartition est celle du virement (#857, point 2) ; à rang égal, le débit. `undefined` : aucune n'en a. */
export function retainedSide(a: TransferSide, b: TransferSide): Operation | undefined {
  if (!a.repartie || !b.repartie) return a.repartie ? a.operation : b.repartie ? b.operation : undefined;
  const [x, y] = [a.operation, b.operation];
  const ecart = rang(x) - rang(y) || Number(y.amount > 0) - Number(x.amount > 0);
  return ecart > 0 || (ecart === 0 && x.id < y.id) ? x : y;
}

/** Ces lignes comptées portent-elles une répartition : une tirelire de `tirelires`, ou n'importe laquelle sans elles ? */
export function estRepartie(lines: readonly Pick<CountedLine, 'tirelireId'>[], tirelires?: { has(id: Id): boolean }): boolean {
  return lines.some((l) => !!l.tirelireId && (!tirelires || tirelires.has(l.tirelireId)));
}

/**
 * Les lignes comptées d'une ligne de virement que la répartition ne porte pas : ses catégories, et les
 * tirelires de `retenues`, les lignes comptées de l'autre, dans le signe de l'opération. Leur somme reste le
 * montant de l'opération.
 */
export function sharedLines(op: Operation, own: readonly CountedLine[], retenues: readonly CountedLine[]): CountedLine[] {
  const signe = Math.sign(op.amount);
  const parts = retenues.flatMap((l) => (l.tirelireId && l.amount * signe < 0 ? [{ tirelireId: l.tirelireId, replenishment: l.replenishment, reste: Math.abs(l.amount) }] : []));
  const out: CountedLine[] = [];
  for (const ligne of own) {
    const { tirelireId: _tirelire, replenishment: _renflouement, ...nue } = ligne;
    let reste = ligne.amount * signe;
    if (reste <= 0) {
      out.push(nue);
      continue;
    }
    let rangDansLaLigne = 0;
    const poser = (montant: Cents, part?: (typeof parts)[number]) => {
      out.push({
        ...nue,
        id: rangDansLaLigne++ ? `${ligne.id}:${rangDansLaLigne}` : ligne.id,
        amount: signe * montant,
        ...(part ? { tirelireId: part.tirelireId, ...(part.replenishment ? { replenishment: part.replenishment } : {}) } : {}),
      });
      reste -= montant;
    };
    while (reste > 0 && parts.length) {
      const part = parts[0]!;
      const montant = Math.min(reste, part.reste);
      part.reste -= montant;
      poser(montant, part);
      if (!part.reste) parts.shift();
    }
    if (reste > 0) poser(reste);
  }
  return out;
}

/** Un virement apparié tel que les gestes le lisent : ses deux lignes, leurs parts, et celle qui porte la répartition. */
export interface ReadTransfer {
  side: TransferSide;
  other: TransferSide;
  /** Les parts de chaque ligne, vivantes, à tous leurs niveaux. */
  parts: Map<Id, SubOperation[]>;
  lines: Map<Id, CountedLine[]>;
  /** La ligne qui porte la répartition ; absente, le virement n'en a pas. */
  carrierId?: Id;
}

/** Lit les virements appariés d'un grand livre (#857) ; l'opération peut avoir une copie d'une autre source (#577). */
export function transferReader(ledger: Ledger): { ids: Id[]; read: (operationId: Id) => ReadTransfer | undefined } {
  const uni = lectureUnie(ledger);
  if (!uni.operations.some((o) => o.transferOperationId && !o.deletedAt)) return { ids: [], read: () => undefined };
  const comptent = new Map(countedOperations(uni.operations).map((o) => [o.id, o]));
  const paires = transferPairs(comptent.values());
  const parts = new Map<Id, SubOperation[]>();
  for (const s of liveSubOperations(uni.subOperations, new Set(paires.keys()))) {
    const siennes = parts.get(s.operationId);
    if (siennes) siennes.push(s);
    else parts.set(s.operationId, [s]);
  }
  const tirelires = new Set(ledger.tirelires.flatMap((t) => (t.deletedAt ? [] : [t.id])));
  return {
    ids: [...paires.keys()],
    read: (operationId) => {
      const autreId = paires.get(operationId);
      if (autreId === undefined) return undefined;
      const lines = new Map<Id, CountedLine[]>();
      const cote = (id: Id): TransferSide => {
        const operation = comptent.get(id)!;
        const siennes = countedLines(operation, parts.get(id) ?? []);
        lines.set(id, siennes);
        return { operation, repartie: estRepartie(siennes, tirelires) };
      };
      const side = cote(operationId);
      const other = cote(autreId);
      const porteuse = retainedSide(side, other);
      return { side, other, parts: new Map([operationId, autreId].map((id) => [id, parts.get(id) ?? []])), lines, ...(porteuse ? { carrierId: porteuse.id } : {}) };
    },
  };
}

/** Ce qu'une ligne du virement donne à chaque tirelire, dans le signe de l'opération. */
export function parTirelire(lines: readonly CountedLine[]): Map<Id, Cents> {
  const out = new Map<Id, Cents>();
  for (const l of lines) if (l.tirelireId) out.set(l.tirelireId, (out.get(l.tirelireId) ?? 0) + l.amount);
  for (const [id, montant] of out) if (montant === 0) out.delete(id);
  return out;
}

/**
 * Les deux lignes ont-elles chacune une répartition, différente de l'autre, que l'utilisateur ou un rapprochement a
 * décidée (#857, point 12) : la ligne est verrouillée, ou rapproche une occurrence ou une saisie ?
 */
export function deuxDecisions({ side, other, lines }: ReadTransfer): boolean {
  if (!side.repartie || !other.repartie || !rang(side.operation) || !rang(other.operation)) return false;
  const [ici, la] = [side, other].map((c) => parTirelire(lines.get(c.operation.id)!));
  return ici!.size !== la!.size || [...ici!].some(([id, montant]) => la!.get(id) !== -montant);
}

/**
 * La ligne dont le verrou, que ce geste ou ce passage vient de poser, ferait prévaloir la répartition sur celle que
 * portait l'autre (#857, points 8 et 10) ; `undefined` s'il n'en change pas. `a` et `b` : les deux lignes telles
 * qu'elles seraient écrites ; `verrouillees` : celles que le geste verrouille. Un verrou qui ne dit rien de la
 * répartition ne la change pas : la ligne rendue ne se verrouille pas.
 */
export function verrouQuiRenverse(a: TransferSide, b: TransferSide, verrouillees: { has(id: Id): boolean }): Id | undefined {
  const sansVerrou = ({ operation, repartie }: TransferSide): TransferSide => ({ operation: verrouillees.has(operation.id) ? { ...operation, state: 'reconciled' } : operation, repartie });
  const avant = retainedSide(sansVerrou(a), sansVerrou(b))?.id;
  const apres = retainedSide(a, b)?.id;
  return apres !== avant ? apres : undefined;
}

/** L'opération retirée de sa répartition : ses parts sans tirelire si elles portent des catégories, aucune sinon. */
export function sansRepartition(subs: readonly SubOperation[]): { subOperations: SubOperation[]; removed: Id[] } {
  if (!subs.some((s) => s.tirelireId)) return { subOperations: [], removed: [] };
  if (!subs.some((s) => s.categoryId)) return { subOperations: [], removed: subs.map((s) => s.id) };
  return {
    subOperations: subs.flatMap((s) => {
      if (!s.tirelireId && !s.replenishment) return [];
      const { tirelireId: _tirelire, replenishment: _renflouement, ...reste } = s;
      return [reste];
    }),
    removed: [],
  };
}

/** Ce qu'il faut écrire pour qu'une seule ligne du virement porte sa répartition : `verrouillees`, les opérations à verrouiller. */
export interface SingleRepartition {
  verrouillees: Id[];
  subOperations: SubOperation[];
  removed: Id[];
}

/**
 * Après un geste (#857, points 7 à 9 et 12) : `porteuse` garde sa répartition, l'autre ligne perd la sienne ;
 * sans elle, le virement reste non affecté. Se verrouillent la ligne qui la porte, celle dont les parts
 * changent, et les deux quand rien n'est affecté : aucun automatisme n'y revient. Rien n'est rendu si une ventilation venue
 * d'une version plus récente changerait (D100).
 */
export function uneSeuleRepartition(t: ReadTransfer, porteuse: Id | undefined, protegee: (subs: readonly SubOperation[]) => boolean): SingleRepartition | undefined {
  const out: SingleRepartition = { verrouillees: [], subOperations: [], removed: [] };
  for (const { operation } of [t.side, t.other]) {
    const parts = t.parts.get(operation.id)!;
    const retirees = operation.id === porteuse ? { subOperations: [], removed: [] } : sansRepartition(parts);
    const change = retirees.subOperations.length > 0 || retirees.removed.length > 0;
    if (change && protegee(parts)) return undefined;
    out.subOperations.push(...retirees.subOperations);
    out.removed.push(...retirees.removed);
    if (change || operation.id === porteuse || porteuse === undefined) out.verrouillees.push(operation.id);
  }
  return out;
}

/** Le même virement, une de ses lignes portant d'autres parts. */
export function avecParts(t: ReadTransfer, operationId: Id, subs: SubOperation[]): ReadTransfer {
  return { ...t, parts: new Map(t.parts).set(operationId, subs) };
}
