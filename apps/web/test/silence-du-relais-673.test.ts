/** L'avertissement des 90 jours ne compte que le silence d'une demande qui attend encore (#673, points 8 à 10). Données inventées (D84). */
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { awaitingRest, createInvitation, exportBundle, importBundle, joinWithInvitation, LedgerStore, readInvitation, relayRoomAt, requestUnanswered } from '@tirelire/core';
import { relaySync } from '../src/lib/relay';
import { RelaisEnMemoire } from './relaisEnMemoire';

const UN = 'https://relais.exemple.invalid/un';
const DEUX = 'https://autre.exemple.invalid';
const JOUR = 24 * 60 * 60 * 1000;
const sqlJs = await initSqlJs();

let relais: RelaisEnMemoire;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  relais = new RelaisEnMemoire().brancher();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const ecrire = (s: LedgerStore, id: string) => s.upsert('categories', { id, name: id, nature: 'expense' });
const sync = async (url: string, ...stores: LedgerStore[]) => {
  for (const s of stores) await relaySync(s, { url });
};
const passer = (jours: number) => vi.setSystemTime(Date.now() + jours * JOUR);

/** A, et B qui le rejoint et demande par le premier relais, sans réponse. */
async function demande(): Promise<[LedgerStore, LedgerStore]> {
  const a = await LedgerStore.create({ sqlJs, siteId: 'aaaaaaaaaaaa' });
  ecrire(a, 'commune');
  const b = await LedgerStore.create({ sqlJs, siteId: 'bbbbbbbbbbbb' });
  joinWithInvitation(b, readInvitation(createInvitation(a)));
  await sync(UN, b);
  expect(awaitingRest(b)).toBe(true);
  return [a, b];
}
const enDirect = (a: LedgerStore, b: LedgerStore) => {
  importBundle(b, exportBundle(a, {}));
  expect(awaitingRest(b)).toBe(false);
};
/** B vient de demander : l'avertissement ne paraît qu'après 90 jours de plus. */
async function compteDIci(b: LedgerStore): Promise<void> {
  expect([awaitingRest(b), requestUnanswered(b)]).toEqual([true, false]);
  passer(89);
  expect(requestUnanswered(b)).toBe(false);
  passer(2);
  expect(requestUnanswered(b)).toBe(true);
}

it('[niveau 4] satisfaite en direct, puis effacée : la demande suivante se compte de son dépôt', async () => {
  const [a, b] = await demande();
  enDirect(a, b);
  ecrire(a, 'neuve');
  await sync(UN, a);
  passer(100);
  await sync(UN, b);
  await compteDIci(b);
});

it('[niveau 4] satisfaite par un autre relais, puis effacée du premier : de même', async () => {
  const [a, b] = await demande();
  await sync(DEUX, a, b, a, b);
  expect(awaitingRest(b)).toBe(false);
  ecrire(a, 'neuve');
  await sync(UN, a);
  passer(100);
  await sync(UN, b);
  await compteDIci(b);
});

it('[niveau 4] satisfaite ailleurs, puis en attente d’autre chose dans cet autre salon : revenir au premier ne ramène pas l’ancienne date', async () => {
  const [a, b] = await demande();
  await sync(DEUX, a, b, a, b);
  passer(80);
  ecrire(a, 'neuve');
  await sync(DEUX, a);
  relais.salon(relayRoomAt(a, DEUX).url)!.depots.length = 0;
  await sync(DEUX, b);
  expect(awaitingRest(b)).toBe(true);
  passer(11);
  await sync(UN, b);
  await compteDIci(b);
});

it('[niveau 4] satisfaite en direct, toujours au relais : ce qui manque à nouveau se compte de ce jour', async () => {
  const [a, b] = await demande();
  enDirect(a, b);
  passer(80);
  // Déposée par B après un dépôt qu'elle n'a pas lu, effacé avant sa demande.
  const salon = relais.salon(relayRoomAt(b, UN).url)!;
  expect(salon.depots).toHaveLength(1);
  b.setLocal('relay_pulled_after', '0');
  b.setLocal('relay_request', JSON.stringify({ ...JSON.parse(b.getLocal('relay_request')!), id: 2 }));
  salon.depots[0]!.id = 2;
  salon.latest = 2;
  await sync(UN, b);
  await compteDIci(b);
});

it('[niveau 4] toujours sans réponse après un détour par un autre relais : le silence se compte depuis la première', async () => {
  const [, b] = await demande();
  passer(50);
  await sync(DEUX, b);
  expect(requestUnanswered(b)).toBe(false);
  passer(41);
  await sync(UN, b);
  expect(requestUnanswered(b)).toBe(true);
});
