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
 */
import { lireSauvegarde, lireSynchronisation, uuidv7, type DerniereSauvegarde, type DerniereSynchronisation, type InstanceState } from '@tirelire/core';

export const DB_NAME = 'tirelire';
export const STORE = 'files';
export const JEUX_KEY = 'jeux.json';

/** Le jeu que le navigateur tenait seul avant #299. */
export const PREMIER = 'premier';

/** Où se garde un jeu. */
export interface Lieu {
  id: string;
  fichier: string;
  instance: string;
  marque: string;
  /** Le nom sous lequel une seule page se sert de lui (#593). */
  verrou: string;
  /** Ce qui précède le nom de ses abris (`abri.ts`). Une version d'avant #299 efface ceux du premier sans regarder : les autres n'y ressemblent pas. */
  abri: string;
}

export function lieuDe(id: string): Lieu {
  const p = id === PREMIER ? '' : `jeu/${id}/`;
  return {
    id,
    fichier: `${p}ledger.sqlite`,
    instance: `${p}instance.json`,
    marque: `${p}marque`,
    verrou: `${DB_NAME}/${p}ledger.sqlite`,
    abri: id === PREMIER ? 'tirelire/abri/' : `tirelire/jeu/${id}/abri/`,
  };
}

/** Un jeu tenu, tel que la liste le montre. */
export interface Jeu {
  id: string;
  /** Vide tant qu'il est seul et n'a jamais eu à se distinguer. */
  nom: string;
  /** Son identité (D100), si elle est connue sans l'ouvrir. */
  dataset?: string | undefined;
  sauvegarde?: DerniereSauvegarde | undefined;
  synchronisation?: DerniereSynchronisation | undefined;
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

export function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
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

/** Dans une transaction, lit la liste et ce que chaque instance garde, puis `suite`. */
function lireDans(magasin: IDBObjectStore, suite: (tenus: Tenus) => void): void {
  const liste = magasin.get(JEUX_KEY);
  liste.onsuccess = () => {
    const registre = lireLeRegistre(liste.result);
    const ids = (registre?.jeux ?? []).map((j) => j.id);
    const lues = [...new Set([PREMIER, ...ids])].map((id) => ({ id, r: magasin.get(lieuDe(id).instance) }));
    lues.at(-1)!.r.onsuccess = () => {
      const jeux: Jeu[] = registre ? [...registre.jeux] : [{ id: PREMIER, nom: '' }];
      // Retiré, puis rempli de nouveau par une page restée dans la version précédente : il se liste, rien ne s'en perd.
      if (registre && !ids.includes(PREMIER) && lues[0]!.r.result) jeux.push({ id: PREMIER, nom: nomPropose(jeux.map((j) => j.nom)) });
      suite({
        jeux: jeux.map((j) => {
          const instance = lireLInstance(lues.find((l) => l.id === j.id)?.r.result);
          const local = { getLocal: (c: string) => instance?.local?.[c] };
          return { id: j.id, nom: j.nom, dataset: instance?.dataset, sauvegarde: lireSauvegarde(local), synchronisation: lireSynchronisation(local) };
        }),
        dernier: registre?.dernier,
      });
    };
  };
}

/** Ce qu'une transaction rend une fois terminée, ou l'erreur qui l'annule en entier. */
interface Issue<T> {
  rendre: (v: T) => void;
  annuler: (err: unknown) => void;
}

async function transiger<T>(mode: IDBTransactionMode, faire: (magasin: IDBObjectStore, issue: Issue<T>) => void): Promise<T> {
  const db = await openIdb();
  try {
    return await new Promise<T>((resolve, reject) => {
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
  } finally {
    db.close();
  }
}

/** Les jeux tenus. Sans liste, un seul : celui d'avant #299, même s'il n'a encore rien. */
export function lireLesJeux(): Promise<Tenus> {
  return transiger<Tenus>('readonly', (magasin, { rendre }) => lireDans(magasin, rendre));
}

/** Change la liste et ce que `changer` écrit avec elle, d'un trait ou pas du tout. `changer` vérifie, puis écrit ; s'il lève, rien ne change. */
function changerLaListe(changer: (tenus: Tenus, magasin: IDBObjectStore) => Tenus): Promise<void> {
  return transiger<void>('readwrite', (magasin, { annuler }) =>
    lireDans(magasin, (tenus) => {
      try {
        const { jeux, dernier } = changer(tenus, magasin);
        const registre: Registre = { jeux: jeux.map(({ id, nom }) => ({ id, nom: net(nom) })), ...(dernier ? { dernier } : {}) };
        magasin.put(JSON.stringify(registre), JEUX_KEY);
      } catch (err) {
        annuler(err);
      }
    }),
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
  await changerLaListe((tenus, magasin) => {
    const jeux = accueillir(tenus.jeux, nouveau);
    magasin.put(nouveau.octets, lieu.fichier);
    magasin.put(JSON.stringify(nouveau.instance), lieu.instance);
    magasin.put(uuidv7(), lieu.marque);
    return { jeux: [...jeux, { id, nom: nouveau.nom }], dernier: tenus.dernier };
  });
  return id;
}

export function renommerLeJeu(id: string, nom: string): Promise<void> {
  return changerLaListe(({ jeux, dernier }) => {
    const probleme = problemeDeNom(nom, jeux.filter((j) => j.id !== id).map((j) => j.nom));
    if (probleme) throw new JeuRefuse(probleme);
    return { jeux: jeux.map((j) => (j.id === id ? { ...j, nom } : j)), dernier };
  });
}

/** Efface de ce navigateur le fichier, l'instance et la marque du jeu, et son nom. Ses abris sont à `abri.ts`. */
export function retirerLeJeu(id: string): Promise<void> {
  const lieu = lieuDe(id);
  return changerLaListe(({ jeux, dernier }, magasin) => {
    for (const c of [lieu.fichier, lieu.instance, lieu.marque]) magasin.delete(c);
    return { jeux: jeux.filter((j) => j.id !== id), dernier: dernier === id ? undefined : dernier };
  });
}

// ── Lequel ouvrir ─────────────────────────────────────────────────────────────────────────────

/** Le jeu de cette page, gardé le temps de son onglet : rechargée, elle le retrouve. */
const CLE_DE_LA_PAGE = 'tirelire.jeu';

/** Au lancement : celui de cette page si elle se recharge, sinon le dernier ouvert dans ce navigateur. */
export function jeuAOuvrir({ jeux, dernier }: Tenus): string {
  let page: string | null = null;
  try {
    page = sessionStorage.getItem(CLE_DE_LA_PAGE);
  } catch {
    /* sans stockage de page : le dernier ouvert */
  }
  return [page, dernier].find((id) => jeux.some((j) => j.id === id)) ?? jeux[0]?.id ?? PREMIER;
}

/** Retient le jeu que cette page ouvre, pour elle et, s'il y en a plusieurs, pour le prochain lancement. */
export async function retenirLeJeu(id: string, { jeux, dernier }: Tenus): Promise<void> {
  try {
    sessionStorage.setItem(CLE_DE_LA_PAGE, id);
  } catch {
    /* idem */
  }
  if (jeux.length > 1 && dernier !== id) await changerLaListe((tenus) => ({ ...tenus, dernier: tenus.jeux.some((j) => j.id === id) ? id : tenus.dernier }));
}
