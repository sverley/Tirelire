/**
 * Harnais d'audit de #1072, troisième fichier (les tests navigateur ont leur dossier) : points 3, 4 et 9 : ce qu'un gestionnaire de mots de passe voit du code neuf, ce que la frappe et le collage
 * y font, et la mise en page. Le reste est dans `../code-gestionnaire-1072-harnais.test.ts` et `-ecran-harnais`. Données inventées (D84).
 */
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { navigateur, ouvrirLeSite, type Site } from '../harnais';

describe.skipIf(!navigateur)('[niveau 1] #1072 · le code du gestionnaire, dans le navigateur', () => {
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

  const titre = (p: Page, h: string) => p.waitForFunction((x) => [...document.querySelectorAll('main h1, main h3')].some((e) => e.textContent === x), { timeout: 15_000 }, h);
  const presser = async (p: Page, nom: string) => {
    await p.waitForFunction((l) => [...document.querySelectorAll<HTMLButtonElement>('main button')].some((b) => b.textContent?.trim() === l && !b.disabled), { timeout: 15_000 }, nom);
    await (await p.$(`xpath/.//main//button[normalize-space()="${nom}"]`))!.click();
  };
  /** Une page sur le premier écran, et un appareil dont les passkeys n'ont pas de secret. */
  async function ouvrir(largeur: number): Promise<Page> {
    const p = await (await chrome.createBrowserContext()).newPage();
    await p.setViewport({ width: largeur, height: largeur === 1280 ? 900 : 812 });
    const cdp = await p.createCDPSession();
    await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: false, automaticPresenceSimulation: true } });
    await p.goto(site.url, { waitUntil: 'load' });
    await titre(p, 'Protégez Tirelire sur cet appareil');
    return p;
  }
  async function verifier(p: Page, nom: string, largeur: number): Promise<void> {
    const r = await p.evaluate(() => ({
      deborde: document.documentElement.scrollWidth > innerWidth,
      petits: [...document.querySelectorAll<HTMLElement>('main button, main input')].filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.textContent || e.getAttribute('name')),
      bas: Math.round(document.querySelector('main button.primary')!.getBoundingClientRect().bottom),
    }));
    expect({ deborde: r.deborde, petits: r.petits }, nom).toEqual({ deborde: false, petits: [] });
    if (largeur === 375) expect(r.bas, `${nom} : le bouton primaire`).toBeLessThanOrEqual(812);
  }
  const champs = (p: Page) =>
    p.$$eval('main form input', (l) =>
      l.map((e) => {
        const { width, height } = e.getBoundingClientRect();
        let opacite = 1;
        for (let x: Element | null = e; x; x = x.parentElement) opacite *= Number(getComputedStyle(x).opacity);
        return { nom: e.name, vu: width >= 100 && height >= 44 && opacite === 1 && e.checkVisibility(), modifiable: !e.readOnly && !e.disabled, valeur: e.value };
      }),
    );

  for (const largeur of [320, 375, 1280]) {
    it(`3, 9 · à ${largeur} px : le choix, la passkey sans secret, le code et ses deux champs`, async () => {
      const p = await ouvrir(largeur);
      await verifier(p, 'choix', largeur);
      await presser(p, 'Créer ma passkey');
      await p.waitForSelector('main .nom');
      await verifier(p, 'sans-secret', largeur);
      await presser(p, 'Essayer une autre passkey');
      await presser(p, 'Protéger par un code seul');
      await titre(p, 'Gardez votre code de secours');
      await verifier(p, 'code', largeur);
      await presser(p, 'Copier le code');
      await p.waitForSelector('main [role="status"]');
      await verifier(p, 'code-copie', largeur);
      const code = await p.$eval('main .code', (e) => e.textContent!.trim());
      const vus = await champs(p);
      expect(vus).toEqual([
        { nom: 'username', vu: true, modifiable: true, valeur: expect.stringMatching(/^Tirelire · /) },
        { nom: 'password', vu: true, modifiable: true, valeur: code },
      ]);
      await p.browserContext().close();
    });
  }

  it('[niveau 0] 4 · frappe, coupe, collage et composition n’y changent rien ; Entrée valide, et ce code ouvre', async () => {
    const p = await ouvrir(375);
    await presser(p, 'Protéger par un code seul');
    await titre(p, 'Gardez votre code de secours');
    const avant = await champs(p);
    const cdp = await p.createCDPSession();
    for (const nom of ['username', 'password']) {
      await p.click(`main input[name="${nom}"]`, { count: 3 });
      await p.keyboard.type('abc');
      await p.keyboard.press('Backspace');
      for (const commande of ['cut', 'paste', 'selectAll', 'delete']) await p.evaluate((c) => document.execCommand(c), commande);
      await cdp.send('Input.insertText', { text: 'collé' });
      await cdp.send('Input.imeSetComposition', { text: 'composé', selectionStart: 7, selectionEnd: 7 });
      await cdp.send('Input.insertText', { text: 'composé' });
      expect(await champs(p), nom).toEqual(avant);
    }
    await p.keyboard.press('Enter');
    await p.waitForSelector('.tabbar', { timeout: 15_000 });
    expect(new URL(p.url()).search).toBe('');
    await p.reload({ waitUntil: 'load' });
    await titre(p, 'Tirelire est verrouillé');
    await p.type('main input[autocomplete="current-password"]', avant[1]!.valeur);
    await p.keyboard.press('Enter');
    await p.waitForSelector('.tabbar', { timeout: 15_000 });
    await p.browserContext().close();
  });
});
