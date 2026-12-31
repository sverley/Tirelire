/**
 * Harnais d'audit de #1045 (4/4), dans le navigateur (C9) : la section à 320 et 375 px, en clair et en sombre, sur
 * l'exemple et sur le fichier inventé (point 12), et le contraste de la barre et du trait (point 11).
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import type { Page } from 'puppeteer-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LEDGER_KEYS, LedgerStore } from '@tirelire/core';
import { enCours1045 } from '../../../../packages/core/test/depenses-periode-1045-donnees.js';
import { allerÀ, choisirLecture, cliquer, navigateur, nouvellePage, ouvrirLExemple, ouvrirLeSite, type Site } from '../harnais.js';
import { mesurer } from './mesures.js';

const SQL = await initSqlJs();
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fichierInvente(site: Site, largeur: number): Promise<Page> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'audit-1045' });
  const l = enCours1045({ aClasser: true });
  for (const [k, v] of Object.entries(l.settings)) if (k !== 'siteId') store.setSetting(k as never, v as never);
  for (const clé of LEDGER_KEYS) for (const r of l[clé]) store.upsert(clé, r as never);
  const chemin = join(mkdtempSync(join(tmpdir(), 'tirelire-1045-')), 'f.sqlite');
  writeFileSync(chemin, store.export());
  store.close();
  const page = await nouvellePage(site, largeur);
  page.on('dialog', (d) => void d.accept());
  await page.goto(site.url, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => !!document.querySelector('main') && !document.body.textContent?.includes('Ouverture de la base'));
  await allerÀ(page, 'Plus');
  expect(await cliquer(page, 'Réglages')).toBe(true);
  await pause(300);
  const champ = (await page.evaluateHandle(() => [...document.querySelectorAll<HTMLInputElement>('main input[type="file"]')].find((c) => /sqlite/i.test(c.accept)) ?? null)).asElement();
  await (champ as unknown as { uploadFile(p: string): Promise<void> }).uploadFile(chemin);
  await pause(1_500);
  return page;
}

/** Ce que la section montre : sa plus petite police et le contraste de chaque barre et trait sur leurs fonds. */
function lireLaSection() {
  const section = document.querySelector<HTMLElement>('[data-depenses-en-cours]')!;
  const rgb = (c: string) => c.match(/[\d.]+/g)!.map(Number);
  const lum = (c: string) => {
    const [r, g, b] = rgb(c).slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const contraste = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  const fond = (e: Element): string => {
    for (let x: Element | null = e; x; x = x.parentElement) {
      const c = getComputedStyle(x).backgroundColor;
      if (rgb(c)[3] !== 0) return c;
    }
    return getComputedStyle(document.body).backgroundColor;
  };
  const polices = [...section.querySelectorAll<HTMLElement>('*')]
    .filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()))
    .map((e) => parseFloat(getComputedStyle(e).fontSize));
  const piste = getComputedStyle(section.querySelector('.piste')!).backgroundImage.match(/rgb[^)]*\)/)![0];
  const carte = fond(section);
  const barres = [...section.querySelectorAll<HTMLElement>('.plein')].map((e) => getComputedStyle(e).backgroundColor);
  const traits = [...section.querySelectorAll<HTMLElement>('.repere')].map((e) => getComputedStyle(e).borderLeftColor);
  return {
    police: Math.min(...polices),
    contraste: Math.min(...[...barres, ...traits].flatMap((c) => [contraste(c, piste), contraste(c, carte)])),
    barres: barres.length,
    traits: traits.length,
    // Un texte qui sort de la section, ou deux textes d'une même ligne qui se recouvrent.
    débordent: [...section.querySelectorAll<HTMLElement>('.row, .sub, strong, p, summary')].filter((e) => e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0).map((e) => e.textContent!.slice(0, 40)),
    recouvrent: [...section.querySelectorAll('.tirelire')].flatMap((ligne) => {
      const boîtes = [...ligne.querySelectorAll('strong, .sub, .piste')].map((e) => e.getBoundingClientRect());
      return boîtes.slice(1).filter((b, i) => b.height > 0 && b.top < boîtes[i]!.bottom - 1).map(() => ligne.textContent!.slice(0, 40));
    }),
  };
}

describe.skipIf(!navigateur)('[niveau 3] C9 · #1045 · 11 et 12 — la section sur un téléphone', () => {
  let site: Site;
  beforeAll(async () => {
    site = await ouvrirLeSite();
  }, 180_000);
  afterAll(async () => {
    await site?.fermer();
  });

  for (const largeur of [320, 375])
    for (const [nom, ouvrir] of [['l’exemple', (l: number) => ouvrirLExemple(site, l)], ['le fichier inventé', (l: number) => fichierInvente(site, l)]] as const)
      it(`${nom} à ${largeur} px, clair et sombre : ni défilement, ni recouvrement, 12 px au moins, 3:1`, async () => {
        const page = await ouvrir(largeur);
        try {
          await allerÀ(page, 'Bilan');
          expect(await choisirLecture(page, 'Où j’en suis')).toBe(true);
          await pause(400);
          await page.evaluate(() => document.querySelectorAll<HTMLDetailsElement>('[data-depenses-en-cours] details').forEach((d) => (d.open = true)));
          for (const theme of ['light', 'dark']) {
            await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: theme }]);
            await pause(200);
            const m = await page.evaluate(mesurer);
            expect(m.scrollWidth).toBeLessThanOrEqual(m.clientWidth);
            expect(m.chevauchements).toEqual([]);
            const s = await page.evaluate(lireLaSection);
            expect(s.barres).toBeGreaterThan(0);
            expect(s.traits).toBeGreaterThan(0);
            expect([s.débordent, s.recouvrent]).toEqual([[], []]);
            expect(s.police).toBeGreaterThanOrEqual(12);
            expect(s.contraste, theme).toBeGreaterThanOrEqual(3);
          }
        } finally {
          await page.close();
        }
      }, 120_000);
});
