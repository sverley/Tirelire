/**
 * Harnais d'audit de #629 (2/3) — le rapport sur un téléphone (C9, points 13 et 14) : ce qui ne se mesure que dans un navigateur, à 320 et 375 px,
 * en clair et en sombre, détails dépliés. Le site se construit ici à part de celui de `harnais.ts`, avec une seule
 * différence : l'état de l'application et la liste des patrons s'y atteignent depuis la page, pour y poser les trente
 * patrons qu'aucun fichier ne porte encore (#630).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, preview, type Plugin, type PreviewServer } from 'vite';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';
import { REPORT_BLOCKS, REPORT_PATTERNS, exampleLedger, type Ledger, type ReportPattern } from '@tirelire/core';
import { RACINE, allerÀ, cliquer, navigateur } from '../harnais.js';
import { JOUR, patron, pireCas } from '../rapport-629-donnees.js';
import { mesurer, mesurerLeTexte, mesurerLesCibles } from './mesures.js';

const LONG = 'Un patron au nom particulièrement long, pour la maison de vacances et ses anticonstitutionnelles dépenses';
const TRENTE = Array.from({ length: 26 }, (_, i) => patron(`p${i}`, REPORT_PATTERNS[0]!.blocks, { name: `${LONG} ${i + 1}`, description: `${LONG}, dit en une phrase.` }));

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

/** Ce que la page du test atteint : l'état de l'application et la liste des patrons. */
type Fenetre = { __app: { replaceWith(l: Ledger): Promise<void>; asOf: string }; __patrons: { miens: ReportPattern[] } };
const ATTEINDRE: Plugin = {
  name: 'tirelire-test-629',
  enforce: 'pre',
  transform(code, id) {
    if (id.endsWith('/lib/state.svelte.ts')) return `${code}\n(globalThis as any).__app = app;`;
    if (id.endsWith('/lib/rapport/patrons.svelte.ts')) return `${code}\n(globalThis as any).__patrons = patrons;`;
    return undefined;
  },
};

describe.skipIf(!navigateur)('[niveau 1] #629 · le rapport sur un téléphone (points 13 et 14)', () => {
  let serveur: PreviewServer;
  const sortie = mkdtempSync(join(tmpdir(), 'tirelire-629-'));
  let chrome: Browser;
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

  async function ouvrir(largeur: number, theme: string, ledger: Ledger, jour: string, miens: ReportPattern[]): Promise<Page> {
    const page = await (await chrome.createBrowserContext()).newPage();
    await page.setViewport({ width: largeur, height: 812, isMobile: true, hasTouch: true });
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }]);
    await page.goto(`http://localhost:${(serveur.httpServer!.address() as { port: number }).port}/`, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => !!document.querySelector('.tabbar') && !document.body.textContent?.includes('Ouverture de la base'));
    await page.evaluate(async (l, j, p) => {
      const f = window as unknown as Fenetre;
      await f.__app.replaceWith(l);
      f.__app.asOf = j;
      f.__patrons.miens = p;
    }, ledger as never, jour, miens as never);
    await allerÀ(page, 'Bilan');
    expect(await cliquer(page, 'Ce qu’il faut mettre en place à la banque')).toBe(true);
    await page.evaluate(() => {
      document.querySelectorAll('main details').forEach((d) => ((d as HTMLDetailsElement).open = true));
      document.querySelector<HTMLElement>('main button[data-patron-lu]')?.click();
    });
    await new Promise((r) => setTimeout(r, 200));
    return page;
  }

  const CAS = [
    ['l’exemple', () => exampleLedger(), '2026-09-06', [] as ReportPattern[]],
    ['tous les blocs, noms longs, 84 périodes, trente patrons', pireCas, JOUR, TRENTE],
  ] as const;
  it.each(CAS.flatMap(([nom, faire, jour, miens]) => [320, 375].flatMap((l) => ['light', 'dark'].map((theme) => ({ nom, faire, jour, miens, l, theme })))))('$nom, à $l px, $theme', async ({ faire, jour, miens, l, theme }) => {
    const page = await ouvrir(l, theme, faire(), jour, [...miens]);
    if (miens.length) {
      expect(await page.evaluate(() => document.querySelectorAll('[data-patron]').length)).toBe(30);
      expect(await page.evaluate(() => [...document.querySelectorAll('[data-bloc]')].map((b) => b.getAttribute('data-bloc')))).toEqual(REPORT_BLOCKS.map((b) => b.id));
      expect(await page.evaluate(() => document.querySelectorAll('[data-bloc="regularTransfers"] .barre').length)).toBeGreaterThan(0);
    }
    const m = await page.evaluate(mesurer);
    expect(m.scrollWidth, 'défile en largeur').toBeLessThanOrEqual(l);
    expect(m.chevauchements).toEqual([]);
    expect((await page.evaluate(mesurerLesCibles, 44, 12)).tropPetites).toEqual([]);
    expect(await page.evaluate(mesurerLeTexte, 12, 4.5)).toEqual({ tropPetits: [], tropPâles: [] });
    const traces = await page.evaluate(mesurerLesTraces);
    expect(traces.traces).toBeGreaterThanOrEqual(miens.length ? 10 : 3);
    expect(traces).toMatchObject({ pales: [], recouvertes: [] });
    await page.close();
  });

  it('une seule période, et un seul mouvement le jour du départ, se dessinent', async () => {
    const l = pireCas();
    l.operations = l.operations.filter((o) => ['ordre-05', 'recu-05'].includes(o.id));
    l.operations.push({ ...l.operations[0]!, id: 'retour', date: l.operations[0]!.date, amount: 500, label: 'RETOUR' });
    for (const o of l.operations) delete o.transferOperationId;
    l.operations = l.operations.filter((o) => o.accountId === 'acc-principal');
    l.subOperations = l.subOperations.filter((s) => s.operationId === 'ordre-05');
    l.subOperations.push({ id: 'r', operationId: 'retour', tirelireId: 'voyage', share: { kind: 'variable' } });
    const page = await ouvrir(320, 'light', l, l.operations[0]!.date, [patron('un', [{ block: 'tirelireTransfers' }, { block: 'regularTransfers' }])]);
    const lu = await page.evaluate(() => ({ courbes: [...document.querySelectorAll('.ligne-cumul')].map((p) => p.getAttribute('d')), texte: document.querySelector('main')!.textContent }));
    expect(lu.courbes.length).toBeGreaterThan(0);
    expect(lu.courbes.join()).not.toMatch(/NaN|Infinity/);
    expect(await page.evaluate(mesurerLesTraces)).toMatchObject({ pales: [], recouvertes: [] });
    await page.close();
  });
});
