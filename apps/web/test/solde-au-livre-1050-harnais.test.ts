// @vitest-environment jsdom
/**
 * Harnais d'audit de #1050 (3/3) — à l'écran, sans navigateur : la ligne d'une tirelire dit le solde de son livre, et la
 * liste de son détail dit la libération recalculée, avec sa phrase (points 1 à 3). Fichier inventé (D84).
 */
import { beforeEach, expect, it } from 'vitest';
import { formatCents, shortDate } from '@tirelire/core';
import { JOUR, attendue, cas } from '../../../packages/core/test/solde-au-livre-1050-donnees';
import { allerAuBilan, app, ouvrirLApplication, presser, rendu, t, tous } from './ecran';

window.scrollTo = (() => {}) as typeof window.scrollTo;
const net = (s: string) => s.replace(/[\s\u00a0\u202f]+/g, ' ');

beforeEach(async () => {
  localStorage.clear();
  await ouvrirLApplication();
});

it('[niveau 2] #1050 · « Où j’en suis » : 300 € au 1er mai, la ligne du 30 avril et sa phrase, le manque inchangé', async () => {
  const l = cas({ mode: 'none' });
  attendue(l, '2031-05-20', -400);
  await app.replaceWith(l);
  app.asOf = JOUR as never;
  await rendu();
  await allerAuBilan('Où j’en suis');
  for (const d of tous<HTMLDetailsElement>('main details')) d.open = true;
  await rendu();
  for (const b of tous<HTMLButtonElement>('main button[aria-expanded="false"]').filter((x) => t(x).startsWith('Détail'))) await presser(b);
  const page = net(t(document.querySelector('main')));
  const euros = (n: number) => net(formatCents(n * 100));
  expect(page).toContain(`au ${net(shortDate(JOUR as never))} : ${euros(300)}`);
  expect(page).toContain(`Manque : ${euros(-100)} le ${net(shortDate('2031-05-20' as never))}`);
  expect(page).not.toContain(euros(340));
  expect(page).toContain('Libération recalculée avec ce qui est attendu (avril 2031)30 avr. 2031 · ce que cette période a rendu au non affecté, ou remis à zéro, change avec ce qui en est encore attendu');
});
