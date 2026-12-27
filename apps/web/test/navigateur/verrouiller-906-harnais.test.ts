/**
 * Harnais d'audit de #906, troisième fichier, dans le navigateur, hors registre — les tests du codeur, retenus (points 5, 9, 14, 19, 21 et 27 du
 * « Fait quand », que l'issue demande dans une vraie page). La page figée puis réveillée, le clavier et le retour, le défilement et la saisie
 * retrouvés, la seconde passkey de l'authentificateur simulé de Chromium, les requêtes, et la mise en page (niveau 3). Le site est celui qui est
 * servi, sans l'entrée commune (`ouvrirParLeCode`) : les écrans sont l'objet de ce fichier. Le reste est dans
 * `../verrouiller-906-harnais.test.ts`. Données inventées (D84).
 */
import puppeteer, { type Browser, type BrowserContext, type CDPSession, type Page } from 'puppeteer-core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { navigateur, ouvrirLeSite, type Site } from '../harnais';

const VERROU = 'Tirelire est verrouillé';
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!navigateur)('[niveau 0] #906 · se verrouiller, dans le navigateur', () => {
  let site: Site;
  let chrome: Browser;
  let contexte: BrowserContext;
  let p: Page;
  let cdp: CDPSession;
  let authenticatorId: string;

  beforeAll(async () => {
    site = await ouvrirLeSite();
    chrome = await puppeteer.launch({ executablePath: navigateur!, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  }, 120_000);
  afterAll(async () => {
    await chrome?.close();
    await site?.fermer();
  });
  beforeEach(async () => void (contexte = await chrome.createBrowserContext()));
  afterEach(async () => await contexte.close());

  const titre = (h1: string) => p.waitForFunction((h) => document.querySelector('main h1')?.textContent === h, { timeout: 15_000 }, h1);
  /** L'application se voit, déverrouillée. */
  const ouverte = () => p.waitForFunction(() => !!document.querySelector<HTMLElement>('.tabbar button')?.offsetParent, { timeout: 15_000 });
  /** Ce que montre la page : le texte rendu, sans ce qui est caché. */
  const vu = () => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  async function presser(libelle: string): Promise<void> {
    const b = await p.waitForSelector(`xpath/.//button[normalize-space()="${libelle}" and not(@disabled)]`, { visible: true, timeout: 15_000 });
    // L'étape qui paraît s'amène doucement dans la vue : le bouton ne s'arrête qu'après.
    await b!.evaluate(async (e) => {
      for (let y = NaN; y !== e.getBoundingClientRect().top; ) {
        y = e.getBoundingClientRect().top;
        await new Promise((r) => setTimeout(r, 60));
      }
    });
    await b!.click();
  }
  const leCode = async () => (await p.waitForSelector('.code', { visible: true, timeout: 15_000 }))!.evaluate((e) => e.textContent!.trim());
  async function taper(code: string): Promise<void> {
    await p.type('main input[autocomplete="current-password"]', code);
    await p.keyboard.press('Enter');
  }
  const passkeys = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials;

  async function retirer(lesquelles: (id: string) => boolean): Promise<void> {
    for (const { credentialId } of await passkeys()) if (lesquelles(credentialId!)) await cdp.send('WebAuthn.removeCredential', { authenticatorId, credentialId: credentialId! });
    expect(await passkeys()).toHaveLength(1);
  }
  const dit = async (quoi: string, quand: string) => {
    await p.waitForFunction((q) => document.querySelector('main [role="alert"]')?.textContent?.includes(q), { timeout: 15_000 }, quoi);
    expect(await vu(), quand).toContain(VERROU);
  };

  /** Une page neuve, protégée par une passkey neuve ; rend le code. L'heure de la page avance de `window.avance`. */
  async function proteger(largeur = 375): Promise<string> {
    p = await contexte.newPage();
    await p.setViewport({ width: largeur, height: largeur === 375 ? 812 : 900 });
    await p.evaluateOnNewDocument(() => {
      const heure = Date.now.bind(Date);
      Object.assign(window, { avance: 0 });
      Date.now = () => heure() + (window as unknown as { avance: number }).avance;
    });
    cdp = await p.createCDPSession();
    await cdp.send('WebAuthn.enable');
    ({ authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: true, automaticPresenceSimulation: true },
    }));
    await p.goto(site.url, { waitUntil: 'load' });
    await presser('Créer ma passkey');
    const code = await leCode();
    await presser('J’ai gardé ce code');
    await ouverte();
    return code;
  }
  const avancer = (minutes: number) => p.evaluate((m) => void ((window as unknown as { avance: number }).avance += m * 60_000), minutes);
  /** Le délai s'écoule, et l'on revient à la page. */
  async function verrouiller(): Promise<void> {
    await avancer(16);
    await p.evaluate(() => void window.dispatchEvent(new Event('focus')));
    await titre(VERROU);
    await pause(150); // Un appui qui suit aussitôt est celui qui ramène à la page : il ne presse rien.
  }
  async function plus(ecran: string): Promise<void> {
    await p.click('.tabbar button[aria-label="Plus"]');
    await (await p.waitForSelector(`xpath/.//main//button[contains(., "${ecran}")]`, { visible: true }))!.click();
    await p.waitForSelector('button.back', { visible: true });
  }
  const section = () => p.$eval('[data-reglage="protection"]', (e) => (e as HTMLElement).innerText.replace(/\s+/g, ' '));

  /** Rien ne déborde ni ne se coupe, tout se presse au pouce ; dans ce qui se voit de `dans`. */
  async function verifierLaMiseEnPage(nom: string, dans: string): Promise<void> {
    const r = await p.evaluate((ou) => {
      const vus = (s: string) => [...document.querySelectorAll<HTMLElement>(s.split(',').map((x) => `${ou} ${x.trim()}`).join(','))].filter((e) => e.offsetParent);
      const nommer = (e: HTMLElement) => e.textContent!.trim();
      return {
        deborde: document.documentElement.scrollWidth > innerWidth,
        petits: vus('button, summary, select').filter((e) => e.getBoundingClientRect().height < 44).map(nommer),
        coupes: vus('.code span, button, p, li, select').filter((e) => (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline') || e.getBoundingClientRect().right > innerWidth).map(nommer),
        illisibles: vus('p, li, button').filter((e) => parseFloat(getComputedStyle(e).fontSize) < 12).map(nommer),
      };
    }, dans);
    expect(r, nom).toEqual({ deborde: false, petits: [], coupes: [], illisibles: [] });
  }

  it('5 · figée, puis réveillée : verrouillée avant tout geste', async () => {
    await proteger();
    await avancer(16);
    await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
    await pause(300);
    await cdp.send('Page.setWebLifecycleState', { state: 'active' });
    await titre(VERROU);
    expect(await vu()).toContain('15 minutes ont passé');
  });

  it('5 · le clic qui réveille la page la verrouille, et n’ouvre pas l’écran visé', async () => {
    await proteger();
    await avancer(16);
    await p.click('.tabbar button[aria-label="Plus"]');
    await titre(VERROU);
    await presser('Ouvrir avec ma passkey');
    await ouverte();
    expect(await p.$eval('.tabbar button.active', (b) => b.getAttribute('aria-label'))).toBe('Plan');
  });

  it('9 · ni le clavier, ni la recherche, ni l’impression, ni un lecteur d’écran, ni le retour n’atteignent ce qui était ouvert', async () => {
    await proteger();
    await plus('Réglages');
    await verrouiller();
    // Le tour du clavier : seulement l'écran du verrou.
    const atteints = new Set<string>();
    for (let i = 0; i < 25; i++) {
      await p.keyboard.press('Tab');
      atteints.add(await p.evaluate(() => (document.activeElement!.closest('.ouvert') ? 'ouvert' : document.activeElement!.tagName)));
    }
    expect([...atteints]).not.toContain('ouvert');
    expect([...atteints]).toContain('BUTTON');
    const arbre = JSON.stringify(await p.accessibility.snapshot());
    expect(arbre).toContain(VERROU);
    expect(arbre).not.toMatch(/Réglages|Coussin|Protection|Plan/);
    expect(await p.evaluate(() => (window as unknown as { find(s: string): boolean }).find('Verrouiller maintenant'))).toBe(false);
    await p.emulateMediaType('print');
    expect(await vu()).not.toContain('Verrouiller maintenant');
    await p.emulateMediaType('screen');
    expect(await p.title()).toBe('Tirelire');
    // Trois retours : la page reste là, verrouillée, et l'écran retrouvé est celui qu'on avait laissé.
    for (let i = 0; i < 3; i++) {
      await p.evaluate(() => window.history.back());
      await pause(400);
      expect(await p.$eval('main h1', (h) => h.textContent)).toBe(VERROU);
    }
    await presser('Ouvrir avec ma passkey');
    await ouverte();
    expect(await section()).toContain('Verrouiller maintenant');
    // Et le retour y reprend son sens.
    await p.evaluate(() => window.history.back());
    await p.waitForFunction(() => !document.querySelector('[data-reglage="protection"]'));
    expect(await p.$eval('.tabbar button.active', (b) => b.getAttribute('aria-label'))).toBe('Plus');
  });

  it('14 · le défilement et un champ en cours se retrouvent', async () => {
    await proteger();
    await plus('Réglages');
    const champ = '.ouvert main input[type="text"], .ouvert main input:not([type])';
    await p.waitForSelector(champ);
    await p.focus(champ);
    await p.type(champ, 'une saisie en cours');
    const saisi = await p.$eval(champ, (e) => (e as HTMLInputElement).value);
    expect(saisi).toContain('une saisie en cours');
    await p.evaluate(() => window.scrollTo(0, 240));
    await pause(200);
    const avant = await p.evaluate(() => window.scrollY);
    expect(avant).toBeGreaterThan(100);
    await verrouiller();
    await presser('Ouvrir avec ma passkey');
    await ouverte();
    await pause(300);
    expect(await p.evaluate(() => window.scrollY)).toBe(avant);
    expect(await p.$eval(champ, (e) => (e as HTMLInputElement).value)).toBe(saisi);
  });

  it('8 · sur un petit téléphone, l’écran verrouillé se montre par son début, même si l’on avait défilé [niveau 3]', async () => {
    await proteger();
    await p.setViewport({ width: 375, height: 560 });
    await plus('Réglages');
    await p.evaluate(() => window.scrollTo(0, 900));
    await pause(200);
    await verrouiller();
    expect(await p.$eval('main h1', (e) => e.getBoundingClientRect().top)).toBeGreaterThanOrEqual(0);
  });

  it('19, 21 · la passkey de l’appareil se refuse ; une seconde le protège, et l’ancienne ne l’ouvre plus, ni l’ancien code', async () => {
    const ancien = await proteger();
    const [ancienne] = await passkeys();
    await plus('Réglages');
    await presser('Refaire la protection…');
    await presser('Continuer');
    await presser('Choisir une passkey déjà faite pour Tirelire');
    await p.waitForFunction(() => /ouvre déjà/.test(document.querySelector('[data-reglage="protection"]')?.textContent ?? ''), { timeout: 15_000 });
    expect(await p.$('.code')).toBeNull();
    await presser('Créer ma passkey');
    const nouveau = await leCode();
    expect(await passkeys()).toHaveLength(2);
    await presser('J’ai gardé ce code');
    await presser('Terminer');
    // L'authentificateur simulé donne l'une ou l'autre : il ne lui reste que l'ancienne.
    await retirer((id) => id !== ancienne!.credentialId);
    await presser('Verrouiller maintenant');
    for (const quand of ['verrouillée', 'rechargée']) {
      await titre(VERROU);
      await presser('Ouvrir avec ma passkey');
      await dit('Cette passkey n’ouvre rien ici', quand);
      await taper(ancien);
      await dit('Ce code n’est pas le bon', quand);
      await p.$eval('main input[autocomplete="current-password"]', (e) => (e as HTMLInputElement).select());
      await taper(nouveau);
      await ouverte();
      await p.reload({ waitUntil: 'load' });
    }
  });

  it('21, 27 · la seconde passkey et le nouveau code ouvrent ; verrouiller, ouvrir et refaire ne font partir aucune requête', async () => {
    await proteger();
    const [ancienne] = await passkeys();
    await p.evaluate(async () => void (await navigator.serviceWorker.ready));
    await plus('Réglages');
    await pause(1500);
    const requetes: string[] = [];
    p.on('request', (r) => !r.url().startsWith('data:') && requetes.push(r.url()));
    await presser('Refaire la protection…');
    await presser('Continuer');
    await presser('Créer ma passkey');
    const code = await leCode();
    await presser('J’ai gardé ce code');
    await presser('Terminer');
    await retirer((id) => id === ancienne!.credentialId);
    await presser('Verrouiller maintenant');
    await titre(VERROU);
    await presser('Ouvrir avec ma passkey');
    await ouverte();
    await verrouiller();
    await taper(code);
    await ouverte();
    await pause(500);
    expect(requetes).toEqual([]);
  });

  for (const largeur of [375, 1280]) {
    it(`la mise en page, à ${largeur} px : « Protection » à chaque étape, l’écran verrouillé, la proposition après le code [niveau 3]`, async () => {
      await proteger(largeur);
      await plus('Réglages');
      const P = '[data-reglage="protection"]';
      const voir = async (nom: string, dans = P) => {
        await pause(150);
        await verifierLaMiseEnPage(`${nom}-${largeur}`, dans);
      };
      await voir('protection');
      await presser('Refaire la protection…');
      await voir('annonce');
      await presser('Continuer');
      await voir('passkey');
      await presser('Créer ma passkey');
      const code = await leCode();
      await voir('code');
      await presser('J’ai gardé ce code');
      await p.waitForSelector('xpath/.//button[normalize-space()="Terminer"]', { visible: true });
      await voir('fait');
      await presser('Terminer');
      await presser('Verrouiller maintenant');
      await titre(VERROU);
      await voir('verrou', 'main');
      await taper(code);
      await ouverte();
      await presser('Voir la protection');
      await voir('protection-apres-le-code', '.ouvert main');
    });
  }
});
