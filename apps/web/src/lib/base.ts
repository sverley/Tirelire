/**
 * La base IndexedDB de l'application, une seule pour tout ce qu'elle garde, et ce qu'elle refuse.
 *
 * Son numéro ne dit pas une forme : 1 tant que rien n'a jamais été protégé sur cet appareil, plus grand ensuite
 * (`protection.ts`, #908). La version précédente de Tirelire demande le numéro 1 : sur une base protégée, le
 * navigateur le lui refuse, et elle n'y lit ni n'y écrit rien. Cette version-ci ouvre la base sans dire de numéro.
 */
export const DB_NAME = 'tirelire';
export const STORE = 'files';

/** Une autre page a enregistré depuis que celle-ci a lu les données : rien n'a été écrit. */
export class EtatPlusRecent extends Error {
  constructor() {
    super('Tirelire a servi ailleurs dans ce navigateur : rien n’a été enregistré d’ici.');
    this.name = 'EtatPlusRecent';
  }
}

/** Ce jeu de données a été retiré de l'appareil depuis une autre page (#299) : rien ne s'y écrit plus. */
export class JeuRetire extends EtatPlusRecent {
  override message = 'Ce jeu de données a été retiré de cet appareil depuis une autre page.';
}

/** Le navigateur a refusé d'écrire ce qu'un geste demandait (#594) : rien n'a changé dans ce qu'il garde. */
export class EnregistrementRefuse extends Error {
  constructor(quoi: string, cause: unknown) {
    super(`Votre navigateur refuse d’enregistrer : ${quoi}. Si la place manque sur votre appareil, libérez-en, puis recommencez.`, { cause });
    this.name = 'EnregistrementRefuse';
  }
}

/** Une autre page tient encore la base ou un jeu : ce qui demande qu'aucune ne s'en serve se refuse (#908). */
export class AutresPagesOuvertes extends Error {
  override name = 'AutresPagesOuvertes';
  constructor() {
    super('Tirelire est encore ouvert ailleurs dans ce navigateur. Fermez ses autres pages, onglets, fenêtres et application installée, puis recommencez. Rien n’a changé, et rien n’a été effacé.');
  }
}

/** Ce qui se fait dans la transaction qui change le numéro : tout, avec le numéro, ou rien. `annuler` y renonce. */
type Changement = (magasin: IDBObjectStore, annuler: (err: unknown) => void) => void;

/**
 * Ouvre la base sous ce numéro, une fois que toutes les autres pages l'ont fermée ; au-delà de `delai`, y renonce
 * (`AutresPagesOuvertes`), et ne change rien non plus quand elles se ferment ensuite.
 */
export function ouvrirSous(version: number | undefined, delai?: number, changer?: Changement): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = version === undefined ? indexedDB.open(DB_NAME) : indexedDB.open(DB_NAME, version);
    let renonce = false;
    let refus: unknown;
    const minuterie =
      delai === undefined
        ? undefined
        : setTimeout(() => {
            renonce = true;
            reject(new AutresPagesOuvertes());
          }, delai);
    req.onupgradeneeded = () => {
      clearTimeout(minuterie);
      const annuler = (err: unknown) => {
        refus = err;
        req.transaction!.abort();
      };
      if (renonce) return annuler(undefined);
      const db = req.result;
      const magasin = db.objectStoreNames?.contains(STORE) ? req.transaction!.objectStore(STORE) : db.createObjectStore(STORE);
      changer?.(magasin, annuler);
    };
    req.onsuccess = () => {
      clearTimeout(minuterie);
      const db = req.result;
      if (renonce) return db.close();
      // Une autre page va protéger ce qui est gardé (`protection.ts`) : cette connexion ne la fait pas attendre.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => {
      clearTimeout(minuterie);
      reject(refus ?? req.error);
    };
  });
}

/**
 * Ce qu'on attend la base avant d'y renoncer, et de le dire. Le navigateur la fait attendre quand une page a demandé d'en
 * changer le numéro et qu'une autre ne la ferme pas : la demande abandonnée ne se retire pas (`protection.ts`).
 */
export const PATIENCE = 5000;

/** Attend cela ; au-delà de `delai`, y renonce (`AutresPagesOuvertes`). Ce qui a commencé se poursuit : à l'appelant de n'en plus rien faire. */
export function auPlus<T>(attendu: Promise<T>, delai = PATIENCE): Promise<T> {
  let minuterie: ReturnType<typeof setTimeout>;
  const trop = new Promise<never>((_, reject) => (minuterie = setTimeout(() => reject(new AutresPagesOuvertes()), delai)));
  return Promise.race([attendu, trop]).finally(() => clearTimeout(minuterie));
}

/** Cette page a déjà ouvert la base. Avant, elle s'ouvre elle-même, et n'a rien d'autre à faire que l'attendre. */
let dejaOuverte = false;

/**
 * Ouvre la base. `protegee` : ce qui s'y écrira l'est ; si le navigateur a tout effacé, elle renaît hors de portée de la version précédente.
 * `sansFin` : l'attendre aussi longtemps qu'il faut ; sinon, une page déjà ouverte y renonce après `PATIENCE`.
 */
export async function openIdb(protegee = false, sansFin = !dejaOuverte): Promise<IDBDatabase> {
  const db = await ouvrirSous(undefined, sansFin ? undefined : PATIENCE);
  dejaOuverte = true;
  if (!protegee || db.version !== 1) return db;
  db.close();
  return ouvrirSous(2, PATIENCE).catch((err: unknown) => {
    // Une autre page l'a fait entre-temps.
    if (err instanceof DOMException && err.name === 'VersionError') return ouvrirSous(undefined);
    throw err;
  });
}
