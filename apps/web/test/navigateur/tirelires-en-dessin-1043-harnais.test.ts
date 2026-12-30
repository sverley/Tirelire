/**
 * Harnais d'audit de #1043 (3/3), dans le navigateur (C9) : la place des barres de l'accueil (point 11), leur lisibilité sur un
 * téléphone (point 14) et le contraste des tracés (point 13), sur l'exemple et sur le fichier inventé.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, preview, type Plugin, type PreviewServer } from 'vite';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { exampleLedger, JOUR_DE_L_EXEMPLE, type Ledger } from '@tirelire/core';
import { enDessin } from '../../../../packages/core/test/tirelires-en-dessin-1043-donnees.js';
import { allerÀ, choisirLecture, navigateur, ouvrirParLeCode, RACINE } from '../harnais.js';
import { mesurer, mesurerLeTexte } from './mesures.js';

type Fenetre = { __app: { replaceWith(l: Ledger): Promise<void>; asOf: string } };
const ATTEINDRE: Plugin = {
  name: 'tirelire-test-1043',
  enforce: 'pre',
  transform: (code, id) => (id.endsWith('/lib/state.svelte.ts') ? `${code}\n(globalThis as any).__app = app;` : undefined),
};

/** Les tracés dont la couleur ne tient pas 3:1 sur leur piste. */
function mesurerLesTraces() {
  const lum = (c: string) => {
    const [r, v, b] = (c.match(/[\d.]+/g) ?? []).map(Number).map((x) => (x / 255 <= 0.03928 ? x / 255 / 12.92 : ((x / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * v! + 0.0722 * b!;
  };
  const traces = [...document.querySelectorAll('main .piste .plein, main .piste .creux')].map((e) => {
    const s = getComputedStyle(e);
    const [a, b] = [lum(e.classList.contains('plein') ? s.backgroundColor : s.borderTopColor), lum(getComputedStyle(e.parentElement!).backgroundColor)];
    const [r, p] = [e.getBoundingClientRect(), e.parentElement!.getBoundingClientRect()];
    return { genre: e.classList[1], contraste: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), dedans: r.left >= p.left - 0.5 && r.right <= p.right + 0.5, auBout: Math.abs(r.right - p.right) < 0.5 };
  });
  return traces;
}

/** La place de chaque ligne de tirelire, avec et sans sa barre. */
function mesurerLAccueil() {
  const h = (e: Element) => e.getBoundingClientRect().height;
  const main = document.querySelector('.accueil')!;
  const lignes = [...main.querySelectorAll('[data-tirelire]')].map((e) => {
    const reuni = e.querySelector<HTMLElement>('[data-reuni]');
    const avec = h(e);
    const p = reuni?.querySelector('p');
    const lignesDeTexte = p ? Math.round(h(p) / parseFloat(getComputedStyle(p).lineHeight)) : 0;
    const coupe = p ? p.scrollWidth > p.clientWidth || p.scrollHeight > p.clientHeight + 1 : false;
    if (reuni) reuni.style.display = 'none';
    const sans = h(e);
    if (reuni) reuni.style.display = '';
    return { id: (e as HTMLElement).dataset['tirelire']!, barre: !!reuni, avec, sans, lignesDeTexte, coupe };
  });
  const toutes = [...main.querySelectorAll('.ligne')];
  return {
    lignes,
    premiere: main.querySelector('[data-tirelire]')!.getBoundingClientRect().top + window.scrollY,
    total: toutes.at(-1)!.getBoundingClientRect().bottom - main.querySelector('h2')!.getBoundingClientRect().top,
    bornes: main.querySelectorAll('[data-tirelire], [data-compte]').length,
  };
}

describe.skipIf(!navigateur)('[niveau 1] C9 · #1043 · les barres sur un téléphone (points 11, 13 et 14)', () => {
  let serveur: PreviewServer;
  let chrome: Browser;
  const sortie = mkdtempSync(join(tmpdir(), 'tirelire-1043-'));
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

  async function ouvrir(largeur: number, theme: string, ledger: Ledger): Promise<Page> {
    const page = await (await chrome.createBrowserContext()).newPage();
    await page.setViewport({ width: largeur, height: 812, isMobile: true, hasTouch: true });
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }]);
    await page.goto(`http://localhost:${(serveur.httpServer!.address() as { port: number }).port}/`, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => !!document.querySelector('.tabbar') && !document.body.textContent?.includes('Ouverture de la base'));
    await page.evaluate(async (l, j) => {
      const f = window as unknown as Fenetre;
      await f.__app.replaceWith(l);
      f.__app.asOf = j;
    }, ledger as never, JOUR_DE_L_EXEMPLE);
    return page;
  }

  const CAS = [['l’exemple', exampleLedger], ['le fichier inventé', enDessin]] as const;
  it.each(CAS.flatMap(([nom, faire]) => [320, 375].flatMap((l) => ['light', 'dark'].map((theme) => ({ nom, faire, l, theme })))))('$nom, à $l px, $theme', async ({ nom, faire, l, theme }) => {
    const page = await ouvrir(l, theme, faire());
    const mesures = async (ecran: string) => {
      await page.evaluate(() => document.querySelectorAll('main details').forEach((d) => ((d as HTMLDetailsElement).open = true)));
      if (process.env['CLICHES']) await page.screenshot({ path: `${process.env['CLICHES']}/${nom === 'l’exemple' ? 'exemple' : 'invente'}-${ecran}-${l}-${theme}.png`, fullPage: true });
      const m = await page.evaluate(mesurer);
      expect(m.scrollWidth, `${ecran} défile en largeur`).toBeLessThanOrEqual(l);
      expect(m.chevauchements, ecran).toEqual([]);
      expect(await page.evaluate(mesurerLeTexte, 12, 4.5), ecran).toEqual({ tropPetits: [], tropPâles: [] });
      const traces = await page.evaluate(mesurerLesTraces);
      expect(traces.length, ecran).toBeGreaterThan(0);
      if (ecran !== 'accueil') expect(await page.$$eval('[data-echeance]', (l) => l.filter((e) => e.getBoundingClientRect().height > 0).length), ecran).toBeGreaterThan(0);
      for (const t of traces) {
        expect(t.contraste, `${ecran} ${t.genre}`).toBeGreaterThanOrEqual(3);
        expect(t.dedans, ecran).toBe(true);
        if (t.genre === 'creux') expect(t.auBout, ecran).toBe(true);
      }
      if (nom !== 'l’exemple') expect(traces.some((t) => t.genre === 'creux'), ecran).toBe(true);
      expect(await page.$$eval('main .piste', (p) => p.filter((x) => x.closest('button, a')).length)).toBe(0);
    };
    await page.click('.topbar .accueil-entree');
    await page.waitForSelector('.accueil [data-reuni]');
    // Les signaux au-dessus ne sont pas l'accueil : la place se prend sans eux (#987, point 9).
    const sansSignaux = await page.addStyleTag({ content: 'main > .card { display: none !important; }' });
    await mesures('accueil');
    if (l === 375) {
      const a = await page.evaluate(mesurerLAccueil);
      for (const x of a.lignes) {
        expect(x.lignesDeTexte, x.id).toBeLessThanOrEqual(2);
        expect(x.coupe, x.id).toBe(false);
        expect(x.avec - x.sans, x.id).toBeLessThanOrEqual(!x.barre ? 0 : x.lignesDeTexte === 1 ? 32 : 48);
      }
      expect(a.premiere).toBeLessThanOrEqual(400);
      expect(a.total).toBeLessThanOrEqual(320 + 56 * a.bornes + 48 * a.lignes.filter((x) => x.barre).length);
    }
    await sansSignaux.evaluate((e) => (e as Element).remove());
    await allerÀ(page, 'Bilan');
    await mesures('rapport');
    await choisirLecture(page, 'Où j’en suis');
    await mesures('situation');
    await page.close();
  });
});
