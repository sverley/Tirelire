/**
 * Le classement d'une opération avant et après un passage des automatismes, en valeurs (D23, I10) : le même aperçu
 * pour la validation d'un budget JSON (#761) et pour le retrait d'un automatisme (#802), à l'écran comme par la ligne
 * de commande.
 */
import type { AutomationDiff } from './automations.js';
import { alive, shownLabel, type Id, type ISODate, type Ledger, type Operation, type OperationState, type Share, type SubOperation } from './model.js';
import { liveSubOperations } from './suboperations.js';

/** Une part du classement d'une opération : sa catégorie, sa tirelire, ce qu'elle prend, et ce qui la divise encore. */
export interface PartDeClassement {
  categoryId?: Id;
  tirelireId?: Id;
  share: Share;
  parts?: PartDeClassement[];
}

/** Le classement d'une opération : son état, ses parts, et si c'est une dépense exceptionnelle. */
export interface ClassementDOperation {
  state: OperationState;
  oneOff: boolean;
  parts: PartDeClassement[];
}

/** Le libellé montré d'une opération qu'un geste renomme (#1052), à côté de celui de la banque. */
export interface Relabel {
  bankLabel: string;
  before: string;
  after: string;
}

/** Une opération que le geste reclasse ou renomme, avant et après. */
export interface OperationReclassee {
  operationId: Id;
  date: ISODate;
  /** Son libellé montré, avant le geste. */
  label: string;
  /** Absent : son libellé ne change pas. */
  relabel?: Relabel;
  amount: number;
  accountId: Id;
  before: ClassementDOperation;
  after: ClassementDOperation;
}

const partDeClassement = (p: { categoryId?: Id; tirelireId?: Id; share: Share }): PartDeClassement => ({
  ...(p.categoryId ? { categoryId: p.categoryId } : {}),
  ...(p.tirelireId ? { tirelireId: p.tirelireId } : {}),
  share: p.share,
});

const niveaux = (subs: SubOperation[], parent?: Id): PartDeClassement[] =>
  subs
    .filter((s) => s.parentId === parent)
    .map((s) => {
      const parts = niveaux(subs, s.id);
      return { ...partDeClassement(s), ...(parts.length ? { parts } : {}) };
    });

/** Ce qu'un geste change au libellé montré d'une opération, `o` avant lui ; rien s'il reste le même. */
export const relabelOf = (o: Operation, after: string | undefined): { relabel?: Relabel } => (after === undefined || after === shownLabel(o) ? {} : { relabel: { bankLabel: o.label, before: shownLabel(o), after } });

const reclassee = (o: Operation, before: ClassementDOperation, after: ClassementDOperation, label?: string): OperationReclassee => ({ operationId: o.id, date: o.date, label: shownLabel(o), ...relabelOf(o, label), amount: o.amount, accountId: o.accountId, before, after });

const plusRecenteDAbord = (a: OperationReclassee, b: OperationReclassee) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0);

/** Les opérations dont le classement ou le libellé montré diffère d'un grand livre à l'autre, de la plus récente à la plus ancienne. */
export function classementsChanges(before: Ledger, after: Ledger): OperationReclassee[] {
  const lire = (l: Ledger) => {
    const subs = new Map<Id, SubOperation[]>();
    for (const s of liveSubOperations(l.subOperations)) subs.set(s.operationId, [...(subs.get(s.operationId) ?? []), s]);
    return (o: Operation): ClassementDOperation => ({ state: o.state, oneOff: !!o.oneOff, parts: niveaux(subs.get(o.id) ?? []) });
  };
  const avant = lire(before);
  const apres = lire(after);
  const anciennes = new Map(before.operations.map((o) => [o.id, o]));
  return alive(after.operations)
    .flatMap((o) => {
      const ancienne = anciennes.get(o.id)!;
      const a = avant(ancienne);
      const b = apres(o);
      return JSON.stringify(a) === JSON.stringify(b) && shownLabel(ancienne) === shownLabel(o) ? [] : [reclassee(ancienne, a, b, shownLabel(o))];
    })
    .sort(plusRecenteDAbord);
}

/** Les opérations qui changent, parmi celles d'un aperçu, de la plus récente à la plus ancienne. */
export function reclassements(diffs: AutomationDiff[]): OperationReclassee[] {
  return diffs
    .filter((d) => d.changed)
    .map(({ operation, before, after, label, reclassified }) => {
      const avant = niveaux(before.subOperations);
      const classement = { state: before.state, oneOff: before.oneOff, parts: avant };
      if (!reclassified) return reclassee(operation, classement, classement, label?.after);
      return reclassee(
        operation,
        classement,
        { state: after.state, oneOff: after.oneOff, parts: after.restored ? niveaux(after.restored) : after.keepsVentilation ? avant : after.allocation.map(partDeClassement) },
        label?.after,
      );
    })
    .sort(plusRecenteDAbord);
}
