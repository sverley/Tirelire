/**
 * L'opération prévue d'une occurrence d'un flux (D88), que le solde prévu (`forecast.ts`) et la part
 * en réserve du plan (D96) lisent de la même façon. Interne au cœur.
 */
import type { AllocationLine, ISODate, Operation, PlannedFlow, SubOperation } from './model.js';
import { plannedOperationId } from './forecast.js';

export function plannedOperation(flow: PlannedFlow, date: ISODate): Operation {
  return {
    id: plannedOperationId(flow.id, date),
    accountId: flow.accountId,
    origin: 'manual',
    date,
    label: flow.name,
    normalizedLabel: '',
    amount: flow.amount,
    state: 'reconciled',
    plannedFlowId: flow.id,
    plannedDate: date,
  };
}

/** Les sous-opérations d'une opération prévue : les parts de l'action de son flux (`actionAllocation`). */
export function plannedSubOperations(op: Operation, parts: AllocationLine[]): SubOperation[] {
  return parts.map((l, i) => ({
    id: `${op.id}:part-${i}`,
    operationId: op.id,
    share: l.share,
    ...(l.categoryId ? { categoryId: l.categoryId } : {}),
    ...(l.tirelireId ? { tirelireId: l.tirelireId } : {}),
  }));
}
