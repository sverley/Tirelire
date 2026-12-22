/**
 * Ce que les quatre écrans de Configuration — Comptes, Flux prévus, Tirelires, Catégories — et leurs
 * sections partagent (#544, D94) : où une section écrit, et les comptes qu'offrent leurs menus (D56).
 *
 * Une section est écrite une fois, au cœur, et employée par l'étape de l'assistant, par l'écran de
 * Configuration et par la ligne de commande : seule change sa destination — le brouillon de
 * l'assistant (D40, #210), ou le projet (D94). L'interface n'en garde que ce qui est afficher ou saisir.
 */
import { activeAt, type Account, type Id, type ISODate, type Ledger } from './model.js';
import type { LedgerKey } from './schema.js';

/** Où une section lit et écrit : le brouillon de l'assistant, le projet de l'écran, ou le fichier de la ligne de commande. */
export interface SectionTarget {
  readonly ledger: Ledger;
  upsert<K extends LedgerKey>(key: K, row: Ledger[K][number]): void;
  remove(key: LedgerKey, id: string): void;
  newId(): Id;
}

/** Les comptes qu'offre un menu : les ouverts à la date de lecture, plus ceux qu'une ligne désigne déjà (D56). */
export function openAccounts(accounts: Account[], asOf: string, ...selected: Array<string | undefined>): Account[] {
  return accounts.filter((a) => activeAt(a, asOf) || selected.includes(a.id));
}

/**
 * Un compte clos n'est plus offert aux menus (D56) : un geste qui le ferait désigner par une ligne
 * qui ne le désignait pas encore est refusé, en le disant. `deja` : les comptes que la ligne désigne déjà.
 * Rend le refus, ou rien.
 */
export function closedAccountRefusal(ledger: Ledger, asOf: ISODate, accountId: Id | undefined, ...deja: Array<Id | undefined>): string {
  if (!accountId || deja.includes(accountId)) return '';
  const a = ledger.accounts.find((x) => x.id === accountId && !x.deletedAt);
  if (!a) return `Aucun compte n’a l’identifiant ${accountId}.`;
  return activeAt(a, asOf) ? '' : `Le compte « ${a.name} » est clos : il n’est plus offert aux menus (D56).`;
}

/** Ce que rend l'ajout d'une ligne : son refus, ou qu'elle est ajoutée — par le raccourci de la ligne d'aide qu'elle recopie (#214), ou telle que saisie. */
export type Added = { ok: true; shortcut: boolean } | { ok: false; message: string };

export const refused = (message: string): Added => ({ ok: false, message });
export const added = (shortcut: boolean): Added => ({ ok: true, shortcut });
