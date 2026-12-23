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
 *
 * Le navigateur peut refuser d'écrire, faute de place par exemple : le dépôt le retient (`refuse`), le
 * dit (`surEnregistrement`) et réessaie de lui-même, à la modification suivante ou après `REESSAI` (#594).
 *
 * Une page qui disparaît n'attend pas la fin d'une écriture : ce qui n'est pas encore enregistré est mis à
 * l'abri d'un trait (`abri.ts`), et l'ouverture suivante le reprend par-dessus l'état auquel il s'applique (#675).
 */
import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { FormatRefused, LedgerStore, uuidv7, type InstanceState } from '@tirelire/core';
import { abriter, quitterLAbri, reprendre as reprendreLAbri, viderLesAbris, type EtatComplet, type EtatEcrit } from './abri';
import { PULL_KEY } from './relay';
import { CLE_SAUVEGARDE } from './sauvegarde';

const DB_NAME = 'tirelire';
const STORE = 'files';
const KEY = 'ledger.sqlite';
const INSTANCE_KEY = 'instance.json';
const MARQUE_KEY = 'marque';

/** Ce qu'on laisse passer après une modification avant d'enregistrer, et ce qu'une suite de modifications ne repousse pas (#594). */
const REPOS = 400;
const REPOS_AU_PLUS = 1000;
/** Après un refus du navigateur, le délai avant de réessayer, page visible (#594). */
export const REESSAI = 20_000;

/** Ce qui désigne l'instance que ce navigateur tient : le nom sous lequel une seule page s'en sert (#593). */
export const NOM_DE_L_INSTANCE = `${DB_NAME}/${KEY}`;

/** Une autre page a enregistré depuis que celle-ci a lu les données : rien n'a été écrit. */
export class EtatPlusRecent extends Error {
  constructor() {
    super('Tirelire a servi ailleurs dans ce navigateur : rien n’a été enregistré d’ici.');
    this.name = 'EtatPlusRecent';
  }
}

/** Le navigateur a refusé d'écrire ce qu'un geste demandait (#594) : rien n'a changé dans ce qu'il garde. */
export class EnregistrementRefuse extends Error {
  constructor(quoi: string, cause: unknown) {
    super(`Votre navigateur refuse d’enregistrer : ${quoi}. Si la place manque sur votre appareil, libérez-en, puis recommencez.`, { cause });
    this.name = 'EnregistrementRefuse';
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

function lireLInstance(json: unknown): InstanceState | undefined {
  try {
    return json ? (JSON.parse(json as string) as InstanceState) : undefined;
  } catch {
    return undefined;
  }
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
    marque.onsuccess = () =>
      resolve({ bytes: bytes.result as Uint8Array | undefined, instance: lireLInstance(instance.result), marque: marque.result as string | undefined });
  });
}

/** Un état enregistré par une autre page depuis que celle-ci a lu ? Des données que le navigateur a effacées n'en sont pas un. */
const plusRecent = (enregistree: string | undefined) => enregistree !== undefined && enregistree !== marqueConnue;

let derniereEcriture: Promise<unknown> = Promise.resolve();

/**
 * Écrit dans une transaction qui vérifie d'abord la marque et pose la nouvelle : tout, ou rien. Les
 * écritures de la page se suivent, chacune sur la marque de la précédente.
 */
function ecrireLEtat(base: () => Promise<IDBDatabase>, ecrire: (magasin: IDBObjectStore) => void, { sansVerifier = false, marque = uuidv7() } = {}): Promise<void> {
  const ecriture = derniereEcriture.then(async () => {
    const db = await base();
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
        try {
          ecrire(magasin);
          magasin.put(marque, MARQUE_KEY);
        } catch (err) {
          reject(err);
          tx.abort();
        }
      };
      // Un refus se signale par une erreur, ou par un simple abandon : un stockage plein n'en donne pas d'autre (#594).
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
 * Ce que cette page a écrit avant se lira ; ce qu'elle tenterait d'écrire après, à son réveil, se refuse,
 * et ce qu'elle avait mis à l'abri sans l'enregistrer ne s'applique plus : elle dira que c'est perdu.
 */
export async function scellerLEtat(): Promise<void> {
  await ecrireLEtat(openIdb, () => undefined, { sansVerifier: true });
}

export interface OpenedStore {
  store: LedgerStore;
  /** Force une sauvegarde immédiate ; rend faux si le navigateur la refuse et que des modifications ne sont pas enregistrées. */
  flush: () => Promise<boolean>;
  /**
   * La page va disparaître : lance l'enregistrement qui attendait, et met à l'abri ce qui n'est pas encore
   * enregistré. Le dépôt le fait de lui-même ; l'appeler dit en plus s'il l'a pu. Faux si le navigateur ne le
   * peut pas : fermer avant la fin de l'enregistrement le perdrait (#675).
   */
  mettreALAbri: () => boolean;
  /** Le navigateur a-t-il refusé le dernier enregistrement, des modifications restant à enregistrer (#594) ? */
  refuse: () => boolean;
  /** Enregistre ce qui ne l'est pas encore, s'il y en a ; rejette si ce n'est pas possible. */
  vider: () => Promise<void>;
  /**
   * Avant d'être remplacé : enregistre une dernière fois, puis n'écrit plus rien de lui-même — ni après une
   * modification, ni en réessayant — : il écrirait ses données par-dessus celles qui le remplacent (#594).
   */
  suspendre: () => Promise<void>;
  /** Le remplacement n'a pas eu lieu : ce qui a été modifié entre-temps, ou refusé, s'enregistre. */
  reprendre: () => void;
  /** Le navigateur n'a plus ce que ce dépôt avait enregistré : tout y est de nouveau à enregistrer. */
  oublierLEnregistre: () => void;
  /** Ferme la base : plus rien n'en sera écrit. */
  fermer: () => void;
}

/**
 * Ouvre le fichier enregistré, ou `contenu` qui le remplace : un fichier (importé, restauré), ou ce
 * qu'une fonction écrit dans un fichier neuf (l'exemple, un départ à neuf). Le remplacement s'écrit en une
 * fois : si le navigateur le refuse, ce qu'il gardait reste, et le nouveau contenu n'est qu'en mémoire,
 * comme toute modification refusée (#594).
 *
 * Un fichier refusé ne remplace rien : l'erreur `OuvertureRefusee` le rend, et rien n'est écrit. Le
 * fichier importé est vérifié en entier, et ce qui lui manque et se déduit se complète (#198).
 *
 * `surEtatPlusRecent` est appelée quand l'enregistrement qui suit un changement se refuse (#593) ;
 * `surEnregistrement`, après chaque essai d'enregistrement : `refuse` dit alors où l'on en est (#594).
 * `instanceTenue` est l'état de l'instance que la page tient déjà, plus à jour que l'enregistré.
 */
export async function openStore(
  contenu?: Uint8Array | ((store: LedgerStore) => void),
  surEtatPlusRecent: () => void = () => undefined,
  surEnregistrement: () => void = () => undefined,
  instanceTenue?: InstanceState,
): Promise<OpenedStore> {
  const bytes = typeof contenu === 'function' ? undefined : contenu;
  const sqlJs = await initSqlJs({ locateFile: () => wasmUrl });
  const dernierEtat = await lireLEtat();
  // Un nouveau contenu remplace l'état que cette page a lu, pas un autre.
  if (!contenu) marqueConnue = dernierEtat.marque;
  else if (plusRecent(dernierEtat.marque)) throw new EtatPlusRecent();
  const vide = new Uint8Array();
  const lu: EtatEcrit = { marque: dernierEtat.marque, octets: dernierEtat.bytes ?? vide };
  // Ce que la page précédente avait mis à l'abri en se fermant ; il s'efface une fois enregistré (#675).
  const repris = contenu ? undefined : reprendreLAbri(lu);
  const saved = contenu ? undefined : (repris?.octets ?? dernierEtat.bytes);
  const known = instanceTenue ?? lireLInstance(repris?.instance) ?? dernierEtat.instance;
  const source = bytes ?? saved;
  // L'instance garde son identité et son horloge. Ce qu'elle sait ne vaut que pour l'état qu'elle
  // a enregistré : un autre état (fichier importé, départ à neuf) le redéduit de ses lignes, et le
  // relais se retire depuis le début. La dernière sauvegarde ne vaut, elle aussi, que pour l'état
  // qu'elle a copié : les données remplacées, elle redevient « jamais » (C5, #41).
  const continuing = !contenu && saved !== undefined;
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
  if (typeof contenu === 'function') contenu(store);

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
  /** Quand la plus ancienne modification qui attend son enregistrement a été faite. */
  let enAttenteDepuis = 0;
  let reessai: ReturnType<typeof setTimeout> | undefined;
  let ferme = false;
  /** Un autre dépôt est en train de le remplacer : il compte ses changements, sans les écrire. */
  let suspendu = false;
  /**
   * Compte les changements ; `enregistres` est le dernier que porte un enregistrement abouti. Un nouveau
   * contenu est lui-même un changement, tant qu'il n'est pas enregistré ; ce qui revient de l'abri aussi.
   */
  let changements = contenu || repris ? 1 : 0;
  let enregistres = 0;
  /** Le dernier changement mis à l'abri. */
  let abrites = 0;
  /** Le dernier état enregistré, puis ceux que la page est en train d'écrire : l'un d'eux est celui que garde le navigateur. */
  let ecrits: EtatEcrit[] = [lu];
  /** Le dernier état sorti du dépôt, et le changement jusqu'auquel il va. */
  let sorti: (EtatComplet & { jusquA: number }) | undefined;
  const sortir = () => (sorti = { octets: store.export(), instance: JSON.stringify(store.instanceState()), jusquA: changements });
  const cachee = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';
  let dernierEssaiRefuse = false;
  const refuse = () => dernierEssaiRefuse && enregistres < changements;
  const save = async () => {
    if (timer) clearTimeout(timer);
    timer = undefined;
    clearTimeout(reessai);
    let ecrit: EtatEcrit | undefined;
    let jusquA = changements;
    try {
      const etat = sortir();
      jusquA = etat.jusquA;
      const marque = uuidv7();
      ecrit = { marque, octets: etat.octets };
      ecrits.push(ecrit);
      // Le fichier et l'instance, ensemble ou pas du tout : ce que l'instance sait suit son état.
      await ecrireLEtat(
        base,
        (magasin) => {
          magasin.put(etat.octets, KEY);
          magasin.put(etat.instance, INSTANCE_KEY);
        },
        { marque },
      );
    } catch (err) {
      ecrits = ecrits.filter((e) => e !== ecrit);
      // Une autre page a pris la suite : ce n'est pas un refus du navigateur, et il n'y a rien à réessayer.
      if (err instanceof EtatPlusRecent) throw err;
      dernierEssaiRefuse = true;
      if (!ferme) {
        clearTimeout(reessai);
        reessai = setTimeout(reessayer, REESSAI);
        surEnregistrement();
      }
      // L'essai suivant repart d'une connexion neuve : celle-ci peut être ce qui ne va pas.
      connexion?.close();
      connexion = undefined;
      throw err;
    }
    enregistres = Math.max(enregistres, jusquA);
    if (ecrits.includes(ecrit)) ecrits = ecrits.slice(ecrits.indexOf(ecrit));
    if (enregistres >= abrites) viderLesAbris();
    dernierEssaiRefuse = false;
    if (!ferme) surEnregistrement();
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
  /** Réessaie ce que le navigateur a refusé, page visible seulement (C6) ; cachée, elle réessaie en redevenant visible. */
  const reessayer = () => {
    if (!ferme && !suspendu && !timer && refuse() && !cachee()) deSoiMeme();
  };
  const abriterLeReste = (): boolean => {
    // Effacé, le dépôt n'a plus d'état auquel ajouter le sien : ce qu'il tient est en train d'être remplacé.
    if (ferme || enregistres >= changements || !ecrits.length) return true;
    // Le navigateur refuse d'enregistrer : le message le dit déjà, et fermer demande confirmation (#594).
    if (refuse()) return true;
    if (abrites === changements) return true;
    if (!abriter(sorti?.jusquA === changements ? sorti : sortir(), ecrits)) return false;
    abrites = changements;
    return true;
  };
  const mettreALAbri = (): boolean => {
    if (timer) deSoiMeme();
    return abriterLeReste();
  };
  let tache: MessagePort | undefined;
  /**
   * Cachée, la page peut être arrêtée sans autre avis : ce qui attendait part aussitôt, sans compter sur une
   * minuterie, que le navigateur y ralentit (#675). C'est une tâche à part : une page figée au même instant ne
   * laisse pas une écriture ouverte, qui bloquerait la page suivante (#593).
   */
  const enregistrerSansMinuterie = () => {
    if (tache) return;
    const { port1, port2 } = new MessageChannel();
    tache = port1;
    port1.onmessage = () => {
      port1.close();
      tache = undefined;
      mettreALAbri();
    };
    port2.postMessage(undefined);
  };
  const surVisibilite = () => {
    if (!cachee()) return reessayer();
    abriterLeReste();
    if (timer) enregistrerSansMinuterie();
  };
  const enregistrerBientot = () => {
    const maintenant = performance.now();
    if (timer) clearTimeout(timer);
    else enAttenteDepuis = maintenant;
    timer = setTimeout(deSoiMeme, Math.max(0, Math.min(REPOS, enAttenteDepuis + REPOS_AU_PLUS - maintenant)));
    if (cachee() && ecrits.length <= 1) enregistrerSansMinuterie(); // sinon, une écriture en cours se laisse finir
  };
  store.onChange(() => {
    if (ferme) return;
    changements++;
    if (!suspendu) enregistrerBientot();
  });
  if (!continuing || !known || repris) {
    try {
      await enregistrer();
    } catch (err) {
      store.close();
      // À l'ouverture, cette page n'a encore rien reçu : elle relit ce que l'autre vient d'écrire.
      if (!contenu) return openStore(undefined, surEtatPlusRecent, surEnregistrement);
      throw err;
    }
  }
  // Une page peut se fermer sans `beforeunload` — un onglet fermé d'office, sur un téléphone — : `pagehide` vient au moins.
  const FERMETURE = ['beforeunload', 'pagehide'] as const;
  for (const e of FERMETURE) window.addEventListener(e, mettreALAbri);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', surVisibilite);
  return {
    store,
    flush: async () => {
      await enregistrer();
      return !refuse();
    },
    mettreALAbri,
    refuse,
    vider: async () => {
      await derniereEcriture;
      if (enregistres < changements) await save();
    },
    suspendre: async () => {
      suspendu = true;
      await enregistrer(); // la minuterie en cours s'arrête là, et aucune autre ne part
    },
    reprendre: () => {
      suspendu = false;
      if (!ecrits.length) ecrits = [{ marque: marqueConnue, octets: vide }];
      if (!ferme && enregistres < changements) enregistrerBientot();
    },
    oublierLEnregistre: () => {
      changements++;
      ecrits = [];
    },
    fermer: () => {
      ferme = true;
      if (timer) clearTimeout(timer);
      timer = undefined;
      clearTimeout(reessai);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', surVisibilite);
      for (const e of FERMETURE) window.removeEventListener(e, mettreALAbri);
      quitterLAbri();
      store.close();
    },
  };
}

/**
 * Efface les données ; l'instance garde son identité et son horloge, celles que la page tient (`instanceTenue`)
 * si elle en tient. Rejette si le navigateur le refuse : rien n'est alors effacé.
 */
export async function eraseStore(instanceTenue?: InstanceState): Promise<void> {
  await ecrireLEtat(openIdb, (magasin) => {
    magasin.delete(KEY);
    if (instanceTenue) magasin.put(JSON.stringify(instanceTenue), INSTANCE_KEY);
  });
  viderLesAbris();
}
