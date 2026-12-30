// @vitest-environment jsdom
/** #1028 — l'en-tête du rapport à l'écran : les deux nombres dits à part, et les boutons en deux listes. */
import { beforeEach, describe, expect, it } from 'vitest';
import { exampleLedger, JOUR_DE_L_EXEMPLE, REPORT_PATTERNS, readReport, type ReportPattern } from '@tirelire/core';
import { allerA, app, ouvrirLApplication, presser, rendu, t, tous } from './ecran';

window.scrollTo = (() => {}) as typeof window.scrollTo;
window.scrollBy = (() => {}) as typeof window.scrollBy;

const h1 = () => t(document.querySelector('main h1'));
const listes = () => tous('main [data-points]').map((ul) => [ul.dataset['points'], t(document.getElementById(ul.getAttribute('aria-labelledby')!)), tous('button', ul).length]);

async function ouvrir(blocks: ReportPattern['blocks']) {
  await app.replaceWith(exampleLedger());
  app.asOf = JOUR_DE_L_EXEMPLE;
  await rendu();
  const { patrons } = await import('../src/lib/rapport/patrons.svelte');
  patrons.miens = [{ id: 'a', name: 'Essai', description: 'Essai.', blocks }];
  patrons.livres = REPORT_PATTERNS.slice(0, 1);
  await allerA('Bilan');
  await presser(tous('[data-bilan-affiche]')[0]!);
  await presser(tous('[data-patron="a"]')[0]!);
  return readReport(app.ledger, patrons.miens[0]!, JOUR_DE_L_EXEMPLE).headline;
}

beforeEach(async () => {
  localStorage.clear();
  await ouvrirLApplication();
});

const AJUSTER = { block: 'adjustments' };
const FAIRE = { block: 'standingTransfers' };

describe('[niveau 4] #1028 · l’en-tête', () => {
  it('les deux : le titre les sépare, « À faire » avant « À ajuster » (points 4 et 5)', async () => {
    const e = await ouvrir([AJUSTER, FAIRE]);
    expect(h1()).toBe(`${e.toDo} points à faire, ${e.toAdjust} à ajuster`);
    expect(listes()).toEqual([['toDo', 'À faire', 1], ['toAdjust', 'À ajuster', 1]]);
    expect(tous('main h2').map(t)).toEqual(['À ajuster', 'À faire']);
  });
  it('des points à ajuster seulement : une seule liste, nommée', async () => {
    const e = await ouvrir([AJUSTER]);
    expect(h1()).toBe(`${e.toAdjust} points à ajuster`);
    expect(listes()).toEqual([['toAdjust', 'À ajuster', 1]]);
  });
  it('des points à faire seulement : le titre d’avant', async () => {
    const e = await ouvrir([FAIRE]);
    expect(h1()).toBe(`${e.toDo} point${e.toDo > 1 ? 's' : ''} à faire`);
    expect(listes()).toEqual([['toDo', 'À faire', 1]]);
  });
});
