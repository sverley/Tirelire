// @vitest-environment jsdom
/** Harnais d'audit de #578, composé d'un test du codeur · point 12, à l'écran Opérations, sans navigateur : la liste des paires évidentes, une case chacune, un seul geste. Données inventées (D84). */
import { expect, it } from 'vitest';
import { allerA, app, attendre, cliquer, ouvrirLApplication, presser, projet, rendu, t, tous, toutesLesOperations } from './ecran';

const poser = (id: string, date: string, label: string, amount: number) =>
  app.store.upsert('operations', { id, accountId: 'acc-principal', origin: 'imported', date, label, normalizedLabel: label.toUpperCase(), amount, state: 'untreated' } as never);
const liste = () => document.querySelector('[data-paires-evidentes]');
const reprise = (id: string) => projet().operations.find((o) => o.id === id)!.resumedOperationId;

it('[niveau 2] #578 · 12. deux paires évidentes : cochées d’avance ; la décochée reste proposée, sans être dite distincte', async () => {
  await ouvrirLApplication();
  expect(await cliquer('Charger l\'exemple')).toBe(true);
  await attendre(() => app.ledger.accounts.some((a) => a.name === 'Livret A'), 'l’exemple');
  poser('op-a', '2026-09-02', 'Epicerie Exemple', -5420);
  poser('op-b', '2026-09-04', 'CB EPICERIE EXEMPLE', -5420);
  app.reload();
  await allerA('Opérations');
  await toutesLesOperations();
  await rendu();
  expect(liste()).toBeNull();
  poser('op-c', '2026-09-08', 'Librairie Exemple', -1830);
  poser('op-d', '2026-09-09', 'CB LIBRAIRIE EXEMPLE', -1830);
  app.reload();
  await rendu();
  expect(t(liste())).toMatch(/Epicerie Exemple.*CB EPICERIE EXEMPLE.*54,20/);
  const cases = () => tous('[data-paires-evidentes] input') as HTMLInputElement[];
  expect(cases().map((c) => c.checked)).toEqual([true, true]);
  const i = tous('[data-paires-evidentes] .row').findIndex((r) => t(r).includes('Librairie'));
  await presser(cases()[i]!);
  await rendu();
  expect(cases()[i]!.checked).toBe(false);
  await presser(document.querySelector('.accepter-evidentes')!);
  await rendu();
  expect([reprise('op-a'), reprise('op-b')]).toEqual(['op-b', undefined]);
  expect([reprise('op-c'), reprise('op-d')]).toEqual([undefined, undefined]);
  expect(projet().distinctPairs).toEqual([]);
  expect(liste()).toBeNull();
  expect(tous('main .proposition-meme')).toHaveLength(2);
});
