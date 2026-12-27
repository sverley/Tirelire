/**
 * Harnais d'audit de #908, second fichier : C4 et C8, niveau 0, au registre — les points que l'issue nomme à sa ligne
 * « Navigateur : », composé des tests du codeur. Dans un vrai navigateur : ce que de vraies pages, de vraies connexions à la base et un vrai `localStorage` font
 * seuls — la saisie à la fermeture (point 3), une page qui empêche de protéger (point 14), la version précédente sur un
 * appareil protégé (points 16 et 17). Le site est construit avec de quoi appeler l'application, qu'aucun écran n'appelle.
 *
 * La version précédente est tenue ici par ce qu'elle fait de la base : elle l'ouvre sous le numéro 1, et ne ferme pas sa
 * connexion quand on le lui demande (`openIdb`, `jeux.ts`, avant #908).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, preview, type Plugin, type PreviewServer } from 'vite';
import puppeteer, { type Browser, type BrowserContext, type Page } from 'puppeteer-core';
import { newRescueCode, type ProfileSecrets } from '@tirelire/core';
import { navigateur, RACINE } from '../harnais.js';
import { ecrireBrut, stockageBrut } from './garde.js';

const CODE = newRescueCode();
const FOIS = Number(process.env['FOIS'] ?? 5);
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Application {
  page: string;
  ready: boolean;
  error?: string;
  enregistrementRefuse: boolean;
  ledger: { settings: { periodStartDay: number } };
  proteger(s: ProfileSecrets): Promise<void>;
  ouvrirProfil(s: { code: string }): Promise<void>;
  setSetting(cle: 'periodStartDay', jour: number): void;
  ecrireMaintenant(): Promise<boolean>;
}
type Fenetre = { __app: Application; __base?: IDBDatabase };
const ATTEINDRE: Plugin = {
  name: 'tirelire-test-908',
  enforce: 'pre',
  transform: (code, id) => (id.endsWith('/lib/state.svelte.ts') ? `${code}\n(globalThis as any).__app = app;` : undefined),
};

describe.skipIf(!navigateur)('[niveau 0] C4 · #908 · de vraies pages', () => {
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

  /** Ce qui se gardait en clair avant les écrans de la protection (#909) : ils sont laissés de côté, par des méthodes privées qu'aucun geste n'appelle. */
  const sansEcrans = async (p: Page) => {
    await p.waitForFunction(() => ((window as unknown as Fenetre).__app?.page as string) === 'protection');
    await p.evaluate(async () => {
      const app = (window as unknown as Fenetre).__app as unknown as { page: string; choisirLeJeu(): Promise<void>; entrer(): Promise<void> };
      app.page = 'ouverture';
      await app.choisirLeJeu();
      await app.entrer();
    });
  };
  async function ouvrir({ sansVerrous = false } = {}): Promise<Page> {
    const p = await contexte.newPage();
    if (sansVerrous) await p.evaluateOnNewDocument(() => Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined }));
    await p.goto(url, { waitUntil: 'load' });
    await sansEcrans(p);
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
  const deverrouiller = (p: Page) => p.evaluate((code) => (window as unknown as Fenetre).__app.ouvrirProfil({ code }), CODE);
  const figer = async (p: Page, state: 'frozen' | 'active') => {
    const cdp = await p.createCDPSession();
    await cdp.send('Page.setWebLifecycleState', { state });
    await cdp.detach();
  };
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

  it('3 · une saisie suivie aussitôt d’un rechargement, ou d’une fermeture, est là quand le profil se rouvre', async () => {
    let p = await ouvrir();
    expect((await proteger(p)).refus).toBeUndefined();
    const perdues: number[] = [];
    for (let i = 1; i <= FOIS; i++) {
      await saisir(p, i);
      await p.reload({ waitUntil: 'load' });
      await sansEcrans(p);
      expect(await p.evaluate(() => (window as unknown as Fenetre).__app.error)).toMatch(/sont protégées/);
      await deverrouiller(p);
      if ((await jour(p)) !== i) perdues.push(i);
      await saisir(p, i + 10);
      const suite = await ouvrir();
      const partie = new Promise((fin) => p.once('close', fin));
      await p.close({ runBeforeUnload: true });
      await partie;
      p = suite;
      await deverrouiller(p);
      if ((await jour(p)) !== i + 10) perdues.push(i + 10);
    }
    expect(perdues).toEqual([]);
    const brut = await stockageBrut(p);
    expect([...brut.base.keys()].every((c) => String(c).startsWith('profil/'))).toBe(true);
  }, 120_000);

  it.each([
    ['figée', false],
    ['figée, sans verrous', true],
    ['de la version précédente', false],
    ['de la version précédente, sans verrous', true],
  ])('14 · une page %s fait refuser en moins de dix secondes, une fois puis deux ; rien ne change quand elle se ferme, sauf la modification faite entre-temps, qui se disait et s’enregistre', async (genre, sansVerrous) => {
    const b = await ouvrir({ sansVerrous });
    await saisir(b, 17);
    await enregistrer(b);
    await b.close();
    let autre: Page;
    if (genre.startsWith('figée')) {
      autre = await ouvrir({ sansVerrous });
      await figer(autre, 'frozen');
    } else {
      autre = await aCote();
      expect(await ouvrirCommeAvant(autre)).toBeUndefined();
    }
    const c = await ouvrir({ sansVerrous });
    // Tenue par la page figée, la main manque à celle-ci : rien ne s'y saisit.
    const active = await c.evaluate(() => (window as unknown as Fenetre).__app.ready);
    expect(active).toBe(genre !== 'figée');
    for (const modifier of [active, false]) {
      const { refus, duree } = await proteger(c);
      expect(refus).toMatch(/Fermez ses autres pages/);
      expect(duree).toBeLessThan(10_000);
      if (modifier) await saisir(c, 18);
    }
    if (active) {
      await c.waitForFunction(() => (window as unknown as Fenetre).__app.enregistrementRefuse, { timeout: 8000 });
      expect(await c.evaluate(() => document.body.textContent)).toContain('Vos dernières modifications ne sont pas enregistrées');
      expect(await c.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('tirelire/abri/')).length)).toBe(1);
    }
    if (genre.startsWith('figée')) await figer(autre, 'active');
    await autre.close();
    await c.waitForFunction(() => !(window as unknown as Fenetre).__app.enregistrementRefuse, { timeout: 8000 });
    await pause(500);
    const { version, base } = await stockageBrut(c);
    expect(version).toBe(1);
    expect([...base.keys()].sort()).toEqual(['instance.json', 'ledger.sqlite', 'marque']);
    await c.reload({ waitUntil: 'load' });
    await sansEcrans(c);
    expect(await jour(c)).toBe(active ? 18 : 17);
    expect((await proteger(c)).refus).toBeUndefined();
    await c.waitForFunction(() => (window as unknown as Fenetre).__app.ready);
    expect(await jour(c)).toBe(active ? 18 : 17);
  }, 90_000);

  it('16, 17 · la version précédente n’ouvre plus la base ; l’abri qu’une de ses pages laisse en clair se reprend s’il s’applique, et s’efface', async () => {
    const p = await ouvrir();
    await saisir(p, 8);
    await enregistrer(p);
    const { base: avant } = await stockageBrut(p);
    // Ce qu'une page restée ouverte sans tenir la base mettrait à l'abri en se fermant : pris ici avant de protéger.
    const abri = await p.evaluate(() => {
      (window as unknown as Fenetre).__app.setSetting('periodStartDay', 17);
      window.dispatchEvent(new Event('pagehide'));
      const cle = Object.keys(localStorage).find((c) => c.startsWith('tirelire/abri/'))!;
      return { cle, texte: localStorage.getItem(cle)! };
    });
    await enregistrer(p);
    // L'état sur lequel il s'applique, remis comme si l'enregistrement n'avait pas abouti.
    await p.goto(`${url}icon.svg`);
    await ecrireBrut(p, [...avant] as Array<[string, unknown]>);
    await p.goto(url, { waitUntil: 'load' });
    await sansEcrans(p);
    expect(await jour(p)).toBe(8);
    expect((await proteger(p)).refus).toBeUndefined();
    const avantLAncienne = await stockageBrut(p);
    const ancienne = await aCote();
    expect(await ouvrirCommeAvant(ancienne)).toBe('VersionError');
    expect(await stockageBrut(p)).toEqual(avantLAncienne);
    const poser = (nom: string, texte: string) => ancienne.evaluate((n, t) => localStorage.setItem(n, t), nom, texte);
    await poser(abri.cle, abri.texte);
    await poser('tirelire/abri/perime', JSON.stringify({ ...JSON.parse(abri.texte), marques: ['autre'], instance: '{"periodStartDay":"perdu"}' }));
    await p.reload({ waitUntil: 'load' });
    await sansEcrans(p);
    expect(Object.keys((await stockageBrut(p)).local)).toContain(abri.cle);
    await deverrouiller(p);
    expect(await jour(p)).toBe(17);
    const fin = await stockageBrut(p);
    expect(Object.keys(fin.local).filter((c) => c.startsWith('tirelire/abri/'))).toEqual([]);
  }, 60_000);
});
