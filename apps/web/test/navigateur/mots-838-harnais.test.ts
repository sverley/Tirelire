/**
 * Harnais d'audit de #838, point 5 (« Navigateur : »), niveau 3 : à 375 px, la carte Recherche laisse voir la
 * liste. Test du codeur, retenu et complété. Exemple de l'application.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { allerÀ, navigateur, ouvrirLExemple, ouvrirLeSite, type Site } from '../harnais.js';

describe.skipIf(!navigateur)('[niveau 3] #838, point 5', () => {
  let site: Site;
  beforeAll(async () => {
    site = await ouvrirLeSite();
  }, 120_000);
  afterAll(() => site?.fermer());

  it('[niveau 3] la carte Recherche mesure au plus 400 px à l’arrivée sur Opérations', async () => {
    const page = await ouvrirLExemple(site, 375, 812);
    await allerÀ(page, 'Opérations');
    await page.waitForSelector('#autres-criteres');
    const haut = await page.evaluate(() => document.querySelector('#autres-criteres')!.closest('.card')!.getBoundingClientRect().height);
    expect(haut).toBeLessThanOrEqual(400);
    // Restent sous la main : le libellé, le filtre d'affichage et la période.
    for (const nom of ['input[placeholder="SUPERMARCHE"]', '.card select.btn', '.card label.btn input[type=checkbox]']) expect(await page.$eval(nom, (e) => (e as HTMLElement).getClientRects().length > 0), nom).toBe(true);
    await page.close();
  }, 60_000);
});
