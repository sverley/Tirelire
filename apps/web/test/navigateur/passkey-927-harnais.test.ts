/**
 * Harnais d'audit de #927, dans un vrai navigateur (la ligne « Navigateur » de l'issue), au registre sous I7 — le test du codeur, relu et retenu : la mise en page à 375 px et sur ordinateur des points 5, 6, 14
 * et 16 ; la passkey faite dans un profil du navigateur et donnée dans un autre, points 6 à 8 ; les requêtes, point 21. Le relais est celui de Node, sur la
 * machine. L'authentificateur simulé de Chromium ne rend pas le secret PRF d'une passkey recopiée d'un autre : le second profil est donc le même onglet,
 * tout ce que garde le site effacé, l'authentificateur gardé — un appareil neuf où la passkey a suivi. Données inventées (D84).
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import puppeteer, { type Browser, type CDPSession, type Page } from 'puppeteer-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-ignore — module JavaScript sans déclaration de types
import { demarrerServeurNode } from '../../../../packages/gardes/serveur-d-essai.mjs';
import { allerÀ, cliquer, navigateur, ouvrirLeSite, RACINE, type Site } from '../harnais.js';
import { attendre, lire, presser, remplir } from './groupe.js';
import { mesurer, mesurerLesCibles, mesurerLeTexte } from './mesures.js';

const CLICHES = process.env['CLICHES_927'];
const pause = (ms: number) => new Promise((f) => setTimeout(f, ms));

describe.skipIf(!navigateur)('[niveau 0] I7 · #927 · entrer par la passkey, dans le navigateur', () => {
  let site: Site;
  let chrome: Browser;
  let relais: { port: number; arreter(): Promise<void> };
  let essai: string;
  let url: string;
  beforeAll(async () => {
    essai = mkdtempSync(join(tmpdir(), 'tirelire-927-'));
    site = await ouvrirLeSite();
    chrome = await puppeteer.launch({ executablePath: navigateur!, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    relais = await demarrerServeurNode(resolve(RACINE, '../relay/server.mjs'), { env: { ...process.env, PORT: '0', TIRELIRE_RELAY_DATA: essai } });
    url = `http://127.0.0.1:${relais.port}`;
  }, 120_000);
  afterAll(async () => {
    await chrome?.close();
    await site?.fermer();
    await relais?.arreter();
    rmSync(essai, { recursive: true, force: true, maxRetries: 5 });
  });

  interface Requete { methode: string; url: string; corps: string }
  /** Un onglet, son authentificateur, ce qui en part hors du site, et les secrets que ses passkeys ont donnés, en hexadécimal et en base64. */
  async function onglet(largeur: number, hauteur: number): Promise<{ p: Page; cdp: CDPSession; parties: Requete[]; secrets: string[] }> {
    const p = await (await chrome.createBrowserContext()).newPage();
    await p.setViewport({ width: largeur, height: hauteur, isMobile: largeur < 500, hasTouch: largeur < 500 });
    const cdp = await p.createCDPSession();
    await cdp.send('WebAuthn.enable');
    await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, hasPrf: true, automaticPresenceSimulation: true },
    });
    const parties: Requete[] = [];
    p.on('request', (r) => {
      if (!r.url().startsWith(site.url) && !/^(data|blob):/.test(r.url())) parties.push({ methode: r.method(), url: r.url(), corps: r.postData() ?? '' });
    });
    const secrets: string[] = [];
    await p.exposeFunction('noterLeSecret', (hex: string) => void secrets.push(hex, Buffer.from(hex, 'hex').toString('base64').replace(/=+$/, ''), Buffer.from(hex, 'hex').toString('base64url')));
    await p.evaluateOnNewDocument(() => {
      const vrai = navigator.credentials.get.bind(navigator.credentials);
      navigator.credentials.get = async (o) => {
        const c = (await vrai(o)) as PublicKeyCredential | null;
        const s = (c?.getClientExtensionResults() as { prf?: { results?: { first?: ArrayBuffer } } })?.prf?.results?.first;
        if (s) await (globalThis as unknown as { noterLeSecret(h: string): Promise<void> }).noterLeSecret([...new Uint8Array(s)].map((n) => n.toString(16).padStart(2, '0')).join(''));
        return c;
      };
    });
    return { p, cdp, parties, secrets };
  }
  const titre = (p: Page, h1: string) => p.waitForFunction((h) => document.querySelector('main h1')?.textContent === h, { timeout: 15_000 }, h1);
  async function synchronisation(p: Page): Promise<void> {
    await allerÀ(p, 'Plus');
    if (!(await p.evaluate(() => document.querySelector('h1')?.textContent === 'Synchronisation'))) expect(await cliquer(p, 'Synchronisation')).toBe(true);
  }

  /** Rien ne déborde ni ne se chevauche, tout se presse au pouce et se lit (C9). */
  async function tient(p: Page, quoi: string, largeur: number, montrer = 'main'): Promise<void> {
    await p.evaluate((s: string) => document.querySelector(s)?.scrollIntoView({ block: 'center' }), montrer);
    if (CLICHES) await p.screenshot({ path: `${CLICHES}/${quoi}-${largeur}.png`, fullPage: true });
    const m = await p.evaluate(mesurer);
    expect([m.scrollWidth, m.chevauchements, m.ongletsHorsÉcran], `${quoi} à ${largeur} px`).toEqual([m.clientWidth, [], []]);
    if (largeur === 375) expect((await p.evaluate(mesurerLesCibles, 44, 8)).tropPetites, quoi).toEqual([]);
    expect(await p.evaluate(mesurerLeTexte, 12, 4.5), quoi).toEqual({ tropPetits: [], tropPâles: [] });
  }

  it.each([[375, 812], [1280, 900]])('5 à 8, 14, 16 et 21 · à %i px : la passkey d’un profil fait entrer un profil neuf, sans approbation ; rien ne part avant qu’elle soit donnée, et elle ne part jamais', async (largeur, hauteur) => {
    const { p, cdp, parties, secrets } = await onglet(largeur, hauteur);
    // Le premier appareil : une passkey, l'exemple, un relais.
    await p.goto(site.url, { waitUntil: 'load' });
    await titre(p, 'Protégez Tirelire sur cet appareil');
    // 5 · les deux chemins, au premier lancement.
    await tient(p, 'premier-lancement', largeur);
    await presser(p, 'Créer ma passkey');
    await titre(p, 'Gardez votre code de secours');
    const premierCode = await p.$eval('main .code', (e) => e.textContent!.trim());
    await presser(p, 'J’ai gardé ce code');
    await presser(p, "Charger l'exemple");
    await p.waitForFunction(() => [...document.querySelectorAll('h2')].some((h) => h.textContent === 'Tirelires'), { timeout: 20_000 });
    await synchronisation(p);
    await remplir(p, "Nom de l'appareil", 'Téléphone de la salle à manger');
    await presser(p, 'Enregistrer');
    expect(parties).toEqual([]);
    await presser(p, 'Inviter un autre appareil');
    await presser(p, 'Utiliser une autre adresse');
    await remplir(p, 'Adresse du relais', url);
    await presser(p, 'Utiliser ce relais');
    await lire(p, 'Invitation (texte)');
    await presser(p, 'Annuler l’invitation');
    // 14 · la passkey est dans la liste, et ce qu'elle vaut se dit.
    await presser(p, 'Synchroniser maintenant');
    await p.waitForSelector('[data-passkey="prete"]', { timeout: 30_000 }).catch(async () => { throw new Error(await p.evaluate(() => document.body.innerText)); });
    await tient(p, 'les-appareils', largeur, '[data-passkey]');

    // Un profil neuf : plus rien du site, la passkey a suivi.
    await p.goto('about:blank');
    await cdp.send('Storage.clearDataForOrigin', { origin: new URL(site.url).origin, storageTypes: 'all' });
    parties.length = 0;
    await p.goto(site.url, { waitUntil: 'load' });
    await titre(p, 'Protégez Tirelire sur cet appareil');
    await presser(p, 'J’ai déjà Tirelire ailleurs');
    await attendre(p, 'elle protégera aussi cet appareil');
    await tient(p, 'ailleurs', largeur);
    if (!(await p.evaluate(() => [...document.querySelectorAll('label')].some((l) => l.textContent?.includes('Adresse du relais'))))) await presser(p, 'Utiliser une autre adresse');
    await remplir(p, 'Adresse du relais', url);
    await tient(p, 'ailleurs-adresse', largeur);
    await pause(300);
    // 21 · rien n'est parti : ni à l'ouverture, ni l'adresse tapée ; ni tant que l'appareil n'est pas protégé.
    expect(parties).toEqual([]);
    await presser(p, 'Donner ma passkey');
    await titre(p, 'Gardez votre code de secours');
    await pause(300);
    expect(parties).toEqual([]);
    expect(await p.$eval('main .code', (e) => e.textContent!.trim())).not.toBe(premierCode);
    await presser(p, 'J’ai gardé ce code');
    // 6, 7, 8 · les données arrivent, sans qu'un autre appareil approuve.
    await attendre(p, 'Vos comptes sont là');
    await tient(p, 'arrivee', largeur, '[aria-label="Retrouver vos données par la passkey"]');
    await presser(p, 'Continuer');
    await p.waitForFunction(() => [...document.querySelectorAll('h2')].some((h) => h.textContent === 'Tirelires'), { timeout: 20_000 });

    // 21 · tout est allé aux salons du relais choisi, et jamais le secret de la passkey, sous aucune forme.
    expect(parties.length).toBeGreaterThan(0);
    expect(parties.filter((r) => !r.url.startsWith(`${url}/r/`))).toEqual([]);
    expect(secrets.length).toBeGreaterThan(0);
    for (const s of secrets) expect(parties.filter((r) => r.url.includes(s) || r.corps.includes(s))).toEqual([]);

    // 16 · radier celui qui a donné la passkey : la question des passkeys, puis celle qu'on coche.
    await synchronisation(p);
    await attendre(p, 'sans approbation');
    await p.waitForSelector('[aria-label="Radier Téléphone de la salle à manger"]');
    await tient(p, 'les-appareils-du-neuf', largeur, '.liste');
    await p.click('button[aria-label="Radier Téléphone de la salle à manger"]');
    await p.waitForSelector('input[name="porte"]');
    await tient(p, 'radier-la-question', largeur, 'fieldset');
    await p.click('input[name="porte"][value="oui"]');
    await p.waitForSelector('fieldset input[type="checkbox"]');
    await p.click('fieldset input[type="checkbox"]');
    await tient(p, 'radier-la-passkey', largeur, 'fieldset');
    await presser(p, 'Tout radier');
    await p.waitForSelector('[aria-label="Confirmer"]');
    await presser(p, 'Confirmer avec ma passkey', 3000).catch(() => {});
    await p.waitForSelector('[data-passkey="radiee"]', { timeout: 20_000 }).catch(async () => { throw new Error(await p.evaluate(() => document.body.innerText)); });
    await tient(p, 'passkey-radiee', largeur, '[data-passkey]');
    await p.close();
  }, 180_000);
});
