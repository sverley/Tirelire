/**
 * Harnais d'audit de #823 — point 16, dans le navigateur (C9) : à 375 px, la validation d'ensemble ouverte, et le détail d'un retour
 * ne font pas déborder l'écran Opérations.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import type { Page } from 'puppeteer-core';
import { LEDGER_KEYS, LedgerStore } from '@tirelire/core';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site } from '../harnais.js';
import { livreEnsemble } from '../virements-ensemble-823.js';

const SQL = await initSqlJs();
const pause = (ms = 300) => new Promise((r) => setTimeout(r, ms));

async function pageAvec(site: Site): Promise<Page> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'essai-823' });
  const l = livreEnsemble(6, 60000); // lu au jour des tests, début septembre
  for (const cle of LEDGER_KEYS) for (const r of l[cle]) store.upsert(cle, r as never);
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-823-'));
  const chemin = join(dossier, 'grand-livre.sqlite');
  writeFileSync(chemin, store.export());
  store.close();
  try {
    const page = await nouvellePage(site);
    page.on('dialog', (d) => void d.accept());
    await page.goto(site.url, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => !!document.querySelector('main') && !document.body.textContent?.includes('Ouverture de la base'));
    await allerÀ(page, 'Plus');
    expect(await cliquer(page, 'Réglages')).toBe(true);
    await pause();
    const champ = (await page.evaluateHandle(() => [...document.querySelectorAll<HTMLInputElement>('main input[type="file"]')].find((c) => /sqlite/i.test(c.accept)) ?? null)).asElement();
    await (champ as unknown as { uploadFile(p: string): Promise<void> }).uploadFile(chemin);
    await pause(1_500);
    return page;
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

describe.skipIf(!navigateur)('[niveau 1] #823 · 16. à 375 px, rien ne déborde', () => {
  let site: Site;
  beforeAll(async () => void (site = await ouvrirLeSite()), 180_000);
  afterAll(() => site?.fermer());

  it('la validation d’ensemble ouverte, et le détail d’un retour', async () => {
    const page = await pageAvec(site);
    await allerÀ(page, 'Opérations');
    await pause();
    await page.evaluate(() => {
      (document.querySelector('.ouvrir-ensemble') as HTMLElement).click();
      (document.querySelector('[data-operation="retour"] .detail-repartition') as HTMLElement).click();
    });
    await pause();
    const m = await page.evaluate(() => {
      const largeur = document.documentElement.clientWidth;
      const zones = [document.querySelector('[data-repartitions-ensemble]')!, document.querySelector('[data-operation="retour"]')!];
      return {
        ouvert: [zones[0]!.querySelectorAll('[data-repartition]').length, zones[1]!.querySelectorAll('.part-repartie').length],
        page: document.documentElement.scrollWidth - largeur,
        dehors: zones.flatMap((z) => [...z.querySelectorAll('*')]).filter((e) => e.getBoundingClientRect().right > largeur + 0.5).map((e) => e.className),
      };
    });
    if (process.env['CAPTURE_823']) await page.screenshot({ path: process.env['CAPTURE_823'] as `${string}.png`, fullPage: true });
    expect(m).toEqual({ ouvert: [3, 2], page: 0, dehors: [] });
  }, 90_000);
});
