/**
 * La clé d'un profil et son code de secours (#902, #903) : de quoi chiffrer ce qu'un appareil garde. Le cœur reçoit
 * et rend des octets et du texte ; il ne range rien, et ne connaît ni la passkey, ni le navigateur.
 *
 * La clé du profil est 32 octets aléatoires, qui ne sont pas la clé d'un jeu de données (`enveloppe.ts`). Elle ne se
 * garde que fermée, une fois par secret : les 32 octets que rend la passkey, le code de secours, ou les deux.
 *
 * Une clé fermée est du JSON, `{ format, v, serrures, somme }`. Chaque serrure, `{ par, iv, cle }`, porte la clé du
 * profil chiffrée avec ce que son étiquette tire du secret. `somme`, une empreinte de ce qui précède, distingue une
 * clé fermée abîmée d'un mauvais secret : sans elle, les deux échouent de même.
 *
 * Une donnée fermée est une suite d'octets : `TIRP`, un octet de version, l'`iv` (12), puis le chiffré.
 *
 * Ce que ces deux formes portent se relira tant qu'un appareil les garde : toute autre écriture, une sorte de serrure
 * de plus comprise, prend un numéro de version plus grand, et celle-ci se lit toujours.
 */
import { LIEU } from '#lieu';
import { sha256 } from '@noble/hashes/sha2';
import { auHasard, chiffrer, chiffrerSync, dechiffrer, dechiffrerSync, deriver, enc, fromBase64Url, TAILLE_CLE, TAILLE_IV, toBase64Url, type Chiffre } from './chiffrement.js';

const FORMAT = 'tirelire-profil';
const VERSION = 1;
const ETIQUETTES = { passkey: 'tirelire/profil/passkey/v1', code: 'tirelire/profil/code/v1', donnees: 'tirelire/profil/donnees/v1' } as const;
/** Celles des clés de fichier (#902, « Le changement de format ») : un fichier enregistré en dépendra pour toujours. */
const ETIQUETTES_DE_FICHIER = { passkey: 'tirelire/fichier/passkey/v1', code: 'tirelire/fichier/code/v1' } as const;

/** Par quoi une clé de profil s'ouvre. */
export type ProfileOpener = 'passkey' | 'code';
/** Un secret, tel que l'utilisateur le donne : les octets que rend sa passkey, ou son code comme il l'a tapé. */
export type ProfileSecret = { passkey: Uint8Array } | { code: string };
/** De quoi fermer une clé : l'un, l'autre ou les deux. */
export interface ProfileSecrets {
  passkey?: Uint8Array;
  code?: string;
}

interface Serrure {
  par: ProfileOpener;
  iv: string;
  cle: string;
}

/** Ce que l'appareil garde de la clé d'un profil, que seuls ses secrets ouvrent. */
export interface ClosedProfileKey {
  format: typeof FORMAT;
  v: typeof VERSION;
  serrures: Serrure[];
  somme: string;
}

export type ProfileRefusal = 'mauvais-code' | 'passkey-inconnue' | 'cle-abimee' | 'cle-recente' | 'donnee-abimee' | 'donnee-recente' | 'secret-impropre';

const MESSAGES: Record<Exclude<ProfileRefusal, 'secret-impropre'>, string> = {
  'mauvais-code': 'Ce code n’est pas le bon : il n’ouvre rien ici. Vérifiez que vous l’avez recopié en entier, puis recommencez. Rien n’a changé.',
  'passkey-inconnue': 'Cette passkey n’ouvre rien ici. Essayez-en une autre, ou le code de secours. Rien n’a changé.',
  'cle-abimee':
    'Rien ne s’est ouvert, même si votre passkey ou votre code est peut-être le bon : ce qui protège un profil est abîmé sur cet appareil. Recommencez, ou essayez l’autre moyen, la passkey ou le code de secours. Rien n’a été effacé.',
  'cle-recente': `Rien ne s’est ouvert : un profil de cet appareil est protégé par une version plus récente de Tirelire. Pour l’ouvrir, ${LIEU.mettezAJour}. Rien n’a été effacé.`,
  'donnee-abimee': 'Ces données ne s’ouvrent pas : elles sont abîmées, ou ne sont pas de ce profil. Rien n’a été effacé.',
  'donnee-recente': `Ces données ont été écrites par une version plus récente de Tirelire : ${LIEU.mettezAJour}. Rien n’a été effacé.`,
};

/** Rien ne s'est ouvert, ou rien n'a été fermé : `reason` dit pourquoi, le message le dit à l'utilisateur. */
export class ProfileRefused extends Error {
  constructor(
    readonly reason: ProfileRefusal,
    message: string,
  ) {
    super(message);
    this.name = 'ProfileRefused';
  }
}
const refus = (r: keyof typeof MESSAGES) => new ProfileRefused(r, MESSAGES[r]);

// ── Le code de secours ────────────────────────────────────────────────────────────────────────

/** Ni `0` ni `O`, ni `1`, ni `I`, ni `L` : aucun ne se confond avec un autre. */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
/** 28 caractères parmi 31 : 138 bits. */
const LONGUEUR_CODE = 28;
const CODE = new RegExp(`^[${ALPHABET}]{${LONGUEUR_CODE}}$`);
/** Ce qui ne compte pas dans un code : les espaces, visibles ou non, et les tirets. */
const SEPARATEURS = /[\s\u00ad\u200b\u2060\u2010-\u2015\u2212-]/g;

/** Un code neuf, tiré au sort, en sept groupes de quatre. */
export function newRescueCode(): string {
  let code = '';
  // Un octet au-delà du dernier multiple de 31 se passe : sinon, les premiers caractères sortiraient plus souvent.
  const limite = 256 - (256 % ALPHABET.length);
  while (code.length < LONGUEUR_CODE) for (const o of auHasard(LONGUEUR_CODE)) if (o < limite && code.length < LONGUEUR_CODE) code += ALPHABET[o % ALPHABET.length];
  return code.match(/.{4}/g)!.join('-');
}

/** Les octets d'un code, comme qu'il ait été tapé ; `undefined` si ce n'en est pas un. */
function octetsDuCode(code: unknown): Uint8Array | undefined {
  if (typeof code !== 'string') return undefined;
  const nu = code.replace(SEPARATEURS, '').replace(/[a-z]/g, (c) => c.toUpperCase());
  return CODE.test(nu) ? enc.encode(nu) : undefined;
}

/** Ce texte est-il un code de secours, comme qu'il ait été tapé ? Pour refuser de le prendre, ou de le répéter, là où il ne sert pas (#940). */
export function isRescueCode(texte: string): boolean {
  return octetsDuCode(texte) !== undefined;
}

// ── La clé du profil ──────────────────────────────────────────────────────────────────────────

const estUneCle = (b: unknown): b is Uint8Array => ArrayBuffer.isView(b) && b.byteLength === TAILLE_CLE;

function exigerCle(cle: Uint8Array): Uint8Array {
  if (!estUneCle(cle)) throw new TypeError('Une clé de profil a 32 octets.');
  return cle;
}

/** Une clé de profil neuve, tirée au sort. */
export function newProfileKey(): Uint8Array {
  return auHasard(TAILLE_CLE);
}

const cleDeSerrure = (par: ProfileOpener, secret: Uint8Array) => deriver(secret, ETIQUETTES[par], TAILLE_CLE);
const authentifie = (par: ProfileOpener) => enc.encode(`${FORMAT}\n${VERSION}\n${par}`);
const sommeDe = (serrures: readonly Serrure[]) => toBase64Url(sha256(enc.encode(JSON.stringify([FORMAT, VERSION, serrures.map((s) => [s.par, s.iv, s.cle])]))).slice(0, 16));

/**
 * Ferme la clé d'un profil : chacun des secrets donnés l'ouvrira seul. Remplacer la passkey ou le code, c'est fermer de
 * nouveau la même clé avec tous ceux qui doivent l'ouvrir : un secret qui n'est pas redonné n'ouvre pas le résultat.
 */
export async function closeProfileKey(cle: Uint8Array, secrets: ProfileSecrets): Promise<ClosedProfileKey> {
  exigerCle(cle);
  const donnes: Array<[ProfileOpener, Uint8Array]> = [];
  if (secrets.passkey !== undefined) {
    if (!estUneCle(secrets.passkey)) throw new ProfileRefused('secret-impropre', 'Cette passkey ne peut pas protéger ce profil. Choisissez-en une autre, ou protégez-le par le code de secours. Rien n’a changé.');
    donnes.push(['passkey', secrets.passkey]);
  }
  if (secrets.code !== undefined) {
    const octets = octetsDuCode(secrets.code);
    if (!octets) throw new ProfileRefused('secret-impropre', 'Ce texte n’est pas un code de secours de Tirelire : il ne peut pas protéger ce profil. Rien n’a changé.');
    donnes.push(['code', octets]);
  }
  if (!donnes.length) throw new ProfileRefused('secret-impropre', 'Il faut une passkey ou un code de secours pour protéger ce profil. Rien n’a changé.');
  const serrures: Serrure[] = [];
  for (const [par, secret] of donnes) {
    const { iv, blob } = await chiffrer(cleDeSerrure(par, secret), authentifie(par), cle);
    serrures.push({ par, iv: toBase64Url(iv), cle: toBase64Url(blob) });
  }
  return { format: FORMAT, v: VERSION, serrures, somme: sommeDe(serrures) };
}

const estUneSerrure = (s: unknown): s is Serrure => {
  const { par, iv, cle } = (s ?? {}) as Partial<Record<keyof Serrure, unknown>>;
  return (par === 'passkey' || par === 'code') && typeof iv === 'string' && typeof cle === 'string';
};

/** Ce qu'une clé fermée laisse lire sans secret. Abîmée, elle garde les serrures qui se lisent encore. */
function lireFermee(v: unknown): { etat: 'intacte' | 'abimee' | 'recente'; serrures: Serrure[] } {
  const f = (v ?? {}) as Partial<Record<keyof ClosedProfileKey, unknown>>;
  if (f.format === FORMAT && Number.isInteger(f.v) && (f.v as number) > VERSION) return { etat: 'recente', serrures: [] };
  if (f.format !== FORMAT || f.v !== VERSION || !Array.isArray(f.serrures)) return { etat: 'abimee', serrures: [] };
  const serrures = f.serrures.filter(estUneSerrure);
  const intacte = serrures.length > 0 && serrures.length === f.serrures.length && f.somme === sommeDe(serrures);
  return { etat: intacte ? 'intacte' : 'abimee', serrures };
}

/** Par quoi cette clé fermée s'ouvre, sans l'ouvrir. Refuse (`ProfileRefused`) une clé abîmée ou d'une version plus récente. */
export function profileOpeners(fermee: unknown): ProfileOpener[] {
  const { etat, serrures } = lireFermee(fermee);
  if (etat !== 'intacte') throw refus(etat === 'recente' ? 'cle-recente' : 'cle-abimee');
  return serrures.map((s) => s.par);
}

/**
 * Le profil que ce secret ouvre, parmi tous ceux que l'appareil garde, et sa clé. `closed` est ce que l'appareil a relu,
 * quoi que ce soit : une clé abîmée ou d'une version plus récente n'empêche pas d'en ouvrir une autre, et une serrure
 * intacte s'ouvre même si le reste de sa clé fermée est abîmé.
 *
 * Quand rien ne s'ouvre, refuse (`ProfileRefused`). Tant qu'une clé fermée n'a pas pu être essayée, le refus le dit
 * plutôt que d'accuser le secret, qui est peut-être le sien.
 */
export async function openProfileKey<P>(profils: ReadonlyArray<{ profile: P; closed: unknown }>, secret: ProfileSecret): Promise<{ profile: P; key: Uint8Array }> {
  const par: ProfileOpener = 'code' in secret ? 'code' : 'passkey';
  const octets = 'code' in secret ? octetsDuCode(secret.code) : estUneCle(secret.passkey) ? secret.passkey : undefined;
  const etats = new Set<string>();
  const deLaSerrure = octets && cleDeSerrure(par, octets);
  for (const { profile, closed } of profils) {
    const { etat, serrures } = lireFermee(closed);
    etats.add(etat);
    if (!deLaSerrure) continue;
    for (const s of serrures) {
      const [iv, blob] = [fromBase64Url(s.iv), fromBase64Url(s.cle)];
      if (s.par !== par || !iv || !blob) continue;
      const key = await dechiffrer(deLaSerrure, authentifie(par), { iv, blob });
      if (estUneCle(key)) return { profile, key };
    }
  }
  if (etats.has('recente')) throw refus('cle-recente');
  // Ce qui n'a pas la forme d'un secret n'a fermé aucune clé, même abîmée.
  if (octets && etats.has('abimee')) throw refus('cle-abimee');
  throw refus(par === 'code' ? 'mauvais-code' : 'passkey-inconnue');
}

/**
 * La clé de fichier qu'un secret donne : elle ne tient qu'à lui et à son étiquette, et le même secret la redonne sur un
 * autre appareil ou dans un autre profil. Elle n'ouvre pas le profil. Tirée en protégeant, elle se garde fermée avec la
 * clé du profil : après coup, il faudrait redemander le secret (#902). Refuse (`ProfileRefused`) ce qui n'est pas un secret.
 */
export function fileKeyFromSecret(secret: ProfileSecret): Uint8Array {
  const par: ProfileOpener = 'code' in secret ? 'code' : 'passkey';
  const octets = 'code' in secret ? octetsDuCode(secret.code) : estUneCle(secret.passkey) ? secret.passkey : undefined;
  if (!octets) throw new ProfileRefused('secret-impropre', 'Ce n’est ni un code de secours de Tirelire, ni ce que donne une passkey : aucune clé ne s’en tire.');
  return deriver(octets, ETIQUETTES_DE_FICHIER[par], TAILLE_CLE);
}

// ── Ce que l'appareil garde ───────────────────────────────────────────────────────────────────

const ENTETE = Uint8Array.of(...enc.encode('TIRP'), VERSION);

const cleDesDonnees = (cle: Uint8Array) => deriver(exigerCle(cle), ETIQUETTES.donnees, TAILLE_CLE);

function assembler({ iv, blob }: Chiffre): Uint8Array {
  const out = new Uint8Array(ENTETE.length + TAILLE_IV + blob.length);
  out.set(ENTETE);
  out.set(iv, ENTETE.length);
  out.set(blob, ENTETE.length + TAILLE_IV);
  return out;
}

function separer(fermee: Uint8Array): Chiffre {
  const version = ENTETE.length - 1;
  if (ENTETE.subarray(0, version).some((o, i) => fermee[i] !== o) || !fermee[version]) throw refus('donnee-abimee');
  if (fermee[version] > VERSION) throw refus('donnee-recente');
  return { iv: fermee.subarray(ENTETE.length, ENTETE.length + TAILLE_IV), blob: fermee.subarray(ENTETE.length + TAILLE_IV) };
}

function intacte(clair: Uint8Array | undefined): Uint8Array {
  if (!clair) throw refus('donnee-abimee');
  return clair;
}

/** Ferme des octets avec la clé du profil. */
export async function sealProfileData(cle: Uint8Array, clair: Uint8Array): Promise<Uint8Array> {
  return assembler(await chiffrer(cleDesDonnees(cle), ENTETE, clair));
}

/** Les octets qu'une donnée fermée porte ; refuse (`ProfileRefused`) sans rien en rendre si elle n'est pas intacte et de ce profil. */
export async function openProfileData(cle: Uint8Array, fermee: Uint8Array): Promise<Uint8Array> {
  return intacte(await dechiffrer(cleDesDonnees(cle), ENTETE, separer(fermee)));
}

/** `sealProfileData`, fini avant de rendre la main : pour ce qui s'écrit pendant que la page se ferme (#675). */
export function sealProfileDataSync(cle: Uint8Array, clair: Uint8Array): Uint8Array {
  return assembler(chiffrerSync(cleDesDonnees(cle), ENTETE, clair));
}

/** `openProfileData`, fini avant de rendre la main. */
export function openProfileDataSync(cle: Uint8Array, fermee: Uint8Array): Uint8Array {
  return intacte(dechiffrerSync(cleDesDonnees(cle), ENTETE, separer(fermee)));
}
