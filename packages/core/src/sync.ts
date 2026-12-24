/**
 * Synchronisation entre instances par delta d'état (D16, D58), indépendante du transport (direct,
 * relais, fichier).
 *
 * Chaque instance sait, pour chaque autre, la plus grande horloge qu'elle en a vue (`Knowledge`).
 * Un échange, symétrique :
 *   A → B : hello { ce que A sait }                  (et B → A de même)
 *   A → B : request                                  (« envoie-moi ce qui me manque »)
 *   B → A : changes { les lignes plus récentes que ce que A sait, ce que B sait }, puis done
 *   A ↔ B : bye une fois tout reçu
 * L'état d'une instance contient ce qu'elle a reçu des autres : ce qu'un appareil tient d'un
 * troisième se propage avec lui, sans rien de plus.
 *
 * Chaque message et chaque paquet porte son format et sa version : un autre format arrête
 * l'échange en le disant, avant que rien ne soit écrit (C8).
 *
 * Il porte aussi l'identité du jeu de données de son émetteur (D100). Deux jeux ne se mélangent pas :
 * l'échange s'arrête de même. L'identité d'un jeu ne se prend que par une invitation (`invitation.ts`).
 *
 * Par les trois voies, un message ne voyage que sous l'enveloppe chiffrée du jeu (`enveloppe.ts`) : qui
 * n'a pas sa clé n'envoie rien et ne lit rien (#740).
 */
import { hasDatasetKey, noKey, openMessage, sealMessage, type Envelope } from './enveloppe.js';
import { estIdentiteDeJeu } from './ids.js';
import { FORMAT_VERSION } from './schema.js';
import { FormatRefused, knowledgeCovers, OtherDatasetRefused, type Conflict, type Knowledge, type LedgerStore, type RowState } from './store.js';

/** Marqueur des messages et des paquets de synchronisation. */
export const SYNC_FORMAT = 'tirelire-etat';

/** En-tête de chaque message et de chaque paquet : son format, sa version, le jeu de données et l'instance de son émetteur, l'heure de son envoi. */
interface Header {
  format: typeof SYNC_FORMAT;
  version: number;
  /** L'identité du jeu de données de l'émetteur (D100). */
  dataset: string;
  site: string;
  /**
   * L'heure de l'appareil émetteur à l'envoi, en ISO 8601 UTC telle que l'écrit `toISOString`.
   * Facultative : absente ou illisible, elle ne fait rien refuser ni signaler (#604).
   */
  sentAt?: string;
}

/** L'autre appareil, quand son heure à l'envoi avait 24 heures d'avance ou plus sur celle d'ici (#604). */
export interface ClockAhead {
  site: string;
  /** Son nom, s'il est connu : celui que porte le message, sinon le dernier entendu. */
  name?: string;
  /** Son avance en jours entiers, arrondie au jour inférieur. */
  days: number;
}

export type SyncMessage =
  | (Header & { type: 'hello'; name?: string; knowledge: Knowledge })
  | (Header & { type: 'request' })
  | (Header & { type: 'changes'; rows: RowState[]; knowledge: Knowledge })
  | (Header & { type: 'done' })
  /** Fin de l'échange ; `refused` dit pourquoi l'autre l'arrête. */
  | (Header & { type: 'bye'; refused?: string });

/** Ce qui porte les enveloppes d'un échange direct ; il n'en lit rien. */
export interface Transport {
  send(envelope: Envelope): void | Promise<void>;
  onMessage(cb: (received: unknown) => void): void;
  close(): void;
}

export interface SyncResult {
  peer: string;
  peerName?: string;
  sent: number;
  received: number;
  applied: number;
  /** Lignes modifiées des deux côtés : la version retenue et l'écartée. */
  conflicts: Conflict[];
  /** L'heure du pair, si elle est très en avance au dernier message reçu de lui. */
  clockAhead?: ClockAhead;
}

const ANCIEN_FORMAT = 'Le paquet vient d’une version antérieure de Tirelire, qui ne parle plus le même format : mettez à jour Tirelire sur cet appareil-là. Rien n’a été écrit.';

/**
 * Vérifie le format d'un message ou d'un paquet reçu ; lève `FormatRefused` sinon, avant toute
 * écriture.
 */
export function checkSyncFormat(msg: unknown): void {
  const m = msg as Partial<Header> & { format?: unknown; version?: unknown } | null;
  if (!m || typeof m !== 'object') throw new FormatRefused('etranger', 'Paquet illisible : ce n’est pas un paquet de synchronisation Tirelire. Rien n’a été écrit.');
  if (m.format === SYNC_FORMAT) {
    if (m.version === FORMAT_VERSION) {
      if (estIdentiteDeJeu(m.dataset)) return;
      throw new FormatRefused('illisible', 'Paquet illisible : il ne dit pas de quel jeu de données il vient. Rien n’a été écrit.');
    }
    const plusRecent = typeof m.version === 'number' && m.version > FORMAT_VERSION;
    throw new FormatRefused(
      plusRecent ? 'recent' : 'ancien',
      plusRecent
        ? `Le paquet vient d’une version plus récente de Tirelire (format ${String(m.version)}, ici ${FORMAT_VERSION}) : mettez à jour Tirelire sur cet appareil. Rien n’a été écrit.`
        : `Le paquet vient d’une version antérieure de Tirelire (format ${String(m.version)}, ici ${FORMAT_VERSION}) : mettez à jour Tirelire sur l’autre appareil. Rien n’a été écrit.`,
    );
  }
  // Le format d'avant D58 : un journal de changements (`tirelire-changes`, ou des messages sans format).
  if (m.format === 'tirelire-changes' || m.format === undefined) throw new FormatRefused('ancien', ANCIEN_FORMAT);
  throw new FormatRefused('etranger', 'Ce paquet n’est pas au format de synchronisation de Tirelire. Rien n’a été écrit.');
}

function header(store: LedgerStore): Header {
  return { format: SYNC_FORMAT, version: FORMAT_VERSION, dataset: store.datasetId, site: store.siteId, sentAt: new Date(store.now()).toISOString() };
}

const JOUR_MS = 24 * 60 * 60 * 1000;

/** L'avance, en jours entiers, de l'heure d'envoi d'un message sur l'heure d'ici : 0 sans heure lisible, ou venu d'ici. */
function daysAhead(store: LedgerStore, msg: Header): number {
  const sentAt: unknown = msg.sentAt;
  if (typeof sentAt !== 'string' || msg.site === store.siteId) return 0;
  const at = new Date(sentAt);
  if (Number.isNaN(at.getTime()) || at.toISOString() !== sentAt) return 0;
  return Math.max(0, Math.floor((at.getTime() - store.now()) / JOUR_MS));
}

/** Le signal d'un appareil en avance, nommé d'après ce que l'instance sait une fois le message reçu. */
function clockSignal(store: LedgerStore, site: string, days: number, sentName: string | undefined): { clockAhead?: ClockAhead } {
  if (days < 1) return {};
  const name = sentName || store.listPeers().find((p) => p.site === site)?.name;
  return { clockAhead: { site, ...(name ? { name } : {}), days } };
}

/** Pairs rencontrés (direct, relais ou fichier), avec la date du dernier échange. */
export function knownPeers(store: LedgerStore): Array<{ site: string; name?: string; at: string; knowledge: Knowledge }> {
  return store.listPeers();
}

/**
 * Déroule un échange complet avec un pair sur un transport déjà connecté.
 * Les deux côtés appellent `runSync` ; le protocole est symétrique. Sans la clé du jeu, rien ne part.
 * `signal` l'interrompt : plus rien ne se reçoit ni ne s'écrit.
 */
export function runSync(store: LedgerStore, transport: Transport, opts: { name?: string; timeoutMs?: number; signal?: AbortSignal } = {}): Promise<SyncResult> {
  if (!hasDatasetKey(store)) return Promise.reject(noKey());
  return new Promise((resolve, reject) => {
    let peer: string | undefined;
    let peerName: string | undefined;
    let peerKnowledge: Knowledge | undefined;
    let sent = 0;
    let received = 0;
    let applied = 0;
    const conflicts: Conflict[] = [];
    let ahead = 0;
    let weAreDone = false;
    let theyAreDone = false;
    let byeSent = false;
    /** Plus rien ne se reçoit : l'échange est fini, refusé ou interrompu. */
    let stopped = false;
    /** Pourquoi nous refusons l'échange, le temps de le dire à l'autre. */
    let refusal: FormatRefused | undefined;
    const timer = setTimeout(() => fail(new Error('Synchronisation : délai dépassé')), opts.timeoutMs ?? 30_000);
    const end = () => {
      stopped = true;
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', interrupted);
    };
    function fail(err: unknown) {
      end();
      reject(refusal ?? err);
    }
    function interrupted() {
      fail(opts.signal!.reason);
    }
    // Fermer et ouvrir une enveloppe prend du temps : les messages partent, et se lisent, l'un après l'autre.
    let outgoing: Promise<void> = Promise.resolve();
    let incoming: Promise<void> = Promise.resolve();
    const send = (msg: SyncMessage) => {
      outgoing = outgoing.then(async () => transport.send(await sealMessage(store, msg)));
      outgoing.catch(fail);
    };
    const finish = () => {
      if (weAreDone && theyAreDone && !byeSent) {
        byeSent = true;
        send({ ...header(store), type: 'bye' });
      }
    };
    /** Dire à l'autre pourquoi l'échange s'arrête, s'il sait le lire ; ne rien écrire ici. */
    const refuse = (err: FormatRefused) => {
      stopped = true;
      refusal = err;
      send({ ...header(store), type: 'bye', refused: err.message });
      outgoing.then(() => fail(err), fail);
    };
    const receive = (msg: SyncMessage) => {
      checkSyncFormat(msg);
      ahead = daysAhead(store, msg);
      if (msg.type === 'hello') {
        peer = msg.site;
        peerName = msg.name;
        peerKnowledge = msg.knowledge ?? {};
        if (msg.dataset !== store.datasetId) throw new OtherDatasetRefused();
        send({ ...header(store), type: 'request' });
      } else if (msg.type === 'request') {
        const rows = store.rowsNewerThan(peerKnowledge ?? {});
        sent = rows.length;
        send({ ...header(store), type: 'changes', rows, knowledge: store.getKnowledge() });
        send({ ...header(store), type: 'done' });
        weAreDone = true;
        finish();
      } else if (msg.type === 'changes') {
        received += msg.rows.length;
        // Les lignes ont été choisies d'après ce que nous avions annoncé : les recevoir toutes
        // nous apprend tout ce que le pair savait.
        const res = store.receive(msg.rows, { senderKnowledge: msg.knowledge, learn: msg.knowledge, dataset: msg.dataset });
        applied += res.applied;
        conflicts.push(...res.conflicts);
        store.notePeer(msg.site, msg.knowledge, peerName);
      } else if (msg.type === 'done') {
        theyAreDone = true;
        finish();
      } else if (msg.type === 'bye') {
        if (msg.refused) return fail(new FormatRefused('etranger', `L’autre appareil a arrêté la synchronisation : ${msg.refused}`));
        const site = peer ?? msg.site;
        end();
        // Notre propre « bye » part avant que l'appelant ne ferme le transport.
        outgoing.then(() => resolve({ peer: site, ...(peerName ? { peerName } : {}), sent, received, applied, conflicts, ...clockSignal(store, site, ahead, peerName) }), reject);
      }
    };
    if (opts.signal?.aborted) return interrupted();
    opts.signal?.addEventListener('abort', interrupted);
    transport.onMessage((recu) => {
      incoming = incoming.then(async () => {
        if (stopped) return;
        try {
          const msg = await openMessage(store, recu);
          if (!stopped) receive(msg as SyncMessage);
        } catch (err) {
          if (stopped) return;
          if (err instanceof FormatRefused) refuse(err);
          else fail(err);
        }
      });
    });
    send({ ...header(store), type: 'hello', ...(opts.name ? { name: opts.name } : {}), knowledge: store.getKnowledge() });
  });
}

// ---------------------------------------------------------------------------
// Paquets : échange par fichier, dépôts sur le relais
// ---------------------------------------------------------------------------

export interface StateBundle extends Header {
  type: 'paquet';
  name?: string;
  /** Ce que l'émetteur supposait déjà connu du destinataire : les lignes vont au-delà. */
  base: Knowledge;
  /** Ce que l'émetteur savait en faisant le paquet. */
  knowledge: Knowledge;
  rows: RowState[];
}

/** Paquet des lignes qu'ignore une instance qui sait `since` (rien : tout l'état). */
export function exportBundle(store: LedgerStore, since?: Knowledge, name?: string): StateBundle {
  const base = since ? { ...since } : {};
  return { ...header(store), type: 'paquet', ...(name ? { name } : {}), base, knowledge: store.getKnowledge(), rows: store.rowsNewerThan(base) };
}

/** Paquet pour un pair déjà rencontré : seulement ce qu'il n'avait pas au dernier échange. */
export function exportBundleFor(store: LedgerStore, peer: string | undefined, name?: string): StateBundle {
  const known = peer ? store.listPeers().find((p) => p.site === peer)?.knowledge : undefined;
  return exportBundle(store, known, name);
}

export interface BundleResult {
  applied: number;
  ignored: number;
  stale: number;
  conflicts: Conflict[];
  /** L'heure de l'émetteur, si elle était très en avance quand il a fait le paquet. */
  clockAhead?: ClockAhead;
}

/** Vérifie un paquet reçu (format, forme) sans rien écrire. */
export function checkBundle(bundle: unknown): asserts bundle is StateBundle {
  checkSyncFormat(bundle);
  const b = bundle as Partial<StateBundle>;
  if (b.type !== 'paquet' || !Array.isArray(b.rows) || !b.knowledge || typeof b.knowledge !== 'object' || !b.base || typeof b.base !== 'object')
    throw new FormatRefused('etranger', 'Ce paquet n’est pas un paquet de synchronisation Tirelire complet. Rien n’a été écrit.');
}

export function importBundle(store: LedgerStore, bundle: StateBundle): BundleResult {
  checkBundle(bundle);
  // Ce que le paquet apprend ne vaut que si l'on savait déjà ce qu'il supposait connu : sinon il
  // peut manquer des lignes entre les deux, qu'un autre échange apportera.
  const complete = knowledgeCovers(store.getKnowledge(), bundle.base);
  const res = store.receive(bundle.rows, { senderKnowledge: bundle.knowledge, dataset: bundle.dataset, ...(complete ? { learn: bundle.knowledge } : {}) });
  store.notePeer(bundle.site, bundle.knowledge, bundle.name);
  return { ...res, ...clockSignal(store, bundle.site, daysAhead(store, bundle), bundle.name) };
}

// ── Le paquet par fichier : une enveloppe ─────────────────────────────────────────────────────

/** Un paquet prêt à enregistrer. */
export interface BundleFile {
  /** Le contenu du fichier : l'enveloppe, en JSON. */
  text: string;
  /** Combien de lignes il porte. */
  rows: number;
}

/** Le paquet par fichier pour un pair déjà rencontré, ou de toutes les données ; refuse sans la clé du jeu. */
export async function makeBundleFile(store: LedgerStore, peer?: string, name?: string): Promise<BundleFile> {
  if (!hasDatasetKey(store)) throw noKey();
  const bundle = exportBundleFor(store, peer, name);
  return { text: JSON.stringify(await sealMessage(store, bundle)), rows: bundle.rows.length };
}

/** Ce qu'a donné un paquet reçu, et de qui il vient. */
export interface BundleFileResult extends BundleResult {
  site: string;
  name?: string;
}

/**
 * Reçoit le contenu d'un fichier de paquet. Ce qui n'est pas un paquet de ce jeu, intact et fermé avec la
 * clé d'ici, se refuse avant toute écriture. `signal` l'interrompt avant qu'il n'écrive.
 */
export async function receiveBundleFile(store: LedgerStore, text: string, signal?: AbortSignal): Promise<BundleFileResult> {
  if (!hasDatasetKey(store)) throw noKey();
  let recu: unknown;
  try {
    recu = JSON.parse(text);
  } catch {
    throw new FormatRefused('illisible', 'Paquet illisible : ce n’est pas un paquet de synchronisation Tirelire, ou il est incomplet. Rien n’a été écrit.');
  }
  const bundle = await openMessage(store, recu);
  signal?.throwIfAborted();
  checkBundle(bundle);
  return { ...importBundle(store, bundle), site: bundle.site, ...(bundle.name ? { name: bundle.name } : {}) };
}

/** Transport en mémoire reliant deux pairs (tests, et même appareil). */
export function memoryTransportPair(): [Transport, Transport] {
  let cbA: ((m: Envelope) => void) | undefined;
  let cbB: ((m: Envelope) => void) | undefined;
  const queueA: Envelope[] = [];
  const queueB: Envelope[] = [];
  const deliver = (queue: Envelope[], cb: ((m: Envelope) => void) | undefined) => {
    if (!cb) return;
    while (queue.length) {
      const m = queue.shift()!;
      queueMicrotask(() => cb(m));
    }
  };
  const a: Transport = {
    send: (m) => {
      queueB.push(m);
      deliver(queueB, cbB);
    },
    onMessage: (cb) => {
      cbA = cb;
      deliver(queueA, cbA);
    },
    close: () => undefined,
  };
  const b: Transport = {
    send: (m) => {
      queueA.push(m);
      deliver(queueA, cbA);
    },
    onMessage: (cb) => {
      cbB = cb;
      deliver(queueB, cbB);
    },
    close: () => undefined,
  };
  return [a, b];
}
