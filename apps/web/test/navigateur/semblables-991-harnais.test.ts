/**
 * Harnais d'audit de #991, point 8 — à 375 px, sur l'exemple : la proposition des semblables d'une opération, case cochée, puis celle de
 * l'automatisme seul. Rien ne défile en largeur, aucun libellé ne recouvre son montant, et les cibles font au moins 44 px (C9, D55).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BrowserContext, Page } from 'puppeteer-core';
import { allerÀ, navigateur, ouvrirLeSite, type Site } from '../harnais.js';

const pause = (ms: number) => new Promise((fin) => setTimeout(fin, ms));

const mesurer = (page: Page) =>
  page.evaluate(() => {
    const boite = (e: Element) => e.getBoundingClientRect();
    const cibles = [...document.querySelectorAll('main .semblables label.cocher, main .semblables label.check, main .semblables button')];
    const recouverts = [...document.querySelectorAll('main .semblables .row')].filter((r) => {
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

describe.skipIf(!navigateur)('#991 · la proposition des semblables à 375 px', () => {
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

  /** Choisir la première catégorie dans le panneau de l'opération ouverte. */
  const classer = async () => {
    await page.waitForSelector('main .panneau-selection form.edit');
    await page.evaluate(() => {
      const s = [...document.querySelectorAll('main form.edit label.f')].find((l) => l.textContent?.trim().startsWith('Catégorie'))!.querySelector('select')!;
      s.value = [...s.options].find((o) => o.value)!.value;
      s.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.waitForSelector('main .semblables');
  };

  it('[niveau 3] point 8 — la proposition, case cochée, puis l’automatisme seul', async () => {
    await page.click('main .ligne-groupe');
    await pause(400); // Le groupe ouvert amène ses lignes hors du panneau (#1025).
    await page.click('main [data-operation].du-groupe > button.label');
    await classer();
    await page.click('main .semblables .membre label.cocher');
    await page.click('main .semblables label.check');
    await page.waitForSelector('main .semblables .autres-classees');
    await pause(400);
    const m = await mesurer(page);
    expect(m).toMatchObject({ deborde: 0, recouverts: 0, petites: [] });
    expect(m.cibles).toBe(4);

    await page.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>('main [data-operation] > button.label')].find((b) => b.querySelector('strong')?.textContent === 'CARTE RESTAURANT EN FAMILLE')!.click());
    await page.waitForFunction(() => !document.querySelector('main .semblables'));
    await classer();
    await pause(400);
    const seul = await mesurer(page);
    expect(seul).toMatchObject({ deborde: 0, recouverts: 0, petites: [], cibles: 1 });
  });
});
