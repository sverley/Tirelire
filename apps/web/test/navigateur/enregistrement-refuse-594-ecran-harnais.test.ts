/**
 * Harnais d'audit de #594, hors registre — tests du codeur, retenus : la mise en page du message à 375 px (point 2),
 * sur le site construit, le stockage plein. Une mesure à l'écran n'existe que dans un navigateur (D55).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CDPSession, Page } from 'puppeteer-core';
import { navigateur, nouvellePage, ouvrirLeSite, type Site } from '../harnais.js';

const MESSAGE = '.refus-enregistrement';
const BANQUE = 'main .principal input[placeholder^="Banque"]';
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

let site: Site;

/**
 * Le stockage de l'origine est plein : son quota tombe à presque rien. Chromium retient un
 * moment la place qu'il a constatée sous une base ouverte : le quota se réduit donc avant d'ouvrir l'application.
 */
async function quota(cdp: CDPSession, octets: number): Promise<void> {
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(site.url).origin, quotaSize: octets });
}
const ouverte = (p: Page) => p.waitForFunction(() => !!document.querySelector('.tabbar') && !document.body.textContent?.includes('Ouverture de la base'));

/** L’écran Comptes. */
async function comptes(p: Page): Promise<void> {
  await p.click('.tabbar button[aria-label="Plus"]');
  await p.evaluate(() => [...document.querySelectorAll<HTMLElement>('main button, main a')].find((x) => x.textContent?.trim().startsWith('Comptes'))!.click());
  await p.waitForSelector(BANQUE);
}

describe.skipIf(!navigateur)('[niveau 2] #594 · le message ne recouvre rien', () => {
  beforeAll(async () => {
    site = await ouvrirLeSite();
  }, 120_000);
  afterAll(async () => {
    await site?.fermer();
  });

  it.each([812, 420])('2. à 375 × %i px, le message ne recouvre ni le champ qu’on atteint, ni la barre d’onglets, et se voit au bas de la page', async (hauteur) => {
    const p = await nouvellePage(site, 375, hauteur);
    await quota(await p.createCDPSession(), 1);
    await p.goto(site.url, { waitUntil: 'load' });
    await ouverte(p);
    await p.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent?.includes("Charger l'exemple"))!.click());
    await p.waitForSelector(MESSAGE);
    await p.click('.tabbar button[aria-label="Plus"]');
    await p.evaluate(() => [...document.querySelectorAll<HTMLElement>('main button, main a')].find((x) => x.textContent?.trim().startsWith('Réglages'))!.click());
    await pause(200);
    const r = await p.evaluate((s) => {
      const message = document.querySelector(s)!;
      const barre = document.querySelector('.tabbar')!.getBoundingClientRect();
      const masques: string[] = [];
      const champs = [...document.querySelectorAll<HTMLElement>('main input:not([hidden]), main select')];
      for (const c of [...champs, ...champs.toReversed()]) {
        c.focus();
        const b = c.getBoundingClientRect();
        for (const y of [b.top + 2, b.bottom - 2]) {
          const dessus = document.elementFromPoint(b.left + b.width / 2, y);
          if (dessus !== c) masques.push(`${c.outerHTML.slice(0, 60)} sous ${dessus?.className}`);
        }
      }
      window.scrollTo(0, document.documentElement.scrollHeight);
      const m = message.getBoundingClientRect();
      const bouton = message.querySelector('button')!.getBoundingClientRect();
      return {
        champs: champs.length,
        masques,
        dansLEcran: m.top > 0 && m.bottom <= barre.top + 0.5 && barre.bottom <= innerHeight + 0.5,
        bouton: [bouton.height >= 44, bouton.bottom <= m.bottom],
        largeur: document.documentElement.scrollWidth,
        finDePage: document.querySelector('main')!.getBoundingClientRect().bottom <= m.top + 16,
      };
    }, MESSAGE);
    expect(r.champs).toBeGreaterThan(3);
    expect({ ...r, champs: 0 }).toEqual({ champs: 0, masques: [], dansLEcran: true, bouton: [true, true], largeur: 375, finDePage: true });
    await p.close();
  });

  it('2. le message qui paraît par-dessus le champ où l’on écrit le laisse visible', async () => {
    const p = await nouvellePage(site);
    await quota(await p.createCDPSession(), 1);
    await p.goto(site.url, { waitUntil: 'load' });
    await ouverte(p);
    await comptes(p);
    // Le champ, juste au-dessus des onglets : là où le message va paraître.
    await p.evaluate((s) => {
      const champ = document.querySelector<HTMLElement>(s)!;
      champ.focus({ preventScroll: true });
      const barre = document.querySelector('.tabbar')!.getBoundingClientRect().top;
      document.querySelector('main')!.style.paddingTop = '900px';
      scrollBy(0, champ.getBoundingClientRect().bottom - barre + 4);
    }, BANQUE);
    expect(await p.$(MESSAGE)).toBeNull();
    await p.keyboard.type('Banque');
    await p.evaluate(() => document.activeElement!.dispatchEvent(new Event('change', { bubbles: true })));
    await p.waitForSelector(MESSAGE);
    await pause(300);
    expect(await p.evaluate((s) => document.activeElement!.getBoundingClientRect().bottom <= document.querySelector(s)!.getBoundingClientRect().top, MESSAGE)).toBe(true);
    await p.close();
  });
});
