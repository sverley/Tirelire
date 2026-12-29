// Harnais d'audit de #1004, dans le navigateur, hors registre : les points 8, 22 et 26 du « Fait quand », que l'issue nomme à sa ligne
// « Navigateur ». Tests du codeur retenus par l'auditeur. Le contenu de l'APK, servi à une page qui porte le pont d'Android, devant la
// banque simulée de #1000 ; et le site, avec son service worker. Tout y est inventé (D84).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { promisify } from 'node:util';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { allerÀ, cliquer, navigateur, ouvrirLExemple, ouvrirParLeCode, RACINE, siteDuLancement, type Site } from '../harnais.js';
import { APP, BanqueSimulee, op, PEM, RETOUR } from '../../../../packages/core/test/banque-simulee-1000.js';
import { mesurer } from './mesures.js';

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json' };
const NOM = 'Banque inventée';
let essai: string;
let chrome: Browser;
const serveurs: Server[] = [];

async function servir(dossier: string): Promise<Site> {
  const s = createServer((q, r) => {
    const nom = new URL(q.url!, 'http://x').pathname.slice(1) || 'index.html';
    try {
      r.writeHead(200, { 'content-type': TYPES[extname(nom)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(readFileSync(join(dossier, nom)));
    } catch {
      if (!r.headersSent) r.writeHead(404);
      r.end();
    }
  });
  await new Promise<void>((f) => s.listen(0, '127.0.0.1', f));
  serveurs.push(s);
  return { url: `http://127.0.0.1:${(s.address() as AddressInfo).port}/`, chrome, fermer: async () => undefined };
}
const montre = (page: Page, texte: string) =>
  page.waitForFunction((t: string) => document.body.innerText.includes(t), { timeout: 20_000 }, texte).catch(async () => {
    throw new Error(`« ${texte} » absent : ${(await page.evaluate(() => document.body.innerText)).slice(0, 1500)}`);
  });
async function geste(page: Page, bouton: string, dit: string) {
  expect(await cliquer(page, bouton), bouton).toBe(true);
  await montre(page, dit);
}
const remplir = (page: Page, etiquette: string, valeur: string) =>
  page.evaluate((l: string, v: string) => {
    const c = [...document.querySelectorAll('main label')].find((x) => x.textContent?.trim().startsWith(l))!.querySelector<HTMLInputElement | HTMLSelectElement>('input, select')!;
    c.value = v;
    for (const e of ['input', 'change']) c.dispatchEvent(new Event(e, { bubbles: true }));
  }, etiquette, valeur);
async function tient(page: Page, ou: string) {
  const m = await page.evaluate(mesurer);
  expect(m.clientWidth, ou).toBe(375);
  expect(m.scrollWidth, ou).toBeLessThanOrEqual(m.clientWidth);
  expect(m.chevauchements, ou).toEqual([]);
}

describe.skipIf(!navigateur)('[niveau 2] #1004 · dans le navigateur', () => {
  let site: Site;
  let dossierDuSite: string;
  let apk: Site;
  beforeAll(async () => {
    essai = mkdtempSync(join(tmpdir(), 'tirelire-1004-'));
    chrome = ouvrirParLeCode(await puppeteer.launch({ executablePath: navigateur!, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] }));
    const { NODE_ENV: _n, VITEST: _t, TIRELIRE_APK: _a, ...poste } = process.env;
    const construire = (nom: string, env: Record<string, string>) => promisify(execFile)('pnpm', ['exec', 'vite', 'build', '--outDir', join(essai, nom)], { cwd: RACINE, env: { ...poste, ...env } });
    await construire('apk', { TIRELIRE_APK: '1', TIRELIRE_SITE_URL: 'https://site.invalid/tirelire/' });
    dossierDuSite = join(essai, 'site');
    const partage = (await siteDuLancement())?.sortie;
    if (partage) cpSync(partage, dossierDuSite, { recursive: true });
    else await construire('site', {});
    apk = await servir(join(essai, 'apk'));
    site = await servir(dossierDuSite);
  });
  afterAll(async () => {
    await chrome?.close();
    for (const s of serveurs) s.close();
    if (essai) rmSync(essai, { recursive: true, force: true });
  });

  it('8, 22. à 375 px, de la mise en place à l’aperçu ; la demande se retrouve quand Android a rechargé l’application', async () => {
    const banque = new BanqueSimulee();
    banque.comptes = [{ hash: 'h-1', iban: 'FR7600000000000000000000001', name: 'M. ET MME INVENTÉS AU NOM TRÈS TRÈS LONG', operations: [op('2026-09-19', '-41.20', 'CARTE LIBRAIRIE INVENTEE AU LIBELLE SANS FIN')] }];
    // Android joue l'appel et le lien ; la page de la banque s'ouvre ailleurs, et l'application reste où elle est.
    const contexte = await chrome.createBrowserContext();
    const preparer = async (p: Page) => {
      await p.exposeFunction('__banque', async (o: { url: string; method: string; headers: Record<string, string>; data?: string }) => {
        const r = await banque.fetch(o.url, { method: o.method, headers: o.headers, ...(o.data === undefined ? {} : { body: o.data }), redirect: 'manual' });
        return { status: r.status, headers: {}, url: o.url, data: JSON.parse(await r.text()) };
      });
      await p.evaluateOnNewDocument(() => {
        const methode = (name: string, rtype: string) => ({ name, rtype });
        const w = window as any;
        w.androidBridge = {};
        w.Capacitor = {
          PluginHeaders: [
            { name: 'App', methods: [methode('addListener', 'callback'), methode('removeListener', 'callback'), methode('minimizeApp', 'promise'), methode('exitApp', 'promise')] },
            { name: 'CapacitorHttp', methods: [methode('request', 'promise')] },
          ],
          nativeCallback: (_p: string, faire: string, o: { eventName: string }, rappel: unknown) => {
            if (faire === 'addListener' && o.eventName === 'appUrlOpen') w.__lien = rappel;
            return o.eventName;
          },
          nativePromise: async (plugin: string, _f: string, o: unknown) => (plugin === 'CapacitorHttp' ? w.__banque(o) : {}),
        };
      });
    };
    const ouvertes: string[] = [];
    // Le contexte de `ouvrirLExemple` est le sien : le pont se pose sur chaque page qu'il ouvre.
    const neuve = contexte.newPage.bind(contexte);
    contexte.newPage = async () => {
      const p = await neuve();
      await preparer(p);
      await p.setRequestInterception(true);
      p.on('request', (r) => {
        if (new URL(r.url()).hostname !== 'banque.invalid') return void r.continue();
        ouvertes.push(r.url());
        void r.respond({ status: 204 });
      });
      return p;
    };
    const page = await ouvrirLExemple({ ...apk, chrome: { createBrowserContext: async () => contexte } as unknown as Browser });

    await allerÀ(page, 'Import');
    await tient(page, 'Import');
    await geste(page, 'Mettre en place', 'Restriction of Use');
    expect(await page.evaluate(() => [...document.querySelectorAll('main input')].map((c) => (c as HTMLInputElement).value))).toContain('https://site.invalid/tirelire/banque.html');
    await tient(page, 'la mise en place');
    await remplir(page, 'Adresse de retour', RETOUR);
    const cle = join(essai, `${APP}.pem`);
    writeFileSync(cle, PEM);
    await ((await page.$('main input[type="file"]')) as unknown as { uploadFile(c: string): Promise<void> }).uploadFile(cle);
    await montre(page, 'Lu :');
    await geste(page, 'Enregistrer', 'J’accepte');
    await tient(page, 'l’avertissement');
    await geste(page, 'J’accepte', 'Voir les banques');
    await geste(page, 'Voir les banques', 'Nom de la banque');
    await tient(page, 'les banques');
    await geste(page, NOM, 'Avant d’aller chez');
    await tient(page, 'le départ');
    await geste(page, 'Aller chez', 's’est ouverte dans votre navigateur');
    expect(ouvertes).toEqual(['https://banque.invalid/accord?id=1']);

    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForFunction(() => !!(window as any).__lien, { timeout: 15_000 });
    await page.evaluate((url: string) => (window as any).__lien({ url }), `tirelire://banque?adresse=${encodeURIComponent(banque.retour())}`);
    await montre(page, 'Vous revenez de');
    await tient(page, 'le retour');
    await geste(page, 'Finir l’accord', 'a donné son accord');
    const principal = await page.evaluate(() => [...document.querySelectorAll<HTMLOptionElement>('main label select option')].find((o) => o.value === 'acc-principal')?.value);
    await remplir(page, 'M. ET MME', principal!);
    await tient(page, 'les comptes');
    await allerÀ(page, 'Import');
    await geste(page, 'Lire la banque', 'Ce que la banque a donné');
    await montre(page, 'Importer 1');
    await tient(page, 'l’aperçu');
    await page.close();
  });

  it('22, 26. la page de retour tient en 375 px, et le serveur la sert malgré le service worker ; les données restent', async () => {
    const page = await ouvrirLExemple(site);
    const refus: string[] = [];
    page.on('console', (m) => void (/^(error|warn)/.test(m.type()) && refus.push(m.text())));
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, { timeout: 15_000 });
    const solde = await page.evaluate(() => (document.querySelector('main') as HTMLElement).innerText);

    // `goto` attend l'application ; cette page n'en est pas une.
    const aller = async (suite: string) => {
      await Promise.all([page.waitForNavigation(), page.evaluate((a: string) => void (location.href = a), `${site.url}banque.html${suite}`)]);
    };
    await aller('?state=abc&code=code-invente');
    await montre(page, 'La banque a donné son accord');
    await tient(page, 'la page de retour');
    const viseur = await page.evaluate(() => [...document.querySelectorAll('a, button')].map((e) => e.getBoundingClientRect().height));
    expect(Math.min(...viseur)).toBeGreaterThanOrEqual(44);
    await aller('?error=server_error&error_description=' + 'motif-sans-espace'.repeat(12));
    await montre(page, 'n’a pas abouti');
    await tient(page, 'le motif long');

    // Corrigée au serveur, elle se voit aussitôt : personne ne l'a gardée.
    const fichier = join(dossierDuSite, 'banque.html');
    writeFileSync(fichier, readFileSync(fichier, 'utf8').replace('Copier l’adresse', 'Copier l’adresse corrigée'));
    await aller('?state=abc&code=autre-code');
    await montre(page, 'Copier l’adresse corrigée');
    expect(refus).toEqual([]);

    await page.goto(site.url, { waitUntil: 'networkidle0' });
    expect(await page.evaluate(() => (document.querySelector('main') as HTMLElement).innerText)).toBe(solde);
    await page.close();
  });
});
