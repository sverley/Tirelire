/** Un budget qui ne tient pas (#548), tiré de l'exemple (D84) : des revenus trop bas, et l'écart d'ordre que l'exemple porte. */
import { exampleLedger, type Ledger } from '@tirelire/core';

export const LECTURE = '2026-09-06';

export function quiNeTientPas(): Ledger {
  const l = exampleLedger();
  for (const f of l.plannedFlows) if (f.id.startsWith('flow-salaire')) f.amount = 150000;
  return l;
}

/** Le même, sans aucun revenu. */
export function sansRevenu(): Ledger {
  const l = quiNeTientPas();
  l.plannedFlows = l.plannedFlows.filter((f) => f.kind !== 'income');
  return l;
}

/** L'exemple, où tout est couvert, la marge sous une marge minimum haute. */
export function sousLaMarge(): Ledger {
  const l = exampleLedger();
  l.settings = { ...l.settings, principalCushion: 9_000_000 };
  return l;
}
