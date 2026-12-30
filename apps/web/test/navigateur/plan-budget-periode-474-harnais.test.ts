/**
 * Harnais d'audit de #474, dans le navigateur, repris du codeur — point 8 : sur un téléphone, à 320 et 375 px, l'exemple lu à sa
 * date, le Plan de la période en cours et celui d'une période à venir, « Le budget, période par période » déplié
 * sur une période : pas de défilement en largeur, aucun libellé sur son montant (D54), des cibles de 44 px et un
 * texte de 12 px au contraste de 4,5:1 (D55).
 * Niveau 1 (D83) : C9.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { allerÀ, navigateur, ouvrirLExemple, ouvrirLeSite, type Site } from '../harnais.js';
import { mesurer, mesurerLeTexte, mesurerLesCibles } from './mesures.js';

const pause = (ms = 200) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!navigateur)('[niveau 1] #474 · 8 — le Plan sur un téléphone', () => {
  let site: Site;
  beforeAll(async () => {
    site = await ouvrirLeSite();
  });
  afterAll(async () => {
    await site?.fermer();
  });

  it.each([320, 375])('[niveau 1] à %i px, la période en cours puis une période à venir, un détail déplié', async (largeur) => {
    const page = await ouvrirLExemple(site, largeur);
    await allerÀ(page, 'Plan');
    // La liste des périodes est repliée sous son chiffre (#1029) : l'ouvrir, à chaque période regardée.
    const ouvrirLesPeriodes = () => page.evaluate(() => (document.querySelector('main [data-periode]')!.closest('details') as HTMLDetailsElement).open = true);
    await ouvrirLesPeriodes();
    await page.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>('main [data-periode] button')].find((b) => b.textContent?.startsWith('Détail'))!.click());
    await pause();
    for (const quoi of ['en cours', 'à venir']) {
      if (quoi === 'à venir') {
        await page.evaluate(() => {
          const b = [...document.querySelectorAll<HTMLButtonElement>('main button')].filter((x) => /^\S+ \d{4}$/.test(x.textContent!.trim()));
          b[b.findIndex((x) => x.classList.contains('primary')) + 1]!.click();
        });
        await pause();
        await ouvrirLesPeriodes();
        await page.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>('main [data-periode] button')].find((b) => b.textContent?.startsWith('Détail'))!.click());
        await pause();
      }
      const texte = await page.evaluate(() => document.querySelector('main')!.textContent!.replace(/\s+/g, ' '));
      expect(texte).toContain('ce que votre budget prévoit pour elle.');
      expect(await page.evaluate(() => document.querySelectorAll('main [data-periode] .orders .row').length)).toBeGreaterThan(0);
      const m = await page.evaluate(mesurer);
      expect(m.clientWidth).toBe(largeur);
      expect(m.scrollWidth, `défile en largeur (${quoi})`).toBeLessThanOrEqual(largeur);
      expect(m.chevauchements, quoi).toEqual([]);
      expect((await page.evaluate(mesurerLesCibles, 44, 12)).tropPetites, quoi).toEqual([]);
      expect(await page.evaluate(mesurerLeTexte, 12, 4.5), quoi).toEqual({ tropPetits: [], tropPâles: [] });
      if (process.env['CAPTURES_474']) await page.screenshot({ path: `${process.env['CAPTURES_474']}/${largeur}-${quoi.replace(/\W/g, '')}.png`, fullPage: true });
    }
    await page.close();
  });
});
