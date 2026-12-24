/**
 * Le classement d'une opération avant et après un passage des automatismes, en valeurs (D23, I10) : le même aperçu
 * pour la validation d'un budget JSON (#761) et pour le retrait d'un automatisme (#802), à l'écran comme par la ligne
 * de commande.
 */
import type { AutomationDiff } from './automations.js';
import type { Id, ISODate, OperationState, Share, SubOperation } from './model.js';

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

/** Une opération que le geste reclasse, avant et après. */
export interface OperationReclassee {
  operationId: Id;
  date: ISODate;
  label: string;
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

/** Les opérations qui changent, parmi celles d'un aperçu, de la plus récente à la plus ancienne. */
export function reclassements(diffs: AutomationDiff[]): OperationReclassee[] {
  const niveaux = (subs: SubOperation[], parent?: Id): PartDeClassement[] =>
    subs
      .filter((s) => s.parentId === parent)
      .map((s) => {
        const parts = niveaux(subs, s.id);
        return { ...partDeClassement(s), ...(parts.length ? { parts } : {}) };
      });
  return diffs
    .filter((d) => d.changed)
    .map(({ operation: o, before, after }): OperationReclassee => {
      const avant = niveaux(before.subOperations);
      return {
        operationId: o.id,
        date: o.date,
        label: o.label,
        amount: o.amount,
        accountId: o.accountId,
        before: { state: before.state, oneOff: before.oneOff, parts: avant },
        after: { state: after.state, oneOff: after.oneOff, parts: after.restored ? niveaux(after.restored) : after.keepsVentilation ? avant : after.allocation.map(partDeClassement) },
      };
    })
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}
