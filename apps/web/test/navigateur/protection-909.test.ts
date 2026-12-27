/**
 * Protéger et ouvrir dans un vrai navigateur (#909, D107) : la passkey que rend l'authentificateur simulé de Chromium, avec
 * et sans secret, hors ligne, la mise en page, la base qui se fait attendre, et les requêtes. Le site est celui qui est servi, son navigateur
 * ne passe pas par l'entrée commune (`ouvrirParLeCode`) : les écrans sont l'objet de ce fichier. Chaque titre dit le point du « Fait
 * quand ». Le reste est dans `../protection-909.test.ts`. Données inventées (D84).
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import puppeteer, { type Browser, type BrowserContext, type Page } from 'puppeteer-core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { navigateur, ouvrirLeSite, type Site } from '../harnais';

const PASSKEY = 'Protégez Tirelire sur cet appareil';
const CODE = 'Gardez votre code de secours';
const VERROU = 'Tirelire est verrouillé';

describe.skipIf(!navigateur)('[niveau 4] #909 · la passkey et le code, dans le navigateur', () => {
  let site: Site;
  let chrome: Browser;
  let contexte: BrowserContext;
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

  interface Appareil {
    p: Page;
    passkeys: () => Promise<number>;
    deverrouiller: () => Promise<void>;
  }
  /** Une page, et l'appareil qui garde ses passkeys ; `deverrouille` : il se laisse déverrouiller. */
  async function appareil({ prf = true, deverrouille = true, largeur = 375 } = {}): Promise<Appareil> {
    const p = await contexte.newPage();
    await p.setViewport({ width: largeur, height: largeur === 375 ? 812 : 900 });
    const cdp = await p.createCDPSession();
    await cdp.send('WebAuthn.enable');
    const brancher = async (isUserVerified: boolean) =>
      (
        await cdp.send('WebAuthn.addVirtualAuthenticator', {
          options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified, hasPrf: prf, automaticPresenceSimulation: true },
        })
      ).authenticatorId;
    let authenticatorId = await brancher(deverrouille);
    return {
      p,
      passkeys: async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.length,
      // Celui qui a trop refusé reste fermé : un autre prend sa place.
      deverrouiller: async () => {
        await cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId });
        authenticatorId = await brancher(true);
      },
    };
  }
  const titre = (p: Page, h1: string) => p.waitForFunction((h) => document.querySelector('main h1')?.textContent === h, { timeout: 15_000 }, h1);
  const plan = (p: Page) => p.waitForFunction(() => !!document.querySelector('.tabbar') && [...document.querySelectorAll('button')].some((b) => b.textContent?.includes('Construire mon budget')), { timeout: 15_000 });
  const texte = (p: Page) => p.evaluate(() => (document.querySelector('main') as HTMLElement).innerText.replace(/\s+/g, ' '));
  async function presser(p: Page, libelle: string): Promise<void> {
    await p.waitForFunction((l) => [...document.querySelectorAll<HTMLButtonElement>('main button')].some((b) => b.textContent?.trim() === l && !b.disabled), { timeout: 15_000 }, libelle);
    const [b] = await p.$$(`xpath/.//main//button[normalize-space()="${libelle}"]`);
    await b!.click();
  }
  const leCode = (p: Page) => p.$eval('main .code', (e) => e.textContent!.trim());
  async function taper(p: Page, code: string): Promise<void> {
    await p.type('main input[autocomplete="current-password"]', code);
    await p.keyboard.press('Enter');
  }
  async function aller(p: Page, h1: string): Promise<void> {
    await p.goto(site.url, { waitUntil: 'load' });
    await titre(p, h1);
  }
  /** Protège par une passkey neuve ; rend le code. */
  async function proteger(p: Page): Promise<string> {
    await aller(p, PASSKEY);
    await presser(p, 'Créer ma passkey');
    await titre(p, CODE);
    const code = await leCode(p);
    await presser(p, 'J’ai gardé ce code');
    await plan(p);
    return code;
  }

  /** Rien ne déborde, le bouton primaire et ce qu'on touche se voient et se pressent au pouce. */
  async function verifierLaMiseEnPage(p: Page, nom: string): Promise<void> {
    if (process.env['TIRELIRE_CAPTURES']) {
      mkdirSync(process.env['TIRELIRE_CAPTURES'], { recursive: true });
      await p.screenshot({ path: join(process.env['TIRELIRE_CAPTURES'], `${nom}.png`) as `${string}.png`, fullPage: true });
    }
    const r = await p.evaluate(() => {
      const [l, h] = [innerWidth, innerHeight];
      const b = [...document.querySelectorAll<HTMLElement>('main button, main summary')];
      const primaire = document.querySelector('main button.primary')!.getBoundingClientRect();
      return {
        deborde: document.documentElement.scrollWidth > l,
        petits: b.filter((e) => e.offsetParent && e.getBoundingClientRect().height < 44).map((e) => e.textContent!.trim()),
        coupes: [...document.querySelectorAll<HTMLElement>('main .code span, main button, main p, main li')].filter((e) => e.offsetParent && (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' || e.getBoundingClientRect().right > l)).map((e) => e.textContent!.trim()),
        primaire: primaire.bottom <= h,
        police: Math.min(...[...document.querySelectorAll<HTMLElement>('main p, main li, main button')].filter((e) => e.offsetParent).map((e) => parseFloat(getComputedStyle(e).fontSize))),
      };
    });
    expect({ ...r, police: r.police >= 12 }, nom).toEqual({ deborde: false, petits: [], coupes: [], primaire: true, police: true });
  }

  for (const largeur of [375, 1280]) {
    it(`2, 3, 6, 13 · à ${largeur} px : la passkey, le code, le Plan ; rechargée, le verrou, la passkey ou le code`, async () => {
      const { p, passkeys } = await appareil({ largeur });
      await aller(p, PASSKEY);
      await verifierLaMiseEnPage(p, `passkey-${largeur}`);
      await presser(p, 'Créer ma passkey');
      await titre(p, CODE);
      const code = await leCode(p);
      expect(code).toMatch(/^([0-9A-Z]{4}-){6}[0-9A-Z]{4}$/);
      await verifierLaMiseEnPage(p, `code-${largeur}`);
      await presser(p, 'J’ai gardé ce code');
      await plan(p);
      expect(await passkeys()).toBe(1);

      await p.reload({ waitUntil: 'load' });
      await titre(p, VERROU);
      await verifierLaMiseEnPage(p, `verrou-${largeur}`);
      expect(await p.$('.tabbar')).toBeNull();
      await presser(p, 'Ouvrir avec ma passkey');
      await plan(p);
      await p.reload({ waitUntil: 'load' });
      await titre(p, VERROU);
      await taper(p, code);
      await plan(p);
    });
  }

  it('4 · une passkey n’en remplace pas une autre ; choisie, elle protège telle quelle, et ouvre sa protection', async () => {
    const { p, passkeys } = await appareil();
    p.on('dialog', (d) => void d.accept());
    await proteger(p);
    const effacer = async () => {
      await p.reload({ waitUntil: 'load' });
      await titre(p, VERROU);
      await p.click('main summary');
      await presser(p, 'Effacer ce que garde cet appareil…');
      await titre(p, PASSKEY);
    };
    await effacer();
    await presser(p, 'Créer ma passkey');
    await titre(p, CODE);
    expect(await passkeys()).toBe(2);
    await aller(p, PASSKEY);
    await presser(p, 'Choisir une passkey déjà faite pour Tirelire');
    await titre(p, CODE);
    await presser(p, 'J’ai gardé ce code');
    await plan(p);
    expect(await passkeys()).toBe(2);
    await p.reload({ waitUntil: 'load' });
    await titre(p, VERROU);
    await presser(p, 'Ouvrir avec ma passkey');
    await plan(p);
  });

  it('5 · un appareil dont les passkeys ne donnent pas de secret : dit, avec le nom à retirer ; le code protège seul', async () => {
    const { p, passkeys } = await appareil({ prf: false });
    await aller(p, PASSKEY);
    await presser(p, 'Créer ma passkey');
    await p.waitForSelector('main .nom');
    expect(await passkeys()).toBe(1);
    expect(await texte(p)).toMatch(/ne donne pas à Tirelire de quoi protéger vos données.*Tirelire · \d\d\/\d\d\/\d{4}/);
    await verifierLaMiseEnPage(p, 'sans-secret-375');
    await presser(p, 'Continuer avec un code');
    await titre(p, CODE);
    const code = await leCode(p);
    await presser(p, 'J’ai gardé ce code');
    await plan(p);
    await p.reload({ waitUntil: 'load' });
    await titre(p, VERROU);
    expect(await texte(p)).not.toContain('Ouvrir avec ma passkey');
    await taper(p, code);
    await plan(p);
  });

  it('5 · l’appareil ne se laisse pas déverrouiller : dit ; recommencer aboutit une fois qu’il le veut bien', async () => {
    const { p, deverrouiller } = await appareil({ deverrouille: false });
    await aller(p, PASSKEY);
    await presser(p, 'Créer ma passkey');
    await p.waitForSelector('main [role="alert"]', { timeout: 15_000 });
    expect(await texte(p)).toMatch(/Aucune passkey n’a été donnée.*Protéger par un code seul/);
    await verifierLaMiseEnPage(p, 'annulee-375');
    await deverrouiller();
    await presser(p, 'Recommencer');
    await titre(p, CODE);
  });

  it('5 · un navigateur sans passkey : dit, et le code en deux boutons', async () => {
    const p = await contexte.newPage();
    await p.evaluateOnNewDocument(() => void delete (window as { PublicKeyCredential?: unknown }).PublicKeyCredential);
    await aller(p, PASSKEY);
    expect(await texte(p)).toContain('ne peut pas demander de passkey');
    await presser(p, 'Continuer avec un code');
    await presser(p, 'J’ai gardé ce code');
    await plan(p);
  });

  it('13, 17 · hors ligne, la page rechargée est verrouillée ; la passkey l’ouvre, et le code aussi ; une seconde page l’est de même', async () => {
    const { p } = await appareil();
    const code = await proteger(p);
    await p.evaluate(async () => void (await navigator.serviceWorker.ready));
    // La page, et ce qui la sert sans réseau.
    const travailleur = await (await contexte.waitForTarget((t) => t.type() === 'service_worker')).createCDPSession();
    await travailleur.send('Network.enable');
    await travailleur.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await p.setOfflineMode(true);
    await p.reload({ waitUntil: 'load' });
    await titre(p, VERROU);
    await presser(p, 'Ouvrir avec ma passkey');
    await plan(p);
    await p.reload({ waitUntil: 'load' });
    await titre(p, VERROU);
    await taper(p, code);
    await plan(p);
    await p.setOfflineMode(false);
    const q = await contexte.newPage();
    await q.goto(site.url, { waitUntil: 'load' });
    await titre(q, VERROU);
  });

  it('25 · la base retenue par une autre page : dit en dix secondes au plus de fermer les autres, puis s’ouvre d’elle-même', async () => {
    const { p } = await appareil();
    await proteger(p);
    const tenir = async () => {
      const q = await contexte.newPage();
      await q.goto(new URL('icon.svg', site.url).href);
      return q;
    };
    const [a, b] = [await tenir(), await tenir()];
    await a.evaluate(() => new Promise<void>((fin) => (indexedDB.open('tirelire').onsuccess = (e) => (((window as unknown as { base: unknown }).base = (e.target as IDBOpenDBRequest).result), fin()))));
    // Une demande d'en changer le numéro, comme celle d'une page qui protège : elle attend `a`, et tout attend derrière elle.
    await b.evaluate(async () => {
      const { version } = (await indexedDB.databases()).find((d) => d.name === 'tirelire')!;
      const r = indexedDB.open('tirelire', version! + 1);
      r.onsuccess = () => r.result.close();
    });
    await p.bringToFront();
    const debut = Date.now();
    await p.reload({ waitUntil: 'load' });
    await p.waitForFunction(() => document.querySelector('main')?.textContent?.includes('Fermez les autres pages de Tirelire'), { timeout: 12_000 });
    expect(Date.now() - debut).toBeLessThan(10_000);
    await a.close();
    await titre(p, VERROU);
    await presser(p, 'Ouvrir avec ma passkey');
    await plan(p);
  });

  it('28 · protéger et ouvrir ne font partir aucune requête', async () => {
    const { p } = await appareil();
    await p.goto(site.url, { waitUntil: 'networkidle0' });
    await titre(p, PASSKEY);
    await p.evaluate(async () => void (await navigator.serviceWorker.ready));
    await new Promise((r) => setTimeout(r, 1500));
    const requetes: string[] = [];
    chrome.on('targetcreated', (t) => requetes.push(`page : ${t.url()}`));
    p.on('request', (r) => !r.url().startsWith('data:') && requetes.push(r.url()));
    await presser(p, 'Créer ma passkey');
    await titre(p, CODE);
    await presser(p, 'J’ai gardé ce code');
    await plan(p);
    expect(requetes).toEqual([]);
    await p.reload({ waitUntil: 'networkidle0' });
    await titre(p, VERROU);
    await new Promise((r) => setTimeout(r, 1000));
    requetes.length = 0;
    await presser(p, 'Ouvrir avec ma passkey');
    await plan(p);
    await new Promise((r) => setTimeout(r, 500));
    expect(requetes).toEqual([]);
  });
});
