/**
 * Radier un membre du groupe d'un jeu, ou changer la clé sans radier personne : le même geste (#923, conception #921).
 *
 * Il vaut aussitôt ici, sans réseau et d'un trait : la liste dit les radiés, la clé est neuve, l'ancienne se garde, et le salon qu'elle donnait
 * reste à **couper**. Une radiation et une clé neuve vont toujours ensemble : personne n'a pour clé du jeu une clé qu'a reçue un membre que sa liste dit radié.
 *
 * **L'annonce**, `cle_remplacee`, dit les radiés à qui tient l'ancienne clé, et porte la clé en service et la liste, fermées pour chacun de ceux qui restent. Elle est
 * la même par toutes les voies : au salon quitté, qu'elle ferme (`relais.ts`), au salon de deux membres, en direct (`entree.ts`), par texte. Elle ne vaut que d'un `appareil` du groupe, au besoin prouvé
 * de proche en proche (`trustedSignKey`). Chacun la suit sans geste (`followAnnouncement`).
 *
 * L'écriture exacte est dans `docs/synchronisation.md`.
 */
import { requireGroup } from './avant-groupe.js';
import { auHasard, chiffrerSync, dechiffrerSync, deriver, enc, fromBase64Url, TAILLE_CLE, toBase64Url } from './chiffrement.js';
import { datasetKey, isDatasetKey, isKeyReplaced, keyFingerprint, needsNewInvitation, newDatasetKey, noteKeyReplaced, noteReplacedFingerprints, openSigned, replacedKeys, roomAt, sealSigned, type Envelope } from './enveloppe.js';
import { askingIdentity, instanceIdentity, pairKey, sealingKeyFor, signatureTient, signer, type AskingIdentity } from './identite.js';
import { relayAddress } from './relais-choisi.js';
import { admissionChain, admissionOf, enteredThrough, entre, estRadie, holdsMemberList, isTrustedDevice, KIND_ASSISTANT, KIND_DEVICE, KIND_PASSKEY, memberList, memberName, membersField, mergeMemberLists, noteSeen, readMemberList, removalOf, removedAmong, replaceMembers, trustedSignKey, type Member, type MemberList, type RemovedMember, type SignedMessage } from './membres.js';
import { roomCursor, roomGeneration } from './salons.js';
import { CLE_CLES_GARDEES, CLE_IDENTITE_RADIEE, CLE_REMISES, CLE_SALONS_A_PREVENIR, CLE_SORT_DU_GROUPE } from './sauvegarde.js';
import { FormatRefused, type LedgerStore } from './store.js';
import { checkSyncFormat, keyReplacedMessage, readRequest, writeRequest, type KeyReplacedMessage } from './sync.js';
import { decoder, enTexte, KEY_HASH, quelTexte } from './texte-code.js';
import { noteKeyringOutdated } from './trousseau.js';

type Objet = Record<string, unknown>;
const estUnObjet = (v: unknown): v is Objet => !!v && typeof v === 'object' && !Array.isArray(v);
const estUnTexte = (v: unknown): v is string => typeof v === 'string' && v !== '';
const texteDe = (octets: Uint8Array) => new TextDecoder('utf-8', { fatal: true }).decode(octets);

const RIEN = 'Rien n’a changé.';
const refus = (raison: ConstructorParameters<typeof FormatRefused>[0], dit: string) => new FormatRefused(raison, `${dit} ${RIEN}`);

function lire<T>(store: Pick<LedgerStore, 'getLocal'>, cle: string): T | undefined {
  try {
    return (JSON.parse(store.getLocal(cle) ?? '') as T | null) ?? undefined;
  } catch {
    return undefined;
  }
}
const garderListe = (store: LedgerStore, cle: string, liste: readonly unknown[]) => store.setLocal(cle, liste.length ? JSON.stringify(liste) : undefined);

// ── Les clés gardées ──────────────────────────────────────────────────────────────────────────

function formerKeys(store: Pick<LedgerStore, 'getLocal'>): string[] {
  const v = lire<unknown>(store, CLE_CLES_GARDEES);
  return Array.isArray(v) ? v.filter(isDatasetKey) : [];
}

/** Garde ces clés d'avant, si l'instance est un `appareil` ; un autre n'en garde aucune. */
export function keepFormerKeys(store: LedgerStore, keys: readonly string[]): void {
  if (!isTrustedDevice(store)) return garderListe(store, CLE_CLES_GARDEES, []);
  const ici = datasetKey(store);
  garderListe(store, CLE_CLES_GARDEES, [...new Set([...formerKeys(store), ...keys])].filter((k) => k !== ici));
}

/**
 * Les clés que l'instance tient pour son jeu, celle d'aujourd'hui d'abord, puis celles d'avant, chacune avec son `kid` : de quoi ouvrir un fichier `.tirelire`
 * fermé avec l'une d'elles. Celles d'avant ne ferment ni n'ouvrent aucun échange de données.
 */
export function datasetKeys(store: Pick<LedgerStore, 'getLocal'>): Array<{ kid: string; key: string }> {
  const ici = datasetKey(store);
  return [...(ici ? [ici] : []), ...formerKeys(store)].map((key) => ({ kid: keyFingerprint(key), key }));
}

/** Les empreintes des clés que l'instance sait n'être plus en service. */
export function outdatedKeys(store: LedgerStore): string[] {
  const ici = datasetKey(store);
  const remplacees = replacedKeys(store).filter((kid) => !ici || kid !== keyFingerprint(ici));
  return [...new Set([...remplacees, ...formerKeys(store).map(keyFingerprint)])];
}

// ── Ce qui tient l'instance hors du groupe ────────────────────────────────────────────────────

/**
 * `removed` : elle a été radiée ; `waiting` : une annonce l'ignorait, et qui l'avait fait entrer lui remettra la clé ; `approve` : personne ne le fera, elle est à
 * approuver de nouveau ; `closed` : son salon est fermé, et rien n'y dit la clé neuve.
 */
export interface GroupStanding {
  status: 'removed' | 'waiting' | 'approve' | 'closed';
  /** Qui l'a radiée, ou qui l'avait fait entrer : son `id`, et son nom s'il est connu. */
  by?: string;
  name?: string;
  /** Ce qui s'en dit ; l'approbation y est la voie du retour. */
  text: string;
  /** L'autre voie, si le groupe compte une passkey : à dire là où l'on peut en demander une (#927). */
  passkeyText?: string;
}
type SortGarde = Pick<GroupStanding, 'status' | 'by' | 'name'>;

const nomDe = (list: MemberList | undefined, id: string | undefined) => (list && id !== undefined ? entre(list, id)?.name || undefined : undefined);

function texteDuSort(store: LedgerStore, { status, name }: SortGarde): string {
  const suite = 'Vos données sont toujours là ; ce qui n’a pas été déposé le sera ensuite.';
  switch (status) {
    case 'removed':
      return `Cet appareil a été radié du groupe${name ? ` par « ${name} »` : ''} : il garde ses données, mais n’envoie et ne reçoit plus rien. Pour revenir, demandez une nouvelle invitation : il s’y présentera sous une identité neuve.`;
    case 'waiting':
      return `La clé de ces données a changé, et l’appareil qui l’a changée ne connaissait pas encore celui-ci. La nouvelle clé arrivera sans rien faire, une fois ${name ? `« ${name} »` : 'l’appareil qui l’avait fait entrer'} synchronisé ; ou demandez une invitation à un autre appareil. ${suite}`;
    case 'approve':
      return `La clé de ces données a changé, et cet appareil n’est plus dans le groupe : faites-le approuver de nouveau, en demandant une invitation à un autre appareil. ${suite}`;
    case 'closed':
      return `Le salon de ces données au relais est fermé, et rien n’y dit la nouvelle clé. Demandez une invitation à un autre appareil${isTrustedDevice(store) ? ', ou invitez-le depuis celui-ci' : ''}. ${suite}`;
  }
}

/** Par une passkey du groupe, l'instance y rentre sans approbation (#944), avec ce qu'elle a écrit. */
const PAR_UNE_PASSKEY = 'Ou donnez une passkey de ce groupe : cet appareil y rentre sans approbation, et ce que vous y avez saisi vient avec lui.';

/** Ce qui tient l'instance hors du groupe dont elle garde la liste ; rien si elle en est. */
export function groupStanding(store: LedgerStore): GroupStanding | undefined {
  const list = memberList(store);
  if (!list) return undefined;
  const dit = (s: SortGarde): GroupStanding => ({ ...s, text: texteDuSort(store, s), ...(list.members.some((m) => m.kind === KIND_PASSKEY) ? { passkeyText: PAR_UNE_PASSKEY } : {}) });
  const garde = lire<SortGarde>(store, CLE_SORT_DU_GROUPE);
  const { id } = instanceIdentity(store);
  const radiation = list.removed.find((r) => r.id === id);
  if (radiation || store.getLocal(CLE_IDENTITE_RADIEE) === id) {
    if (garde?.status === 'removed') return dit(garde);
    const name = nomDe(list, radiation?.by);
    return dit({ status: 'removed', ...(radiation ? { by: radiation.by } : {}), ...(name ? { name } : {}) });
  }
  return garde && garde.status !== 'removed' && needsNewInvitation(store) ? dit(garde) : undefined;
}

/** Refuse à une instance radiée tout échange et toute invitation. */
export function refuseRemoved(store: LedgerStore): void {
  const sort = groupStanding(store);
  if (sort?.status === 'removed') throw new FormatRefused('radie', sort.text);
}

/** Retient ce qui tient l'instance hors du groupe : sa clé n'est plus en service. */
export function noteStanding(store: LedgerStore, sort: SortGarde): void {
  store.toutOuRien(() => {
    const { status, by, name } = sort;
    store.setLocal(CLE_SORT_DU_GROUPE, JSON.stringify({ status, by, name } satisfies { [k in keyof SortGarde]: SortGarde[k] | undefined }));
    if (sort.status === 'removed') store.setLocal(CLE_IDENTITE_RADIEE, instanceIdentity(store).id);
    const ici = datasetKey(store);
    if (ici) noteKeyReplaced(store, ici);
  });
}

// ── Les salons quittés, à couper ──────────────────────────────────────────────────────────────

/** Le salon d'une clé remplacée, tant qu'il n'est pas coupé. */
export interface QuittedRoom {
  key: string;
  relay: string;
  signed: true;
  /** La liste d'avant : ce qui y attend se lit d'après elle. */
  list: MemberList;
  /** Jusqu'où il était lu, et sa génération. */
  after: number;
  generation?: string;
  /** Quitté avant d'entrer dans un autre groupe : ce qu'un autre y annonce ne se suit plus. */
  past?: true;
}

/** Les salons de ce groupe qui restent à couper, le plus ancien d'abord. */
export function quittedRooms(store: LedgerStore): QuittedRoom[] {
  const v = lire<QuittedRoom[]>(store, CLE_SALONS_A_PREVENIR);
  return Array.isArray(v) ? v.filter((r) => r.signed && r.list).map((r) => ({ ...r, list: readMemberList(r.list) })) : [];
}

function changerLesSalons(store: LedgerStore, change: (r: QuittedRoom) => QuittedRoom | undefined): void {
  const v = lire<QuittedRoom[]>(store, CLE_SALONS_A_PREVENIR) ?? [];
  garderListe(store, CLE_SALONS_A_PREVENIR, v.flatMap((r) => (r.signed ? (change(r) ?? []) : r)));
}

/** Ce salon est coupé : par l'instance, ou par un autre avant elle. */
export const roomCut = (store: LedgerStore, key: string): void => changerLesSalons(store, (r) => (r.key === key ? undefined : r));

/** L'instance entre dans un autre groupe : ce qu'elle quittait reste à couper, sans plus rien y suivre. */
export const forgetQuittedGroup = (store: LedgerStore): void => changerLesSalons(store, (r) => ({ ...r, past: true }));

/** Une coupure qui n'est pas finie. */
export interface PendingCut {
  /** L'adresse du relais où est ce salon. */
  relay: string;
  /** Les radiés qui en tiennent la clé, par leurs noms ; aucun si la clé a seulement changé. */
  removed: string[];
  text: string;
}

/** Les coupures qui ne sont pas finies : à redire tant qu'elles le restent. */
export function pendingCuts(store: LedgerStore): PendingCut[] {
  const list = memberList(store);
  if (!list || !isTrustedDevice(store) || groupStanding(store)?.status === 'removed') return [];
  return quittedRooms(store).map(({ relay, list: avant }) => {
    const removed = avant.members.filter((m) => estRadie(list, m.id)).map((m) => memberName(m.name, m.kind));
    const qui = removed.map((n) => `« ${n} »`).join(', ');
    const text = removed.length
      ? `La coupure n’est pas finie : ${qui} ${removed.length > 1 ? 'peuvent' : 'peut'} encore lire ce que garde l’ancien salon au relais ${relay}, et y déposer. Elle se fera à une prochaine synchronisation.`
      : `Les autres appareils ne savent pas encore que la clé a changé : l’ancien salon au relais ${relay} reste à fermer. Cela se fera à une prochaine synchronisation.`;
    return { relay, removed, text };
  });
}

// ── Radier, changer la clé ────────────────────────────────────────────────────────────────────

/** Ce que rend un changement de clé dans un groupe. */
export interface KeyChange {
  /** Ceux qu'il a radiés. */
  removed: Array<{ id: string; name: string }>;
  /** Ce qui reste à couper, et où. */
  cuts: PendingCut[];
  /** Ce qui s'en dit. */
  text: string;
}

const SANS_RELAIS = 'Ces données n’ont pas de relais : chacun l’apprendra à son prochain échange avec un appareil qui le sait.';

function membreQuiRadie(store: LedgerStore): MemberList {
  requireGroup(store);
  refuseRemoved(store);
  const list = memberList(store)!;
  if (!isTrustedDevice(store)) throw refus('inconnu', 'Seul un appareil de confiance de ce groupe peut radier un membre ou changer la clé.');
  // Une annonce l'ignorait : elle n'est plus du groupe, et une clé d'elle seule l'en séparerait sans le dire.
  const sort = groupStanding(store);
  if (sort && sort.status !== 'closed') throw refus('cle-remplacee', sort.text);
  return list;
}

const bilan = (store: LedgerStore, removed: KeyChange['removed']): KeyChange => {
  const cuts = pendingCuts(store);
  return { removed, cuts, text: cuts.length ? cuts.map((c) => c.text).join(' ') : relayAddress(store) ? 'Plus rien n’est à couper.' : SANS_RELAIS };
};

/**
 * Ceux que ces membres ont fait entrer, de proche en proche, et qui sont encore de la liste : à montrer avant de radier. Ni ces membres eux-mêmes, ni
 * l'instance, qui ne se radie pas.
 */
export function enteredThroughMembers(store: LedgerStore, ids: readonly string[]): Member[] {
  const list = memberList(store);
  if (!list) return [];
  const [choisis, moi] = [new Set(ids), instanceIdentity(store).id];
  return list.members.filter((m) => m.id !== moi && !choisis.has(m.id) && enteredThrough(list, m.id, choisis));
}

/**
 * Radie ces membres d'un seul geste : ils sont radiés, et la clé change, aussitôt et sans rien envoyer ; `relaySync` coupe ensuite. Ne radie que ceux qu'on
 * lui donne. Refuse, sans rien changer, l'instance elle-même et un inconnu ; qui est déjà radié le reste, sans effet.
 */
export function removeMembers(store: LedgerStore, ids: readonly string[]): KeyChange {
  const list = membreQuiRadie(store);
  if (ids.includes(instanceIdentity(store).id)) throw refus('inconnu', 'Un appareil ne se radie pas lui-même : faites-le depuis un autre.');
  const radies = [...new Set(ids)].filter((id) => !estRadie(list, id)).map((id) => {
    const m = entre(list, id);
    if (!m) throw refus('inconnu', 'Ce membre n’est pas dans le groupe.');
    return m;
  });
  if (radies.length) store.toutOuRien(() => renewKey(store, mergeMemberLists(list, { members: [], removed: radies.map((m) => removalOf(store, m)) })));
  return bilan(store, radies.map(({ id, name }) => ({ id, name })));
}

/** Change la clé du groupe, sans radier personne. */
export function changeDatasetKey(store: LedgerStore): KeyChange {
  membreQuiRadie(store);
  store.toutOuRien(() => renewKey(store));
  return bilan(store, []);
}

/**
 * Tire une clé neuve, et prend cette liste avec elle ; `toutOuRien` autour. `relay` : celui du salon quitté, si l'instance ne l'a pas encore retenu ; `avant` : la liste de ceux
 * qui en tiennent la clé, si ce n'est pas celle d'ici.
 */
export function renewKey(store: LedgerStore, list = memberList(store)!, relay = relayAddress(store), avant = memberList(store)!): void {
  prendre(store, newDatasetKey(), list, relay, false, avant);
}

/** Le relais où est ce salon : l'adresse que l'instance a retenue, si c'est la sienne. */
export function relayOfRoom(store: LedgerStore, room: string): string {
  const relay = room.replace(/\/r\/[^/]*$/, '');
  const retenu = relayAddress(store);
  return retenu !== undefined && retenu.replace(/\/+$/, '') === relay ? retenu : relay;
}

/** Le salon de la clé d'ici, que l'instance quitte, reste à couper : sauf s'il n'a pas de relais, si elle sait déjà sa clé remplacée, ou si elle n'est pas un `appareil`. */
function aCouper(store: LedgerStore, relay: string | undefined, list: MemberList): void {
  const key = datasetKey(store)!;
  if (!relay || needsNewInvitation(store) || !isTrustedDevice(store) || quittedRooms(store).some((r) => r.key === key)) return;
  const { url } = roomAt(relay, key, store.siteId);
  const generation = roomGeneration(store, url);
  const salon: QuittedRoom = { key, relay, signed: true, list, after: roomCursor(store, url), ...(generation !== undefined ? { generation } : {}) };
  garderListe(store, CLE_SALONS_A_PREVENIR, [...(lire<unknown[]>(store, CLE_SALONS_A_PREVENIR) ?? []), salon]);
}

/**
 * Prend cette clé et cette liste à la place des siennes ; `toutOuRien` autour. Le salon quitté reste à couper, sauf s'il l'est déjà (`cut`, ou ce que l'instance en sait) ; la
 * clé quittée se garde ; ce qui manquait se demande au salon neuf, où tout l'état se dépose. Un assistant ne coupe rien et ne garde rien. `at` : quand l'annonce
 * qui mène à cette clé a été faite, au plus tôt : une passkey dont le trousseau a l'ancienne la suit tant que le relais garde cette annonce (#944).
 */
function prendre(store: LedgerStore, key: string, list: MemberList, relay: string | undefined, cut = false, avant = memberList(store)!, at = store.now()): void {
  const old = datasetKey(store)!;
  noteKeyringOutdated(store, old, at);
  const { wanted, missing, passed } = readRequest(store);
  if (!cut) aCouper(store, relay, avant);
  store.joinDataset(store.datasetId, key);
  writeRequest(store, { wanted: wanted || passed === true, ...(missing ? { missing } : {}) });
  noteKeyReplaced(store, old);
  store.setLocal(CLE_SORT_DU_GROUPE, undefined);
  replaceMembers(store, list);
  keepFormerKeys(store, [old]);
  if (!isTrustedDevice(store)) changerLesSalons(store, () => undefined);
}

// ── L'annonce ─────────────────────────────────────────────────────────────────────────────────

/** Ce qui se ferme pour un seul : la clé en service, et à un `appareil` celles d'avant ; à un radié, le nom de qui l'a radié. */
interface PourUn {
  key?: unknown;
  keys?: unknown;
  name?: unknown;
}

const autourDUneBoite = (kid: string, by: string, to: string) => enc.encode(`tirelire-annonce\n1\n${kid}\n${by}\n${to}`);
const autourDeLaListe = (kid: string, by: string) => enc.encode(`tirelire-annonce\n1\n${kid}\n${by}`);
const cleDeLaListe = (key: string) => deriver(fromBase64Url(key)!, 'tirelire/annonce/v1', TAILLE_CLE);

function ferme(cle: Uint8Array, autour: Uint8Array, contenu: unknown): { iv: string; blob: string } {
  const { iv, blob } = chiffrerSync(cle, autour, enc.encode(JSON.stringify(contenu)));
  return { iv: toBase64Url(iv), blob: toBase64Url(blob) };
}
function ouvre(cle: Uint8Array | undefined, autour: Uint8Array, v: unknown): Objet | undefined {
  if (!cle || !estUnObjet(v)) return undefined;
  const [iv, blob] = [fromBase64Url(v['iv']), fromBase64Url(v['blob'])];
  const clair = iv && blob && dechiffrerSync(cle, autour, { iv, blob });
  try {
    const lu: unknown = clair && JSON.parse(texteDe(clair));
    return estUnObjet(lu) ? lu : undefined;
  } catch {
    return undefined;
  }
}

/** L'annonce de la clé en service, sous l'enveloppe de cette clé-ci : celle d'un salon quitté, ou de deux membres. Seul un `appareil` du groupe la fait. */
export async function sealAnnouncement(store: LedgerStore, under: string): Promise<Envelope> {
  membreQuiRadie(store);
  if (needsNewInvitation(store)) throw new FormatRefused('cle-remplacee', groupStanding(store)?.text ?? 'La clé d’ici a été remplacée ailleurs.');
  const { id: by } = instanceIdentity(store);
  const kid = keyFingerprint(under);
  const list = membersField(store, undefined).appareils;
  const key = datasetKey(store)!;
  const keys = formerKeys(store);
  const boxes: Objet = {};
  const pour = (id: string, seal: string, contenu: PourUn) => {
    const s = sealingKeyFor(seal, kid);
    if (s) boxes[id] = { epk: s.epk, ...ferme(s.key, autourDUneBoite(kid, by, id), contenu) };
  };
  for (const m of list.members) pour(m.id, m.seal, { key, ...(m.kind === KIND_DEVICE ? { keys } : {}) });
  for (const r of list.removed) if (r.was) pour(r.id, r.was.seal, { name: nomDe(list, r.by) ?? '' });
  const message = {
    ...keyReplacedMessage(store),
    removed: list.removed.map(({ id, at, by: qui }) => ({ id, at, by: qui })),
    chain: admissionChain(list, by),
    boxes,
    ...ferme(cleDeLaListe(key), autourDeLaListe(kid, by), { appareils: list, replaced: outdatedKeys(store) }),
  };
  return sealSigned(under, { by, sign: (octets) => signer(store, octets) }, JSON.stringify(message));
}

/** Une annonce dont l'auteur est un `appareil` du groupe. */
export interface Announcement {
  by: string;
  /** Le `kid` de l'enveloppe qui la portait. */
  kid: string;
  message: KeyReplacedMessage & Objet;
}

/**
 * Ce message signé est-il une annonce, et de qui ? Rien si ce n'en est pas une ; `unknown` : son auteur ne se reconnaît pas ; `invalid` : il n'est pas un
 * `appareil`, ou elle a été changée. Un format trop récent, ou d'un autre jeu, se refuse (`FormatRefused`).
 */
export function judgeAnnouncement(list: MemberList, dataset: string, kid: string, s: SignedMessage): Announcement | 'unknown' | 'invalid' | undefined {
  // Ne lit en JSON que ce qui peut dire ce type, en clair ou par un échappement.
  if (!/cle_remplacee|\\u/.test(s.message)) return undefined;
  let message: unknown;
  try {
    message = JSON.parse(s.message);
  } catch {
    return undefined;
  }
  if (!estUnObjet(message) || message['type'] !== 'cle_remplacee') return undefined;
  const sign = trustedSignKey(list, dataset, s.by, message['chain']);
  if (!sign) return entre(list, s.by) ? 'invalid' : 'unknown';
  if (!signatureTient(sign, s.sig, s.signed)) return 'invalid';
  checkSyncFormat(message);
  if (message['dataset'] !== dataset) return 'invalid';
  return { by: s.by, kid, message: message as unknown as Announcement['message'] };
}

/** Ce qu'une annonce porte pour l'instance. */
export interface Carried {
  key: string;
  keys: string[];
  list: MemberList;
  replaced: string[];
}

/** Ce que l'instance lit d'une annonce. */
const lireAnnonce = (store: LedgerStore, a: Announcement) => readAnnouncement(askingIdentity(store, false), memberList(store), a);

/** Ce qu'un membre lit d'une annonce, l'instance ou une passkey (#944) : `removed`, il y est radié ; `ignored`, il n'y est pas ; `damaged` ; ou ce qu'elle porte. `mine` : la liste qu'il a. */
export function readAnnouncement(moi: AskingIdentity, mine: MemberList | undefined, { by, kid, message }: Announcement): { removed: SortGarde } | { ignored: RemovedMember[] } | { damaged: true } | { carried: Carried } {
  const boites = estUnObjet(message['boxes']) ? message['boxes'] : {};
  const boite = Object.hasOwn(boites, moi.id) ? boites[moi.id] : undefined;
  const contenu = estUnObjet(boite) ? ouvre(moi.received(boite['epk'], kid), autourDUneBoite(kid, by, moi.id), boite) : undefined;
  const { removed } = readMemberList({ removed: message['removed'] });
  const radiation = removed.find((r) => r.id === moi.id);
  if (radiation) {
    const name = estUnTexte(contenu?.['name']) ? contenu['name'] : nomDe(mine, radiation.by);
    return { removed: { status: 'removed', by: radiation.by, ...(name ? { name } : {}) } };
  }
  if (boite === undefined) return Array.isArray(message['removed']) && estUnObjet(message['boxes']) ? { ignored: removed } : { damaged: true };
  const key = contenu?.['key'];
  if (!isDatasetKey(key)) return { damaged: true };
  const porte = ouvre(cleDeLaListe(key), autourDeLaListe(kid, by), message);
  const list = readMemberList(porte?.['appareils']);
  if (!porte || !entre(list, moi.id)) return { damaged: true };
  const { replaced } = porte;
  const { keys } = contenu!;
  return { carried: { key, list, keys: Array.isArray(keys) ? keys.filter(isDatasetKey) : [], replaced: Array.isArray(replaced) ? replaced.filter(estUnTexte) : [] } };
}

/** Ce qu'une annonce a fait : la clé et la liste prises ; rien de neuf ; ou l'instance est désormais hors du groupe (`groupStanding`). */
export type AnnouncementOutcome = 'followed' | 'known' | 'out';

/**
 * Suit une annonce, d'un trait. `where` : le salon qu'elle ferme, celui de la clé d'ici (son adresse) ou un salon déjà quitté, avec la liste d'alors ; rien, si elle
 * vient d'ailleurs, et `relais` est alors celui dont l'instance se sert. Une clé que l'instance sait remplacée ne revient jamais, ni l'ancienne liste.
 *
 * Sous la clé neuve, la liste est celle de l'annonce. Y restent aussi les radiés connus d'ici, et ceux que l'instance avait elle-même fait entrer et que l'annonce ignorait :
 * elle leur remettra la clé. Si l'un des radiés d'ici, ou un inconnu qu'il a fait entrer, a reçu cette clé, ou si l'instance en a radié depuis qu'elle a quitté ce
 * salon et que l'annonce ne les dit pas, la clé change à son tour, dans le même trait, et cet inconnu n'est plus de la liste.
 *
 * Deux annonces qui se sont croisées laissent chacun sous la clé que l'autre a quittée : chacune dit l'autre remplacée. Un `appareil` réunit alors les deux listes sous une clé neuve.
 */
export function followAnnouncement(store: LedgerStore, a: Announcement, where?: { room: string } | QuittedRoom, relais = relayAddress(store)): AnnouncementOutcome {
  return store.toutOuRien(() => {
    const quitte = where && 'key' in where ? where : undefined;
    const ferme = where && !quitte;
    if (quitte) roomCut(store, quitte.key);
    if (!quitte?.past) noteSeen(store, a.by, a.message);
    if (quitte?.past || (quitte && a.by === instanceIdentity(store).id)) return 'known';
    const relay = where ? ('room' in where ? relayOfRoom(store, where.room) : where.relay) : relais;
    /** Le relais où est le salon de la clé d'ici : l'instance a pu en changer depuis qu'elle a quitté l'autre. */
    const relaisDIci = quitte ? (relayAddress(store) ?? relay) : relay;
    const hors = (sort: SortGarde) => {
      // Cette annonce ne ferme pas le salon de la clé d'ici, que d'autres ont pu recevoir : il sera à couper, une fois l'instance de retour.
      if (!ferme && sort.status !== 'removed') aCouper(store, relaisDIci, memberList(store)!);
      noteStanding(store, sort);
      return 'out' as const;
    };
    const lu = lireAnnonce(store, a);
    if ('removed' in lu) return hors(lu.removed);
    if ('ignored' in lu) return hors(sortDeLIgnore(store, lu.ignored));
    // Une clé tirée ici depuis vaut toujours : ce sont les autres qui n'ont rien pu lire.
    if ('damaged' in lu) return quitte ? 'known' : hors({ status: 'closed' });
    const { key, list, keys, replaced } = lu.carried;
    const ici = datasetKey(store)!;
    if (key !== ici && outdatedKeys(store).includes(keyFingerprint(key)) && replaced.includes(keyFingerprint(ici)) && isTrustedDevice(store)) return reunirSousUneCle(store, lu.carried, relaisDIci);
    if (key === ici || outdatedKeys(store).includes(keyFingerprint(key))) return ferme ? hors({ status: 'closed' }) : 'known';
    const mienne = memberList(store)!;
    const moi = instanceIdentity(store).id;
    const connus = { members: mienne.members.filter((m) => entre(list, m.id)), removed: mienne.removed, former: mienne.former ?? [] };
    const ignores = mienne.members.filter((m) => m.by === moi && m.id !== moi && !entre(list, m.id) && !estRadie(list, m.id));
    const neuve = mergeMemberLists(list, { ...connus, members: [...connus.members, ...ignores] });
    const depuis = quitte ? mienne.removed.filter((r) => !estRadie(quitte.list, r.id) && !estRadie(list, r.id)) : [];
    const ecartes = inconnusDUnRadie(list, mienne);
    const envoi = Date.parse(String(a.message.sentAt));
    prendre(store, key, neuve, relaisDIci, ferme, mienne, envoi < store.now() ? envoi : store.now());
    noteReplacedFingerprints(store, replaced);
    keepFormerKeys(store, keys);
    if (!isTrustedDevice(store)) return 'followed';
    // Radié ici, celui que l'annonce ignore attendrait la clé de cette instance : c'est elle qui lui dit qu'il l'est.
    const radiesIgnores = mienne.removed.filter((r) => r.was?.by === moi && r.id !== moi && !entre(list, r.id) && !estRadie(list, r.id));
    const remises = [...ignores, ...radiesIgnores].map((m) => m.id);
    if (relay && remises.length) garderListe(store, CLE_REMISES, [...handovers(store).filter((r) => !remises.includes(r.to)), ...remises.map((to) => ({ to, relay }))]);
    // Un radié d'ici qui tient la clé reçue a pu en changer encore : ce qu'il annonce au salon de celle-ci se lit d'après la liste qui la portait.
    if (depuis.length || ecartes.length || removedAmong(list, mienne)) renewKey(store, without(memberList(store)!, ecartes), relay, list);
    return 'followed';
  });
}

/** Ce qu'attend un entré qu'une annonce ignore : que qui l'avait fait entrer lui remette la clé, s'il n'est pas radié. */
function sortDeLIgnore(store: LedgerStore, removed: RemovedMember[]): SortGarde {
  const list = memberList(store)!;
  const { id } = instanceIdentity(store);
  const by = admissionOf(list, id)?.by;
  // Une passkey n'écrit rien : elle ne remettra pas la clé (#944).
  if (by === undefined || by === id || !entre(list, by) || entre(list, by)?.kind === KIND_PASSKEY || removed.some((r) => r.id === by)) return { status: 'approve' };
  const name = nomDe(list, by);
  return { status: 'waiting', by, ...(name ? { name } : {}) };
}

// ── Remettre la clé à un entré que l'annonce ignorait ─────────────────────────────────────────

/** À qui l'instance doit encore remettre l'annonce, où il lit la clé, ou qu'il est radié, au salon qu'ils ont à eux deux, à ce relais. */
export interface Handover {
  to: string;
  relay: string;
}
export function handovers(store: LedgerStore): Handover[] {
  const v = lire<Handover[]>(store, CLE_REMISES);
  return Array.isArray(v) ? v : [];
}
export const handoverMade = (store: LedgerStore, { to }: Handover): void => garderListe(store, CLE_REMISES, handovers(store).filter((r) => r.to !== to));

/** La clé que l'instance partage avec ce membre, encore là ou radié. */
export function keyWith(store: LedgerStore, id: string): string | undefined {
  const a = admissionOf(memberList(store) ?? readMemberList(undefined), id);
  return a && pairKey(store, { id, seal: a.seal });
}

// ── Réunir deux clés changées chacune de son côté ─────────────────────────────────────────────

/** Ce qu'une annonce reçue d'un membre, en direct, fait de sa clé et de celle d'ici ; `divergent` : aucun des deux ne connaît la clé de l'autre. */
export function meetAnnouncement(store: LedgerStore, a: Announcement, divergent: boolean): AnnouncementOutcome {
  if (!divergent) return followAnnouncement(store, a);
  return store.toutOuRien(() => {
    const lu = lireAnnonce(store, a);
    if (!('carried' in lu)) return followAnnouncement(store, a);
    noteSeen(store, a.by, a.message);
    return lu.carried.key === datasetKey(store) ? 'known' : reunirSousUneCle(store, lu.carried);
  });
}

/** Réunit la liste d'ici et celle d'une annonce sous une clé neuve ; `toutOuRien` autour. `relay` : le relais où est le salon que l'instance quitte. */
function reunirSousUneCle(store: LedgerStore, { key, keys, list, replaced }: Carried, relay?: string): 'followed' {
  renewKey(store, reunir(memberList(store)!, list), relay);
  noteReplacedFingerprints(store, [...replaced, keyFingerprint(key)]);
  keepFormerKeys(store, [...keys, key]);
  return 'followed';
}

/** Les radiés des deux listes, et les entrés de chacune, sauf ceux qu'un radié de l'autre avait fait entrer sans qu'elle les connaisse (`inconnusDUnRadie`). */
function reunir(a: MemberList, b: MemberList): MemberList {
  return mergeMemberLists(without(a, inconnusDUnRadie(a, b)), without(b, inconnusDUnRadie(b, a)));
}

/** Les entrés de `list` que `autre` ne connaît pas, et qu'a fait entrer, de proche en proche, un radié de `autre` que `list` ne sait pas radié : personne d'autre ne les a approuvés (#923, point 17). */
export function inconnusDUnRadie(list: MemberList, autre: MemberList): Member[] {
  const radies = new Set(autre.removed.filter((r) => !estRadie(list, r.id)).map((r) => r.id));
  const connu = (id: string) => entre(autre, id) !== undefined;
  return list.members.filter((m) => !connu(m.id) && !estRadie(autre, m.id) && enteredThrough(list, m.id, radies, connu));
}

/** Le nom d'un membre à approuver de nouveau, vide s'il n'en a pas ; un LLM se dit tel (#926). */
export const nomOuLLM = (m: Member): string => (m.kind === KIND_ASSISTANT ? memberName(m.name, m.kind) : m.name);

/** Cette liste, sans ces entrés ; un assistant s'y reconnaît encore (#924). */
export const without = (list: MemberList, ecartes: readonly Member[]): MemberList => ({
  ...list,
  members: list.members.filter((m) => !ecartes.some((e) => e.id === m.id)),
  ...(ecartes.some((e) => e.kind === KIND_ASSISTANT) ? { former: [...(list.former ?? []), ...ecartes.filter((e) => e.kind === KIND_ASSISTANT)] } : {}),
});

// ── Par texte ou par fichier ──────────────────────────────────────────────────────────────────

const autourDuTexte = (kid: string) => enc.encode(`tirelire-annonce-texte\n1\n${kid}`);
const cleDuTexte = (key: string) => deriver(fromBase64Url(key)!, 'tirelire/annonce-texte/v1', TAILLE_CLE);

/**
 * L'annonce de la clé en service, en texte : la même pour tous, quelle que soit celle des clés de l'instance qu'ils tiennent encore. Le radié y lit qu'il l'est. Les
 * paquets s'échangent ensuite.
 */
export async function keyAnnouncementText(store: LedgerStore): Promise<string> {
  membreQuiRadie(store);
  if (!formerKeys(store).length) throw refus('etranger', 'La clé de ces données n’a pas changé : il n’y a rien à annoncer.');
  const cle = auHasard(TAILLE_CLE);
  const envelope = await sealAnnouncement(store, toBase64Url(cle));
  const keys = datasetKeys(store).map(({ kid, key }) => {
    const { iv, blob } = chiffrerSync(cleDuTexte(key), autourDuTexte(kid), cle);
    return { kid, iv: toBase64Url(iv), blob: toBase64Url(blob) };
  });
  return enTexte(KEY_HASH, { v: 1, envelope, keys });
}

/** Ce qu'a fait une annonce lue par texte ; radiée, l'instance l'apprend par `standing`. */
export interface KeyAnnouncementResult {
  outcome: 'followed' | 'known' | 'removed';
  standing?: GroupStanding;
  /** Ceux de l'annonce qu'un radié d'ici avait fait entrer, inconnus de cette instance, par leurs noms : ils n'ont pas la clé neuve, et sont à approuver de nouveau. */
  toApproveAgain?: string[];
}

/** Lit l'annonce donnée en texte par un appareil du groupe. Refuse (`FormatRefused`), sans rien changer, celle qui n'est pas pour cette instance. */
export async function readKeyAnnouncement(store: LedgerStore, texte: string): Promise<KeyAnnouncementResult> {
  const code = decoder(KEY_HASH, texte);
  if (!code) {
    const nom = quelTexte(texte);
    throw refus('etranger', `${nom ? `Ce texte est ${nom}` : 'Ce texte ne vient pas de Tirelire'}. Collez ici, en entier, l’annonce que donne un appareil qui a la nouvelle clé.`);
  }
  const abimee = refus('abime', 'Cette annonce est incomplète ou abîmée : copiez-la de nouveau en entier.');
  const { v, envelope, keys } = (estUnObjet(code.lu) ? code.lu : {}) as Objet;
  if (typeof v === 'number' && v > 1) throw refus('recent', 'Cette annonce vient d’une version plus récente de Tirelire : mettez à jour celle-ci.');
  if (v !== 1 || !Array.isArray(keys)) throw abimee;
  if (!holdsMemberList(store)) throw refus('inconnu', PAS_POUR_ICI);
  refuseRemoved(store);
  const tenue = datasetKeys(store).flatMap(({ kid, key }) => {
    const e: unknown = keys.find((k) => estUnObjet(k) && k['kid'] === kid);
    return estUnObjet(e) ? [{ kid, key, e }] : [];
  })[0];
  if (!tenue) {
    // Un assistant ne garde pas les clés d'avant, mais les sait remplacées : une annonce qui ne porte qu'elles arrive en retard.
    const depassees = outdatedKeys(store);
    if (keys.length && keys.every((k) => estUnObjet(k) && depassees.includes(k['kid'] as string))) return { outcome: 'known' };
    throw refus('autre-cle', PAS_POUR_ICI);
  }
  const [iv, blob] = [fromBase64Url(tenue.e['iv']), fromBase64Url(tenue.e['blob'])];
  const cle = iv && blob && dechiffrerSync(cleDuTexte(tenue.key), autourDuTexte(tenue.kid), { iv, blob });
  if (cle?.length !== TAILLE_CLE) throw abimee;
  const sous = toBase64Url(cle);
  const signe = await openSigned(sous, envelope).catch((err: unknown) => {
    throw err instanceof FormatRefused && err.reason === 'abime' ? abimee : err;
  });
  const list = memberList(store)!;
  const a = judgeAnnouncement(list, store.datasetId, keyFingerprint(sous), signe);
  if (a === 'invalid' || a === undefined) throw abimee;
  if (a === 'unknown') throw refus('inconnu', 'Cette annonce ne vient pas d’un appareil de confiance de ce groupe. Demandez-la à un autre.');
  const lu = lireAnnonce(store, a);
  if ('ignored' in lu) throw refus('inconnu', PAS_POUR_ICI);
  if ('damaged' in lu) throw abimee;
  const ecartes = 'carried' in lu ? inconnusDUnRadie(lu.carried.list, list).map(nomOuLLM) : [];
  const outcome = followAnnouncement(store, a);
  if (outcome !== 'out') return { outcome, ...(outcome === 'followed' && ecartes.length && isTrustedDevice(store) ? { toApproveAgain: ecartes } : {}) };
  return { outcome: 'removed', standing: groupStanding(store)! };
}

const PAS_POUR_ICI = 'Cette annonce n’est pas pour cet appareil : il n’est pas dans le groupe qu’elle décrit. Demandez une invitation, pour le faire approuver.';
