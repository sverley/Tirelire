/** Tests du codeur de #31, tour 2 : ce que le client du relais fait d'un relais qui se tait. À l'écran : `relier-31-ecran-harnais.test.ts`. Données inventées (D84). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInvitation, joinThroughRelay, readInvitation, relayRoom } from '@tirelire/core';
import { deposes, ecrire, lignes, neuf, relais, RELAIS } from './salonDEssai';
import { delaiDuDepot, relaySync, SILENCE } from '../src/lib/relay';

type Invitation = ReturnType<typeof readInvitation> & { relay: string };
const jamais = () => new Promise<Response>(() => undefined);
/** Un court instant, même quand les minuteurs sont figés. */
const vraiDelai = globalThis.setTimeout;
const souffler = () => new Promise<void>((r) => vraiDelai(r, 5));
const plusTard = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Met `f` devant le relais en mémoire. */
const devant = (f: (init: RequestInit | undefined, suite: () => Promise<Response>) => Promise<Response>) =>
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => f(init, () => relais.fetch(url, init)));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('[niveau 4] #31 · un relais qui se tait', () => {
  const instance = async () => {
    const a = await neuf('a');
    ecrire(a, 'un');
    createInvitation(a);
    // `ecran.ts` fige déjà la date ; ici, les minuteurs.
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    return a;
  };
  /** L'issue d'un échange, une fois `ms` passées ; `undefined` s'il attend encore. */
  const apres = async (echange: Promise<unknown>, ms: number) => {
    let issue: string | undefined;
    echange.then(() => (issue = 'fait'), (e: Error) => (issue = e.message));
    // Le chiffrement se fait hors des minuteurs : on lui laisse le temps.
    for (let i = 0; i < 10; i++) await souffler();
    for (let i = 0; i < 100; i++) {
      await vi.advanceTimersByTimeAsync(ms / 100);
      await souffler();
    }
    return issue;
  };

  it('une lecture sans réponse s’arrête et le dit ; sa réponse commencée puis tue, de même', async () => {
    const a = await instance();
    devant(jamais);
    expect(await apres(relaySync(a, RELAIS), SILENCE + 2_000)).toMatch(/^Le relais n’a pas répondu à temps.*Rien n’a été écrit ni déposé\.$/);
    devant(async () => new Response(new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode('{"lat')) })));
    expect(await apres(relaySync(a, RELAIS), SILENCE + 2_000)).toMatch(/n’a pas répondu à temps/);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('une réponse lente mais vivante se lit jusqu’au bout', async () => {
    const a = await instance();
    let morceaux = 0;
    devant(async (init, suite) => {
      const r = await suite();
      if (init?.method === 'POST') return r;
      const octets = new Uint8Array(await r.arrayBuffer());
      const pas = Math.ceil(octets.length / 5);
      return new Response(new ReadableStream({
        async pull(c) {
          await plusTard(SILENCE - 2_000);
          if (morceaux === 5) return c.close();
          c.enqueue(octets.slice(morceaux * pas, ++morceaux * pas));
        },
      }));
    });
    expect(await apres(relaySync(a, RELAIS), 7 * SILENCE)).toBe('fait');
    expect([morceaux, deposes(relayRoom(a)).length]).toEqual([5, 1]);
  });

  it('un dépôt lent aboutit ; sans réponse, il échoue sans rien perdre, et repart ensuite', async () => {
    const a = await instance();
    let taille = 0;
    let coupe: AbortSignal | null | undefined;
    // Reçu par le relais, mais la réponse se perd.
    devant(async (init, suite) => {
      const r = await suite();
      if (init?.method !== 'POST') return r;
      [taille, coupe] = [String(init.body).length, init.signal];
      return jamais();
    });
    const perdu = relaySync(a, RELAIS);
    expect(await apres(perdu, 29_000)).toBeUndefined();
    expect(coupe?.aborted).toBe(false);
    expect(await apres(perdu, delaiDuDepot(taille) - 29_000 + 1_000)).toMatch(/n’a pas répondu à temps.*partira à la prochaine synchronisation/);
    expect(coupe?.aborted).toBe(true);
    devant(async (init, suite) => {
      if (init?.method === 'POST') await plusTard(29_000);
      return suite();
    });
    expect(await apres(relaySync(a, RELAIS), 40_000)).toBe('fait');
    const b = await neuf('b');
    joinThroughRelay(b, { ...(readInvitation(createInvitation(a)) as Invitation), relay: RELAIS.url });
    vi.useRealTimers();
    relais.brancher();
    await relaySync(b, RELAIS);
    expect(lignes(b)).toEqual(lignes(a));
    // Dix mégaoctets à 40 Ko par seconde tiennent dans la limite.
    expect(delaiDuDepot(10_000_000)).toBeGreaterThan(250_000);
  });
});
