/**
 * Harnais d'audit de #905, troisième fichier, dans le navigateur, hors registre : I7, niveau 0 — les tests du codeur, retenus (points 1, 7, 8
 * et 16 du « Fait quand »). Le fichier que remet Réglages, ce qui l'ouvre avec les passkeys de l'authentificateur simulé de Chromium, la mise en
 * page de la demande, et les requêtes. Le reste est dans `../fichiers-chiffres-905-harnais.test.ts`. Le navigateur ne passe pas par l'entrée
 * commune : la passkey est l'objet de ce fichier. Un autre appareil est ici la même page, une fois effacé ce que l'appareil garde : ses passkeys
 * restent, comme celles d'un compte. Données inventées (D84).
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer, { type Browser, type BrowserContext, type ElementHandle, type Page } from 'puppeteer-core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cliquer, navigateur, ouvrirLeSite, type Site } from '../harnais';
import { ouvrirLeFichierRemis } from '../fichierDEssai';

const DEMANDE = 'section[aria-label="Ouvrir un fichier chiffré"]';
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!navigateur)('#905 · le fichier chiffré, dans le navigateur', () => {
  let site: Site;
  let chrome: Browser;
  let contexte: BrowserContext;
  let dossier: string;
  /** Ne laisse à l'authentificateur que sa première passkey : l'utilisateur la choisirait, lui la prend au hasard de son identifiant. */
  let garderLaPremierePasskey: (geste: () => Promise<unknown>) => Promise<void>;
  beforeAll(async () => {
    site = await ouvrirLeSite();
    chrome = await puppeteer.launch({ executablePath: navigateur!, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  }, 120_000);
  afterAll(async () => {
    await chrome?.close();
    await site?.fermer();
  });
  beforeEach(async () => {
    contexte = await chrome.createBrowserContext();
    dossier = mkdtempSync(join(tmpdir(), 'tirelire-905-'));
  });
  afterEach(async () => {
    await contexte.close();
    rmSync(dossier, { recursive: true, force: true });
  });

  /** Une page de 375 px, un authentificateur à passkeys, et ses téléchargements dans `dossier`. */
  async function ouvrir(): Promise<Page> {
    const p = await contexte.newPage();
    await p.setViewport({ width: 375, height: 812 });
    p.on('dialog', (d) => void d.accept());
    const cdp = await p.createCDPSession();
    await cdp.send('WebAuthn.enable');
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: true, automaticPresenceSimulation: true },
    });
    const passkeys = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials.map((c) => c.credentialId);
    garderLaPremierePasskey = async (geste) => {
      const avant = await passkeys();
      await geste();
      const neuves = (await passkeys()).filter((c) => !avant.includes(c));
      expect([avant.length, neuves.length]).toEqual([1, 1]);
      await cdp.send('WebAuthn.removeCredential', { authenticatorId, credentialId: neuves[0]! });
    };
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dossier, browserContextId: contexte.id! });
    await p.goto(site.url, { waitUntil: 'load' });
    return p;
  }
  const remis = () => readdirSync(dossier).filter((f) => !f.endsWith('.crdownload'));
  /** Attend que `combien` fichiers soient remis, et les rend. */
  async function attendreLesFichiers(combien: number): Promise<string[]> {
    const fin = Date.now() + 20_000;
    while (remis().length < combien && Date.now() < fin) await pause(100);
    expect(remis()).toHaveLength(combien);
    return remis();
  }
  const titre = (p: Page, h1: string) => p.waitForFunction((h) => document.querySelector('main h1')?.textContent === h, { timeout: 15_000 }, h1);
  const dit = (p: Page, mots: string) => p.waitForFunction((m) => document.body.innerText.replace(/\s+/g, ' ').includes(m), { timeout: 20_000 }, mots);
  async function presser(p: Page, libelle: string): Promise<void> {
    await p.waitForFunction((l) => [...document.querySelectorAll<HTMLButtonElement>('main button')].some((b) => b.textContent?.trim() === l && !b.disabled), { timeout: 15_000 }, libelle);
    const [b] = await p.$$(`xpath/.//main//button[normalize-space()="${libelle}"]`);
    await b!.click();
  }
  /** Protège par ce bouton de l'écran de la passkey ; rend le code reçu. */
  async function proteger(p: Page, bouton: 'Créer ma passkey' | 'Prendre ma passkey sans rien demander au relais'): Promise<string> {
    await titre(p, 'Protégez Tirelire sur cet appareil');
    if (bouton !== 'Créer ma passkey') await presser(p, 'J’ai déjà Tirelire ailleurs');
    await presser(p, bouton);
    await titre(p, 'Gardez votre code de secours');
    const code = await p.$eval('main .code', (e) => e.textContent!.trim());
    await presser(p, 'J’ai gardé ce code');
    await p.waitForSelector('.tabbar', { timeout: 15_000 });
    return code;
  }
  async function reglages(p: Page): Promise<void> {
    expect(await cliquer(p, 'Plus')).toBe(true);
    expect(await cliquer(p, 'Réglages')).toBe(true);
    await titre(p, 'Réglages');
  }
  /** Les données de l'exemple, enregistrées depuis Réglages sur un appareil que protège une passkey neuve. */
  async function enregistrerLExemple(p: Page): Promise<{ code: string; nom: string }> {
    const code = await proteger(p, 'Créer ma passkey');
    await presser(p, 'Charger l\'exemple');
    await p.waitForFunction(() => ![...document.querySelectorAll('main button')].some((b) => b.textContent?.includes('Charger l\'exemple')), { timeout: 20_000 });
    await reglages(p);
    await presser(p, 'Enregistrer une copie');
    return { code, nom: (await attendreLesFichiers(1))[0]! };
  }
  /** Le même appareil, comme neuf : ses passkeys restent. */
  async function commeNeuf(p: Page): Promise<void> {
    await p.reload({ waitUntil: 'load' });
    await titre(p, 'Tirelire est verrouillé');
    await p.click('main summary');
    await presser(p, 'Effacer ce que garde cet appareil…');
  }
  /** Le fichier ouvert remplace les données vides d'ici, une fois confirmé. */
  const remplace = async (p: Page, geste: () => Promise<unknown>): Promise<void> => {
    const demande = new Promise<string>((fin, echec) => {
      p.once('dialog', (d) => fin(d.message()));
      setTimeout(() => echec(new Error('Le fichier ne s’est pas ouvert.')), 20_000);
    });
    await geste();
    expect(await demande).toContain('Remplacer toutes les données');
    await dit(p, 'Fichier importé.');
  };
  async function donner(p: Page, nom: string): Promise<void> {
    const [champ] = await p.$$('xpath/.//main//label[contains(., "Importer un fichier…")]//input');
    await (champ as ElementHandle<HTMLInputElement>).uploadFile(join(dossier, nom));
  }
  /** Ce que la page demande au réseau à partir d'ici. */
  async function noterLesRequetes(p: Page): Promise<string[]> {
    await p.evaluate(async () => void (await navigator.serviceWorker.ready));
    await pause(1500);
    const requetes: string[] = [];
    p.on('request', (r) => !/^(data|blob):/.test(r.url()) && requetes.push(r.url()));
    return requetes;
  }

  it('[niveau 0] 1, 7, 16 · Réglages remet un .tirelire que le code ouvre ; ailleurs, la même passkey l’ouvre sans rien demander, et aucune requête ne part', async () => {
    const p = await ouvrir();
    const { code, nom } = await enregistrerLExemple(p);
    expect(nom).toMatch(/^tirelire-.*\d{4}-\d\d-\d\d\.tirelire$/);
    const octets = await ouvrirLeFichierRemis(readFileSync(join(dossier, nom)), code);
    expect(new TextDecoder().decode(octets.slice(0, 15))).toBe('SQLite format 3');

    await commeNeuf(p);
    expect(await proteger(p, 'Prendre ma passkey sans rien demander au relais')).not.toBe(code);
    await reglages(p);
    const requetes = await noterLesRequetes(p);
    await presser(p, 'Enregistrer une copie');
    await attendreLesFichiers(2);
    await remplace(p, () => donner(p, nom));
    expect(await p.$(DEMANDE)).toBeNull();
    expect(requetes).toEqual([]);
  });

  it('[niveau 0] 8, 16 · un appareil d’une autre passkey : la demande, lisible à 375 px et sur ordinateur, que la passkey du fichier ouvre, ou son code', async () => {
    const p = await ouvrir();
    const { code, nom } = await enregistrerLExemple(p);
    await commeNeuf(p);
    await garderLaPremierePasskey(() => proteger(p, 'Créer ma passkey'));
    await reglages(p);
    const requetes = await noterLesRequetes(p);
    await donner(p, nom);
    await p.waitForSelector(DEMANDE, { timeout: 20_000 });

    for (const [width, height] of [[375, 812], [1280, 900]] as const) {
      await p.setViewport({ width, height });
      await p.$eval(DEMANDE, (e) => e.scrollIntoView({ block: 'center' }));
      await pause(400);
      if (process.env.TIRELIRE_VUES) await p.screenshot({ path: `${process.env.TIRELIRE_VUES}/demande-${width}.png` });
      const vu = await p.$eval(DEMANDE, (s) => {
        const visibles = [...s.querySelectorAll<HTMLElement>('button, input:not(.cache), label, p')].filter((e) => e.offsetParent);
        const pressables = [...s.querySelectorAll<HTMLElement>('button, .lisible, input[autocomplete="current-password"]')];
        return {
          deborde: document.documentElement.scrollWidth > innerWidth,
          horsDeLaDemande: visibles.filter((e) => e.getBoundingClientRect().right > s.getBoundingClientRect().right).map((e) => e.textContent),
          petits: pressables.filter((e) => e.getBoundingClientRect().height < 44).map((e) => `${e.textContent || e.tagName} ${e.getBoundingClientRect().height}`),
          tientDansLaPage: s.getBoundingClientRect().height <= innerHeight,
        };
      });
      expect(vu, `${width} px`).toEqual({ deborde: false, horsDeLaDemande: [], petits: [], tientDansLaPage: true });
    }

    await remplace(p, () => presser(p, 'Ouvrir avec la passkey'));

    await donner(p, nom);
    await p.waitForSelector(DEMANDE, { timeout: 20_000 });
    await p.type(`${DEMANDE} input[autocomplete="current-password"]`, code);
    await remplace(p, () => p.keyboard.press('Enter'));
    expect(requetes).toEqual([]);
  });
});
