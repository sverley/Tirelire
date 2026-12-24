/**
 * Harnais d'audit de #733 (2/2) — composer un patron sur un téléphone (point 15, C9), ce qui ne se mesure que dans
 * un navigateur : à 320 et 375 px, noms longs et vingt blocs, données inventées (D84).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, preview, type Plugin, type PreviewServer } from 'vite';
import puppeteer, { type Browser } from 'puppeteer-core';
import type { Ledger } from '@tirelire/core';
import { RACINE, allerÀ, cliquer, navigateur } from '../harnais.js';
import { JOUR, pireCas } from '../rapport-629-donnees.js';
import { mesurer, mesurerLeTexte, mesurerLesCibles } from './mesures.js';

const LONG = 'de la maison familiale et de ses dépendances anticonstitutionnellement';
function vingt(): Ledger {
  const l = pireCas();
  const ids = ['durationTotals', 'categorySpending', 'tirelireTransfers', 'upcomingDueDates', 'standingTransfers'];
  l.reportTemplates = [{ id: 'p', name: `Patron ${LONG}`, description: `Phrase ${LONG}`, blocks: Array.from({ length: 20 }, (_, i) => ({ block: ids[i % ids.length]! })) }];
  l.reportTemplates.push({ id: 'q', name: `Lié ${LONG}`, follows: 'general' });
  return l;
}

type Fenetre = { __app: { replaceWith(l: Ledger): Promise<void>; asOf: string } };
const ATTEINDRE: Plugin = {
  name: 'tirelire-test-733',
  enforce: 'pre',
  transform(code, id) {
    if (id.endsWith('/lib/state.svelte.ts')) return `${code}\n(globalThis as any).__app = app;`;
    return undefined;
  },
};

describe.skipIf(!navigateur)('[niveau 1] C9 · #733 · composer sur un téléphone (point 15)', () => {
  let serveur: PreviewServer;
  let chrome: Browser;
  const sortie = mkdtempSync(join(tmpdir(), 'tirelire-733-'));
  beforeAll(async () => {
    await build({ root: RACINE, logLevel: 'error', plugins: [ATTEINDRE], build: { outDir: sortie, emptyOutDir: true } });
    serveur = await preview({ root: RACINE, logLevel: 'error', build: { outDir: sortie }, preview: { port: 0 } });
    chrome = await puppeteer.launch({ executablePath: navigateur!, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  }, 120_000);
  afterAll(async () => {
    await chrome?.close();
    await serveur?.close();
    rmSync(sortie, { recursive: true, force: true });
  });

  it.each([320, 375].flatMap((l) => ['light', 'dark'].map((theme) => ({ l, theme }))))('patron, panneau et liste, à $l px, $theme', async ({ l, theme }) => {
    const page = await (await chrome.createBrowserContext()).newPage();
    await page.setViewport({ width: l, height: 812, isMobile: true, hasTouch: true });
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }]);
    await page.goto(`http://localhost:${(serveur.httpServer!.address() as { port: number }).port}/`, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => !!document.querySelector('.tabbar') && !document.body.textContent?.includes('Ouverture de la base'));
    await page.evaluate(async (ledger, jour) => {
      const f = window as unknown as Fenetre;
      await f.__app.replaceWith(ledger);
      f.__app.asOf = jour;
      localStorage.setItem('tirelire.blocsVus.q', '[]');
    }, vingt() as never, JOUR);
    await allerÀ(page, 'Bilan');
    expect(await cliquer(page, 'Ce qu’il faut mettre en place à la banque')).toBe(true);
    const verifier = async () => {
      const m = await page.evaluate(mesurer);
      expect(m.scrollWidth, 'défile en largeur').toBeLessThanOrEqual(l);
      expect(m.chevauchements).toEqual([]);
      expect((await page.evaluate(mesurerLesCibles, 44, 12)).tropPetites).toEqual([]);
      expect(await page.evaluate(mesurerLeTexte, 12, 4.5)).toEqual({ tropPetits: [], tropPâles: [] });
    };
    const presser = async (s: string) => {
      await page.evaluate((q) => document.querySelector<HTMLElement>(q)!.click(), s);
      await new Promise((r) => setTimeout(r, 150));
    };
    for (const id of ['q', 'p']) {
      await presser('main button[data-patron-lu]');
      await verifier();
      await presser(`[data-patron="${id}"]`);
      await verifier();
    }
    await presser('[data-gestes-patron] button');
    expect(await page.evaluate(() => document.querySelectorAll('[data-bloc-compose]').length)).toBe(20);
    await verifier();
    await page.close();
  });
});
