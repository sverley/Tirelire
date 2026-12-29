/**
 * Test du codeur de #992 dans le navigateur, sur le point 10 de sa ligne « Navigateur : » : à 375 px, sur
 * l'exemple, la proposition au panneau d'un groupe, puis à celui d'une opération (C9, D55).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'puppeteer-core';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site } from '../harnais.js';

const pause = () => new Promise((r) => setTimeout(r, 300));

describe.skipIf(!navigateur)('[niveau 4] #992 · la catégorie proposée à 375 px', () => {
  let site: Site;
  let page: Page;
  beforeAll(async () => {
    site = await ouvrirLeSite();
    page = await nouvellePage(site);
    await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
    await page.goto(site.url, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => !document.body.textContent?.includes('Ouverture de la base'));
    expect(await cliquer(page, 'Charger l\'exemple')).toBe(true);
    await page.waitForFunction(() => [...document.querySelectorAll('h2')].some((h) => h.textContent === 'Tirelires'));
    await allerÀ(page, 'Opérations');
    await page.waitForSelector('main .ligne-groupe');
  }, 120_000);
  afterAll(async () => {
    await page?.close();
    await site?.fermer();
  });

  const mesurer = async () => {
    await pause();
    return page.evaluate(() => {
      const zone = document.querySelector('main [data-categorie-proposee]')!;
      const cadre = zone.closest('form')!.getBoundingClientRect();
      const texte = document.createRange();
      texte.selectNodeContents(zone);
      const b = texte.getBoundingClientRect();
      const bouton = zone.querySelector('button')?.getBoundingClientRect();
      return { deborde: document.documentElement.scrollWidth - document.documentElement.clientWidth, tient: b.left >= cadre.left && b.right <= cadre.right, texte: zone.textContent, bouton: bouton && Math.min(bouton.height, bouton.width) };
    });
  };

  it('rien ne défile en largeur, la phrase tient dans le panneau, le bouton fait 44 px', async () => {
    await page.click('main .ligne-groupe');
    const groupe = await mesurer();
    expect(groupe).toMatchObject({ deborde: 0, tient: true });
    expect(groupe.texte).toContain('Proposée : « Santé »');
    await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('main [data-operation] > button.label')].find((b) => b.textContent!.includes('CARTE RESTAURANT EN FAMILLE'))!.click());
    const operation = await mesurer();
    expect(operation).toMatchObject({ deborde: 0, tient: true });
    expect(operation.texte).toContain('D’après 4 opérations semblables');
    expect(operation.bouton).toBeGreaterThanOrEqual(44);
  });
});
