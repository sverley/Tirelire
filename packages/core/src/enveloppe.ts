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
 */
import { LIEU } from '#lieu';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha2';
import { CLE_CLES_REMPLACEES, CLE_DU_JEU } from './sauvegarde.js';
import { FormatRefused, REFUSAL_MESSAGES, type LedgerStore } from './store.js';

/** Marqueur des enveloppes. */
export const ENVELOPE_FORMAT = 'tirelire-enveloppe';
/** Version de l'enveloppe. */
export const ENVELOPE_VERSION = 1;

/** Ce qui voyage, par les trois voies. */
export interface Envelope {
  format: typeof ENVELOPE_FORMAT;
  v: typeof ENVELOPE_VERSION;
  /** L'empreinte de la clé qui l'a fermée. */
  kid: string;
  iv: string;
  blob: string;
}

const TAILLE_CLE = 32;
const ETIQUETTES = { salon: 'tirelire/salon/v1', chiffrement: 'tirelire/chiffrement/v1', empreinte: 'tirelire/empreinte/v1', pseudonyme: 'tirelire/pseudonyme/v1' } as const;

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: true });

/** Base64url sans remplissage (RFC 4648, § 5). */
export function toBase64Url(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Les octets d'un base64url, ou `undefined` si ce n'en est pas l'écriture exacte : un caractère changé ne
 * passe pas inaperçu, même quand il ne porte que des bits perdus.
 */
export function fromBase64Url(s: unknown): Uint8Array | undefined {
  if (typeof s !== 'string' || !/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) return undefined;
  const b = Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  return toBase64Url(b) === s ? b : undefined;
}

function subtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('Le chiffrement n’est pas disponible ici : ouvrez Tirelire par une adresse en https://. Rien n’a été écrit ni envoyé.');
  return s;
}

// ── La clé ────────────────────────────────────────────────────────────────────────────────────

/** La clé telle qu'elle s'écrit dans une invitation et à côté du fichier : base64url de 32 octets. */
export function isDatasetKey(v: unknown): v is string {
  return fromBase64Url(v)?.length === TAILLE_CLE;
}

/** Une clé neuve, tirée au sort. */
export function newDatasetKey(): string {
  return toBase64Url(globalThis.crypto.getRandomValues(new Uint8Array(TAILLE_CLE)));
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

const deriver = (cle: string, etiquette: string, octets: number) => hkdf(sha256, fromBase64Url(cle)!, undefined, enc.encode(etiquette), octets);

/** L'empreinte de la clé (`kid`) : 16 octets dérivés. */
export function keyFingerprint(cle: string): string {
  return toBase64Url(deriver(cle, ETIQUETTES.empreinte, 16));
}

/** Le salon du relais d'une clé : 32 octets dérivés, que les relais acceptent tels quels. */
export function roomOfKey(cle: string): string {
  return toBase64Url(deriver(cle, ETIQUETTES.salon, 32));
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
  return { url, site: toBase64Url(deriver(cle, `${ETIQUETTES.pseudonyme}\n${url}\n${siteId}`, 16)) };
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
function replacedKeys(store: LedgerStore): string[] {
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

/** La clé que tient l'instance a-t-elle été remplacée ailleurs ? Il lui faut alors une nouvelle invitation. */
export function needsNewInvitation(store: LedgerStore): boolean {
  const cle = datasetKey(store);
  return cle !== undefined && isKeyReplaced(store, cle);
}

const cleAes = (cle: string, usage: 'encrypt' | 'decrypt') =>
  subtle().importKey('raw', deriver(cle, ETIQUETTES.chiffrement, 32) as BufferSource, 'AES-GCM', false, [usage]);

// ── L'enveloppe ───────────────────────────────────────────────────────────────────────────────

/** Ce que le chiffrement authentifie avec le message : `format`, `v` et `kid`, un par ligne. */
const authentifie = (kid: string) => enc.encode(`${ENVELOPE_FORMAT}\n${ENVELOPE_VERSION}\n${kid}`) as BufferSource;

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
  return sealWithKey(requireKey(store), message);
}

/** Met un message sous enveloppe, avec cette clé. L'`iv` est neuf à chaque fois. */
export async function sealWithKey(cle: string, message: unknown): Promise<Envelope> {
  const kid = keyFingerprint(cle);
  const clair = await passer(enc.encode(JSON.stringify(message)), new CompressionStream('deflate-raw'));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const blob = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: authentifie(kid) }, await cleAes(cle, 'encrypt'), clair as BufferSource);
  return { format: ENVELOPE_FORMAT, v: ENVELOPE_VERSION, kid, iv: toBase64Url(iv), blob: toBase64Url(new Uint8Array(blob)) };
}

/** Le message d'un `iv` et d'un `blob` que cette clé a fermés, tels quels ; `undefined` sinon. */
async function dechiffrer(cle: string, iv: unknown, blob: unknown): Promise<{ message: unknown } | undefined> {
  const [i, b] = [fromBase64Url(iv), fromBase64Url(blob)];
  if (i?.length !== 12 || !b) return undefined;
  const aes = await cleAes(cle, 'decrypt');
  try {
    const clair = await subtle().decrypt({ name: 'AES-GCM', iv: i as BufferSource, additionalData: authentifie(keyFingerprint(cle)) }, aes, b as BufferSource);
    return { message: JSON.parse(dec.decode(await passer(new Uint8Array(clair), new DecompressionStream('deflate-raw')))) as unknown };
  } catch {
    return undefined;
  }
}

/**
 * Le message que porte une enveloppe reçue. Tout ce qui n'est pas une enveloppe intacte, fermée avec la
 * clé d'ici, se refuse en disant pourquoi et quoi faire (`FormatRefused`), avant toute écriture.
 */
export async function openMessage(store: LedgerStore, recu: unknown): Promise<unknown> {
  const cle = requireKey(store);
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
  const ouvert = await dechiffrer(cle, e['iv'], e['blob']);
  if (ouvert && e['format'] === ENVELOPE_FORMAT && e['v'] === ENVELOPE_VERSION && e['kid'] === kid) return ouvert.message;
  if (ouvert) throw refus('abime');
  if (e['format'] !== ENVELOPE_FORMAT) throw refus(e['kid'] === kid ? 'abime' : 'etranger');
  if (typeof e['v'] === 'number' && e['v'] > ENVELOPE_VERSION) throw new FormatRefused('recent', PLUS_RECENTE);
  if (e['v'] !== ENVELOPE_VERSION || typeof e['kid'] !== 'string' || e['kid'] === kid) throw refus('abime');
  throw refus('autre-cle');
}

const ETRANGER = 'Ce n’est pas un paquet de synchronisation Tirelire. Rien n’a été écrit.';
const EN_CLAIR =
  'Le paquet vient d’une version antérieure de Tirelire, qui n’en chiffrait pas le contenu : mettez à jour Tirelire sur l’autre appareil, puis invitez-le depuis celui-ci. Rien n’a été écrit.';
const PLUS_RECENTE = `Le paquet vient d’une version plus récente de Tirelire : ${LIEU.mettezAJour}. Rien n’a été écrit.`;
