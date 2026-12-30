/**
 * Harnais d'audit de #1044 (4/4), dans le navigateur.
 *
 * #1044, dans le navigateur (C9) : les courbes d'« Où j'en suis », détails ouverts, sur un téléphone (point 12), et le
 * contraste de leurs deux traits et du repère (point 11), sur l'exemple et sur le fichier inventé.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, preview, type Plugin, type PreviewServer } from 'vite';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { exampleLedger, JOUR_DE_L_EXEMPLE, type Ledger } from '@tirelire/core';
import { LECTURE, dansLeTemps } from '../../../../packages/core/test/soldes-1044-donnees.js';
import { allerÀ, choisirLecture, navigateur, ouvrirParLeCode, RACINE } from '../harnais.js';
import { mesurer, mesurerLeTexte } from './mesures.js';

type Fenetre = { __app: { replaceWith(l: Ledger): Promise<void>; asOf: string } };
const ATTEINDRE: Plugin = {
  name: 'tirelire-test-1044',
  enforce: 'pre',
  transform: (code, id) => (id.endsWith('/lib/state.svelte.ts') ? `${code}\n(globalThis as any).__app = app;` : undefined),
};

/** Les tracés dont la couleur ne tient pas 3:1 sur leur fond, et les textes d'un graphique qui se recouvrent. */
function mesurerLesTraces() {
  const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
  const lum = (c: number[]) => {
    const [r, v, b] = c.map((x) => (x / 255 <= 0.03928 ? x / 255 / 12.92 : ((x / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * v! + 0.0722 * b!;
  };
  const fond = (el: Element) => {
    for (let n = el.parentElement; n; n = n.parentElement) {
      const c = rgb(getComputedStyle(n).backgroundColor);
      if ((c[3] ?? 1) > 0.05) return c.slice(0, 3);
    }
    return [255, 255, 255];
  };
  const pales: string[] = [];
  const voir = (el: Element, couleur: string) => {
    const [a, b] = [lum(rgb(couleur).slice(0, 3)), lum(fond(el))];
    const c = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (c < 3) pales.push(`${el.getAttribute('class')} ${c.toFixed(2)}`);
  };
  for (const el of document.querySelectorAll('main .trace.plein')) voir(el, getComputedStyle(el).backgroundColor);
  for (const el of document.querySelectorAll('main .trace.hachure, main .trace.creux')) voir(el, getComputedStyle(el).borderTopColor);
  for (const el of document.querySelectorAll('main .zero.trait')) voir(el, getComputedStyle(el).borderBottomColor);
  for (const el of document.querySelectorAll('main .repere.trait')) voir(el, getComputedStyle(el).borderLeftColor);
  for (const el of document.querySelectorAll('main svg [class^="ligne"]')) voir(el.closest('svg')!, getComputedStyle(el).stroke);
  const recouvertes: string[] = [];
  for (const g of document.querySelectorAll('main [data-graphique]')) {
    const boites = [...g.querySelectorAll('.axe span, .bouts span, .zero-nom')].map((e) => {
      const plage = document.createRange();
      plage.selectNodeContents(e);
      return { e, r: plage.getBoundingClientRect() };
    });
    boites.forEach((a, i) => boites.slice(i + 1).forEach((b) => {
      if (a.r.left < b.r.right - 0.5 && b.r.left < a.r.right - 0.5 && a.r.top < b.r.bottom - 0.5 && b.r.top < a.r.bottom - 0.5) recouvertes.push(`${a.e.textContent} / ${b.e.textContent}`);
    }));
  }
  return { pales: [...new Set(pales)], recouvertes, traces: document.querySelectorAll('main [data-graphique]').length };
}

describe.skipIf(!navigateur)('[niveau 3] C9 · #1044 · les courbes sur un téléphone (points 11 et 12)', () => {
  let serveur: PreviewServer;
  let chrome: Browser;
  const sortie = mkdtempSync(join(tmpdir(), 'tirelire-1044-'));
  beforeAll(async () => {
    await build({ root: RACINE, logLevel: 'error', plugins: [ATTEINDRE], build: { outDir: sortie, emptyOutDir: true } });
    serveur = await preview({ root: RACINE, logLevel: 'error', build: { outDir: sortie }, preview: { port: 0 } });
    chrome = ouvrirParLeCode(await puppeteer.launch({ executablePath: navigateur!, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] }));
  }, 120_000);
  afterAll(async () => {
    await chrome?.close();
    await serveur?.close();
    rmSync(sortie, { recursive: true, force: true });
  });

  async function ouvrir(largeur: number, theme: string, ledger: Ledger, jour: string): Promise<Page> {
    const page = await (await chrome.createBrowserContext()).newPage();
    await page.setViewport({ width: largeur, height: 812, isMobile: true, hasTouch: true });
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }]);
    await page.goto(`http://localhost:${(serveur.httpServer!.address() as { port: number }).port}/`, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => !!document.querySelector('.tabbar') && !document.body.textContent?.includes('Ouverture de la base'));
    await page.evaluate(async (l, j) => {
      const f = window as unknown as Fenetre;
      await f.__app.replaceWith(l);
      f.__app.asOf = j;
    }, ledger as never, jour);
    return page;
  }

  const CAS = [['l’exemple', exampleLedger, JOUR_DE_L_EXEMPLE], ['le fichier inventé', dansLeTemps, LECTURE]] as const;
  it.each(CAS.flatMap(([nom, faire, jour]) => [320, 375].flatMap((l) => ['light', 'dark'].map((theme) => ({ nom, faire, jour, l, theme })))))('$nom, à $l px, $theme', async ({ nom, faire, jour, l, theme }) => {
    const page = await ouvrir(l, theme, faire(), jour);
    await allerÀ(page, 'Bilan');
    await choisirLecture(page, 'Où j’en suis');
    for (const periode of [0, 1]) {
      await page.evaluate((i) => document.querySelectorAll<HTMLButtonElement>('main .actions button[aria-pressed]')[i]!.click(), periode);
      await page.evaluate(() => document.querySelectorAll('main details').forEach((d) => ((d as HTMLDetailsElement).open = true)));
      await page.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>('main button[aria-expanded="false"]')].filter((b) => b.textContent!.startsWith('Détail')).forEach((b) => b.click()));
      await page.waitForSelector('[data-solde-prevu]');
      if (process.env['CLICHES']) await page.screenshot({ path: `${process.env['CLICHES']}/${nom === 'l’exemple' ? 'exemple' : 'invente'}-${periode}-${l}-${theme}.png`, fullPage: true });
      const m = await page.evaluate(mesurer);
      expect(m.scrollWidth, 'la page défile en largeur').toBeLessThanOrEqual(l);
      expect(m.chevauchements).toEqual([]);
      expect(await page.evaluate(mesurerLeTexte, 12, 4.5)).toEqual({ tropPetits: [], tropPâles: [] });
      const traces = await page.evaluate(mesurerLesTraces);
      expect(traces).toMatchObject({ pales: [], recouvertes: [] });
      expect(await page.$$eval('.ligne-lecture', (e) => e.length)).toBeGreaterThan(2);
      expect(await page.$$eval('[data-solde-prevu] [data-graphique]', (g) => g.filter((x) => x.closest('button, a')).length)).toBe(0);
    }
    await page.close();
  });
});
