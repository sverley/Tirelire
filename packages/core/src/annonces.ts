/**
 * Les appareils entrés par une passkey, à annoncer une fois sur chacun des autres (#927) : personne ne les a approuvés, et qui a la passkey d'un autre entrerait
 * sans bruit. L'instance retient les membres dont l'arrivée n'est plus à dire. Elle ne se fie pas à l'heure d'entrée, que l'arrivant a datée lui-même (#944).
 */
import { hasIdentity, instanceIdentity } from './identite.js';
import { memberName } from './groupe.js';
import { entre, KIND_DEVICE, KIND_PASSKEY, memberList } from './membres.js';
import { groupStanding } from './radier.js';
import { CLE_ARRIVEES_VUES } from './sauvegarde.js';
import { todayISO } from './dates.js';
import type { ISODate } from './model.js';
import type { LedgerStore } from './store.js';
import { readRequest } from './sync.js';

/** Un appareil entré par une passkey, que cet appareil n'a pas encore dit. */
export interface PasskeyArrival {
  id: string;
  name: string;
  enteredOn: ISODate;
  passkey: { id: string; name: string };
}

/** `me` : l'identité sous laquelle l'instance les a vus. Rentrée sous une autre, elle vient d'entrer, et ceux qui étaient là ne s'annoncent pas. */
interface Vues {
  me: string;
  seen: string[];
}

function vues(store: LedgerStore, me: string): Vues | undefined {
  try {
    const v = JSON.parse(store.getLocal(CLE_ARRIVEES_VUES) ?? '') as Partial<Vues> | null;
    return v?.me === me && Array.isArray(v.seen) ? { me, seen: v.seen } : undefined;
  } catch {
    return undefined;
  }
}

/** Ceux qui sont à annoncer ici. La première fois, tous ceux que l'instance connaît sont vus, une fois lu ce que le groupe a déposé avant elle. */
export function passkeyArrivals(store: LedgerStore): PasskeyArrival[] {
  const list = memberList(store);
  if (!list || !hasIdentity(store) || groupStanding(store)) return [];
  const { id: me } = instanceIdentity(store);
  const deja = vues(store, me);
  if (!deja) {
    if (!readRequest(store).arrival) store.setLocal(CLE_ARRIVEES_VUES, JSON.stringify({ me, seen: list.members.map((m) => m.id) } satisfies Vues));
    return [];
  }
  return list.members.flatMap((m) => {
    const passkey = m.kind === KIND_DEVICE && m.id !== me && !deja.seen.includes(m.id) ? (entre(list, m.by) ?? { ...list.removed.find((r) => r.id === m.by)?.was, id: m.by }) : undefined;
    if (passkey?.kind !== KIND_PASSKEY) return [];
    return [{ id: m.id, name: memberName(m.name, m.kind), enteredOn: todayISO(new Date(m.at)), passkey: { id: passkey.id, name: memberName(passkey.name ?? '', KIND_PASSKEY) } }];
  });
}

/** Ces arrivées sont vues : elles ne se disent plus ici. */
export function dismissPasskeyArrivals(store: LedgerStore, ids: readonly string[]): void {
  if (!hasIdentity(store)) return;
  const { id: me } = instanceIdentity(store);
  const deja = vues(store, me);
  if (deja) store.setLocal(CLE_ARRIVEES_VUES, JSON.stringify({ me, seen: [...new Set([...deja.seen, ...ids])] } satisfies Vues));
}
