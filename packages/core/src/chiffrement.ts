/**
 * Le chiffrement de Tirelire, une fois pour tous ses usages : l'enveloppe des échanges (`enveloppe.ts`, #740),
 * ce que l'appareil garde d'un profil (`cle-profil.ts`, #903) et les fichiers que l'on enregistre
 * (`fichier-chiffre.ts`, #940). La signature du jeton de la banque (`banque.ts`, #1000) y prend aussi la cryptographie
 * du navigateur. Des clés dérivées par HKDF-SHA-256, chacune avec son
 * étiquette ; AES-256-GCM, un `iv` neuf à chaque fois ; base64url pour ce qui s'écrit en texte.
 *
 * Deux voies chiffrent de même, et chacune lit ce que l'autre a écrit : celle du navigateur, asynchrone, et une
 * synchrone, plus lente, pour ce qui doit finir avant que la page ne se ferme (#675).
 */
import { gcm } from '@noble/ciphers/aes';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha2';

export const enc = new TextEncoder();
export const TAILLE_CLE = 32;
export const TAILLE_IV = 12;

/** Des octets tirés du hasard cryptographique. */
export const auHasard = (octets: number): Uint8Array => globalThis.crypto.getRandomValues(new Uint8Array(octets));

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

/** Ce que cette étiquette tire d'un secret : deux étiquettes donnent deux valeurs sans rapport. */
export const deriver = (secret: Uint8Array, etiquette: string, octets: number): Uint8Array => hkdf(sha256, secret, undefined, enc.encode(etiquette), octets);

/** Un chiffré : son `iv`, et le contenu chiffré suivi de sa marque d'authenticité. */
export interface Chiffre {
  iv: Uint8Array;
  blob: Uint8Array;
}

/** La cryptographie de l'environnement, ou le refus que l'appelant donne pour son usage. */
export function webCrypto(indisponible: string): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error(indisponible);
  return s;
}

async function cleAes(cle: Uint8Array, usage: 'encrypt' | 'decrypt'): Promise<{ s: SubtleCrypto; aes: CryptoKey }> {
  const s = webCrypto('Le chiffrement n’est pas disponible ici : ouvrez Tirelire par une adresse en https://. Rien n’a été écrit ni envoyé.');
  return { s, aes: await s.importKey('raw', cle as BufferSource, 'AES-GCM', false, [usage]) };
}

/** Chiffre avec cette clé de 32 octets ; `authentifie` n'est pas chiffré, mais il faudra le redonner tel quel. */
export async function chiffrer(cle: Uint8Array, authentifie: Uint8Array, clair: Uint8Array): Promise<Chiffre> {
  const iv = auHasard(TAILLE_IV);
  const { s, aes } = await cleAes(cle, 'encrypt');
  const blob = await s.encrypt({ name: 'AES-GCM', iv: iv as BufferSource, additionalData: authentifie as BufferSource }, aes, clair as BufferSource);
  return { iv, blob: new Uint8Array(blob) };
}

/** Le contenu, ou `undefined` si cette clé ne l'a pas fermé tel quel, avec ce même `authentifie`. */
export async function dechiffrer(cle: Uint8Array, authentifie: Uint8Array, { iv, blob }: Chiffre): Promise<Uint8Array | undefined> {
  if (iv.length !== TAILLE_IV) return undefined;
  const { s, aes } = await cleAes(cle, 'decrypt');
  try {
    return new Uint8Array(await s.decrypt({ name: 'AES-GCM', iv: iv as BufferSource, additionalData: authentifie as BufferSource }, aes, blob as BufferSource));
  } catch {
    return undefined;
  }
}

/** `chiffrer`, fini avant de rendre la main. */
export function chiffrerSync(cle: Uint8Array, authentifie: Uint8Array, clair: Uint8Array): Chiffre {
  const iv = auHasard(TAILLE_IV);
  return { iv, blob: gcm(cle, iv, authentifie).encrypt(clair) };
}

/** `dechiffrer`, fini avant de rendre la main. */
export function dechiffrerSync(cle: Uint8Array, authentifie: Uint8Array, { iv, blob }: Chiffre): Uint8Array | undefined {
  if (iv.length !== TAILLE_IV) return undefined;
  try {
    return gcm(cle, iv, authentifie).decrypt(blob);
  } catch {
    return undefined;
  }
}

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

/** Compresse (deflate-raw) : ce qui se chiffre se compresse avant. */
export const compresser = (octets: Uint8Array): Promise<Uint8Array> => passer(octets, new CompressionStream('deflate-raw'));

/** Le contraire de `compresser` ; lève une erreur sur ce qui n'en vient pas. */
export const decompresser = (octets: Uint8Array): Promise<Uint8Array> => passer(octets, new DecompressionStream('deflate-raw'));
