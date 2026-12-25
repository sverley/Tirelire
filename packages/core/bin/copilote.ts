/**
 * Ce que l'application offre au copilote (D103, #615) : les commandes de la table de la ligne de commande
 * (`COMMANDES`, la seule liste, I12) qui sont dans sa portée, jouées sur les données que la page tient, à la
 * date de lecture de l'écran. Rien ici ne parle à un LLM, et rien ne sort de la page (I7).
 *
 * Un appel lit ou propose ; il n'écrit jamais (I10). Ce qu'il rend (`Reponse.rendu`) est ce qui peut aller au
 * LLM ; la proposition elle-même reste à l'application, et seul `Proposition.valider`, sur le geste de
 * l'utilisateur, l'écrit.
 */
import type { SqlJsStatic } from 'sql.js';
import { FormatRefused, marqueDesDonnees, RowRefused, type ISODate, type LedgerStore, type RowState } from '../src/index.js';
import { AIDE_DU_FORMAT, COLONNES_PROPOSEES, COMMANDES, LIGNES_PROPOSEES, offertAuCopilote, refusDit, synopsis, VALEURS_RENDUES, type Argument, type Commande } from './commandes.js';

export { AIDE_DU_FORMAT };

/** Ce que la page tient au moment d'un appel. */
export interface Donnees {
  store: LedgerStore;
  /** La date de lecture de l'écran. */
  asOf: ISODate;
  sqlJs: SqlJsStatic;
}

/** Ce que le copilote demande. Un argument est un texte, comme à la ligne de commande, ou un document JSON là où il en faut un. */
export interface Appel {
  commande: string;
  arguments?: readonly unknown[];
}

export interface Refus {
  ok: false;
  message: string;
}

/** Ce qu'un appel rend : `rendu`, pour le copilote ; `proposition`, si la commande écrit, pour l'application seule. */
export type Reponse = { ok: true; rendu: unknown; proposition?: Proposition } | Refus;

/** Une ligne de la liste des commandes de la portée. */
export interface CommandeOfferte {
  commande: string;
  /** Propose-t-elle une écriture ? */
  propose: boolean;
  /** Ce qu'elle fait. */
  dit: string;
}

const refus = (message: string): Refus => ({ ok: false, message });

/**
 * Une écriture proposée, que l'utilisateur valide ou non. Elle garde pour elle les lignes à écrire et l'état
 * des données dont elles viennent : rien n'en paraît quand on la lit ou qu'on la met en JSON.
 */
export class Proposition {
  readonly #marque: string;
  readonly #lignes: readonly RowState[];
  #ecrite = false;

  constructor(marque: string, lignes: readonly RowState[]) {
    this.#marque = marque;
    this.#lignes = lignes;
  }

  /**
   * Écrit dans les données de la page exactement les lignes proposées, au nom de son instance (D58), si rien n'y a
   * changé depuis la proposition ; sinon rien. Se fait sur le geste de l'utilisateur, jamais sur une demande du copilote.
   */
  valider(store: LedgerStore): { ok: true } | Refus {
    if (this.#ecrite) return refus('Cette proposition est déjà écrite. Rien n’a été écrit de plus ; il faut une nouvelle proposition.');
    if (marqueDesDonnees(store) !== this.#marque) return refus('Les données ont changé depuis cette proposition. Rien n’a été écrit ; il faut une nouvelle proposition.');
    try {
      store.writeRows(this.#lignes);
    } catch (err) {
      if (err instanceof RowRefused) return refus(err.message);
      throw err;
    }
    this.#ecrite = true;
    return { ok: true };
  }
}

/** La commande que nomme le copilote, si elle est dans sa portée ; sinon le refus qui le dit. */
function offerte(nom: unknown, commandes: readonly Commande[]): Commande | Refus {
  const c = commandes.find((x) => x.nom === nom);
  if (!c) return refus(`Commande inconnue : « ${String(nom).slice(0, 60)} ». La liste des commandes donne leurs noms.`);
  if (!c.portee || 'hors' in c.portee) return refus(`La commande ${c.nom} est hors de la portée du copilote : ${c.portee?.hors ?? 'sa portée n’est pas dite'}.`);
  return c;
}

/** Les commandes de la portée du copilote : le nom de chacune, si elle propose une écriture, et ce qu'elle fait. */
export function listeDesCommandes(commandes: readonly Commande[] = COMMANDES): CommandeOfferte[] {
  return commandes.flatMap((c) => (c.portee && 'dit' in c.portee ? [{ commande: c.nom, propose: !!c.ecrit, dit: c.portee.dit }] : []));
}

/** L'aide d'une commande de la portée, tirée de la table : ce qu'elle rend, et les arguments que le copilote donne. */
export function aideDeLaCommande(nom: string, commandes: readonly Commande[] = COMMANDES): { ok: true; aide: string } | Refus {
  const c = offerte(nom, commandes);
  if ('ok' in c) return c;
  const args: Argument[] = c.arguments.filter(offertAuCopilote).map((a) => a.copilote ?? a);
  const aide = [
    `${c.nom} ${synopsis(args)}`.trimEnd(),
    `  Rend ${(c.portee && 'dit' in c.portee && c.portee.rend) || c.rend}`,
    `  Propose une écriture : ${c.ecrit ? `oui — ${LIGNES_PROPOSEES}), et ${COLONNES_PROPOSEES} ; rien ne s’écrit sans la validation de l’utilisateur` : 'non'}`,
    `  Valeurs rendues : ${VALEURS_RENDUES}`,
    ...(args.length ? ['  Arguments :', ...args.map((a) => `    ${a.forme} : ${a.dit}`)] : ['  Sans argument.']),
  ].join('\n');
  return { ok: true, aide };
}

/** Un argument tel que la ligne de commande le lirait : un document donné comme objet devient son texte JSON. */
function enTexte(a: unknown): string {
  return typeof a === 'string' ? a : (JSON.stringify(a) ?? '');
}

/** Ce qu'un refus recopie au plus d'un argument, et sa longueur entière. */
const RECOPIE = 60;
const REFUS = 1000;

/**
 * Un refus court (#615, point 5) : un argument long n'y est recopié que par son début, et un message encore long
 * perd son milieu. Se fait ici, pour tous les messages de la table : la ligne de commande garde les siens.
 */
function refusCourt(message: string, args: readonly string[]): Refus {
  let m = message;
  for (const a of args.filter((x) => x.length > RECOPIE).sort((x, y) => y.length - x.length)) m = m.replaceAll(a, () => `${a.slice(0, RECOPIE)}…`);
  return refus(m.length > REFUS ? `${m.slice(0, REFUS - 200)} […] ${m.slice(-190)}` : m);
}

/**
 * Joue une commande sur les données de la page. Une lecture rend ce que rend la ligne de commande ; une
 * commande qui écrit rend sa proposition, et les données de la page restent telles quelles. Tout refus se dit
 * dans la réponse, sans l'aide.
 */
export async function appeler(appel: Appel, donnees: () => Donnees | Promise<Donnees>, commandes: readonly Commande[] = COMMANDES): Promise<Reponse> {
  const c = offerte(appel?.commande, commandes);
  if ('ok' in c) return c;
  const args = appel.arguments ?? [];
  if (!Array.isArray(args)) return refus('Les arguments se donnent en une liste : chaque option, puis sa valeur.');
  const textes = args.map(enTexte);
  let sortie = '';
  let erreur = '';
  let proposition: Proposition | undefined;
  try {
    const page = { ...(await donnees()), proposer: (marque: string, lignes: RowState[]) => void (proposition = new Proposition(marque, lignes)) };
    const code = await c.lancer(textes, { cwd: '', sortie: (t) => void (sortie += t), erreur: (t) => void (erreur += `${t}\n`), page });
    if (code !== 0) return refusCourt(erreur.trim(), textes);
    return { ok: true, rendu: JSON.parse(sortie) as unknown, ...(proposition ? { proposition } : {}) };
  } catch (err) {
    const dit = refusDit(err);
    if (dit) return refusCourt(dit.message, textes);
    if (err instanceof RowRefused || err instanceof FormatRefused) return refusCourt(err.message, textes);
    return refusCourt(`La commande n’a pas abouti : ${err instanceof Error ? err.message : String(err)}`, textes);
  }
}
