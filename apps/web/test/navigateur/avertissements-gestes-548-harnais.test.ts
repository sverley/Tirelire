/**
 * Harnais d'audit de #548 (2/2), dans le navigateur — point 9 : sur un téléphone, à 320 et 375 px, le Plan et le résumé de
 * l'assistant d'un budget qui ne tient pas (besoins non couverts, marge négative, écart d'ordre), aux noms longs : pas de
 * défilement en largeur, rien ne se recouvre, 44 px et 12 px ; à 375 px, les gestes amènent leur cible à l'écran, sous
 * l'en-tête et au-dessus de la barre du bas.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import type { Page } from 'puppeteer-core';
import { LEDGER_KEYS, LedgerStore, type Ledger } from '@tirelire/core';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site } from '../harnais.js';
import { quiNeTientPas } from '../avertissements-548-donnees.js';
import { mesurer, mesurerLeTexte, mesurerLesCibles } from './mesures.js';

const SQL = await initSqlJs();
const pause = (ms = 250) => new Promise((r) => setTimeout(r, ms));
/** Attend que la page ait fini de défiler. */
async function arret(page: Page): Promise<void> {
  await pause();
  for (let avant = -1, i = 0; i < 40; i++) {
    const y = await page.evaluate(() => window.scrollY);
    if (y === avant) return;
    avant = y;
    await pause();
  }
}

function auxNomsLongs(): Ledger {
  const l = quiNeTientPas();
  for (const x of [...l.tirelires, ...l.accounts]) x.name = `${x.name} de la maison familiale et de ses dépendances anticonstitutionnelles`;
  return l;
}

async function ouvrir(site: Site, largeur: number, l: Ledger): Promise<Page> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'harnais-548' });
  for (const cle of LEDGER_KEYS) for (const r of l[cle]) store.upsert(cle, r as never);
  const octets = store.export();
  store.close();
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-548-'));
  const chemin = join(dossier, 'budget.sqlite');
  writeFileSync(chemin, octets);
  try {
    const page = await nouvellePage(site, largeur);
    page.on('dialog', (d) => void d.accept());
    await page.goto(site.url, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => !!document.querySelector('main') && !document.body.textContent?.includes('Ouverture de la base'));
    await allerÀ(page, 'Plus');
    expect(await cliquer(page, 'Réglages')).toBe(true);
    const champ = (await page.evaluateHandle(() => [...document.querySelectorAll<HTMLInputElement>('main input[type="file"]')].find((c) => /sqlite/i.test(c.accept)) ?? null)).asElement();
    await (champ as unknown as { uploadFile(p: string): Promise<void> }).uploadFile(chemin);
    await pause(1_500);
    await allerÀ(page, 'Plan');
    return page;
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

/** Ce qui se recouvre dans une ligne d'avertissement : sa phrase, son montant, son bouton. */
const recouvrements = () => {
  const out: string[] = [];
  for (const l of document.querySelectorAll('main .avertissement')) {
    const r = [...l.children].map((e) => ({ e, r: e.getBoundingClientRect() }));
    r.forEach((a, i) => r.slice(i + 1).forEach((b) => {
      if (a.r.left < b.r.right - 0.5 && b.r.left < a.r.right - 0.5 && a.r.top < b.r.bottom - 0.5 && b.r.top < a.r.bottom - 0.5) out.push(`${a.e.textContent} / ${b.e.textContent}`);
    }));
  }
  return out;
};
/** La cible est-elle entre l'en-tête et la barre du bas — un panneau plus grand que la place, son haut sous l'en-tête —, et le focus visible ? */
const cibleVisible = (selecteur: string) => {
  const haut = document.querySelector('.topbar')!.getBoundingClientRect().bottom;
  const bas = document.querySelector('.tabbar')!.getBoundingClientRect().top;
  const c = document.querySelector(selecteur)?.getBoundingClientRect();
  const f = document.activeElement!.getBoundingClientRect();
  if (!c) return 'absente';
  const dansLEcran = c.top >= haut - 0.5 && (c.bottom <= bas + 0.5 || (c.height > bas - haut - 8 && c.top <= haut + 16));
  const focus = !!document.activeElement!.closest(selecteur) && f.top >= haut - 0.5 && (f.bottom <= bas + 0.5 || document.activeElement!.matches(selecteur));
  return dansLEcran && focus ? 'visible' : JSON.stringify({ haut, bas, c, f, actif: document.activeElement!.outerHTML.slice(0, 120) });
};
const presserDans = (page: Page, ligne: string, rang = 0) =>
  page.evaluate((s: string, i: number) => [...document.querySelectorAll<HTMLButtonElement>(`main ${s} button`)].at(i)!.click(), ligne, rang);

describe.skipIf(!navigateur)('[niveau 1] #548 · 9 — les avertissements sur un téléphone', () => {
  let site: Site;
  beforeAll(async () => {
    site = await ouvrirLeSite();
  });
  afterAll(async () => {
    await site?.fermer();
  });

  it.each([320, 375])('[niveau 1] à %i px, le Plan puis le résumé de l’assistant tiennent sur l’écran', async (largeur) => {
    const page = await ouvrir(site, largeur, auxNomsLongs());
    for (const ou of ['plan', 'résumé']) {
      if (ou === 'résumé') {
        await allerÀ(page, 'Plus');
        expect(await cliquer(page, 'Lancer')).toBe(true);
        expect(await cliquer(page, 'Résumé')).toBe(true);
        await pause();
      }
      const codes = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('main .avertissement')].map((x) => x.dataset['avertissement']));
      expect(codes).toEqual(expect.arrayContaining(['negativeMargin', 'unfunded', 'bankOrderDrift']));
      if (process.env['CAPTURES_548']) await page.screenshot({ path: `${process.env['CAPTURES_548']}/${largeur}-${ou === 'plan' ? 'plan' : 'resume'}.png`, fullPage: true });
      const m = await page.evaluate(mesurer);
      expect(m.scrollWidth, `défile en largeur (${ou})`).toBeLessThanOrEqual(largeur);
      expect(m.chevauchements, ou).toEqual([]);
      expect(await page.evaluate(recouvrements), ou).toEqual([]);
      expect((await page.evaluate(mesurerLesCibles, 44, 12)).tropPetites.filter((x) => JSON.stringify(x).match(/Modifier ce|Voir c/)), ou).toEqual([]);
      expect(await page.evaluate(() => [...document.querySelectorAll('main .avertissement button')].map((b) => Math.round(b.getBoundingClientRect().height)).filter((h) => h < 44)), ou).toEqual([]);
      expect(await page.evaluate(mesurerLeTexte, 12, 4.5), ou).toEqual({ tropPetits: [], tropPâles: [] });
    }
    await page.close();
  });

  it('[niveau 1] à 375 px, « Modifier ce besoin » et « Voir cet ordre » amènent leur cible à l’écran, au Plan et dans l’assistant', async () => {
    const page = await ouvrir(site, 375, auxNomsLongs());
    await presserDans(page, '[data-avertissement="bankOrderDrift"]');
    await arret(page);
    expect(await page.evaluate(cibleVisible, '[data-compte-plan]')).toBe('visible');
    const n = await page.evaluate(() => document.querySelectorAll('main [data-avertissement="unfunded"] button').length);
    for (const i of [0, n - 1]) {
      await presserDans(page, '[data-avertissement="unfunded"]', i);
      await arret(page);
      expect(await page.evaluate(cibleVisible, '[data-panneau-besoin]')).toBe('visible');
      if (process.env['CAPTURES_548']) await page.screenshot({ path: `${process.env['CAPTURES_548']}/375-panneau-${i}.png` });
      await page.evaluate(() => [...document.querySelectorAll('main a')].find((a) => a.textContent!.includes('‹ Plan'))!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
      await pause();
    }
    await allerÀ(page, 'Plus');
    expect(await cliquer(page, 'Lancer')).toBe(true);
    expect(await cliquer(page, 'Résumé')).toBe(true);
    await presserDans(page, '[data-avertissement="bankOrderDrift"]');
    await arret(page);
    expect(await page.evaluate(cibleVisible, '[data-ordre]')).toBe('visible');
    await presserDans(page, '[data-avertissement="unfunded"]', -1);
    await arret(page);
    const besoin = await page.evaluate(() => document.activeElement!.closest<HTMLElement>('[data-besoin]')!.dataset['besoin']!);
    expect(await page.evaluate(cibleVisible, `[data-besoin="${besoin}"]`)).toBe('visible');
    await page.close();
  });
});
