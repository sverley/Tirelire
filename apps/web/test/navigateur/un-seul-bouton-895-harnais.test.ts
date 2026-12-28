/**
 * Harnais d'audit de #895, au navigateur : point 12, le bouton de l'en-tête et sa liste sur un téléphone (D54, D55, C9), avec trente patrons aux noms
 * longs, liste fermée puis ouverte, en clair et en sombre. Données inventées (D84).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, preview, type Plugin, type PreviewServer } from 'vite';
import puppeteer, { type Browser } from 'puppeteer-core';
import { exampleLedger, type ReportPattern } from '@tirelire/core';
import { allerÀ, choisirLecture, navigateur, ouvrirParLeCode, RACINE } from '../harnais.js';
import { mesurer, mesurerLeTexte, mesurerLesCibles } from './mesures.js';

const TRENTE: ReportPattern[] = Array.from({ length: 30 }, (_, i) => ({
  id: `p${i}`,
  name: `Patron ${i} au nom vraiment très long pour la maison de campagne et ses travaux d’entretien`,
  description: 'Une phrase inventée qui dit, assez longuement, à quoi ce patron répond.',
  blocks: [],
  origin: { kind: 'personal' },
}));

const ATTEINDRE: Plugin = {
  name: 'tirelire-test-895',
  enforce: 'pre',
  transform(code, id) {
    if (id.endsWith('/lib/state.svelte.ts')) return `${code}\n(globalThis as any).__app = app;`;
    if (id.endsWith('/lib/rapport/patrons.svelte.ts')) return `${code}\n(globalThis as any).__patrons = patrons;`;
    return undefined;
  },
};

describe.skipIf(!navigateur)('[niveau 1] #895 · point 12 — se lire partout', () => {
  let serveur: PreviewServer;
  let chrome: Browser;
  let sortie: string;
  beforeAll(async () => {
    sortie = mkdtempSync(join(tmpdir(), 'tirelire-895-'));
    await build({ root: RACINE, logLevel: 'error', plugins: [ATTEINDRE], build: { outDir: sortie, emptyOutDir: true } });
    serveur = await preview({ root: RACINE, logLevel: 'error', build: { outDir: sortie }, preview: { port: 0 } });
    chrome = ouvrirParLeCode(await puppeteer.launch({ executablePath: navigateur!, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] }));
  }, 120_000);
  afterAll(async () => {
    await chrome?.close();
    await serveur?.close();
    rmSync(sortie, { recursive: true, force: true });
  });

  it.each([320, 375].flatMap((l) => ['light', 'dark'].map((theme) => ({ l, theme }))))('bouton, liste et lectures à $l px, $theme', async ({ l, theme }) => {
    const page = await (await chrome.createBrowserContext()).newPage();
    await page.setViewport({ width: l, height: 812, isMobile: true, hasTouch: true });
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }]);
    await page.goto(`http://localhost:${(serveur.httpServer!.address() as { port: number }).port}/`, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => !!document.querySelector('.tabbar') && !document.body.textContent?.includes('Ouverture de la base'));
    await page.evaluate(async (ledger, miens) => {
      const f = window as unknown as { __app: { replaceWith(x: unknown): Promise<void> }; __patrons: { miens: unknown } };
      await f.__app.replaceWith(ledger);
      f.__patrons.miens = miens;
    }, exampleLedger() as never, TRENTE as never);
    await allerÀ(page, 'Bilan');
    const verifier = async () => {
      const m = await page.evaluate(mesurer);
      expect(m.scrollWidth, 'défile en largeur').toBeLessThanOrEqual(l);
      expect(m.chevauchements).toEqual([]);
      expect((await page.evaluate(mesurerLesCibles, 44, 12)).tropPetites).toEqual([]);
      expect(await page.evaluate(mesurerLeTexte, 12, 4.5)).toEqual({ tropPetits: [], tropPâles: [] });
    };
    const ouvrirOuFermer = async () => {
      await page.evaluate(() => document.querySelector<HTMLElement>('main [data-bilan-affiche]')!.click());
      await new Promise((r) => setTimeout(r, 200));
    };
    await verifier();
    await ouvrirOuFermer();
    expect(await page.evaluate(() => document.querySelectorAll('[data-patron]').length)).toBe(34);
    await verifier();
    await ouvrirOuFermer();
    for (const titre of ['Où j’en suis', 'À ajuster', 'Ce qui a été dépensé']) {
      expect(await choisirLecture(page, titre)).toBe(true);
      await ouvrirOuFermer();
      await verifier();
      await ouvrirOuFermer();
    }
    await page.close();
  });
});
