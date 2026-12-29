/*
 * Harnais d'audit de #1012 : point 6 du « Fait quand » (C9, D54), l'écran Automatismes à 320 et 375 px — la ligne
 * « Navigateur » de l'issue. Motif et opérations inventés (D84).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { LEDGER_KEYS, LedgerStore, exampleLedger, normalizeLabel } from '@tirelire/core';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site } from '../harnais.js';

const SQL = await initSqlJs();
const pause = (ms = 200) => new Promise((r) => setTimeout(r, ms));
const MOTIF = `(AB|CD)${'X'.repeat(73)}`;
const NOM = 'X'.repeat(75);

async function fichier(): Promise<string> {
  const l = exampleLedger();
  const label = `AB${NOM}`;
  for (let i = 0; i < 3; i++) l.operations.push({ id: `long-${i}`, accountId: 'acc-principal', origin: 'imported', date: `2026-08-1${i}`, label, normalizedLabel: normalizeLabel(label), amount: -123456789, state: 'untreated' });
  l.automations.push({ id: 'long', rank: '1', selection: { labelPattern: MOTIF }, action: { categoryId: 'cat-courses' } });
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'essai-1012' });
  for (const clé of LEDGER_KEYS) for (const r of l[clé]) store.upsert(clé, r as never);
  for (const clé of ['periodStartDay', 'principalCushion', 'transferThreshold', 'orderRounding'] as const) store.setSetting(clé, l.settings[clé]);
  const chemin = join(mkdtempSync(join(tmpdir(), 'tirelire-1012-')), 'grand-livre.sqlite');
  writeFileSync(chemin, store.export());
  store.close();
  return chemin;
}

describe.skipIf(!navigateur)('#1012 · l’écran Automatismes à l’écran', () => {
  let site: Site;
  let chemin: string;
  beforeAll(async () => {
    site = await ouvrirLeSite();
    chemin = await fichier();
  });
  afterAll(async () => {
    await site?.fermer();
    if (chemin) rmSync(join(chemin, '..'), { recursive: true, force: true });
  });

  it.each([320, 375])('[niveau 1] C9 — à %i px, la liste puis le panneau du rang ouverts ne font ni défiler ni se recouvrir', async (largeur) => {
    const page = await nouvellePage(site, largeur);
    page.on('dialog', (d) => void d.accept());
    await page.goto(site.url, { waitUntil: 'networkidle0' });
    await pause(1_000);
    await allerÀ(page, 'Plus');
    expect(await cliquer(page, 'Réglages')).toBe(true);
    await pause(300);
    const champ = (await page.evaluateHandle(() => [...document.querySelectorAll<HTMLInputElement>('main input[type="file"]')].find((c) => /sqlite/i.test(c.accept)) ?? null)).asElement();
    await (champ as unknown as { uploadFile(p: string): Promise<void> }).uploadFile(chemin);
    await pause(1_500);
    await allerÀ(page, 'Opérations');
    expect(await cliquer(page, 'Automatismes')).toBe(true);
    await pause(300);

    const mesurer = () =>
      page.evaluate(() => {
        const recouverts = [...document.querySelectorAll('main .row')].filter((r) => {
          const a = r.querySelector(':scope > .label')?.getBoundingClientRect();
          const b = r.querySelector(':scope > .num')?.getBoundingClientRect();
          return !!a && !!b && a.right > b.left + 0.5 && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
        }).length;
        const coupes = [...document.querySelectorAll('main .label, main .num')].filter((e) => e.scrollWidth > e.clientWidth + 1).length;
        return { defile: document.documentElement.scrollWidth - document.documentElement.clientWidth, recouverts, coupes };
      });

    await page.click('main [data-automatisme="long"] button.classees');
    await pause();
    expect(await page.$$eval('main [data-automatisme="long"] .operations .row', (r) => r.length)).toBe(3);
    expect(await mesurer()).toEqual({ defile: 0, recouverts: 0, coupes: 0 });
    await page.select('main [data-automatisme="long"] select', '1');
    await pause();
    expect(await page.$('main [data-automatisme="long"] .panneau .row')).not.toBeNull();
    expect(await mesurer()).toEqual({ defile: 0, recouverts: 0, coupes: 0 });
    await page.close();
  });
});
