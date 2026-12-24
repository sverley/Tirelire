/**
 * Des instances reliées, pour les tests de la synchronisation (#740) : deux instances n'échangent que si
 * elles tiennent le même jeu de données et sa clé. `relie` ouvre un dépôt comme `LedgerStore.create`, puis
 * lui fait rejoindre le jeu d'essai, s'il est vierge ; ouvert sur un fichier, il garde son jeu et en prend la clé.
 */
import { joinWithInvitation, LedgerStore, type StoreOptions } from '@tirelire/core';

/** L'identité et la clé du jeu d'essai, inventées (D84). */
export const JEU = '3f2b8c1e-7a4d-4e6b-9c05-1d2e3f4a5b6c';
export const CLE = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8';

/** Donne la clé d'essai à un dépôt ; vierge, il entre aussi dans le jeu d'essai. */
export function relier(store: LedgerStore): LedgerStore {
  joinWithInvitation(store, { dataset: store.isBlank() ? JEU : store.datasetId, key: CLE });
  return store;
}

/** Donne la clé d'essai à une instance qui garde son propre jeu : deux jeux que seule leur identité distingue. */
export function dansSonJeu(store: LedgerStore): LedgerStore {
  return rejoint(store, store);
}

/** Fait entrer une instance vierge dans le jeu de `hote`, avec la clé d'essai. */
export function rejoint(hote: LedgerStore, store: LedgerStore): LedgerStore {
  joinWithInvitation(store, { dataset: hote.datasetId, key: CLE });
  return store;
}

export const relie = async (opts?: StoreOptions): Promise<LedgerStore> => relier(await LedgerStore.create(opts));
