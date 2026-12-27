/**
 * Protéger ce que l'appareil garde en clair, ouvrir un profil et en effacer un (#908). Aucun écran ne l'appelle encore (#909).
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
 */
import { closeProfileKey, newProfileKey, uuidv7, type ProfileSecret, type ProfileSecrets } from '@tirelire/core';
import { cles as clesLocales, fermer, lireEnClair, nomDeLaMarque, ouvrir, reprendre, stockage, type Abri } from './abri';
import { auPlus, AutresPagesOuvertes, EnregistrementRefuse, openIdb, ouvrirSous } from './base';
import { JEUX_KEY, lieuDans, lireLeRegistre, listeDe, nomPropose, PREMIER, type Registre } from './jeux';
import { entrer, profilDe, profilOuvert, rangement, rangerSync, tenirLeProfil, transiger, transigerSur, trouverLeProfil, type Profil } from './profil';
import { deplacerLesReperes, effacerLesReperes } from './rapport/reperes';
import { UneSeulePage } from './uneSeulePage';

/** Le temps laissé aux autres pages, en tout, avant de refuser : moins de dix secondes, travail compris. */
export const PATIENCE = 8000;
/** Dont celui de rendre la main d'un jeu ; le reste, pour fermer la base. */
const PATIENCE_DE_LA_MAIN = 4000;

const lieuEnClair = (id: string) => lieuDans(undefined, id);

// ── Ce qui est en clair ───────────────────────────────────────────────────────────────────────

const EN_CLAIR = /^(?:jeu\/([^/]+)\/)?(ledger\.sqlite|instance\.json|marque)$/;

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
}

/** Les octets de chaque jeu gardé en clair, saisie mise à l'abri comprise. Rien de ce qui est gardé ne change. */
export async function lireLesCopies(): Promise<Copie[]> {
  const clair = await transiger<EnClair>('readonly', undefined, (magasin, { rendre }) => lireCeQuiEstEnClair(magasin, rendre));
  const { registre } = listeEnClair(clair);
  return clair.jeux.flatMap((id) => {
    const lieu = lieuEnClair(id);
    const fichier = octetsDe(clair.entrees.get(lieu.fichier));
    const { etat } = reprendre(lieu, { marque: clair.entrees.get(lieu.marque) as string | undefined, octets: fichier ?? new Uint8Array() });
    const octets = etat?.octets ?? fichier;
    return octets ? [{ id, nom: registre?.jeux.find((j) => j.id === id)?.nom ?? '', octets }] : [];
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
  if (neufs.length) magasin.put([...gardes, ...neufs.map((a) => fermer(profil, a))], lieuDans(profil, id).recueillis!);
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
          for (const [id, a] of aRecueillir) recueillir(magasin, profil, id, a, lues.get(lieuDans(profil, id).recueillis!)?.result);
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

/** Dans la transaction : chiffre tout ce qui est en clair, à la place que le profil lui donne, et l'ôte de l'ancienne. */
function chiffrerTout(magasin: IDBObjectStore, profil: Profil, annuler: (err: unknown) => void): void {
  const r = rangement(profil.id);
  magasin.put(profil.fermee, r.cle);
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
        const siens = abris.flatMap(({ id: jeu, abri }) => (jeu === id && abri && sApplique(abri, marqueEnClair(id, clair)) ? [abri] : []));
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
 * (`performance.now`), si le geste a commencé avant cet appel.
 */
export async function proteger(secrets: ProfileSecrets, { tenus = [], fin = performance.now() + PATIENCE }: { tenus?: readonly string[]; fin?: number } = {}): Promise<Profil> {
  const cle = newProfileKey();
  const profil: Profil = { id: uuidv7(), cle, fermee: await closeProfileKey(cle, secrets) };
  const reste = () => Math.max(0, fin - performance.now());
  const { version, jeux, rienEnClair } = await auPlus(ceQuilYA(reste()), reste());
  const verrous = [...new Set([PREMIER, ...jeux])].map((id) => lieuEnClair(id).verrou);
  await enTenantLesJeux(
    rienEnClair ? [] : verrous.filter((v) => !tenus.includes(v)),
    Math.min(PATIENCE_DE_LA_MAIN, reste()),
    async () => {
      let fait = version > 1 && rienEnClair;
      try {
        if (fait) await ajouterUnProfil(profil);
        else
          (
            await ouvrirSous(version + 1, reste(), (magasin, annuler) => {
              fait = true;
              chiffrerTout(magasin, profil, annuler);
            })
          ).close();
        if (!fait) throw new AutresPagesOuvertes(); // une autre page a changé le numéro au même moment
      } catch (err) {
        if (err instanceof AutresPagesOuvertes || (err instanceof DOMException && err.name === 'VersionError')) throw new AutresPagesOuvertes();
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
async function ajouterUnProfil(profil: Profil): Promise<void> {
  const db = await openIdb();
  try {
    await transigerSur<void>(db, 'readwrite', (magasin, { annuler }) => chiffrerTout(magasin, profil, annuler));
  } finally {
    db.close();
  }
}

/** Les jeux que ces clés rangent sous ce profil. */
const jeuxDuProfil = (cles: readonly IDBValidKey[], id: string): string[] => [...new Set(cles.flatMap((c) => (profilDe(c) === id && String(c).split('/').length > 3 ? [String(c).split('/')[2]!] : [])))];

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
        if (cles.length) magasin.put(true, r.efface);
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
