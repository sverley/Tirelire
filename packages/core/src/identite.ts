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
import { CLE_SECRET_DEMANDE, CLE_SECRET_IDENTITE } from './sauvegarde.js';
import type { LedgerStore } from './store.js';

const ETIQUETTES = { signature: 'tirelire/signature/v1', reception: 'tirelire/reception/v1', accueil: 'tirelire/accueil/v1', paire: 'tirelire/paire/v1', passkey: 'tirelire/trousseau/identite/v1' } as const;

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

const signeAvec = (secret: Uint8Array, octets: Uint8Array) => toBase64Url(ed25519.sign(octets, deriver(secret, ETIQUETTES.signature, TAILLE_CLE)));

/** Signe ces octets au nom de l'instance. */
export function signer(store: LedgerStore, octets: Uint8Array): string {
  return signeAvec(secretDe(store), octets);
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


/** L'instance a-t-elle déjà une identité pour ce jeu ? */
export const hasIdentity = (store: LedgerStore): boolean => store.getLocal(CLE_SECRET_IDENTITE) !== undefined;

// ── L'identité d'une passkey (#944) ───────────────────────────────────────────────────────────

/** L'identité d'une passkey dans un jeu : ce qu'elle signe, et ce qui se ferme pour elle. Rien ne s'en garde ; son secret ne sort pas d'ici. */
export interface PasskeyIdentity extends AskingIdentity {
  /** Ce qu'elle partage avec ce membre (`pairKey`). */
  pairKey(other: Pick<PublicIdentity, 'id' | 'seal'>): string | undefined;
}

/** L'identité, dans ce jeu, de la passkey qui a donné ces 32 octets : la même depuis tout appareil, et sans rapport d'un jeu à l'autre. */
export function passkeyIdentity(given: Uint8Array, dataset: string): PasskeyIdentity {
  const secret = deriver(given, `${ETIQUETTES.passkey}\n${dataset}`, TAILLE_CLE);
  return { ...identiteDuSecret(secret), pairKey: (autre) => clePartagee(secret, autre) };
}

// ── Demander à entrer (#933) ──────────────────────────────────────────────────────────────────

/** L'identité avec laquelle l'instance demande à entrer : la sienne, ou une neuve, qui ne le devient qu'à l'accueil. Son secret ne sort pas d'ici. */
export interface AskingIdentity extends PublicIdentity {
  signer(octets: Uint8Array): string;
  /** La clé d'un accueil fermé pour elle : ce qu'elle partage avec la clé éphémère `epk`. */
  received(epk: unknown, kid: string): Uint8Array | undefined;
}

/** Tire au sort l'identité neuve d'une demande ; `cle` : où elle attend, celle d'une entrée par une passkey ayant sa place à elle (#944). */
export const drawAskingIdentity = (store: LedgerStore, cle = CLE_SECRET_DEMANDE): void => store.setLocal(cle, toBase64Url(auHasard(TAILLE_CLE)));

/** `fresh` : l'identité neuve de la demande en cours ; sinon, celle de l'instance. */
export function askingIdentity(store: LedgerStore, fresh: boolean, cle = CLE_SECRET_DEMANDE): AskingIdentity {
  const garde = fresh ? octetsDe(store.getLocal(cle), TAILLE_CLE) : secretDe(store);
  if (!garde) throw new Error('Aucune demande d’entrer n’est en cours sur cet appareil. Rien n’a changé.');
  return identiteDuSecret(garde);
}

function identiteDuSecret(garde: Uint8Array): AskingIdentity {
  const moi = publique(garde);
  return {
    ...moi,
    signer: (octets) => signeAvec(garde, octets),
    received: (epk, kid) => cleDAccueil(partage(deriver(garde, ETIQUETTES.reception, TAILLE_CLE), epk), kid, epk as string, moi.seal),
  };
}

/** L'instance prend l'identité neuve avec laquelle elle a demandé : `toutOuRien` autour, une fois le jeu rejoint. */
export function takeAskingIdentity(store: LedgerStore, cle = CLE_SECRET_DEMANDE): () => void {
  const secret = store.getLocal(cle);
  return () => store.setLocal(CLE_SECRET_IDENTITE, secret);
}

/** Ce que deux clés X25519 partagent ; rien si `publicKey` n'en est pas une qui serve. */
function partage(privee: Uint8Array, publicKey: unknown): Uint8Array | undefined {
  const p = octetsDe(publicKey, TAILLE_CLE);
  try {
    return p && x25519.getSharedSecret(privee, p);
  } catch {
    return undefined; // un point dont le secret serait nul
  }
}

const cleDAccueil = (commun: Uint8Array | undefined, kid: string, epk: string, seal: string) => commun && deriver(commun, `${ETIQUETTES.accueil}\n${kid}\n${epk}\n${seal}`, TAILLE_CLE);

/** De quoi fermer pour qui tient `seal`, et pour lui seul : la clé, et `epk`, à joindre ; rien si `seal` ne peut rien recevoir. */
export function sealingKeyFor(seal: string, kid: string): { epk: string; key: Uint8Array } | undefined {
  const ephemere = auHasard(TAILLE_CLE);
  const epk = toBase64Url(x25519.getPublicKey(ephemere));
  const key = cleDAccueil(partage(ephemere, seal), kid, epk, seal);
  return key && { epk, key };
}

/**
 * Ce que deux membres partagent sans se l'être jamais dit, chacun ne tirant que de son secret et du `seal` de l'autre (#923) : 32 octets en base64url, qui donnent, comme une clé du jeu, un
 * salon et un chiffrement à eux deux. Rien si `seal` n'en est pas un.
 */
export function pairKey(store: LedgerStore, other: Pick<PublicIdentity, 'id' | 'seal'>): string | undefined {
  return clePartagee(secretDe(store), other);
}

function clePartagee(secret: Uint8Array, other: Pick<PublicIdentity, 'id' | 'seal'>): string | undefined {
  const commun = partage(deriver(secret, ETIQUETTES.reception, TAILLE_CLE), other.seal);
  return commun && toBase64Url(deriver(commun, [ETIQUETTES.paire, ...[publique(secret).id, other.id].sort()].join('\n'), TAILLE_CLE));
}
