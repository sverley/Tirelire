/** Harnais d'audit de #836, point 10 (test du codeur repris) : à 375 px, « Attendus, à confirmer » et le second geste de la correction, libellés longs. Données inventées (D84). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import type { Page } from 'puppeteer-core';
import { LedgerStore, addDays } from '@tirelire/core';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site, choisirLecture } from '../harnais.js';

const SQL = await initSqlJs();
const pause = (ms = 300) => new Promise((r) => setTimeout(r, ms));
const LONG = 'VIREMENTAMIEPARTAGEDEFRAISSANSAUCUNBLANCPOURCOUPERLALIGNE';

describe.skipIf(!navigateur)('[niveau 3] #836 · à 375 px', () => {
  let site: Site;
  let page: Page;
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-836-'));
  beforeAll(async () => {
    site = await ouvrirLeSite();
    const jour = (n: number) => addDays('2026-09-20', n);
    const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'audit-836' });
    store.upsert('accounts', { id: 'acc-principal', name: 'Compte courant', kind: 'principal', order: 0 } as never);
    const flux = (id: string, name: string, kind: string, amount: number, extra: object) =>
      store.upsert('plannedFlows', { id, name, kind, amount, accountId: 'acc-principal', periodicity: { interval: 1, unit: 'month', anchorDate: jour(-20) }, dateWindowDays: 5, amountTolerance: { pct: 10 }, ...extra } as never);
    flux('g', 'Location du garage', 'income', 70_000, {});
    flux('c', 'Cantine', 'fixedCharge', -6_000, { labelPattern: 'CANTINE' });
    const op = (id: string, date: string, amount: number, label: string) =>
      store.upsert('operations', { id, accountId: 'acc-principal', origin: 'imported', date, amount, label, normalizedLabel: label, state: 'untreated' } as never);
    op('o1', jour(-19), 72_000, LONG);
    op('o2', jour(-10), -6_000, 'PRLV CANTINE');
    op('o3', jour(-1), -100, 'ACHAT');
    const chemin = join(dossier, 'grand-livre.sqlite');
    writeFileSync(chemin, store.export());
    store.close();
    page = await nouvellePage(site);
    page.on('dialog', (d) => void d.accept());
    await page.goto(site.url, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => !!document.querySelector('main') && !document.body.textContent?.includes('Ouverture de la base'), { timeout: 15_000 });
    await allerÀ(page, 'Plus');
    expect(await cliquer(page, 'Réglages')).toBe(true);
    await pause();
    const champ = (await page.evaluateHandle(() => [...document.querySelectorAll<HTMLInputElement>('main input[type="file"]')].find((c) => /sqlite/i.test(c.accept)) ?? null)).asElement();
    await (champ as unknown as { uploadFile(p: string): Promise<void> }).uploadFile(chemin);
    await pause(1_500);
    await allerÀ(page, 'Bilan');
    await choisirLecture(page, 'Où j’en suis');
    await pause();
  }, 120_000);
  afterAll(async () => {
    await page?.close();
    await site?.fermer();
    rmSync(dossier, { recursive: true, force: true });
  });

  const largeur = () => page.evaluate(() => ({ contenu: document.documentElement.scrollWidth, ecran: document.documentElement.clientWidth }));

  it('« à confirmer » ne déborde pas', async () => {
    expect(await page.evaluate(() => document.querySelector('[data-a-confirmer]')?.textContent)).toContain('à confirmer');
    const l = await largeur();
    expect([l.ecran, l.contenu <= l.ecran]).toEqual([375, true]);
  });

  it('« Reprendre cette fois seulement » ne déborde pas', async () => {
    expect(await choisirLecture(page, 'À ajuster')).toBe(true);
    await pause();
    expect(await page.evaluate(() => [...document.querySelectorAll('button')].some((b) => b.textContent?.trim() === 'Rapprocher cette fois seulement'))).toBe(true);
    const l = await largeur();
    expect(l.contenu).toBeLessThanOrEqual(l.ecran);
  });
});
