/**
 * Ouverture du dépôt SQLite dans le navigateur et persistance dans IndexedDB.
 *
 * Deux entrées, écrites ensemble dans une même transaction : le fichier (les données, D58) et
 * l'état de l'instance — son identité, son horloge, ce qu'elle sait des autres, ses curseurs de
 * relais. Celui-ci n'est jamais dans le fichier : un fichier exporté puis ouvert ailleurs donne
 * une autre instance, et un fichier restauré ici garde l'identité d'ici sans rien croire savoir.
 *
 * Un fichier d'un autre format n'est ni ouvert, ni effacé, ni remplacé : `OuvertureRefusee` le
 * rend tel quel, pour que l'utilisateur l'enregistre avant de choisir.
 *
 * Une troisième entrée, la marque, change à chaque écriture. La page retient celle de l'état qu'elle a
 * lu ou écrit ; toute écriture la compare, dans sa transaction, à celle qui est enregistrée, et se
 * refuse (`EtatPlusRecent`) si une autre page a écrit entre-temps (#593).
 */
import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { FormatRefused, LedgerStore, uuidv7, type InstanceState } from '@tirelire/core';
import { PULL_KEY } from './relay';
import { CLE_SAUVEGARDE } from './sauvegarde';

const DB_NAME = 'tirelire';
const STORE = 'files';
const KEY = 'ledger.sqlite';
const INSTANCE_KEY = 'instance.json';
const MARQUE_KEY = 'marque';

/** Ce qui désigne l'instance que ce navigateur tient : le nom sous lequel une seule page s'en sert (#593). */
export const NOM_DE_L_INSTANCE = `${DB_NAME}/${KEY}`;

/** Une autre page a enregistré depuis que celle-ci a lu les données : rien n'a été écrit. */
export class EtatPlusRecent extends Error {
  constructor() {
    super('Tirelire a servi ailleurs dans ce navigateur : rien n’a été enregistré d’ici.');
    this.name = 'EtatPlusRecent';
  }
}

/** Le fichier enregistré n'est pas au format de cette version : rien n'en a été touché. */
export class OuvertureRefusee extends Error {
  constructor(
    message: string,
    readonly bytes: Uint8Array,
    readonly reason: FormatRefused['reason'],
  ) {
    super(message);
    this.name = 'OuvertureRefusee';
  }
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** La marque de l'état que cette page a lu ou écrit en dernier ; absente de ce qu'une version d'avant #593 a enregistré. */
let marqueConnue: string | undefined;

interface Enregistre {
  bytes: Uint8Array | undefined;
  instance: InstanceState | undefined;
  marque: string | undefined;
}

/** Le fichier, l'instance et la marque, lus d'un même état. */
async function lireLEtat(): Promise<Enregistre> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const magasin = tx.objectStore(STORE);
    const bytes = magasin.get(KEY);
    const instance = magasin.get(INSTANCE_KEY);
    const marque = magasin.get(MARQUE_KEY);
    for (const r of [bytes, instance, marque]) r.onerror = () => reject(r.error);
    marque.onsuccess = () => {
      let connue: InstanceState | undefined;
      try {
        connue = instance.result ? (JSON.parse(instance.result as string) as InstanceState) : undefined;
      } catch {
        connue = undefined;
      }
      resolve({ bytes: bytes.result as Uint8Array | undefined, instance: connue, marque: marque.result as string | undefined });
    };
  });
}

/** Un état enregistré par une autre page depuis que celle-ci a lu ? Des données que le navigateur a effacées n'en sont pas un. */
const plusRecent = (enregistree: string | undefined) => enregistree !== undefined && enregistree !== marqueConnue;

let derniereEcriture: Promise<unknown> = Promise.resolve();

/**
 * Écrit dans une transaction qui vérifie d'abord la marque et pose la nouvelle : tout, ou rien. Les
 * écritures de la page se suivent, chacune sur la marque de la précédente.
 */
function ecrireLEtat(base: () => Promise<IDBDatabase>, ecrire: (magasin: IDBObjectStore) => void, { sansVerifier = false } = {}): Promise<void> {
  const ecriture = derniereEcriture.then(async () => {
    const db = await base();
    const marque = uuidv7();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const magasin = tx.objectStore(STORE);
      const lue = magasin.get(MARQUE_KEY);
      lue.onsuccess = () => {
        if (!sansVerifier && plusRecent(lue.result as string | undefined)) {
          reject(new EtatPlusRecent());
          tx.abort();
          return;
        }
        ecrire(magasin);
        magasin.put(marque, MARQUE_KEY);
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    if (!sansVerifier) marqueConnue = marque;
  });
  derniereEcriture = ecriture.catch(() => undefined);
  return ecriture;
}

/**
 * Après avoir pris la main à une page qui ne l'a pas rendue : change la marque, sans toucher aux données.
 * Ce que cette page a écrit avant se lira ; ce qu'elle tenterait d'écrire après, à son réveil, se refuse.
 */
export async function scellerLEtat(): Promise<void> {
  await ecrireLEtat(openIdb, () => undefined, { sansVerifier: true });
}

export interface OpenedStore {
  store: LedgerStore;
  /** Force une sauvegarde immédiate. */
  flush: () => Promise<void>;
  /** Enregistre ce qui ne l'est pas encore, s'il y en a ; rejette si ce n'est pas possible. */
  vider: () => Promise<void>;
  /** Ferme la base : plus rien n'en sera écrit. */
  fermer: () => void;
}

/**
 * Ouvre le fichier enregistré, ou `bytes` (un fichier importé, une restauration) qui le remplace.
 * Un fichier refusé ne remplace rien : l'erreur `OuvertureRefusee` le rend, et rien n'est écrit. Le
 * fichier importé est vérifié en entier, et ce qui lui manque et se déduit se complète (#198).
 *
 * `surEtatPlusRecent` est appelée quand l'enregistrement qui suit un changement se refuse (#593).
 */
export async function openStore(bytes?: Uint8Array, surEtatPlusRecent: () => void = () => undefined): Promise<OpenedStore> {
  const sqlJs = await initSqlJs({ locateFile: () => wasmUrl });
  const dernierEtat = await lireLEtat();
  // Un fichier importé remplace l'état que cette page a lu, pas un autre.
  if (!bytes) marqueConnue = dernierEtat.marque;
  else if (plusRecent(dernierEtat.marque)) throw new EtatPlusRecent();
  const saved = bytes ? undefined : dernierEtat.bytes;
  const known = dernierEtat.instance;
  const source = bytes ?? saved;
  // L'instance garde son identité et son horloge. Ce qu'elle sait ne vaut que pour l'état qu'elle
  // a enregistré : un autre état (fichier importé, départ à neuf) le redéduit de ses lignes, et le
  // relais se retire depuis le début. La dernière sauvegarde ne vaut, elle aussi, que pour l'état
  // qu'elle a copié : les données remplacées, elle redevient « jamais » (C5, #41).
  const continuing = !bytes && saved !== undefined;
  let instance: InstanceState | undefined;
  if (known && continuing) instance = known;
  else if (known) {
    const { [PULL_KEY]: _oublie, [CLE_SAUVEGARDE]: _copiePerimee, ...local } = known.local ?? {};
    instance = { siteId: known.siteId, ...(known.lastHlc ? { lastHlc: known.lastHlc } : {}), local };
  }
  let store: LedgerStore;
  try {
    // Un fichier que l'utilisateur ouvre — restauration, fichier fabriqué — se vérifie en entier ;
    // celui que l'application tient déjà ne passe que par le contrôle du format (#198).
    store = await LedgerStore.create({ sqlJs, ...(source ? { bytes: source } : {}), ...(bytes ? { verifier: true } : {}), ...(instance ? { instance } : {}) });
  } catch (err) {
    if (err instanceof FormatRefused && source) throw new OuvertureRefusee(err.message, source, err.reason);
    throw err;
  }

  // La connexion reste ouverte : l'écriture faite à la fermeture de la page n'a pas à l'attendre.
  let connexion: IDBDatabase | undefined;
  const base = async () => {
    if (!connexion) {
      connexion = await openIdb();
      connexion.onclose = () => (connexion = undefined);
    }
    return connexion;
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ferme = false;
  /** Compte les changements ; `enregistres` est le dernier que porte un enregistrement abouti. */
  let changements = 0;
  let enregistres = 0;
  const save = async () => {
    if (timer) clearTimeout(timer);
    timer = undefined;
    const jusquA = changements;
    const octets = store.export();
    const etat = JSON.stringify(store.instanceState());
    // Le fichier et l'instance, ensemble ou pas du tout : ce que l'instance sait suit son état.
    await ecrireLEtat(base, (magasin) => {
      magasin.put(octets, KEY);
      magasin.put(etat, INSTANCE_KEY);
    });
    enregistres = Math.max(enregistres, jusquA);
  };
  /** Un enregistrement que le navigateur refuse n'interrompt rien ; un état plus récent, si. */
  const enregistrer = () =>
    save().catch((err) => {
      if (err instanceof EtatPlusRecent) throw err;
      console.error('Sauvegarde impossible', err);
    });
  const deSoiMeme = () => {
    enregistrer().catch(() => surEtatPlusRecent());
  };
  store.onChange(() => {
    if (ferme) return;
    changements++;
    if (timer) clearTimeout(timer);
    timer = setTimeout(deSoiMeme, 400);
  });
  if (!continuing || !known) {
    try {
      await enregistrer();
    } catch (err) {
      store.close();
      // À l'ouverture, cette page n'a encore rien reçu : elle relit ce que l'autre vient d'écrire.
      if (!bytes) return openStore(undefined, surEtatPlusRecent);
      throw err;
    }
  }
  const aLaFermeture = () => {
    if (timer) deSoiMeme();
  };
  window.addEventListener('beforeunload', aLaFermeture);
  return {
    store,
    flush: enregistrer,
    vider: async () => {
      await derniereEcriture;
      if (enregistres < changements) await save();
    },
    fermer: () => {
      ferme = true;
      if (timer) clearTimeout(timer);
      timer = undefined;
      window.removeEventListener('beforeunload', aLaFermeture);
      store.close();
    },
  };
}

/** Efface les données ; l'instance garde son identité et son horloge. */
export async function eraseStore(): Promise<void> {
  await ecrireLEtat(openIdb, (magasin) => void magasin.delete(KEY));
}
