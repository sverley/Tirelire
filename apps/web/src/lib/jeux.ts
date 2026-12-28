/**
 * Les jeux de données que ce navigateur tient (D88, D100, #299) : où chacun se garde, son nom, et lequel ouvrir.
 *
 * Tous sont dans la même base que `db.ts`, chacun sous ses clés : son fichier, l'état de son instance et sa
 * marque. Le premier garde celles d'avant #299, et le nom de verrou d'avant (`uneSeulePage.ts`) : ce que le
 * navigateur tenait s'ouvre tel quel, et une page restée dans la version précédente ne s'en sert pas en même temps.
 *
 * La liste des jeux est une entrée de cette base (`JEUX_KEY`), écrite dans la transaction qui crée, renomme ou
 * retire : jamais un jeu sans son nom, ni un nom sans son jeu. Elle naît avec le second jeu ; avec un seul, rien
 * ne s'ajoute. Le nom ne sort pas de l'appareil : ni dans un fichier, ni dans un échange, ni dans une invitation.
 *
 * Sous un profil ouvert (`profil.ts`, #908), les mêmes gestes valent, par le même chemin : ses jeux ont leurs propres
 * clés, sa liste aussi, et leur contenu est chiffré. Rien n'y voit ni n'y compte ce qui est à un autre profil.
 */
import { datasetFileKeys, datasetOpeningKeys, lireSauvegarde, lireSynchronisation, ProfileRefused, requestedDataset, uuidv7, type DerniereSauvegarde, type DerniereSynchronisation, type FileKey, type InstanceState } from '@tirelire/core';
import { DB_NAME } from './base';
import { profilOuvert, rangement, ranger, rangerSync, relire, relireLeTexte, remettreLaCle, transiger, type Profil } from './profil';

export const JEUX_KEY = 'jeux.json';

/** Le jeu que le navigateur tenait seul avant #299. */
export const PREMIER = 'premier';

/** Où se garde un jeu. */
export interface Lieu {
  id: string;
  /** Le profil à qui est ce jeu, et dont la clé chiffre ce qui s'y range ; sans profil, tout y est en clair. */
  profil?: Profil | undefined;
  fichier: string;
  instance: string;
  marque: string;
  /** Le nom sous lequel une seule page se sert de lui (#593). */
  verrou: string;
  /** Ce qui précède le nom de ses abris (`abri.ts`). Une version d'avant #299 efface ceux du premier sans regarder : les autres n'y ressemblent pas. */
  abri: string;
  /** Les abris recueillis dans la base en protégeant, ou en retirant le chiffrement (`protection.ts`) ; le prochain enregistrement les ôte. */
  recueillis: string;
  /** Ce qui précède les repères du Bilan de ce jeu, dans `localStorage`. */
  reperes: string;
}

/** Où se garde ce jeu : dans le profil que la page tient à cet instant, si elle en tient un. */
export const lieuDe = (id: string): Lieu => lieuDans(profilOuvert(), id);

/** Où un jeu se garde dans ce profil, ou en clair s'il n'y en a pas. */
export function lieuDans(profil: Profil | undefined, id: string): Lieu {
  if (profil) {
    const { prefixe, prefixeLocal } = rangement(profil.id);
    const [p, local] = [`${prefixe}${id}/`, `${prefixeLocal}${id}/`];
    return {
      id,
      profil,
      fichier: `${p}ledger.sqlite`,
      instance: `${p}instance.json`,
      marque: `${p}marque`,
      verrou: `${DB_NAME}/${p}ledger.sqlite`,
      abri: `${local}abri/`,
      recueillis: `${p}abris`,
      reperes: local,
    };
  }
  const p = id === PREMIER ? '' : `jeu/${id}/`;
  return {
    id,
    fichier: `${p}ledger.sqlite`,
    instance: `${p}instance.json`,
    marque: `${p}marque`,
    recueillis: `${p}abris`,
    verrou: `${DB_NAME}/${p}ledger.sqlite`,
    abri: id === PREMIER ? 'tirelire/abri/' : `tirelire/jeu/${id}/abri/`,
    reperes: id === PREMIER ? 'tirelire.' : `tirelire/jeu/${id}/`,
  };
}

/** Où se garde la liste des jeux. */
export const listeDe = (profil: Profil | undefined): string => (profil ? `${rangement(profil.id).prefixe}${JEUX_KEY}` : JEUX_KEY);

/** Un jeu tenu, tel que la liste le montre. */
export interface Jeu {
  id: string;
  /** Vide tant qu'il est seul et n'a jamais eu à se distinguer. */
  nom: string;
  /** Son identité (D100), si elle est connue sans l'ouvrir. */
  dataset?: string | undefined;
  /** Encore vierge, il demande à entrer dans ce jeu-là (#965) : pour une invitation, il compte pour lui. */
  attend?: string | undefined;
  sauvegarde?: DerniereSauvegarde | undefined;
  synchronisation?: DerniereSynchronisation | undefined;
  /** Sa clé d'aujourd'hui, qui ferme ses fichiers enregistrés (#905). Absente s'il n'en a pas, ou si son état ne se lit pas. */
  cles?: FileKey[] | undefined;
  /** Celles qui les ouvrent : la même, et celles d'avant, qui ne ferment plus rien (#923). */
  clesDOuverture?: FileKey[] | undefined;
  /** Son fichier ou son état ne se déchiffre pas (#908) : ce qu'il faut en dire. Rien n'en est effacé. */
  abime?: string | undefined;
}

/** La liste gardée. `dernier` : le dernier jeu ouvert dans ce navigateur. */
export interface Registre {
  jeux: Array<{ id: string; nom: string }>;
  dernier?: string | undefined;
}

export function lireLeRegistre(json: unknown): Registre | undefined {
  try {
    const r = json ? (JSON.parse(json as string) as Registre) : undefined;
    return Array.isArray(r?.jeux) ? r : undefined;
  } catch {
    return undefined;
  }
}

export function lireLInstance(json: unknown): InstanceState | undefined {
  try {
    return json ? (JSON.parse(json as string) as InstanceState) : undefined;
  } catch {
    return undefined;
  }
}

/** Le jeu où demande à entrer cette instance, si rien n'y est encore écrit : elle ne sait alors rien, pas même d'elle. */
const attenduPar = (instance: InstanceState | undefined): string | undefined =>
  instance?.knowledge && !Object.keys(instance.knowledge).length ? requestedDataset({ getLocal: (c) => instance.local?.[c] }) : undefined;

/** Ce qui ferme un fichier du jeu de cette instance, tel que la liste le porte. */
export function clesDeLInstance(instance: InstanceState | undefined): FileKey[] {
  return datasetFileKeys({ getLocal: (c) => instance?.local?.[c] });
}

/** Ce qui ouvre un fichier du jeu de cette instance : les clés d'avant aussi. */
export function clesDOuvertureDeLInstance(instance: InstanceState | undefined): FileKey[] {
  return datasetOpeningKeys({ getLocal: (c) => instance?.local?.[c] });
}

// ── Les noms ──────────────────────────────────────────────────────────────────────────────────

/** La longueur d'un nom : il se lit en haut de chaque écran, sur un téléphone. */
export const LONGUEUR_DU_NOM = 40;

const net = (nom: string) => nom.normalize('NFC').replace(/\s+/g, ' ').trim();
const cle = (nom: string) => net(nom).toLocaleLowerCase('fr');

/** Pourquoi ce nom ne va pas ; rien s'il va. `autres` : les noms des autres jeux. */
export function problemeDeNom(nom: string, autres: readonly string[]): string | undefined {
  if (!net(nom)) return 'Donnez un nom à chaque jeu de données.';
  if (net(nom).length > LONGUEUR_DU_NOM) return `Ce nom est trop long : ${LONGUEUR_DU_NOM} caractères au plus.`;
  if (autres.some((a) => cle(a) === cle(nom))) return `Un autre jeu de données s’appelle déjà « ${net(nom)} » : donnez un nom différent à chacun.`;
  return undefined;
}

/** Le premier « Jeu n » que personne ne porte. */
export function nomPropose(pris: readonly string[]): string {
  for (let n = 1; ; n++) if (!pris.some((p) => cle(p) === cle(`Jeu ${n}`))) return `Jeu ${n}`;
}

/** Ce qu'on propose quand un jeu arrive : son nom et, s'il n'y en avait qu'un, celui de l'autre. */
export function nomsProposes(jeux: readonly Jeu[]): { nom: string; nomDuSeul?: string } {
  if (jeux.length !== 1) return { nom: nomPropose(jeux.map((j) => j.nom)) };
  const nomDuSeul = jeux[0]!.nom || nomPropose([]);
  return { nom: nomPropose([nomDuSeul]), nomDuSeul };
}

/** Un geste sur les jeux que l'application refuse, en disant pourquoi : rien n'a changé. */
export class JeuRefuse extends Error {
  override name = 'JeuRefuse';
}

/** Ces données sont celles d'un jeu déjà tenu (`jeu`) : l'application n'en tient jamais deux instances. */
export class DejaTenu extends JeuRefuse {
  override name = 'DejaTenu';
  /** `ouvert` : cette page le montre déjà. `seul` : l'application n'en tient pas d'autre ; il est donc ouvert, et son nom, s'il en a gardé un, ne se dit pas. */
  constructor(readonly jeu: Jeu, { ouvert = false, seul = false }: { ouvert?: boolean; seul?: boolean } = {}) {
    super(
      seul || ouvert
        ? `Ces données sont celles du jeu déjà ouvert${seul ? '' : `, « ${jeu.nom} »`} : restaurez-y ce fichier depuis Réglages (« Importer un fichier… »). Rien n’a changé.`
        : `Vous tenez déjà ces données : c’est votre jeu « ${jeu.nom} ». Ouvrez-le, puis restaurez-y ce fichier depuis Réglages (« Importer un fichier… »). Rien n’a changé.`,
    );
  }
}

// ── Lire et changer la liste ──────────────────────────────────────────────────────────────────

export interface Tenus {
  jeux: Jeu[];
  dernier?: string | undefined;
}

/** Dans une transaction, lit la liste et ce que chaque instance garde, puis `suite`. Une liste qui ne se déchiffre pas fait tout refuser. */
function lireDans(magasin: IDBObjectStore, profil: Profil | undefined, suite: (tenus: Tenus) => void, annuler: (err: unknown) => void): void {
  const liste = magasin.get(listeDe(profil));
  liste.onsuccess = () => {
    let registre: Registre | undefined;
    try {
      registre = lireLeRegistre(relireLeTexte(profil, liste.result));
    } catch (err) {
      return annuler(err);
    }
    const ids = (registre?.jeux ?? []).map((j) => j.id);
    const lues = [...new Set([PREMIER, ...ids])].map((id) => ({ id, r: magasin.get(lieuDans(profil, id).instance) }));
    lues.at(-1)!.r.onsuccess = () => {
      const jeux: Jeu[] = registre ? [...registre.jeux] : [{ id: PREMIER, nom: '' }];
      // Retiré, puis rempli de nouveau par une page restée dans la version précédente : il se liste, rien ne s'en perd.
      if (registre && !ids.includes(PREMIER) && lues[0]!.r.result) jeux.push({ id: PREMIER, nom: nomPropose(jeux.map((j) => j.nom)) });
      suite({
        jeux: jeux.map((j) => {
          let instance: InstanceState | undefined;
          let abime: string | undefined;
          try {
            instance = lireLInstance(relireLeTexte(profil, lues.find((l) => l.id === j.id)?.r.result));
          } catch (err) {
            abime = direLAbime(err);
          }
          const local = { getLocal: (c: string) => instance?.local?.[c] };
          const [cles, clesDOuverture] = [clesDeLInstance(instance), clesDOuvertureDeLInstance(instance)];
          return { id: j.id, nom: j.nom, dataset: instance?.dataset, attend: attenduPar(instance), sauvegarde: lireSauvegarde(local), synchronisation: lireSynchronisation(local), ...(cles.length ? { cles } : {}), ...(clesDOuverture.length ? { clesDOuverture } : {}), ...(abime ? { abime } : {}) };
        }),
        dernier: registre?.dernier,
      });
    };
  };
}

/** Ce que le cœur dit d'une donnée qui ne se déchiffre pas ; toute autre erreur en est une vraie. */
function direLAbime(err: unknown): string {
  if (err instanceof ProfileRefused) return err.message;
  throw err;
}

/** Les jeux tenus. Sans liste, un seul : celui d'avant #299, même s'il n'a encore rien. Sous un profil, dit ceux qui sont abîmés. */
export async function lireLesJeux(): Promise<Tenus> {
  const profil = profilOuvert();
  const { tenus, fichiers } = await transiger<{ tenus: Tenus; fichiers: Map<string, IDBRequest> }>('readonly', profil, (magasin, { rendre, annuler }) =>
    lireDans(magasin, profil, (tenus) => rendre({ tenus, fichiers: new Map(profil ? tenus.jeux.map((j) => [j.id, magasin.get(lieuDans(profil, j.id).fichier)]) : []) }), annuler),
  );
  for (const j of tenus.jeux) {
    const fichier = fichiers.get(j.id);
    if (fichier && !j.abime) await relire(profil, fichier.result).catch((err: unknown) => (j.abime = direLAbime(err)));
  }
  return tenus;
}

/** Ce qu'un jeu fermé garde à côté de son fichier, sans l'ouvrir ; rien s'il n'en a pas, ou si cela ne se lit pas (#927). */
export async function etatDuJeu(id: string): Promise<InstanceState | undefined> {
  const profil = profilOuvert();
  const lue = await transiger<{ r: IDBRequest }>('readonly', profil, (magasin, { rendre }) => rendre({ r: magasin.get(lieuDans(profil, id).instance) }));
  try {
    return lireLInstance(relireLeTexte(profil, lue.r.result));
  } catch {
    return undefined;
  }
}

/** Lève (`ProfileRefused`) si la liste des jeux de ce profil ne se déchiffre pas : aucun ne s'ouvrirait. */
export function verifierLaListe(profil: Profil): Promise<void> {
  return transiger<void>('readonly', profil, (magasin, { annuler }) => {
    const liste = magasin.get(listeDe(profil));
    liste.onsuccess = () => {
      try {
        relireLeTexte(profil, liste.result);
      } catch (err) {
        annuler(err);
      }
    };
  });
}

/** Change la liste et ce que `changer` écrit avec elle, d'un trait ou pas du tout. `changer` vérifie, puis écrit ; s'il lève, rien ne change. */
function changerLaListe(profil: Profil | undefined, changer: (tenus: Tenus, magasin: IDBObjectStore) => Tenus): Promise<void> {
  return transiger<void>('readwrite', profil, (magasin, { annuler }, manque) =>
    lireDans(
      magasin,
      profil,
      (tenus) => {
        try {
          const { jeux, dernier } = changer(tenus, magasin);
          const registre: Registre = { jeux: jeux.map(({ id, nom }) => ({ id, nom: net(nom) })), ...(dernier ? { dernier } : {}) };
          magasin.put(rangerSync(profil, JSON.stringify(registre)), listeDe(profil));
          remettreLaCle(magasin, profil, manque);
        } catch (err) {
          annuler(err);
        }
      },
      annuler,
    ),
  );
}

export interface NouveauJeu {
  nom: string;
  /** Le nom du jeu déjà là, quand il était seul. */
  nomDuSeul?: string | undefined;
  octets: Uint8Array;
  instance: InstanceState;
  /** Le jeu que la page montre : ce que dit le refus d'un jeu déjà tenu en dépend. */
  ouvert?: string | undefined;
}

/** Les noms qu'auraient les jeux si celui-ci arrivait ; lève ce qui l'empêche. */
export function accueillir(jeux: readonly Jeu[], { nom, nomDuSeul, instance, ouvert }: Pick<NouveauJeu, 'nom' | 'nomDuSeul' | 'ouvert'> & { instance?: InstanceState }): Jeu[] {
  const tenu = instance && jeux.find((j) => j.dataset === instance.dataset);
  if (tenu) throw new DejaTenu(tenu, { ouvert: tenu.id === ouvert, seul: jeux.length === 1 });
  const la = jeux.length === 1 ? [{ ...jeux[0]!, nom: nomDuSeul ?? jeux[0]!.nom }] : [...jeux];
  const probleme = (la.length === 1 ? problemeDeNom(la[0]!.nom, []) : undefined) ?? problemeDeNom(nom, la.map((j) => j.nom));
  if (probleme) throw new JeuRefuse(probleme);
  return la;
}

/** Ajoute un jeu, son fichier et son instance, sans toucher aux autres ; rend son identifiant sur cet appareil. */
export async function creerLeJeu(nouveau: NouveauJeu): Promise<string> {
  const id = uuidv7();
  const lieu = lieuDe(id);
  const [octets, instance] = [await ranger(lieu.profil, nouveau.octets), await ranger(lieu.profil, JSON.stringify(nouveau.instance))];
  await changerLaListe(lieu.profil, (tenus, magasin) => {
    const jeux = accueillir(tenus.jeux, nouveau);
    magasin.put(octets, lieu.fichier);
    magasin.put(instance, lieu.instance);
    magasin.put(uuidv7(), lieu.marque);
    return { jeux: [...jeux, { id, nom: nouveau.nom }], dernier: tenus.dernier };
  });
  return id;
}

export function renommerLeJeu(id: string, nom: string): Promise<void> {
  return changerLaListe(profilOuvert(), ({ jeux, dernier }) => {
    const probleme = problemeDeNom(nom, jeux.filter((j) => j.id !== id).map((j) => j.nom));
    if (probleme) throw new JeuRefuse(probleme);
    return { jeux: jeux.map((j) => (j.id === id ? { ...j, nom } : j)), dernier };
  });
}

/** Efface de ce navigateur le fichier, l'instance et la marque du jeu, et son nom. Ses abris sont à `abri.ts`. */
export function retirerLeJeu(id: string): Promise<void> {
  const lieu = lieuDe(id);
  return changerLaListe(lieu.profil, ({ jeux, dernier }, magasin) => {
    for (const c of [lieu.fichier, lieu.instance, lieu.marque, lieu.recueillis]) magasin.delete(c);
    return { jeux: jeux.filter((j) => j.id !== id), dernier: dernier === id ? undefined : dernier };
  });
}

// ── Lequel ouvrir ─────────────────────────────────────────────────────────────────────────────

/** Où se retient le jeu de cette page, le temps de son onglet : rechargée, elle le retrouve. Chaque profil a le sien. */
const cleDeLaPage = (profil: Profil | undefined) => (profil ? `${rangement(profil.id).prefixeLocal}jeu` : 'tirelire.jeu');

/** Au lancement : celui de cette page si elle se recharge, sinon le dernier ouvert dans ce navigateur. */
export function jeuAOuvrir({ jeux, dernier }: Tenus): string {
  let page: string | null = null;
  try {
    page = sessionStorage.getItem(cleDeLaPage(profilOuvert()));
  } catch {
    /* sans stockage de page : le dernier ouvert */
  }
  return [page, dernier].find((id) => jeux.some((j) => j.id === id)) ?? jeux[0]?.id ?? PREMIER;
}

/** Retient le jeu de cette page, pour elle seule. */
export function retenirPourLaPage(id: string): void {
  try {
    sessionStorage.setItem(cleDeLaPage(profilOuvert()), id);
  } catch {
    /* idem */
  }
}

/** Retient le jeu que cette page ouvre, pour elle et, s'il y en a plusieurs, pour le prochain lancement. */
export async function retenirLeJeu(id: string, { jeux, dernier }: Tenus): Promise<void> {
  const profil = profilOuvert();
  retenirPourLaPage(id);
  if (jeux.length > 1 && dernier !== id) await changerLaListe(profil, (tenus) => ({ ...tenus, dernier: tenus.jeux.some((j) => j.id === id) ? id : tenus.dernier }));
}
