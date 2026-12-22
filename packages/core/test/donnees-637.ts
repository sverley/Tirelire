/**
 * Données inventées des tests du codeur de #637 (D17, D84) : le « Parcours attendu » de l'issue. Douze
 * virements reçus sur le compte principal, un par mois, que leur contrepartie désigne à la fois vers
 * « Charges » et « Livret A » : chacun des deux comptes a déjà un virement désigné de même libellé.
 */
import { emptyLedger, normalizeLabel, type Ledger, type Operation } from '../src/index.js';

export const PRINCIPAL = 'acc-principal';
export const CHARGES = 'acc-charges';
export const LIVRET = 'acc-livret';
export const LIBELLE = 'VIR RECU DE: M. DUPONT MOTIF: EAU';

export function operation(id: string, date: string, amount: number, label = LIBELLE, accountId = PRINCIPAL, plus: Partial<Operation> = {}): Operation {
  return { id, accountId, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated', ...plus };
}

export const mois = (n: number) => `m${String(n).padStart(2, '0')}`;

export function grandLivre(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push(
    { id: PRINCIPAL, name: 'Compte principal', kind: 'principal' },
    { id: CHARGES, name: 'Charges', kind: 'courant' },
    { id: LIVRET, name: 'Livret A', kind: 'epargne' },
  );
  for (const [id, compte] of [['connu-charges', CHARGES], ['connu-livret', LIVRET]] as const)
    l.operations.push(operation(id, '2025-01-05', 5000, LIBELLE, PRINCIPAL, { state: 'locked', transferAccountId: compte }));
  for (let n = 1; n <= 12; n++) l.operations.push(operation(mois(n), `2025-${String(n).padStart(2, '0')}-10`, 5000));
  return l;
}
