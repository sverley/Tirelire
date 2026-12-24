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
 * - Elle répond à la demande d'une autre par ce qui dépasse ce que celle-ci sait, même si ce n'est rien,
 *   sauf si un dépôt postérieur y répond déjà en entier.
 *
 * Un `cle_remplacee` ferme le salon (#742) : ce qui le précède s'applique, rien de ce qui le suit, et
 * l'instance n'y lit ni n'y dépose plus rien, jusqu'à une nouvelle invitation.
 *
 * Tout ce qui reste à faire se garde à côté du fichier : interrompue, l'instance reprend à la
 * synchronisation suivante.
 */
import { datasetKey, needsNewInvitation, noteKeyReplaced } from './enveloppe.js';
import { CLE_RELAIS_A_REPONDRE, CLE_RELAIS_DEPOSE, CLE_RELAIS_RETIRE } from './sauvegarde.js';
import { knowledgeCovers, knowledgeUnion, type Conflict, type Knowledge, type LedgerStore } from './store.js';
import { applyBundle, bundleCovered, checkDataMessage, checkSameDataset, checkSyncFormat, clockOf, exportBundle, exportRequest, isKeyReplacedMessage, JOUR_MS, readRequest, restNeeded, writeRequest, type ClockAhead, type DataMessage, type KeyReplacedMessage, type StateBundle } from './sync.js';

/** Un dépôt lu : son numéro, et le message qu'il porte. */
export interface Deposit {
  id: number;
  message: unknown;
}

export interface DepositsResult {
  /** Combien de paquets de lignes ont été lus. */
  bundles: number;
  applied: number;
  /** Lignes modifiées des deux côtés : la version retenue et l'écartée. */
  conflicts: Conflict[];
  /** Les instances dont un dépôt a été lu, dans l'ordre, chacune avec son heure si elle était très en avance. */
  heard: Array<{ site: string; clockAhead?: ClockAhead }>;
  /** La clé de ce salon a été remplacée : rien n'y est plus à lire ni à déposer (#742). */
  keyReplaced: boolean;
}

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
 * La durée de garde du relais, en jours (#673). Une demande restée sans réponse plus longtemps a pu être
 * effacée, comme l'annonce d'une clé remplacée : c'est écrit ici, et nulle part ailleurs.
 */
export const RELAY_RETENTION_DAYS = 90;

/** Ce qui se dit quand une demande attend depuis plus longtemps que la durée de garde. */
export const UNANSWERED_REQUEST_TEXT = `Aucun autre appareil n’a répondu depuis ${RELAY_RETENTION_DAYS} jours. Si les autres se synchronisent encore, demandez-leur une nouvelle invitation.`;

/** Une demande attend-elle depuis plus longtemps que la durée de garde du relais (#742) ? */
export function requestUnanswered(store: LedgerStore): boolean {
  const { at } = readRequest(store);
  return at !== undefined && store.now() - at > RELAY_RETENTION_DAYS * JOUR_MS && awaitingRest(store);
}

/** Fait demander ce qui manque à la synchronisation : pour qui lit les dépôts et constate que certains ont disparu, ou ne se lisent pas (#673). */
export function requestRest(store: LedgerStore): void {
  writeRequest(store, { ...readRequest(store), wanted: true });
}

/**
 * Reçoit les dépôts lus depuis `lastDepositRead`, d'un trait : un message qu'on ne sait pas lire, ou d'un
 * autre jeu, les fait tous refuser, sans rien écrire.
 */
export function receiveDeposits(store: LedgerStore, deposits: Deposit[]): DepositsResult {
  const read: Array<{ id: number; message: DataMessage | KeyReplacedMessage }> = [];
  let keyReplaced = needsNewInvitation(store);
  for (const { id, message } of keyReplaced ? [] : [...deposits].sort((a, b) => a.id - b.id)) {
    if (isKeyReplacedMessage(message)) {
      checkSyncFormat(message);
      keyReplaced = true;
    } else checkDataMessage(message);
    checkSameDataset(store, message);
    read.push({ id, message });
    if (keyReplaced) break;
  }
  const bundles = read.flatMap(({ id, message }) => (message.type === 'lignes' ? [{ id, message }] : []));
  const result: DepositsResult = { bundles: bundles.length, applied: 0, conflicts: [], heard: [], keyReplaced };
  return store.toutOuRien(() => {
    const asked = readRequest(store).knowledge;
    // Un paquet que les autres rendent applicable s'applique, quel que soit leur ordre.
    let waiting: StateBundle[] = bundles.map((d) => d.message);
    for (let before = -1; waiting.length !== before; ) {
      before = waiting.length;
      waiting = waiting.filter((b) => {
        if (!bundleCovered(store, b)) return true;
        const r = applyBundle(store, b, asked);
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
    for (const { message: m } of read) {
      if (m.type === 'demande') store.notePeer(m.site, m.knowledge, m.name);
      result.heard.push({ site: m.site, ...clockOf(store, m) });
    }

    const request = readRequest(store);
    const { id, knowledge: _asked, at: _at, ...need } = request;
    const followed = id !== undefined && read.some((d) => d.id > id);
    // Ce qui attend et porte du nouveau manque ; ce qui n'en porte pas n'est pas un manque.
    for (const b of waiting) if (!knowledgeCovers(known, b.knowledge)) need.missing = knowledgeUnion(need.missing ?? {}, b.knowledge);
    writeRequest(store, followed ? need : { ...request, ...need });

    const requests = [...readJson<ToAnswer[]>(store, CLE_RELAIS_A_REPONDRE, []), ...read.flatMap(({ id, message: m }) => (m.type === 'demande' ? [{ id, site: m.site, knowledge: m.knowledge }] : []))];
    const answered = (r: ToAnswer) => bundles.some((d) => d.id > r.id && d.message.site !== r.site && knowledgeCovers(r.knowledge, d.message.base) && knowledgeCovers(d.message.knowledge, known));
    writeToAnswer(store, requests.filter((r) => !answered(r)));
    store.setLocal(CLE_RELAIS_RETIRE, String(read.reduce((n, d) => Math.max(n, d.id), lastDepositRead(store))));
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
  if (restNeeded(request) && request.id === undefined) {
    const message = exportRequest(store, name);
    // Sans numéro lisible, tout ce qui se lira ensuite la suit.
    return { message, accepted: (id) => writeRequest(store, { ...readRequest(store), id: Number.isFinite(id) ? id : lastDepositRead(store), knowledge: message.knowledge, at: store.now() }) };
  }

  const first = toAnswer[0];
  if (!first) return undefined;
  const reply = exportBundle(store, first.knowledge, name);
  return { message: reply, accepted: () => answer(reply) };
}
