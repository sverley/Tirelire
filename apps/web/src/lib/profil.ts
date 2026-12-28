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
 * La clé ouverte n'est que dans la mémoire de la page : rechargée, le profil est fermé. Rien ne suppose un seul
 * profil, ni que les autres ont la forme de celui-ci : une clé d'entrée qui porte leur préfixe est à eux, quelle qu'elle soit.
 *
 * Effacé, un profil laisse une trace sans donnée : la page qui le tenait encore ouvert sait qu'elle n'a pas à le
 * récrire, alors qu'elle le remet si c'est le navigateur qui a tout effacé.
 */
import { fileKeyFromSecret, openProfileData, openProfileDataSync, openProfileKey, sealProfileData, sealProfileDataSync, type ProfileOpener, type ProfileSecret, type ProfileSecrets } from '@tirelire/core';
import { EtatPlusRecent, JeuRetire, openIdb, STORE } from './base';

/** Un profil dont la page tient la clé. `fermee` : sa clé telle que l'appareil la garde ; `fichiers` : ses clés de fichier, de même. */
export interface Profil {
  readonly id: string;
  readonly cle: Uint8Array;
  readonly fermee: unknown;
  readonly fichiers?: unknown;
}

const RACINE = 'profil/';
const RACINE_LOCALE = 'tirelire/profil/';

/** Où l'appareil range ce qui est à un profil. */
export const rangement = (id: string) => ({
  /** Ce qui ouvre les clés de tout ce qu'il a dans la base. */
  prefixe: `${RACINE}${id}/`,
  /** De même dans `localStorage` et `sessionStorage`. */
  prefixeLocal: `${RACINE_LOCALE}${id}/`,
  cle: `${RACINE}${id}/cle`,
  /** Ses clés de fichier, chiffrées. */
  fichiers: `${RACINE}${id}/fichiers`,
  /** Il vient de données gardées en clair : ce qu'une page restée ouverte en mettrait encore à l'abri est à lui. */
  venu: `${RACINE}${id}/venu`,
  efface: `efface/${id}`,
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

let ouvert: Profil | undefined;

/** Le profil que cette page a ouvert. */
export const profilOuvert = (): Profil | undefined => ouvert;

/** Cette page se sert de ce profil, ou d'aucun. Ce qui a commencé sous le précédent finit sous lui. */
export function tenirLeProfil(profil: Profil | undefined): void {
  ouvert = profil;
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

/**
 * À l'entrée de chaque transaction, avant d'y rien lire d'autre : cette page peut-elle se servir de ce qui est gardé ?
 * Sans profil, non si l'appareil est protégé ; sous un profil, non s'il a été effacé. `manque` : le navigateur n'a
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
  const cle = magasin.get(r.cle);
  const traceEffacement = magasin.get(r.efface);
  traceEffacement.onsuccess = () => (traceEffacement.result === undefined ? suite(cle.result === undefined) : refuser(new ProfilEfface()));
}

export function remettreLaCle(magasin: IDBObjectStore, profil: Profil | undefined, manque: boolean): void {
  if (!profil || !manque) return;
  const r = rangement(profil.id);
  magasin.put(profil.fermee, r.cle);
  if (profil.fichiers !== undefined) magasin.put(profil.fichiers, r.fichiers);
}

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

/** Les clés de fichier que donnent ces secrets, telles qu'elles se rangent dans ce profil : une liste, à laquelle d'autres pourront s'ajouter. */
export function fermerLesClesDeFichier(profil: Profil, { code, passkey }: ProfileSecrets): unknown {
  const cles = [...(code === undefined ? [] : [{ par: 'code', cle: fileKeyFromSecret({ code }) }]), ...(passkey === undefined ? [] : [{ par: 'passkey', cle: fileKeyFromSecret({ passkey }) }])];
  return rangerSync(profil, JSON.stringify(cles.map(({ par, cle }) => ({ par, cle: [...cle] }))));
}

/** Les clés de fichier de ce profil ouvert, quel que soit le secret qui l'a ouvert. */
export function clesDeFichier(profil: Profil): CleDeFichier[] {
  if (profil.fichiers === undefined) return [];
  return (JSON.parse(relireLeTexte(profil, profil.fichiers) as string) as Array<{ par: ProfileOpener; cle: number[] }>).map(({ par, cle }) => ({ par, cle: Uint8Array.from(cle) }));
}

/** Les clés fermées que l'appareil garde, une par profil, telles que `openProfileKey` les attend, abîmées ou plus récentes comprises. Aucune : il n'est pas protégé. */
export async function lireLesProfils(): Promise<Array<{ profile: string; closed: unknown }>> {
  return (await lireLesCles()).map(({ profile, closed }) => ({ profile, closed }));
}

/** De même, avec ses clés de fichier, telles que l'appareil les garde. */
async function lireLesCles(): Promise<Array<{ profile: string; closed: unknown; fichiers: unknown }>> {
  const db = await openIdb();
  try {
    if (!(db.version > 1)) return [];
    return await transigerSur(db, 'readonly', (magasin, { rendre }) => {
      const cles = magasin.getAllKeys();
      cles.onsuccess = () => {
        const lues = [...new Set(cles.result.map(profilDe))].filter((id) => id !== undefined).map((profile) => ({ profile, f: magasin.get(rangement(profile).fichiers), r: magasin.get(rangement(profile).cle) }));
        rendre([]);
        if (lues.length) lues.at(-1)!.r.onsuccess = () => rendre(lues.map(({ profile, r, f }) => ({ profile, closed: r.result as unknown, fichiers: f.result as unknown })));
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
  const { closed: fermee, fichiers } = profils.find((p) => p.profile === id)!;
  return { id, cle, fermee, fichiers };
}
