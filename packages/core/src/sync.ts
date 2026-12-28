/**
 * Synchronisation entre instances par delta d'état (D16, D58), indépendante du transport (direct,
 * relais, fichier).
 *
 * Chaque instance sait, pour chaque autre, la plus grande horloge jusqu'à laquelle elle en a tout reçu
 * (`Knowledge`). Deux messages de données, les mêmes par les trois voies (#741) :
 *   demande { knowledge }              « voici ce que je sais, envoyez-moi le reste »
 *   lignes { base, knowledge, rows }   « voici ce qui dépasse `base`, et ce que je sais »
 * Un `lignes` ne s'applique que si l'on sait déjà tout `base`, et apprend alors `knowledge` : un fichier n'a
 * jamais de trou, et ce qu'une instance déduit de ses lignes est juste. L'état d'une instance contient ce
 * qu'elle a reçu des autres : ce qu'un appareil tient d'un troisième se propage avec lui, sans rien de plus.
 *
 * En direct, chacun demande et l'autre répond ; `bye`, sans donnée, dit que tout est reçu, ou pourquoi
 * l'échange s'arrête. Par fichier, le paquet est un `lignes`. Par des dépôts que chacun lit à son heure,
 * les règles sont dans `depots.ts`.
 *
 * Chaque message porte son format, sa version et la plus ancienne qui sait le lire (`min`, le `format_min` du
 * fichier) : une version plus grande ne refuse rien à elle seule, et ce qu'elle a d'inconnu se garde (D100). Un
 * message qu'on ne sait pas lire arrête l'échange en le disant, avant que rien ne soit écrit (C8).
 *
 * Il porte aussi l'identité du jeu de données de son émetteur (D100). Deux jeux ne se mélangent pas :
 * l'échange s'arrête de même. L'identité d'un jeu ne se prend qu'en y entrant, approuvé (`entree.ts`).
 *
 * Par les trois voies, on n'échange qu'entre membres d'un groupe (#942), et un message ne voyage que sous l'enveloppe
 * chiffrée et signée du jeu (`enveloppe.ts`) : qui n'a pas sa clé, ou n'a pas de groupe, n'envoie rien et ne lit rien.
 */
import { LIEU } from '#lieu';
import { askForWaiting, assistantAuthor, knowledgeOf, noteWaiting, ownRows, rowsToSend, waitingField, type WaitingAssistant } from './assistants.js';
import { requireGroup } from './avant-groupe.js';
import { copyToSend, Reception, type AssistantReceipt, type KeptVersion } from './copie.js';
import { openEnvelope, readOpened, sealMessage, type Envelope, type Opened } from './enveloppe.js';
import { parseTimestamp } from './hlc.js';
import { instanceIdentity } from './identite.js';
import { estIdentiteDeJeu } from './ids.js';
import { clockOwners, isTrustedDevice, KIND_ASSISTANT, learnMembers, memberList, membersField, noteSeen, onlyDevice, removedAmong, type MemberList } from './membres.js';
import { refuseRemoved, renewKey } from './radier.js';
import { CLE_RELAIS_AUTRES, CLE_RELAIS_DEMANDE } from './sauvegarde.js';
import { FORMAT_VERSION, OLDEST_READ } from './schema.js';
import type { Ledger } from './model.js';
import { FormatRefused, knowledgeCovers, knowledgeUnion, OtherDatasetRefused, type Conflict, type Knowledge, type LedgerStore, type ReceiveResult, type RowState } from './store.js';

/** Marqueur des messages et des paquets de synchronisation. */
export const SYNC_FORMAT = 'tirelire-etat';

/** En-tête de tout message : son format, sa version, la plus ancienne qui sait le lire, le jeu de données et l'instance de son émetteur, l'heure de son envoi. */
interface Header {
  format: typeof SYNC_FORMAT;
  version: number;
  /** La plus ancienne version qui peut lire et modifier ce qu'il porte : le `format_min` du fichier de l'émetteur (D100). */
  min: number;
  /** L'identité du jeu de données de l'émetteur (D100). */
  dataset: string;
  site: string;
  /**
   * L'heure de l'appareil émetteur à l'envoi, en ISO 8601 UTC telle que l'écrit `toISOString`.
   * Facultative : absente ou illisible, elle ne fait rien refuser ni signaler (#604).
   */
  sentAt?: string;
  /** Le nom de l'appareil émetteur, s'il en a un. */
  name?: string;
}

/** L'autre appareil, quand son heure à l'envoi avait 24 heures d'avance ou plus sur celle d'ici (#604). */
export interface ClockAhead {
  site: string;
  /** Son nom, s'il est connu : celui que porte le message, sinon le dernier entendu. */
  name?: string;
  /** Son avance en jours entiers, arrondie au jour inférieur. */
  days: number;
}

/** « Voici ce que je sais, envoyez-moi le reste. » */
export interface RequestMessage extends Header {
  type: 'demande';
  knowledge: Knowledge;
  /** La liste des membres du groupe (#932, `membres.ts`). */
  appareils?: MemberList;
}

/** « Voici ce qui dépasse `base`, et ce que je sais. » */
export interface StateBundle extends Header {
  type: 'lignes';
  /** Ce que l'émetteur suppose déjà connu du destinataire : les lignes vont au-delà. */
  base: Knowledge;
  /** Ce que l'émetteur savait en faisant le message. */
  knowledge: Knowledge;
  rows: RowState[];
  /** Comme dans une demande : elle se lit avant les lignes. */
  appareils?: MemberList;
  /** Ce que l'émetteur, un appareil d'un groupe, garde de ce que des assistants ont remplacé (#924, `copie.ts`). */
  avant?: KeptVersion[];
}

/** Un message de données. */
export type DataMessage = RequestMessage | StateBundle;

/**
 * « La clé de ce jeu a été remplacée » (#742), sous l'ancienne clé : le dernier message que lit son salon. Dans un groupe, l'annonce
 * y ajoute de quoi suivre la clé neuve (`radier.ts`) ; à l'ancien salon d'un jeu d'avant, rien (`avant-groupe.ts`).
 */
export interface KeyReplacedMessage extends Header {
  type: 'cle_remplacee';
}

export type SyncMessage =
  | DataMessage
  /** En direct seulement, sans donnée : tout est reçu ; ou, avec `refused`, pourquoi l'échange s'arrête. */
  | (Header & { type: 'bye'; refused?: string });

/** Ce qui porte les enveloppes d'un échange direct ; il n'en lit rien. */
export interface Transport {
  send(envelope: Envelope): void | Promise<void>;
  onMessage(cb: (received: unknown) => void): void;
  /** Appelle `cb` si l'autre se déconnecte, une fois rendu tout ce qu'il a envoyé ; pour qui sait le voir. */
  onClose?(cb: () => void): void;
  close(): void;
}

/** Dans un groupe qui a des assistants (#924), ce qu'une réception dit d'eux ; chaque champ est absent s'il n'a rien à dire. */
export interface AssistantsField {
  /** Quels assistants ont changé des lignes ici, et combien. */
  assistants?: AssistantReceipt[];
  /** Combien de lignes qu'un assistant donnait à l'horloge d'un autre ont été écartées. */
  setAside?: number;
  /** Les assistants dont des écritures attendent : elles supposent des données que cette instance n'a pas ; en direct, aussi cette instance, si l'autre n'a pas ce que les siennes supposent. */
  waiting?: WaitingAssistant[];
}

/** Ce qu'un échange direct a reçu et écrit. */
export interface DirectReceipt extends AssistantsField {
  peer: string;
  peerName?: string;
  received: number;
  applied: number;
  /** Lignes modifiées des deux côtés : la version retenue et l'écartée. */
  conflicts: Conflict[];
  /** L'heure du pair, si elle est très en avance au dernier message reçu de lui. */
  clockAhead?: ClockAhead;
}

export interface SyncResult extends DirectReceipt {
  sent: number;
}

// ── Montrer un conflit avant d'écrire (#224) ──────────────────────────────────────────────────

/** Des conflits que l'utilisateur doit voir avant que rien ne s'écrive. */
export interface ConflictsToSee {
  conflicts: Conflict[];
  /** Le projet tel que la réception le laisserait : il nomme ce que les versions désignent et qui n'est pas encore ici. */
  ledger: Ledger;
}

/**
 * Montre des conflits, et aboutit quand l'utilisateur dit les avoir vus. Si elle échoue, ou si `signal` s'arrête
 * avant, l'échange s'interrompt : rien n'est écrit ni appris, et le suivant retrouve les mêmes conflits.
 */
export type ShowConflicts = (toSee: ConflictsToSee, signal?: AbortSignal) => Promise<void>;

/** Défait un essai de réception dont des conflits n'ont pas encore été vus. */
class UnseenConflicts extends Error {
  constructor(readonly toSee: ConflictsToSee) {
    super('Des conflits sont à voir avant d’écrire.');
  }
}

/**
 * Ce qu'un conflit montre : la ligne et les deux versions. Ni son identifiant ni l'horloge de la version retenue
 * n'en sont : ils changent à chaque essai quand la fusion retire elle-même une part (#297).
 */
function whatItShows({ table, rowId, kept, discarded }: Conflict): string {
  const columns = (row: RowState) => Object.entries(row.v).sort(([a], [b]) => (a < b ? -1 : 1));
  return JSON.stringify([table, rowId, columns(kept), columns(discarded)]);
}

/**
 * De quoi recevoir, le temps d'un échange, en montrant d'abord les conflits : `write` reçoit et écrit d'un trait ;
 * s'il trouve un conflit que l'échange n'a pas encore montré, tout ce qu'il a fait se défait, et il recommence une
 * fois le conflit vu, sur les données telles qu'elles sont alors. Sans `show`, il écrit et rend les conflits.
 */
export function showingConflicts(store: LedgerStore, show: ShowConflicts | undefined, signal?: AbortSignal): <T extends { conflicts: Conflict[] }>(write: () => T) => Promise<T> {
  const seen = new Set<string>();
  return async (write) => {
    if (!show) return write();
    for (;;) {
      signal?.throwIfAborted();
      let toSee: ConflictsToSee;
      try {
        return store.toutOuRien(() => {
          const result = write();
          const conflicts = result.conflicts.filter((c) => !seen.has(whatItShows(c)));
          if (conflicts.length) throw new UnseenConflicts({ conflicts, ledger: store.load() });
          return result;
        });
      } catch (err) {
        if (!(err instanceof UnseenConflicts)) throw err;
        toSee = err.toSee;
      }
      let interrupted: (() => void) | undefined;
      const stop = new Promise<never>((_, reject) => {
        interrupted = () => reject(signal!.reason);
        signal?.addEventListener('abort', interrupted);
      });
      try {
        await Promise.race([show(toSee, signal), stop]);
      } finally {
        signal?.removeEventListener('abort', interrupted!);
      }
      for (const c of toSee.conflicts) seen.add(whatItShows(c));
    }
  };
}

/** Le temps laissé, en direct, pour lire les conflits des deux côtés, en millisecondes. */
const READING_LIMIT = 10 * 60_000;

export interface SyncOptions {
  name?: string;
  timeoutMs?: number;
  /** Interrompt l'échange. */
  signal?: AbortSignal;
  /**
   * Montre les conflits avant que rien ne s'écrive (#224). L'autre appareil trouve les mêmes, et les lit peut-être
   * aussi : dès qu'il y en a, l'échange attend jusqu'à 10 minutes au lieu de `timeoutMs`.
   */
  show?: ShowConflicts;
  /** Reçoit ce qui vient d'être écrit, conflits compris : cela reste, même si l'échange échoue ensuite (I10). */
  received?: (receipt: DirectReceipt) => void;
}

/** Ce qui se dit à un appareil que celui-ci ne connaît pas (#932). */
const NOT_TRUSTED_THERE = 'l’appareil d’où vous synchronisez n’est pas de confiance pour lui. Faites-le approuver, ou synchronisez d’abord l’autre avec celui qui l’a fait entrer. Rien n’a été écrit.';

const ANCIEN_FORMAT = 'Le paquet vient d’une version antérieure de Tirelire, qui ne parle plus le même format : mettez à jour Tirelire sur l’autre appareil. Rien n’a été écrit.';

/**
 * Vérifie le format d'un message ou d'un paquet reçu ; lève `FormatRefused` sinon, avant toute
 * écriture.
 */
export function checkSyncFormat(msg: unknown): void {
  const m = msg as (Partial<Record<keyof Header, unknown>>) | null;
  if (!m || typeof m !== 'object') throw new FormatRefused('etranger', 'Paquet illisible : ce n’est pas un paquet de synchronisation Tirelire. Rien n’a été écrit.');
  if (m.format === SYNC_FORMAT) {
    const { version, min } = m;
    // Seul `min` fait demander la mise à jour d'ici ; sans lui, c'est la version qui l'a écrit qui compte.
    const exige = typeof min === 'number' ? min : version;
    if (typeof exige === 'number' && exige > FORMAT_VERSION)
      throw new FormatRefused('recent', `Le paquet vient d’une version plus récente de Tirelire (format ${String(version)}, ici ${FORMAT_VERSION}) : ${LIEU.mettezAJour}. Rien n’a été écrit.`);
    if (typeof version !== 'number' || version < OLDEST_READ)
      throw new FormatRefused('ancien', `Le paquet vient d’une version antérieure de Tirelire (format ${String(version)}, ici ${FORMAT_VERSION}) : mettez à jour Tirelire sur l’autre appareil. Rien n’a été écrit.`);
    // Les messages d'avant #741 ont le même numéro de format, et pas de `min`.
    if (typeof min !== 'number') throw new FormatRefused('ancien', ANCIEN_FORMAT);
    if (!estIdentiteDeJeu(m.dataset)) throw new FormatRefused('illisible', 'Paquet illisible : il ne dit pas de quel jeu de données il vient. Rien n’a été écrit.');
    if (typeof m.site !== 'string' || !m.site) throw new FormatRefused('illisible', 'Paquet illisible : il ne dit pas de quel appareil il vient. Rien n’a été écrit.');
    return;
  }
  // Le format d'avant D58 : un journal de changements (`tirelire-changes`, ou des messages sans format).
  if (m.format === 'tirelire-changes' || m.format === undefined) throw new FormatRefused('ancien', ANCIEN_FORMAT);
  throw new FormatRefused('etranger', 'Ce paquet n’est pas au format de synchronisation de Tirelire. Rien n’a été écrit.');
}

const INCOMPLET = 'Ce paquet n’est pas un paquet de synchronisation Tirelire complet. Rien n’a été écrit.';

/** Un savoir : pour chaque instance, une horloge d'elle. */
function estUnSavoir(v: unknown): v is Knowledge {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  return Object.entries(v).every(([site, h]) => {
    try {
      return typeof h === 'string' && parseTimestamp(h).site === site;
    } catch {
      return false;
    }
  });
}

/** Un message d'un type que cette version ne connaît pas, et qu'elle peut lire : il se passe (D100). */
export function isUnknownMessage(msg: unknown): boolean {
  checkSyncFormat(msg);
  const { type } = msg as { type?: unknown };
  return typeof type === 'string' && !['demande', 'lignes', 'bye', 'cle_remplacee'].includes(type);
}

/** Vérifie un message de données reçu — en-tête, forme — sans rien écrire. */
export function checkDataMessage(msg: unknown): asserts msg is DataMessage {
  checkSyncFormat(msg);
  const { type, knowledge, base, rows } = msg as Record<string, unknown>;
  const complet = estUnSavoir(knowledge) && (type === 'demande' || (type === 'lignes' && estUnSavoir(base) && Array.isArray(rows)));
  if (!complet) throw new FormatRefused('etranger', INCOMPLET);
}

/** L'en-tête de tout message de l'instance. */
export function header(store: LedgerStore, name?: string): Header {
  return { format: SYNC_FORMAT, version: FORMAT_VERSION, min: store.formatMin, dataset: store.datasetId, site: store.siteId, sentAt: new Date(store.now()).toISOString(), ...(name ? { name } : {}) };
}

/** Ce que l'instance sait, avec la demande du reste. Refuse hors d'un groupe. */
export function exportRequest(store: LedgerStore, name?: string): RequestMessage {
  requireGroup(store);
  return { ...header(store, name), type: 'demande', knowledge: store.getKnowledge(), ...membersField(store, name) };
}

/** Ce que toute annonce d'une clé remplacée porte, et tout ce qu'en lit un appareil d'avant le groupe. */
export function keyReplacedMessage(store: LedgerStore, name?: string): KeyReplacedMessage {
  return { ...header(store, name), type: 'cle_remplacee' };
}

/** Le message dit-il que la clé a été remplacée ? Rien de ce qui le suit dans son salon ne se lit. */
export function isKeyReplacedMessage(msg: unknown): msg is KeyReplacedMessage {
  return (msg as { type?: unknown } | null)?.type === 'cle_remplacee';
}

export const JOUR_MS = 24 * 60 * 60 * 1000;

/** L'avance, en jours entiers, de l'heure d'envoi d'un message sur l'heure d'ici : 0 sans heure lisible, ou venu d'ici. */
function daysAhead(store: LedgerStore, msg: Header): number {
  const sentAt: unknown = msg.sentAt;
  if (typeof sentAt !== 'string' || msg.site === store.siteId) return 0;
  const at = new Date(sentAt);
  if (Number.isNaN(at.getTime()) || at.toISOString() !== sentAt) return 0;
  return Math.max(0, Math.floor((at.getTime() - store.now()) / JOUR_MS));
}

/** Le signal de l'heure d'un message reçu, si elle était très en avance. */
export function clockOf(store: LedgerStore, msg: DataMessage | KeyReplacedMessage): { clockAhead?: ClockAhead } {
  return clockSignal(store, msg.site, daysAhead(store, msg), msg.name);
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
 * Les deux côtés appellent `runSync` ; le protocole est symétrique : chacun envoie sa `demande`, répond à
 * celle de l'autre par `lignes`, et dit `bye` quand il a reçu ce qu'il attendait. L'échange n'aboutit
 * qu'une fois les deux servis. Hors d'un groupe, rien ne part.
 * `signal` l'interrompt : plus rien ne se reçoit ni ne s'écrit.
 */
export function runSync(store: LedgerStore, transport: Transport, opts: SyncOptions = {}): Promise<SyncResult> {
  try {
    requireGroup(store);
    refuseRemoved(store);
  } catch (err) {
    return Promise.reject(err);
  }
  return new Promise((resolve, reject) => {
    let peer: string | undefined;
    let peerName: string | undefined;
    let sent = 0;
    let received = 0;
    let applied = 0;
    const conflicts: Conflict[] = [];
    let ahead = 0;
    /** Ce que l'autre attendait est parti ; ce que nous attendions est écrit ; l'autre dit avoir tout reçu. */
    let answered = false;
    let served = false;
    let peerServed = false;
    let byeSent = false;
    /** Plus rien ne se reçoit : l'échange est fini, refusé ou interrompu. */
    let stopped = false;
    /** Pourquoi nous refusons l'échange, le temps de le dire à l'autre. */
    let refusal: FormatRefused | undefined;
    const limit = (ms: number) => setTimeout(() => fail(new Error('Synchronisation : délai dépassé')), ms);
    let timer = limit(opts.timeoutMs ?? 30_000);
    /** S'arrête avec l'échange, quelle qu'en soit la raison : ce qui attend d'être lu ne s'écrit plus. */
    const over = new AbortController();
    let reading = false;
    const { show } = opts;
    const receiveShowing = showingConflicts(
      store,
      show &&
        ((toSee, signal) => {
          if (!reading) {
            reading = true;
            clearTimeout(timer);
            timer = limit(READING_LIMIT);
          }
          return show(toSee, signal);
        }),
      over.signal,
    );
    let said: AssistantsField = {};
    /** Ce que l'autre sait, et ce que nos lignes supposaient qu'il sache : seul un assistant peut en supposer plus. */
    let theirs: Knowledge = {};
    let supposed: Knowledge = {};
    const waiting = (): { waiting?: WaitingAssistant[] } => {
      const { waiting: ici = [] } = waitingField(store);
      const moi = !knowledgeCovers(theirs, supposed) && memberList(store)?.members.find((m) => m.id === instanceIdentity(store).id);
      const tous = [...ici, ...(moi ? [{ id: moi.id, name: moi.name }] : [])];
      return tous.length ? { waiting: tous } : {};
    };
    const receipt = (): DirectReceipt => ({ ...said, ...waiting(), peer: peer!, ...(peerName ? { peerName } : {}), received, applied, conflicts: [...conflicts], ...clockSignal(store, peer!, ahead, peerName) });
    const end = () => {
      stopped = true;
      clearTimeout(timer);
      over.abort();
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
      if (!answered || !served) return;
      if (!byeSent) {
        byeSent = true;
        send({ ...header(store), type: 'bye' });
      }
      if (!peerServed) return;
      end();
      // Notre propre « bye » part avant que l'appelant ne ferme le transport.
      outgoing.then(() => resolve({ ...receipt(), sent }), reject);
    };
    /** Dire à l'autre pourquoi l'échange s'arrête, s'il sait le lire ; ne rien écrire ici. */
    const refuse = (err: FormatRefused) => {
      stopped = true;
      refusal = err;
      send({ ...header(store), type: 'bye', refused: err.reason === 'inconnu' ? NOT_TRUSTED_THERE : err.message });
      outgoing.then(() => fail(err), fail);
    };
    const receive = async (opened: Opened) => {
      const { message, members } = readOpened(store, opened);
      const msg = message as SyncMessage;
      const { by } = opened.signed;
      if (isUnknownMessage(msg)) return;
      // L'autre ne sait pas lire ce que porte ce fichier (D100) : c'est lui qu'il faut mettre à jour.
      if (msg.version < store.formatMin)
        throw new FormatRefused('ancien', `L’autre appareil a une version de Tirelire trop ancienne pour ces données (format ${msg.version}, il faut ${store.formatMin}) : mettez à jour Tirelire sur l’autre appareil. Rien n’a été écrit.`);
      ahead = daysAhead(store, msg);
      if (msg.type === 'bye') {
        noteSeen(store, by, msg);
        if (msg.refused) return fail(new FormatRefused('etranger', `L’autre appareil a arrêté la synchronisation : ${msg.refused}`));
        peerServed = true;
        return finish();
      }
      checkDataMessage(msg);
      checkSameDataset(store, msg);
      if (msg.type === 'demande') noteSeen(store, by, msg);
      if (members) stopIfRemoved(store, members);
      peer = msg.site;
      peerName = msg.name ?? peerName;
      if (msg.type === 'demande') {
        if (members) learnMembers(store, members);
        const reponse = exportBundle(store, msg.knowledge, opts.name);
        if (clockOwners(memberList(store))(msg.site)?.kind === KIND_ASSISTANT) delete reponse.avant;
        theirs = knowledgeUnion(theirs, msg.knowledge);
        supposed = reponse.base;
        sent += reponse.rows.length;
        send(reponse);
        answered = true;
      } else {
        const res = await receiveShowing(() => {
          if (members) learnMembers(store, members);
          noteSeen(store, by, msg);
          return receiveOrWait(store, msg, asked);
        });
        theirs = knowledgeUnion(theirs, msg.knowledge);
        received += msg.rows.length;
        applied += res.applied;
        conflicts.push(...res.conflicts);
        said = { ...(res.assistants ? { assistants: res.assistants } : {}), ...(res.setAside ? { setAside: res.setAside } : {}) };
        served = true;
        opts.received?.(receipt());
        if (stopped) return;
      }
      finish();
    };
    if (opts.signal?.aborted) return interrupted();
    opts.signal?.addEventListener('abort', interrupted);
    transport.onMessage((recu) => {
      incoming = incoming.then(async () => {
        if (stopped) return;
        try {
          const opened = await openEnvelope(store, recu);
          if (!stopped) await receive(opened);
        } catch (err) {
          if (stopped) return;
          if (err instanceof FormatRefused) refuse(err);
          else fail(err);
        }
      });
    });
    // À la suite de ce que l'autre a envoyé avant de partir.
    transport.onClose?.(() => {
      incoming = incoming.then(() => {
        if (!stopped) fail(new Error('Synchronisation : l’autre appareil s’est déconnecté avant la fin.'));
      });
    });
    const demande = exportRequest(store, opts.name);
    const asked = demande.knowledge;
    send(demande);
  });
}

/** En direct, une liste qui radie l'instance le lui apprend, et arrête l'échange. Une liste qui radie qui tient la clé d'ici la fait changer aussitôt (#923), et arrête l'échange : il reprend sous la clé neuve. */
function stopIfRemoved(store: LedgerStore, members: MemberList): void {
  const mine = memberList(store);
  if (!mine) return;
  const { id } = instanceIdentity(store);
  if (members.removed.some((r) => r.id === id)) {
    learnMembers(store, members);
    return refuseRemoved(store);
  }
  if (!isTrustedDevice(store) || !(removedAmong(mine, members) || removedAmong(members, mine))) return;
  store.toutOuRien(() => {
    learnMembers(store, members);
    renewKey(store);
  });
  throw new KeyRenewed();
}
class KeyRenewed extends Error {
  constructor() {
    super('Un membre a été radié : la clé vient de changer. Reliez de nouveau les deux appareils pour finir l’échange.');
  }
}

// ---------------------------------------------------------------------------
// Paquets : échange par fichier, dépôts sur le relais
// ---------------------------------------------------------------------------

/**
 * Paquet des lignes qu'ignore une instance qui sait `since` (rien : tout l'état). `avant` : ce qu'il porte de la copie d'avant (#924) ;
 * sans lui, elle entière. Refuse hors d'un groupe.
 */
export function exportBundle(store: LedgerStore, since?: Knowledge, name?: string, avant = copyToSend(store)): StateBundle {
  requireGroup(store);
  const { base, rows } = rowsToSend(store, since ?? {});
  return { ...header(store, name), type: 'lignes', base, knowledge: store.getKnowledge(), rows, ...membersField(store, name), ...(avant.length ? { avant } : {}) };
}

/** Paquet pour un pair déjà rencontré : seulement ce qu'il n'avait pas au dernier échange. */
export function exportBundleFor(store: LedgerStore, peer: string | undefined, name?: string): StateBundle {
  const known = peer ? store.listPeers().find((p) => p.site === peer)?.knowledge : undefined;
  return exportBundle(store, known, name, peer !== undefined && clockOwners(memberList(store))(peer)?.kind === KIND_ASSISTANT ? [] : undefined);
}

export interface BundleResult extends AssistantsField {
  applied: number;
  ignored: number;
  stale: number;
  conflicts: Conflict[];
  /** L'heure de l'émetteur, si elle était très en avance quand il a fait le paquet. */
  clockAhead?: ClockAhead;
}

/** Vérifie un paquet reçu (format, forme) sans rien écrire. */
export function checkBundle(bundle: unknown): asserts bundle is StateBundle {
  checkDataMessage(bundle);
  if (bundle.type !== 'lignes') throw new FormatRefused('etranger', INCOMPLET);
}

/** Refuse, sans rien écrire, un message d'un autre jeu de données (D100). */
export function checkSameDataset(store: LedgerStore, msg: DataMessage | KeyReplacedMessage): void {
  if (msg.dataset !== store.datasetId) throw new OtherDatasetRefused();
}

/** L'instance sait-elle tout ce que ce `lignes` suppose connu ? Sinon il ne s'applique pas (#741). */
export function bundleCovered(store: LedgerStore, bundle: StateBundle): boolean {
  return knowledgeCovers(store.getKnowledge(), bundle.base);
}

/**
 * Écrit les lignes d'un paquet et apprend ce que son émetteur savait, d'un trait ou pas du tout. Refuse, sans
 * rien écrire, un paquet qui suppose connu ce que l'instance n'a pas : ce qu'il apprendrait serait faux.
 * `asked` : ce que l'instance disait savoir en demandant le reste. Le paquet y répond si elle le couvre ;
 * ce qui attendait au relais, lui, manque tant que l'instance ne le sait pas.
 *
 * D'un assistant (#924), seules ses lignes s'écrivent, et l'instance n'apprend que ce qu'il sait de lui-même. `reception` suit ce qui
 * change sur plusieurs messages ; `covered` : d'autres paquets, appliqués du même trait, apportent ce que celui-ci suppose connu.
 */
export function applyBundle(store: LedgerStore, bundle: StateBundle, asked?: Knowledge, reception = new Reception(store), covered = false): ReceiveResult & { setAside?: number } {
  return store.toutOuRien(() => {
    const a = assistantAuthor(store, bundle);
    const { rows, setAside } = a ? ownRows(store, a, bundle.rows) : { rows: bundle.rows, setAside: 0 };
    const learn = a ? knowledgeOf(bundle.knowledge, a.owns) : bundle.knowledge;
    const knew = a ? knowledgeUnion(bundle.base, learn) : bundle.knowledge;
    reception.begin();
    const res = store.receive(rows, { senderKnowledge: knew, learn, dataset: bundle.dataset, ...(covered ? {} : { base: bundle.base }), min: bundle.min, witness: reception });
    reception.written(bundle.site, bundle.avant);
    store.notePeer(bundle.site, knew, bundle.name);
    const { missing, ...request } = readRequest(store);
    const still = missing && !knowledgeCovers(store.getKnowledge(), missing);
    const answered = answersRequest(store, bundle, asked);
    // Un autre appareil a répondu, même sans tout apporter : le silence se compte de là (#742).
    writeRequest(store, { ...request, wanted: request.wanted && !answered, ...(still ? { missing } : {}), ...(answered && request.id !== undefined ? { at: store.now() } : {}) });
    return { ...res, ...(setAside ? { setAside } : {}) };
  });
}

/**
 * Ce `lignes` répond-il à la demande de qui savait `asked` ? Un assistant ne donne que ce qu'il a écrit (#924) : sa réponse n'en dispense
 * aucun appareil, sauf quand l'instance est le seul du groupe.
 */
export function answersRequest(store: LedgerStore, bundle: StateBundle, asked: Knowledge | undefined): boolean {
  if (asked === undefined) return false;
  return assistantAuthor(store, bundle) ? onlyDevice(store) : knowledgeCovers(asked, bundle.base);
}

/** Retient ce qu'il faut demander pour lire ce que des assistants ont écrit (#924). */
export function requestForWaiting(store: LedgerStore): void {
  const manque = askForWaiting(store);
  if (!manque) return;
  const request = readRequest(store);
  writeRequest(store, { ...request, missing: knowledgeUnion(request.missing ?? {}, manque) });
}

/** En direct : écrit un `lignes` ; rien d'un assistant qui suppose ce qui manque ici (#924), et le reste est à demander. */
function receiveOrWait(store: LedgerStore, bundle: StateBundle, asked: Knowledge): (ReceiveResult & AssistantsField) | (AssistantsField & { conflicts: Conflict[]; applied: 0 }) {
  return store.toutOuRien(() => {
    const a = assistantAuthor(store, bundle);
    const attend = a !== undefined && !bundleCovered(store, bundle);
    if (attend) noteWaiting(store, a, bundle);
    const reception = new Reception(store);
    const res = attend ? { applied: 0 as const, conflicts: [] } : applyBundle(store, bundle, asked, reception);
    requestForWaiting(store);
    return { ...res, ...reception.assistants() };
  });
}

// ── La demande que l'instance a à faire, ou dont elle attend la réponse (#741) ────────────────

/** Gardée à côté du fichier : elle survit à la fermeture de l'application. */
export interface PendingRequest {
  /** Le reste est à demander, sans qu'on sache lequel : le jeu rejoint, un fichier restauré, des dépôts disparus. */
  wanted: boolean;
  /** Cette instance vient de rejoindre le jeu par le relais : sa demande est à déposer même si rien ne lui manque, pour que qui l'invite la voie arriver (#31). */
  arrival?: boolean;
  /** Ce que savaient les émetteurs des paquets restés en attente au relais : cela manque jusqu'à ce que l'instance le sache, ou qu'un dépôt réponde à sa demande. */
  missing?: Knowledge;
  /**
   * Un auteur dont un dépôt avait été passé est maintenant connu (#932) : ce qu'il portait est à demander dans ce salon. Seul un dépôt
   * qui répond à la demande l'éteint : en direct ou par fichier, qui répond peut ne pas l'avoir, et rien ne le dirait.
   */
  passed?: boolean;
  /** Déposée : son numéro, et ce que l'instance savait. Elles s'oublient quand un dépôt d'une autre instance la suit, ou que le relais l'a effacée. */
  id?: number;
  knowledge?: Knowledge;
  /** Depuis quand personne n'y a répondu, en millisecondes : son premier dépôt, ou la dernière réponse incomplète. Absent quand rien ne manque. */
  at?: number;
}

export function readRequest(store: LedgerStore): PendingRequest {
  try {
    const d = JSON.parse(store.getLocal(CLE_RELAIS_DEMANDE) ?? '') as PendingRequest;
    return { wanted: d.wanted === true, ...(d.arrival === true ? { arrival: true } : {}), ...(estUnSavoir(d.missing) ? { missing: d.missing } : {}), ...(d.passed === true ? { passed: true } : {}), ...(typeof d.id === 'number' && estUnSavoir(d.knowledge) ? { id: d.id, knowledge: d.knowledge } : {}), ...(typeof d.at === 'number' ? { at: d.at } : {}) };
  } catch {
    return { wanted: false };
  }
}

/** La même demande, à déposer de nouveau. */
export function renewRequest(store: LedgerStore): void {
  const { wanted, missing, passed } = readRequest(store);
  writeRequest(store, { wanted, ...(missing ? { missing } : {}), ...(passed ? { passed } : {}) });
}

/**
 * Fait demander ce qu'un auteur jusque-là inconnu avait déposé, même si une demande attend déjà ou a reçu une réponse, dans
 * chaque salon (#932) : qui a répondu a pu le passer, comme l'instance, ou ne pas être dans le même salon que lui.
 */
export function askAgain(store: LedgerStore): void {
  const { id: _id, knowledge: _knowledge, ...need } = readRequest(store);
  writeRequest(store, { ...need, passed: true });
  changeOtherRooms(store, (asked) => {
    for (const k of ['id', 'knowledge', 'at'] as const) delete asked[k];
    asked.passed = true;
  });
}

/** L'instance rejoint le jeu par le relais : une demande est à déposer, même si l'une attend déjà (#31). */
export function noteArrival(store: LedgerStore): void {
  writeRequest(store, { ...readRequest(store), arrival: true });
}

/** Manque-t-il encore quelque chose ? */
export function restNeeded(d: PendingRequest): boolean {
  return d.wanted || d.missing !== undefined || d.passed === true;
}

/** Change ce que l'instance retient de sa demande dans chacun des autres salons (`salons.ts`). */
function changeOtherRooms(store: LedgerStore, change: (asked: Partial<PendingRequest>) => void): void {
  const ranges = store.getLocal(CLE_RELAIS_AUTRES);
  if (ranges === undefined) return;
  try {
    const autres = JSON.parse(ranges) as Record<string, { asked: Partial<PendingRequest> }>;
    for (const { asked } of Object.values(autres)) change(asked);
    const json = JSON.stringify(autres);
    if (json !== ranges) store.setLocal(CLE_RELAIS_AUTRES, json);
  } catch {
    // Illisible, `salons.ts` le tient pour vide.
  }
}

/** Retient la demande. Dès que rien ne manque plus, plus aucun silence ne se compte, dans aucun salon (#673). */
export function writeRequest(store: LedgerStore, { at, ...request }: PendingRequest): void {
  const d: PendingRequest = restNeeded(request) && at !== undefined ? { ...request, at } : request;
  // Depuis quand elle est sans réponse.
  if (!restNeeded(d)) changeOtherRooms(store, (asked) => delete asked.at);
  const json = restNeeded(d) || d.arrival || d.id !== undefined ? JSON.stringify(d) : undefined;
  if (json !== store.getLocal(CLE_RELAIS_DEMANDE)) store.setLocal(CLE_RELAIS_DEMANDE, json);
}

/** Reçoit un paquet par fichier ; celui qui suppose connu ce que l'instance n'a pas se refuse (#741), comme tout paquet hors d'un groupe. */
export function importBundle(store: LedgerStore, bundle: StateBundle): BundleResult {
  requireGroup(store);
  checkBundle(bundle);
  if (assistantAuthor(store, bundle) && !bundleCovered(store, bundle)) throw new FormatRefused('incomplet', ASSISTANT_EN_AVANCE);
  return store.toutOuRien(() => {
    const reception = new Reception(store);
    const res = applyBundle(store, bundle, readRequest(store).knowledge ?? store.getKnowledge(), reception);
    requestForWaiting(store);
    return { ...res, ...reception.assistants(), ...waitingField(store), ...clockOf(store, bundle) };
  });
}

const ASSISTANT_EN_AVANCE =
  'Ce paquet vient d’un assistant, qui a écrit d’après des données que cet appareil n’a pas. Synchronisez d’abord avec un autre appareil, ou demandez-lui un paquet. Rien n’a été écrit.';

// ── Le paquet par fichier : une enveloppe ─────────────────────────────────────────────────────

/** Un paquet prêt à enregistrer. */
export interface BundleFile {
  /** Le contenu du fichier : l'enveloppe, en JSON. */
  text: string;
  /** Combien de lignes il porte. */
  rows: number;
}

/** Le paquet par fichier pour un pair déjà rencontré, ou de toutes les données ; refuse hors d'un groupe. */
export async function makeBundleFile(store: LedgerStore, peer?: string, name?: string): Promise<BundleFile> {
  requireGroup(store);
  refuseRemoved(store);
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
 * clé d'ici, se refuse avant toute écriture. `signal` l'interrompt avant qu'il n'écrive ; `show` montre les
 * conflits avant qu'il n'écrive (#224).
 */
export async function receiveBundleFile(store: LedgerStore, text: string, signal?: AbortSignal, show?: ShowConflicts): Promise<BundleFileResult> {
  requireGroup(store);
  refuseRemoved(store);
  let recu: unknown;
  try {
    recu = JSON.parse(text);
  } catch {
    throw new FormatRefused('illisible', 'Paquet illisible : ce n’est pas un paquet de synchronisation Tirelire, ou il est incomplet. Rien n’a été écrit.');
  }
  const opened = await openEnvelope(store, recu);
  signal?.throwIfAborted();
  const { message: bundle } = readOpened(store, opened);
  checkBundle(bundle);
  checkSameDataset(store, bundle);
  /** La liste se lit avant les lignes. L'auteur se juge sur celle que tient l'instance au moment d'écrire : montrer un conflit prend du temps. */
  const learn = () => {
    const { members } = readOpened(store, opened);
    return members !== undefined && learnMembers(store, members) && isTrustedDevice(store);
  };
  // Même quand les lignes supposent connu ce qui manque ici, et se refusent.
  if (!bundleCovered(store, bundle))
    store.toutOuRien(() => {
      if (learn()) renewKey(store);
    });
  const result = await showingConflicts(store, show, signal)(() =>
    store.toutOuRien(() => {
      const compromised = learn();
      const r = importBundle(store, bundle);
      noteSeen(store, opened.signed.by, bundle);
      if (compromised) renewKey(store);
      return r;
    }),
  );
  return { ...result, site: bundle.site, ...(bundle.name ? { name: bundle.name } : {}) };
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
