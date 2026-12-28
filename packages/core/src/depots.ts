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
 * D'un assistant (#924, `assistants.ts`), un `lignes` ne porte que ce qu'il a écrit. Il ne répond donc à la place de personne, et n'éteint
 * pas une demande, sauf quand l'instance est le seul appareil du groupe. Ce qu'il suppose connu et qui manque se demande une fois. Un
 * appareil dépose aussi ce que le salon n'a pas encore de la copie d'avant (`copie.ts`), et la donne entière à qui demande.
 *
 * Un `cle_remplacee` ferme le salon (#742) : ce qui le précède s'applique, rien de ce qui le suit, et
 * l'instance n'y lit ni n'y dépose plus rien, jusqu'à une nouvelle invitation.
 *
 * Un dépôt ne compte que si son auteur est du groupe (#932, `membres.ts`). Les dépôts lus ensemble se jugent
 * ensemble : la liste que porte l'un fait lire ce qu'un nouveau venu a déposé avant ou après lui. Celui d'un auteur
 * inconnu se passe, à part des illisibles : l'instance demande ce qu'il portait la première fois qu'elle le voit, puis
 * quand elle le connaît, et pas entre les deux : il ne ferait que répondre, sans être lu, à chaque demande.
 *
 * Tout ce qui reste à faire se garde à côté du fichier : interrompue, l'instance reprend à la
 * synchronisation suivante.
 */
import { LIEU } from '#lieu';
import { askForWaiting, assistantAuthor, coveredTogether, knowledgeOf, noteWaiting, rowsToSend, teaches, waitingField } from './assistants.js';
import { requireGroup } from './avant-groupe.js';
import { bearsCopy, copyDue, copyToSend, noteRoomCopy, Reception } from './copie.js';
import { datasetKey, keyFingerprint, needsNewInvitation, noteKeyReplaced, openEnvelope, openSigned } from './enveloppe.js';
import { clockOwners, enteredByPasskey, enteredThrough, entre, estRadie, isTrustedDevice, KIND_ASSISTANT, learnMembers, memberList, membersDue, mergeMemberLists, notePassedAuthors, noteRoomMembers, noteSeen, onlyDevice, trust, type MemberList, type PassedAuthor, type SignedMessage } from './membres.js';
import { followAnnouncement, groupStanding, judgeAnnouncement, nomOuLLM, noteStanding, quittedRooms, relayOfRoom, renewKey, type Announcement, type AnnouncementOutcome, type GroupStanding, type QuittedRoom } from './radier.js';
import { RELAY_RETENTION_DAYS } from './relais-choisi.js';
import { enterRoom, forgetRoom, noteReading, roomCopies, roomDeposited, roomMembers, roomRequest, type RoomReading } from './salons.js';
import { CLE_RELAIS_A_REPONDRE, CLE_RELAIS_COPIES, CLE_RELAIS_DEPOSE, CLE_RELAIS_MEMBRES, CLE_RELAIS_RETIRE } from './sauvegarde.js';
import { FormatRefused, knowledgeCovers, knowledgeUnion, REFUSAL_MESSAGES, type Conflict, type Knowledge, type LedgerStore } from './store.js';
import { answersRequest, applyBundle, bundleCovered, checkDataMessage, checkSameDataset, checkSyncFormat, clockOf, exportBundle, exportRequest, isKeyReplacedMessage, JOUR_MS, readRequest, restNeeded, writeRequest, type AssistantsField, type ClockAhead, type DataMessage, type KeyReplacedMessage, type PendingRequest, type StateBundle } from './sync.js';

/** Un dépôt lu : son numéro, et ce que porte son enveloppe, ou pourquoi elle ne s'ouvre pas. */
export interface Deposit {
  id: number;
  /** Le message que son auteur a signé, à juger avec les autres (#932). */
  signed?: SignedMessage;
  refused?: FormatRefused;
}

/** Ouvre les enveloppes de dépôts, sans rien écrire. Refuse hors d'un groupe. */
export async function openDeposits(store: LedgerStore, records: Array<{ id: number; envelope: unknown }>): Promise<Deposit[]> {
  requireGroup(store);
  const deposits: Deposit[] = [];
  for (const { id, envelope } of records) {
    try {
      deposits.push({ id, ...(await openEnvelope(store, envelope)) });
    } catch (err) {
      if (!(err instanceof FormatRefused) || err.reason === 'sans-cle') throw err;
      deposits.push({ id, refused: err });
    }
  }
  return deposits;
}

/** Ouvre des dépôts d'un salon quitté, avec sa clé (#923). */
export async function openQuittedDeposits(key: string, records: Array<{ id: number; envelope: unknown }>): Promise<Deposit[]> {
  return Promise.all(
    records.map(({ id, envelope }) =>
      openSigned(key, envelope).then(
        (signed) => ({ id, signed }),
        (err: unknown) => {
          if (err instanceof FormatRefused) return { id, refused: err };
          throw err;
        },
      ),
    ),
  );
}

export interface DepositsResult extends AssistantsField {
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
  /** Combien de dépôts d'un auteur inconnu ont été passés, à part des illisibles ; absent s'il n'y en a pas (#932). */
  unknownAuthors?: number;
  /** Ce qui tient l'instance hors du groupe, si une annonce vient de le lui apprendre ou le lui avait appris (#923). */
  standing?: GroupStanding;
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

/** Ce qu'une lecture retient des dépôts, avant d'en rien écrire. */
export interface Sorted {
  read: Array<{ id: number; message: DataMessage | KeyReplacedMessage; by?: string }>;
  /** Les numéros des dépôts illisibles, passés. */
  skipped: Set<number>;
  /** Les auteurs inconnus des dépôts passés, et combien il y en a. */
  unknown: PassedAuthor[];
  /** Le plus grand numéro lu ou passé. */
  last: number;
  /** Les listes de membres que portent les dépôts lus. */
  lists: MemberList[];
  tooRecent?: number;
  keyReplaced: boolean;
  /** L'annonce d'un membre du groupe qui a arrêté la lecture. */
  announcement?: Announcement;
}

/** Comment se juge un salon quitté (#923) : d'après la liste d'avant, sans rien croire de celles que portent les radiés depuis ; rien n'y arrête la lecture, hors l'annonce. */
interface Quitted {
  list: MemberList;
  kid: string;
  removed: ReadonlySet<string>;
}

/** Le message d'un dépôt que cette instance sait lire, de son jeu ; refuse (`FormatRefused`) tout autre. */
export function checkDeposit(store: LedgerStore, message: unknown): DataMessage | KeyReplacedMessage {
  if (isKeyReplacedMessage(message)) checkSyncFormat(message);
  else checkDataMessage(message);
  const lu = message as DataMessage | KeyReplacedMessage;
  checkSameDataset(store, lu);
  return lu;
}

/**
 * Trie des dépôts, dans l'ordre. Un dépôt trop récent, ou l'annonce d'une clé remplacée, arrête la lecture : rien
 * de ce qui le suit ne compte. Chaque liste lue peut faire connaître l'auteur d'un autre dépôt : le tri
 * recommence jusqu'à ce que plus rien ne change. Un auteur que l'un d'eux dit radié n'aura rien appris à personne. L'annonce n'arrête la lecture
 * que si elle est d'un `appareil` (#923).
 */
function sortDeposits(store: LedgerStore, deposits: Deposit[], quitted?: Quitted): Sorted {
  const known = quitted?.list ?? memberList(store)!;
  const kid = quitted?.kid ?? keyFingerprint(datasetKey(store)!);
  const inOrder = [...deposits].sort((a, b) => a.id - b.id);
  /** Ce qui arrête la lecture, une fois trouvé, et les dépôts d'auteurs radiés entre-temps : ils ne font que croître. */
  let end: { id: number; announcement?: Announcement } | undefined;
  const silenced = new Set<number>();
  /** Les passkeys que l'un de ces dépôts dit radiées : qui n'a que leur preuve n'est plus connu, dans quelque ordre qu'on les lise (#944). */
  const revoked = new Set<string>();
  for (;;) {
    const before = inOrder.filter((d) => !end || d.id < end.id);
    const sorted: Sorted = { read: [], skipped: new Set(), unknown: [], last: end?.announcement ? end.id : 0, lists: [], ...(end && !end.announcement ? { tooRecent: end.id } : {}), keyReplaced: !!end?.announcement, ...(end?.announcement ? { announcement: end.announcement } : {}) };
    let members = known;
    let again = false;
    let left = before;
    const through = new Set<string>();
    for (let count = -1; left.length !== count && !again; ) {
      count = left.length;
      sorted.unknown = [];
      left = left.filter((d) => {
        if (again) return true;
        try {
          if (d.refused) throw d.refused;
          const signed = d.signed!;
          const a = judgeAnnouncement(members, store.datasetId, kid, signed);
          if (a === 'invalid') throw new FormatRefused('abime', REFUSAL_MESSAGES.abime);
          if (a === 'unknown') {
            if (estRadie(members, signed.by)) return false;
            sorted.unknown.push({ by: signed.by });
            return true;
          }
          if (a) {
            end = { id: d.id, announcement: a };
            again = true;
            return true;
          }
          const t = silenced.has(d.id) ? ({ status: 'removed' } as const) : trust(members, signed, revoked);
          if (t.status === 'damaged') throw new FormatRefused('abime', REFUSAL_MESSAGES.abime);
          if (t.status === 'removed') return false;
          if (t.status === 'unknown') {
            sorted.unknown.push({ by: signed.by, ...(t.site !== undefined ? { site: t.site } : {}) });
            return true;
          }
          const lu = checkDeposit(store, t.message);
          if (t.through !== undefined) through.add(t.through);
          // Seule une annonce jugée ci-dessus arrête la lecture (#923).
          if (lu.type === 'cle_remplacee') throw new FormatRefused('abime', REFUSAL_MESSAGES.abime);
          if (t.members) {
            if (!quitted?.removed.has(signed.by)) members = mergeMemberLists(members, t.members);
            sorted.lists.push(t.members);
          }
          sorted.read.push({ id: d.id, message: lu, by: signed.by });
        } catch (err) {
          if (!(err instanceof FormatRefused)) throw err;
          if (err.reason === 'recent' && !quitted) {
            end = { id: d.id };
            again = true;
            return true;
          }
          sorted.skipped.add(d.id);
        }
        return false;
      });
    }
    if (!again && !quitted) {
      for (const d of sorted.read) {
        if (members.removed.some((r) => r.id === d.by)) {
          silenced.add(d.id);
          again = true;
        }
      }
    }
    if (!again && !quitted)
      for (const p of through)
        if (estRadie(members, p)) {
          revoked.add(p);
          again = true;
        }
    if (again) continue;
    if (end?.announcement) sorted.read.push({ id: end.id, message: end.announcement.message });
    sorted.read = sorted.read.sort((a, b) => a.id - b.id);
    sorted.last = Math.max(sorted.last, ...before.map((d) => d.id));
    return sorted;
  }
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

/** Ce qui se dit quand une demande attend depuis plus longtemps que la durée de garde. */
export const UNANSWERED_REQUEST_TEXT = `Aucun autre appareil n’a répondu depuis ${RELAY_RETENTION_DAYS} jours. Si les autres se synchronisent encore, demandez-leur une nouvelle invitation.`;

/** Une demande attend-elle depuis plus longtemps que la durée de garde du relais (#742) ? */
export function requestUnanswered(store: LedgerStore): boolean {
  const { at } = readRequest(store);
  // Le seul appareil d'un groupe n'attend rien d'un autre (#924).
  return at !== undefined && !onlyDevice(store) && store.now() - at > RELAY_RETENTION_DAYS * JOUR_MS && awaitingRest(store);
}

/** Fait demander ce qui manque à la synchronisation. */
export function requestRest(store: LedgerStore): void {
  writeRequest(store, { ...readRequest(store), wanted: true });
}

/**
 * Applique ces paquets, dans l'ordre que leur contenu permet : celui que les autres rendent applicable s'applique, quel que soit le leur, et ceux
 * d'assistants qui ne le deviennent qu'ensemble s'appliquent ensemble (#924). Rend ceux qui attendent. `refused` : une ligne que le fichier
 * refuse, et qui le sera toujours ; rien du paquet n'est écrit.
 */
function applyInOrder<T extends { id: number; message: StateBundle }>(store: LedgerStore, bundles: T[], apply: (d: T, covered: boolean) => void, refused: (d: T) => void): T[] {
  let waiting = bundles;
  for (;;) {
    for (let before = -1; waiting.length !== before; ) {
      before = waiting.length;
      waiting = waiting.filter((d) => {
        if (!bundleCovered(store, d.message)) return true;
        try {
          apply(d, false);
        } catch {
          refused(d);
        }
        return false;
      });
    }
    let lot = coveredTogether(store, waiting);
    if (!lot.length) return waiting;
    waiting = waiting.filter((d) => !lot.includes(d));
    // L'un peut désigner une ligne qu'un autre apporte : il passe après lui.
    for (let before = -1; lot.length !== before; ) {
      before = lot.length;
      lot = lot.filter((d) => {
        try {
          apply(d, true);
          return false;
        } catch {
          return true;
        }
      });
    }
    lot.forEach(refused);
  }
}

/** Ce que l'instance retient de ce qu'un assistant suppose connu, quand elle n'en a pas tout. */
function waitForAssistants(store: LedgerStore, waiting: ReadonlyArray<{ message: StateBundle }>): void {
  for (const { message } of waiting) {
    const a = assistantAuthor(store, message);
    if (a) noteWaiting(store, a, message);
  }
}

/**
 * Reçoit les dépôts lus depuis `lastDepositRead`, ou depuis le début avec `restart` (`roomRestarted`), d'un trait.
 * `reading` : ce que le relais a dit du salon. Un dépôt qui ne sera jamais lisible se passe ; un dépôt trop
 * récent arrête la lecture. Refuse hors d'un groupe.
 */
export function receiveDeposits(store: LedgerStore, deposits: Deposit[], reading?: RoomReading & { restart?: boolean }): DepositsResult {
  requireGroup(store);
  return receiveSorted(store, sortDeposits(store, needsNewInvitation(store) ? [] : deposits), reading);
}

/** Écrit d'un trait ce que des dépôts triés apportent, et retient où en est le salon ; l'ancien salon d'un jeu d'avant le groupe se reçoit de même (`avant-groupe.ts`). */
export function receiveSorted(store: LedgerStore, sorted: Sorted, reading?: RoomReading & { restart?: boolean }): DepositsResult {
  const avant = groupStanding(store);
  const already = needsNewInvitation(store);
  const { skipped, tooRecent, lists, unknown } = sorted;
  const keyReplaced = already || sorted.keyReplaced;
  // Les siens, retrouvés dans un salon rejoint par une autre adresse, ne lui apprennent rien.
  const read = sorted.read.filter((d) => d.message.type === 'cle_remplacee' || d.message.site !== store.siteId);
  const bundles = read.flatMap(({ id, message }) => (message.type === 'lignes' ? [{ id, message }] : []));
  const result: DepositsResult = { bundles: 0, applied: 0, conflicts: [], heard: [], asking: [], keyReplaced, skipped: 0, tooRecent: tooRecent !== undefined, ...(unknown.length ? { unknownAuthors: unknown.length } : {}) };
  return store.toutOuRien(() => {
    if (reading) enterRoom(store, reading.room);
    if (reading?.restart) forgetRoom(store);
    const cursor = lastDepositRead(store);
    // La liste se lit avant les lignes, et même si elles attendent (#932).
    /** Un radié que ces listes disent tient la clé d'ici : elle change dans ce même trait (#923). */
    const compromised = lists.length > 0 && learnMembers(store, lists.reduce(mergeMemberLists));
    noteRoomMembers(store, lists);
    const asked = readRequest(store).knowledge;
    const reception = new Reception(store);
    const waiting = applyInOrder(
      store,
      bundles,
      ({ message: b }, covered) => {
        const r = applyBundle(store, b, asked, reception, covered);
        if (answersRequest(store, b, asked)) {
          const { missing: _repondu, passed: _passe, ...rest } = readRequest(store);
          writeRequest(store, rest);
        }
        result.applied += r.applied;
        result.conflicts.push(...r.conflicts);
        if (r.setAside) result.setAside = (result.setAside ?? 0) + r.setAside;
        noteRoomCopy(store, b.avant);
      },
      ({ id }) => skipped.add(id),
    );
    waitForAssistants(store, waiting);
    Object.assign(result, reception.assistants());
    const known = store.getKnowledge();
    const understood = read.filter((d) => !skipped.has(d.id));
    for (const { message: m, by } of understood) {
      noteSeen(store, by, m);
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
    // Un assistant ne répond que de ce qu'il a écrit (#924) : un appareil est encore à attendre, s'il y en a un autre que celui-ci.
    const [seul, ownerOf] = [onlyDevice(store), clockOwners(memberList(store))];
    const parUnAssistant = (site: string) => ownerOf(site)?.kind === KIND_ASSISTANT;
    const suivis = read.filter((d) => id !== undefined && d.id > id);
    const followed = id !== undefined && (suivis.some((d) => seul || !parUnAssistant(d.message.site)) || [...skipped].some((d) => d > id));
    // Tous ceux qui pouvaient répondre lisent encore cette demande : la déposer de nouveau n'apporterait rien.
    if (seul && suivis.some((d) => parUnAssistant(d.message.site))) {
      need.wanted = false;
      delete need.missing;
      delete need.passed;
    }
    // Ce qui a disparu sans être lu, ou ne se lit pas, pouvait porter n'importe quoi.
    // Ce qu'un auteur inconnu portait se demande la première fois qu'on le passe ; quand il est connu, `learnMembers` l'a fait demander.
    if (notePassedAuthors(store, unknown) || erased > cursor || skipped.size) need.wanted = true;
    // Qui arrive et a lu tout ce qui a jamais été déposé ici, dont un état entier, n'attend plus rien (#31).
    else if (need.arrival && !erased && !waiting.length && !unknown.length && tooRecent === undefined && bundles.some((d) => !Object.keys(d.message.base).length && !parUnAssistant(d.message.site))) need.wanted = false;
    // Ce qui attend et porte du nouveau manque ; ce qui n'en porte pas n'est pas un manque.
    for (const { message: b } of waiting) if (!parUnAssistant(b.site) && !knowledgeCovers(known, b.knowledge)) need.missing = knowledgeUnion(need.missing ?? {}, b.knowledge);
    const manque = askForWaiting(store);
    if (manque) need.missing = knowledgeUnion(need.missing ?? {}, manque);
    Object.assign(result, waitingField(store));
    // Dans un groupe, un membre qui dit savoir plus a pu l'avoir d'un auteur dont l'instance passait les dépôts (#932).
    if (memberList(store))
      for (const { message: m } of understood) {
        if (m.type !== 'demande') continue;
        const a = assistantAuthor(store, m);
        const dit = a ? knowledgeOf(m.knowledge, a.owns) : m.knowledge;
        if (!knowledgeCovers(known, dit)) need.missing = knowledgeUnion(need.missing ?? {}, dit);
      }
    // Une demande effacée est à refaire. Le silence se compte toujours depuis la première, si elle attendait
    // encore (#742) ; sinon, depuis que quelque chose manque à nouveau : ici, ou au prochain dépôt de la demande.
    const gone = id !== undefined && id <= erased;
    if (followed) writeRequest(store, need);
    else if (gone) writeRequest(store, { ...need, ...(at !== undefined ? { at } : {}) });
    else writeRequest(store, { ...request, ...need, ...(id !== undefined ? { at: at ?? store.now() } : {}) });

    const requests = [...readJson<ToAnswer[]>(store, CLE_RELAIS_A_REPONDRE, []), ...read.flatMap(({ id, message: m }) => (m.type === 'demande' ? [{ id, site: m.site, knowledge: m.knowledge }] : []))];
    const dit = teaches(store, known);
    const answered = (r: ToAnswer) =>
      bundles.some(
        (d) =>
          d.id > r.id && !skipped.has(d.id) && d.message.site !== r.site && !parUnAssistant(d.message.site) && knowledgeCovers(r.knowledge, d.message.base) && knowledgeCovers(d.message.knowledge, dit) &&
          (parUnAssistant(r.site) || bearsCopy(store, d.message.avant)),
      );
    writeToAnswer(store, requests.filter((r) => !answered(r)));
    const lastRead = Math.max(cursor, sorted.last);
    // Après une lecture complète, le curseur compte aussi ses propres dépôts, que le relais ne lui rend pas.
    noteReading(store, tooRecent !== undefined ? tooRecent - 1 : reading && !keyReplaced ? reading.latest : lastRead, reading);
    const key = datasetKey(store);
    if (sorted.announcement) {
      followAnnouncement(store, sorted.announcement, { room: reading?.room ?? '' });
      result.keyReplaced = needsNewInvitation(store);
    } else if (keyReplaced && key) noteKeyReplaced(store, key);
    else if (compromised && isTrustedDevice(store)) renewKey(store, undefined, reading && relayOfRoom(store, reading.room));
    const standing = groupStanding(store) ?? avant;
    // Une liste vient de lui apprendre qu'elle est radiée.
    if (standing?.status === 'removed' && !result.keyReplaced) {
      noteStanding(store, standing);
      result.keyReplaced = true;
    }
    if (result.keyReplaced && standing) result.standing = standing;
    return result;
  });
}

/** Ce qu'a donné la lecture d'un salon quitté. */
export interface QuittedResult extends DepositsResult {
  /** Ce que l'annonce d'un autre, trouvée là, a fait. */
  outcome?: AnnouncementOutcome;
  /** Ceux qu'un radié avait fait entrer et que l'instance ne connaissait pas, par leurs noms : ils sont à approuver de nouveau. */
  toApproveAgain: string[];
}

/**
 * Reçoit ce qui attendait dans un salon quitté, une dernière fois avant de le couper (#923) : les lignes, celles du radié comprises, mais aucune liste. Rien de ce
 * qu'on y trouve n'empêche de couper : ce qui ne se lit pas se passe, et ce que cela pouvait porter se demande. Une annonce, déjà là, se suit.
 */
export function receiveQuittedDeposits(store: LedgerStore, room: QuittedRoom, deposits: Deposit[], oldest: number): QuittedResult {
  const tenue = memberList(store)!;
  const removed = new Set(tenue.removed.filter((r) => entre(room.list, r.id)).map((r) => r.id));
  const { read: lus, skipped, unknown, lists, announcement } = sortDeposits(store, deposits, { list: room.list, kid: keyFingerprint(room.key), removed });
  const read = lus.flatMap(({ message }) => (message.type !== 'cle_remplacee' && message.site !== store.siteId ? [message] : []));
  const result: QuittedResult = { bundles: 0, applied: 0, conflicts: [], heard: [], asking: [], keyReplaced: false, skipped: skipped.size, tooRecent: false, ...(unknown.length ? { unknownAuthors: unknown.length } : {}), toApproveAgain: [] };
  return store.toutOuRien(() => {
    const bundles = lus.flatMap(({ id, message }) => (message.type === 'lignes' && message.site !== store.siteId ? [{ id, message }] : []));
    const reception = new Reception(store);
    const refuses = new Set<number>();
    const waiting = applyInOrder(
      store,
      bundles,
      ({ message: b }, covered) => {
        const r = applyBundle(store, b, undefined, reception, covered);
        result.applied += r.applied;
        result.conflicts.push(...r.conflicts);
        if (r.setAside) result.setAside = (result.setAside ?? 0) + r.setAside;
      },
      ({ id }) => {
        refuses.add(id);
        result.skipped++;
      },
    );
    waitForAssistants(store, waiting);
    Object.assign(result, reception.assistants());
    result.bundles = bundles.length;
    for (const m of read) result.heard.push({ site: m.site, ...clockOf(store, m) });
    if (!room.past) for (const { id, by, message } of lus) if (!refuses.has(id)) noteSeen(store, by, message);
    const request = readRequest(store);
    let { missing } = request;
    const known = store.getKnowledge();
    for (const { message: b } of waiting) if (!assistantAuthor(store, b) && !knowledgeCovers(known, b.knowledge)) missing = knowledgeUnion(missing ?? {}, b.knowledge);
    const manque = askForWaiting(store);
    if (manque) missing = knowledgeUnion(missing ?? {}, manque);
    Object.assign(result, waitingField(store));
    const wanted = result.skipped > 0 || oldest - 1 > room.after;
    if (missing !== request.missing || (wanted && !request.wanted)) {
      const { id: _id, knowledge: _knowledge, ...need } = request;
      writeRequest(store, { ...need, wanted: need.wanted || wanted, ...(missing ? { missing } : {}) });
    }
    const vues = lists.reduce(mergeMemberLists, room.list);
    const radies = new Set(tenue.removed.map((r) => r.id));
    // Une passkey encore entrée l'a fait entrer pendant que la clé changeait : l'annonce le portera (#944).
    const entresParPasskey = room.past ? [] : vues.members.filter((m) => enteredByPasskey(tenue, store.datasetId, m.id, m));
    if (entresParPasskey.length) learnMembers(store, { members: entresParPasskey, removed: [] });
    result.toApproveAgain = vues.members
      .filter((m) => !entre(tenue, m.id) && !entresParPasskey.includes(m) && !radies.has(m.id) && enteredThrough(vues, m.id, radies, (id) => entre(tenue, id) !== undefined))
      .map(nomOuLLM);
    if (announcement) result.outcome = followAnnouncement(store, announcement, room);
    const standing = groupStanding(store);
    if (standing) Object.assign(result, { standing, keyReplaced: needsNewInvitation(store) });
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
 * les lignes de ses changements, si une demande part et, dans un groupe, si un changement de la liste des membres part
 * (#932), ce que le salon n'a pas de la copie d'avant (#924), et combien d'anciens salons restent à couper (#923). La lecture qui précède tout dépôt peut encore y changer
 * quelque chose. Rien dans le salon d'une clé remplacée. `name` : le nom que `nextDeposit` recevrait.
 */
export function depositsDue(store: LedgerStore, room: string, name?: string): { rows: number; request: boolean; members?: true; copies?: true; cuts?: number } {
  if (needsNewInvitation(store)) return { rows: 0, request: false };
  const cuts = groupStanding(store) ? 0 : quittedRooms(store).length;
  return { rows: rowsToSend(store, JSON.parse(roomDeposited(store, room) ?? '{}') as Knowledge).rows.length, request: requestDue(roomRequest(store, room)), ...(membersDue(store, roomMembers(store, room), name) ? { members: true } : {}), ...(copyDue(store, roomCopies(store, room)).length ? { copies: true } : {}), ...(cuts ? { cuts } : {}) };
}

/**
 * Le prochain dépôt à faire, s'il en reste : d'abord les changements, des lignes, de la liste des membres ou de la copie d'avant, que les
 * dépôts ordinaires n'ont pas encore portés, puis la demande, puis les réponses aux demandes des autres. Rien dans le salon d'une clé remplacée. Refuse hors d'un groupe.
 */
export function nextDeposit(store: LedgerStore, name?: string): DepositToMake | undefined {
  requireGroup(store);
  if (needsNewInvitation(store)) return undefined;
  const toAnswer = readJson<ToAnswer[]>(store, CLE_RELAIS_A_REPONDRE, []);
  const unAssistant = ({ site }: ToAnswer) => clockOwners(memberList(store))(site)?.kind === KIND_ASSISTANT;
  /** Ce que nous déposons après une demande y répond en entier dès qu'elle en couvre la base : c'est tout ce que nous savons. À un appareil, il faut aussi toute la copie. */
  const answer = (bundle: StateBundle) => writeToAnswer(store, toAnswer.filter((r) => !knowledgeCovers(r.knowledge, teaches(store, bundle.base)) || (!unAssistant(r) && !bearsCopy(store, bundle.avant))));

  const due = copyDue(store, store.getLocal(CLE_RELAIS_COPIES));
  const ordinary = exportBundle(store, readJson<Knowledge>(store, CLE_RELAIS_DEPOSE, {}), name, toAnswer.some((r) => !unAssistant(r)) ? copyToSend(store) : due);
  if (ordinary.rows.length || due.length || membersDue(store, store.getLocal(CLE_RELAIS_MEMBRES), name))
    return {
      message: ordinary,
      accepted: () =>
        store.toutOuRien(() => {
          store.setLocal(CLE_RELAIS_DEPOSE, JSON.stringify(ordinary.knowledge));
          noteRoomMembers(store, ordinary.appareils ? [ordinary.appareils] : []);
          noteRoomCopy(store, ordinary.avant);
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
  const reply = exportBundle(store, first.knowledge, name, unAssistant(first) ? [] : undefined);
  return {
    message: reply,
    accepted: () =>
      store.toutOuRien(() => {
        noteRoomCopy(store, reply.avant);
        answer(reply);
      }),
  };
}
