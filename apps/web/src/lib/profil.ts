/**
 * Le profil ouvert dans cette page, et ce que l'appareil garde de chacun (#902, #908).
 *
 * « Protégé » : l'appareil garde au moins un profil. Tout ce qui est à un profil est rangé sous son préfixe,
 * `profil/<id>/` dans la base, `tirelire/profil/<id>/` dans `localStorage`, et chiffré avec sa clé par le cœur
 * (`cle-profil.ts`) : ses fichiers, les états de ses instances, sa liste, ses abris. Restent lisibles sa clé fermée,
 * les marques, les identifiants tirés au sort et les repères du Bilan.
 *
 * Il garde aussi, chiffrées avec sa clé, les clés de fichier tirées de ses secrets au moment de protéger (#909) : ouvert
 * par l'un, il n'a pas l'autre sous la main. Elles ferment et ouvrent ce que l'on enregistre (`fichierChiffre.ts`, #905).
 *
 * Il garde de même ses réglages sur cet appareil : après combien de temps la page se verrouille (#906). Un autre jeu, une
 * restauration ou l'exemple n'y touchent pas ; ils ne sont dans aucun fichier et ne se synchronisent pas.
 *
 * Sa protection peut être refaite depuis une autre page (`protection.ts`) : celle-ci relit donc, à chaque transaction, ce
 * que l'appareil garde de lui, et ne remet jamais une clé fermée d'avant.
 *
 * La clé ouverte n'est que dans la mémoire de la page : rechargée, le profil est fermé. Rien ne suppose un seul
 * profil, ni que les autres ont la forme de celui-ci : une clé d'entrée qui porte leur préfixe est à eux, quelle qu'elle soit.
 *
 * Effacé, un profil laisse une trace sans donnée : la page qui le tenait encore ouvert sait qu'elle n'a pas à le
 * récrire, alors qu'elle le remet si c'est le navigateur qui a tout effacé. Sa protection retirée (#983), la trace le dit :
 * ses données sont là, en clair.
 *
 * « Sans chiffrement » : l'appareil ne garde aucun profil, et l'utilisateur l'a choisi ici (#983). Ce choix est une entrée de la
 * base, que protéger ôte ; des données en clair ne le valent pas.
 */
import { fileKeyFromSecret, openProfileData, openProfileDataSync, openProfileKey, sealProfileData, sealProfileDataSync, type ProfileOpener, type ProfileSecret, type ProfileSecrets } from '@tirelire/core';
import { EtatPlusRecent, JeuRetire, openIdb, STORE } from './base';

/** Ce que l'appareil garde d'un profil, tel quel : sa clé fermée, ses clés de fichier et ses réglages. */
interface Garde {
  fermee: unknown;
  fichiers?: unknown;
  reglages?: unknown;
}

/** Un profil dont la page tient la clé, et ce que l'appareil en gardait la dernière fois qu'elle l'a lu. */
export interface Profil extends Garde {
  readonly id: string;
  readonly cle: Uint8Array;
}

const RACINE = 'profil/';
const RACINE_LOCALE = 'tirelire/profil/';
/** Ce qui ouvre le nom de la trace d'un profil parti. */
export const EFFACE = 'efface/';

/** Où l'appareil range ce qui est à un profil. */
export const rangement = (id: string) => ({
  /** Ce qui ouvre les clés de tout ce qu'il a dans la base. */
  prefixe: `${RACINE}${id}/`,
  /** De même dans `localStorage` et `sessionStorage`. */
  prefixeLocal: `${RACINE_LOCALE}${id}/`,
  cle: `${RACINE}${id}/cle`,
  /** Ses clés de fichier, chiffrées. */
  fichiers: `${RACINE}${id}/fichiers`,
  /** Ses réglages sur cet appareil, chiffrés. */
  reglages: `${RACINE}${id}/reglages`,
  /** Il vient de données gardées en clair : ce qu'une page restée ouverte en mettrait encore à l'abri est à lui. */
  venu: `${RACINE}${id}/venu`,
  efface: `${EFFACE}${id}`,
  effaceLocal: `tirelire/efface/${id}`,
});

/** Le profil à qui est cette entrée de la base ; `undefined` si elle n'est à aucun. */
export const profilDe = (cle: unknown): string | undefined => (typeof cle === 'string' && cle.startsWith(RACINE) ? cle.split('/')[1] : undefined);

/** L'appareil est protégé et cette page n'a ouvert aucun profil : rien ne s'y lit, ne s'y écrit ni ne s'y efface. */
export class AppareilProtege extends EtatPlusRecent {
  override message = 'Les données de cet appareil sont protégées : ouvrez-les avec votre passkey ou votre code de secours. Rien n’a été effacé.';
}

/** Ce profil a été effacé de l'appareil : comme d'un jeu retiré, rien ne s'y écrit plus. */
export class ProfilEfface extends JeuRetire {
  override message = 'Ces données ont été effacées de cet appareil depuis une autre page : rien ne s’y enregistre plus. Fermez cette page.';
}

/** La protection de l'appareil a été retirée (#983) : ce que ce profil gardait y est, en clair, et rien ne s'écrit plus sous lui. */
export class ProtectionRetiree extends JeuRetire {
  override message = 'Le chiffrement de cet appareil vient d’être retiré depuis une autre page de Tirelire : rien ne s’enregistre plus d’ici. Rechargez cette page pour retrouver vos données.';
}

/** Le choix de se servir de l'appareil sans chiffrement, dans la base. */
export const SANS_PROTECTION = 'sans-chiffrement';
/** Ce que dit la trace d'un profil dont la protection a été retirée ; toute autre dit qu'il a été effacé. */
export const RETIREE = 'retiree';

let ouvert: Profil | undefined;
let sans = false;

/** Le profil que cette page a ouvert. */
export const profilOuvert = (): Profil | undefined => ouvert;

/** Cette page s'est ouverte sans chiffrement, parce que l'utilisateur l'a choisi sur cet appareil. Faux si une clé manque ou ne se lit pas. */
export const sansChiffrement = (): boolean => sans;

/** Cette page se sert de ce profil, ou d'aucun. Ce qui a commencé sous le précédent finit sous lui. */
export function tenirLeProfil(profil: Profil | undefined): void {
  ouvert = profil;
  sans = false;
}

/** Cette page se sert de ce que l'appareil garde en clair, par choix. */
export function tenirSansChiffrement(): void {
  ouvert = undefined;
  sans = true;
}

// ── Chiffrer ce qui se range ──────────────────────────────────────────────────────────────────

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { ignoreBOM: true });

/** Une entrée telle qu'elle a été écrite ; ce qui n'est pas une suite d'octets n'en est pas une, et se refuse comme abîmé. */
const octetsDe = (v: unknown): Uint8Array => (ArrayBuffer.isView(v) ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : new Uint8Array());

/** Ce qui se range à la place de ce texte ou de ces octets : eux-mêmes sans profil, chiffrés sous un profil. */
export async function ranger<T extends string | Uint8Array>(profil: Profil | undefined, clair: T): Promise<T | Uint8Array> {
  return profil ? sealProfileData(profil.cle, typeof clair === 'string' ? enc.encode(clair) : clair) : clair;
}

/** `ranger`, fini avant de rendre la main : dans une transaction, qui se terminerait sans l'attendre. */
export function rangerSync<T extends string | Uint8Array>(profil: Profil | undefined, clair: T): T | Uint8Array {
  return profil ? sealProfileDataSync(profil.cle, typeof clair === 'string' ? enc.encode(clair) : clair) : clair;
}

/** Les octets rangés là, s'il y en a. Sous un profil, refuse (`ProfileRefused`) ce qui est abîmé ou plus récent. */
export async function relire(profil: Profil | undefined, range: unknown): Promise<Uint8Array | undefined> {
  return profil && range !== undefined ? openProfileData(profil.cle, octetsDe(range)) : (range as Uint8Array | undefined);
}

export function relireSync(profil: Profil, range: unknown): Uint8Array {
  return openProfileDataSync(profil.cle, octetsDe(range));
}

/** Le texte rangé là, s'il y en a, relu sans quitter la transaction. */
export function relireLeTexte(profil: Profil | undefined, range: unknown): unknown {
  return profil && range !== undefined ? dec.decode(relireSync(profil, range)) : range;
}

// ── Les transactions ──────────────────────────────────────────────────────────────────────────

/** Le profil que la page tient suit ce que l'appareil en garde. */
export function adopter(profil: Profil, { fermee, fichiers, reglages }: Garde): void {
  Object.assign(profil, { fermee, fichiers, reglages });
}

/**
 * À l'entrée de chaque transaction, avant d'y rien lire d'autre : cette page peut-elle se servir de ce qui est gardé ?
 * Sans profil, non si l'appareil est protégé ; sous un profil, non s'il a été effacé ou si sa protection a été retirée, et sinon elle en suit la protection
 * et les réglages. `manque` : le navigateur n'a
 * plus rien de ce profil, et ce qui s'y écrit doit remettre sa clé fermée (`remettreLaCle`).
 */
export function entrer(db: IDBDatabase, magasin: IDBObjectStore, profil: Profil | undefined, suite: (manque: boolean) => void, refuser: (err: unknown) => void): void {
  if (!profil) {
    if (!(db.version > 1)) return suite(false); // jamais protégée
    const cles = magasin.getAllKeys();
    cles.onsuccess = () => (cles.result.some(profilDe) ? refuser(new AppareilProtege()) : suite(false));
    return;
  }
  const r = rangement(profil.id);
  const [cle, fichiers, reglages] = [magasin.get(r.cle), magasin.get(r.fichiers), magasin.get(r.reglages)];
  const traceEffacement = magasin.get(r.efface);
  traceEffacement.onsuccess = () => {
    if (traceEffacement.result !== undefined) return refuser(traceEffacement.result === RETIREE ? new ProtectionRetiree() : new ProfilEfface());
    if (cle.result !== undefined) adopter(profil, { fermee: cle.result, fichiers: fichiers.result, reglages: reglages.result });
    suite(cle.result === undefined);
  };
}

export function remettreLaCle(magasin: IDBObjectStore, profil: Profil | undefined, manque: boolean): void {
  if (!profil || !manque) return;
  const r = rangement(profil.id);
  magasin.put(profil.fermee, r.cle);
  if (profil.fichiers !== undefined) magasin.put(profil.fichiers, r.fichiers);
  if (profil.reglages !== undefined) magasin.put(profil.reglages, r.reglages);
}

/** Relit ce que l'appareil garde de ce profil, qu'une autre page a pu changer. Refuse (`ProfilEfface`) s'il a été effacé. */
export const relireLeProfil = (profil: Profil): Promise<void> => transiger<void>('readonly', profil, () => undefined);

/** Ce qu'une transaction rend une fois terminée, ou l'erreur qui l'annule en entier. */
export interface Issue<T> {
  rendre: (v: T) => void;
  annuler: (err: unknown) => void;
}

/** Une transaction sur une connexion ouverte : tout ce que `faire` écrit, ou rien. */
export function transigerSur<T>(db: IDBDatabase, mode: IDBTransactionMode, faire: (magasin: IDBObjectStore, issue: Issue<T>) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    let rendu: T;
    tx.oncomplete = () => resolve(rendu);
    // Un refus se signale par une erreur, ou par un simple abandon (#594).
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
    faire(tx.objectStore(STORE), {
      rendre: (v) => (rendu = v),
      annuler: (err) => {
        reject(err);
        tx.abort();
      },
    });
  });
}

/** Une transaction sur une connexion ouverte pour elle, une fois que `entrer` l'a permise. */
export async function transiger<T>(mode: IDBTransactionMode, profil: Profil | undefined, faire: (magasin: IDBObjectStore, issue: Issue<T>, manque: boolean) => void): Promise<T> {
  const db = await openIdb(!!profil && mode === 'readwrite');
  try {
    return await transigerSur<T>(db, mode, (magasin, issue) =>
      entrer(
        db,
        magasin,
        profil,
        (manque) => {
          try {
            faire(magasin, issue, manque);
          } catch (err) {
            issue.annuler(err);
          }
        },
        issue.annuler,
      ),
    );
  } finally {
    db.close();
  }
}

// ── Les profils de l'appareil ─────────────────────────────────────────────────────────────────

/** Une clé de fichier, et ce dont elle est tirée. */
export interface CleDeFichier {
  par: ProfileOpener;
  cle: Uint8Array;
}

/** Une clé de fichier, telle que la liste la garde. */
interface CleRangee {
  par: ProfileOpener;
  cle: number[];
}

/**
 * Les clés de fichier que donnent ces secrets, telles qu'elles se rangent dans ce profil : une liste, en tête de laquelle
 * est celle de chaque secret d'aujourd'hui. `suivies` : celles d'avant, qui ouvrent encore les fichiers d'avant.
 */
export function fermerLesClesDeFichier(profil: Profil, { code, passkey }: ProfileSecrets, suivies: readonly CleRangee[] = []): unknown {
  const cles: Array<{ par: ProfileOpener; cle: Uint8Array }> = [...(code === undefined ? [] : [{ par: 'code' as const, cle: fileKeyFromSecret({ code }) }]), ...(passkey === undefined ? [] : [{ par: 'passkey' as const, cle: fileKeyFromSecret({ passkey }) }])];
  const neuves = cles.map(({ par, cle }) => ({ par, cle: [...cle] }));
  const deja = (c: CleRangee) => neuves.some((n) => n.par === c.par && String(n.cle) === String(c.cle));
  return rangerSync(profil, JSON.stringify([...neuves, ...suivies.filter((c) => !deja(c))]));
}

/** Celles que ce profil garde ; refuse (`ProfileRefused`) si elles ne se déchiffrent pas. */
export function clesRangees(profil: Profil): CleRangee[] {
  return profil.fichiers === undefined ? [] : (JSON.parse(relireLeTexte(profil, profil.fichiers) as string) as CleRangee[]);
}

/** Les clés de fichier de ce profil ouvert, quel que soit le secret qui l'a ouvert. */
export const clesDeFichier = (profil: Profil): CleDeFichier[] => clesRangees(profil).map(({ par, cle }) => ({ par, cle: Uint8Array.from(cle) }));

// ── Ses réglages sur cet appareil ─────────────────────────────────────────────────────────────

/** Les délais que l'on peut choisir, en minutes ; 0 : seulement à l'ouverture. */
export const DELAIS = [1, 5, 15, 60, 0] as const;
export type Delai = (typeof DELAIS)[number];
const DELAI_DE_DEPART: Delai = 15;

/** Les réglages de ce profil ; vides si rien n'est gardé, ou si ce qui l'est ne se lit pas. */
function reglagesDe(profil: Profil): Record<string, unknown> {
  try {
    const lus = profil.reglages === undefined ? undefined : (JSON.parse(relireLeTexte(profil, profil.reglages) as string) as unknown);
    return lus && typeof lus === 'object' && !Array.isArray(lus) ? (lus as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Après combien de minutes sans geste la page se verrouille. */
export function delaiDe(profil: Profil): Delai {
  const { delai } = reglagesDe(profil);
  return DELAIS.find((d) => d === delai) ?? DELAI_DE_DEPART;
}

/** Garde ce délai ; ce qu'une version plus récente aurait réglé d'autre reste. Refusé par le navigateur, l'ancien vaut. */
export const garderLeDelai = (profil: Profil, delai: Delai): Promise<void> => garderLesReglages(profil, { delai });

/** Ce qui se retient de la passkey de cette protection (#927) : une marque, neuve à chaque protection, et son nom chez le gestionnaire si Tirelire l'a créée. Rien de la passkey elle-même. */
export interface PasskeyRetenue {
  marque: string;
  nom?: string;
}

export function passkeyRetenue(profil: Profil): PasskeyRetenue {
  const { passkey } = reglagesDe(profil) as { passkey?: Partial<PasskeyRetenue> };
  return { marque: typeof passkey?.marque === 'string' ? passkey.marque : '', ...(typeof passkey?.nom === 'string' && passkey.nom ? { nom: passkey.nom } : {}) };
}

export const retenirLaPasskey = (profil: Profil, passkey: PasskeyRetenue): Promise<void> => garderLesReglages(profil, { passkey });

async function garderLesReglages(profil: Profil, neufsReglages: Record<string, unknown>): Promise<void> {
  const reglages = await transiger<unknown>('readwrite', profil, (magasin, { rendre }, manque) => {
    remettreLaCle(magasin, profil, manque);
    const neufs = rangerSync(profil, JSON.stringify({ ...reglagesDe(profil), ...neufsReglages }));
    magasin.put(neufs, rangement(profil.id).reglages);
    rendre(neufs);
  });
  profil.reglages = reglages;
}

/** Où en est ce profil sur l'appareil ; `disparu` : il n'y est plus, sans que personne l'ait demandé. */
export async function etatDuProfil(id: string): Promise<'garde' | 'effacé' | 'retiré' | 'disparu'> {
  const db = await openIdb();
  try {
    return await transigerSur(db, 'readonly', (magasin, { rendre }) => {
      const [cle, trace] = [magasin.get(rangement(id).cle), magasin.get(rangement(id).efface)];
      trace.onsuccess = () => rendre(trace.result === RETIREE ? 'retiré' : trace.result !== undefined ? 'effacé' : cle.result === undefined ? 'disparu' : 'garde');
    });
  } finally {
    db.close();
  }
}

/** Les clés fermées que l'appareil garde, une par profil, telles que `openProfileKey` les attend, abîmées ou plus récentes comprises. Aucune : il n'est pas protégé. */
export async function lireLesProfils(): Promise<Array<{ profile: string; closed: unknown }>> {
  return (await lireLesCles()).map(({ profile, closed }) => ({ profile, closed }));
}

/** De même, avec ses clés de fichier et ses réglages, tels que l'appareil les garde. */
async function lireLesCles(): Promise<Array<{ profile: string; closed: unknown; fichiers: unknown; reglages: unknown }>> {
  const db = await openIdb();
  try {
    if (!(db.version > 1)) return [];
    return await transigerSur(db, 'readonly', (magasin, { rendre }) => {
      const cles = magasin.getAllKeys();
      cles.onsuccess = () => {
        const lues = [...new Set(cles.result.map(profilDe))].filter((id) => id !== undefined).map((profile) => ({ profile, f: magasin.get(rangement(profile).fichiers), g: magasin.get(rangement(profile).reglages), r: magasin.get(rangement(profile).cle) }));
        rendre([]);
        if (lues.length) lues.at(-1)!.r.onsuccess = () => rendre(lues.map(({ profile, r, f, g }) => ({ profile, closed: r.result as unknown, fichiers: f.result as unknown, reglages: g.result as unknown })));
      };
    });
  } finally {
    db.close();
  }
}

/** Le profil que ce secret ouvre, parmi tous ceux de l'appareil ; refuse (`ProfileRefused`) s'il n'en ouvre aucun. La page ne le tient pas encore. */
export async function trouverLeProfil(secret: ProfileSecret): Promise<Profil> {
  const profils = await lireLesCles();
  const { profile: id, key: cle } = await openProfileKey(profils, secret);
  const { closed: fermee, fichiers, reglages } = profils.find((p) => p.profile === id)!;
  return { id, cle, fermee, fichiers, reglages };
}

/** Le profil que ce secret ouvre par ce que la page en tient, quand l'appareil n'en garde plus rien ; refuse de même. */
export async function rouvrirLeProfilTenu(profil: Profil, secret: ProfileSecret): Promise<Profil> {
  await openProfileKey([{ profile: profil.id, closed: profil.fermee }], secret);
  return profil;
}
