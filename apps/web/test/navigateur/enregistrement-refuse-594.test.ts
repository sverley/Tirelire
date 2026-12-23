/**
 * #594 — ce qui n'existe que dans un navigateur, sur le site construit : un stockage réellement plein (point 9),
 * la confirmation de fermeture (point 5), et la mise en page du message à 375 px (point 2). Le reste est dans
 * `../enregistrement-refuse-594.test.ts`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CDPSession, Page } from 'puppeteer-core';
import initSqlJs from 'sql.js';
import { LedgerStore } from '@tirelire/core';
import { navigateur, nouvellePage, ouvrirLeSite, type Site } from '../harnais.js';

const MESSAGE = '.refus-enregistrement';
const BANQUE = 'main .principal input[placeholder^="Banque"]';
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

let site: Site;

/**
 * Le stockage de l'origine est plein : son quota tombe à presque rien ; `null` rend la place. Chromium retient un
 * moment la place qu'il a constatée sous une base ouverte : le quota se réduit donc avant d'ouvrir l'application.
 */
async function quota(cdp: CDPSession, octets: number | null): Promise<void> {
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(site.url).origin, ...(octets === null ? {} : { quotaSize: octets }) });
}
const ouverte = (p: Page) => p.waitForFunction(() => !!document.querySelector('.tabbar') && !document.body.textContent?.includes('Ouverture de la base'));

/** L'écran Comptes, atteint par de vrais clics : sans geste, Chromium ne demande aucune confirmation. */
async function comptes(p: Page): Promise<void> {
  await p.click('.tabbar button[aria-label="Plus"]');
  await p.evaluate(() => [...document.querySelectorAll<HTMLElement>('main button, main a')].find((x) => x.textContent?.trim().startsWith('Comptes'))!.click());
  await p.waitForSelector(BANQUE);
}
async function saisirLaBanque(p: Page, valeur: string): Promise<void> {
  await p.click(BANQUE, { count: 3 });
  await p.type(BANQUE, valeur);
  await p.keyboard.press('Tab');
}

describe.skipIf(!navigateur)('[niveau 4] #594 · un stockage réellement plein', () => {
  beforeAll(async () => {
    site = await ouvrirLeSite();
  }, 120_000);
  afterAll(async () => {
    await site?.fermer();
  });

  it('9, 5. le message, la copie qui contient la modification, la confirmation ; la place rendue, tout s’enregistre et rien n’est plus demandé', async () => {
    const p = await nouvellePage(site);
    const dialogues: string[] = [];
    p.on('dialog', (d) => {
      dialogues.push(d.type());
      void d.dismiss();
    });
    const cdp = await p.createCDPSession();
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-594-'));
    await quota(cdp, 1);
    await p.goto(site.url, { waitUntil: 'load' });
    await ouverte(p);
    const contexte = (await cdp.send('Target.getTargetInfo')).targetInfo.browserContextId;
    const navigation = await site.chrome.target().createCDPSession();
    await navigation.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dossier, ...(contexte ? { browserContextId: contexte } : {}) });
    await comptes(p);

    const debut = Date.now();
    await saisirLaBanque(p, 'Banque Pleine');
    await p.waitForSelector(MESSAGE, { timeout: 4000 });
    expect(Date.now() - debut).toBeLessThan(4000);

    await p.click(`${MESSAGE} button`);
    for (let i = 0; i < 100 && !readdirSync(dossier).some((f) => f.endsWith('.sqlite')); i++) await pause(50);
    const nom = readdirSync(dossier).find((f) => f.endsWith('.sqlite'))!;
    const copie = await LedgerStore.create({ sqlJs: await initSqlJs(), bytes: new Uint8Array(readFileSync(join(dossier, nom))) });
    expect(copie.load().accounts.map((c) => c.bank)).toContain('Banque Pleine');
    expect(await p.$(MESSAGE)).not.toBeNull();

    // Recharger demande confirmation ; refusée, la page reste, et la modification avec elle.
    void p.evaluate(() => location.reload()).catch(() => undefined);
    for (let i = 0; i < 60 && !dialogues.length; i++) await pause(50);
    expect(dialogues).toEqual(['beforeunload']);
    expect(await p.$eval(BANQUE, (i) => (i as HTMLInputElement).value)).toBe('Banque Pleine');

    await quota(cdp, null);
    await p.waitForFunction((s) => !document.querySelector(s), { timeout: 60_000 }, MESSAGE);
    await p.reload({ waitUntil: 'load' });
    await ouverte(p);
    expect(dialogues).toHaveLength(1);
    await comptes(p);
    expect(await p.$eval(BANQUE, (i) => (i as HTMLInputElement).value)).toBe('Banque Pleine');
    await p.close();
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
