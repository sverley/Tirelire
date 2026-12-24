/**
 * Des instances reliées, pour les tests de la synchronisation (#740) : deux instances n'échangent que si
 * elles tiennent le même jeu de données et sa clé. `relie` ouvre un dépôt comme `LedgerStore.create`, puis
 * lui fait rejoindre le jeu d'essai, s'il est vierge ; ouvert sur un fichier, il garde son jeu et en prend la clé.
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { executer } from '../bin/commandes.js';
import { createInvitation, joinWithInvitation, LedgerStore, openMessage, type StateBundle, type StoreOptions } from '../src/index.js';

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

/** Donne la clé d'essai à l'instance de la ligne de commande qui tient ce fichier, par la commande `rejoindre` ; vierge, elle entre dans `jeu`. */
export async function relierLeFichier(fichier: string, jeu = JEU): Promise<void> {
  const store = await LedgerStore.create({ bytes: new Uint8Array(readFileSync(fichier)), verifier: true });
  joinWithInvitation(store, { dataset: store.isBlank() ? jeu : store.datasetId, key: CLE });
  const invitation = join(fichier, '..', 'invitation-du-jeu.txt');
  writeFileSync(invitation, createInvitation(store));
  store.close();
  let proposition: string | undefined;
  for (let i = 0; i < 2; i++) {
    let sortie = '';
    const args = ['rejoindre', fichier, '--invitation', invitation, ...(proposition ? ['--valider', proposition] : [])];
    const code = await executer(args, { cwd: '/', sortie: (t) => (sortie += t), erreur: (t) => (sortie += t) });
    if (code !== 0) throw new Error(sortie);
    proposition = (JSON.parse(sortie) as { proposal: string }).proposal;
  }
  rmSync(invitation);
}

/** Ce que porte un fichier de paquet du jeu d'essai. */
export async function contenuDuPaquet(texte: string): Promise<StateBundle> {
  const lecteur = await relie();
  try {
    return (await openMessage(lecteur, JSON.parse(texte))) as StateBundle;
  } finally {
    lecteur.close();
  }
}
