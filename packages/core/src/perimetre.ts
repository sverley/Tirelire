/**
 * Le périmètre d'un rapport (#628) : ce qu'il retient d'un projet. Il réunit des catégories avec leurs
 * sous-catégories, des tirelires, des comptes et des flux avec les versions qui leur succèdent (D51) ; une part
 * y entre dès qu'un seul de ces éléments la désigne, et n'y compte qu'une fois (D88). Interne au cœur.
 */
import { flowAllocation } from './automations.js';
import { alive, realizedOccurrence, type Cents, type Id, type ISODate, type Ledger, type Operation, type PlannedFlow } from './model.js';
import { plannedOperation, plannedSubOperations } from './operation-prevue.js';
import { countedLines, type CountedLine } from './suboperations.js';
import { withLaterVersions } from './version-flux.js';
import type { AccountTransfer, TransferPart } from './virements-comptes.js';

/** Les genres d'élément qu'un périmètre peut porter. */
export const SCOPE_KINDS = ['categories', 'tirelires', 'accounts', 'flows'] as const;
export type ScopeKind = (typeof SCOPE_KINDS)[number];

/** Ce qu'une lecture d'opérations demande à un périmètre : cette part en est-elle ? */
export interface PartScope {
  part(op: Operation, line: CountedLine): boolean;
  transferPart(t: AccountTransfer, p: TransferPart): boolean;
}

/** Une part d'une occurrence d'un flux, signée comme lui. */
export interface FlowPart {
  amount: Cents;
  categoryId?: Id;
  tirelireId?: Id;
}

export interface Scope extends PartScope {
  tirelire(id: Id): boolean;
  account(id: Id): boolean;
  /** Cette part du flux en est-elle ? */
  flowPart(f: PlannedFlow, p: FlowPart): boolean;
}

/** Les éléments vivants d'un périmètre, par genre. */
export type ScopeElements = Record<ScopeKind, readonly Id[]>;

export function scopeOf(ledger: Ledger, e: ScopeElements): Scope {
  const given = new Set(e.categories);
  const parents = new Map(ledger.categories.map((c) => [c.id, c.parentId]));
  const category = (id: Id | undefined): boolean => {
    const seen = new Set<Id>();
    for (let i = id; i && !seen.has(i); i = parents.get(i)) {
      if (given.has(i)) return true;
      seen.add(i);
    }
    return false;
  };
  const tirelires = new Set(e.tirelires);
  const accounts = new Set(e.accounts);
  const flowsById = new Map(alive(ledger.plannedFlows).map((f) => [f.id, f]));
  const flows = new Set(e.flows.flatMap((id) => withLaterVersions(ledger, flowsById.get(id)!).map((f) => f.id)));
  const operations = new Map(alive(ledger.operations).map((o) => [o.id, o]));

  const tirelire = (id: Id | undefined) => !!id && tirelires.has(id);
  const account = (id: Id | undefined) => !!id && accounts.has(id);
  const wholeOperation = (o: Operation) => account(o.accountId) || account(o.transferAccountId) || flows.has(realizedOccurrence(o, operations)?.flowId ?? '');
  const transfer = (t: AccountTransfer) => account(t.from) || account(t.to) || t.sides.some(wholeOperation);
  return {
    tirelire,
    account,
    part: (op, line) => category(line.categoryId) || tirelire(line.tirelireId) || wholeOperation(op),
    transferPart: (t, p) => p.categoryIds.some(category) || tirelire(p.tirelireId) || transfer(t),
    flowPart: (f, p) => flows.has(f.id) || account(f.accountId) || account(f.counterpartAccountId) || category(p.categoryId) || tirelire(p.tirelireId),
  };
}

/** Les parts d'une occurrence d'un flux, par le calcul de son opération prévue (D24, D32, D88) ; `reserve` : elle passe par une tirelire ouverte à cette date (D96). */
export function flowPartsReader(ledger: Ledger): (f: PlannedFlow, date: ISODate) => Array<FlowPart & { reserve: boolean }> {
  const categories = new Map(alive(ledger.categories).map((c) => [c.id, c]));
  const tirelires = new Map(alive(ledger.tirelires).map((t) => [t.id, t]));
  return (f, date) => {
    const op = plannedOperation(f, date);
    return countedLines(op, plannedSubOperations(op, flowAllocation(f, categories) ?? [])).map((l) => ({
      amount: l.amount,
      ...(l.categoryId ? { categoryId: l.categoryId } : {}),
      ...(l.tirelireId ? { tirelireId: l.tirelireId } : {}),
      reserve: !!l.tirelireId && date >= (tirelires.get(l.tirelireId)?.openingDate ?? '9999-12-31'),
    }));
  };
}
