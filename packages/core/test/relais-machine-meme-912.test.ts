/** #912, point 2, repris par #948 : `http://[::1]`, qu'une règle de page ne sait pas nommer, ne s'appelle pas. */
import { afterEach, expect, it, vi } from 'vitest';
import { LedgerStore, relayAddress, relaySync, setRelayAddress } from '../src/index.js';
import { relier } from './jeu-d-essai.js';
import initSqlJs from 'sql.js';

afterEach(() => vi.unstubAllGlobals());

it.each([true, false])('[niveau 4] dans une page : %s ; un relais retenu en [::1] se refuse sans requête, et reste retenu', async (page) => {
  const store = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'a' });
  relier(store);
  const appels = vi.fn();
  if (page) vi.stubGlobal('document', {});
  vi.stubGlobal('fetch', appels);
  const url = 'http://[::1]:8787';
  setRelayAddress(store, url);
  await expect(relaySync(store, { url })).rejects.toThrow('écrivez http://localhost à la place');
  expect([appels.mock.calls.length, relayAddress(store)]).toEqual([0, url]);
});
