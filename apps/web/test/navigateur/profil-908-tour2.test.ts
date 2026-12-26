/**
 * #908, second tour, dans un vrai navigateur (point 14) : la demande de protéger abandonnée ne se retire pas, et la base se
 * fait attendre tant que l'autre page reste ouverte.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, preview, type Plugin, type PreviewServer } from 'vite';
import puppeteer, { type Browser, type BrowserContext, type Page } from 'puppeteer-core';
import { newRescueCode, type ProfileSecrets } from '@tirelire/core';
import { navigateur, RACINE } from '../harnais.js';
import { stockageBrut } from './garde.js';

const CODE = newRescueCode();

interface Application {
  page: string;
  ready: boolean;
  error?: string;
  enregistrementRefuse: boolean;
  ledger: { settings: { periodStartDay: number } };
  proteger(s: ProfileSecrets): Promise<void>;
  setSetting(cle: 'periodStartDay', jour: number): void;
  ecrireMaintenant(): Promise<boolean>;
}
type Fenetre = { __app: Application; __base?: IDBDatabase };
const ATTEINDRE: Plugin = {
  name: 'tirelire-test-908',
  enforce: 'pre',
  transform: (code, id) => (id.endsWith('/lib/state.svelte.ts') ? `${code}\n(globalThis as any).__app = app;` : undefined),
};

describe.skipIf(!navigateur)('[niveau 4] #908 · de vraies pages', () => {
  let serveur: PreviewServer;
  let chrome: Browser;
  let contexte: BrowserContext;
  let url: string;
  const sortie = mkdtempSync(join(tmpdir(), 'tirelire-908-'));
  beforeAll(async () => {
    await build({ root: RACINE, logLevel: 'error', plugins: [ATTEINDRE], build: { outDir: sortie, emptyOutDir: true } });
    serveur = await preview({ root: RACINE, logLevel: 'error', build: { outDir: sortie }, preview: { port: 0 } });
    url = `http://localhost:${(serveur.httpServer!.address() as { port: number }).port}/`;
    chrome = await puppeteer.launch({ executablePath: navigateur!, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  }, 120_000);
  afterAll(async () => {
    await chrome?.close();
    await serveur?.close();
    rmSync(sortie, { recursive: true, force: true });
  });
  beforeEach(async () => void (contexte = await chrome.createBrowserContext()));
  afterEach(async () => await contexte.close());

  const prete = (p: Page) => p.waitForFunction(() => ['active', 'attente'].includes((window as unknown as Fenetre).__app?.page) && ((window as unknown as Fenetre).__app.ready || !!(window as unknown as Fenetre).__app.error || (window as unknown as Fenetre).__app.page === 'attente'));
  async function ouvrir({ sansVerrous = false } = {}): Promise<Page> {
    const p = await contexte.newPage();
    if (sansVerrous) await p.evaluateOnNewDocument(() => Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined }));
    await p.goto(url, { waitUntil: 'load' });
    await prete(p);
    return p;
  }
  const saisir = (p: Page, jour: number) => p.evaluate((j) => (window as unknown as Fenetre).__app.setSetting('periodStartDay', j), jour);
  const jour = (p: Page) => p.evaluate(() => (window as unknown as Fenetre).__app.ledger.settings.periodStartDay);
  const enregistrer = (p: Page) => p.evaluate(() => (window as unknown as Fenetre).__app.ecrireMaintenant());
  /** Rend le refus, ou rien ; et le temps que cela a pris. */
  const proteger = (p: Page) =>
    p.evaluate(async (code) => {
      const debut = performance.now();
      const refus = await (window as unknown as Fenetre).__app.proteger({ code }).then(
        () => undefined,
        (e: Error) => e.message,
      );
      return { refus, duree: performance.now() - debut };
    }, CODE);
  /** Une page à la même adresse, qui n'est pas l'application. */
  async function aCote(): Promise<Page> {
    const p = await contexte.newPage();
    await p.goto(`${url}icon.svg`);
    return p;
  }
  /** La version précédente ouvre la base : le nom de l'erreur, ou rien ; la connexion reste ouverte. */
  const ouvrirCommeAvant = (p: Page) =>
    p.evaluate(
      () =>
        new Promise<string | undefined>((fin) => {
          const r = indexedDB.open('tirelire', 1);
          r.onupgradeneeded = () => r.result.createObjectStore('files');
          r.onsuccess = () => {
            (window as unknown as Fenetre).__base = r.result;
            fin(undefined);
          };
          r.onerror = () => fin(r.error!.name);
        }),
    );

  it.each([false, true])('14 · une page de la version précédente reste ouverte : on modifie, on recommence, chaque essai se refuse en dix secondes, et la modification se dit et s’enregistre quand elle se ferme (sans verrous : %s)', async (sansVerrous) => {
    const b = await ouvrir({ sansVerrous });
    await enregistrer(b);
    await b.close();
    const autre = await aCote();
    expect(await ouvrirCommeAvant(autre)).toBeUndefined();
    const c = await ouvrir({ sansVerrous });
    const refuser = async () => {
      const { refus, duree } = await proteger(c);
      expect(refus).toMatch(/Fermez ses autres pages/);
      expect(duree).toBeLessThan(10_000);
    };
    await refuser();
    await saisir(c, 17);
    await refuser();
    await c.waitForFunction(() => (window as unknown as Fenetre).__app.enregistrementRefuse, { timeout: 8000 });
    expect(await c.evaluate(() => document.body.textContent)).toContain('Vos dernières modifications ne sont pas enregistrées');
    expect(await c.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('tirelire/abri/')).length)).toBe(1);
    await refuser();
    await autre.close();
    await c.waitForFunction(() => !(window as unknown as Fenetre).__app.enregistrementRefuse, { timeout: 5000 });
    const { version, base, local } = await stockageBrut(c);
    expect(version).toBe(1);
    expect([...base.keys()].sort()).toEqual(['instance.json', 'ledger.sqlite', 'marque']);
    expect(Object.keys(local).filter((k) => k.startsWith('tirelire/abri/'))).toEqual([]);
    await c.reload({ waitUntil: 'load' });
    await prete(c);
    expect(await jour(c)).toBe(17);
    expect((await proteger(c)).refus).toBeUndefined();
    expect(await jour(c)).toBe(17);
  }, 90_000);
});
