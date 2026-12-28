/**
 * Ce que la page n'a pas fini d'enregistrer, mis à l'abri quand elle disparaît (#675).
 *
 * L'enregistrement dans IndexedDB est asynchrone : le navigateur l'interrompt si la page se ferme avant sa
 * fin. L'abri s'écrit d'un trait, dans `localStorage`, au moment de fermer ; l'ouverture suivante le reprend.
 *
 * Il ne tient que les blocs du fichier qui diffèrent de ceux déjà enregistrés, avec l'état de l'instance en
 * entier (D58) : une saisie y tient en quelques blocs, quelle que soit la taille du fichier. Il nomme les
 * marques (`db.ts`) des états sur lesquels il s'applique : le dernier enregistré, et ceux que la page était
 * en train d'écrire, puisqu'elle ne saura pas s'ils ont abouti. Sur tout autre état — une autre page a
 * enregistré ou retiré la main, les données ont été effacées ou remplacées —, il ne vaut plus rien, et s'efface.
 *
 * Chaque page a le sien : celui d'une page qui a perdu la main n'en remplace aucun autre. Chaque jeu de données
 * aussi (#299) : son lieu (`jeux.ts`) donne ce qui ouvre leurs noms, et rien d'un jeu ne reprend ni n'efface l'abri d'un autre.
 *
 * Sous un profil (#908), l'abri est chiffré avant de s'écrire, par la voie synchrone du cœur : la page peut se fermer
 * aussitôt après. Ses octets s'écrivent quinze bits par caractère, sans quoi il tiendrait moins bien qu'en clair dans
 * une place comptée en caractères. Un abri qui ne se déchiffre pas n'empêche pas d'ouvrir le jeu : il se dit, et reste
 * jusqu'au prochain enregistrement.
 */
import { ProfileRefused, uuidv7 } from '@tirelire/core';
import type { Lieu } from './jeux';
import { rangement, rangerSync, relireSync, type Profil } from './profil';

const BLOC = 4096;
const FORME = 1;

/** Un fichier enregistré, ou en train de l'être ; sans marque, une version d'avant #593 l'a écrit. */
export interface EtatEcrit {
  marque: string | undefined;
  octets: Uint8Array;
}

/** Un état complet : le fichier, et l'état de l'instance qui va avec (JSON). */
export interface EtatComplet {
  octets: Uint8Array;
  instance: string;
}

export interface Abri {
  forme: typeof FORME;
  /** Quand il a été écrit : de deux abris qui s'appliquent, le dernier vaut. */
  le: number;
  marques: Array<string | null>;
  taille: number;
  somme: number;
  /** Les numéros des blocs, et leur contenu bout à bout. */
  blocs: number[];
  contenu: Uint8Array;
  instance: string;
}

const maPage = uuidv7();

export const nomDeLaMarque = (marque: string | undefined) => marque ?? null;

/** Le stockage synchrone du navigateur, s'il l'offre : y accéder peut lever une erreur. */
export function stockage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

export function cles(s: Storage, prefixe: string): string[] {
  return Array.from({ length: s.length }, (_, i) => s.key(i)).filter((c): c is string => !!c?.startsWith(prefixe));
}

/** Une somme de contrôle (FNV-1a) : un fichier recomposé qui n'est pas celui qu'on a mis à l'abri ne s'ouvre pas. */
function sommeDe(octets: Uint8Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < octets.length; i++) h = Math.imul(h ^ octets[i]!, 0x01000193);
  return h >>> 0;
}

function memeBloc(a: Uint8Array, b: Uint8Array, debut: number): boolean {
  const fin = Math.min(debut + BLOC, a.length);
  if (b.length < fin) return false;
  for (let i = debut; i < fin; i++) if (a[i] !== b[i]) return false;
  return true;
}

function versBase64(octets: Uint8Array): string {
  let s = '';
  for (let i = 0; i < octets.length; i += 0x8000) s += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  return btoa(s);
}

const depuisBase64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// ── Ce qu'un abri devient dans `localStorage` ─────────────────────────────────────────────────

/** Les 32 768 caractères qui portent quinze bits chacun : aucun n'est la moitié d'un autre. */
const PREMIER_CARACTERE = 0x3400;

/** Des octets en texte, quinze bits par caractère ; le premier dit si leur nombre est impair. */
export function versTexte(octets: Uint8Array): string {
  const codes = new Uint16Array(1 + Math.ceil((octets.length * 8) / 15));
  codes[0] = PREMIER_CARACTERE + (octets.length & 1);
  let [n, reste, bits] = [1, 0, 0];
  for (let i = 0; i < octets.length; i++) {
    reste = (reste << 8) | octets[i]!;
    bits += 8;
    if (bits < 15) continue;
    bits -= 15;
    codes[n++] = PREMIER_CARACTERE + (reste >> bits);
    reste &= (1 << bits) - 1;
  }
  if (bits) codes[n++] = PREMIER_CARACTERE + (reste << (15 - bits));
  let s = '';
  for (let i = 0; i < codes.length; i += 0x8000) s += String.fromCharCode(...codes.subarray(i, i + 0x8000));
  return s;
}

/** Les octets d'un tel texte ; d'un autre, n'importe lesquels, que le déchiffrement refuse. */
export function depuisTexte(s: string): Uint8Array {
  let taille = Math.max(0, Math.floor(((s.length - 1) * 15) / 8));
  if ((taille & 1) !== ((s.charCodeAt(0) - PREMIER_CARACTERE) & 1)) taille--;
  const octets = new Uint8Array(Math.max(0, taille));
  let [n, reste, bits] = [0, 0, 0];
  for (let i = 1; i < s.length && n < octets.length; i++) {
    reste = (reste << 15) | ((s.charCodeAt(i) - PREMIER_CARACTERE) & 0x7fff);
    bits += 15;
    while (bits >= 8 && n < octets.length) {
      bits -= 8;
      octets[n++] = reste >> bits;
      reste &= (1 << bits) - 1;
    }
  }
  return octets;
}

/** Un abri chiffré pour ce profil : la taille de son en-tête, celui-ci en JSON, puis le contenu des blocs. */
export function fermer(profil: Profil, { contenu, ...entete }: Abri): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(entete));
  const clair = new Uint8Array(4 + json.length + contenu.length);
  new DataView(clair.buffer).setUint32(0, json.length);
  clair.set(json, 4);
  clair.set(contenu, 4 + json.length);
  return rangerSync(profil, clair);
}

/** Un abri que ce profil a chiffré ; `illisible` s'il ne se déchiffre pas, ou si une version plus récente l'a écrit. */
export function ouvrir(profil: Profil, ferme: unknown): Abri | 'illisible' {
  try {
    const clair = relireSync(profil, ferme);
    const debut = 4 + new DataView(clair.buffer, clair.byteOffset).getUint32(0);
    const entete = JSON.parse(new TextDecoder().decode(clair.subarray(4, debut))) as Omit<Abri, 'contenu'>;
    return entete.forme === FORME ? { ...entete, contenu: clair.subarray(debut) } : 'illisible';
  } catch (err) {
    if (err instanceof ProfileRefused || err instanceof SyntaxError || err instanceof RangeError) return 'illisible';
    throw err;
  }
}

/** Un abri en clair, tel qu'une page sans profil l'a écrit ; `undefined` si ce n'en est pas un. */
export function lireEnClair(texte: string | null): Abri | undefined {
  try {
    const a = JSON.parse(texte ?? '') as Omit<Abri, 'contenu'> & { contenu: string };
    return a.forme === FORME ? { ...a, contenu: depuisBase64(a.contenu) } : undefined;
  } catch {
    return undefined;
  }
}

/** Met cet état à l'abri, en ce qui le sépare de `ecrits`. Faux si le navigateur ne le peut pas, faute de place par exemple, ou si le profil a été effacé. */
export function abriter(lieu: Pick<Lieu, 'abri' | 'profil'>, etat: EtatComplet, ecrits: EtatEcrit[]): boolean {
  const s = stockage();
  if (!s || (lieu.profil && s.getItem(rangement(lieu.profil.id).effaceLocal) !== null)) return false;
  const { octets, instance } = etat;
  const bases = ecrits.filter((e) => e.octets !== octets);
  const blocs: number[] = [];
  for (let n = 0; n * BLOC < octets.length; n++) if (!bases.every((b) => memeBloc(octets, b.octets, n * BLOC))) blocs.push(n);
  const contenu = new Uint8Array(blocs.reduce((t, n) => t + Math.min(BLOC, octets.length - n * BLOC), 0));
  blocs.forEach((n, i) => contenu.set(octets.subarray(n * BLOC, (n + 1) * BLOC), i * BLOC));
  const abri: Abri = {
    forme: FORME,
    le: Date.now(),
    marques: ecrits.map((e) => nomDeLaMarque(e.marque)),
    taille: octets.length,
    somme: sommeDe(octets),
    blocs,
    contenu,
    instance,
  };
  try {
    s.setItem(lieu.abri + maPage, lieu.profil ? versTexte(fermer(lieu.profil, abri)) : JSON.stringify({ ...abri, contenu: versBase64(contenu) }));
    return true;
  } catch {
    return false;
  }
}

function recomposer(a: Abri, enregistre: Uint8Array): EtatComplet | undefined {
  try {
    const octets = new Uint8Array(a.taille);
    octets.set(enregistre.subarray(0, a.taille));
    a.blocs.forEach((n, i) => octets.set(a.contenu.subarray(i * BLOC, (i + 1) * BLOC), n * BLOC));
    return sommeDe(octets) === a.somme ? { octets, instance: a.instance } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * L'état mis à l'abri par-dessus celui qui est enregistré, s'il y en a un ; `recueillis`, ceux que la base garde.
 * Rien ne s'écrit ici : ce qui ne s'y applique pas s'efface par `effacerLesPerimes`, une fois les données ouvertes.
 * Celles de la version précédente attendent un geste, et rien de ce que garde le navigateur ne change avant lui (#818).
 * `illisible` : une saisie mise à l'abri n'a pas pu être lue ; elle n'est pas de celles qui s'effacent.
 */
export function reprendre(lieu: Pick<Lieu, 'abri' | 'profil'>, enregistre: EtatEcrit, recueillis?: unknown): { etat?: EtatComplet | undefined; illisible: boolean; effacerLesPerimes: () => void } {
  const s = stockage();
  const { profil } = lieu;
  const perimes: string[] = [];
  let illisible = false;
  let dernier: { le: number; etat: EtatComplet } | undefined;
  const essayer = (a: Abri | 'illisible' | undefined, cle?: string) => {
    if (a === 'illisible') return void (illisible = true);
    const etat = a?.marques.includes(nomDeLaMarque(enregistre.marque)) ? recomposer(a, enregistre.octets) : undefined;
    if (etat && (!dernier || a!.le > dernier.le)) dernier = { le: a!.le, etat };
    if (!etat && cle) perimes.push(cle);
  };
  if (s) for (const cle of cles(s, lieu.abri)) essayer(profil ? ouvrir(profil, depuisTexte(s.getItem(cle) ?? '')) : lireEnClair(s.getItem(cle)), cle);
  if (Array.isArray(recueillis)) for (const r of recueillis) essayer(profil ? ouvrir(profil, r) : (r as Abri));
  return { etat: (dernier as { etat: EtatComplet } | undefined)?.etat, illisible, effacerLesPerimes: () => perimes.forEach((cle) => s?.removeItem(cle)) };
}

/** Efface ce que cette page a mis à l'abri pour ce jeu. */
export function quitterLAbri(lieu: Pick<Lieu, 'abri'>): void {
  stockage()?.removeItem(lieu.abri + maPage);
}

/** Efface tout ce qui a été mis à l'abri pour ce jeu : l'état enregistré le contient, ou l'a remplacé. */
export function viderLesAbris(lieu: Pick<Lieu, 'abri'>): void {
  const s = stockage();
  if (s) for (const cle of cles(s, lieu.abri)) s.removeItem(cle);
}
