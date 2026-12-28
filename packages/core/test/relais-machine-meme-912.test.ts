/** #912, point 2 : une page appelle le relais de la machine même par `localhost`, quand l'adresse est `[::1]`, que ses règles ne savent pas nommer. */
import { afterEach, expect, it, vi } from 'vitest';
import { LedgerStore, relayAddress, relayRoomAt, relaySync } from '../src/index.js';
import { relier } from './jeu-d-essai.js';
import initSqlJs from 'sql.js';

afterEach(() => vi.unstubAllGlobals());

it.each([true, false])('[niveau 4] dans une page : %s ; l’adresse retenue ne change pas', async (page) => {
  const store = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'a' });
  relier(store);
  const appels: string[] = [];
  let depots = 0;
  if (page) vi.stubGlobal('document', {});
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    appels.push(new URL(url).origin);
    return Response.json(init?.method === 'POST' ? { id: ++depots, generation: 'g' } : { latest: depots, ...(depots ? { generation: 'g', oldest: 1 } : {}), records: [] }, { status: init?.method === 'POST' ? 201 : 200 });
  });
  const url = 'http://[::1]:8787';
  await relaySync(store, { url });
  expect(new Set(appels)).toEqual(new Set([page ? 'http://localhost:8787' : url]));
  expect([relayAddress(store), relayRoomAt(store, url).url.startsWith(url)]).toEqual([url, true]);
});
