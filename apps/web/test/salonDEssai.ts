/** Un relais en mémoire et des instances reliées par invitation (#742), pour les harnais de l'interface. Données inventées (D84). */
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import { createInvitation, joinWithInvitation, LedgerStore, readInvitation, setRelayAddress, type StoreOptions } from '@tirelire/core';
import { relaySync } from '../src/lib/relay';
import { RelaisEnMemoire } from './relaisEnMemoire';

export const RELAIS = { url: 'https://relais.exemple.invalid' };
export const sqlJs = await initSqlJs();

/** Le relais de l'essai en cours, à la place du réseau. */
export let relais: RelaisEnMemoire;
export const deposes = (salon: string) => relais.salon(salon)?.depots ?? [];
/** Range un dépôt de Z dans un salon, sans passer par une instance. */
export const deposer = (salon: string, envelope: unknown) => relais.ranger(`${RELAIS.url}/r/${salon}`, 'z', envelope);
beforeEach(() => void (relais = new RelaisEnMemoire().brancher()));
afterEach(() => vi.unstubAllGlobals());

export const neuf = (siteId: string, o: StoreOptions = {}) => LedgerStore.create({ sqlJs, siteId, ...o });
export const ecrire = (s: LedgerStore, id: string, name = id) => s.upsert('categories', { id, name, nature: 'expense' });
export const lignes = (s: LedgerStore) => s.rowsNewerThan({}).sort((x, y) => (x.t + x.id < y.t + y.id ? -1 : 1));
export const sync = (s: LedgerStore) => relaySync(s, RELAIS);
export const invite = (par: LedgerStore, qui: LedgerStore) => joinWithInvitation(qui, readInvitation(createInvitation(par)));
/** A et ses invitées, au calme, qui ont toutes le même état. */
export async function groupe(...sites: string[]) {
  const a = await neuf('a');
  ecrire(a, 'un');
  setRelayAddress(a, RELAIS.url);
  createInvitation(a);
  const autres: LedgerStore[] = [];
  for (const s of sites) {
    const x = await neuf(s);
    invite(a, x);
    autres.push(x);
  }
  const tous = [a, ...autres];
  for (let i = 0; i < 3; i++) for (const s of tous) await sync(s);
  for (const s of autres) expect(lignes(s)).toEqual(lignes(a));
  return tous;
}
/** Une copie de l'instance telle qu'elle est, comme un appareil rouvert — ou volé. */
export const copie = (s: LedgerStore, siteId = s.siteId) => LedgerStore.create({ sqlJs, bytes: s.export(), instance: { ...s.instanceState(), siteId } });
