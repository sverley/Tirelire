/**
 * Un jeu d'avant le groupe (#925, #942) : il a une clé, et pas de liste de membres. On n'échange que dans un groupe : `requireGroup` refuse
 * tout le reste. La première invitation d'un tel jeu le reprend (`beginGroup`, `beginGroupThroughRelay`), et ce qui se lit et s'écrit encore
 * de l'échange d'avant, en `v: 1`, est ici : les dépôts de l'ancien salon, une dernière fois, et l'annonce qui le ferme.
 */
import { checkDeposit, receiveSorted, type DepositsResult, type Sorted } from './depots.js';
import { datasetKey, needsNewInvitation, newDatasetKey, noKey, noteKeyReplaced, openFormer, roomAt, sealFormer, type Envelope, type RelayRoom } from './enveloppe.js';
import { FORMAT_17 } from './format-17.js';
import { holdsMemberList } from './membres.js';
import { relayAddress } from './relais-choisi.js';
import { repriseDe } from './reprises.js';
import type { RoomReading } from './salons.js';
import { FORMAT_MIN, FORMAT_VERSION } from './schema.js';
import { CLE_DU_JEU, CLE_SALONS_A_PREVENIR } from './sauvegarde.js';
import { FormatRefused, type LedgerStore } from './store.js';
import { keyReplacedMessage, readRequest, writeRequest } from './sync.js';

// ── Pas d'échange sans groupe ─────────────────────────────────────────────────────────────────

/** Un jeu d'avant : il a une clé, et pas de liste. Il n'échange plus rien tant que ses appareils ne sont pas approuvés. */
export const needsGroup = (store: LedgerStore): boolean => !!datasetKey(store) && !holdsMemberList(store);

const COMMENCER = 'Chaque appareil a maintenant son identité, ce qui permet d’en écarter un sans rien refaire sur les autres. Il faut pour cela approuver chacun une fois. Commencez sur un seul, et faites-y entrer les autres. Rien n’est perdu, ce que vous saisissez d’ici là non plus.';
const DEJA_COMMENCE = 'Un autre de vos appareils a déjà commencé, ou changé la clé : faites-vous inviter par lui. Rien n’est perdu, ce que vous avez saisi ici non plus.';

/**
 * Un jeu d'avant dont la clé a été remplacée ailleurs (#965). Une instance ne sait pas si l'autre appareil est perdu : seul l'utilisateur le dit, et le groupe
 * commence alors d'ici (`deviceLost`). L'ancien salon n'est ni à lire ni à prévenir : l'instance en a lu tout ce qui précédait l'annonce, qui l'a fermé.
 */
export const replacedElsewhere = (store: LedgerStore): boolean => needsGroup(store) && needsNewInvitation(store);

/** Pourquoi ce jeu n'échange plus, et le remède ; absent s'il n'est pas d'avant. */
export const groupNeededText = (store: LedgerStore): string | undefined => (!needsGroup(store) ? undefined : needsNewInvitation(store) ? DEJA_COMMENCE : COMMENCER);

/** Refuse (`FormatRefused`) d'échanger un jeu d'avant, par quelque voie que ce soit : ses appareils sont d'abord à approuver. À appeler avant d'écrire ou d'envoyer. */
export function refuseBeforeGroup(store: LedgerStore): void {
  const dit = groupNeededText(store);
  if (dit) throw new FormatRefused('ancien', `Ces données ne s’échangent plus tant que vos appareils ne sont pas approuvés. ${dit} Rien n’a été écrit ni envoyé.`);
}

/** Refuse (`FormatRefused`) d'échanger hors d'un groupe : un jeu jamais relié, qui n'a pas de clé, ou un jeu d'avant. */
export function requireGroup(store: LedgerStore): void {
  if (!datasetKey(store)) throw noKey();
  refuseBeforeGroup(store);
}

// ── Lire l'ancien salon ───────────────────────────────────────────────────────────────────────

/** Le message d'un dépôt de l'ancien salon, sous cette clé ; ou pourquoi il ne s'ouvre pas. */
const ouvrir = (key: string, envelope: unknown): Promise<{ message: unknown } | { refused: FormatRefused }> =>
  openFormer(key, envelope).then(
    (message) => ({ message }),
    (err: unknown) => {
      if (err instanceof FormatRefused) return { refused: err };
      throw err;
    },
  );

/**
 * Un dépôt laissé là par la `v0.5` : la reprise du jeu d'avant le lit au format d'aujourd'hui, comme le fichier, tant que ses lignes sont
 * les mêmes (#1026). Dans le salon d'un groupe, un paquet d'un format d'avant se refuse toujours (D30).
 */
function resumed(message: unknown): unknown {
  const { version } = (message ?? {}) as { version?: unknown };
  return typeof version === 'number' && repriseDe(version)?.sameRows ? { ...(message as object), version: FORMAT_VERSION, min: FORMAT_MIN } : message;
}

/**
 * Lit les dépôts de l'ancien salon, sans rien écrire, et rend de quoi les recevoir d'un trait, comme ceux d'un salon du groupe. Un dépôt trop
 * récent, ou l'annonce que la clé a été remplacée, arrête la lecture ; un illisible se passe.
 */
export async function openFormerDeposits(store: LedgerStore, records: Array<{ id: number; envelope: unknown }>): Promise<(reading: RoomReading & { restart?: boolean }) => DepositsResult> {
  const key = datasetKey(store);
  if (!key) throw noKey();
  const deposits = await Promise.all([...records].sort((a, b) => a.id - b.id).map(async ({ id, envelope }) => ({ id, lu: await ouvrir(key, envelope) })));
  return (reading) => {
    const sorted: Sorted = { read: [], skipped: new Set(), unknown: [], last: 0, lists: [], keyReplaced: false };
    for (const { id, lu } of deposits) {
      try {
        if ('refused' in lu) throw lu.refused;
        const message = checkDeposit(store, resumed(lu.message));
        sorted.read.push({ id, message });
        sorted.keyReplaced = message.type === 'cle_remplacee';
      } catch (err) {
        if (!(err instanceof FormatRefused)) throw err;
        if (err.reason === 'recent') sorted.tooRecent = id;
        else sorted.skipped.add(id);
      }
      if (sorted.tooRecent !== undefined) break;
      sorted.last = id;
      if (sorted.keyReplaced) break;
    }
    return receiveSorted(store, sorted, reading);
  };
}

/** Ces dépôts d'un ancien salon fermé portent-ils l'annonce de cette instance ? */
export async function announcedHere(store: LedgerStore, key: string, records: Array<{ envelope: unknown }>): Promise<boolean> {
  const lus = await Promise.all(records.map(({ envelope }) => ouvrir(key, envelope)));
  return lus.some((lu) => {
    const m = 'message' in lu ? (lu.message as { type?: unknown; site?: unknown } | null) : null;
    return m?.type === 'cle_remplacee' && m.site === store.siteId;
  });
}

// ── La clé neuve d'un groupe qui commence ─────────────────────────────────────────────────────

/** Un ancien salon qui n'a pas encore reçu l'annonce : sa clé, et l'adresse du relais où il est. */
interface RoomToNotify {
  key: string;
  relay: string;
  /** Le salon d'un groupe, qui se coupe autrement (#923, `radier.ts`). */
  signed?: true;
}

function roomsToNotify(store: LedgerStore): RoomToNotify[] {
  return JSON.parse(store.getLocal(CLE_SALONS_A_PREVENIR) ?? '[]') as RoomToNotify[];
}

/**
 * Tire la clé d'un groupe qui commence, que le jeu en ait eu une ou non ; ses données et son identité ne changent pas. Ce qui manquait reste à
 * demander. L'ancien salon reste à prévenir (`pendingKeyNotices`), si un relais est retenu et qu'il ne l'est pas déjà ; `closed` : il porte déjà
 * l'annonce (#933).
 */
export function drawGroupKey(store: LedgerStore, closed: boolean): void {
  const old = datasetKey(store);
  if (!old) return store.setLocal(CLE_DU_JEU, newDatasetKey());
  const relay = relayAddress(store);
  const told = needsNewInvitation(store);
  const { wanted, missing } = readRequest(store);
  store.toutOuRien(() => {
    store.joinDataset(store.datasetId, newDatasetKey());
    writeRequest(store, { wanted, ...(missing ? { missing } : {}) });
    noteKeyReplaced(store, old);
    if (relay && !told && !closed) store.setLocal(CLE_SALONS_A_PREVENIR, JSON.stringify([...roomsToNotify(store), { key: old, relay }]));
  });
}

// ── L'annonce à l'ancien salon ────────────────────────────────────────────────────────────────

/** L'annonce qui ferme l'ancien salon : `v: 1`, sous l'ancienne clé et au format de la `v0.5`, la seule forme que lisent les appareils d'avant (#933). Elle ne porte aucune ligne. */
export const sealFormerNotice = (store: LedgerStore, key: string, name?: string): Promise<Envelope> =>
  sealFormer(key, { ...keyReplacedMessage(store, name), version: FORMAT_17.format, min: FORMAT_17.format });

/** Une annonce à déposer dans un ancien salon. */
export interface KeyNotice {
  /** L'adresse du relais où est cet ancien salon. */
  relay: string;
  room: RelayRoom;
  /** L'annonce sous enveloppe, fermée avec l'ancienne clé. */
  seal(): Promise<Envelope>;
  /** À appeler une fois l'annonce acceptée : elle n'est plus à déposer. Sans cela, elle le reste. */
  accepted(): void;
}

/** Les annonces `v: 1` qui restent à déposer : une par ancienne clé, la plus ancienne d'abord. Pour un salon du groupe, voir `pendingCuts`. */
export function pendingKeyNotices(store: LedgerStore, name?: string): KeyNotice[] {
  return roomsToNotify(store).filter((r) => !r.signed).map(({ key, relay }) => ({
    relay,
    room: roomAt(relay, key, store.siteId),
    seal: () => sealFormerNotice(store, key, name),
    accepted: () => {
      const left = roomsToNotify(store).filter((r) => r.key !== key);
      store.setLocal(CLE_SALONS_A_PREVENIR, left.length ? JSON.stringify(left) : undefined);
    },
  }));
}
