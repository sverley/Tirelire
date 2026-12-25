/**
 * Synchroniser par des dépôts que chacun lit à son heure (D16, D58, #741) : lire d'abord tout ce que les
 * autres ont déposé (`receiveDeposits`), puis déposer (`nextDeposit`, jusqu'à ce qu'il n'y ait plus rien).
 * Les règles sont ici ; qui transporte ne fait que lire et déposer, sous enveloppe (I12, D89).
 *
 * Un dépôt a un numéro, plus grand que celui de tous les précédents. Une instance ne lit pas les siens.
 *
 * - Un `lignes` dont l'instance ne sait pas tout `base`, une fois tous les autres lus, attend : rien ne
 *   s'en écrit ni ne s'en apprend, et l'instance demande ce qui manque. Elle ne garde pas ses lignes : la
 *   réponse à sa demande les apporte avec le reste. Elle retient ce qu'en savait l'émetteur : un échange
 *   direct ou un paquet par fichier qui ne l'apporte pas n'éteint pas ce besoin. Au relais, un `lignes` qui
 *   répond à sa demande l'éteint toujours : ce que plus personne n'a ne se redemande pas sans fin.
 * - Elle ne redemande pas tant qu'aucun dépôt d'une autre instance n'a suivi sa demande : personne n'a pu
 *   y répondre.
 * - Qui rejoint le jeu par le relais dépose toujours une demande, une fois : c'est ce qui dit à l'autre qu'il
 *   est là (#31). Si le salon lui a rendu tout ce qui y a été déposé, rien ne lui manque pour autant.
 * - Elle répond à la demande d'une autre par ce qui dépasse ce que celle-ci sait, même si ce n'est rien,
 *   sauf si un dépôt postérieur y répond déjà en entier.
 *
 * Un dépôt qui ne sera jamais lisible — abîmé, d'une autre clé, d'un autre jeu, d'une version antérieure — se
 * passe : rien ne s'en écrit, les suivants se lisent, et l'instance demande ce qu'il pouvait porter. Un dépôt
 * trop récent arrête la lecture juste avant lui, jusqu'à la mise à jour de cet appareil. Des dépôts que le relais a effacés avant
 * qu'elle ne les lise se demandent de même ; ce qu'elle retient de chaque salon est dans `salons.ts` (#673).
 *
 * Un `cle_remplacee` ferme le salon (#742) : ce qui le précède s'applique, rien de ce qui le suit, et
 * l'instance n'y lit ni n'y dépose plus rien, jusqu'à une nouvelle invitation.
 *
 * Tout ce qui reste à faire se garde à côté du fichier : interrompue, l'instance reprend à la
 * synchronisation suivante.
 */
import { LIEU } from '#lieu';
import { datasetKey, needsNewInvitation, noteKeyReplaced, openMessage } from './enveloppe.js';
import { enterRoom, forgetRoom, noteReading, roomDeposited, roomRequest, type RoomReading } from './salons.js';
import { CLE_RELAIS_A_REPONDRE, CLE_RELAIS_DEPOSE, CLE_RELAIS_RETIRE } from './sauvegarde.js';
import { FormatRefused, knowledgeCovers, knowledgeUnion, type Conflict, type Knowledge, type LedgerStore, type ReceiveResult } from './store.js';
import { applyBundle, bundleCovered, checkDataMessage, checkSameDataset, checkSyncFormat, clockOf, exportBundle, exportRequest, isKeyReplacedMessage, JOUR_MS, readRequest, restNeeded, writeRequest, type ClockAhead, type DataMessage, type KeyReplacedMessage, type PendingRequest, type StateBundle } from './sync.js';

/** Un dépôt lu : son numéro, et le message qu'il porte, ou pourquoi son enveloppe ne s'ouvre pas. */
export interface Deposit {
  id: number;
  message?: unknown;
  refused?: FormatRefused;
}

/** Ouvre les enveloppes de dépôts, sans rien écrire. Refuse sans la clé du jeu. */
export async function openDeposits(store: LedgerStore, records: Array<{ id: number; envelope: unknown }>): Promise<Deposit[]> {
  const deposits: Deposit[] = [];
  for (const { id, envelope } of records) {
    try {
      deposits.push({ id, message: await openMessage(store, envelope) });
    } catch (err) {
      if (!(err instanceof FormatRefused) || err.reason === 'sans-cle') throw err;
      deposits.push({ id, refused: err });
    }
  }
  return deposits;
}

export interface DepositsResult {
  /** Combien de paquets de lignes ont été lus. */
  bundles: number;
  applied: number;
  /** Lignes modifiées des deux côtés : la version retenue et l'écartée. */
  conflicts: Conflict[];
  /** Les instances dont un dépôt a été lu, dans l'ordre, chacune avec son heure si elle était très en avance. */
  heard: Array<{ site: string; clockAhead?: ClockAhead }>;
  /** Les instances dont une demande a été lue, chacune avec son nom si on le sait : qui rejoint le jeu en dépose une (#31). */
  asking: Array<{ site: string; name?: string }>;
  /** La clé de ce salon a été remplacée : rien n'y est plus à lire ni à déposer (#742). */
  keyReplaced: boolean;
  /** Combien de dépôts ont été passés : ils ne seront jamais lisibles (#673). */
  skipped: number;
  /** Un dépôt a arrêté la lecture : cet appareil est à mettre à jour (#673). */
  tooRecent: boolean;
}

/** Ce qui se dit des dépôts passés. */
export function skippedDepositsText(n: number): string {
  return n > 1
    ? `${n} dépôts du relais sont illisibles et ont été passés : rien n’en a été écrit. Ce qu’ils pouvaient porter est demandé aux autres appareils.`
    : 'Un dépôt du relais est illisible et a été passé : rien n’en a été écrit. Ce qu’il pouvait porter est demandé aux autres appareils.';
}

/** Ce qui se dit devant un dépôt trop récent. */
export const TOO_RECENT_DEPOSIT_TEXT =
  `Un autre appareil a une version plus récente de Tirelire : ${LIEU.mettezAJour} pour recevoir la suite. Elle attend, et rien n’en est perdu.`;

/** La demande d'une autre instance, à laquelle il reste à répondre. */
interface ToAnswer {
  id: number;
  site: string;
  knowledge: Knowledge;
}

function readJson<T>(store: LedgerStore, key: string, absent: T): T {
  try {
    return (JSON.parse(store.getLocal(key) ?? '') as T | null) ?? absent;
  } catch {
    return absent;
  }
}

function writeToAnswer(store: LedgerStore, left: ToAnswer[]): void {
  store.setLocal(CLE_RELAIS_A_REPONDRE, left.length ? JSON.stringify(left) : undefined);
}

/** Le numéro du dernier dépôt lu : la lecture suivante part de là. */
export function lastDepositRead(store: LedgerStore): number {
  return Number(store.getLocal(CLE_RELAIS_RETIRE) ?? 0) || 0;
}

/** Une demande attend-elle sa réponse : manque-t-il des données que cette instance a demandées ? */
export function awaitingRest(store: LedgerStore): boolean {
  const d = readRequest(store);
  return restNeeded(d) && d.id !== undefined && !needsNewInvitation(store);
}

/**
 * La durée de garde du relais, en jours (#673), la même dans `apps/relay/server.mjs` et
 * `apps/hebergement/serveur/relais.php`. Une demande restée sans réponse plus longtemps a pu être
 * effacée, comme l'annonce d'une clé remplacée.
 */
export const RELAY_RETENTION_DAYS = 90;

/** Ce qui se dit quand une demande attend depuis plus longtemps que la durée de garde. */
export const UNANSWERED_REQUEST_TEXT = `Aucun autre appareil n’a répondu depuis ${RELAY_RETENTION_DAYS} jours. Si les autres se synchronisent encore, demandez-leur une nouvelle invitation.`;

/** Une demande attend-elle depuis plus longtemps que la durée de garde du relais (#742) ? */
export function requestUnanswered(store: LedgerStore): boolean {
  const { at } = readRequest(store);
  return at !== undefined && store.now() - at > RELAY_RETENTION_DAYS * JOUR_MS && awaitingRest(store);
}

/** Fait demander ce qui manque à la synchronisation. */
export function requestRest(store: LedgerStore): void {
  writeRequest(store, { ...readRequest(store), wanted: true });
}

/**
 * Reçoit les dépôts lus depuis `lastDepositRead`, ou depuis le début avec `restart` (`roomRestarted`), d'un trait.
 * `reading` : ce que le relais a dit du salon. Un dépôt qui ne sera jamais lisible se passe ; un dépôt trop
 * récent arrête la lecture.
 */
export function receiveDeposits(store: LedgerStore, deposits: Deposit[], reading?: RoomReading & { restart?: boolean }): DepositsResult {
  const read: Array<{ id: number; message: DataMessage | KeyReplacedMessage }> = [];
  /** Les numéros des dépôts passés. */
  const skipped = new Set<number>();
  let tooRecent: number | undefined;
  let keyReplaced = needsNewInvitation(store);
  for (const { id, message, refused } of keyReplaced ? [] : [...deposits].sort((a, b) => a.id - b.id)) {
    try {
      if (refused) throw refused;
      const last = isKeyReplacedMessage(message);
      if (last) checkSyncFormat(message);
      else checkDataMessage(message);
      const lu = message as DataMessage | KeyReplacedMessage;
      checkSameDataset(store, lu);
      keyReplaced = last;
      // Les siens, retrouvés dans un salon rejoint par une autre adresse, ne lui apprennent rien.
      if (last || lu.site !== store.siteId) read.push({ id, message: lu });
      if (last) break;
    } catch (err) {
      if (!(err instanceof FormatRefused)) throw err;
      if (err.reason === 'recent') {
        tooRecent = id;
        break;
      }
      skipped.add(id);
    }
  }
  const bundles = read.flatMap(({ id, message }) => (message.type === 'lignes' ? [{ id, message }] : []));
  const result: DepositsResult = { bundles: 0, applied: 0, conflicts: [], heard: [], asking: [], keyReplaced, skipped: 0, tooRecent: tooRecent !== undefined };
  return store.toutOuRien(() => {
    if (reading) enterRoom(store, reading.room);
    if (reading?.restart) forgetRoom(store);
    const cursor = lastDepositRead(store);
    const asked = readRequest(store).knowledge;
    // Un paquet que les autres rendent applicable s'applique, quel que soit leur ordre.
    let waiting = bundles;
    for (let before = -1; waiting.length !== before; ) {
      before = waiting.length;
      waiting = waiting.filter(({ id, message: b }) => {
        if (!bundleCovered(store, b)) return true;
        let r: ReceiveResult;
        try {
          r = applyBundle(store, b, asked);
        } catch {
          // Une ligne que le fichier refuse : elle le sera toujours, et rien du paquet n'est écrit.
          skipped.add(id);
          return false;
        }
        if (asked && knowledgeCovers(asked, b.base)) {
          const { missing: _repondu, ...rest } = readRequest(store);
          writeRequest(store, rest);
        }
        result.applied += r.applied;
        result.conflicts.push(...r.conflicts);
        return false;
      });
    }
    const known = store.getKnowledge();
    const understood = read.filter((d) => !skipped.has(d.id));
    for (const { message: m } of understood) {
      if (m.type === 'demande') {
        store.notePeer(m.site, m.knowledge, m.name);
        const name = m.name || store.listPeers().find((p) => p.site === m.site)?.name;
        result.asking.push({ site: m.site, ...(name ? { name } : {}) });
      }
      result.heard.push({ site: m.site, ...clockOf(store, m) });
    }
    result.bundles = bundles.filter((d) => !skipped.has(d.id)).length;
    result.skipped = skipped.size;

    /** Le plus grand numéro que le relais a effacé. */
    const erased = reading ? (reading.oldest ?? reading.latest + 1) - 1 : 0;
    const request = readRequest(store);
    const { id, knowledge: _asked, at, ...need } = request;
    const followed = id !== undefined && [...read.map((d) => d.id), ...skipped].some((d) => d > id);
    // Ce qui a disparu sans être lu, ou ne se lit pas, pouvait porter n'importe quoi.
    if (erased > cursor || skipped.size) need.wanted = true;
    // Qui arrive et a lu tout ce qui a jamais été déposé ici, dont un état entier, n'attend plus rien (#31).
    else if (need.arrival && !erased && !waiting.length && tooRecent === undefined && bundles.some((d) => !Object.keys(d.message.base).length)) need.wanted = false;
    // Ce qui attend et porte du nouveau manque ; ce qui n'en porte pas n'est pas un manque.
    for (const { message: b } of waiting) if (!knowledgeCovers(known, b.knowledge)) need.missing = knowledgeUnion(need.missing ?? {}, b.knowledge);
    // Une demande effacée est à refaire. Le silence se compte toujours depuis la première, si elle attendait
    // encore (#742) ; sinon, depuis que quelque chose manque à nouveau : ici, ou au prochain dépôt de la demande.
    const gone = id !== undefined && id <= erased;
    if (followed) writeRequest(store, need);
    else if (gone) writeRequest(store, { ...need, ...(at !== undefined ? { at } : {}) });
    else writeRequest(store, { ...request, ...need, ...(id !== undefined ? { at: at ?? store.now() } : {}) });

    const requests = [...readJson<ToAnswer[]>(store, CLE_RELAIS_A_REPONDRE, []), ...read.flatMap(({ id, message: m }) => (m.type === 'demande' ? [{ id, site: m.site, knowledge: m.knowledge }] : []))];
    const answered = (r: ToAnswer) => bundles.some((d) => d.id > r.id && !skipped.has(d.id) && d.message.site !== r.site && knowledgeCovers(r.knowledge, d.message.base) && knowledgeCovers(d.message.knowledge, known));
    writeToAnswer(store, requests.filter((r) => !answered(r)));
    const lastRead = Math.max(cursor, ...read.map((d) => d.id), ...skipped);
    // Après une lecture complète, le curseur compte aussi ses propres dépôts, que le relais ne lui rend pas.
    noteReading(store, tooRecent !== undefined ? tooRecent - 1 : reading && !keyReplaced ? reading.latest : lastRead, reading);
    const key = datasetKey(store);
    if (keyReplaced && key) noteKeyReplaced(store, key);
    return result;
  });
}

/** Un dépôt à faire. */
export interface DepositToMake {
  message: DataMessage;
  /** À appeler une fois le dépôt accepté, avec le numéro qu'il a reçu : sans cela, il reste à faire. */
  accepted(id: number): void;
}

/** La demande est-elle à déposer ? */
const requestDue = (request: PendingRequest) => !!request.arrival || (restNeeded(request) && request.id === undefined);

/**
 * Ce que l'instance a à déposer dans ce salon d'après ce qu'elle en retient, sans rien y lire ni rien changer :
 * les lignes de ses changements, et si une demande part. La lecture qui précède tout dépôt peut encore y changer
 * quelque chose. Rien dans le salon d'une clé remplacée.
 */
export function depositsDue(store: LedgerStore, room: string): { rows: number; request: boolean } {
  if (needsNewInvitation(store)) return { rows: 0, request: false };
  return { rows: store.rowsNewerThan(JSON.parse(roomDeposited(store, room) ?? '{}') as Knowledge).length, request: requestDue(roomRequest(store, room)) };
}

/**
 * Le prochain dépôt à faire, s'il en reste : d'abord les changements que les dépôts ordinaires n'ont pas
 * encore portés, puis la demande, puis les réponses aux demandes des autres. Rien dans le salon d'une clé remplacée.
 */
export function nextDeposit(store: LedgerStore, name?: string): DepositToMake | undefined {
  if (needsNewInvitation(store)) return undefined;
  const toAnswer = readJson<ToAnswer[]>(store, CLE_RELAIS_A_REPONDRE, []);
  /** Ce que nous déposons après une demande y répond en entier dès qu'elle en couvre la base : c'est tout ce que nous savons. */
  const answer = (bundle: StateBundle) => writeToAnswer(store, toAnswer.filter((r) => !knowledgeCovers(r.knowledge, bundle.base)));

  const ordinary = exportBundle(store, readJson<Knowledge>(store, CLE_RELAIS_DEPOSE, {}), name);
  if (ordinary.rows.length)
    return {
      message: ordinary,
      accepted: () =>
        store.toutOuRien(() => {
          store.setLocal(CLE_RELAIS_DEPOSE, JSON.stringify(ordinary.knowledge));
          answer(ordinary);
        }),
    };

  const request = readRequest(store);
  if (requestDue(request)) {
    const message = exportRequest(store, name);
    const accepted = (id: number) => {
      const { arrival: _arrivee, ...reste } = readRequest(store);
      writeRequest(store, { ...reste, id, knowledge: message.knowledge, at: request.at ?? store.now() });
    };
    return { message, accepted };
  }

  const first = toAnswer[0];
  if (!first) return undefined;
  const reply = exportBundle(store, first.knowledge, name);
  return { message: reply, accepted: () => answer(reply) };
}
