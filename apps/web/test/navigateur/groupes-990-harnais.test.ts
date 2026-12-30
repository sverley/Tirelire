/**
 * Harnais d'audit de #990 — niveau 3 : la mise en page à 375 px.
 *
 * #990, point 6 — à 375 px, sur l'exemple : la ligne du groupe fermée, puis le groupe ouvert et le panneau de ses opérations (#1025),
 * catégorie choisie et case cochée. Rien ne défile en largeur, aucun libellé ne recouvre son montant, et les cibles font au moins 44 px (C9, D55).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BrowserContext, Page } from 'puppeteer-core';
import { allerÀ, navigateur, ouvrirLeSite, type Site } from '../harnais.js';

const pause = (ms: number) => new Promise((fin) => setTimeout(fin, ms));

const mesurer = (page: Page) =>
  page.evaluate(() => {
    const boite = (e: Element) => e.getBoundingClientRect();
    const cibles = [...document.querySelectorAll('main .ligne-groupe, main .du-groupe label.cocher, main .plusieurs label.check, main .plusieurs button, main .plusieurs select')];
    const recouverts = [...document.querySelectorAll('main .ligne-groupe, main .plusieurs .row')].filter((r) => {
      const l = r.querySelector('.label');
      const n = r.querySelector('.num');
      return !!l && !!n && boite(l).right > boite(n).left + 0.5;
    });
    return {
      deborde: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      recouverts: recouverts.length,
      petites: cibles.filter((c) => boite(c).height < 43.5 || boite(c).width < 43.5).map((c) => `${c.tagName} ${c.className} ${Math.round(boite(c).width)}×${Math.round(boite(c).height)}`),
      cibles: cibles.length,
    };
  });

describe.skipIf(!navigateur)('#990 · le groupe à 375 px', () => {
  let site: Site;
  let contexte: BrowserContext;
  let page: Page;

  beforeAll(async () => {
    site = await ouvrirLeSite();
    contexte = await site.chrome.createBrowserContext();
    page = await contexte.newPage();
    await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
    await page.goto(site.url, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => !document.body.textContent?.includes('Ouverture de la base'));
    await page.evaluate(() => [...document.querySelectorAll('button')].find((x) => x.textContent?.includes("Charger l'exemple"))?.click());
    await page.waitForFunction(() => [...document.querySelectorAll('h2')].some((h) => h.textContent === 'Tirelires'));
    await allerÀ(page, 'Opérations');
    await page.waitForSelector('main .ligne-groupe');
  });

  afterAll(async () => {
    await contexte?.close();
    await site?.fermer();
  });

  it('[niveau 3] point 6 — la ligne fermée, puis le panneau ouvert, catégorie choisie et case cochée', async () => {
    expect(await mesurer(page)).toMatchObject({ deborde: 0, recouverts: 0, petites: [] });
    await page.click('main .ligne-groupe');
    await page.waitForSelector('main form.plusieurs');
    const valeur = await page.evaluate(() => [...document.querySelectorAll<HTMLOptionElement>('main form.plusieurs option')].find((o) => o.value)!.value);
    await page.select('main form.plusieurs select', valeur);
    await page.click('main form.plusieurs label.check');
    await pause(400);
    const m = await mesurer(page);
    expect(m).toMatchObject({ deborde: 0, recouverts: 0, petites: [] });
    expect(m.cibles).toBeGreaterThanOrEqual(8);
  });
});
