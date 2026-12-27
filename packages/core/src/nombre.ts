/**
 * Le nombre que l'on compare avant d'approuver (#933) : huit chiffres tirés des deux clés publiques de qui demande à entrer et
 * du secret de l'invitation. Qui voudrait se faire passer pour lui devrait trouver une identité qui donne le même, avant la
 * fin de l'invitation : le calcul est donc long, et occupe 64 Mio de mémoire, ce qu'une carte graphique ne multiplie guère.
 *
 * Il ne passe pas par le navigateur : les mêmes entrées donnent le même nombre partout (C2). Ce que coûte la recherche, et sa
 * limite, sont dans `docs/synchronisation.md`.
 */
import { scrypt } from '@noble/hashes/scrypt';
import { fromBase64Url } from './chiffrement.js';

/** scrypt (RFC 7914) : N × r × 128 octets de mémoire, 64 Mio. */
const REGLAGES = { N: 2 ** 16, r: 8, p: 1, dkLen: 8 };
const CHIFFRES = 8;

/** Le nombre de cette identité pour cette invitation, zéros de tête compris. */
export function entryNumber(secret: string, sign: string, seal: string): string {
  const identite = new Uint8Array([...fromBase64Url(sign)!, ...fromBase64Url(seal)!]);
  const tire = scrypt(identite, fromBase64Url(secret)!, REGLAGES);
  return String(new DataView(tire.buffer, tire.byteOffset).getBigUint64(0) % 10n ** BigInt(CHIFFRES)).padStart(CHIFFRES, '0');
}
