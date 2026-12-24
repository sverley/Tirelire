// @vitest-environment jsdom
/** Tests du codeur de #31, point 9 : l'attente relit à son rythme, et s'arrête d'elle-même. Sa cadence et sa limite : `relier-31-ecran-harnais.test.ts`. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CADENCE, relire } from '../src/lib/attente';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('[niveau 4] #31 · 9. s’arrête quand c’est fini, ou qu’on l’arrête', async () => {
  let tours = 0;
  const trouve = relire(async () => ++tours === 3, new AbortController().signal);
  await vi.advanceTimersByTimeAsync(3 * CADENCE);
  expect([await trouve, tours]).toEqual([true, 3]);
  const c = new AbortController();
  const coupee = relire(async () => (tours++, false), c.signal);
  await vi.advanceTimersByTimeAsync(1);
  c.abort();
  expect([await coupee, tours]).toEqual([false, 4]);
  expect(vi.getTimerCount()).toBe(0);
});
