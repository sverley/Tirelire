/**
 * Protéger ce que l'appareil garde en clair, ouvrir un profil, en refaire la protection (#906) et en effacer un (#908) ; se passer de protection, et la retirer (#983). Les écrans sont ceux de `verrou.svelte.ts` (#909).
 *
 * Protéger se fait en une transaction, celle qui change le numéro de la base (`base.ts`) : tout ce qui est en clair en
 * ressort chiffré, sous un profil neuf, ou rien ne change. Le navigateur n'ouvre cette transaction qu'une fois la base
 * fermée par toutes les autres pages : celles de cette version enregistrent, la ferment et rendent la main ; une page
 * figée, ou restée dans la version précédente, ne la ferme pas, et protéger se refuse. Lui retirer la main ne suffirait
 * pas : elle peut tenir une saisie, et la mettre à l'abri en clair en se fermant.
 *
 * `localStorage` n'est pas dans cette transaction : la saisie qui y était à l'abri est recueillie dans la base, chiffrée,
 * par la transaction ; ce qui reste en clair s'efface après elle, et sinon à l'ouverture suivante du profil. C'est
 * aussi ce qui reprend l'abri d'une page de la version précédente, restée ouverte sans tenir la base.
 *
 * Retirer le chiffrement est le chemin inverse, en une transaction aussi : tout ce que le profil garde redevient en clair, avec
 * le choix de s'en passer et la trace du profil, ou rien ne change. Le numéro de la base ne change pas : les autres pages rendent
 * d'abord la main de chaque jeu, tout enregistré, et celle qui ne la rend pas fait refuser. La trace empêche ensuite toute page
 * restée sous ce profil d'y récrire. Les saisies à l'abri sont recueillies dans la base ; les repères de `localStorage`
 * suivent après, et sinon à l'ouverture suivante.
 */
import { closeProfileKey, newProfileKey, openProfileKey, profileOpeners, ProfileRefused, uuidv7, type FileKey, type ProfileSecret, type ProfileSecrets } from '@tirelire/core';
import { cles as clesLocales, depuisTexte, fermer, lireEnClair, nomDeLaMarque, ouvrir, reprendre, stockage, type Abri } from './abri';
import { auPlus, AutresPagesOuvertes, EnregistrementRefuse, EtatPlusRecent, openIdb, ouvrirSous } from './base';
import { clesDeLInstance, JEUX_KEY, lieuDans, lireLeRegistre, lireLInstance, listeDe, nomPropose, PREMIER, type Registre } from './jeux';
import { adopter, AppareilProtege, clesRangees, EFFACE, fermerLesClesDeFichier, lireLesProfils, profilDe, profilOuvert, rangement, rangerSync, relireLeTexte, relireSync, remettreLaCle, RETIREE, SANS_PROTECTION, tenirLeProfil, tenirSansChiffrement, transiger, transigerSur, trouverLeProfil, type Profil } from './profil';
import { deplacerLesReperes, effacerLesReperes } from './rapport/reperes';
import { UneSeulePage } from './uneSeulePage';

/** Le temps laissé aux autres pages, en tout, avant de refuser : moins de dix secondes, travail compris. */
export const PATIENCE = 8000;
/** Dont celui de rendre la main d'un jeu ; le reste, pour fermer la base. */
const PATIENCE_DE_LA_MAIN = 4000;

/** L'appareil garde déjà un profil : une autre page l'a protégé, et celle-ci n'en ajoute pas un second (#909). */
export class DejaProtege extends Error {
  override name = 'DejaProtege';
  constructor() {
    super('Tirelire vient d’être protégé depuis une autre page de ce navigateur.');
  }
}

/** Plusieurs profils sont gardés ici, qu'une version plus récente a faits : celle-ci ne sait pas dire lequel effacer. */
export class PlusieursProfils extends Error {
  override name = 'PlusieursProfils';
  constructor() {
    super('Une version plus récente de Tirelire garde ici les données de plusieurs personnes. Mettez Tirelire à jour pour choisir lesquelles effacer. Rien n’a été effacé.');
  }
}

/** La protection de ce profil a été refaite depuis une autre page : celle-ci ne la refait pas par-dessus (#906). */
export class ProtectionRefaite extends Error {
  override name = 'ProtectionRefaite';
  constructor() {
    super('La protection de cet appareil vient d’être refaite depuis une autre page de Tirelire. Celle que vous prépariez ici ne vaut pas : le code que vous venez de voir n’ouvre rien, ne le gardez pas. Ce sont la passkey et le code donnés par l’autre page qui ouvrent.');
  }
}

const lieuEnClair = (id: string) => lieuDans(undefined, id);

// ── Ce qui est en clair ───────────────────────────────────────────────────────────────────────

const EN_CLAIR = /^(?:jeu\/([^/]+)\/)?(ledger\.sqlite|instance\.json|marque|abris)$/;

/** Le jeu en clair à qui est cette entrée de la base ; `undefined` si elle n'est pas à un jeu en clair. */
function jeuEnClair(cle: unknown): string | undefined {
  const m = typeof cle === 'string' ? EN_CLAIR.exec(cle) : null;
  return m ? (m[1] ?? PREMIER) : undefined;
}

/** Tout ce que la base garde en clair : les jeux, dans l'ordre, et ce qu'ils ont sous chaque clé. */
interface EnClair {
  jeux: string[];
  entrees: Map<string, unknown>;
}

function lireCeQuiEstEnClair(magasin: IDBObjectStore, suite: (c: EnClair) => void): void {
  const toutes = magasin.getAllKeys();
  toutes.onsuccess = () => {
    const cles = toutes.result.filter((c): c is string => c === JEUX_KEY || jeuEnClair(c) !== undefined);
    const jeux = new Set(cles.flatMap((c) => jeuEnClair(c) ?? []));
    const lues = cles.map((cle) => ({ cle, r: magasin.get(cle) }));
    const finir = () => suite({ jeux: [...(jeux.has(PREMIER) ? [PREMIER] : []), ...[...jeux].filter((j) => j !== PREMIER)], entrees: new Map(lues.map(({ cle, r }) => [cle, r.result as unknown])) });
    if (lues.length) lues.at(-1)!.r.onsuccess = finir;
    else finir();
  };
}

/**
 * La liste de ces jeux, telle que l'application la lit. Illisible, ou sans l'un d'eux, elle se complète : chaque jeu dont
 * le navigateur garde un fichier y est, sous un nom proposé. `aucune` : un jeu seul et sans nom n'en a pas.
 */
function listeEnClair({ jeux, entrees }: EnClair): { texte?: string; registre?: Registre } {
  const gardee = entrees.get(JEUX_KEY);
  const lue = lireLeRegistre(gardee);
  const valables = (lue?.jeux ?? []).filter((j) => typeof j?.id === 'string' && typeof j.nom === 'string');
  const oublies = jeux.filter((id) => entrees.has(lieuEnClair(id).fichier) && !valables.some((j) => j.id === id));
  if (lue && valables.length === lue.jeux.length && !oublies.length) return { texte: gardee as string, registre: lue };
  if (gardee === undefined && oublies.every((id) => id === PREMIER)) return {};
  const complete = [...valables];
  for (const id of oublies) complete.push({ id, nom: nomPropose(complete.map((j) => j.nom)) });
  if (!complete.length) return {};
  const registre: Registre = { ...lue, jeux: complete };
  return { texte: JSON.stringify(registre), registre };
}

const octetsDe = (v: unknown): Uint8Array | undefined => (v === undefined ? undefined : ArrayBuffer.isView(v) ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : new TextEncoder().encode(String(v)));

/** Le nom de la marque sous laquelle un abri en clair s'applique à ce jeu ; `undefined` si la base n'a rien de lui. */
function marqueEnClair(id: string, { entrees }: EnClair): string | null {
  return nomDeLaMarque(entrees.get(lieuEnClair(id).marque) as string | undefined);
}

/** Un jeu tel qu'il s'ouvrirait, pour en faire une copie. */
export interface Copie {
  id: string;
  /** Vide s'il est seul et sans nom. */
  nom: string;
  octets: Uint8Array;
  /** Les clés de ce jeu, si son instance en tient. */
  cles: FileKey[];
}

/** Les octets de chaque jeu gardé en clair, saisie mise à l'abri comprise. Rien de ce qui est gardé ne change. */
export async function lireLesCopies(): Promise<Copie[]> {
  const clair = await transiger<EnClair>('readonly', undefined, (magasin, { rendre }) => lireCeQuiEstEnClair(magasin, rendre));
  const { registre } = listeEnClair(clair);
  return clair.jeux.flatMap((id) => {
    const lieu = lieuEnClair(id);
    const fichier = octetsDe(clair.entrees.get(lieu.fichier));
    const { etat } = reprendre(lieu, { marque: clair.entrees.get(lieu.marque) as string | undefined, octets: fichier ?? new Uint8Array() }, clair.entrees.get(lieu.recueillis));
    const octets = etat?.octets ?? fichier;
    const instance = lireLInstance(etat?.instance ?? clair.entrees.get(lieu.instance));
    return octets ? [{ id, nom: registre?.jeux.find((j) => j.id === id)?.nom ?? '', octets, cles: clesDeLInstance(instance) }] : [];
  });
}

// ── Les abris en clair ────────────────────────────────────────────────────────────────────────

const ABRI_EN_CLAIR = /^tirelire\/(?:jeu\/([^/]+)\/)?abri\//;

/** Les abris en clair de `localStorage`, avec le jeu de chacun. */
function abrisEnClair(): Array<{ cle: string; id: string; abri: Abri | undefined }> {
  const s = stockage();
  return s
    ? clesLocales(s, 'tirelire/').flatMap((cle) => {
        const m = ABRI_EN_CLAIR.exec(cle);
        return m ? [{ cle, id: m[1] ?? PREMIER, abri: lireEnClair(s.getItem(cle)) }] : [];
      })
    : [];
}

const sApplique = (abri: Abri | undefined, marque: string | null | undefined): boolean => marque !== undefined && !!abri && Array.isArray(abri.marques) && abri.marques.includes(marque);

/** Dans une transaction, garde ces abris pour ce jeu du profil, hormis ceux qu'il garde `deja` : son ouverture les reprendra. */
function recueillir(magasin: IDBObjectStore, profil: Profil, id: string, abris: Abri[], deja: unknown): void {
  const gardes = Array.isArray(deja) ? (deja as unknown[]) : [];
  const lus = gardes.map((g) => ouvrir(profil, g));
  const neufs = abris.filter((a) => !lus.some((l) => l !== 'illisible' && l.le === a.le && l.instance === a.instance));
  if (neufs.length) magasin.put([...gardes, ...neufs.map((a) => fermer(profil, a))], lieuDans(profil, id).recueillis);
}

const effacerLocalement = (cles: Iterable<string>) => {
  const s = stockage();
  for (const c of cles) s?.removeItem(c);
};

/**
 * À l'ouverture d'un profil qui vient de données en clair : ce qui en reste dans `localStorage` — protéger s'est
 * interrompu avant de l'effacer, ou une page de la version précédente l'a écrit ensuite. L'abri qui s'applique encore à
 * un de ses jeux est recueilli, les autres s'effacent ; un abri qui s'applique à ce qui n'est pas à lui reste.
 */
async function reprendreLeClair(profil: Profil): Promise<void> {
  const abris = abrisEnClair();
  const { venu, prefixe } = rangement(profil.id);
  const { aEffacer, jeux } = await transiger<{ aEffacer: string[]; jeux: string[] }>(abris.length ? 'readwrite' : 'readonly', profil, (magasin, { rendre, annuler }) => {
    rendre({ aEffacer: [], jeux: [] });
    const marqueVenu = magasin.get(venu);
    const toutes = magasin.getAllKeys();
    toutes.onsuccess = () => {
      if (marqueVenu.result === undefined) return;
      const cles = toutes.result.filter((c): c is string => typeof c === 'string');
      const siens = new Set(jeuxDuProfil(cles, profil.id));
      const enClair = new Set(cles.flatMap((c) => jeuEnClair(c) ?? []));
      const lues = new Map(cles.filter((c) => /(?:^|\/)(?:marque|abris)$/.test(c)).map((c) => [c, magasin.get(c)]));
      const derniere = magasin.get(venu);
      derniere.onsuccess = () => {
        try {
          const autres = [...lues].flatMap(([c, r]) => (c.endsWith('marque') && !c.startsWith(prefixe) ? [r.result as unknown] : []));
          const aRecueillir = new Map<string, Abri[]>();
          const vus: string[] = [];
          for (const { cle, id, abri } of abris) {
            const marque = siens.has(id) ? nomDeLaMarque(lues.get(lieuDans(profil, id).marque)?.result as string | undefined) : undefined;
            if (abri && sApplique(abri, marque)) aRecueillir.set(id, [...(aRecueillir.get(id) ?? []), abri]);
            else if (enClair.has(id) || (Array.isArray(abri?.marques) && abri.marques.some((m) => m !== null && autres.includes(m)))) continue;
            vus.push(cle);
          }
          for (const [id, a] of aRecueillir) recueillir(magasin, profil, id, a, lues.get(lieuDans(profil, id).recueillis)?.result);
          rendre({ aEffacer: vus, jeux: [...siens].filter((id) => !enClair.has(id)) });
        } catch (err) {
          annuler(err);
        }
      };
    };
  });
  effacerLocalement(aEffacer);
  for (const id of jeux) deplacerLesReperes(lieuEnClair(id).reperes, lieuDans(profil, id).reperes);
}

// ── Protéger ──────────────────────────────────────────────────────────────────────────────────

/** Dans la transaction : chiffre tout ce qui est en clair, à la place que le profil lui donne, et l'ôte de l'ancienne. `seul` : y renonce si l'appareil garde déjà un profil. */
function chiffrerTout(magasin: IDBObjectStore, profil: Profil, seul: boolean, annuler: (err: unknown) => void): void {
  if (!seul) return chiffrer(magasin, profil, annuler);
  const cles = magasin.getAllKeys();
  cles.onsuccess = () => (cles.result.some(profilDe) ? annuler(new DejaProtege()) : chiffrer(magasin, profil, annuler));
}

function chiffrer(magasin: IDBObjectStore, profil: Profil, annuler: (err: unknown) => void): void {
  const r = rangement(profil.id);
  magasin.put(profil.fermee, r.cle);
  magasin.put(profil.fichiers, r.fichiers);
  magasin.delete(SANS_PROTECTION);
  lireCeQuiEstEnClair(magasin, (clair) => {
    try {
      if (!clair.entrees.size) return;
      magasin.put(true, r.venu);
      const { texte } = listeEnClair(clair);
      if (texte !== undefined) magasin.put(rangerSync(profil, texte), listeDe(profil));
      const abris = abrisEnClair();
      for (const id of clair.jeux) {
        const [de, vers] = [lieuEnClair(id), lieuDans(profil, id)];
        for (const quoi of ['fichier', 'instance'] as const) {
          const v = clair.entrees.get(de[quoi]);
          if (v !== undefined) magasin.put(rangerSync(profil, octetsDe(v)!), vers[quoi]);
        }
        const marque = clair.entrees.get(de.marque);
        if (marque !== undefined) magasin.put(marque, vers.marque);
        const recueillis = clair.entrees.get(de.recueillis);
        const siens = [...abris.flatMap(({ id: jeu, abri }) => (jeu === id && abri ? [abri] : [])), ...(Array.isArray(recueillis) ? (recueillis as Abri[]) : [])].filter((a) => sApplique(a, marqueEnClair(id, clair)));
        recueillir(magasin, profil, id, siens, undefined);
      }
      for (const cle of clair.entrees.keys()) magasin.delete(cle);
    } catch (err) {
      annuler(err);
    }
  });
}

/** Demande la main sur ces jeux, sans la retirer à personne, puis fait ; elles se rendent ensuite. */
async function enTenantLesJeux<T>(verrous: string[], attente: number, faire: () => Promise<T>): Promise<T> {
  const mains = verrous.map((v) => new UneSeulePage(v));
  try {
    const obtenues = await Promise.all(mains.map((m) => m.obtenir(attente)));
    if (obtenues.includes(false)) throw new AutresPagesOuvertes();
    return await faire();
  } finally {
    for (const m of mains) m.quitter();
  }
}

/**
 * Protège cet appareil par un profil neuf, que ces secrets ouvrent : tout ce qui y est en clair est à lui, chiffré, sans
 * qu'un octet en change ; rien n'est en clair, il naît vide. La page tient ensuite ce profil. Refusé — un secret impropre,
 * une autre page qui ne se ferme pas (`AutresPagesOuvertes`), le navigateur qui n'enregistre pas (`EnregistrementRefuse`) —,
 * rien n'a changé. `tenus` : les verrous des jeux que cette page tient déjà, tout enregistré. `fin` : l'instant où renoncer
 * (`performance.now`), si le geste a commencé avant cet appel. `seul` : ce profil est le premier de l'appareil, ou ne naît pas (`DejaProtege`).
 */
export async function proteger(secrets: ProfileSecrets, { tenus = [], fin = performance.now() + PATIENCE, seul = false }: { tenus?: readonly string[]; fin?: number; seul?: boolean } = {}): Promise<Profil> {
  const cle = newProfileKey();
  const neuf: Profil = { id: uuidv7(), cle, fermee: await closeProfileKey(cle, secrets) };
  const profil: Profil = { ...neuf, fichiers: fermerLesClesDeFichier(neuf, secrets) };
  const reste = () => Math.max(0, fin - performance.now());
  const { version, jeux, rienEnClair } = await auPlus(ceQuilYA(reste()), reste());
  const verrous = [...new Set([PREMIER, ...jeux])].map((id) => lieuEnClair(id).verrou);
  await enTenantLesJeux(
    rienEnClair ? [] : verrous.filter((v) => !tenus.includes(v)),
    Math.min(PATIENCE_DE_LA_MAIN, reste()),
    async () => {
      let fait = version > 1 && rienEnClair;
      /** Une autre page a changé le numéro au même moment. */
      let devancee = false;
      try {
        if (fait) await ajouterUnProfil(profil, seul);
        else
          (
            await ouvrirSous(version + 1, reste(), (magasin, annuler) => {
              fait = true;
              chiffrerTout(magasin, profil, seul, annuler);
            })
          ).close();
        devancee = !fait;
        if (devancee) throw new AutresPagesOuvertes();
      } catch (err) {
        if (err instanceof DejaProtege) throw err;
        devancee ||= err instanceof DOMException && err.name === 'VersionError';
        if (seul && devancee && (await lireLesProfils().catch(() => [])).length) throw new DejaProtege();
        if (devancee || err instanceof AutresPagesOuvertes) throw new AutresPagesOuvertes();
        throw new EnregistrementRefuse('vos données ne sont pas protégées, rien n’en a changé et rien n’a été effacé', err);
      }
    },
  );
  tenirLeProfil(profil);
  // Protégé : ce qui resterait en clair hors de la base s'efface ici, ou à la prochaine ouverture du profil.
  await reprendreLeClair(profil).catch(() => undefined);
  return profil;
}

/** Le numéro de la base, et ce qui y est en clair. */
async function ceQuilYA(delai: number): Promise<{ version: number; jeux: string[]; rienEnClair: boolean }> {
  const db = await ouvrirSous(undefined, delai);
  try {
    const { jeux, entrees } = await transigerSur<EnClair>(db, 'readonly', (magasin, { rendre }) => lireCeQuiEstEnClair(magasin, rendre));
    return { version: db.version, jeux, rienEnClair: !entrees.size };
  } finally {
    db.close();
  }
}

/** Sur un appareil déjà passé par là, et sans rien en clair, un profil naît sans que les autres pages se ferment. */
async function ajouterUnProfil(profil: Profil, seul: boolean): Promise<void> {
  const db = await openIdb();
  try {
    await transigerSur<void>(db, 'readwrite', (magasin, { annuler }) => chiffrerTout(magasin, profil, seul, annuler));
  } finally {
    db.close();
  }
}

/** Les jeux que ces clés rangent sous ce profil. */
const jeuxDuProfil = (cles: readonly IDBValidKey[], id: string): string[] => [...new Set(cles.flatMap((c) => (profilDe(c) === id && String(c).split('/').length > 3 ? [String(c).split('/')[2]!] : [])))];

// ── Sans chiffrement (#983) ────────────────────────────────────────────────────────────────────

/** L'utilisateur a-t-il choisi de se servir de cet appareil sans chiffrement ? Refuse (`AppareilProtege`) s'il est protégé. */
export const sansChiffrementChoisie = (): Promise<boolean> =>
  transiger<boolean>('readonly', undefined, (magasin, { rendre }) => {
    const choix = magasin.get(SANS_PROTECTION);
    choix.onsuccess = () => rendre(choix.result !== undefined);
  });

/** Retient ce choix, et rien d'autre ne change : ce qui est déjà là en clair y reste tel quel. Une autre page a protégé l'appareil : refusé (`DejaProtege`). La page s'en sert ensuite. */
export async function choisirSansChiffrement(): Promise<void> {
  try {
    await transiger<void>('readwrite', undefined, (magasin) => void magasin.put(true, SANS_PROTECTION));
  } catch (err) {
    if (err instanceof AppareilProtege) throw new DejaProtege();
    if (err instanceof AutresPagesOuvertes) throw err;
    throw new EnregistrementRefuse('votre choix n’est pas retenu, et rien n’a changé', err);
  }
  tenirSansChiffrement();
}

/** La page se sert de ce que l'appareil garde en clair, l'utilisateur l'ayant choisi avant. */
export async function reprendreSansChiffrement(): Promise<void> {
  await acheverLeRetrait().catch(() => undefined);
  tenirSansChiffrement();
}

/** Retirer le chiffrement ne se peut pas, et rien n'a changé : le message dit pourquoi, et quoi faire. */
export class RetraitImpossible extends Error {
  override name = 'RetraitImpossible';
  constructor(pourquoi: string) {
    super(`${pourquoi} Vos données restent chiffrées, et rien n’a changé.`);
  }
}

/** Ce que rend un déchiffrement, ou le refus qui dit ce qui ne se lit pas. */
function siCelaSeLit<T>(lire: () => T, pourquoi: () => string): T {
  try {
    return lire();
  } catch (err) {
    throw err instanceof ProfileRefused ? new RetraitImpossible(pourquoi()) : err;
  }
}

/** Dans la transaction : remet en clair tout ce que ce profil garde, ôte le profil, et retient que l'appareil est sans chiffrement. `jeux` : ceux dont la page tient la main. */
function dechiffrerTout(magasin: IDBObjectStore, profil: Profil, jeux: ReadonlySet<string>, annuler: (err: unknown) => void): void {
  const r = rangement(profil.id);
  const toutes = magasin.getAllKeys();
  toutes.onsuccess = () => {
    const cles = toutes.result.filter((c): c is string => typeof c === 'string');
    if (cles.some((c) => ![undefined, profil.id].includes(profilDe(c)))) return annuler(new RetraitImpossible('Une version plus récente de Tirelire garde ici les données de plusieurs personnes : mettez Tirelire à jour.'));
    if (cles.some((c) => c === JEUX_KEY || jeuEnClair(c) !== undefined))
      return annuler(new RetraitImpossible('Ce navigateur garde aussi des données non chiffrées, d’avant, que retirer le chiffrement remplacerait. Enregistrez une copie de chacun de vos jeux de données, effacez les données de ce site dans votre navigateur, puis rouvrez vos copies.'));
    const siens = jeuxDuProfil(cles, profil.id);
    // Une autre page vient de l'ajouter, et peut s'en servir.
    if (siens.some((id) => !jeux.has(id))) return annuler(new AutresPagesOuvertes());
    const siennes = cles.filter((c) => c.startsWith(r.prefixe));
    const connues = new Set([r.cle, r.fichiers, r.reglages, r.venu, listeDe(profil), ...siens.flatMap((id) => (({ fichier, instance, marque, recueillis }) => [fichier, instance, marque, recueillis])(lieuDans(profil, id)))]);
    if (siennes.some((c) => !connues.has(c))) return annuler(new RetraitImpossible('Une version plus récente de Tirelire a rangé ici ce que celle-ci ne sait pas remettre en clair : mettez Tirelire à jour.'));
    const lues = new Map(siennes.map((c) => [c, magasin.get(c)]));
    [...lues.values()].at(-1)!.onsuccess = () => {
      try {
        const gardee = (cle: string) => lues.get(cle)?.result as unknown;
        const liste = siCelaSeLit(() => relireLeTexte(profil, gardee(listeDe(profil))), () => 'La liste de vos jeux de données ne se lit pas.');
        const nomDe = (id: string) => {
          const nom = lireLeRegistre(liste)?.jeux.find((j) => j.id === id)?.nom;
          return nom ? `Le jeu de données « ${nom} »` : 'Ce jeu de données';
        };
        const entrees = new Map<string, unknown>(liste === undefined ? [] : [[JEUX_KEY, liste]]);
        for (const id of siens) {
          const [de, vers] = [lieuDans(profil, id), lieuEnClair(id)];
          const abime = () => `${nomDe(id)} est abîmé : retirez-le d’abord, dans « Jeux de données ».`;
          if (gardee(de.fichier) !== undefined) entrees.set(vers.fichier, siCelaSeLit(() => relireSync(profil, gardee(de.fichier)), abime));
          if (gardee(de.instance) !== undefined) entrees.set(vers.instance, siCelaSeLit(() => relireLeTexte(profil, gardee(de.instance)), abime));
          if (gardee(de.marque) !== undefined) entrees.set(vers.marque, gardee(de.marque));
          const abris = abrisDuProfil(profil, id, gardee(de.recueillis));
          if (abris.includes('illisible')) throw new RetraitImpossible(`${nomDe(id)} a une saisie, faite juste avant de fermer, qui ne se lit pas : ouvrez-le, faites-y une modification, puis recommencez.`);
          const siensAussi = (abris as Abri[]).filter((a) => sApplique(a, nomDeLaMarque(gardee(de.marque) as string | undefined)));
          if (siensAussi.length) entrees.set(vers.recueillis, siensAussi);
        }
        const { texte } = listeEnClair({ jeux: siens, entrees });
        if (texte !== undefined) entrees.set(JEUX_KEY, texte);
        for (const [cle, v] of entrees) magasin.put(v, cle);
        for (const cle of siennes) magasin.delete(cle);
        magasin.put(RETIREE, r.efface);
        magasin.put(true, SANS_PROTECTION);
      } catch (err) {
        annuler(err);
      }
    };
  };
}

/** Les saisies de ce jeu que ce profil a mises à l'abri, dans `localStorage` et dans la base. */
function abrisDuProfil(profil: Profil, id: string, recueillis: unknown): Array<Abri | 'illisible'> {
  const s = stockage();
  const locaux = s ? clesLocales(s, lieuDans(profil, id).abri).map((c) => depuisTexte(s.getItem(c) ?? '')) : [];
  return [...locaux, ...(Array.isArray(recueillis) ? (recueillis as unknown[]) : [])].map((ferme) => ouvrir(profil, ferme));
}

/**
 * Retire la protection de cet appareil (#983) : tout ce que ce profil garde redevient en clair, sans qu'un octet en change, et le
 * profil n'est plus. Refusé — une autre page qui ne rend pas la main (`AutresPagesOuvertes`), ce qui ne se lit pas ou ne se
 * comprend pas (`RetraitImpossible`), le navigateur qui n'enregistre pas (`EnregistrementRefuse`) —, rien n'a changé.
 * `tenus`, `fin` : comme pour `proteger`. La page se sert ensuite de l'appareil sans chiffrement.
 */
export async function retirerLeChiffrement(profil: Profil, { tenus = [], fin = performance.now() + PATIENCE }: { tenus?: readonly string[]; fin?: number } = {}): Promise<void> {
  refuserUneProtectionPlusRecente(profil.fermee);
  const reste = () => Math.max(0, fin - performance.now());
  const cles = await auPlus(
    transiger<IDBValidKey[]>('readonly', profil, (magasin, { rendre }) => {
      const toutes = magasin.getAllKeys();
      toutes.onsuccess = () => rendre(toutes.result);
    }),
    reste(),
  );
  const jeux = new Set([PREMIER, ...jeuxDuProfil(cles, profil.id)]);
  const verrous = [...jeux].map((id) => lieuDans(profil, id).verrou);
  await enTenantLesJeux(
    verrous.filter((v) => !tenus.includes(v)),
    Math.min(PATIENCE_DE_LA_MAIN, reste()),
    async () => {
      /** La transaction a commencé : elle va à son terme. Avant, passé `fin`, on y renonce, et elle ne fera rien. */
      let etat: '' | 'commencee' | 'renonce' = '';
      const faite = transiger<void>('readwrite', profil, (magasin, { annuler }, manque) => {
        if (etat === 'renonce') return annuler(new AutresPagesOuvertes());
        etat = 'commencee';
        refuserUneProtectionPlusRecente(profil.fermee);
        if (manque) throw new RetraitImpossible('Votre navigateur a effacé ce que cet appareil gardait : gardez cette page ouverte, et enregistrez une copie de vos données.');
        dechiffrerTout(magasin, profil, jeux, annuler);
      });
      let minuterie: ReturnType<typeof setTimeout> | undefined;
      const tropTard = new Promise<never>((_, refuser) => {
        minuterie = setTimeout(() => {
          if (etat) return;
          etat = 'renonce';
          refuser(new AutresPagesOuvertes());
        }, reste());
      });
      try {
        await Promise.race([faite, tropTard]);
      } catch (err) {
        faite.catch(() => undefined);
        if ([RetraitImpossible, ProfileRefused, EtatPlusRecent, AutresPagesOuvertes].some((c) => err instanceof c)) throw err;
        throw new EnregistrementRefuse('le chiffrement n’est pas retiré, rien n’a changé et rien n’a été effacé', err);
      } finally {
        clearTimeout(minuterie);
      }
    },
  );
  tenirSansChiffrement();
  await acheverLeRetrait().catch(() => undefined);
}

/**
 * Ce qui reste, hors de la base, des profils dont la protection a été retirée : les repères du Bilan rejoignent leur jeu, et les
 * abris s'effacent, déjà recueillis, ou d'une page qui ne le pouvait plus. Ce qui a manqué se refait à l'ouverture suivante.
 */
async function acheverLeRetrait(): Promise<void> {
  const retires = await transiger<string[]>('readonly', undefined, (magasin, { rendre }) => {
    rendre([]);
    const toutes = magasin.getAllKeys();
    toutes.onsuccess = () => {
      const traces = toutes.result.flatMap((c) => (typeof c === 'string' && c.startsWith(EFFACE) ? [{ id: c.slice(EFFACE.length), r: magasin.get(c) }] : []));
      if (traces.length) traces.at(-1)!.r.onsuccess = () => rendre(traces.flatMap(({ id, r }) => (r.result === RETIREE ? [id] : [])));
    };
  });
  const s = stockage();
  if (!s) return;
  for (const id of retires) {
    const { prefixeLocal, effaceLocal } = rangement(id);
    try {
      if (s.getItem(effaceLocal) === null) s.setItem(effaceLocal, RETIREE);
      sessionStorage.removeItem(`${prefixeLocal}jeu`);
    } catch {
      /* la trace de la base suffit à ne rien y récrire */
    }
    const siennes = clesLocales(s, prefixeLocal).map((c) => c.slice(prefixeLocal.length).split('/'));
    for (const jeu of new Set(siennes.map(([jeu]) => jeu!))) deplacerLesReperes(`${prefixeLocal}${jeu}/`, lieuEnClair(jeu).reperes);
    effacerLocalement(siennes.filter(([, quoi]) => quoi === 'abri').map((c) => prefixeLocal + c.join('/')));
  }
}

// ── Ouvrir, effacer ───────────────────────────────────────────────────────────────────────────

/** Ouvre le profil que ce secret désigne, parmi tous ceux de l'appareil ; la page s'en sert ensuite. Refuse (`ProfileRefused`) s'il n'en ouvre aucun : rien n'a changé. */
export async function ouvrirLeProfil(secret: ProfileSecret): Promise<Profil> {
  const profil = await trouverLeProfil(secret);
  try {
    await reprendreLeClair(profil);
  } catch (err) {
    if (err instanceof AutresPagesOuvertes) throw err;
    // S'ouvrir sans elle la perdrait au premier enregistrement.
    throw new EnregistrementRefuse('une saisie faite juste avant de fermer n’a pas pu être reprise ; elle est toujours là, et rien n’a été effacé', err);
  }
  tenirLeProfil(profil);
  return profil;
}

// ── Refaire la protection ─────────────────────────────────────────────────────────────────────

/** Cette passkey ouvre-t-elle déjà quelque chose sur cet appareil ? */
export async function ouvreDeja(passkey: Uint8Array): Promise<boolean> {
  try {
    await openProfileKey(await lireLesProfils(), { passkey });
    return true;
  } catch (err) {
    if (err instanceof ProfileRefused) return false;
    throw err;
  }
}

/**
 * Referme la clé de ce profil avec ces seuls secrets (#906) : ceux d'avant n'ouvrent plus l'appareil. Rien d'autre n'est
 * récrit, puisque la clé est la même. Les clés de fichier d'avant se gardent derrière les nouvelles, pour rouvrir les
 * fichiers d'avant ; si elles ne se lisent pas, elles se perdent, et ces fichiers redemanderont leur secret.
 *
 * Tout se fait en une transaction, ou rien ne change. `depart` : la clé fermée que l'appareil gardait quand le geste a
 * commencé ; une autre depuis, et une autre page l'a devancé (`ProtectionRefaite`). Rend vrai si l'appareil n'avait plus rien du profil.
 */
export async function refaireLaProtection(profil: Profil, secrets: ProfileSecrets, depart: unknown): Promise<boolean> {
  const fermee = await closeProfileKey(profil.cle, secrets);
  try {
    const { fichiers, manque } = await transiger<{ fichiers: unknown; manque: boolean }>('readwrite', profil, (magasin, { rendre }, manque) => {
      refuserUneProtectionPlusRecente(profil.fermee);
      if (JSON.stringify(profil.fermee) !== JSON.stringify(depart)) throw new ProtectionRefaite();
      const r = rangement(profil.id);
      const fichiers = fermerLesClesDeFichier(profil, secrets, clesDAvant(profil));
      remettreLaCle(magasin, profil, manque);
      magasin.put(fermee, r.cle);
      magasin.put(fichiers, r.fichiers);
      rendre({ fichiers, manque });
    });
    adopter(profil, { ...profil, fermee, fichiers });
    return manque;
  } catch (err) {
    if ([ProtectionRefaite, ProfileRefused, AutresPagesOuvertes, EtatPlusRecent].some((c) => err instanceof c)) throw err;
    throw new EnregistrementRefuse('la protection n’est pas refaite, et l’ancienne vaut toujours', err);
  }
}

function clesDAvant(profil: Profil): ReturnType<typeof clesRangees> {
  try {
    return clesRangees(profil);
  } catch {
    return [];
  }
}

/** Abîmée, elle se refait ; écrite par une version plus récente, elle peut porter ce que celle-ci ne sait pas refaire (C8). */
function refuserUneProtectionPlusRecente(fermee: unknown): void {
  try {
    profileOpeners(fermee);
  } catch (err) {
    if (err instanceof ProfileRefused && err.reason === 'cle-recente') throw err;
  }
}

/**
 * Efface de l'appareil un profil et tout ce qui est à lui, sans l'ouvrir, même si sa clé fermée est abîmée. Les autres
 * ne changent pas. Une page qui le tenait ouvert n'y écrit plus rien. Le navigateur le refuse : rien n'est effacé.
 */
export async function effacerLeProfil(id: string): Promise<void> {
  const r = rangement(id);
  const abris = abrisEnClair();
  const db = await openIdb();
  let laisses: { venu: boolean; siens: string[]; enClair: Set<string>; autres: unknown[] };
  try {
    laisses = await transigerSur(db, 'readwrite', (magasin, { rendre }) => {
      const venu = magasin.get(r.venu);
      const toutes = magasin.getAllKeys();
      toutes.onsuccess = () => {
        const cles = toutes.result.filter((c) => profilDe(c) === id);
        const autres = toutes.result.filter((c): c is string => typeof c === 'string' && c.endsWith('marque') && profilDe(c) !== id).map((c) => magasin.get(c));
        for (const c of cles) magasin.delete(c);
        if (cles.length || profilOuvert()?.id === id) magasin.put(true, r.efface);
        const lues = magasin.get(r.efface);
        lues.onsuccess = () => rendre({ venu: venu.result !== undefined, siens: jeuxDuProfil(cles, id), enClair: new Set(toutes.result.flatMap((c) => jeuEnClair(c) ?? [])), autres: autres.map((a) => a.result as unknown) });
      };
    });
  } catch (err) {
    throw new EnregistrementRefuse('rien n’a été effacé', err);
  } finally {
    db.close();
  }
  const s = stockage();
  if (s) effacerLocalement(clesLocales(s, r.prefixeLocal));
  try {
    s?.setItem(r.effaceLocal, '1');
    sessionStorage.removeItem(`${r.prefixeLocal}jeu`);
  } catch {
    /* la trace de la base suffit à ne rien y récrire */
  }
  if (laisses.venu) {
    // Ce qui en restait en clair n'est plus à personne.
    effacerLocalement(abris.filter(({ id: jeu, abri }) => !laisses.enClair.has(jeu) && !abri?.marques?.some((m) => m !== null && laisses.autres.includes(m))).map((a) => a.cle));
    for (const jeu of laisses.siens) if (!laisses.enClair.has(jeu)) effacerLesReperes(lieuEnClair(jeu).reperes);
  }
  if (profilOuvert()?.id === id) tenirLeProfil(undefined);
}

/** Efface tout ce que cet appareil garde, sans l'ouvrir, quand un seul profil y est (#909) ; refuse (`PlusieursProfils`) d'en choisir un parmi plusieurs. */
export async function effacerLeSeulProfil(): Promise<void> {
  const profils = await lireLesProfils();
  if (profils.length > 1) throw new PlusieursProfils();
  if (profils[0]) await effacerLeProfil(profils[0].profile);
  // Verrouillée, la page tient encore le sien, que le navigateur a pu perdre : rien de lui ne doit s'y récrire (#906).
  const tenu = profilOuvert();
  if (tenu) await effacerLeProfil(tenu.id);
}
