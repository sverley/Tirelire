/** L'exemple de #823 : celui de #817, une dépense de « Vacances » payée du compte courant et son retour. Données inventées (D84). `premierMois` comme `livreCumule`. */
import { normalizeLabel, type Ledger, type Operation } from '@tirelire/core';
import { livreCumule } from './virement-cumule-817';

export function livreEnsemble(premierMois = 8, retour = 10000): Ledger {
  const l = livreCumule(premierMois);
  const jour = (j: number) => `2026-${String(premierMois + 2).padStart(2, '0')}-${j}`;
  const op = (id: string, date: string, amount: number, label: string, plus: Partial<Operation>): Operation => ({ id, accountId: 'acc-principal', origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'locked', ...plus });
  return {
    ...l,
    operations: [...l.operations, op('sejour', jour(10), -6000, 'CARTE SEJOUR EXEMPLE', {}), op('retour', jour(12), retour, 'VIR RECU EPARGNE EXEMPLE', { state: 'reconciled', transferAccountId: 'livret' })],
    subOperations: [...l.subOperations, { id: 's-sejour', operationId: 'sejour', tirelireId: 'vacances', share: { kind: 'variable' } }],
  };
}
