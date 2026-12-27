/**
 * L'identité d'une instance dans le groupe d'un jeu de données (#932, conception #921) : un secret de 32 octets
 * tirés au sort, dont dérivent une clé de signature Ed25519 et une clé pour recevoir X25519. `id` est l'empreinte
 * de leurs deux parties publiques : le connaître ne dit rien du secret, et nul ne peut le prendre sans lui.
 *
 * Le secret reste dans l'état de l'instance, à côté du fichier (D58), et rien d'ici ne le rend : ni une valeur, ni une
 * erreur. Les courbes ne passent pas par le chiffrement du navigateur, qui ne les connaît pas partout (C2) :
 * les mêmes entrées donnent les mêmes octets. L'écriture exacte est dans `docs/synchronisation.md`.
 */
import { ed25519, x25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha2';
import { auHasard, deriver, fromBase64Url, TAILLE_CLE, toBase64Url } from './chiffrement.js';
import { CLE_SECRET_IDENTITE } from './sauvegarde.js';
import type { LedgerStore } from './store.js';

const ETIQUETTES = { signature: 'tirelire/signature/v1', reception: 'tirelire/reception/v1' } as const;

/** La taille d'un `id`, en octets. */
const TAILLE_ID = 16;
const TAILLE_SIGNATURE = 64;

/** La partie publique d'une identité, celle que les autres membres connaissent. En base64url. */
export interface PublicIdentity {
  /** L'empreinte des deux clés publiques : 16 octets. */
  id: string;
  /** La clé publique de signature, Ed25519 : 32 octets. */
  sign: string;
  /** La clé publique pour recevoir, X25519 : 32 octets. */
  seal: string;
}

/** Les octets de ce base64url s'il en code autant, ou `undefined`. */
const octetsDe = (v: unknown, taille: number): Uint8Array | undefined => {
  const b = fromBase64Url(v);
  return b?.length === taille ? b : undefined;
};

/** Est-ce l'écriture d'un `id` ? */
export const estUnId = (v: unknown): v is string => octetsDe(v, TAILLE_ID) !== undefined;

/** L'`id` de deux clés publiques : les 16 premiers octets du SHA-256 de `sign` puis `seal` ; rien si l'une n'en est pas une. */
export function idOfKeys(sign: unknown, seal: unknown): string | undefined {
  const [s, r] = [octetsDe(sign, TAILLE_CLE), octetsDe(seal, TAILLE_CLE)];
  if (!s || !r) return undefined;
  return toBase64Url(sha256.create().update(s).update(r).digest().subarray(0, TAILLE_ID));
}

/** Le secret de l'instance, tiré au sort la première fois. Il ne sort pas de ce module. */
function secretDe(store: LedgerStore): Uint8Array {
  const garde = octetsDe(store.getLocal(CLE_SECRET_IDENTITE), TAILLE_CLE);
  if (garde) return garde;
  const neuf = auHasard(TAILLE_CLE);
  store.setLocal(CLE_SECRET_IDENTITE, toBase64Url(neuf));
  return neuf;
}

function publique(secret: Uint8Array): PublicIdentity {
  const sign = toBase64Url(ed25519.getPublicKey(deriver(secret, ETIQUETTES.signature, TAILLE_CLE)));
  const seal = toBase64Url(x25519.getPublicKey(deriver(secret, ETIQUETTES.reception, TAILLE_CLE)));
  return { id: idOfKeys(sign, seal)!, sign, seal };
}

/** L'identité de l'instance pour le jeu qu'elle tient, tirée au sort la première fois qu'on la demande ; sa partie publique seule. */
export function instanceIdentity(store: LedgerStore): PublicIdentity {
  return publique(secretDe(store));
}

/** Signe ces octets au nom de l'instance. */
export function signer(store: LedgerStore, octets: Uint8Array): string {
  return toBase64Url(ed25519.sign(octets, deriver(secretDe(store), ETIQUETTES.signature, TAILLE_CLE)));
}

/** Cette signature est-elle celle de ces octets par qui tient `sign` ? */
export function signatureTient(sign: string, sig: string, octets: Uint8Array): boolean {
  const [cle, s] = [octetsDe(sign, TAILLE_CLE), octetsDe(sig, TAILLE_SIGNATURE)];
  if (!cle || !s) return false;
  try {
    return ed25519.verify(s, octets, cle, { zip215: false });
  } catch {
    return false;
  }
}

/** Est-ce l'écriture d'une signature ? */
export const estUneSignature = (v: unknown): v is string => octetsDe(v, TAILLE_SIGNATURE) !== undefined;

