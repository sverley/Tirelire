/**
 * La répartition d'un virement apparié, telle que les écrans la montrent et la corrigent (#857) : la même
 * depuis chacune de ses deux lignes, dans le signe de la ligne ; le doute, quand deux répartitions décidées
 * se contredisent, et le geste qui le lève. Le choix de la ligne qui compte est celui des soldes
 * (`repartition-virement.ts`).
 */
import { automationsByRank, outcomeFor } from './automations.js';
import { manualEdit, type SubOperationDraft } from './edit.js';
import { lectureUnie, surLectureUnie } from './copies.js';
import { shortDate } from './dates.js';
import { emptyPatch, type Patch } from './matching.js';
import { alive, isLocked, shownLabel, type Cents, type Id, type ISODate, type Ledger, type Operation, type Share, type SubOperation } from './model.js';
import { formatCents } from './money.js';
import { MESSAGE_PROTEGEE, ventilationsProtegees } from './protection.js';
import { deuxDecisions, parTirelire, sharedLines, transferReader, uneSeuleRepartition, type ReadTransfer } from './repartition-virement.js';
import { countedLines, liveSubOperations, type CountedLine } from './suboperations.js';

/** Ce que la répartition d'un virement donne à une tirelire, dans le signe de la ligne où elle se lit. */
export interface TransferRepartitionPart {
  tirelireId: Id;
  tirelireName: string;
  amount: Cents;
}

/** La répartition d'un virement apparié, lue depuis l'une de ses deux lignes. */
export interface TransferRepartition {
  operationId: Id;
  /** L'autre ligne du virement. */
  otherOperationId: Id;
  /** La ligne qui porte la répartition ; absente, le virement est non affecté. */
  carrierId?: Id;
  parts: TransferRepartitionPart[];
  /** Ses parts, en mots ; vide si le virement est non affecté. */
  text: string;
  /** Les tirelires que cette ligne porte, ou qu'un automatisme lui donne, et qui ne comptent pas. */
  uncountedTirelireIds: Id[];
  /** Ce que la ligne en dit : la répartition vaut pour les deux lignes, et ce qui ne compte pas. */
  note: string;
}

const noms = (ledger: Ledger) => new Map(alive(ledger.tirelires).map((t) => [t.id, t.name]));

function partsLues(lines: readonly CountedLine[], nomDe: Map<Id, string>, signe = 1): TransferRepartitionPart[] {
  return [...parTirelire(lines)].flatMap(([tirelireId, amount]) => (nomDe.has(tirelireId) ? [{ tirelireId, tirelireName: nomDe.get(tirelireId)!, amount: signe * amount }] : []));
}

const liste = (mots: string[]) => (mots.length > 1 ? `${mots.slice(0, -1).join(', ')} et ${mots.at(-1)}` : (mots[0] ?? ''));

/** Une répartition, dite : « « Épargne » 400,00 € et « Vacances » 100,00 € ». */
function repartitionText(parts: readonly TransferRepartitionPart[]): string {
  return liste(parts.map((p) => `« ${p.tirelireName} » ${formatCents(Math.abs(p.amount))}`));
}

/** La répartition de chaque virement apparié, par l'identifiant de chacune de ses deux lignes (#857, points 6 et 10) ; vide sans aucune tirelire. */
export function transferRepartitions(ledger: Ledger): Map<Id, TransferRepartition> {
  const { ids, read } = transferReader(ledger);
  const out = new Map<Id, TransferRepartition>();
  if (!ids.length) return out;
  const nomDe = noms(ledger);
  if (!nomDe.size) return out;
  const donnees = tireliresDesAutomatismes(ledger);
  for (const id of ids) {
    const t = read(id)!;
    const { operation } = t.side;
    const other = t.other.operation;
    const porteuse = t.carrierId;
    const parts = porteuse === undefined ? [] : partsLues(t.lines.get(porteuse)!, nomDe, porteuse === id ? 1 : -1);
    const nonComptees =
      porteuse === undefined || porteuse === id ? [] : [...new Set([...partsLues(t.lines.get(id)!, nomDe).map((p) => p.tirelireId), ...donnees(operation).filter((x) => nomDe.has(x))])];
    const qui = nonComptees.map((x) => `« ${nomDe.get(x)!} »`);
    out.set(id, {
      operationId: id,
      otherOperationId: other.id,
      ...(porteuse ? { carrierId: porteuse } : {}),
      parts,
      text: repartitionText(parts),
      uncountedTirelireIds: nonComptees,
      note:
        (parts.length ? 'Répartition du virement, la même pour ses deux lignes.' : 'Virement laissé hors tirelires, sur ses deux lignes.') +
        (qui.length ? ` ${liste(qui)}, que cette ligne porte ou qu’un automatisme lui donne, ne ${qui.length > 1 ? 'comptent' : 'compte'} pas : la répartition est celle de la ligne du ${shortDate(other.date)}.` : ''),
    });
  }
  return out;
}

/** Les tirelires que les automatismes donnent à une opération qu'ils peuvent classer ; aucune à une opération verrouillée (D22). */
function tireliresDesAutomatismes(ledger: Ledger): (op: Operation) => Id[] {
  const rules = automationsByRank(ledger);
  const categories = new Map(alive(ledger.categories).map((c) => [c.id, c]));
  return (op) => {
    if (isLocked(op) || !rules.length) return [];
    const o = outcomeFor(op, rules, categories);
    return o.keepsVentilation ? [] : o.allocation.flatMap((l) => (l.tirelireId ? [l.tirelireId] : []));
  };
}

/**
 * Les lignes comptées de chaque opération du fichier, telles que les soldes les lisent (#857) : la ligne d'un
 * virement qui ne porte pas sa répartition la montre dans son signe, avec ses propres catégories.
 */
export function linesAsRead(ledger: Ledger): Map<Id, CountedLine[]> {
  const parts = new Map<Id, SubOperation[]>();
  for (const s of liveSubOperations(ledger.subOperations)) {
    const siennes = parts.get(s.operationId);
    if (siennes) siennes.push(s);
    else parts.set(s.operationId, [s]);
  }
  const out = new Map(alive(ledger.operations).map((o) => [o.id, countedLines(o, parts.get(o.id) ?? [])]));
  const { ids, read } = transferReader(ledger);
  for (const id of ids) {
    const t = read(id)!;
    if (lueDeLAutre(t)) out.set(id, sharedLines(t.side.operation, t.lines.get(id)!, t.lines.get(t.carrierId!)!));
  }
  return out;
}

const lueDeLAutre = (t: ReadTransfer): boolean => t.carrierId === t.other.operation.id;

/**
 * Les parts que montre l'éditeur au premier niveau d'une ligne de virement dont l'autre porte la répartition
 * (#857, point 7) : celle-ci, dans le signe de la ligne, avec les catégories de la ligne. Sans identifiant : les enregistrer
 * les pose sur cette ligne. `undefined` : l'opération montre ses propres parts.
 */
export function partsFromOtherSide(ledger: Ledger): (operationId: Id) => SubOperationDraft[] | undefined {
  const { read } = transferReader(ledger);
  return (operationId) => {
    const t = read(operationId);
    return t && lueDeLAutre(t) ? partsDeLAutre(t) : undefined;
  };
}

function partsDeLAutre(t: ReadTransfer): SubOperationDraft[] {
  const op = t.side.operation;
  const autre = t.other.operation;
  const siennes = t.parts.get(autre.id)!;
  const categories = new Set(t.lines.get(op.id)!.map((l) => l.categoryId));
  const [seule] = categories;
  if (categories.size > 1 || op.amount !== -autre.amount || siennes.some((s) => s.parentId)) {
    return sharedLines(op, t.lines.get(op.id)!, t.lines.get(autre.id)!).flatMap((l) =>
      l.categoryId || l.tirelireId
        ? [{ ...(l.categoryId ? { categoryId: l.categoryId } : {}), ...(l.tirelireId ? { tirelireId: l.tirelireId } : {}), ...(l.replenishment ? { replenishment: l.replenishment } : {}), share: { kind: 'fixed' as const, amount: l.amount } }]
        : [],
    );
  }
  const montants = new Map(t.lines.get(autre.id)!.map((l) => [l.id, l.amount]));
  const part = (s: SubOperation): Share => {
    if (s.share.kind === 'variable' && !fixe) return { kind: 'variable' };
    const amount = -montants.get(s.id)!;
    // L'arrondi d'un pourcentage n'est pas le même dans les deux signes : la part garde alors son montant, au centime.
    return s.share.kind === 'percent' && Math.round((op.amount * s.share.pct) / 100) === amount ? { ...s.share } : { kind: 'fixed', amount };
  };
  // Une part sans tirelire ni catégorie ne se montre pas : ce qu'elle laisse non affecté ne va pas à la part variable, qui garde alors son montant.
  const tait = (s: SubOperation) => !s.tirelireId && !seule && s.share.kind !== 'variable';
  const fixe = siennes.some(tait);
  const drafts = siennes.flatMap((s): SubOperationDraft[] =>
    s.tirelireId || seule
      ? [{ ...(seule ? { categoryId: seule } : {}), ...(s.tirelireId ? { tirelireId: s.tirelireId } : {}), ...(s.replenishment ? { replenishment: s.replenishment } : {}), ...(s.date ? { date: s.date } : {}), share: part(s) }]
      : [],
  );
  // La catégorie de la ligne vaut aussi pour ce que la répartition laisse non affecté.
  return seule && !drafts.some((d) => d.share.kind === 'variable') && t.lines.get(autre.id)!.some((l) => !l.subOperationId) ? [...drafts, { categoryId: seule, share: { kind: 'variable' } }] : drafts;
}

/** Une ligne d'un virement dont la répartition est en doute. */
export interface TransferDoubtSide {
  operationId: Id;
  label: string;
  date: ISODate;
  accountId: Id;
  accountName: string;
  amount: Cents;
  /** Sa répartition, dans son signe, et en mots. */
  parts: TransferRepartitionPart[];
  text: string;
}

/** Un virement dont les deux lignes ont chacune une répartition décidée, différente de l'autre (#857, point 12). */
export interface TransferRepartitionDoubt {
  /** Le débit, puis le crédit. */
  sides: [TransferDoubtSide, TransferDoubtSide];
  /** Celle que les calculs retiennent en attendant. */
  keptId: Id;
}

/** Les doutes sur la répartition d'un virement, dans l'ordre du grand livre ; rien ne s'écrit (I10). */
export function transferRepartitionDoubts(ledger: Ledger): TransferRepartitionDoubt[] {
  const { ids, read } = transferReader(ledger);
  if (!ids.length) return [];
  const nomDe = noms(ledger);
  const comptes = new Map(ledger.accounts.map((a) => [a.id, a.name]));
  const donnees = tireliresDesAutomatismes(ledger);
  const out: TransferRepartitionDoubt[] = [];
  const vues = new Set<Id>();
  for (const id of ids) {
    if (vues.has(id)) continue;
    const t = read(id)!;
    vues.add(t.other.operation.id);
    // Ce qu'un automatisme a posé, même sur une ligne qui rapproche une occurrence, n'est pas une décision.
    if (!deuxDecisions(t) || donnees(t.side.operation).length || donnees(t.other.operation).length) continue;
    const cotes = [t.side.operation, t.other.operation].sort((a, b) => a.amount - b.amount).map((o): TransferDoubtSide => {
      const parts = partsLues(t.lines.get(o.id)!, nomDe);
      return { operationId: o.id, label: shownLabel(o), date: o.date, accountId: o.accountId, accountName: comptes.get(o.accountId) ?? o.accountId, amount: o.amount, parts, text: repartitionText(parts) };
    });
    out.push({ sides: [cotes[0]!, cotes[1]!], keptId: t.carrierId! });
  }
  return out;
}

/**
 * « Garder celle-ci » (#857, point 12) : la répartition de la ligne `operationId` devient celle du virement,
 * l'autre perd la sienne, et les deux se verrouillent (D22).
 */
export function keepTransferRepartition(ledger: Ledger, operationId: Id): { ok: true; patch: Patch } | { ok: false; message: string } {
  if (!transferRepartitionDoubts(ledger).some((d) => d.sides.some((s) => s.operationId === operationId))) return { ok: false, message: 'Aucun doute ne porte sur la répartition de ce virement.' };
  const seule = uneSeuleRepartition(transferReader(ledger).read(operationId)!, operationId, (x) => ventilationsProtegees(x).size > 0);
  if (!seule) return { ok: false, message: MESSAGE_PROTEGEE };
  const patch = surLectureUnie(ledger, (l) => ({
    ...emptyPatch(),
    operations: l.operations.filter((o) => seule.verrouillees.includes(o.id) && !isLocked(o)).map((o) => manualEdit(o, {})),
    subOperations: seule.subOperations,
    removedSubOperations: seule.removed,
  }));
  return { ok: true, patch };
}
