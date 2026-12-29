/**
 * Mesures de la ligne d'opération courte (#993), points 4, 5 et 6 du « Fait quand », sur l'exemple, dans un navigateur.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'puppeteer-core';
import { allerÀ, navigateur, ouvrirLExemple, ouvrirLeSite, type Site } from '../harnais.js';

const LOYER = 'VIR LOYER DU LOCATAIRE';
const RESTO = 'CARTE RESTAURANT EN FAMILLE';
const EPICERIE = 'CARTE EPICERIE DU QUARTIER';
const pause = () => new Promise((r) => setTimeout(r, 200));

const hauteurs = (page: Page) =>
  page.evaluate(
    (noms: string[]) =>
      noms.map((n) => {
        const r = [...document.querySelectorAll('main [data-operation]')].find((x) => x.querySelector('button.label strong')?.textContent === n)!;
        return Math.round(r.getBoundingClientRect().height);
      }),
    [LOYER, RESTO, EPICERIE],
  );
const cocher = async (page: Page, nom: string) => {
  await page.evaluate((n: string) => (document.querySelector(`label.cocher[aria-label="Sélectionner l’opération ${n}"] input`) as HTMLInputElement).click(), nom);
  await pause();
};

describe.skipIf(!navigateur)('[niveau 4] #993 · ligne d’opération courte', () => {
  let site: Site;
  beforeAll(async () => {
    site = await ouvrirLeSite();
  }, 120_000);
  afterAll(async () => {
    await site?.fermer();
  });

  for (const [largeur, courte, proposee] of [[375, 100, 180], [320, 120, 200], [1280, 72, 110]] as const) {
    it(`points 4 et 5 · hauteurs à ${largeur} px`, async () => {
      const page = await ouvrirLExemple(site, largeur, 900);
      await allerÀ(page, 'Opérations');
      const [loyer, resto, epicerie] = await hauteurs(page);
      await page.evaluate(() => window.scrollTo(0, 0));
      expect(resto).toBeLessThanOrEqual(courte);
      expect(epicerie).toBeLessThanOrEqual(courte);
      expect(loyer).toBeLessThanOrEqual(proposee);
      await cocher(page, RESTO);
      const seule = await hauteurs(page);
      if (largeur === 375) expect(seule[1]).toBeLessThanOrEqual(160);
      expect([seule[0], seule[2]]).toEqual([loyer, epicerie]);
      await cocher(page, EPICERIE);
      expect(await hauteurs(page)).toEqual([loyer, resto, epicerie]);
      const large = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
      expect(large).toBe(true);
      // Point 5 : un long libellé inventé ne rallonge pas la ligne (mesuré sur une ligne sans proposition, au libellé remplacé).
      const long = await page.evaluate((n: string) => {
        const r = [...document.querySelectorAll('main [data-operation]')].find((x) => x.querySelector('button.label strong')?.textContent === n)!;
        const s = r.querySelector('strong')!;
        s.textContent = 'PRLV SEPA ASSOCIATION '.repeat(6).slice(0, 120);
        return { ligne: r.getBoundingClientRect().height, libelle: s.getBoundingClientRect().height, interligne: parseFloat(getComputedStyle(s).lineHeight) };
      }, EPICERIE);
      if (largeur === 375) expect(long.ligne).toBeLessThanOrEqual(120);
      expect(long.libelle).toBeLessThanOrEqual(2 * long.interligne + 1);
      await page.close();
    }, 60_000);
  }

  it('point 6 · le premier écran à 1 280 × 720', async () => {
    const page = await ouvrirLExemple(site, 1280, 720);
    await allerÀ(page, 'Opérations');
    await page.evaluate(() => window.scrollTo(0, 0));
    await pause();
    const r = await page.evaluate((loyer: string) => {
      const barre = document.querySelector('.tabbar')!.getBoundingClientRect().top;
      const groupe = document.querySelector('main [data-groupe]')!.getBoundingClientRect().bottom;
      const ligne = [...document.querySelectorAll('main [data-operation]')].find((x) => x.querySelector('button.label strong')?.textContent === loyer)!.getBoundingClientRect().bottom;
      return { barre, groupe, ligne };
    }, LOYER);
    expect(r.groupe).toBeLessThanOrEqual(r.barre);
    expect(r.ligne).toBeLessThanOrEqual(r.barre);
    await page.close();
  }, 60_000);
});
