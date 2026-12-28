/**
 * Entrer dans le groupe d'un jeu parce qu'un appareil de confiance l'approuve (#933, conception #921).
 *
 * L'**hôte** invite : son invitation (`v: 2`) porte un secret neuf, et ni la clé, ni l'empreinte de la clé, ni le salon du jeu.
 * Le **nouveau** demande à entrer (`entree`) ; les deux montrent le même nombre (`nombre.ts`) ; l'hôte approuve ou refuse le demandeur qu'il
 * a vu, et répond (`accueil` ou `refus`). L'accueil porte la clé et la liste, fermées pour ce demandeur seul. Rien n'est au
 * nouveau avant de l'avoir lu ; il prend alors tout d'un trait.
 *
 * Ici, ce que chacun retient, les messages, et les voies sans relais : le texte et le direct. Le relais est dans `relais-entree.ts`. L'état se garde à côté
 * du fichier (D58) : fermés puis rouverts, l'un et l'autre reprennent. L'écriture exacte est dans `docs/synchronisation.md`.
 */
import { LIEU } from '#lieu';
import { auHasard, chiffrer, dechiffrer, enc, fromBase64Url, TAILLE_CLE, toBase64Url } from './chiffrement.js';
import { drawGroupKey, replacedElsewhere } from './avant-groupe.js';
import { forgetQuittedGroup, groupStanding, inconnusDUnRadie, judgeAnnouncement, keepFormerKeys, keyWith, datasetKeys, meetAnnouncement, nomOuLLM, outdatedKeys, refuseRemoved, renewKey, sealAnnouncement, without } from './radier.js';
import { requestUnanswered } from './depots.js';
import { deviceName } from './echange.js';
import { datasetKey, isDatasetKey, isKeyReplaced, keyFingerprint, keyId, needsNewInvitation, noteReplacedFingerprints, openSigned, roomAt, sealSigned, type Envelope, type RelayRoom } from './enveloppe.js';
import { askingIdentity, drawAskingIdentity, estUnId, hasIdentity, idOfKeys, instanceIdentity, sealingKeyFor, signatureTient, signer, takeAskingIdentity, type AskingIdentity } from './identite.js';
import { estIdentiteDeJeu } from './ids.js';
import { relayAddress, relayAddressProblem, setRelayAddress } from './relais-choisi.js';
import { addMember, clockOwners, ecrivain, enteredByPasskey, entre, estRadie, holdsMemberList, isTrustedDevice, KIND_ASSISTANT, KIND_DEVICE, KIND_PASSKEY, learnMembers, mayAdmit, memberList, membersField, mergeMemberLists, readMemberList, refuseAssistantWithData, removedAmong, replaceMembers, startGroup, type Member, type MemberList } from './membres.js';
import { entryNumber } from './nombre.js';
import { CLE_DEMANDE_ENTREE, CLE_IDENTITE_RADIEE, CLE_INVITATION, CLE_REPONSES_A_REMETTRE, CLE_SECRET_DEMANDE, CLE_SORT_DU_GROUPE, newSiteId } from './sauvegarde.js';
import { FormatRefused, OtherDatasetRefused, REFUSAL_MESSAGES, type LedgerStore } from './store.js';
import { noteArrival, renewRequest, runSync, type SyncOptions, type SyncResult, type Transport } from './sync.js';
import { ANSWER_HASH, decoder, empreinteDe, ENTRY_HASH, enTexte, INVITATION_HASH, quelTexte, WELCOME_HASH } from './texte-code.js';

/** Version de l'invitation sans clé. */
const VERSION = 2;
/** Combien de temps vaut une invitation, à l'heure de qui invite, en millisecondes. */
export const INVITATION_LIFE_MS = 10 * 60_000;

/** La nature sous laquelle un nouveau entre : c'est qui invite qui la choisit. */
export type EntryKind = typeof KIND_DEVICE | typeof KIND_ASSISTANT;

const RIEN = 'Rien n’a changé.';
const refus = (raison: ConstructorParameters<typeof FormatRefused>[0], dit: string) => new FormatRefused(raison, `${dit} ${RIEN}`);

const PERIMEE = 'Cette invitation est périmée : elle vaut dix minutes. Refaites-en une.';
const SERVIE = 'Cette invitation a déjà servi : elle vaut pour une seule entrée. Refaites-en une.';
const AUTRE_INVITATION = 'Cette demande a été faite pour une autre invitation que celle d’ici. Donnez à l’autre appareil l’invitation en cours, ou refaites-en une.';
const PLUSIEURS = 'Deux appareils différents ont répondu à cette invitation : aucun ne s’approuve. Refaites une invitation, et ne la donnez qu’à l’appareil à faire entrer.';
const PAS_DE_CONFIANCE = 'Seul un appareil de confiance de ce groupe peut en faire entrer un autre.';

/** Ce qui se dit à qui n'a pas de réponse au bout de dix minutes. Une réponse qui viendrait se lit encore. */
export const ENTRY_UNANSWERED_TEXT = 'Personne n’a encore répondu, et l’invitation n’est plus valable. Demandez une nouvelle invitation. Vos données ne changent pas.';
/** Ce qui se dit quand le salon de l'invitation est fermé sans réponse qui vaille. */
export const ENTRY_ROOM_CLOSED_TEXT = 'Cette invitation ne mène plus à rien : le relais l’a fermée sans réponse valable. Demandez une nouvelle invitation. Vos données ne changent pas.';

type Objet = Record<string, unknown>;
const estUnObjet = (v: unknown): v is Objet => !!v && typeof v === 'object' && !Array.isArray(v);

function lire<T>(store: Pick<LedgerStore, 'getLocal'>, cle: string): T | undefined {
  try {
    return (JSON.parse(store.getLocal(cle) ?? '') as T | null) ?? undefined;
  } catch {
    return undefined;
  }
}
const garder = (store: LedgerStore, cle: string, v: unknown) => store.setLocal(cle, v === undefined ? undefined : JSON.stringify(v));

// ── L'invitation sans clé ─────────────────────────────────────────────────────────────────────

/** Ce que dit une invitation lue. */
export interface EntryInvitation {
  /** L'identité du jeu de données à rejoindre. */
  dataset: string;
  /** Le nom de l'appareil qui invite. */
  name?: string;
  /** L'adresse du relais dont le jeu se sert. */
  relay?: string;
  /** L'invitation portait une adresse de relais qui ne peut pas servir : elle est écartée, et voici pourquoi. */
  relayRefused?: string;
  /** De quoi se connecter en direct à l'appareil qui invite, tant qu'il reste ouvert. */
  offer?: string;
  /** L'`id` de l'hôte : lui seul peut répondre. */
  by: string;
  /** Le secret de cette invitation : il donne le salon de rencontre, et ferme ce qui s'y échange. Pas la clé du jeu. */
  secret: string;
}

/** Lit une invitation sans clé, sans rien changer ni envoyer ; refuse (`FormatRefused`) ce qui n'en est pas une, en disant quoi faire. */
export function readEntryInvitation(texte: string): EntryInvitation {
  const code = decoder(INVITATION_HASH, texte);
  if (!code) throw autreTexte(texte, 'l’invitation que montre l’appareil qui invite');
  const abimee = refus('abime', 'Cette invitation est incomplète ou abîmée : copiez-la de nouveau en entier, ou demandez-en une autre.');
  if (!estUnObjet(code.lu)) throw abimee;
  const { v, dataset, name, by, secret, relay, offer } = code.lu;
  if (v === 1) throw refus('ancien', 'Cette invitation vient d’une version antérieure de Tirelire : mettez à jour Tirelire sur l’appareil qui invite, puis demandez-lui une nouvelle invitation.');
  if (typeof v === 'number' && v > VERSION) throw refus('recent', `Cette invitation vient d’une version plus récente de Tirelire : ${LIEU.mettezAJour}, puis recommencez.`);
  if (v !== VERSION || !estIdentiteDeJeu(dataset) || !estUnId(by) || !isDatasetKey(secret) || (name !== undefined && typeof name !== 'string')) throw abimee;
  const relayRefused = relay === undefined ? undefined : relayAddressProblem(String(relay));
  return {
    dataset, by, secret,
    ...(name ? { name } : {}),
    ...(relayRefused ? { relayRefused } : typeof relay === 'string' ? { relay } : {}),
    ...(offer && typeof offer === 'string' ? { offer } : {}),
  };
}

/**
 * Ce qu'entrer fera ici : `key`, l'instance tient déjà ce jeu ; `join`, elle est vierge et entre dans le jeu ; `refused`, elle tient un autre
 * jeu. L'application qui peut tenir plusieurs jeux (#299) ne refuse pas : `other`, elle en tient déjà une instance, qui s'ouvre ; `waiting`, un de ses
 * jeux, encore vierge, attend déjà d'y entrer, et s'ouvre (#965) ; `beside`, elle ne le tient pas, et l'ouvre à côté.
 */
export type InvitationEffect = 'key' | 'join' | 'refused' | 'other' | 'waiting' | 'beside';

/** Le jeu où cette instance demande à entrer, sans réponse lue ni annulation, même passé les dix minutes. */
export const requestedDataset = (store: Pick<LedgerStore, 'getLocal'>): string | undefined => lire<Demande>(store, CLE_DEMANDE_ENTREE)?.dataset;

/** Ce qu'entrer dans ce jeu ferait ici. `others` : les identités des autres jeux que l'application tient ; sans lui, un fichier seul, qui ne peut rien ouvrir à côté de lui. `awaited` : ceux où ses autres jeux encore vierges demandent à entrer. */
export function datasetEffect(store: LedgerStore, dataset: string, others?: readonly string[], awaited: readonly string[] = []): InvitationEffect {
  if (dataset === store.datasetId) return 'key';
  if (others?.includes(dataset)) return 'other';
  if (awaited.includes(dataset) && !(store.isBlank() && requestedDataset(store) === dataset)) return 'waiting';
  if (store.isBlank()) return 'join';
  return others ? 'beside' : 'refused';
}

/** Le refus d'un texte qui n'est pas celui qu'on attend : il dit ce qu'il est, s'il est de Tirelire, et lequel coller. */
function autreTexte(texte: string, attendu: string): FormatRefused {
  const nom = quelTexte(texte);
  return refus('etranger', `${nom ? `Ce texte est ${nom}` : 'Ce texte ne vient pas de Tirelire'}. Collez ici, en entier, ${attendu}.`);
}

/** Un demandeur, tel que l'hôte le retient. */
interface Asking {
  id: string;
  sign: string;
  seal: string;
  site: string;
  name: string;
  /** L'empreinte de sa demande : la réponse la porte. */
  request: string;
  number: string;
  /** Elle est au salon de rencontre : la réponse y va. Sinon, elle se remet comme la demande est venue. */
  relayed?: true;
}

interface EnCours {
  secret: string;
  kind: EntryKind;
  at: number;
  until: number;
  relay?: string;
  /** L'empreinte de l'offre du direct. */
  offer?: string;
  asking?: Asking;
  /** Deux demandeurs différents : plus personne ne s'approuve. */
  several?: true;
}
type Fin = 'served' | 'expired' | 'cancelled';
/** L'invitation en cours ; et, de la dernière qui ne l'est plus, l'empreinte de son secret, oublié, et pourquoi. */
interface Invitations {
  current?: EnCours;
  past?: { kid: string; end: Fin; kind?: EntryKind };
}

const invitations = (store: LedgerStore) => lire<Invitations>(store, CLE_INVITATION) ?? {};

/** L'invitation cesse de valoir : son secret s'oublie. */
function finir(store: LedgerStore, end: Fin): void {
  const { current } = invitations(store);
  if (current) garder(store, CLE_INVITATION, { past: { kid: keyFingerprint(current.secret), end, kind: current.kind } } satisfies Invitations);
}

/** L'invitation en cours, une fois oubliée celle qui est périmée. Une heure qui recule la périme aussi : on ne saurait plus la mesurer. */
function enCours(store: LedgerStore, now = store.now()): EnCours | undefined {
  const { current } = invitations(store);
  if (current && (now >= current.until || now < current.at)) finir(store, 'expired');
  const reponses = aRemettre(store);
  const restent = reponses.filter((r) => r.accepted || (now < r.until && now >= r.until - INVITATION_LIFE_MS));
  if (restent.length < reponses.length) garder(store, CLE_REPONSES_A_REMETTRE, restent.length ? restent : undefined);
  return invitations(store).current;
}

/**
 * Refuse à qui ne peut pas inviter : le groupe ne tient pas à lui, il en a été radié, ou sa clé a été remplacée ailleurs. Devant un salon fermé sans rien dire de la clé neuve,
 * un appareil change d'abord la clé (#923) : personne d'autre ne la lui donnera.
 */
export function peutInviter(store: LedgerStore): void {
  refuseRemoved(store);
  if (groupStanding(store)?.status === 'closed' && isTrustedDevice(store)) return store.toutOuRien(() => renewKey(store));
  if (needsNewInvitation(store)) throw new FormatRefused('cle-remplacee', REFUSAL_MESSAGES['cle-remplacee']);
  if (holdsMemberList(store) && !isTrustedDevice(store)) throw refus('inconnu', PAS_DE_CONFIANCE);
}

/** Refuse à qui ne peut pas inviter ; avec `deviceLost`, à tout jeu qui n'est pas d'avant et dont la clé n'a pas été remplacée ailleurs. */
export function peutCommencerOuInviter(store: LedgerStore, deviceLost: boolean | undefined): void {
  if (!deviceLost) return peutInviter(store);
  if (!replacedElsewhere(store)) throw new Error(DEVICE_LOST_USELESS_TEXT);
}
/** Ce qui se dit quand on dit perdu un appareil dont ce jeu n'attend rien. */
export const DEVICE_LOST_USELESS_TEXT = 'Commencer sans l’appareil perdu ne vaut que pour des données reliées avant que les appareils s’approuvent, et dont un autre appareil a changé la clé. Ce n’est pas le cas de celles-ci. Rien n’a changé.';

/** Commence le groupe d'un jeu, sans rien envoyer : une clé neuve, et l'instance seule dans la liste. `closed` : l'ancien salon porte déjà l'annonce ; sinon il reste à prévenir. `deviceLost` : voir `InviteOptions`. Sans effet si elle tient une liste. */
export function beginGroup(store: LedgerStore, { name, closed = false, deviceLost }: { name?: string | undefined; closed?: boolean; deviceLost?: boolean | undefined } = {}): void {
  if (holdsMemberList(store)) return;
  peutCommencerOuInviter(store, deviceLost);
  store.toutOuRien(() => {
    const old = datasetKey(store);
    drawGroupKey(store, closed);
    startGroup(store, name);
    if (old) keepFormerKeys(store, [old]);
  });
}

export interface InviteOptions {
  /** Ce que sera qui entre. */
  kind: EntryKind;
  name?: string | undefined;
  appAddress?: string;
  /** De quoi se relier en direct. */
  offer?: string | undefined;
  /** Commencer le groupe sans joindre le relais du jeu : son ancien salon restera à prévenir. */
  withoutRelay?: boolean;
  /** L'utilisateur le dit : plus aucun appareil qui a la clé neuve de ce jeu d'avant ne peut inviter. Le groupe commence d'ici (#965). */
  deviceLost?: boolean;
}

/**
 * Invite, sans relais : en direct si `offer` est donnée, sinon par texte ou par fichier. L'invitation d'avant ne vaut plus. La
 * première commence le groupe ; si le jeu a une clé et un relais, il faut d'abord passer par lui (`beginGroupThroughRelay`), ou y renoncer (`withoutRelay`).
 */
export function inviteToGroup(store: LedgerStore, options: InviteOptions): string {
  peutCommencerOuInviter(store, options.deviceLost);
  natureValable(options.kind);
  if (!holdsMemberList(store) && datasetKey(store) && relayAddress(store) && !options.withoutRelay && !options.deviceLost)
    throw new Error(`Ce jeu a un relais : ses autres appareils y attendent peut-être. Prévenez-les d’abord par lui, ou choisissez de continuer sans relais. ${RIEN}`);
  return store.toutOuRien(() => {
    beginGroup(store, { name: options.name, deviceLost: options.deviceLost });
    return nouvelleInvitation(store, options);
  });
}

export function natureValable(kind: unknown): asserts kind is EntryKind {
  if (kind !== KIND_DEVICE && kind !== KIND_ASSISTANT) throw new Error(`Qui entre est un appareil ou un LLM. ${RIEN}`);
}

const texteDInvitation = (store: LedgerStore, secret: string, { name, appAddress, offer, relay }: { name?: string | undefined; appAddress?: string; offer?: string | undefined; relay?: string | undefined }): string => {
  const nom = name?.trim() || deviceName(store);
  return enTexte(INVITATION_HASH, { v: VERSION, dataset: store.datasetId, ...(nom ? { name: nom } : {}), by: instanceIdentity(store).id, secret, ...(relay ? { relay } : offer ? { offer } : {}) }, appAddress);
};

/** Le texte de l'invitation en cours, tant qu'elle attend quelqu'un : pour la montrer de nouveau (#925). Une connexion directe ne se retrouve pas : l'invitation vaut alors par texte. */
export function currentInvitationText(store: LedgerStore, { name, appAddress }: { name?: string | undefined; appAddress?: string } = {}): string | undefined {
  const inv = enCours(store);
  return inv && !inv.several && !inv.asking ? texteDInvitation(store, inv.secret, { name, ...(appAddress ? { appAddress } : {}), relay: inv.relay }) : undefined;
}

/** Le texte d'une invitation neuve ; `relay` : l'état de l'instance est déjà dans le salon du jeu à ce relais. */
export function nouvelleInvitation(store: LedgerStore, { kind, name, appAddress, offer, relay }: InviteOptions & { relay?: string }): string {
  const secret = toBase64Url(auHasard(TAILLE_CLE));
  const at = store.now();
  garder(store, CLE_INVITATION, { current: { secret, kind, at, until: at + INVITATION_LIFE_MS, ...(relay ? { relay } : offer ? { offer: empreinteDe(offer) } : {}) } } satisfies Invitations);
  return texteDInvitation(store, secret, { name, ...(appAddress ? { appAddress } : {}), offer, relay });
}

/** Oublie, à cette heure, le secret d'une invitation périmée, et un refus que personne n'a lu à temps (#941). */
export const forgetExpiredInvitation = (store: LedgerStore, now: number): void => void enCours(store, now);

/** Renonce à l'invitation en cours. Un accueil déjà donné part quand même. */
export function cancelInvitation(store: LedgerStore): void {
  if (enCours(store)) finir(store, 'cancelled');
}

// ── Ce que voit l'hôte ────────────────────────────────────────────────────────────────────────

/** Qui demande à entrer. */
export interface EntryAsking {
  id: string;
  name: string;
  /** Les huit chiffres que l'autre appareil montre aussi. */
  number: string;
  /** L'empreinte de sa demande : approuver ou refuser dit laquelle on a vue. */
  request: string;
  /** Déjà membre : sa nature d'aujourd'hui, qu'il garde s'il est un assistant. */
  member?: string;
  /** Radié : il ne peut qu'être refusé. */
  removed: boolean;
}

export interface InvitationView {
  /** `waiting` : personne encore ; `asked` : un demandeur ; `several` : deux, dont aucun ne s'approuve. */
  status: 'waiting' | 'asked' | 'several' | Fin;
  /** Ce qui se dit d'une invitation qui n'approuve plus rien. */
  text?: string;
  kind?: EntryKind;
  /** Jusqu'à quand elle vaut, en millisecondes. */
  until?: number;
  relay?: string;
  /** Elle porte de quoi se relier en direct. */
  direct?: boolean;
  asking?: EntryAsking;
}

const FINS: Record<Fin, string> = { served: SERVIE, expired: PERIMEE, cancelled: 'Cette invitation a été annulée. Refaites-en une.' };

/** L'invitation de l'instance, telle qu'elle est maintenant ; rien si elle n'en a pas fait. */
export function currentInvitation(store: LedgerStore): InvitationView | undefined {
  const inv = enCours(store);
  const { past } = invitations(store);
  if (!inv) return past && { status: past.end, text: FINS[past.end], ...(past.kind ? { kind: past.kind } : {}) };
  const { kind, until, relay, offer, asking, several } = inv;
  const commun = { kind, until, ...(relay ? { relay } : {}), ...(offer ? { direct: true } : {}) };
  if (several) return { status: 'several', text: PLUSIEURS, ...commun };
  if (!asking) return { status: 'waiting', ...commun };
  const { id, name, number, request } = asking;
  const list = memberList(store) ?? readMemberList(undefined);
  const member = entre(list, id)?.kind;
  return { status: 'asked', ...commun, asking: { id, name, number, request, ...(member ? { member } : {}), removed: estRadie(list, id) } };
}

/** L'invitation à laquelle répond cette empreinte de secret ; sinon, pourquoi elle ne vaut pas. */
function invitationDe(store: LedgerStore, recu: unknown): EnCours {
  const inv = enCours(store);
  const { past } = invitations(store);
  const kid = estUnObjet(recu) ? recu['kid'] : undefined;
  if (estUnObjet(recu) && recu['v'] === 1) throw refus('ancien', 'Ce texte vient d’une version antérieure de Tirelire : mettez à jour Tirelire sur l’autre appareil, puis donnez-lui l’invitation d’ici.');
  if (inv && keyFingerprint(inv.secret) === kid) return inv;
  if (past && past.kid === kid) throw refus('etranger', FINS[past.end]);
  throw refus('etranger', inv ? AUTRE_INVITATION : 'Cette demande ne répond à aucune invitation en cours ici. Refaites une invitation, et donnez-la à l’autre appareil.');
}

/** Un message de l'invitation et son auteur, qui l'a signé : ses clés publiques, qu'il porte, donnent son `id`. */
interface MessageDEntree {
  by: string;
  sign: string;
  seal: string;
  type: unknown;
  /** Le message, et son empreinte. */
  message: Objet;
  request: string;
}

const ABIMEE_ICI = 'Ce texte est incomplet ou abîmé : copiez-le de nouveau en entier.';

async function ouvrir(secret: string, recu: unknown): Promise<MessageDEntree> {
  const s = await openSigned(secret, recu);
  let message: unknown;
  try {
    message = JSON.parse(s.message);
  } catch {
    message = undefined;
  }
  if (!estUnObjet(message)) throw refus('abime', ABIMEE_ICI);
  const { sign, seal, type } = message;
  if (idOfKeys(sign, seal) !== s.by || !signatureTient(sign as string, s.sig, s.signed)) throw refus('abime', ABIMEE_ICI);
  return { by: s.by, sign: sign as string, seal: seal as string, type, message, request: empreinteDe(s.message) };
}

/** Reçoit la demande d'un nouveau, par quelque voie que ce soit ; `relayed` : lue au salon de rencontre. Refuse (`FormatRefused`) ce qui n'en est pas une pour l'invitation en cours, sans rien changer. */
export async function receiveEntryRequest(store: LedgerStore, recu: unknown, relayed = false): Promise<InvitationView> {
  const { by, sign, seal, type, message, request } = await ouvrir(invitationDe(store, recu).secret, recu);
  const { site, name } = message;
  if (type !== 'entree') throw refus('etranger', 'Ce message n’est pas une demande d’entrer.');
  if (typeof site !== 'string' || !site || typeof name !== 'string' || !sealingKeyFor(seal, '')) throw refus('abime', ABIMEE_ICI);
  if (by === instanceIdentity(store).id) throw refus('etranger', 'Cette demande vient de cet appareil même. Collez celle de l’autre appareil.');
  // Le temps d'ouvrir, l'invitation a pu finir.
  const inv = invitationDe(store, recu);
  const { asking: avant, ...reste } = inv;
  if (avant && avant.id !== by) garder(store, CLE_INVITATION, { current: { ...reste, several: true } } satisfies Invitations);
  else if (!inv.several) {
    const number = avant?.number ?? entryNumber(inv.secret, sign, seal);
    garder(store, CLE_INVITATION, { current: { ...reste, asking: { id: by, sign, seal, site, name, request, number, ...(relayed || avant?.relayed ? { relayed: true } : {}) } } } satisfies Invitations);
  }
  return currentInvitation(store)!;
}

/** Reçoit une demande par texte ou par fichier. */
export async function readEntryRequest(store: LedgerStore, texte: string): Promise<InvitationView> {
  const code = decoder(ENTRY_HASH, texte);
  if (!code) throw autreTexte(texte, 'la demande que montre l’appareil à faire entrer');
  if (code.lu === undefined) throw refus('abime', ABIMEE_ICI);
  return receiveEntryRequest(store, code.lu);
}

// ── Approuver, refuser ────────────────────────────────────────────────────────────────────────

/** Une réponse donnée, et pas encore remise : le secret de son invitation, et à qui elle est. */
interface ARemettre {
  secret: string;
  until: number;
  /** Le relais où est la demande. */
  relay?: string;
  to: string;
  seal: string;
  name: string;
  request: string;
  accepted: boolean;
  /** La nature que donnait l'invitation ; absente d'une réponse gardée par une version d'avant (#926). */
  kind?: EntryKind;
  /** D'un refus : `radie` si cette identité a été radiée, `refuse` sinon. */
  reason?: EntryRefusal;
}
export type EntryRefusal = 'refuse' | 'radie';

const aRemettre = (store: LedgerStore) => lire<ARemettre[]>(store, CLE_REPONSES_A_REMETTRE) ?? [];

/** Les réponses qui restent à remettre. */
export function repliesToHandOver(store: LedgerStore): ARemettre[] {
  enCours(store);
  return aRemettre(store);
}

/** La réponse est remise, ou ne peut plus l'être : le secret de son invitation s'oublie. */
export function handedOver(store: LedgerStore, { secret }: Pick<ARemettre, 'secret'>): void {
  const restent = aRemettre(store).filter((r) => r.secret !== secret);
  garder(store, CLE_REPONSES_A_REMETTRE, restent.length ? restent : undefined);
}

/** Le demandeur que l'utilisateur a vu, s'il est toujours le seul. */
function demandeurVu(store: LedgerStore, vu: Pick<EntryAsking, 'id' | 'request'>): { inv: EnCours; asking: Asking } {
  const inv = enCours(store);
  if (!inv) {
    const { past } = invitations(store);
    throw refus('etranger', past ? FINS[past.end] : 'Aucune invitation n’est en cours.');
  }
  if (inv.several) throw refus('etranger', PLUSIEURS);
  const { asking } = inv;
  if (!asking) throw refus('etranger', 'Personne n’a encore répondu à cette invitation.');
  if (asking.id !== vu.id || asking.request !== vu.request) throw refus('etranger', 'Ce n’est plus la même demande que celle que vous avez vue. Regardez de nouveau le nom et le nombre.');
  return { inv, asking };
}

function repondre(store: LedgerStore, inv: EnCours, { id, seal, name, request, relayed }: Asking, reponse: Pick<ARemettre, 'accepted' | 'reason'>): void {
  const { secret, until, relay, kind } = inv;
  garder(store, CLE_REPONSES_A_REMETTRE, [...aRemettre(store).filter((r) => r.to !== id), { secret, until, ...(relay && relayed ? { relay } : {}), to: id, seal, name, request, kind, ...reponse }]);
  finir(store, 'served');
}

/**
 * Approuve le demandeur que l'utilisateur a vu : il est aussitôt dans la liste, et l'accueil est à remettre, d'un trait. L'approbation
 * interrompue ensuite se reprend : l'accueil ne se fait qu'au moment de le remettre, et jamais pour qui n'est pas dans la liste.
 */
export function approveEntry(store: LedgerStore, seen: Pick<EntryAsking, 'id' | 'request'>): void {
  const { inv, asking } = demandeurVu(store, seen);
  peutInviter(store);
  const list = memberList(store);
  if (list && estRadie(list, asking.id)) throw refus('inconnu', 'Cet appareil a été radié du groupe : il ne peut qu’être refusé. Il pourra ensuite demander de nouveau, avec une identité neuve.');
  const autre = list && clockOwners(list)(asking.site);
  if (autre && autre.id !== asking.id) throw refus('inconnu', 'Cet appareil se dit être une instance déjà connue sous une autre identité : personne ne le lirait. Annulez sa demande sur lui, puis refaites une invitation.');
  store.toutOuRien(() => {
    const { sign, seal, site, name } = asking;
    addMember(store, { sign, seal, site, name, kind: inv.kind });
    repondre(store, inv, asking, { accepted: true });
  });
}

/** Refuse le demandeur que l'utilisateur a vu : rien ne part de ce jeu. */
export function refuseEntry(store: LedgerStore, seen: Pick<EntryAsking, 'id' | 'request'>): void {
  const { inv, asking } = demandeurVu(store, seen);
  const list = memberList(store);
  store.toutOuRien(() => repondre(store, inv, asking, { accepted: false, reason: list && estRadie(list, asking.id) ? 'radie' : 'refuse' }));
}

/** Ce que l'accueil authentifie avec ce qu'il ferme : l'invitation, qui le donne et à qui. */
const autourDeLAccueil = (kid: string, by: string, to: string) => enc.encode(`tirelire-accueil\n1\n${kid}\n${by}\n${to}`);

const moiSigne = (store: LedgerStore) => ({ by: instanceIdentity(store).id, sign: (octets: Uint8Array) => signer(store, octets) });

/** La réponse à remettre, faite avec la clé et la liste d'à présent. Radié depuis, le demandeur reçoit un refus. */
export async function sealReply(store: LedgerStore, r: ARemettre): Promise<Envelope> {
  if (r.accepted) peutInviter(store);
  const list = memberList(store);
  const { id: by, sign, seal } = instanceIdentity(store);
  const accepted = r.accepted && !!list && !!entre(list, r.to);
  const commun = { sign, seal, to: r.to, request: r.request };
  if (!accepted) return sealSigned(r.secret, moiSigne(store), JSON.stringify({ type: 'refus', ...commun, reason: r.reason ?? (list && estRadie(list, r.to) ? 'radie' : 'refuse') }));
  const kid = keyFingerprint(r.secret);
  const { epk, key } = sealingKeyFor(r.seal, kid)!;
  // Les clés d'avant ouvrent les fichiers `.tirelire` d'avant : un `appareil` les reçoit, jamais un assistant (#923).
  const keys = entre(list, r.to)!.kind === KIND_DEVICE ? { keys: datasetKeys(store).slice(1).map((k) => k.key) } : {};
  const { iv, blob } = await chiffrer(key, autourDeLAccueil(kid, by, r.to), enc.encode(JSON.stringify({ dataset: store.datasetId, key: datasetKey(store), ...keys, replaced: outdatedKeys(store), ...membersField(store, undefined) })));
  return sealSigned(r.secret, moiSigne(store), JSON.stringify({ type: 'accueil', ...commun, epk, iv: toBase64Url(iv), blob: toBase64Url(blob) }));
}

/** Une réponse à remettre par texte ou par fichier. */
export interface EntryReplyText {
  text: string;
  /** Le nom de qui elle est. */
  name: string;
  accepted: boolean;
  /** À appeler une fois le texte remis : le secret de l'invitation s'oublie. Sans cela, il se redonne. */
  delivered(): void;
}

/** À qui l'hôte a répondu sans l'avoir encore remis : un accueil attend le temps qu'il faut ; un refus s'oublie avec l'invitation. */
export function pendingEntryReplies(store: LedgerStore): Array<{ id: string; name: string; accepted: boolean }> {
  return repliesToHandOver(store).map(({ to, name, accepted }) => ({ id: to, name, accepted }));
}

/** La réponse à remettre à ce demandeur, en texte ; sans `id`, la dernière donnée. Elle vaut aussi pour une invitation qui porte un relais. */
export async function entryReplyText(store: LedgerStore, id?: string): Promise<EntryReplyText | undefined> {
  const r = repliesToHandOver(store).filter((x) => id === undefined || x.to === id).at(-1);
  return r && { text: enTexte(WELCOME_HASH, await sealReply(store, r)), name: r.name, accepted: r.accepted, delivered: () => handedOver(store, r) };
}

// ── Demander à entrer ─────────────────────────────────────────────────────────────────────────

interface Demande {
  secret: string;
  dataset: string;
  /** L'`id` de l'hôte, et son nom. */
  by: string;
  host?: string;
  /** Le relais de l'invitation, si le nouveau a choisi de passer par lui. */
  relay?: string;
  offer?: string;
  /** La demande, en JSON : toujours la même. */
  message: string;
  /** Elle est faite avec une identité neuve, qui n'est pas encore celle de l'instance. */
  fresh: boolean;
  number?: string;
  at: number;
  /** L'instance se croit déjà membre, comme l'hôte : en direct, il n'y a rien à approuver s'il le confirme. */
  member?: true | undefined;
  /** Où elle est au salon de rencontre. */
  deposited?: { id: number; generation: string };
}

export const demandeEnCours = (store: LedgerStore): Demande | undefined => lire<Demande>(store, CLE_DEMANDE_ENTREE);
/** Retient de la demande en cours ce changement, si c'est toujours celle-là. */
export function noterDemande(store: LedgerStore, d: Demande, change: Partial<Demande>): void {
  if (demandeEnCours(store)?.secret === d.secret) garder(store, CLE_DEMANDE_ENTREE, { ...demandeEnCours(store), ...change });
}

/** L'identité qui a fait cette demande. */
export const identiteDe = (store: LedgerStore, d: Demande): AskingIdentity => askingIdentity(store, d.fresh);

export interface EntryRequestView {
  /** Le nom de l'hôte, s'il l'a dit. */
  host?: string;
  dataset: string;
  relay?: string;
  /** Les huit chiffres que l'hôte voit aussi ; absent tant qu'il n'y a rien à approuver (deux membres qui se relient en direct). */
  number?: string;
  /** Depuis quand, en millisecondes. */
  at: number;
  /** Dix minutes sans réponse : il faut une nouvelle invitation, et `text` le dit. */
  expired: boolean;
  text?: string;
}

/** La demande d'entrer que fait l'instance ; rien si elle n'en fait pas. */
export function currentEntryRequest(store: LedgerStore): EntryRequestView | undefined {
  const d = demandeEnCours(store);
  if (!d) return undefined;
  if (d.number === undefined && !d.member) {
    const { sign, seal } = identiteDe(store, d);
    noterDemande(store, d, { number: (d.number = entryNumber(d.secret, sign, seal)) });
  }
  const expired = Math.abs(store.now() - d.at) >= INVITATION_LIFE_MS;
  const { host, dataset, relay, number, at, member } = d;
  return { ...(host ? { host } : {}), dataset, ...(relay ? { relay } : {}), ...(number && !member ? { number } : {}), at, expired, ...(expired ? { text: ENTRY_UNANSWERED_TEXT } : {}) };
}

/** Cesse de demander : l'instance est comme avant. Une réponse qui viendrait ne se lit plus. */
export function cancelEntryRequest(store: LedgerStore): void {
  store.toutOuRien(() => {
    store.setLocal(CLE_DEMANDE_ENTREE, undefined);
    store.setLocal(CLE_SECRET_DEMANDE, undefined);
  });
}

/** Entrer avec une identité neuve : l'instance n'en a pas pour ce jeu, ou se sait radiée sous la sienne. */
export function identiteNeuve(store: LedgerStore, dataset: string): boolean {
  if (dataset !== store.datasetId || !hasIdentity(store)) return true;
  const { id } = instanceIdentity(store);
  const list = memberList(store);
  return store.getLocal(CLE_IDENTITE_RADIEE) === id || (!!list && estRadie(list, id));
}

/**
 * Demande à entrer dans le jeu de cette invitation, sans rien envoyer encore. `relay` : par le relais qu'elle porte. Rien d'autre ne
 * change ici avant l'accueil. Refuse un fichier d'un autre jeu, l'invitation d'un hôte que l'instance sait radié, et la sienne.
 * La même invitation, donnée de nouveau, garde la même demande et le même nombre.
 */
export function requestEntry(store: LedgerStore, invitation: EntryInvitation, { name, relay = false }: { name?: string | undefined; relay?: boolean } = {}): EntryRequestView {
  const { dataset, by, secret, name: host, offer } = invitation;
  if (datasetEffect(store, dataset) === 'refused') throw new OtherDatasetRefused();
  const list = dataset === store.datasetId ? memberList(store) : undefined;
  // En direct, un membre le lui dit avant de refuser (`enterDirect`).
  const parler = !!offer && !relay && !!list && hasIdentity(store) && !!ecrivain(list, instanceIdentity(store).id) && !!datasetKey(store) && groupStanding(store)?.status !== 'removed';
  if (list && estRadie(list, by) && !(parler && isTrustedDevice(store) && keyWith(store, by))) throw refus('inconnu', HOTE_RADIE);
  if (dataset === store.datasetId && hasIdentity(store) && instanceIdentity(store).id === by) throw refus('etranger', 'Cette invitation vient de cet appareil même : ouvrez-la sur l’autre.');
  if (relay && !invitation.relay) throw refus('etranger', invitation.relayRefused ?? 'Cette invitation ne porte pas de relais.');
  const voie = relay ? { relay: invitation.relay! } : {};
  store.toutOuRien(() => {
    const avant = demandeEnCours(store);
    if (avant?.secret === secret) {
      const { relay: _avant, deposited, ...reste } = avant;
      garder(store, CLE_DEMANDE_ENTREE, { ...reste, ...voie, ...(relay && deposited ? { deposited } : {}) });
      return;
    }
    cancelEntryRequest(store);
    const fresh = identiteNeuve(store, dataset);
    if (fresh) drawAskingIdentity(store);
    const { sign, seal } = askingIdentity(store, fresh);
    // Une identité neuve prend un `site` neuf : l'ancien a pu être donné à une identité que l'instance n'a plus, et ne serait lu de personne.
    const message = JSON.stringify({ type: 'entree', sign, seal, site: fresh ? newSiteId() : store.siteId, name: deviceName(store) ?? name?.trim() ?? '' });
    const member = parler && !fresh && (!!ecrivain(list, by) || estRadie(list, by));
    garder(store, CLE_DEMANDE_ENTREE, { secret, dataset, by, ...(host ? { host } : {}), ...voie, ...(offer ? { offer: empreinteDe(offer) } : {}), message, fresh, at: store.now(), ...(member ? { member } : {}) } satisfies Demande);
  });
  return currentEntryRequest(store)!;
}

const HOTE_ASSISTANT = 'Seul un appareil de confiance fait entrer quelqu’un, et celui qui a répondu est un LLM. Demandez une invitation à un appareil. Rien n’a changé.';
const HOTE_RADIE = 'L’appareil qui invite a été radié du groupe : il ne peut plus y faire entrer personne. Demandez une invitation à un autre.';

/** La demande, sous l'enveloppe de l'invitation. */
export function sealEntryRequest(store: LedgerStore, d: Demande): Promise<Envelope> {
  const { id, signer: sign } = identiteDe(store, d);
  return sealSigned(d.secret, { by: id, sign }, d.message);
}

const SANS_DEMANDE = 'Aucune demande d’entrer n’est en cours sur cet appareil. Ouvrez d’abord l’invitation.';
function demandeOuRefus(store: LedgerStore): Demande {
  const d = demandeEnCours(store);
  if (!d) throw refus('etranger', SANS_DEMANDE);
  return d;
}

/** La demande en cours, en texte, à remettre à l'hôte. */
export async function entryRequestText(store: LedgerStore): Promise<string> {
  const d = demandeOuRefus(store);
  noterDemande(store, d, { member: undefined });
  return enTexte(ENTRY_HASH, await sealEntryRequest(store, d));
}

// ── L'accueil ─────────────────────────────────────────────────────────────────────────────────

/** Ce qu'une réponse a fait. */
export type EntryReply =
  | {
      accepted: true;
      effect: InvitationEffect;
      /** Le nom de l'hôte. */
      host?: string;
      /** Ceux que la liste d'ici tenait et que celle de l'hôte ne porte pas, et ceux de l'hôte qu'un radié d'ici avait fait entrer, par leurs noms : ils sont à approuver de nouveau. */
      toApproveAgain: string[];
    }
  | { accepted: false; host?: string; reason: EntryRefusal; text: string }
  /** Approuvée, mais l'application tient depuis ce jeu ailleurs : la demande s'arrête, et rien d'autre ne change (#965). */
  | { accepted: false; host?: string; reason: 'held'; dataset: string; text: string };

/** Un autre jeu de l'application tient-il celui-là ? Se demande au moment d'entrer : il a pu arriver depuis la demande. */
export type HeldElsewhere = (dataset: string) => boolean | Promise<boolean>;
/** Cet accueil ferait-il tenir deux fois le même jeu ? */
export const dejaTenuAilleurs = async (store: LedgerStore, { d, key }: ReponseLue, held: HeldElsewhere | undefined): Promise<boolean> => !!key && d.dataset !== store.datasetId && !!(await held?.(d.dataset));

const REFUS_DITS: Record<EntryRefusal, string> = {
  refuse: 'L’autre appareil a refusé votre demande. Vos données ne changent pas.',
  radie: 'Cet appareil a été radié du groupe : sa demande est refusée. Demandez une nouvelle invitation : il s’y présentera sous une identité neuve. Vos données ne changent pas.',
};

/** Une réponse vérifiée : elle vient de l'hôte, pour cette demande. */
interface ReponseLue {
  d: Demande;
  reason?: EntryRefusal;
  key?: string;
  list?: MemberList;
  /** Les clés d'avant, si l'hôte fait entrer un `appareil`, et les empreintes de toutes celles qui ne servent plus (#923). */
  keys?: string[];
  replaced?: string[];
}

/** Vérifie une réponse, avec le seul `by` de l'invitation. Refuse (`FormatRefused`) toute autre, sans rien changer. */
export async function openReply(store: LedgerStore, recu: unknown): Promise<ReponseLue> {
  const d = demandeOuRefus(store);
  const pourUnAutre = refus('etranger', 'Cette réponse a été faite pour une autre demande que celle de cet appareil. Collez celle que l’hôte a donnée à la vôtre.');
  if (estUnObjet(recu) && typeof recu['kid'] === 'string' && recu['kid'] !== keyFingerprint(d.secret)) throw pourUnAutre;
  const { by, type, message: m } = await ouvrir(d.secret, recu);
  if (demandeEnCours(store)?.secret !== d.secret) throw refus('etranger', SANS_DEMANDE);
  const moi = identiteDe(store, d);
  if (type !== 'accueil' && type !== 'refus') throw refus('etranger', 'Ce message n’est pas la réponse à une demande d’entrer.');
  if (by !== d.by) throw refus('etranger', 'Cette réponse ne vient pas de l’appareil qui a invité.');
  if (m['to'] !== moi.id || m['request'] !== empreinteDe(d.message)) throw pourUnAutre;
  if (type === 'refus') return { d, reason: m['reason'] === 'radie' ? 'radie' : 'refuse' };
  const kid = keyFingerprint(d.secret);
  const [cle, iv, blob] = [moi.received(m['epk'], kid), fromBase64Url(m['iv']), fromBase64Url(m['blob'])];
  const clair = cle && iv && blob && (await dechiffrer(cle, autourDeLAccueil(kid, by, moi.id), { iv, blob }));
  let porte: unknown;
  try {
    porte = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(clair || undefined));
  } catch {
    porte = undefined;
  }
  if (!estUnObjet(porte) || porte['dataset'] !== d.dataset || !isDatasetKey(porte['key'])) throw refus('abime', ABIMEE_ICI);
  const list = readMemberList(porte['appareils']);
  if (!ecrivain(list, moi.id) || !ecrivain(list, by)) throw refus('abime', ABIMEE_ICI);
  if (!mayAdmit(list, undefined, d.dataset, by)) throw refus('inconnu', HOTE_ASSISTANT);
  const textes = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  return { d, key: porte['key'], list, keys: textes(porte['keys']).filter(isDatasetKey), replaced: textes(porte['replaced']) };
}

/** La liste d'ici, si l'instance tient ce jeu, et celle qu'elle aurait en y entrant avec celle-ci : sous une autre clé que la sienne, elle n'en garde que les radiés. */
export function listAfterEntry(store: LedgerStore, dataset: string, key: string, list: MemberList): { tenue: MemberList | undefined; tous: MemberList } {
  const tenue = dataset === store.datasetId ? memberList(store) : undefined;
  return { tenue, tous: tenue ? mergeMemberLists({ members: datasetKey(store) === key ? tenue.members : [], removed: tenue.removed }, list) : list };
}

/** De quoi entrer dans un groupe : ce qu'un accueil, ou un trousseau (#944), en donne. */
export interface GroupToTake {
  dataset: string;
  key: string;
  list: MemberList;
  keys: readonly string[];
  replaced: readonly string[];
  /** Qui fait entrer l'instance. */
  by: string;
  /** Le `site` qu'elle y a. */
  site: string;
  relay: string | undefined;
  /** Lui fait prendre une identité neuve ; sans lui, elle garde la sienne. */
  take: (() => void) | undefined;
}

/**
 * Prend un groupe à la place du sien ; `toutOuRien` autour, une fois vérifié que l'instance y entre. Ses données ne changent pas. Rend les noms de ceux qui sont à
 * approuver de nouveau : ceux de sa liste que l'autre ne porte pas, et ceux de l'autre qu'un radié d'ici avait fait entrer.
 */
export function takeGroup(store: LedgerStore, { dataset, key, list, keys, replaced, by, site, relay, take }: GroupToTake): string[] {
  const ici = dataset === store.datasetId;
  const { tenue, tous } = listAfterEntry(store, dataset, key, list);
  const ancien = tenue && hasIdentity(store) ? instanceIdentity(store).id : undefined;
  // Qui fait entrer vient d'être choisi par l'utilisateur, et ceux qu'il a fait entrer avec lui.
  const ecartes = tenue ? inconnusDUnRadie(list, { ...tenue, members: [...tenue.members, entre(list, by)!] }) : [];
  const oublies = (tenue?.members ?? []).filter((m) => m.id !== ancien && !entre(tous, m.id) && !estRadie(tous, m.id));
  const quittee = datasetKey(store);
  if (quittee !== key) {
    if (ici) forgetQuittedGroup(store);
    // L'invitation de l'instance, et ce qu'elle avait à répondre, étaient pour la clé qu'elle quitte.
    garder(store, CLE_INVITATION, undefined);
    garder(store, CLE_REPONSES_A_REMETTRE, undefined);
  }
  store.joinDataset(dataset, key);
  take?.();
  if (site !== store.siteId) store.takeSite(site);
  replaceMembers(store, tous);
  store.setLocal(CLE_IDENTITE_RADIEE, undefined);
  store.setLocal(CLE_SORT_DU_GROUPE, undefined);
  noteReplacedFingerprints(store, replaced);
  keepFormerKeys(store, [...(ici && quittee ? [quittee] : []), ...keys]);
  cancelEntryRequest(store);
  if (requestUnanswered(store)) renewRequest(store);
  if (relay) {
    setRelayAddress(store, relay);
    noteArrival(store);
  }
  // Un radié d'ici, ou un inconnu qu'il a fait entrer, tient cette clé : elle change dans le même trait, sans cet inconnu (#923).
  const change = !!tenue && isTrustedDevice(store) && (ecartes.length > 0 || removedAmong(list, tenue));
  if (change) renewKey(store, without(memberList(store)!, ecartes));
  return [...oublies, ...(change ? ecartes : [])].map(nomOuLLM);
}

/**
 * Ce que fait une réponse vérifiée, d'un trait ou pas du tout. Un accueil : l'identité du jeu si l'instance est vierge, l'identité
 * qui a demandé, la clé, la liste, et le relais si la demande passait par lui. Ses données ne changent pas.
 *
 * Sous une autre clé que la sienne, la liste de l'hôte remplace celle d'ici : ceux qu'elle ne porte pas n'ont pas la clé, et
 * passeraient pour approuvés. Sous la même, ils l'ont : les deux se fondent. Les radiés que l'instance connaissait le restent.
 *
 * `held` : l'application tient ce jeu ailleurs (`dejaTenuAilleurs`) ; l'instance n'y entre pas.
 */
export function applyReply(store: LedgerStore, { d, reason, key, list, keys = [], replaced = [] }: ReponseLue, held = false): EntryReply {
  if (demandeEnCours(store)?.secret !== d.secret) throw refus('etranger', SANS_DEMANDE);
  const nom = d.host ? { host: d.host } : {};
  if (!key || !list) {
    const raison = reason ?? 'refuse';
    store.toutOuRien(() => {
      if (raison === 'radie' && !d.fresh) store.setLocal(CLE_IDENTITE_RADIEE, instanceIdentity(store).id);
      cancelEntryRequest(store);
    });
    return { accepted: false, ...nom, reason: raison, text: REFUS_DITS[raison] };
  }
  if (held) {
    cancelEntryRequest(store);
    return { accepted: false, ...nom, reason: 'held', dataset: d.dataset, text: 'Ces données sont déjà sur cet appareil, dans un autre jeu : la demande s’arrête là, et rien n’y change.' };
  }
  return store.toutOuRien(() => {
    const effect = datasetEffect(store, d.dataset);
    if (effect === 'refused') throw new OtherDatasetRefused();
    if (effect === 'key' && isKeyReplaced(store, key)) throw refus('cle-remplacee', 'La clé que donne cet appareil a été remplacée depuis, et il ne le sait pas encore. Synchronisez-le avec les autres, puis demandez-lui une nouvelle invitation.');
    const { id } = identiteDe(store, d);
    const { tenue, tous } = listAfterEntry(store, d.dataset, key, list);
    if (!mayAdmit(list, tenue, d.dataset, d.by)) throw refus('inconnu', HOTE_ASSISTANT);
    if (estRadie(tous, d.by)) throw refus('inconnu', 'L’appareil qui a répondu a été radié du groupe entre-temps. Demandez une invitation à un autre.');
    if (!ecrivain(tous, id)) throw refus('inconnu', 'Cet appareil a été radié du groupe entre-temps. Demandez une nouvelle invitation.');
    refuseAssistantWithData(store, tous, id, datasetKey(store) === key);
    const { site } = JSON.parse(d.message) as { site: string };
    const toApproveAgain = takeGroup(store, { dataset: d.dataset, key, list, keys, replaced, by: d.by, site, relay: d.relay, take: d.fresh ? takeAskingIdentity(store) : undefined });
    return { accepted: true, effect, ...nom, toApproveAgain };
  });
}

/** Lit la réponse de l'hôte, reçue par texte ou par fichier. Reste ensuite à échanger un paquet de toutes les données, dans chaque sens. */
export async function readEntryReply(store: LedgerStore, texte: string, { held }: { held?: HeldElsewhere } = {}): Promise<EntryReply> {
  const code = decoder(WELCOME_HASH, texte);
  if (!code) throw autreTexte(texte, 'la réponse que donne l’appareil qui invite, une fois votre demande approuvée ou refusée');
  if (code.lu === undefined) throw refus('abime', ABIMEE_ICI);
  const lue = await openReply(store, code.lu);
  return applyReply(store, lue, await dejaTenuAilleurs(store, lue, held));
}

// ── Le salon de rencontre ─────────────────────────────────────────────────────────────────────

/** Le salon de rencontre d'une invitation, pour cette identité : il ne tient au salon du jeu par rien que le relais voie. */
export const salonDeRencontre = (relay: string, secret: string, id: string): RelayRoom => roomAt(relay, secret, id);

/** L'invitation en cours, si elle passe par un relais. */
export function invitationAuRelais(store: LedgerStore): { relay: string; secret: string } | undefined {
  const inv = enCours(store);
  return inv?.relay ? { relay: inv.relay, secret: inv.secret } : undefined;
}

// ── En direct ─────────────────────────────────────────────────────────────────────────────────

/** La réponse du nouveau à l'offre de l'invitation, en texte, fermée avec le secret de l'invitation. */
export async function createEntryAnswer(store: LedgerStore, answer: string): Promise<string> {
  const d = demandeOuRefus(store);
  if (!d.offer) throw refus('etranger', 'Cette invitation n’est pas pour se relier en direct.');
  const { id, sign, seal, signer } = identiteDe(store, d);
  return enTexte(ANSWER_HASH, await sealSigned(d.secret, { by: id, sign: signer }, JSON.stringify({ type: 'reponse', sign, seal, offer: d.offer, answer })));
}

/** De quoi se connecter à qui a répondu à l'offre de l'invitation en cours. */
export async function readEntryAnswer(store: LedgerStore, texte: string): Promise<string> {
  const code = decoder(ANSWER_HASH, texte);
  if (!code) throw autreTexte(texte, 'la réponse que montre l’autre appareil après avoir ouvert l’invitation');
  if (code.lu === undefined) throw refus('abime', ABIMEE_ICI);
  const inv = invitationDe(store, code.lu);
  const { type, message } = await ouvrir(inv.secret, code.lu);
  const { offer, answer } = message;
  if (type !== 'reponse' || typeof answer !== 'string' || offer !== inv.offer) throw refus('abime', ABIMEE_ICI);
  return answer;
}

/** Un transport dont les messages attendent qu'on les lise : d'abord un à un, puis par `runSync`. */
function aLaFile(transport: Transport) {
  const recus: unknown[] = [];
  let suite: ((m: unknown) => void) | undefined;
  let parti = false;
  const partis = new Set<() => void>();
  transport.onMessage((m) => (suite ? suite(m) : recus.push(m)));
  transport.onClose?.(() => {
    parti = true;
    for (const f of [...partis]) f();
  });
  /** Attend `p`, jusqu'à ce que l'autre parte, que l'invitation finisse ou que l'on s'arrête. */
  const attendre = <T>(p: Promise<T>, ms: number, signal: AbortSignal | undefined): Promise<T> =>
    new Promise<T>((oui, non) => {
      const coupe = () => finirAvec(() => non(new Error('L’autre appareil s’est déconnecté avant la fin. Rien n’a été échangé.')));
      const arret = () => finirAvec(() => non(signal!.reason));
      const minuteur = setTimeout(() => finirAvec(() => non(refus('etranger', PERIMEE))), Math.max(0, ms));
      const finirAvec = (f: () => void) => {
        clearTimeout(minuteur);
        partis.delete(coupe);
        signal?.removeEventListener('abort', arret);
        f();
      };
      partis.add(coupe);
      signal?.addEventListener('abort', arret);
      if (signal?.aborted) return arret();
      p.then((v) => finirAvec(() => oui(v)), (err) => finirAvec(() => non(err)));
      if (parti) coupe();
    });
  return {
    attendre,
    /** Le prochain message de l'autre. */
    prochain: async (ms: number, signal: AbortSignal | undefined): Promise<unknown> => {
      if (recus.length) return recus.shift();
      try {
        // Un seul message : le suivant, même arrivé aussitôt, attend dans la file.
        const premier = new Promise<unknown>((oui) => {
          suite = (m) => {
            suite = undefined;
            oui(m);
          };
        });
        return await attendre(premier, ms, signal);
      } finally {
        suite = undefined;
      }
    },
    transport: {
      send: (e) => transport.send(e),
      onMessage: (cb) => {
        suite = cb;
        for (const m of recus.splice(0)) cb(m);
      },
      onClose: (cb) => {
        partis.add(cb);
        if (parti) cb();
      },
      close: () => transport.close(),
    } satisfies Transport,
  };
}

/** Un message de l'hôte, en direct, qui n'est ni un accueil ni un refus : `reconnu`, l'autre est un membre sous la même clé ; `a-approuver`, il doit demander à entrer. */
const motDeLHote = (store: LedgerStore, secret: string, type: 'reconnu' | 'a-approuver') => {
  const { sign, seal } = instanceIdentity(store);
  return sealSigned(secret, moiSigne(store), JSON.stringify({ type, sign, seal }));
};

/** L'entrée de l'instance, si c'est une passkey qui l'a fait entrer (#944) : un membre qui a cette passkey dans sa liste reconnaît l'instance, sans l'approuver. */
function entreeParPasskey(store: LedgerStore): Member | undefined {
  const list = memberList(store);
  const moi = list && hasIdentity(store) ? entre(list, instanceIdentity(store).id) : undefined;
  return moi && entre(list!, moi.by)?.kind === KIND_PASSKEY ? moi : undefined;
}
/** Le message qui la porte, sous l'enveloppe de l'invitation. */
const motDEntree = (store: LedgerStore, secret: string, entree: Member) => {
  const { sign, seal } = instanceIdentity(store);
  return sealSigned(secret, moiSigne(store), JSON.stringify({ type: 'entree_passkey', sign, seal, entree }));
};
/** Lit ce message ; vrai si la preuve tient : son auteur est désormais de la liste. */
function apprendreLEntree(store: LedgerStore, { by, message }: MessageDEntree): boolean {
  const m = enteredByPasskey(memberList(store) ?? readMemberList(undefined), store.datasetId, by, message['entree']);
  if (m) learnMembers(store, { members: [m], removed: [] });
  return m !== undefined;
}

// Entre deux membres (#923) : ce qui suit voyage sous la clé qu'ils partagent (`pairKey`), que l'invitation ne donne pas.

/** Un membre se présente : l'empreinte de sa clé, et celles qu'il sait remplacées. L'hôte peut demander l'annonce que l'autre tient, et dit avoir lu celle qui le radie. */
const motEntreMembres = (store: LedgerStore, paire: string, type: 'membre' | 'annonce-voulue' | 'entendu') =>
  sealSigned(paire, moiSigne(store), JSON.stringify(type === 'membre' ? { type, key: keyId(store), replaced: outdatedKeys(store) } : { type }));

/** Un message sous la clé de deux membres, de l'autre : ce qu'il dit, ou l'annonce qu'il porte ; `refuse` : une annonce qui ne vaut pas. */
async function entreMembres(store: LedgerStore, autre: string, paire: string, recu: unknown) {
  const s = await openSigned(paire, recu);
  const list = memberList(store) ?? readMemberList(undefined);
  const a = judgeAnnouncement(list, store.datasetId, keyFingerprint(paire), s);
  if (a) return typeof a === 'object' && a.by === autre ? { annonce: a } : { refuse: true as const };
  const m = [...list.members, ...list.removed.flatMap((r) => (r.was ? { id: r.id, ...r.was } : []))].find((x) => x.id === autre);
  if (!m || s.by !== autre || !signatureTient(m.sign, s.sig, s.signed)) throw refus('abime', ABIMEE_ICI);
  const lu: unknown = JSON.parse(s.message);
  return { mot: estUnObjet(lu) ? lu : {} };
}

/** Le membre, encore là ou radié, à qui l'instance parle sous cette empreinte. */
function membreSous(store: LedgerStore, kid: unknown): { id: string; name: string; paire: string } | undefined {
  const list = memberList(store);
  for (const { id } of [...(list?.members ?? []), ...(list?.removed ?? [])]) {
    const paire = keyWith(store, id);
    if (paire && keyFingerprint(paire) === kid) return { id, name: entre(list!, id)?.name ?? '', paire };
  }
  return undefined;
}

const radieLa = (name: string) => refus('inconnu', `${name ? `« ${name} »` : 'L’autre appareil'} a été radié du groupe : aucune donnée n’est partie vers lui, ni venue de lui. S’il doit y revenir, invitez-le de nouveau : il s’y présentera sous une identité neuve.`);
const CLE_D_UN_ASSISTANT = 'Le LLM a la nouvelle clé de ces données, et ne peut pas la donner : synchronisez d’abord l’appareil qui ne l’a pas avec un appareil de confiance.';

/** L'hôte face à un membre : si leurs clés diffèrent, celui à qui la neuve manque la reçoit ; changées des deux côtés, elles se réunissent. Aboutit sous la même clé. */
async function accorder(store: LedgerStore, canal: ReturnType<typeof aLaFile>, premier: unknown, { id, name, paire }: { id: string; name: string; paire: string }, attente: () => Promise<unknown>): Promise<void> {
  for (let recu = premier; ; recu = await attente()) {
    const { mot, annonce } = await entreMembres(store, id, paire, recu);
    const radie = estRadie(memberList(store)!, id);
    if (annonce && !radie) {
      meetAnnouncement(store, annonce, false);
      await canal.transport.send(await motEntreMembres(store, paire, 'entendu'));
      refuseRemoved(store);
      continue;
    }
    if (radie) {
      await canal.transport.send(await sealAnnouncement(store, paire));
      throw radieLa(name);
    }
    if (mot?.['type'] !== 'membre') throw refus('etranger', 'L’autre appareil n’a pas répondu comme il faut.');
    if (mot['key'] === keyId(store)) return;
    const { key, replaced } = mot;
    const iciPerimee = Array.isArray(replaced) && replaced.includes(keyId(store));
    if (outdatedKeys(store).includes(key as string) && !iciPerimee) {
      await canal.transport.send(await sealAnnouncement(store, paire));
      continue;
    }
    await canal.transport.send(await motEntreMembres(store, paire, 'annonce-voulue'));
    if (entre(memberList(store)!, id)?.kind !== KIND_DEVICE) throw refus('inconnu', CLE_D_UN_ASSISTANT);
    const reponse = await entreMembres(store, id, paire, await attente());
    if (!reponse.annonce) throw refus('etranger', 'L’autre appareil n’a pas répondu comme il faut.');
    meetAnnouncement(store, reponse.annonce, !iciPerimee || outdatedKeys(store).includes(key as string));
    refuseRemoved(store);
  }
}

/** Ce qu'a donné une rencontre directe. `entry` : l'approbation, absente entre deux membres ; `sync` : l'échange, absent après un refus. */
export interface DirectWelcome {
  entry?: 'approved' | 'refused';
  sync?: SyncResult;
}

/**
 * L'hôte, une fois relié en direct. Un membre se synchronise aussitôt, même si leurs clés diffèrent (#923) ; tout autre demande à entrer, et
 * `decide` le montre et aboutit une fois appelé `approveEntry` ou `refuseEntry`. Le canal attend jusqu'à la fin de l'invitation. Rien du
 * jeu ne part avant l'accueil ; coupé après l'approbation, l'accueil reste à remettre, par texte.
 */
export async function welcomeDirect(store: LedgerStore, transport: Transport, { decide, ...opts }: SyncOptions & { decide: (view: InvitationView, signal?: AbortSignal) => Promise<void> }): Promise<DirectWelcome> {
  const inv = enCours(store);
  if (!inv) throw refus('etranger', PERIMEE);
  const canal = aLaFile(transport);
  const reste = () => inv.until - store.now();
  let presente = false;
  for (;;) {
    const recu = await canal.prochain(reste(), opts.signal);
    if (!estUnObjet(recu) || recu['kid'] !== keyFingerprint(inv.secret)) {
      const membre = membreSous(store, estUnObjet(recu) ? recu['kid'] : undefined);
      if (membre) {
        await accorder(store, canal, recu, membre, () => canal.prochain(reste(), opts.signal));
        finir(store, 'served');
        // Il parle sous la clé d'ici : l'accueil qui lui restait à remettre, il l'a.
        for (const r of aRemettre(store)) if (r.to === membre.id) handedOver(store, r);
        await transport.send(await motDeLHote(store, inv.secret, 'reconnu'));
        return { sync: await runSync(store, canal.transport, opts) };
      }
      await transport.send(await motDeLHote(store, inv.secret, 'a-approuver'));
      continue;
    }
    const lu = await ouvrir(inv.secret, recu);
    if (lu.type === 'entree_passkey') {
      // Qui ne prouve rien se présentera ensuite, et devra demander à entrer.
      apprendreLEntree(store, lu);
      continue;
    }
    // Un membre d'ici qui ne connaît pas l'instance : elle lui dit quelle passkey l'a fait entrer (#944). S'il ne la reconnaît pas, il redemande.
    const mienne = presente || !ecrivain(memberList(store) ?? readMemberList(undefined), lu.by) ? undefined : entreeParPasskey(store);
    if (mienne) {
      presente = true;
      await transport.send(await motDEntree(store, inv.secret, mienne));
      continue;
    }
    const vue = await receiveEntryRequest(store, recu);
    await canal.attendre(decide(vue, opts.signal), reste(), opts.signal);
    const r = aRemettre(store).find((x) => x.secret === inv.secret);
    if (!r) throw refus('etranger', 'La demande n’a été ni approuvée ni refusée.');
    await transport.send(await sealReply(store, r));
    if (!r.accepted) {
      handedOver(store, r);
      return { entry: 'refused' };
    }
    const sync = await runSync(store, canal.transport, opts);
    handedOver(store, r);
    return { entry: 'approved', sync };
  }
}

/** Ce qu'a donné une entrée directe : la réponse, absente entre deux membres, et l'échange, absent après un refus. */
export interface DirectEntry {
  entry?: EntryReply;
  sync?: SyncResult;
}

/**
 * Le nouveau, une fois relié en direct à l'hôte. `asked` : il y a un nombre à montrer, et l'on attend la réponse ; `entered` : l'accueil
 * est lu, et cela reste, même si l'échange qui suit échoue.
 */
export async function enterDirect(store: LedgerStore, transport: Transport, { asked, entered, held, ...opts }: SyncOptions & { held?: HeldElsewhere | undefined; asked?: (view: EntryRequestView) => void; entered?: (reply: EntryReply) => void } = {}): Promise<DirectEntry> {
  const d = demandeOuRefus(store);
  const canal = aLaFile(transport);
  const reste = () => d.at + INVITATION_LIFE_MS - store.now();
  const membre = async (): Promise<DirectEntry | undefined> => {
    if (await reconnuParLHote(store, canal, d, () => canal.prochain(reste(), opts.signal))) {
      cancelEntryRequest(store);
      return { sync: await runSync(store, canal.transport, opts) };
    }
    noterDemande(store, d, { member: undefined });
    return undefined;
  };
  const reconnu = d.member && (await membre());
  if (reconnu) return reconnu;
  asked?.(currentEntryRequest(store)!);
  await transport.send(await sealEntryRequest(store, d));
  let recu = await canal.prochain(reste(), opts.signal);
  const presentation = !d.fresh && estUnObjet(recu) && recu['kid'] === keyFingerprint(d.secret) ? await ouvrir(d.secret, recu) : undefined;
  if (presentation?.type === 'entree_passkey') {
    // L'hôte est entré par une passkey, et l'instance ne le savait pas encore (#944).
    const deja = presentation.by === d.by && apprendreLEntree(store, presentation) && (await membre());
    if (deja) return deja;
    await transport.send(await sealEntryRequest(store, d));
    recu = await canal.prochain(reste(), opts.signal);
  }
  const lue = await openReply(store, recu);
  const entry = applyReply(store, lue, await dejaTenuAilleurs(store, lue, held));
  entered?.(entry);
  if (!entry.accepted) return { entry };
  return { entry, sync: await runSync(store, canal.transport, opts) };
}

/** Le nouveau qui se croit membre se présente, et prend ou donne la clé s'il le faut, jusqu'à ce que l'hôte le reconnaisse ; faux s'il doit se faire approuver. */
async function reconnuParLHote(store: LedgerStore, canal: ReturnType<typeof aLaFile>, d: Demande, attente: () => Promise<unknown>): Promise<boolean> {
  const paire = keyWith(store, d.by);
  if (!paire) return false;
  const hoteRadie = () => estRadie(memberList(store)!, d.by);
  if (hoteRadie()) {
    await canal.transport.send(await sealAnnouncement(store, paire));
    // Le temps qu'il la lise ; s'il a lui aussi radié cette instance, il répond par la sienne, qui ne vaut plus ici.
    await attente().catch(() => undefined);
    throw refus('inconnu', HOTE_RADIE);
  }
  const mienne = entreeParPasskey(store);
  if (mienne) await canal.transport.send(await motDEntree(store, d.secret, mienne));
  for (;;) {
    await canal.transport.send(await motEntreMembres(store, paire, 'membre'));
    let recu = await attente();
    if (estUnObjet(recu) && recu['kid'] === keyFingerprint(d.secret)) {
      const { by, type } = await ouvrir(d.secret, recu);
      if (by !== d.by) throw refus('etranger', 'Cette réponse ne vient pas de l’appareil qui a invité.');
      if (type !== 'reconnu' && type !== 'a-approuver') throw refus('etranger', 'L’autre appareil n’a pas répondu comme il faut.');
      return type === 'reconnu';
    }
    const { annonce, mot } = await entreMembres(store, d.by, paire, recu);
    if (annonce) {
      if (meetAnnouncement(store, annonce, false) === 'known') throw refus('etranger', 'L’autre appareil n’a pas donné la clé qui manque ici.');
      refuseRemoved(store);
      if (needsNewInvitation(store)) throw refus('cle-remplacee', groupStanding(store)?.text ?? REFUSAL_MESSAGES['cle-remplacee']);
      if (hoteRadie()) throw refus('inconnu', HOTE_RADIE);
    } else if (mot?.['type'] === 'annonce-voulue') {
      if (!isTrustedDevice(store)) throw refus('inconnu', CLE_D_UN_ASSISTANT);
      await canal.transport.send(await sealAnnouncement(store, paire));
    } else throw refus('etranger', 'L’autre appareil n’a pas répondu comme il faut.');
  }
}
