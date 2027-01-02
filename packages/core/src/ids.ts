/**
 * Identifiants.
 *  - `uuidv7()` pour tout ce que l'utilisateur crée : aléatoire mais ordonné dans le temps.
 *  - `uuidv4()` pour l'identité d'un jeu de données : aléatoire, sans date (D100, #671).
 *  - `operationKey()` pour les opérations importées : déterministe à partir des données
 *    de la banque, donc identique sur tous les appareils qui importent le même relevé.
 *  - `partKey()` pour les parts que l'application établit à la place de l'utilisateur : déterministe
 *    à partir de l'opération et de la place de la part, donc identique sur toutes les instances qui
 *    établissent la même ventilation de la même opération (D09, amendé par #557).
 *  - `flowVersionKey()` pour la version d'un flux qu'ouvre sa correction (#676) : déterministe à partir
 *    du flux et du jour où elle s'ouvre.
 *  - `needVersionKey()` de même pour la version d'un besoin qui succède à une autre (#848).
 */
import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex } from '@noble/hashes/utils';
import type { Cents, ISODate } from './model.js';

function randomBytes(n: number): Uint8Array {
  const b = new Uint8Array(n);
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (!c?.getRandomValues) throw new Error('crypto.getRandomValues indisponible');
  c.getRandomValues(b);
  return b;
}

/** La source d'identifiants d'un geste en cours, s'il en a une (`withIdSource`). */
let idSource: (() => string) | undefined;

/**
 * Fait `f` en donnant à chaque identifiant neuf qu'il crée sans instant (`uuidv7()`) la valeur que
 * rend `next` : la ligne de commande refait un geste à sa validation avec les mêmes identifiants
 * qu'à sa proposition (#526, #527). Rien d'autre ne change.
 */
export function withIdSource<T>(next: () => string, f: () => T): T {
  const before = idSource;
  idSource = next;
  try {
    return f();
  } finally {
    idSource = before;
  }
}

/** UUID v7 (RFC 9562) : 48 bits de temps en ms, puis aléatoire. */
export function uuidv7(now?: number): string {
  if (now === undefined && idSource) return idSource();
  now ??= Date.now();
  const b = randomBytes(16);
  const t = BigInt(now);
  b[0] = Number((t >> 40n) & 0xffn);
  b[1] = Number((t >> 32n) & 0xffn);
  b[2] = Number((t >> 24n) & 0xffn);
  b[3] = Number((t >> 16n) & 0xffn);
  b[4] = Number((t >> 8n) & 0xffn);
  b[5] = Number(t & 0xffn);
  b[6] = (b[6]! & 0x0f) | 0x70;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = bytesToHex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** UUID v4 (RFC 9562), en minuscules : tout aléatoire. */
export function uuidv4(): string {
  const b = randomBytes(16);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = bytesToHex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** L'identité d'un jeu de données (D100) : un UUID v4 en minuscules, et rien d'autre. */
export function estIdentiteDeJeu(v: unknown): v is string {
  return typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
}

/**
 * Ce qu'un libellé bancaire porte de propre à un achat : la date écrite et le numéro de carte masqué.
 * `normalizeLabel` les retire, donc la clé les ignore (D09) ; le détecteur de doublons probables les
 * lit (`importer.ts`). Les motifs s'appliquent au libellé en majuscules, sans accents.
 */
export const DATE_DANS_LIBELLE = /\b\d{2}[\/.-]\d{2}(?:[\/.-]\d{2,4})?\b/g; // 02/09, 04/08/26
export const CARTE_DANS_LIBELLE = /\b(?:CARTE|CB|CARD)\s*[X*]+\d{2,}\b/g; // « CARTE X1234 »
export const NUMERO_CARTE_SEUL = /\bX\d{4}\b/g;

/**
 * Normalisation d'un libellé bancaire pour la clé et le rapprochement :
 * majuscules sans accents, numéros de carte et dates incluses retirés,
 * espaces réduits.
 */
export function normalizeLabel(label: string): string {
  return label
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(DATE_DANS_LIBELLE, ' ')
    .replace(CARTE_DANS_LIBELLE, ' ')
    .replace(NUMERO_CARTE_SEUL, ' ')
    .replace(/\b\d{6,}[A-Z]?\b/g, ' ') // numéros de référence
    .replace(/[^A-Z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Clé déterministe d'une opération importée (D09) : `op_` suivi de 16 hexadécimaux, soit les
 * 64 premiers bits d'un SHA-256. `rank` distingue les opérations strictement identiques du même
 * jour dans un relevé (0, 1, 2…) ; il n'entre que dans la clé et ne se garde pas.
 */
export function operationKey(
  accountId: string,
  date: ISODate,
  amount: Cents,
  normalizedLabel: string,
  rank: number,
): string {
  const material = [accountId, date, String(amount), normalizedLabel, String(rank)].join('');
  return 'op_' + bytesToHex(sha256(new TextEncoder().encode(material))).slice(0, 16);
}

/**
 * Identité d'un compte créé d'après le numéro que la banque donne, normalisé (#1086) : deux instances qui créent, chacune de
 * son côté, le compte de ce numéro écrivent la même ligne.
 */
export function bankAccountId(number: string): string {
  return 'acc_' + bytesToHex(sha256(new TextEncoder().encode(number))).slice(0, 16);
}

/**
 * Identité d'un compte créé d'un fichier qui n'en donne pas le numéro (D09, #1096) : de son nom et de sa banque, tels
 * qu'ils se comparent (`foldName`), séparés par U+001F, et du numéro qu'il donne quand il est trop court pour désigner le
 * compte à lui seul. Elle ne se confond pas avec celle d'un numéro.
 */
export function fileAccountId(name: string, bank: string, shortNumber?: string): string {
  return 'acc_' + bytesToHex(sha256(new TextEncoder().encode([name, bank, ...(shortNumber ? [shortNumber] : [])].join('\u001f')))).slice(0, 16);
}

/**
 * Identité d'une catégorie créée d'un fichier (D09, #1097) : `cat_` suivi des 16 premiers hexadécimaux du SHA-256 de la
 * catégorie et de la sous-catégorie que le fichier donne, telles qu'elles se comparent (`foldName`), vides si elles
 * manquent, séparées par U+001F. Deux instances qui importent le même fichier écrivent ainsi la même ligne.
 */
export function fileCategoryId(category: string, subcategory: string): string {
  return 'cat_' + bytesToHex(sha256(new TextEncoder().encode([category, subcategory].join('\u001f')))).slice(0, 16);
}

/**
 * Identité d'une part qu'établit l'application à la place de l'utilisateur (D09, amendé par #557) :
 * la ventilation d'un flux ou d'une saisie que reprend une opération, celle d'un automatisme. `part_`
 * suivi des 16 premiers hexadécimaux du SHA-256 de l'identifiant de l'opération et de la place de la
 * part, séparés par U+001F. La place est le rang de la part dans la ventilation calculée (0, 1, 2…),
 * ou, pour une ventilation recopiée d'une saisie, l'identifiant de la part recopiée. Deux instances
 * qui établissent la même ventilation de la même opération écrivent ainsi les mêmes lignes, que la
 * fusion reconnaît sans conflit (D58). Ce que l'utilisateur saisit ou décide garde `uuidv7()`.
 */
export function partKey(operationId: string, place: number | string): string {
  const material = [operationId, String(place)].join('\u001f');
  return 'part_' + bytesToHex(sha256(new TextEncoder().encode(material))).slice(0, 16);
}

/**
 * Identité de la version d'un flux ouverte par « à partir de la période suivante » (D24, D51, #676) : `flow_`
 * suivi des 16 premiers hexadécimaux du SHA-256 de l'identifiant du flux qu'elle remplace, du jour où elle s'ouvre
 * et d'un rang — 0, sauf si une ligne porte déjà cet identifiant —, séparés par U+001F.
 */
export function flowVersionKey(flowId: string, from: ISODate, rank = 0): string {
  const material = [flowId, from, String(rank)].join('\u001f');
  return 'flow_' + bytesToHex(sha256(new TextEncoder().encode(material))).slice(0, 16);
}

/**
 * Identité de la version d'un besoin qui succède à une autre (D50, D51, #848) : `need_` suivi des 16 premiers
 * hexadécimaux du SHA-256 de l'identifiant du besoin qu'elle remplace, du jour où elle s'ouvre et d'un rang — 0,
 * sauf si une ligne vivante porte déjà cet identifiant —, séparés par U+001F. Deux instances qui révisent le même besoin
 * pour la même période écrivent ainsi la même ligne, et la fusion montre le conflit (D58).
 */
export function needVersionKey(needId: string, from: ISODate, rank = 0): string {
  const material = [needId, from, String(rank)].join('\u001f');
  return 'need_' + bytesToHex(sha256(new TextEncoder().encode(material))).slice(0, 16);
}

export function sha256Hex(s: string | Uint8Array): string {
  return bytesToHex(sha256(typeof s === 'string' ? new TextEncoder().encode(s) : s));
}
