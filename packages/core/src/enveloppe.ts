/**
 * La clé d'un jeu de données et l'enveloppe chiffrée (D16, D100, #740), les mêmes en direct, par relais et
 * par fichier.
 *
 * La clé est 32 octets aléatoires. Le salon du relais, la clé de chiffrement et l'empreinte (`kid`) s'en
 * dérivent par HKDF-SHA-256, chacun avec son étiquette. Elle reste à côté du fichier (D58), dans l'état de
 * l'instance, et ne vaut que pour son jeu : ni le fichier, ni un export, ni un message ne la portent.
 *
 * Une enveloppe est `{ format, v, kid, iv, blob }` : `blob` est le message en JSON, compressé
 * (deflate-raw) puis chiffré en AES-256-GCM, avec `format`, `v` et `kid` authentifiés. L'écriture exacte
 * de chaque valeur est dans `docs/synchronisation.md`.
 *
 * Une instance qui tient la liste d'un groupe (`membres.ts`, #932) échange en `v: 2`, et seulement ainsi : le contenu
 * chiffré est `{ by, sig, message }`, signé par son auteur, et ce qui ne vient pas d'un membre se refuse.
 */
import { LIEU } from '#lieu';
import { auHasard, chiffrer, dechiffrer, deriver, enc, fromBase64Url, TAILLE_CLE, toBase64Url } from './chiffrement.js';
import { estUneSignature, instanceIdentity, signer } from './identite.js';
import { holdsMemberList, memberList, trust, type Author as MessageAuthor, type MemberList, type SignedMessage } from './membres.js';
import { outdatedKeys } from './radier.js';
import { CLE_CLES_REMPLACEES, CLE_DU_JEU } from './sauvegarde.js';
import { FormatRefused, REFUSAL_MESSAGES, type LedgerStore } from './store.js';

/** Marqueur des enveloppes. */
export const ENVELOPE_FORMAT = 'tirelire-enveloppe';
/** Version de l'enveloppe d'une instance sans liste de membres. */
export const ENVELOPE_VERSION = 1;
/** Version de l'enveloppe signée, entre membres d'un groupe (#932). */
export const SIGNED_ENVELOPE_VERSION = 2;

/** Ce qui voyage, par les trois voies. */
export interface Envelope {
  format: typeof ENVELOPE_FORMAT;
  v: typeof ENVELOPE_VERSION | typeof SIGNED_ENVELOPE_VERSION;
  /** L'empreinte de la clé qui l'a fermée. */
  kid: string;
  iv: string;
  blob: string;
}

const ETIQUETTES = { salon: 'tirelire/salon/v1', chiffrement: 'tirelire/chiffrement/v1', empreinte: 'tirelire/empreinte/v1', pseudonyme: 'tirelire/pseudonyme/v1' } as const;

const dec = new TextDecoder('utf-8', { fatal: true });

// ── La clé ────────────────────────────────────────────────────────────────────────────────────

/** La clé telle qu'elle s'écrit dans une invitation et à côté du fichier : base64url de 32 octets. */
export function isDatasetKey(v: unknown): v is string {
  return fromBase64Url(v)?.length === TAILLE_CLE;
}

/** Une clé neuve, tirée au sort. */
export function newDatasetKey(): string {
  return toBase64Url(auHasard(TAILLE_CLE));
}

/** La clé que l'instance tient pour le jeu de données de son fichier, s'il en a une. */
export function datasetKey(store: LedgerStore): string | undefined {
  const cle = store.getLocal(CLE_DU_JEU);
  return isDatasetKey(cle) ? cle : undefined;
}

/** L'instance a-t-elle la clé de son jeu ? Sans elle, rien ne se synchronise. */
export function hasDatasetKey(store: LedgerStore): boolean {
  return datasetKey(store) !== undefined;
}

/** Le refus de synchroniser sans clé. */
export function noKey(): FormatRefused {
  return new FormatRefused('sans-cle', REFUSAL_MESSAGES['sans-cle']);
}

function requireKey(store: LedgerStore): string {
  const cle = datasetKey(store);
  if (!cle) throw noKey();
  return cle;
}

const tirer = (cle: string, etiquette: string, octets: number) => deriver(fromBase64Url(cle)!, etiquette, octets);

/** L'empreinte de la clé (`kid`) : 16 octets dérivés. */
export function keyFingerprint(cle: string): string {
  return toBase64Url(tirer(cle, ETIQUETTES.empreinte, 16));
}

/** Le salon du relais d'une clé : 32 octets dérivés, que les relais acceptent tels quels. */
export function roomOfKey(cle: string): string {
  return toBase64Url(tirer(cle, ETIQUETTES.salon, 32));
}

/** Le salon du relais du jeu ; refuse sans clé. */
export function relayRoom(store: LedgerStore): string {
  return roomOfKey(requireKey(store));
}

/** Où est un salon, et sous quel nom une instance y dépose (#673). */
export interface RelayRoom {
  /** L'adresse du salon : celle du relais, puis `/r/` et le salon. */
  url: string;
  /** Le `site` que voit le relais : un pseudonyme, le même à chaque fois dans ce salon, et qui ne dit rien de l'instance à qui n'a pas la clé. */
  site: string;
}

/** Le salon de cette clé au relais dont voici l'adresse, pour cette instance. */
export function roomAt(address: string, cle: string, siteId: string): RelayRoom {
  const relais = (URL.canParse(address) ? new URL(address).href : address).replace(/\/+$/, '');
  const url = `${relais}/r/${roomOfKey(cle)}`;
  return { url, site: toBase64Url(tirer(cle, `${ETIQUETTES.pseudonyme}\n${url}\n${siteId}`, 16)) };
}

/** Le salon du jeu de l'instance au relais dont voici l'adresse ; refuse sans clé. */
export function relayRoomAt(store: LedgerStore, address: string): RelayRoom {
  return roomAt(address, requireKey(store), store.siteId);
}

/** Le `kid` des enveloppes que ferme et ouvre l'instance ; refuse sans clé. */
export function keyId(store: LedgerStore): string {
  return keyFingerprint(requireKey(store));
}

// ── Les clés remplacées (#742) ────────────────────────────────────────────────────────────────

/** Les empreintes des clés remplacées : le salon d'une telle clé ne se lit plus, et personne n'y invite plus. */
export function replacedKeys(store: LedgerStore): string[] {
  try {
    const v = JSON.parse(store.getLocal(CLE_CLES_REMPLACEES) ?? '') as unknown;
    return Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string') : [];
  } catch {
    return [];
  }
}

/** Cette instance sait-elle que `cle` a été remplacée ? */
export function isKeyReplaced(store: LedgerStore, cle: string): boolean {
  const remplacees = replacedKeys(store);
  return remplacees.length > 0 && remplacees.includes(keyFingerprint(cle));
}

/** Retient que `cle` a été remplacée. */
export function noteKeyReplaced(store: LedgerStore, cle: string): void {
  if (!isKeyReplaced(store, cle)) store.setLocal(CLE_CLES_REMPLACEES, JSON.stringify([...replacedKeys(store), keyFingerprint(cle)]));
}

/** Retient les empreintes d'autres clés remplacées, sauf celle de la clé d'ici. */
export function noteReplacedFingerprints(store: LedgerStore, kids: readonly string[]): void {
  const cle = datasetKey(store);
  const ici = cle && keyFingerprint(cle);
  const [avant, neuves] = [replacedKeys(store), new Set(kids)];
  neuves.delete(ici ?? '');
  for (const k of avant) neuves.delete(k);
  if (neuves.size) store.setLocal(CLE_CLES_REMPLACEES, JSON.stringify([...avant, ...neuves]));
}

/** La clé que tient l'instance a-t-elle été remplacée ailleurs ? Il lui faut alors une nouvelle invitation. */
export function needsNewInvitation(store: LedgerStore): boolean {
  const cle = datasetKey(store);
  return cle !== undefined && isKeyReplaced(store, cle);
}

const cleDeChiffrement = (cle: string) => tirer(cle, ETIQUETTES.chiffrement, TAILLE_CLE);

// ── L'enveloppe ───────────────────────────────────────────────────────────────────────────────

/** Ce que le chiffrement authentifie avec le message : `format`, `v` et `kid`, un par ligne. */
const authentifie = (v: Envelope['v'], kid: string) => enc.encode(`${ENVELOPE_FORMAT}\n${v}\n${kid}`);

/** Ce que signe un auteur : la même chose, puis son `id`, puis les octets exacts du message, un par ligne. */
const signe = (kid: string, by: string, message: string) => enc.encode(`${ENVELOPE_FORMAT}\n${SIGNED_ENVELOPE_VERSION}\n${kid}\n${by}\n${message}`);

/** Fait passer des octets dans une compression ou une décompression. */
async function passer(octets: Uint8Array, par: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const sortie = par.writable.getWriter();
  const ecrit = sortie.write(octets as BufferSource).then(() => sortie.close());
  ecrit.catch(() => undefined); // la lecture ci-dessous rend la même erreur
  const morceaux: Uint8Array[] = [];
  const lecture = par.readable.getReader();
  for (let r = await lecture.read(); !r.done; r = await lecture.read()) morceaux.push(r.value);
  await ecrit;
  const tout = new Uint8Array(morceaux.reduce((n, m) => n + m.length, 0));
  let i = 0;
  for (const m of morceaux) {
    tout.set(m, i);
    i += m.length;
  }
  return tout;
}

/** Met un message sous enveloppe, avec la clé du jeu ; refuse sans clé. */
export async function sealMessage(store: LedgerStore, message: unknown): Promise<Envelope> {
  return sealWithKey(store, requireKey(store), message);
}

/**
 * Met un message sous enveloppe, avec cette clé ; signé par l'instance si elle tient une liste de membres, ou si `signed` le
 * dit : l'ancien salon d'un jeu d'avant le groupe n'est lu que par des appareils qui ne lisent que `v: 1` (#933).
 */
export async function sealWithKey(store: LedgerStore, cle: string, message: unknown, signed = holdsMemberList(store)): Promise<Envelope> {
  const contenu = JSON.stringify(message);
  if (!signed) return fermerContenu(cle, ENVELOPE_VERSION, contenu);
  return sealSigned(cle, { by: instanceIdentity(store).id, sign: (octets) => signer(store, octets) }, contenu);
}

/** Qui signe : son `id`, et sa signature d'octets. */
export interface Author {
  by: string;
  sign(octets: Uint8Array): string;
}

/** Met sous enveloppe `v: 2`, avec cette clé, un message déjà en JSON, signé par cet auteur. */
export function sealSigned(cle: string, { by, sign }: Author, message: string): Promise<Envelope> {
  return fermerContenu(cle, SIGNED_ENVELOPE_VERSION, JSON.stringify({ by, sig: sign(signe(keyFingerprint(cle), by, message)), message }));
}

/** Ferme un contenu dans cette version de l'enveloppe. L'`iv` est neuf à chaque fois. */
async function fermerContenu(cle: string, v: Envelope['v'], contenu: string): Promise<Envelope> {
  const kid = keyFingerprint(cle);
  const clair = await passer(enc.encode(contenu), new CompressionStream('deflate-raw'));
  const { iv, blob } = await chiffrer(cleDeChiffrement(cle), authentifie(v, kid), clair);
  return { format: ENVELOPE_FORMAT, v, kid, iv: toBase64Url(iv), blob: toBase64Url(blob) };
}

/** Le contenu d'un `iv` et d'un `blob` que cette clé a fermés dans cette version de l'enveloppe, tels quels ; `undefined` sinon. */
async function lireMessage(cle: string, v: Envelope['v'], iv: unknown, blob: unknown): Promise<{ message: unknown } | undefined> {
  const [i, b] = [fromBase64Url(iv), fromBase64Url(blob)];
  if (!i || !b) return undefined;
  const clair = await dechiffrer(cleDeChiffrement(cle), authentifie(v, keyFingerprint(cle)), { iv: i, blob: b });
  if (!clair) return undefined;
  try {
    return { message: JSON.parse(dec.decode(await passer(clair, new DecompressionStream('deflate-raw')))) as unknown };
  } catch {
    return undefined;
  }
}

/** Une enveloppe ouverte : son message ; ou, entre membres, ce que son auteur a signé, à juger (`readOpened`). */
export type Opened = { message: unknown; signed?: undefined } | { signed: SignedMessage; message?: undefined };

/**
 * Le message que porte une enveloppe reçue. Tout ce qui n'est pas une enveloppe intacte, fermée avec la
 * clé d'ici et, dans un groupe, signée par un de ses membres, se refuse en disant pourquoi et quoi faire
 * (`FormatRefused`), avant toute écriture.
 */
export async function openMessage(store: LedgerStore, recu: unknown): Promise<unknown> {
  return readOpened(store, await openEnvelope(store, recu)).message;
}

/** Le message d'une enveloppe ouverte, si l'instance croit son auteur ; `author`, dans un groupe, et `members`, la liste qu'il porte et qui se lit. Rien ne s'en retient. */
export function readOpened(store: LedgerStore, opened: Opened): { message: unknown; author?: MessageAuthor; members?: MemberList } {
  const list = memberList(store);
  if (!list && !opened.signed) return opened;
  // La liste est née, ou s'est oubliée, pendant que l'enveloppe s'ouvrait.
  if (!list || !opened.signed) throw list ? sansSignature() : abimee();
  const t = trust(list, opened.signed);
  if (t.status === 'damaged') throw abimee();
  if (t.status !== 'known') throw new FormatRefused('inconnu', REFUSAL_MESSAGES.inconnu);
  return t;
}

/**
 * Ce qu'un auteur, à juger, a signé dans une enveloppe `v: 2` fermée avec cette clé ; pour ce qui n'est pas sous la clé du jeu (#933).
 * Refuse (`FormatRefused`) le reste : `etranger`, `recent`, `autre-cle` ou `abime`.
 */
export async function openSigned(cle: string, recu: unknown): Promise<SignedMessage> {
  const e = (recu ?? {}) as Record<string, unknown>;
  if (e['format'] !== ENVELOPE_FORMAT) throw new FormatRefused('etranger', ETRANGER);
  if (typeof e['v'] === 'number' && e['v'] > SIGNED_ENVELOPE_VERSION) throw new FormatRefused('recent', PLUS_RECENTE);
  const kid = keyFingerprint(cle);
  if (e['kid'] !== kid) throw new FormatRefused('autre-cle', REFUSAL_MESSAGES['autre-cle']);
  const ouvert = e['v'] === SIGNED_ENVELOPE_VERSION ? await lireMessage(cle, SIGNED_ENVELOPE_VERSION, e['iv'], e['blob']) : undefined;
  if (!ouvert) throw abimee();
  return lireSigne(kid, ouvert.message);
}

const abimee = () => new FormatRefused('abime', REFUSAL_MESSAGES.abime);
const sansSignature = () => new FormatRefused('ancien', SANS_SIGNATURE);

/** Ce qu'un auteur a signé, tel que le porte le contenu d'une enveloppe `v: 2`. */
function lireSigne(kid: string, contenu: unknown): SignedMessage {
  const { by, sig, message } = (contenu ?? {}) as Record<string, unknown>;
  if (typeof by !== 'string' || !estUneSignature(sig) || typeof message !== 'string') throw abimee();
  return { by, sig, message, signed: signe(kid, by, message) };
}

/** Ouvre une enveloppe reçue. Refuse comme `openMessage`, sans juger encore l'auteur : au relais, un autre dépôt peut le faire connaître. */
export async function openEnvelope(store: LedgerStore, recu: unknown): Promise<Opened> {
  const cle = requireKey(store);
  const groupe = holdsMemberList(store);
  const version = groupe ? SIGNED_ENVELOPE_VERSION : ENVELOPE_VERSION;
  const refus = (r: 'abime' | 'autre-cle' | 'etranger') => new FormatRefused(r, r === 'etranger' ? ETRANGER : REFUSAL_MESSAGES[r]);
  if (!recu || typeof recu !== 'object' || Array.isArray(recu)) throw refus('etranger');
  const e = recu as Record<string, unknown>;
  const enEnveloppe = e['format'] === ENVELOPE_FORMAT || (typeof e['iv'] === 'string' && typeof e['blob'] === 'string');
  if (!enEnveloppe) {
    const f = e['format'];
    // En clair : un message d'avant l'enveloppe, ou du journal d'avant D58, dont les messages n'avaient pas de format.
    if (f === 'tirelire-etat' || f === 'tirelire-changes' || (f === undefined && typeof e['type'] === 'string')) throw new FormatRefused('ancien', EN_CLAIR);
    throw refus('etranger');
  }
  const kid = keyFingerprint(cle);
  // Ce que la clé d'ici a fermé se reconnaît au chiffrement : si l'en-tête dit autre chose, il a été changé.
  for (const v of groupe ? [SIGNED_ENVELOPE_VERSION, ENVELOPE_VERSION] as const : [ENVELOPE_VERSION] as const) {
    const ouvert = await lireMessage(cle, v, e['iv'], e['blob']);
    if (!ouvert) continue;
    if (e['format'] !== ENVELOPE_FORMAT || e['v'] !== v || e['kid'] !== kid) throw refus('abime');
    if (!groupe) return ouvert;
    if (v === ENVELOPE_VERSION) throw sansSignature();
    return { signed: lireSigne(kid, ouvert.message) };
  }
  if (e['format'] !== ENVELOPE_FORMAT) throw refus(e['kid'] === kid ? 'abime' : 'etranger');
  if (typeof e['v'] === 'number' && e['v'] > version) throw new FormatRefused('recent', PLUS_RECENTE);
  // Avec une autre clé, une enveloppe d'avant le groupe se dit de même.
  if (groupe && e['v'] === ENVELOPE_VERSION && typeof e['kid'] === 'string' && e['kid'] !== kid) throw sansSignature();
  if (e['v'] !== version || typeof e['kid'] !== 'string' || e['kid'] === kid) throw refus('abime');
  if (groupe && outdatedKeys(store).includes(e['kid'])) throw new FormatRefused('autre-cle', CLE_D_AVANT);
  throw refus('autre-cle');
}

const CLE_D_AVANT =
  'Ce paquet est fermé avec une clé remplacée depuis. Donnez d’abord à l’autre appareil l’annonce de la clé changée, puis demandez-lui un nouveau paquet. Rien n’a été écrit.';

const SANS_SIGNATURE =
  'L’autre appareil n’est pas de confiance ici : son message n’est signé par personne. Mettez à jour Tirelire sur l’autre appareil, ou faites-le approuver. Rien n’a été écrit.';
const ETRANGER = 'Ce n’est pas un paquet de synchronisation Tirelire. Rien n’a été écrit.';
const EN_CLAIR =
  'Le paquet vient d’une version antérieure de Tirelire, qui n’en chiffrait pas le contenu : mettez à jour Tirelire sur l’autre appareil, puis invitez-le depuis celui-ci. Rien n’a été écrit.';
const PLUS_RECENTE = `Le paquet vient d’une version plus récente de Tirelire : ${LIEU.mettezAJour}. Rien n’a été écrit.`;
