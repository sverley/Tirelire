/**
 * Ne calculer qu'une fois la même chose (#878) : ce que le cœur lit d'un même état du grand livre, à la
 * même date et pour la même période, se garde en mémoire et se rend tel quel à qui le redemande. Rien ne
 * s'enregistre (D89) : ce qui est gardé disparaît avec le grand livre, ou dès que son contenu change.
 *
 * Une **lecture** est un appel du cœur, du début à la fin, sans attente : le grand livre n'y change pas.
 * À son début, le contenu du grand livre se compare à la copie prise quand ce qui est gardé a été calculé ;
 * au moindre changement, même fait sur place, tout ce qui en venait est oublié. Pendant la lecture, les
 * grands livres qui en dérivent (la lecture unie, le grand livre prévu, une simulation) se reconnaissent à
 * leurs tableaux, sans se relire.
 *
 * Ce qui est gardé se partage entre ceux qui le lisent : aucun ne le modifie (I10).
 */
import type { Ledger, Operation } from './model.js';

/** Ce dont une lecture gardée peut dépendre, hors du grand livre : ce qui se compare par sa valeur. */
type Cle = string | number | boolean | undefined;
type Gardee = Map<string, unknown>;
type Champs = ReadonlyArray<readonly [string, unknown]>;

/** Un grand livre reconnu à ses tableaux, et ce qui en a été lu, par calcul. */
interface Etat {
  champs: Champs;
  /** Ce grand livre, à part de l'objet reçu, dont un appelant peut remplacer un tableau. */
  ledger: Ledger;
  lues: Map<object, Gardee>;
}
type Etats = WeakMap<Operation[], Etat[]>;

/** Un grand livre par lequel une lecture commence : la copie de son contenu, et tout ce qui en a été lu. */
interface Racine {
  champs: Champs;
  copies: unknown[];
  etats: Etats;
}

/** Au-delà, les plus anciens s'oublient : des simulations se suivent sur les mêmes opérations, chacune avec son budget. */
const RACINES_PAR_OPERATIONS = 4;
const ETATS_PAR_OPERATIONS = 16;

const racines = new WeakMap<Operation[], Racine[]>();
/** La dernière copie de chaque tableau : deux grands livres qui partagent leurs opérations n'en gardent qu'une. */
const copies = new WeakMap<object, unknown>();
let enCours: Etats | undefined;

const estObjet = (v: unknown): v is object => typeof v === 'object' && v !== null;

/** Une copie du contenu, à tous ses niveaux. */
function copier(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(copier);
  if (!estObjet(v)) return v;
  const out: Record<string, unknown> = {};
  for (const k in v) out[k] = copier((v as Record<string, unknown>)[k]);
  return out;
}

/** Le même contenu, à tous ses niveaux et dans le même ordre. */
function pareil(v: unknown, copie: unknown): boolean {
  if (v === copie) return true;
  if (!estObjet(v) || !estObjet(copie)) return Number.isNaN(v) && Number.isNaN(copie);
  if (Array.isArray(v)) {
    if (!Array.isArray(copie) || v.length !== copie.length) return false;
    for (let i = 0; i < v.length; i++) if (!pareil(v[i], copie[i])) return false;
    return true;
  }
  if (Array.isArray(copie)) return false;
  let n = 0;
  for (const k in v) {
    if (!pareil((v as Record<string, unknown>)[k], (copie as Record<string, unknown>)[k]) || !(k in copie)) return false;
    n++;
  }
  for (const _ in copie) n--;
  return n === 0;
}

/** La copie de ce que porte `v` maintenant : la même tant que rien n'y change. */
function copieDe(v: unknown): unknown {
  if (!estObjet(v)) return v;
  const connue = copies.get(v);
  if (connue !== undefined && pareil(v, connue)) return connue;
  const copie = copier(v);
  copies.set(v, copie);
  return copie;
}

function memesChamps(ledger: Ledger, champs: Champs): boolean {
  let n = 0;
  for (const _ in ledger) n++;
  return n === champs.length && champs.every(([k, v]) => (ledger as unknown as Record<string, unknown>)[k] === v);
}

/** Celui de la liste qui a les tableaux de ce grand livre, ou celui que `neuf` ajoute à sa place. */
function reconnu<T extends { champs: Champs }>(liste: T[], ledger: Ledger, max: number, neuf: (champs: Champs) => T): T {
  const i = liste.findIndex((x) => memesChamps(ledger, x.champs));
  if (i >= 0) return liste[i]!;
  const x = neuf(Object.entries(ledger));
  liste.push(x);
  if (liste.length > max) liste.shift();
  return x;
}

const listeDe = <T>(m: WeakMap<Operation[], T[]>, ledger: Ledger): T[] => {
  let l = m.get(ledger.operations);
  if (!l) m.set(ledger.operations, (l = []));
  return l;
};

/** Ce qui a été lu de ce grand livre et vaut encore : son contenu est celui de la copie. */
function etatsDe(ledger: Ledger): Etats {
  const r = reconnu(listeDe(racines, ledger), ledger, RACINES_PAR_OPERATIONS, (champs) => ({ champs, copies: [], etats: new WeakMap() }));
  const maintenant = r.champs.map(([, v]) => copieDe(v));
  if (r.copies.length !== maintenant.length || maintenant.some((c, i) => c !== r.copies[i])) {
    r.copies = maintenant;
    r.etats = new WeakMap();
  }
  return r.etats;
}

/**
 * Une lecture de ce grand livre, et de lui seul : `calcul` ne lit aucun autre grand livre qui n'en dérive
 * pas, n'en modifie aucun, et n'attend rien. Dans une lecture déjà commencée, elle en fait partie.
 */
export function enLecture<R>(ledger: Ledger, calcul: () => R): R {
  if (enCours) return calcul();
  enCours = etatsDe(ledger);
  try {
    return calcul();
  } finally {
    enCours = undefined;
  }
}

/**
 * Le même calcul, fait une seule fois pendant une lecture pour un même grand livre et les mêmes valeurs ;
 * hors d'une lecture, il se refait : reconnaître que rien n'a changé coûterait plus que lui.
 */
export function gardePendantLaLecture<A extends Cle[], R>(calcul: (ledger: Ledger, ...cles: A) => R): (ledger: Ledger, ...cles: A) => R {
  return (ledger, ...cles) => {
    if (!enCours) return calcul(ledger, ...cles);
    const etat = reconnu(listeDe(enCours, ledger), ledger, ETATS_PAR_OPERATIONS, (champs): Etat => ({ champs, ledger: { ...ledger }, lues: new Map() }));
    let gardee = etat.lues.get(calcul);
    if (!gardee) etat.lues.set(calcul, (gardee = new Map()));
    const cle = cles.join('|');
    if (gardee.has(cle)) return gardee.get(cle) as R;
    const r = calcul(etat.ledger, ...cles);
    gardee.set(cle, r);
    return r;
  };
}

/** Le même, qui commence une lecture quand aucune n'est en cours : ce qu'il rend se garde d'un appel à l'autre. */
export function gardeParEtat<A extends Cle[], R>(calcul: (ledger: Ledger, ...cles: A) => R): (ledger: Ledger, ...cles: A) => R {
  const garde = gardePendantLaLecture(calcul);
  return (ledger, ...cles) => enLecture(ledger, () => garde(ledger, ...cles));
}
