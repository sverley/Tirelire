// @vitest-environment jsdom
/** Tests du codeur de #31, point 9 : l'attente relit à son rythme, et s'arrête d'elle-même. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CADENCE, LIMITE, relire } from '../src/lib/attente';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('[niveau 4] #31 · 8 et 9. moins de dix secondes entre deux lectures ; dix minutes au plus ; un tour en cours s’interrompt', async () => {
  expect([CADENCE < 10_000, LIMITE]).toEqual([true, 600_000]);
  let tours = 0;
  const jamais = relire(async () => (tours++, false), new AbortController().signal);
  await vi.advanceTimersByTimeAsync(LIMITE);
  expect(await jamais).toBe(false);
  expect(tours).toBe(LIMITE / CADENCE);
  const long = relire((arret) => new Promise((r) => arret.addEventListener('abort', () => r(false))), new AbortController().signal);
  await vi.advanceTimersByTimeAsync(LIMITE);
  expect(await long).toBe(false);
});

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
