/**
 * Les virements entre comptes à confirmer (#987) : les paires de virement interne et les comptes que
 * l'application propose. Le bloc du rapport et l'accueil les lisent ici.
 */
import { readAlerts, type Alert } from './alertes.js';
import type { ISODate, Ledger } from './model.js';

export function transfersAwaiting(ledger: Ledger, today: ISODate) {
  const alerts = readAlerts(ledger, { today }, ['transferPairProposal', 'transferAccountProposal']);
  return {
    pairs: alerts.flatMap((a: Alert) => (a.code === 'transferPairProposal' ? [a] : [])),
    accounts: alerts.flatMap((a: Alert) => (a.code === 'transferAccountProposal' ? [a] : [])),
  };
}
