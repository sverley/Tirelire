/** #838, point 5 (« Navigateur : ») — à 375 px, la carte Recherche laisse voir la liste. Exemple de l'application. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { allerÀ, navigateur, ouvrirLExemple, ouvrirLeSite, type Site } from '../harnais.js';

describe.skipIf(!navigateur)('[niveau 4] #838, point 5', () => {
  let site: Site;
  beforeAll(async () => {
    site = await ouvrirLeSite();
  }, 120_000);
  afterAll(() => site?.fermer());

  it('[niveau 4] la carte Recherche mesure au plus 400 px à l’arrivée sur Opérations', async () => {
    const page = await ouvrirLExemple(site, 375, 812);
    await allerÀ(page, 'Opérations');
    await page.waitForSelector('#autres-criteres');
    const haut = await page.evaluate(() => document.querySelector('#autres-criteres')!.closest('.card')!.getBoundingClientRect().height);
    expect(haut).toBeLessThanOrEqual(400);
    await page.close();
  }, 60_000);
});
