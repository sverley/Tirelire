/**
 * Les opérations en attente (D88, D109, #1099) : ce que la dernière lecture de chaque compte a rendu et que la banque n'a
 * pas comptabilisé. Gardées à côté du fichier, par compte de la banque, sur l'appareil qui a lu : rien ne s'en importe, ne
 * s'en synchronise ni n'en sort. Le grand livre les porte en mémoire (`Ledger.pending`) ; ce qui en compte se décide dans
 * `operations-en-attente.ts`.
 */
import type { BankName } from './banque.js';
import { estObjet } from './formes.js';
import type { Ledger, PendingReading } from './model.js';
import type { LedgerStore } from './store.js';

/** Clé, dans l'état de l'instance, des opérations en attente. */
export const CLE_ATTENTE = 'banque-attente';

/** Les opérations en attente d'un compte de la banque. */
export interface AttenteDUnCompte extends PendingReading {
  bank: BankName;
  key: string;
}

function lireLAttente(store: Pick<LedgerStore, 'getLocal'>): AttenteDUnCompte[] {
  try {
    const lu: unknown = JSON.parse(store.getLocal(CLE_ATTENTE) ?? '[]');
    return Array.isArray(lu) ? (lu as AttenteDUnCompte[]).filter((a) => estObjet(a) && estObjet(a.bank) && Array.isArray(a.operations)) : [];
  } catch {
    return [];
  }
}

const garder = (store: LedgerStore, liste: readonly AttenteDUnCompte[]): void => store.setLocal(CLE_ATTENTE, liste.length ? JSON.stringify(liste) : undefined);

/** Oublie celles des comptes de la banque que `vise` désigne. */
export function oublierLAttente(store: LedgerStore, vise: (c: Pick<AttenteDUnCompte, 'bank' | 'key'>) => boolean): void {
  garder(store, lireLAttente(store).filter((a) => !vise(a)));
}

/** Remplace celles de chaque compte lu, même par aucune. */
export function remplacerLAttente(store: LedgerStore, lues: readonly AttenteDUnCompte[]): void {
  const lue = (a: AttenteDUnCompte) => lues.some((l) => l.accountId === a.accountId || (l.key === a.key && l.bank.name === a.bank.name && l.bank.country === a.bank.country));
  garder(store, [...lireLAttente(store).filter((a) => !lue(a)), ...lues.filter((l) => l.operations.length)]);
}

/** Le grand livre, avec ce que l'appareil garde en attente maintenant ; le même si rien n'y change. */
export function withPendingReadings(store: Pick<LedgerStore, 'getLocal'>, ledger: Ledger): Ledger {
  const pending = lireLAttente(store).map(({ accountId, readOn, operations }): PendingReading => ({ accountId, readOn, operations }));
  if (JSON.stringify(pending) === JSON.stringify(ledger.pending ?? [])) return ledger;
  const { pending: _avant, ...reste } = ledger;
  return pending.length ? { ...reste, pending } : reste;
}
