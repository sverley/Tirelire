/** Un relais en mémoire et des instances reliées par invitation (#742), pour les harnais de l'interface. Données inventées (D84). */
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import { createInvitation, joinWithInvitation, LedgerStore, readInvitation, setRelayAddress, type StoreOptions } from '@tirelire/core';
import { relaySync } from '../src/lib/relay';

export const RELAIS = { url: 'https://relais.exemple.invalid' };
export const sqlJs = await initSqlJs();

/** Un relais en mémoire, à la place du réseau : un salon par adresse. */
export const relais = { salons: new Map<string, Array<{ id: number; site: string; iv: string; blob: string }>>(), requetes: [] as string[], muet: false };
export const deposes = (salon: string) => relais.salons.get(salon) ?? [];
beforeEach(() => {
  Object.assign(relais, { salons: new Map(), requetes: [], muet: false });
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (relais.muet) throw new TypeError('réseau coupé');
    const u = new URL(url);
    const salon = u.pathname.split('/r/')[1]!;
    relais.requetes.push(`${init?.method ?? 'GET'} ${salon}`);
    const depots = deposes(salon);
    relais.salons.set(salon, depots);
    if (init?.method === 'POST') return new Response(JSON.stringify({ id: depots.push({ ...JSON.parse(String(init.body)), id: depots.length + 1 }) }));
    return new Response(JSON.stringify({ records: depots.filter((d) => d.site !== u.searchParams.get('site') && d.id > Number(u.searchParams.get('after'))) }));
  });
});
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
