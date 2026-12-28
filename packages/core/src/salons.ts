/**
 * Ce que l'instance retient de chaque salon du relais (#673, D58) : jusqu'où elle l'a lu, sa génération, ce
 * qu'elle y a déposé, sa demande et les demandes auxquelles elle doit répondre. Un salon est une adresse : le même
 * jeu en a un par relais. Lire l'un ne change rien de ce qu'elle retient des autres.
 *
 * Les clés de l'état de l'instance (`sauvegarde.ts`) décrivent le salon courant ; ce qui vaut des autres attend,
 * rangé par adresse, sous `CLE_RELAIS_AUTRES`.
 */
import { CLE_RELAIS_A_REPONDRE, CLE_RELAIS_AUTRES, CLE_RELAIS_COPIES, CLE_RELAIS_DEPOSE, CLE_RELAIS_DERNIER, CLE_RELAIS_GENERATION, CLE_RELAIS_MEMBRES, CLE_RELAIS_RETIRE, CLE_RELAIS_SALON } from './sauvegarde.js';
import type { LedgerStore } from './store.js';
import { readRequest, writeRequest, type PendingRequest } from './sync.js';

/** Ce que dit un relais en rendant les dépôts d'un salon. */
export interface RoomReading {
  /** L'adresse du salon. */
  room: string;
  /** Elle change quand le salon a été vidé ; un salon où rien n'a été déposé n'en a pas. */
  generation?: string;
  /** Le plus ancien dépôt encore gardé, s'il y en a. */
  oldest?: number;
  /** Le dernier numéro donné, même effacé. */
  latest: number;
}

const DU_SALON = [CLE_RELAIS_RETIRE, CLE_RELAIS_GENERATION, CLE_RELAIS_DERNIER, CLE_RELAIS_DEPOSE, CLE_RELAIS_A_REPONDRE, CLE_RELAIS_MEMBRES, CLE_RELAIS_COPIES];
interface SalonRange {
  local: Record<string, string>;
  /** La demande déposée dans ce salon, et si ce qu'un auteur alors inconnu y a déposé est à demander. Ce qui manque, lui, manque partout. */
  asked: Pick<PendingRequest, 'id' | 'knowledge' | 'at' | 'passed'>;
}

function lesAutres(store: LedgerStore): Record<string, SalonRange> {
  try {
    return JSON.parse(store.getLocal(CLE_RELAIS_AUTRES) ?? '{}') as Record<string, SalonRange>;
  } catch {
    return {};
  }
}

/** Ce que l'instance retient de ce salon, sans y entrer. */
function duSalon(store: LedgerStore, room: string, cle: string): string | undefined {
  const ici = store.getLocal(CLE_RELAIS_SALON);
  return ici === undefined || ici === room ? store.getLocal(cle) : lesAutres(store)[room]?.local[cle];
}

/** Le numéro du dernier dépôt lu dans ce salon : la lecture suivante part de là. */
export function roomCursor(store: LedgerStore, room: string): number {
  return Number(duSalon(store, room, CLE_RELAIS_RETIRE) ?? 0) || 0;
}

/** La génération que l'instance connaît de ce salon, sans y entrer. */
export function roomGeneration(store: LedgerStore, room: string): string | undefined {
  return duSalon(store, room, CLE_RELAIS_GENERATION);
}

/** Ce que les dépôts ordinaires de l'instance ont déjà porté dans ce salon, sans y entrer. */
export function roomDeposited(store: LedgerStore, room: string): string | undefined {
  return duSalon(store, room, CLE_RELAIS_DEPOSE);
}

/** La liste des membres que l'instance sait dans ce salon, sans y entrer (#932). */
export function roomMembers(store: LedgerStore, room: string): string | undefined {
  return duSalon(store, room, CLE_RELAIS_MEMBRES);
}

/** Ce que l'instance sait des copies d'avant que porte ce salon, sans y entrer (#924). */
export function roomCopies(store: LedgerStore, room: string): string | undefined {
  return duSalon(store, room, CLE_RELAIS_COPIES);
}

/** La demande telle qu'elle serait dans ce salon, sans y entrer : ce qui manque manque partout, ce qui est déposé l'est dans un salon. */
export function roomRequest(store: LedgerStore, room: string): PendingRequest {
  const ici = store.getLocal(CLE_RELAIS_SALON);
  const request = readRequest(store);
  if (ici === undefined || ici === room) return request;
  const { id: _id, knowledge: _knowledge, at: _at, passed: _passed, ...need } = request;
  return { ...need, ...lesAutres(store)[room]?.asked };
}

/**
 * Le salon n'est-il plus celui que l'instance connaissait : vidé, ou remis à une copie plus ancienne ? Il se
 * relit alors depuis le début, et elle y redépose tout son état.
 */
export function roomRestarted(store: LedgerStore, { room, generation, latest }: RoomReading): boolean {
  if (!DU_SALON.some((cle) => duSalon(store, room, cle) !== undefined)) return false;
  return generation !== duSalon(store, room, CLE_RELAIS_GENERATION) || latest < Number(duSalon(store, room, CLE_RELAIS_DERNIER) ?? 0);
}

/** Entre dans un salon : ce qui est retenu du précédent se range, ce qui l'était de celui-ci revient. */
export function enterRoom(store: LedgerStore, room: string): void {
  const ici = store.getLocal(CLE_RELAIS_SALON);
  if (ici === room) return;
  if (ici !== undefined) {
    const { [room]: garde, ...autres } = lesAutres(store);
    const { wanted, missing, arrival, ...asked } = readRequest(store);
    const local: Record<string, string> = {};
    for (const cle of DU_SALON) {
      const v = store.getLocal(cle);
      if (v !== undefined) local[cle] = v;
      store.setLocal(cle, garde?.local[cle]);
    }
    store.setLocal(CLE_RELAIS_AUTRES, JSON.stringify({ ...autres, [ici]: { local, asked } }));
    writeRequest(store, { wanted, ...(missing ? { missing } : {}), ...(arrival ? { arrival } : {}), ...garde?.asked });
  }
  store.setLocal(CLE_RELAIS_SALON, room);
}

/** Oublie ce que l'instance a lu et déposé dans le salon courant. Ce qui lui manque reste à demander. */
export function forgetRoom(store: LedgerStore): void {
  for (const cle of DU_SALON) store.setLocal(cle, undefined);
  const { id: _id, knowledge: _knowledge, ...need } = readRequest(store);
  writeRequest(store, need);
}

/** Retient jusqu'où le salon courant est lu, et ce que le relais en a dit. */
export function noteReading(store: LedgerStore, cursor: number, reading: RoomReading | undefined): void {
  store.setLocal(CLE_RELAIS_RETIRE, String(cursor));
  if (!reading) return;
  store.setLocal(CLE_RELAIS_GENERATION, reading.generation);
  store.setLocal(CLE_RELAIS_DERNIER, String(reading.latest));
}

/**
 * Retient le numéro et la génération qu'un dépôt a reçus. Rend faux, sans rien retenir, si le salon a été vidé
 * ou remis à une copie plus ancienne depuis qu'il a été lu : il est à relire depuis le début.
 */
export function noteDeposit(store: LedgerStore, { id, generation }: { id: number; generation: string }): boolean {
  const connue = store.getLocal(CLE_RELAIS_GENERATION);
  if ((connue !== undefined && connue !== generation) || id <= Number(store.getLocal(CLE_RELAIS_DERNIER) ?? 0)) return false;
  store.setLocal(CLE_RELAIS_GENERATION, generation);
  store.setLocal(CLE_RELAIS_DERNIER, String(id));
  // Rien d'une autre instance entre la lecture et ce dépôt : il n'y a pas à y revenir, même s'il s'efface.
  if (id === Number(store.getLocal(CLE_RELAIS_RETIRE) ?? 0) + 1) store.setLocal(CLE_RELAIS_RETIRE, String(id));
  return true;
}
