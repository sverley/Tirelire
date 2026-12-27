/**
 * Harnais d'audit de #475 (3/3), dans le navigateur (C9) : les graphiques du Plan et du Bilan sur un téléphone (point 13) et le
 * contraste de leurs tracés (point 12), à 320 et 375 px, en clair et en sombre, détails ouverts, sur l'exemple et sur des
 * données inventées (D84) à noms longs et à 84 périodes. Le site se construit ici à part, avec une seule différence :
 * l'état de l'application s'y atteint depuis la page, comme pour le rapport (#629).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, preview, type Plugin, type PreviewServer } from 'vite';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { exampleLedger, type Ledger } from '@tirelire/core';
import { allerÀ, choisirLecture, cliquer, navigateur, ouvrirParLeCode, RACINE } from '../harnais.js';
import { JOUR, completEtLong } from '../graphiques-475-donnees.js';
import { mesurer, mesurerLeTexte, mesurerLesCibles } from './mesures.js';

/** Les tracés dont la couleur ne tient pas 3:1 sur leur fond, et les étiquettes d'un graphique qui se recouvrent. */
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

type Fenetre = { __app: { replaceWith(l: Ledger): Promise<void>; asOf: string } };
const ATTEINDRE: Plugin = {
  name: 'tirelire-test-475',
  enforce: 'pre',
  transform: (code, id) => (id.endsWith('/lib/state.svelte.ts') ? `${code}\n(globalThis as any).__app = app;` : undefined),
};

describe.skipIf(!navigateur)('[niveau 1] #475 · les graphiques sur un téléphone (points 12 et 13)', () => {
  let serveur: PreviewServer;
  const sortie = mkdtempSync(join(tmpdir(), 'tirelire-475-'));
  let chrome: Browser;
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
  /** Ouvre chaque détail de l'écran. */
  const deplier = (page: Page) =>
    page.evaluate(async () => {
      document.querySelectorAll('main details').forEach((d) => ((d as HTMLDetailsElement).open = true));
      for (const b of document.querySelectorAll<HTMLButtonElement>('main button[aria-expanded="false"]')) if (b.textContent!.trim().startsWith('Détail')) b.click();
      await new Promise((r) => setTimeout(r, 100));
    });

  const CAS = [['l’exemple', exampleLedger, '2026-09-06'], ['noms longs, 84 périodes', completEtLong, JOUR]] as const;
  it.each(CAS.flatMap(([nom, faire, jour]) => [320, 375].flatMap((l) => ['light', 'dark'].map((theme) => ({ nom, faire, jour, l, theme })))))('$nom, à $l px, $theme', async ({ nom, faire, jour, l, theme }) => {
    const page = await ouvrir(l, theme, faire(), jour);
    const mesures = async (ecran: string, auMoins: number) => {
      await deplier(page);
      const m = await page.evaluate(mesurer);
      expect(m.scrollWidth, `${ecran} défile en largeur`).toBeLessThanOrEqual(l);
      expect(m.chevauchements, ecran).toEqual([]);
      expect((await page.evaluate(mesurerLesCibles, 44, 12)).tropPetites, ecran).toEqual([]);
      expect(await page.evaluate(mesurerLeTexte, 12, 4.5), ecran).toEqual({ tropPetits: [], tropPâles: [] });
      const traces = await page.evaluate(mesurerLesTraces);
      expect(traces, ecran).toMatchObject({ pales: [], recouvertes: [] });
      expect(traces.traces, ecran).toBeGreaterThanOrEqual(auMoins);
      expect(await page.evaluate(() => [...document.querySelectorAll('main [data-graphique]')].filter((g) => g.closest('button, a')).length), ecran).toBe(0);
    };
    await allerÀ(page, 'Plan');
    await cliquer(page, '12 périodes');
    await mesures('Plan', 2);
    await allerÀ(page, 'Bilan');
    await choisirLecture(page, 'Où j’en suis');
    await mesures('Où j’en suis', 3);
    await choisirLecture(page, 'Ce qui a été dépensé');
    await cliquer(page, 'Tout l’historique');
    // La ligne la plus profonde, ouverte : une même moyenne a la même longueur à tout niveau.
    await page.evaluate(() => {
      const lignes = [...document.querySelectorAll('main .ligne-bilan')].filter((x) => x.querySelector('.barre-de-ligne'));
      lignes.sort((a, b) => Number(b.getAttribute('data-niveau')) - Number(a.getAttribute('data-niveau')))[0]?.querySelector<HTMLButtonElement>('button.row')!.click();
    });
    await mesures('Ce qui a été dépensé', jour === JOUR ? 10 : 0);
    const pistes = await page.evaluate(() => [...document.querySelectorAll('main .barre-de-ligne .piste')].map((p) => { const r = p.getBoundingClientRect(); return `${Math.round(r.left)}-${Math.round(r.right)}`; }));
    expect(new Set(pistes).size, 'une seule échelle').toBe(jour === JOUR ? 1 : 0);
    await page.close();
  });
});
