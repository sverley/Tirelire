/**
 * #994 — la place de la ligne des signaux et du panneau, points 4, 9 et 10, sur le site construit, à 320 et 375 px,
 * avec l'exemple lu loin après sa dernière opération.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'puppeteer-core';
import { allerÀ, navigateur, ouvrirLExemple, ouvrirLeSite, type Site } from '../harnais';

describe.skipIf(!navigateur)('#994, la ligne des signaux et le panneau', () => {
  let site: Site;
  beforeAll(async () => {
    site = await ouvrirLeSite();
  });
  afterAll(async () => {
    await site?.fermer();
  });

  const mesurer = (page: Page) =>
    page.evaluate(() => {
      const r = (s: string) => document.querySelector(s)?.getBoundingClientRect().toJSON() as DOMRect | undefined;
      const ligne = r('main .signaux-ligne');
      const titres = document.querySelectorAll('main .signaux-ligne, main dialog button');
      return {
        hauteur: document.documentElement.scrollHeight,
        debordeEnLargeur: document.documentElement.scrollWidth > innerWidth,
        ligne: ligne && { h: ligne.height, haut: ligne.top },
        suivant: document.querySelector('main .signaux-ligne ~ :not(dialog)')!.getBoundingClientRect().top - (ligne?.top ?? 0),
        panneau: r('main dialog'),
        fermer: r('main .signaux-tete button'),
        petites: [...titres].map((e) => e.getBoundingClientRect()).filter((b) => b.width < 44 || b.height < 44).length,
        corps: (() => {
          const c = document.querySelector('main .signaux-corps');
          return c && { defile: c.scrollHeight > c.clientHeight };
        })(),
      };
    });

  for (const largeur of [320, 375]) {
    it(`[niveau 4] 4, 9, 10 : à ${largeur} px`, async () => {
      const page = await ouvrirLExemple(site, largeur, 420);
      await allerÀ(page, 'Plan');
      await page.$eval('.topbar input[type="date"]', (e) => {
        const champ = e as HTMLInputElement;
        champ.value = '2028-01-15';
        champ.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await page.waitForSelector('main .signaux-ligne');
      const ferme = await mesurer(page);
      if (largeur === 375) {
        expect(ferme.ligne!.h).toBeLessThanOrEqual(56);
        expect(ferme.suivant).toBeLessThanOrEqual(64);
      }
      await page.click('main .signaux-ligne');
      await page.waitForSelector('main dialog .signal-titre');
      await page.$$eval('main dialog .signal-titre', (b) => b.forEach((x) => (x as HTMLButtonElement).click()));
      const ouvert = await mesurer(page);
      expect(ouvert.hauteur).toBe(ferme.hauteur);
      expect(ouvert.ligne).toEqual(ferme.ligne);
      expect(ouvert.suivant).toBe(ferme.suivant);
      expect(ouvert.debordeEnLargeur).toBe(false);
      expect(ouvert.petites).toBe(0);
      expect(ouvert.panneau!.left).toBeGreaterThanOrEqual(0);
      expect(ouvert.panneau!.right).toBeLessThanOrEqual(largeur);
      expect(ouvert.panneau!.bottom).toBeLessThanOrEqual(420);
      expect(ouvert.corps!.defile).toBe(true);
      expect(ouvert.fermer!.top).toBeGreaterThanOrEqual(0);
      await page.screenshot({ path: `/tmp/994-${largeur}.png` });
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('main dialog') && document.activeElement?.classList.contains('signaux-ligne'));
      await page.screenshot({ path: `/tmp/994-${largeur}-ferme.png` });
      await page.close();
    });
  }
});
