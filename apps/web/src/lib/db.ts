/**
 * Ouverture du dépôt SQLite dans le navigateur et persistance dans IndexedDB.
 *
 * Deux entrées, écrites ensemble dans une même transaction : le fichier (les données, D58) et
 * l'état de l'instance — son identité, son horloge, ce qu'elle sait des autres, ses curseurs de
 * relais. Celui-ci n'est jamais dans le fichier : un fichier exporté puis ouvert ailleurs, ou restauré
 * ici, donne une nouvelle instance (#741).
 *
 * Un fichier d'un autre format n'est ni ouvert, ni effacé, ni remplacé : `OuvertureRefusee` le
 * rend tel quel, pour que l'utilisateur l'enregistre avant de choisir. Les données d'un format d'avant se
 * refusent de même (`a-reprendre`) tant que l'utilisateur n'a pas demandé à les ouvrir ; elles se reprennent alors (#818, #1026).
 *
 * Une troisième entrée, la marque, change à chaque écriture. La page retient celle de l'état qu'elle a
 * lu ou écrit ; toute écriture la compare, dans sa transaction, à celle qui est enregistrée, et se
 * refuse (`EtatPlusRecent`) si une autre page a écrit entre-temps (#593).
 *
 * Le navigateur peut refuser d'écrire, faute de place par exemple : le dépôt le retient (`refuse`), le
 * dit (`surEnregistrement`) et réessaie de lui-même, à la modification suivante ou après `REESSAI` (#594). Une base qui se
 * fait attendre (`PATIENCE`, `base.ts`) en est un aussi ; ce qui n'est pas enregistré se met alors à l'abri (#908).
 *
 * Le navigateur tient plusieurs jeux de données (#299) : chacun a ses entrées (`Lieu`, `jeux.ts`), et rien de ce
 * qui s'écrit pour l'un ne touche celles d'un autre. Un jeu retiré de la liste ne se récrit plus.
 *
 * Une page qui disparaît n'attend pas la fin d'une écriture : ce qui n'est pas encore enregistré est mis à
 * l'abri d'un trait (`abri.ts`), et l'ouverture suivante le reprend par-dessus l'état auquel il s'applique (#675).
 *
 * Sous un profil (`profil.ts`, #908), tout cela vaut par le même chemin ; ce qui se range est chiffré avant la
 * transaction, et déchiffré après. Ce qui ne se déchiffre pas se refuse (`ProfileRefused`), et rien ne s'écrit à sa place.
 *
 * Une page qui se sert de données en clair garde la base ouverte : quand une autre page veut les protéger, le navigateur
 * le lui dit, et elle enregistre, puis rend la main, avec ou sans verrous (`protection.ts`).
 */
import initSqlJs from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { FormatRefused, instanceApresRemplacement, LedgerStore, noteTakeover, ProfileRefused, TakeoverNeeded, uuidv7, type FormerFormat, type InstanceState } from '@tirelire/core';
import { abriter, quitterLAbri, reprendre as reprendreLAbri, viderLesAbris, type EtatComplet, type EtatEcrit } from './abri';
import { auPlus, AutresPagesOuvertes, EnregistrementRefuse, EtatPlusRecent, JeuRetire, openIdb, STORE } from './base';
import { lieuDe, listeDe, lireLInstance, lireLeRegistre, PREMIER, type Lieu } from './jeux';
import { entrer, ranger, rangerSync, relire, relireLeTexte, relireSync, remettreLaCle, transigerSur } from './profil';

/** Ce qu'on laisse passer après une modification avant d'enregistrer, et ce qu'une suite de modifications ne repousse pas (#594). */
const REPOS = 400;
const REPOS_AU_PLUS = 1000;
/** Après un refus du navigateur, le délai avant de réessayer, page visible (#594). */
export const REESSAI = 20_000;

export { AutresPagesOuvertes, EnregistrementRefuse, EtatPlusRecent, JeuRetire };

/** Le fichier enregistré n'est pas au format de cette version : rien n'en a été touché. */
export class OuvertureRefusee extends Error {
  constructor(
    message: string,
    readonly bytes: Uint8Array,
    readonly reason: FormatRefused['reason'],
    /** Le format d'avant dont elles se reprennent, sur un geste (#818, #1026). */
    readonly from?: FormerFormat,
  ) {
    super(message);
    this.name = 'OuvertureRefusee';
  }
}

const chargerSqlJs = () => initSqlJs({ locateFile: () => wasmUrl });

/** Charge ce qui ouvre un fichier, avant qu'on en ait besoin : protéger et ouvrir ne demandent ensuite rien au site (#909). Que cela échoue se dira à l'ouverture. */
export function preparer(): void {
  chargerSqlJs().catch(() => undefined);
}

/** Ce que cette page sait d'un jeu. */
interface Suivi {
  /** La marque de l'état qu'elle a lu ou écrit en dernier ; absente de ce qu'une version d'avant #593 a enregistré. */
  marque?: string | undefined;
  derniereEcriture: Promise<unknown>;
  /** Son nom, si la liste en portait un la dernière fois qu'elle a été lue. */
  nom?: string;
}
const suivis = new Map<string, Suivi>();
function suiviDe({ fichier }: Lieu): Suivi {
  let s = suivis.get(fichier);
  if (!s) suivis.set(fichier, (s = { derniereEcriture: Promise.resolve() }));
  return s;
}

/** Un état tel qu'il est rangé : chiffré, sous un profil. */
interface Range {
  fichier: unknown;
  instance: unknown;
  marque: string | undefined;
  recueillis: unknown;
}

/** Le fichier, l'instance et la marque, lus d'un même état. Sous un profil, se refuse si la liste des jeux ne se déchiffre pas : rien ne s'y enregistrerait. */
async function lireLEtat(lieu: Lieu): Promise<Range> {
  const { profil, recueillis } = lieu;
  const db = await openIdb();
  try {
    return await new Promise<Range>((resolve, reject) => {
      const magasin = db.transaction(STORE, 'readonly').objectStore(STORE);
      const lire = () => {
        const liste = profil && magasin.get(listeDe(profil));
        const lues = { fichier: magasin.get(lieu.fichier), instance: magasin.get(lieu.instance), recueillis: magasin.get(recueillis), marque: magasin.get(lieu.marque) };
        for (const r of Object.values(lues)) r.onerror = () => reject(r.error);
        lues.marque.onsuccess = () => {
          try {
            relireLeTexte(profil, liste?.result);
          } catch (err) {
            return reject(err);
          }
          resolve({ fichier: lues.fichier.result, instance: lues.instance.result, marque: lues.marque.result as string | undefined, recueillis: lues.recueillis.result });
        };
      };
      entrer(db, magasin, profil, lire, reject);
    });
  } finally {
    db.close();
  }
}

/** Un état enregistré par une autre page depuis que celle-ci a lu ? Des données que le navigateur a effacées n'en sont pas un. */
const plusRecent = (enregistree: string | undefined, suivi: Suivi) => enregistree !== undefined && enregistree !== suivi.marque;

type Ecriture = (magasin: IDBObjectStore) => void;

/**
 * Écrit dans une transaction qui vérifie d'abord la marque et pose la nouvelle : tout, ou rien. Les
 * écritures de la page se suivent, chacune sur la marque de la précédente. Un jeu qu'une autre page a retiré ne
 * s'écrit plus ; si le navigateur a tout effacé, la liste comprise, il s'y remet, avec la clé fermée de son profil.
 * `preparer` rend ce qui s'écrit : chiffrer s'attend avant la transaction, qui se terminerait sinon.
 */
function ecrireLEtat(lieu: Lieu, preparer: () => Ecriture | Promise<Ecriture>, { base, sansVerifier = false, marque = uuidv7() }: { base?: () => Promise<IDBDatabase>; sansVerifier?: boolean; marque?: string } = {}): Promise<void> {
  const suivi = suiviDe(lieu);
  const { profil } = lieu;
  const ecriture = suivi.derniereEcriture.then(async () => {
    const prepare = preparer();
    const ecrire = prepare instanceof Promise ? await prepare : prepare;
    const db = await (base ? base() : openIdb(!!profil));
    try {
      await transigerSur<void>(db, 'readwrite', (magasin, { annuler }) => {
        const verifierPuisEcrire = (manque: boolean) => {
          const liste = magasin.get(listeDe(profil));
          const lue = magasin.get(lieu.marque);
          lue.onsuccess = () => {
            try {
              const jeux = lireLeRegistre(relireLeTexte(profil, liste.result))?.jeux;
              const ici = jeux?.find((j) => j.id === lieu.id);
              if (ici) suivi.nom = ici.nom;
              if (jeux && !ici) throw new JeuRetire();
              if (!sansVerifier && plusRecent(lue.result as string | undefined, suivi)) throw new EtatPlusRecent();
              ecrire(magasin);
              magasin.put(marque, lieu.marque);
              if (!jeux && lieu.id !== PREMIER) magasin.put(rangerSync(profil, JSON.stringify({ jeux: [{ id: lieu.id, nom: suivi.nom || 'Jeu 1' }] })), listeDe(profil));
              remettreLaCle(magasin, profil, manque);
            } catch (err) {
              annuler(err);
            }
          };
        };
        entrer(db, magasin, profil, verifierPuisEcrire, annuler);
      });
    } finally {
      if (!base) db.close();
    }
    if (!sansVerifier) suivi.marque = marque;
  });
  suivi.derniereEcriture = ecriture.catch(() => undefined);
  return ecriture;
}

/**
 * Après avoir pris la main à une page qui ne l'a pas rendue : change la marque, sans toucher aux données.
 * Ce que cette page a écrit avant se lira ; ce qu'elle tenterait d'écrire après, à son réveil, se refuse,
 * et ce qu'elle avait mis à l'abri sans l'enregistrer ne s'applique plus : elle dira que c'est perdu.
 */
export async function scellerLEtat(lieu: Lieu = lieuDe(PREMIER)): Promise<void> {
  await ecrireLEtat(lieu, () => () => undefined, { sansVerifier: true });
}

/** Un état que le navigateur n'a pas pu garder, et la marque de celui auquel il s'ajoute. */
export type Legs = EtatComplet & { marque: string | undefined };

export interface OpenedStore {
  store: LedgerStore;
  /** Une saisie mise à l'abri n'a pas pu être lue (#908) : le jeu s'est ouvert sur son dernier état enregistré, et elle reste gardée jusqu'au prochain. */
  abriIllisible: boolean;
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
  /** Ce refus n'est-il qu'une attente : une autre page ne rend pas la base (#909) ? `abri` : ce qui reste à enregistrer est à l'abri ; `page` : dans cette page seulement. */
  retenue: () => 'abri' | 'page' | undefined;
  /** Enregistre ce qui ne l'est pas encore, s'il y en a ; rejette si ce n'est pas possible. */
  vider: () => Promise<void>;
  /**
   * Avant d'être remplacé : enregistre une dernière fois, puis n'écrit plus rien de lui-même — ni après une
   * modification, ni en réessayant — : il écrirait ses données par-dessus celles qui le remplacent (#594).
   * `siBesoin` : ce qui est déjà enregistré ne se récrit pas.
   */
  suspendre: (o?: { siBesoin?: boolean }) => Promise<void>;
  /** Le remplacement n'a pas eu lieu : ce qui a été modifié entre-temps, ou refusé, s'enregistre. */
  reprendre: () => void;
  /** Le navigateur n'a plus ce que ce dépôt avait enregistré : tout y est de nouveau à enregistrer. */
  oublierLEnregistre: () => void;
  /**
   * Ce qui n'est pas enregistré passe à ce même jeu, là où protéger, ou en retirer le chiffrement, vient de le mettre : mis à l'abri, son ouverture
   * le retrouvera. Si le navigateur ne le peut pas, rend cet état, à donner à l'ouverture (`legs`).
   */
  leguer: (lieu: Lieu) => Legs | undefined;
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
 * `surEtatPlusRecent` est appelée, avec ce refus, quand l'enregistrement qui suit un changement se refuse (#593) ;
 * `surEnregistrement`, après chaque essai d'enregistrement : `refuse` dit alors où l'on en est (#594).
 * `instanceTenue` est l'état de l'instance que la page tient déjà, plus à jour que l'enregistré. `lieu` : le jeu
 * à ouvrir, le premier si rien n'est dit. `convertir` : l'utilisateur demande à ouvrir ce qu'une version d'avant
 * gardait ici (#818, #1026) ; vierge, cela s'ouvre sans rien lui demander. `surProtection` : une autre page va protéger ces
 * données (#908), et attend que celle-ci enregistre et ferme son dépôt ; sans elle, le dépôt enregistre et lâche la base.
 * `legs` : des modifications que rien ne garde encore ; elles s'enregistrent, ou restent en mémoire et se disent refusées.
 */
export async function openStore(
  contenu?: Uint8Array | ((store: LedgerStore) => void),
  surEtatPlusRecent: (err: unknown) => void = () => undefined,
  surEnregistrement: () => void = () => undefined,
  instanceTenue?: InstanceState,
  lieu: Lieu = lieuDe(PREMIER),
  { convertir = false, surProtection, legs }: { convertir?: boolean; surProtection?: (() => void) | undefined; legs?: Legs | undefined } = {},
): Promise<OpenedStore> {
  const suivi = suiviDe(lieu);
  const bytes = typeof contenu === 'function' ? undefined : contenu;
  const sqlJs = await chargerSqlJs();
  const dernierEtat = await lireLEtat(lieu);
  // Un nouveau contenu remplace l'état que cette page a lu, pas un autre.
  if (!contenu) suivi.marque = dernierEtat.marque;
  else if (plusRecent(dernierEtat.marque, suivi)) throw new EtatPlusRecent();
  if (legs && legs.marque !== dernierEtat.marque) throw new EtatPlusRecent();
  const vide = new Uint8Array();
  // Ce qui ne se déchiffre pas ne se remplace que sur un geste : le nouveau contenu qu'on lui donne.
  const abimeSiRemplace = (err: unknown) => {
    if (contenu && err instanceof ProfileRefused) return undefined;
    throw err;
  };
  const etatLu = {
    bytes: await relire(lieu.profil, dernierEtat.fichier).catch(abimeSiRemplace),
    instance: await (async () => lireLInstance(relireLeTexte(lieu.profil, dernierEtat.instance)))().catch(abimeSiRemplace),
  };
  const lu: EtatEcrit = { marque: dernierEtat.marque, octets: etatLu.bytes ?? vide };
  // Ce que la page précédente avait mis à l'abri en se fermant ; il s'efface une fois enregistré (#675).
  const abri = contenu ? undefined : reprendreLAbri(lieu, lu, dernierEtat.recueillis);
  const repris = legs ?? abri?.etat;
  const saved = contenu ? undefined : (repris?.octets ?? etatLu.bytes);
  const known = instanceTenue ?? lireLInstance(repris?.instance) ?? etatLu.instance;
  const source = bytes ?? saved;
  // Ce que l'instance sait ne vaut que pour l'état qu'elle a enregistré : un autre état (fichier
  // importé, départ à neuf) est celui d'une nouvelle instance, par la règle du cœur (D58, #561, #741).
  const continuing = !contenu && saved !== undefined;
  const instance = known && !continuing ? instanceApresRemplacement(known) : known;
  const creer = (o: { verifier?: true; reprendre?: true }) => LedgerStore.create({ sqlJs, ...(source ? { bytes: source } : {}), ...o, ...(instance ? { instance } : {}) });
  let store: LedgerStore;
  try {
    // Un fichier que l'utilisateur ouvre — restauration, fichier fabriqué — se vérifie en entier ;
    // celui que l'application tient déjà ne passe que par le contrôle du format (#198).
    store = await creer(bytes ? { verifier: true } : {}).catch(async (err: unknown) => {
      if (!(err instanceof TakeoverNeeded)) throw err;
      const repriseFaite = await creer({ reprendre: true });
      if (convertir || repriseFaite.isBlank()) return repriseFaite;
      repriseFaite.close();
      throw err;
    });
  } catch (err) {
    if (err instanceof FormatRefused && source) throw new OuvertureRefusee(err.message, source, err.reason, err instanceof TakeoverNeeded ? err.from : undefined);
    throw err;
  }
  abri?.effacerLesPerimes();
  if (typeof contenu === 'function') contenu(store);
  if (store.takeover && (bytes || !store.isBlank())) {
    const { pairs, devices } = store.takeover;
    // Ce que cet appareil savait des autres ; un fichier, lui, ne dit rien de cet appareil-ci.
    noteTakeover(store, { pairs, others: Object.keys(known?.peers ?? {}).length > 0 || (!bytes && devices.length > 0), file: !!bytes });
  }

  // La connexion reste ouverte : l'écriture faite à la fermeture de la page n'a pas à l'attendre.
  let connexion: Promise<IDBDatabase> | undefined;
  const lacherLaBase = () => {
    connexion?.then(
      (db) => db.close(),
      () => undefined,
    );
    connexion = undefined;
  };
  const base = () => {
    if (connexion) return connexion;
    const ouverte = openIdb(!!lieu.profil, true).then((db) => {
      if (retenue) setTimeout(reessayer); // elle se faisait attendre : le dépôt reprend ce qu'elle retenait
      const oublier = () => {
        if (connexion === ouverte) connexion = undefined;
      };
      db.onclose = oublier;
      db.onversionchange = (e) => {
        // Rien à enregistrer d'abord, ou rien qui soit en clair : la base se rouvrira au prochain enregistrement.
        if (ferme || suspendu || lieu.profil || e?.newVersion === null) {
          db.close();
          oublier();
        } else if (surProtection) surProtection();
        else
          void vider()
            .catch(() => undefined)
            .finally(lacherLaBase);
      };
      return db;
    });
    connexion = ouverte;
    ouverte.catch(() => {
      if (connexion === ouverte) connexion = undefined;
    });
    return ouverte;
  };
  /** Garde la base ouverte tant que ces données sont en clair : c'est ce qui prévient la page qu'on veut les protéger. */
  const resterJoignable = () => {
    if (!lieu.profil && !ferme) base().catch(() => undefined);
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
   * contenu est lui-même un changement, tant qu'il n'est pas enregistré ; ce qui revient de l'abri aussi, et
   * l'identité que le fichier n'avait pas encore (D100), et ce qui se reprend d'un format d'avant (#818, #1026).
   */
  let changements = contenu || repris || (continuing && (store.datasetIdDrawn || store.convertedFrom)) ? 1 : 0;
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
  /** Le dernier essai a été refusé parce que la base se fait attendre : elle finira par s'ouvrir, et l'abri, lui, reste possible. */
  let retenue = false;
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
        lieu,
        () => {
          const ecrire = (octets: Uint8Array, instance: string | Uint8Array) => (magasin: IDBObjectStore) => {
            magasin.put(octets, lieu.fichier);
            magasin.put(instance, lieu.instance);
            magasin.delete(lieu.recueillis);
          };
          if (!lieu.profil) return ecrire(etat.octets, etat.instance);
          return Promise.all([ranger(lieu.profil, etat.octets), ranger(lieu.profil, etat.instance)]).then((r) => ecrire(...r));
        },
        { base: () => auPlus(base()), marque },
      );
    } catch (err) {
      ecrits = ecrits.filter((e) => e !== ecrit);
      // Une autre page a pris la suite : ce n'est pas un refus du navigateur, et il n'y a rien à réessayer.
      if (err instanceof EtatPlusRecent) throw err;
      dernierEssaiRefuse = true;
      retenue = err instanceof AutresPagesOuvertes;
      if (!ferme) {
        if (retenue) abriterLeReste(); // un plantage ne le perdrait pas
        clearTimeout(reessai);
        reessai = setTimeout(reessayer, REESSAI);
        surEnregistrement();
      }
      // L'essai suivant repart d'une connexion neuve : celle-ci peut être ce qui ne va pas. Attendue, elle reste demandée.
      if (!retenue) lacherLaBase();
      throw err;
    }
    enregistres = Math.max(enregistres, jusquA);
    if (ecrits.includes(ecrit)) ecrits = ecrits.slice(ecrits.indexOf(ecrit));
    if (enregistres >= abrites) viderLesAbris(lieu);
    dernierEssaiRefuse = retenue = false;
    if (!ferme) surEnregistrement();
  };
  /** Un enregistrement que le navigateur refuse n'interrompt rien ; un état plus récent, si. */
  const enregistrer = () =>
    save().catch((err) => {
      if (err instanceof EtatPlusRecent) throw err;
      console.error('Sauvegarde impossible', err);
    });
  const deSoiMeme = () => {
    enregistrer().catch(surEtatPlusRecent);
  };
  /** Réessaie ce que le navigateur a refusé, page visible seulement (C6) ; cachée, elle réessaie en redevenant visible. */
  const reessayer = () => {
    if (!ferme && !suspendu && !timer && refuse() && !cachee()) deSoiMeme();
  };
  const abriterLeReste = (): boolean => {
    // Effacé, le dépôt n'a plus d'état auquel ajouter le sien : ce qu'il tient est en train d'être remplacé.
    if (ferme || enregistres >= changements || !ecrits.length) return true;
    // Le navigateur refuse d'enregistrer : le message le dit déjà, et fermer demande confirmation (#594).
    if (refuse() && !retenue) return true;
    if (abrites === changements) return true;
    if (!abriter(lieu, sorti?.jusquA === changements ? sorti : sortir(), ecrits)) return false;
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
  if (!continuing || !known || changements) {
    try {
      await enregistrer();
    } catch (err) {
      ferme = true;
      store.close();
      lacherLaBase();
      // À l'ouverture, cette page n'a encore rien reçu : elle relit ce que l'autre vient d'écrire.
      if (!contenu && !legs && !(err instanceof JeuRetire)) return openStore(undefined, surEtatPlusRecent, surEnregistrement, undefined, lieu, { convertir, surProtection });
      throw err;
    }
  }
  // Une page peut se fermer sans `beforeunload` — un onglet fermé d'office, sur un téléphone — : `pagehide` vient au moins.
  const FERMETURE = ['beforeunload', 'pagehide'] as const;
  for (const e of FERMETURE) window.addEventListener(e, mettreALAbri);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', surVisibilite);
  const vider = async () => {
    await suivi.derniereEcriture;
    while (enregistres < changements) await save();
  };
  resterJoignable();
  return {
    store,
    abriIllisible: !!abri?.illisible,
    flush: async () => {
      await enregistrer();
      return !refuse();
    },
    mettreALAbri,
    refuse,
    retenue: () => (refuse() && retenue ? (abrites === changements ? 'abri' : 'page') : undefined),
    vider,
    suspendre: async ({ siBesoin = false } = {}) => {
      suspendu = true;
      if (siBesoin && enregistres >= changements) return;
      await enregistrer(); // la minuterie en cours s'arrête là, et aucune autre ne part
    },
    reprendre: () => {
      suspendu = false;
      if (!ecrits.length) ecrits = [{ marque: suivi.marque, octets: vide }];
      if (!ferme && enregistres < changements) enregistrerBientot();
      resterJoignable();
    },
    leguer: (ailleurs) => {
      if (enregistres >= changements) return undefined;
      const etat = sortir();
      return abriter(ailleurs, etat, ecrits) ? undefined : { ...etat, marque: suivi.marque };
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
      quitterLAbri(lieu);
      store.close();
      lacherLaBase();
    },
  };
}

/**
 * Efface les données, et garde l'état de l'instance, celui que la page tient (`instanceTenue`) si elle en
 * tient un : la nouvelle, à l'ouverture suivante, en prend l'horloge et le nom. Rejette si le navigateur le refuse : rien n'est alors effacé.
 */
export async function eraseStore(instanceTenue?: InstanceState, lieu: Lieu = lieuDe(PREMIER)): Promise<void> {
  const { profil } = lieu;
  await ecrireLEtat(lieu, () => (magasin) => {
    magasin.delete(lieu.fichier);
    magasin.delete(lieu.recueillis);
    if (instanceTenue) return void magasin.put(rangerSync(profil, JSON.stringify(instanceTenue)), lieu.instance);
    if (!profil) return;
    // Un état qui ne se déchiffre pas ne sert plus à rien, et empêcherait d'ouvrir ce qui s'écrira.
    const gardee = magasin.get(lieu.instance);
    gardee.onsuccess = () => {
      try {
        if (gardee.result !== undefined) relireSync(profil, gardee.result);
      } catch {
        magasin.delete(lieu.instance);
      }
    };
  });
  viderLesAbris(lieu);
}

/** Ce qu'un jeu neuf garde d'entrée : son fichier et son instance, toute neuve elle aussi. */
export interface Contenu {
  octets: Uint8Array;
  instance: InstanceState;
}

async function enMemoire<T>(octets: Uint8Array | undefined, lire: (store: LedgerStore) => T): Promise<T> {
  const sqlJs = await chargerSqlJs();
  const store = await LedgerStore.create({ sqlJs, ...(octets ? { bytes: octets, verifier: true } : {}) });
  try {
    return lire(store);
  } finally {
    store.close();
  }
}

/** Prépare un jeu neuf en mémoire, vide ou d'un fichier vérifié en entier : rien ne s'enregistre ici (#299). `remplir` : ce qui s'y écrit d'abord. */
export function preparerUnJeu(octets?: Uint8Array, remplir?: (store: LedgerStore) => void): Promise<Contenu> {
  return enMemoire(octets, (store) => {
    remplir?.(store);
    if (store.takeover) noteTakeover(store, { pairs: store.takeover.pairs, others: false, file: true });
    return { octets: store.export(), instance: store.instanceState() };
  });
}

/** Ouvre un fichier en mémoire, vérifié en entier, le temps de le lire ; lève s'il est refusé. */
export const lireUnFichier = <T>(octets: Uint8Array, lire: (store: LedgerStore) => T): Promise<T> => enMemoire(octets, lire);
