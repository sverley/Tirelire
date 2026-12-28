/**
 * Les textes que l'on copie d'un appareil à l'autre, ou que porte un QR code : une étiquette, puis du JSON (UTF-8) en
 * base64url. Une invitation, la réponse d'une mise en relation directe (#31), la demande d'entrer dans un groupe et ce qu'on y
 * répond (#933). L'écriture exacte est dans `docs/synchronisation.md`.
 */
import { sha256 } from '@noble/hashes/sha2';
import { enc, fromBase64Url, toBase64Url } from './chiffrement.js';

/** Ce qui précède, dans une adresse, le texte codé d'une invitation. */
export const INVITATION_HASH = '#rejoindre=';
/** Ce qui précède le texte codé d'une réponse, en direct. */
export const ANSWER_HASH = '#reponse=';
/** Ce qui précède le texte codé d'une demande d'entrer, et celui de sa réponse. */
export const ENTRY_HASH = '#entree=';
export const WELCOME_HASH = '#accueil=';
/** Ce qui précède le texte codé de l'annonce d'une clé changée (#923). */
export const KEY_HASH = '#cle=';

/** Le texte de cette valeur. `adresse` : celle qui le précède, sans ce qu'elle porterait après « # ». */
export const enTexte = (etiquette: string, valeur: unknown, adresse = ''): string => adresse.replace(/#.*$/s, '') + etiquette + toBase64Url(enc.encode(JSON.stringify(valeur)));

/** Ce que code un texte de cette étiquette, `lu` absent s'il est tronqué ou abîmé ; rien si ce n'en est pas un. Ce qui précède l'étiquette, les espaces et les retours à la ligne ne comptent pas. */
export function decoder(etiquette: string, texte: string): { lu?: unknown } | undefined {
  const t = texte.replace(/\s+/g, '');
  const i = t.indexOf(etiquette);
  if (i < 0) return undefined;
  try {
    return { lu: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(fromBase64Url(t.slice(i + etiquette.length)))) as unknown };
  } catch {
    return {};
  }
}

const NOMS: ReadonlyArray<[string, string]> = [
  [INVITATION_HASH, 'une invitation'],
  [ANSWER_HASH, 'la réponse d’une connexion directe'],
  [ENTRY_HASH, 'une demande d’entrer'],
  [WELCOME_HASH, 'la réponse à une demande d’entrer'],
  [KEY_HASH, 'l’annonce d’une clé changée'],
  ['"tirelire-enveloppe"', 'un paquet de données'],
];

/** Ce qu'est ce texte, s'il en est un de Tirelire. */
export const quelTexte = (texte: string): string | undefined => NOMS.find(([marque]) => texte.replace(/\s+/g, '').includes(marque))?.[1];

/** L'empreinte d'un texte : les 16 premiers octets de son SHA-256, en base64url. */
export const empreinteDe = (texte: string): string => toBase64Url(sha256(enc.encode(texte)).subarray(0, 16));
