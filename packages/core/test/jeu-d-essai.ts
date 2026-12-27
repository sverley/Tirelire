/**
 * Des instances reliées, pour les tests de la synchronisation (#740) : deux instances n'échangent que si
 * elles tiennent le même jeu de données et sa clé. `relie` ouvre un dépôt comme `LedgerStore.create`, puis
 * lui fait rejoindre le jeu d'essai, s'il est vierge ; ouvert sur un fichier, il garde son jeu et en prend la clé.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { cheminInstance } from '../bin/commandes.js';
import {
  addMember, enterGroup, FORMAT_VERSION, instanceIdentity, joinWithInvitation, LedgerStore, memberList, openMessage, sha256Hex, startGroup, type InstanceState, type MemberList, type StateBundle, type StoreOptions,
} from '../src/index.js';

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

/** `s` entre dans le groupe de `qui` : la liste que rendrait son accord lui arrive aussitôt (#925). */
export function membre(qui: LedgerStore, s: LedgerStore, name = s.siteId): LedgerStore {
  const { sign, seal } = instanceIdentity(s);
  enterGroup(s, JSON.parse(JSON.stringify(addMember(qui, { sign, seal, site: s.siteId, name, kind: 'appareil' }))) as MemberList);
  return s;
}

/** Un membre de chaque groupe d'un fichier d'essai, qui en ouvre les paquets. */
let lecteur: LedgerStore | undefined;

/**
 * Met l'instance de la ligne de commande qui tient ce fichier, ou chacune de celles qui tiennent ces fichiers, dans un groupe, sous la clé d'essai, avec
 * `pairs`, reliées au même jeu ; vierge, elle entre dans `jeu`. Elle garde ce qu'elle savait. Comme si chacune avait été approuvée : `groupe-941-essai.ts` joue les commandes qui y mènent.
 */
export async function relierLeFichier(fichiers: string | readonly string[], pairs: readonly LedgerStore[] = [], jeu = JEU): Promise<void> {
  const chemins = typeof fichiers === 'string' ? [fichiers] : fichiers;
  const tenus: LedgerStore[] = [];
  for (const f of chemins) {
    const instance = existsSync(cheminInstance(f)) ? (JSON.parse(readFileSync(cheminInstance(f), 'utf8')) as { instance: InstanceState }).instance : undefined;
    const store = await LedgerStore.create({ bytes: new Uint8Array(readFileSync(f)), verifier: true, ...(instance ? { instance } : {}) });
    // Une instance qui est déjà dans un groupe y reste : elle y fait entrer les autres.
    if (!memberList(store)) joinWithInvitation(store, { dataset: store.isBlank() ? jeu : store.datasetId, key: CLE });
    tenus.push(store);
  }
  const [premier] = tenus as [LedgerStore];
  if (!memberList(premier)) startGroup(premier, 'La ligne de commande');
  lecteur = await LedgerStore.create({ siteId: 'eeeeeeeeeeee' });
  joinWithInvitation(lecteur, { dataset: premier.datasetId, key: CLE });
  const autres = [lecteur, ...pairs, ...tenus.slice(1)];
  for (const p of autres) membre(premier, p);
  for (const p of autres) enterGroup(p, memberList(premier)!);
  for (const [n, store] of tenus.entries()) {
    const apres = store.export();
    writeFileSync(chemins[n]!, apres);
    writeFileSync(cheminInstance(chemins[n]!), JSON.stringify({ format: 'tirelire-instance', version: FORMAT_VERSION, fichier: sha256Hex(apres), instance: store.instanceState() }, null, 2));
    store.close();
  }
}

/** Ce que porte un fichier de paquet du dernier fichier relié ; sans lui, du jeu d'essai. */
export async function contenuDuPaquet(texte: string): Promise<StateBundle> {
  return (await openMessage(lecteur ?? (await relie()), JSON.parse(texte))) as StateBundle;
}
