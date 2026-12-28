/**
 * Changer la clé d'un jeu de données (D16, D100, #742) : la seule façon d'exclure quelqu'un, ou un appareil
 * perdu, puisque qui a la clé lit et modifie tout. Le jeu garde ses données et son identité ; les autres
 * appareils se réinvitent (`createInvitation`).
 *
 * L'ancien salon se ferme (#913) : il n'y reste que l'annonce, un `cle_remplacee` sous l'ancienne clé. L'instance
 * garde celle-ci, à côté du fichier, le temps de le faire, et pas au-delà.
 */
import { datasetKey, needsNewInvitation, newDatasetKey, noKey, noteKeyReplaced, roomAt, sealWithKey, type Envelope, type RelayRoom } from './enveloppe.js';
import { relayAddress } from './invitation.js';
import { holdsMemberList } from './membres.js';
import { CLE_DU_JEU, CLE_SALONS_A_PREVENIR } from './sauvegarde.js';
import type { LedgerStore } from './store.js';
import { keyReplacedMessage, readRequest, writeRequest } from './sync.js';

/** Ce que changer la clé entraîne, à dire avant de le faire. */
export const KEY_CHANGE_WARNING =
  'Les autres appareils ne se synchroniseront plus tant qu’ils n’auront pas la nouvelle invitation. Ce que la personne exclue a déjà reçu, elle le garde. Vos données ne changent pas.';

/** Un ancien salon qui n'a pas encore reçu l'annonce : sa clé, et l'adresse du relais où il est. */
interface RoomToNotify {
  key: string;
  relay: string;
  /** Qui le lit parle `v: 2` : la clé a changé dans un groupe. Sinon l'annonce reste en `v: 1`, que les appareils d'avant lisent (#933). */
  signed?: true;
}

function roomsToNotify(store: LedgerStore): RoomToNotify[] {
  return JSON.parse(store.getLocal(CLE_SALONS_A_PREVENIR) ?? '[]') as RoomToNotify[];
}

/**
 * Donne au jeu une clé neuve, tirée au sort ; ses données et son identité ne changent pas. Refuse s'il n'a pas
 * de clé. Au relais, l'instance déposera tout son état dans le nouveau salon ; ce qui lui manquait reste à
 * demander. L'annonce à l'ancien salon attend d'être déposée (`pendingKeyNotices`), si un relais est enregistré
 * et que l'ancien salon ne l'a pas déjà reçue d'une autre instance.
 */
export function changeDatasetKey(store: LedgerStore): void {
  if (!datasetKey(store)) throw noKey();
  replaceKey(store);
}

/**
 * Donne au jeu une clé neuve, qu'il en ait une ou non. `closed` : son ancien salon porte déjà l'annonce (#933). Ni commande ni
 * écran ne l'appelle : `changeDatasetKey`, et le début d'un groupe.
 */
export function replaceKey(store: LedgerStore, closed = false): void {
  const old = datasetKey(store);
  if (!old) return store.setLocal(CLE_DU_JEU, newDatasetKey());
  const relay = relayAddress(store);
  const told = needsNewInvitation(store);
  const { wanted, missing } = readRequest(store);
  store.toutOuRien(() => {
    store.joinDataset(store.datasetId, newDatasetKey());
    writeRequest(store, { wanted, ...(missing ? { missing } : {}) });
    noteKeyReplaced(store, old);
    if (relay && !told && !closed) store.setLocal(CLE_SALONS_A_PREVENIR, JSON.stringify([...roomsToNotify(store), { key: old, relay, ...(holdsMemberList(store) ? { signed: true } : {}) }]));
  });
}

/** Une annonce à déposer dans un ancien salon. */
export interface KeyNotice {
  /** L'adresse du relais où est cet ancien salon. */
  relay: string;
  room: RelayRoom;
  /** L'annonce sous enveloppe, fermée avec l'ancienne clé. */
  seal(): Promise<Envelope>;
  /** À appeler une fois l'annonce acceptée : l'ancienne clé s'oublie. Sans cela, elle reste à déposer. */
  accepted(): void;
}

/** Les annonces qui restent à déposer : une par ancienne clé, la plus ancienne d'abord. */
export function pendingKeyNotices(store: LedgerStore, name?: string): KeyNotice[] {
  return roomsToNotify(store).map(({ key, relay, signed }) => ({
    relay,
    room: roomAt(relay, key, store.siteId),
    seal: () => sealWithKey(store, key, keyReplacedMessage(store, name), signed === true),
    accepted: () => {
      const left = roomsToNotify(store).filter((r) => r.key !== key);
      store.setLocal(CLE_SALONS_A_PREVENIR, left.length ? JSON.stringify(left) : undefined);
    },
  }));
}
