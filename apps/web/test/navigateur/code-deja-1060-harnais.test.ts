/**
 * Harnais d'audit de #1060, troisième fichier, hors registre (les tests navigateur ont leur dossier) : point 9 : le choix à deux boutons et la saisie, dans le navigateur, à la largeur d'un téléphone et d'un ordinateur.
 * Données inventées (D84).
 */
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { navigateur, ouvrirLeSite, type Site } from '../harnais';

describe.skipIf(!navigateur)('[niveau 3] #1060 · donner son code, dans le navigateur', () => {
  let site: Site;
  let chrome: Browser;
  beforeAll(async () => {
    site = await ouvrirLeSite();
    chrome = await puppeteer.launch({ executablePath: navigateur!, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  }, 120_000);
  afterAll(async () => {
    await chrome?.close();
    await site?.fermer();
  });

  const titre = (p: Page, h1: string) => p.waitForFunction((h) => document.querySelector('main h1')?.textContent === h, { timeout: 15_000 }, h1);
  const verifier = async (p: Page) =>
    expect(
      await p.evaluate(() => ({
        deborde: document.documentElement.scrollWidth > innerWidth,
        petits: [...document.querySelectorAll<HTMLElement>('main button')].filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.textContent),
      })),
    ).toEqual({ deborde: false, petits: [] });
  const focaliser = (p: Page, nom: string) => p.evaluate((n) => [...document.querySelectorAll<HTMLButtonElement>('main button')].find((b) => b.textContent === n)!.focus(), nom);

  for (const largeur of [320, 375, 1280]) {
    it(`9 · à ${largeur} px : ni défilement horizontal ni bouton trop bas ; la saisie se fait au clavier seul`, async () => {
      const contexte = await chrome.createBrowserContext();
      const p = await contexte.newPage();
      await p.setViewport({ width: largeur, height: 800 });
      await p.evaluateOnNewDocument(() => void delete (window as { PublicKeyCredential?: unknown }).PublicKeyCredential);
      await p.goto(site.url, { waitUntil: 'load' });
      await titre(p, 'Protégez Tirelire sur cet appareil');
      await verifier(p);
      await focaliser(p, 'J’ai déjà un code de secours');
      await p.keyboard.press('Enter');
      await titre(p, 'Donnez votre code de secours');
      await verifier(p);
      await p.focus('main input[autocomplete="current-password"]');
      await p.keyboard.type('pas un code');
      await p.keyboard.press('Enter');
      await p.waitForSelector('main [role="alert"]');
      await verifier(p);
      await p.click('main input[autocomplete="current-password"]', { count: 3 });
      await p.keyboard.type('ABCD-EFGH-JKMN-PQRS-TUVW-XYZ2-3456');
      await p.keyboard.press('Enter');
      await p.waitForSelector('.tabbar', { timeout: 15_000 });
      await contexte.close();
    });
  }
});
