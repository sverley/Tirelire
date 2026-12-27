/**
 * IndexedDB en mémoire, pour les tests sans navigateur : ce que l'application en utilise, avec les règles dont elle dépend
 * (#908). Une transaction se termine seule quand elle n'a plus rien à faire, et refuse ensuite toute requête ; deux
 * transactions dont l'une écrit se suivent ; abandonnée, elle défait ce qu'elle a écrit. Ouvrir la base sous un numéro
 * plus grand prévient les autres connexions, et attend qu'elles se ferment ; sous un plus petit, se refuse.
 */
type Magasin = Map<IDBValidKey, unknown>;
interface Transaction {
  mode: string;
  finie: boolean;
}
interface Connexion {
  base: Base;
  objet: { onversionchange: ((e: { newVersion: number }) => void) | null; onclose: (() => void) | null };
  fermee: boolean;
}
interface Base {
  version: number;
  magasins: Map<string, Magasin>;
  connexions: Set<Connexion>;
  transactions: Set<Transaction>;
  /** Les ouvertures passent l'une après l'autre. */
  ouvertures: Promise<void>;
}
type Requete = {
  result?: unknown;
  error: unknown;
  transaction?: unknown;
  onsuccess: ((e?: unknown) => void) | null;
  onerror: ((e?: unknown) => void) | null;
  onupgradeneeded?: ((e?: unknown) => void) | null;
  onblocked?: ((e?: unknown) => void) | null;
};

const bases = new Map<string, Base>();
const plusTard = (f: () => void) => setTimeout(f, 0);
const copie = (v: unknown): unknown => (v instanceof Uint8Array ? v.slice() : Array.isArray(v) || (v && typeof v === 'object') ? structuredClone(v) : v);

/** Ce que le navigateur refuse d'écrire : rend vrai pour la clé qui fait échouer la transaction, faute de place. */
export const pannes: { ecriture?: ((cle: string) => boolean) | undefined } = {};

type Tx = ReturnType<typeof transaction>['tx'];
let detour: ((ouvrir: () => Tx, mode: string) => unknown) | undefined;
/**
 * Fait passer par `faire` les transactions que l'application demande : il ouvre la vraie, ou en rend une autre. Le changement
 * de numéro de la base n'en est pas une.
 */
export function surLesTransactions<T>(faire: (ouvrir: () => T, mode: string) => T): void {
  detour = faire as unknown as typeof detour;
}

/** Tout ce que garde une base, tel quel. */
export const contenu = (nom = 'tirelire', magasin = 'files'): Magasin => bases.get(nom)?.magasins.get(magasin) ?? new Map<IDBValidKey, unknown>();
export const versionDe = (nom = 'tirelire'): number | undefined => bases.get(nom)?.version;

/** Le navigateur oublie tout : les connexions se ferment d'office. */
export function toutOublier(): void {
  fermerLesConnexions({ prevenir: true });
  bases.clear();
}

/** Une page s'en va, et ses connexions avec elle. `prevenir` : c'est le navigateur qui les ferme, sous une page qui reste. */
export function fermerLesConnexions({ prevenir = false } = {}): void {
  for (const b of bases.values())
    for (const c of b.connexions) {
      fermer(c);
      if (prevenir) c.objet.onclose?.();
    }
}
function fermer(c: Connexion): void {
  c.fermee = true;
  c.base.connexions.delete(c);
}

function transaction(base: Base, mode: string, aFinir?: (abandonnee: boolean) => void) {
  const moi: Transaction = { mode, finie: false };
  const avant = [...base.transactions].filter((t) => mode !== 'readonly' || t.mode !== 'readonly');
  base.transactions.add(moi);
  const defaire: Array<() => void> = [];
  let enCours = 0;
  const attente: Array<() => void> = [];
  const commencee = () => avant.every((t) => t.finie);
  const tx = {
    error: null as unknown,
    oncomplete: null as (() => void) | null,
    onerror: null as (() => void) | null,
    onabort: null as (() => void) | null,
    abort: () => abandonner(null),
    objectStore: (nom = 'files') => objet(nom),
  };
  const finir = (abandonnee: boolean) => {
    moi.finie = true;
    base.transactions.delete(moi);
    aFinir?.(abandonnee);
  };
  const abandonner = (err: unknown) => {
    if (moi.finie) return;
    for (const d of defaire.reverse()) d();
    finir(true);
    plusTard(() => {
      tx.error = err;
      if (err) tx.onerror?.();
      tx.onabort?.();
    });
  };
  const suivie = (faire: () => unknown): Requete => {
    if (moi.finie) throw new DOMException('La transaction est finie.', 'TransactionInactiveError');
    enCours++;
    const r: Requete = { error: null, onsuccess: null, onerror: null };
    const jouer = () => {
      if (moi.finie) return;
      try {
        r.result = faire();
      } catch (err) {
        return abandonner(err);
      }
      try {
        r.onsuccess?.();
      } finally {
        enCours--;
      }
    };
    if (commencee()) plusTard(jouer);
    else attente.push(jouer);
    return r;
  };
  const objets = new Map<string, ReturnType<typeof unObjet>>();
  const objet = (nom: string) => {
    if (!objets.has(nom)) objets.set(nom, unObjet(nom));
    return objets.get(nom)!;
  };
  const unObjet = (nom: string) => {
    const lire = () => base.magasins.get(nom)!;
    const ecrire = (cle: IDBValidKey, faire: (m: Magasin) => void) =>
      suivie(() => {
        const m = lire();
        const [y, v] = [m.has(cle), m.get(cle)];
        defaire.push(() => void (y ? m.set(cle, v) : m.delete(cle)));
        if (pannes.ecriture?.(String(cle))) throw new DOMException('plein', 'QuotaExceededError');
        faire(m);
      });
    return {
      get: (cle: IDBValidKey) => suivie(() => copie(lire().get(cle))),
      getAllKeys: () => suivie(() => [...lire().keys()].sort()),
      put: (valeur: unknown, cle: IDBValidKey) => {
        const v = copie(valeur);
        return ecrire(cle, (m) => m.set(cle, v));
      },
      delete: (cle: IDBValidKey) => ecrire(cle, (m) => m.delete(cle)),
    };
  };
  const avancer = () => {
    if (moi.finie) return;
    if (!commencee()) return void plusTard(avancer);
    for (const j of attente.splice(0)) plusTard(j);
    if (enCours) return void plusTard(avancer);
    finir(false);
    tx.oncomplete?.();
  };
  plusTard(() => plusTard(avancer));
  return { tx, abandonner };
}

function connecter(base: Base): Connexion {
  const c: Connexion = { base, fermee: false, objet: undefined as never };
  c.objet = Object.assign(
    {
      onversionchange: null,
      onclose: null,
      version: base.version,
      objectStoreNames: { contains: (nom: string) => base.magasins.has(nom) },
      createObjectStore: (nom: string) => {
        base.magasins.set(nom, new Map());
        return undefined as unknown;
      },
      close: () => fermer(c),
    },
    {
      transaction: (_nom: string, mode = 'readonly') => {
        if (c.fermee) throw new DOMException('La base est fermée.', 'InvalidStateError');
        const vraie = () => transaction(base, mode).tx;
        return (detour ? detour(vraie, mode) : vraie()) as Tx;
      },
    },
  );
  base.connexions.add(c);
  return c;
}

function ouvrir(nom: string, version?: number): Requete {
  const r: Requete = { error: null, onsuccess: null, onerror: null, onupgradeneeded: null, onblocked: null };
  const base = bases.get(nom) ?? { version: 0, magasins: new Map(), connexions: new Set(), transactions: new Set(), ouvertures: Promise.resolve() };
  bases.set(nom, base);
  const faire = (fin: () => void) => {
    const voulue = version ?? Math.max(1, base.version);
    const refuser = (err: unknown) => {
      r.error = err;
      r.onerror?.();
      fin();
    };
    if (voulue < base.version) return refuser(new DOMException('La base a un numéro plus grand.', 'VersionError'));
    if (voulue === base.version) {
      r.result = connecter(base).objet;
      r.onsuccess?.();
      return fin();
    }
    for (const c of [...base.connexions]) c.objet.onversionchange?.({ newVersion: voulue });
    if (base.connexions.size) r.onblocked?.();
    const attendre = () => {
      if (base.connexions.size || base.transactions.size) return void setTimeout(attendre, 5);
      const ancienne = base.version;
      base.version = voulue;
      const c = connecter(base);
      const { tx, abandonner } = transaction(base, 'versionchange', (abandonnee) => {
        if (abandonnee) {
          base.version = ancienne;
          if (!ancienne) base.magasins.clear();
          fermer(c);
          return void plusTard(() => refuser(new DOMException('Abandonnée.', 'AbortError')));
        }
        plusTard(() => {
          r.onsuccess?.();
          fin();
        });
      });
      const creer = (c.objet as unknown as { createObjectStore(n: string): unknown }).createObjectStore;
      Object.assign(c.objet, { createObjectStore: (n: string) => (creer(n), tx.objectStore(n)) });
      r.result = c.objet;
      r.transaction = tx;
      try {
        r.onupgradeneeded?.({ oldVersion: ancienne, newVersion: voulue });
      } catch (err) {
        abandonner(err);
      }
    };
    attendre();
  };
  base.ouvertures = base.ouvertures.then(() => new Promise<void>((fin) => plusTard(() => faire(fin))));
  return r;
}

/** Met cette base à la place de celle du navigateur. */
export function installerLaBase(): void {
  (globalThis as unknown as { indexedDB: unknown }).indexedDB = { open: (nom: string, version?: number) => ouvrir(nom, version) };
}
