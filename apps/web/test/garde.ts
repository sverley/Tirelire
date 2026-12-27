/**
 * Ce que l'application garde dans le navigateur, lu et écrit de la même façon sans protection et sous un profil (#908) :
 * le fichier, l'état et la marque d'un jeu, la liste, les abris, les repères du Bilan, le jeu de la page. Un test qui passe
 * par ici ne sait pas si c'est chiffré ; il reste vrai quand l'application protège.
 *
 * Sous un profil, le test dit d'abord par quel secret il s'ouvre (`suivreLeProfil`). Seul un test dont l'objet est la forme
 * gardée, ou ce qu'une version d'avant avait écrit, va droit au stockage.
 *
 * `regarder` et `aEcrire` servent aussi aux tests navigateur (`navigateur/garde.ts`), qui lisent le stockage d'une vraie page.
 */
import { openProfileKey, type ProfileSecret } from '@tirelire/core';
import { depuisTexte, fermer, lireEnClair, ouvrir, versTexte, type Abri } from '../src/lib/abri';
import { JEUX_KEY, lieuDans, PREMIER, type Lieu } from '../src/lib/jeux';
import { profilDe, rangement, rangerSync, relireLeTexte, relireSync, type Profil } from '../src/lib/profil';
import { contenu } from './baseEnMemoire';

/** Le stockage d'une page, tel quel. */
export interface Brut {
  base: ReadonlyMap<unknown, unknown>;
  local: Readonly<Record<string, string>>;
}
/** Ce qu'un jeu garde ; une entrée absente n'y est pas. */
export interface JeuGarde {
  fichier?: Uint8Array;
  instance?: string;
  marque?: string;
}
/** Un abri : où il est, ce qui y est écrit tel quel, et ce qu'il dit. */
export interface AbriGarde {
  cle: string;
  brut: string;
  abri: Abri | undefined;
}

const cleDeLaListe = (profil: Profil | undefined) => (profil ? `${rangement(profil.id).prefixe}${JEUX_KEY}` : JEUX_KEY);

/** Le profil de ce stockage que ce secret ouvre. */
export async function profilDuBrut({ base }: Pick<Brut, 'base'>, secret: ProfileSecret): Promise<Profil> {
  const ids = [...new Set([...base.keys()].flatMap((c) => profilDe(c) ?? []))];
  const profils = ids.map((profile) => ({ profile, closed: base.get(rangement(profile).cle) }));
  const { profile: id, key: cle } = await openProfileKey(profils, secret);
  return { id, cle, fermee: base.get(rangement(id).cle) };
}

/** Lit ce stockage, celui de ce profil s'il y en a un. */
export function regarder({ base, local }: Brut, profil: Profil | undefined) {
  if (!profil && [...base.keys()].some(profilDe)) throw new Error('Cet appareil est protégé : dites par quel secret le lire (`suivreLeProfil`).');
  const jeu = (id: string = PREMIER): JeuGarde => {
    const lieu = lieuDans(profil, id);
    const [f, i, m] = [lieu.fichier, lieu.instance, lieu.marque].map((c) => base.get(c));
    return {
      ...(f === undefined ? {} : { fichier: profil ? relireSync(profil, f) : (f as Uint8Array) }),
      ...(i === undefined ? {} : { instance: relireLeTexte(profil, i) as string }),
      ...(m === undefined ? {} : { marque: m as string }),
    };
  };
  const liste = () => relireLeTexte(profil, base.get(cleDeLaListe(profil))) as string | undefined;
  return {
    jeu,
    liste,
    /** Les abris de ce jeu. */
    abris: (id: string = PREMIER): AbriGarde[] => {
      const lieu = lieuDans(profil, id);
      return Object.keys(local).flatMap((cle) => {
        if (!cle.startsWith(lieu.abri)) return [];
        const brut = local[cle]!;
        const lu = profil ? ouvrir(profil, depuisTexte(brut)) : lireEnClair(brut);
        return [{ cle, brut, abri: lu === 'illisible' ? undefined : lu }];
      });
    },
    /** Tout ce que la base garde, sous les noms qu'il a sans profil ; les fichiers en base 64. */
    tout: (): Record<string, unknown> => {
      const ids = [...base.keys()].flatMap((c) => /^(?:jeu\/([^/]+)\/|profil\/[^/]+\/([^/]+)\/)/.exec(String(c))?.slice(1).filter(Boolean) ?? []);
      const lus: Record<string, unknown> = {};
      const l = liste();
      if (l !== undefined) lus[JEUX_KEY] = l;
      for (const id of new Set([PREMIER, ...(ids as string[])])) {
        const [noms, { fichier, instance, marque }] = [lieuDans(undefined, id), jeu(id)];
        if (fichier) lus[noms.fichier] = Buffer.from(fichier).toString('base64');
        if (instance !== undefined) lus[noms.instance] = instance;
        if (marque !== undefined) lus[noms.marque] = marque;
      }
      return lus;
    },
  };
}

/** Les entrées de la base qui donnent cela à ce jeu ; `null` ôte. Ce qui n'est pas nommé ne change pas. */
export function aEcrire(profil: Profil | undefined, id: string, donne: { [C in keyof JeuGarde]: JeuGarde[C] | null }): Array<[string, unknown]> {
  const lieu = lieuDans(profil, id);
  const de = (cle: string, v: Uint8Array | string | null | undefined, clair = false): Array<[string, unknown]> => (v === undefined ? [] : [[cle, v === null ? null : clair ? v : rangerSync(profil, v)]]);
  return [...de(lieu.fichier, donne.fichier), ...de(lieu.instance, donne.instance), ...de(lieu.marque, donne.marque, true)];
}

// ── Sans navigateur : le stockage d'`ecran.ts` ────────────────────────────────────────────────

let courant: Profil | undefined;
/** Les lectures et écritures qui suivent sont dans le profil que ce secret ouvre ; sans secret, hors de tout profil. */
export async function suivreLeProfil(secret?: ProfileSecret): Promise<Profil | undefined> {
  return (courant = secret && (await profilDuBrut({ base: contenu() }, secret)));
}
/** Le profil que `suivreLeProfil` a ouvert. */
export const profilSuivi = () => courant;
const lu = () => regarder({ base: contenu(), local: { ...localStorage } }, courant);

export const jeuGarde = (id?: string) => lu().jeu(id);
export const listeGardee = () => lu().liste();
export const abrisGardes = (id?: string) => lu().abris(id);
export const toutGarde = () => lu().tout();

/** Écrit à la place de l'application, comme une autre page l'aurait fait. */
export function poserLeJeu(donne: Parameters<typeof aEcrire>[2], id: string = PREMIER): void {
  for (const [cle, v] of aEcrire(courant, id, donne)) {
    if (v === null) contenu().delete(cle);
    else contenu().set(cle, v);
  }
}
export const poserLaListe = (texte: string) => void contenu().set(cleDeLaListe(courant), rangerSync(courant, texte));
/** Met un abri à ce jeu, sous ce nom. */
export function poserUnAbri(nom: string, abri: Abri, id: string = PREMIER): void {
  const lieu = lieuDans(courant, id);
  const texte = courant ? versTexte(fermer(courant, abri)) : JSON.stringify({ ...abri, contenu: Buffer.from(abri.contenu).toString('base64') });
  localStorage.setItem(lieu.abri + nom, texte);
}
/** Remet un abri qui était là, tel qu'il était. */
export const remettreUnAbri = ({ cle, brut }: Pick<AbriGarde, 'cle' | 'brut'>) => localStorage.setItem(cle, brut);
/** Où ce jeu se garde : pour `abriter`, par exemple. */
export const lieuGarde = (id: string = PREMIER): Lieu => lieuDans(courant, id);

/** Un repère du Bilan : `dernierPatron`, `patronDOuverture`, `blocsVus.<patron>`. */
export const repere = (nom: string, id: string = PREMIER) => localStorage.getItem(lieuDans(courant, id).reperes + nom);
export const poserUnRepere = (nom: string, valeur: string, id: string = PREMIER) => localStorage.setItem(lieuDans(courant, id).reperes + nom, valeur);

const cleDeLaPage = () => (courant ? `${rangement(courant.id).prefixeLocal}jeu` : 'tirelire.jeu');
/** Le jeu que la page retrouve quand on la recharge. */
export const jeuDeLaPage = () => sessionStorage.getItem(cleDeLaPage());
export const poserLeJeuDeLaPage = (id: string) => sessionStorage.setItem(cleDeLaPage(), id);
