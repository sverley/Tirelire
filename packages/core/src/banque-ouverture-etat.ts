/**
 * Ce que la lecture de la banque à l'ouverture garde sur cet appareil (D109, #1011) : l'accord à part, l'heure des
 * lectures, les comptes déjà lus sur un geste, et ce qui reste à dire. Tout se garde à côté du fichier (D58), sans clé,
 * jeton, session ni code. Ce qui le lit et le décide est dans `banque-ouverture.ts` ; ici, `banque.ts` ôte ce qu'un geste
 * sur la banque périme.
 */
import { oublierLAttente } from './banque-attente.js';
import type { BankAccount, BankFailureReason, BankRefusal, BankName } from './banque.js';
import type { ISODate, Id } from './model.js';
import type { LedgerStore } from './store.js';

/** Clé, dans l'état de l'instance, de la lecture à l'ouverture. */
export const CLE_OUVERTURE = 'banque-ouverture';

export const memeBanque = (a: BankName, b: BankName): boolean => a.name === b.name && a.country === b.country;

/** Un compte de la banque, et le compte de Tirelire auquel il était rattaché. */
export interface CompteLie {
  bank: BankName;
  key: BankAccount['key'];
  accountId: Id;
}

/** Un compte lu sur un geste, avec ce lien, et importé. */
export interface CompteLu extends CompteLie {
  /** La dernière opération importée quand ce geste a montré que des opérations pouvaient manquer depuis. */
  gapSeen?: ISODate;
}

/** Un compte qui n'a pas pu se lire, depuis quand, et pourquoi la dernière fois. */
export interface CompteManque extends CompteLie {
  since: number;
  reason: BankFailureReason;
  service?: string;
  refusal?: BankRefusal;
}

/** Un compte que la lecture à l'ouverture a laissé : des opérations peuvent manquer depuis `gapSince`. */
export interface CompteTroue extends CompteLie {
  gapSince: ISODate;
}

/** Ce que la dernière lecture à laquelle le service a répondu a donné d'un compte. */
export interface CompteRendu {
  bank: BankName;
  accountId: Id;
  /** Les opérations importées ; absent tant que la lecture d'un geste n'est pas importée. */
  imported?: number;
  /** Les opérations en attente (#1099) ; absent de ce qui a été gardé avant. */
  pending?: number;
  unreadable: number;
  /** Pourquoi elles sont illisibles, chaque raison une fois. */
  reasons: string[];
  gapSince?: ISODate;
  failure?: { reason: BankFailureReason; service?: string; refusal?: BankRefusal };
}

export interface DerniereLecture {
  at: number;
  opening?: true;
  accounts: CompteRendu[];
  /** L'import de ce qu'elle a rendu a échoué : rien n'a été écrit. */
  error?: string;
}

/** Ce qui est arrivé à l'ouverture, et que l'utilisateur n'a pas encore fermé. */
export interface Arrivee {
  first: number;
  last: number;
  accounts: Array<{ accountId: Id; count: number; doubts: Id[] }>;
  /** Chaque opération illisible, une fois, par son empreinte. */
  unreadable: Array<{ print: string; accountId: Id; reason: string }>;
}

export interface EtatDeLOuverture {
  /** L'utilisateur a accepté que l'application lise la banque à son ouverture. */
  on?: true;
  read: CompteLu[];
  /** La dernière lecture à laquelle le service a répondu. */
  answeredAt?: number;
  /** La dernière lecture commencée, tant que le service n'y a pas répondu. */
  triedAt?: number;
  /** Elle a échoué sans réponse ; sinon, elle a été interrompue. */
  unreachable?: true;
  last?: DerniereLecture;
  /** Quand chaque compte a été lu en entier pour la dernière fois, sur un geste ou à l'ouverture ; absent de ce qui a été gardé avant #1086. */
  seen?: Array<CompteLie & { at: number }>;
  missed: CompteManque[];
  gaps: CompteTroue[];
  arrived?: Arrivee;
}

export function lireLOuverture(store: LedgerStore): EtatDeLOuverture {
  try {
    const lu = JSON.parse(store.getLocal(CLE_OUVERTURE) ?? 'null') as EtatDeLOuverture | null;
    if (lu && [lu.read, lu.missed, lu.gaps].every(Array.isArray)) return lu;
  } catch {
    /* illisible : comme si rien n'était accepté */
  }
  return { read: [], missed: [], gaps: [] };
}

export const garderLOuverture = (store: LedgerStore, e: EtatDeLOuverture): void => store.setLocal(CLE_OUVERTURE, JSON.stringify(e));

/** Change ce qui se garde, s'il y a quelque chose. */
function changer(store: LedgerStore, faire: (e: EtatDeLOuverture) => EtatDeLOuverture): void {
  if (store.getLocal(CLE_OUVERTURE) !== undefined) garderLOuverture(store, faire(lireLOuverture(store)));
}

/** La lecture à l'ouverture est coupée : elle se redemande. */
export const couperLOuverture = (store: LedgerStore): void => changer(store, ({ on: _on, ...e }) => e);

const sans = (store: LedgerStore, vise: (c: Pick<CompteLie, 'bank' | 'key'>) => boolean): void => {
  oublierLAttente(store, vise);
  changer(store, (e) => ({ ...e, read: e.read.filter((c) => !vise(c)), missed: e.missed.filter((c) => !vise(c)), gaps: e.gaps.filter((c) => !vise(c)), seen: (e.seen ?? []).filter((c) => !vise(c)) }));
};

/** Le lien de ce compte a changé, ou s'est refait : sa première lecture redevient un geste. */
export const oublierLeCompte = (store: LedgerStore, bank: BankName, key: string): void => sans(store, (c) => c.key === key && memeBanque(c.bank, bank));

/** Cette banque est retirée. */
export function oublierLaBanque(store: LedgerStore, bank: BankName): void {
  sans(store, (c) => memeBanque(c.bank, bank));
  changer(store, ({ last, ...e }) => {
    const accounts = last?.accounts.filter((a) => !memeBanque(a.bank, bank));
    return { ...e, ...(last && accounts?.length ? { last: { ...last, accounts } } : {}) };
  });
}

/** La clé est renseignée de nouveau, ou vient de servir : son refus ne vaut plus. */
export const oublierLeRefusDeLaCle = (store: LedgerStore): void => changer(store, (e) => ({ ...e, missed: e.missed.filter((c) => c.reason !== 'key') }));
