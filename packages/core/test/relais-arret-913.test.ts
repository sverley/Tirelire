/** #913, R2 (#851, I7) — la fermeture de l'ancien salon échoue faute de réseau : si l'échange est arrêté, ou le relais quitté, rien ne le relit. Données inventées (D84). */
import { afterEach, expect, it, vi } from 'vitest';
import { announceKeyChange, beginGroup, LedgerStore, pendingKeyNotices, setRelayAddress } from '../src/index.js';
import { donnerLaCle } from './jeu-d-essai.js';
import { sqlJs } from './synchroniser-562-essai.js';

afterEach(() => vi.unstubAllGlobals());

it.each([
  ['l’échange arrêté', 0, ['DELETE']],
  ['le relais quitté', 1, ['DELETE']],
  ['rien d’arrêté : le relais se lit, puis reçoit l’annonce', undefined, ['DELETE', 'GET', 'POST']],
] as const)('[niveau 4] R2 · %s', async (_, lequel, attendu) => {
  const store = await LedgerStore.create({ sqlJs, siteId: 'aaaaaaaaaaaa' });
  donnerLaCle(store);
  setRelayAddress(store, 'https://relais.exemple.invalid');
  beginGroup(store);
  expect(pendingKeyNotices(store)).toHaveLength(1);
  const signaux = [new AbortController(), new AbortController()];
  const parties: string[] = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit = {}) => {
    const methode = init.method ?? 'GET';
    parties.push(methode);
    if (methode === 'DELETE') {
      if (lequel !== undefined) signaux[lequel]!.abort();
      throw new TypeError('Failed to fetch');
    }
    return new Response(JSON.stringify(methode === 'GET' ? { latest: 0, records: [] } : { id: 1, generation: 'g' }));
  });
  expect(await announceKeyChange(store, 'essai', signaux[0]!.signal, undefined, signaux[1]!.signal)).toBe(lequel === undefined);
  expect(parties).toEqual(attendu);
});
