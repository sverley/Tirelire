/** Harnais d'audit de #845, point 16 : à 375 px, les répartitions qui attendent et l'avance ne débordent pas, au Bilan et au rapport, libellé long sans blanc. Données inventées (D84). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import type { Page } from 'puppeteer-core';
import { LEDGER_KEYS, LedgerStore } from '@tirelire/core';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site, choisirLecture } from '../harnais.js';
import { livreCumule } from '../virement-cumule-817.js';

const SQL = await initSqlJs();
const pause = (ms = 300) => new Promise((r) => setTimeout(r, ms));
const LONG = 'VIREMENTVERSLELIVRETDELAFAMILLEENTIERESANSAUCUNBLANCPOURCOUPERLALIGNE';

describe.skipIf(!navigateur)('[niveau 1] #845 · à 375 px', () => {
  let site: Site;
  let page: Page;
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-845-'));
  beforeAll(async () => {
    site = await ouvrirLeSite();
    // Juillet, pour que les deux virements soient passés au jour des tests.
    const l = livreCumule(7);
    const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'audit-845' });
    for (const k of LEDGER_KEYS) for (const r of l[k] as never[]) store.upsert(k, r);
    for (const id of ['oct', 'ponctuel']) store.upsert('operations', { ...l.operations.find((o) => o.id === id)!, label: LONG } as never);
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
    await pause();
  }, 120_000);
  afterAll(async () => {
    await page?.close();
    await site?.fermer();
    rmSync(dossier, { recursive: true, force: true });
  });
  const mesure = () => page.evaluate(() => ({ contenu: document.documentElement.scrollWidth, ecran: document.documentElement.clientWidth, attend: document.querySelectorAll('[data-repartition-attend], [data-virement="waitingSplit"]').length, avance: document.querySelectorAll('[data-avance], [data-virement="advance"]').length }));

  it('au Bilan, puis au rapport', async () => {
    await choisirLecture(page, 'À ajuster');
    await pause();
    const bilan = await mesure();
    expect(bilan).toMatchObject({ ecran: 375, attend: 2 });
    expect(bilan.contenu).toBeLessThanOrEqual(375);
    await page.evaluate(() => document.querySelector<HTMLButtonElement>('main [data-bilan-affiche]')!.click());
    await pause();
    await page.evaluate(() => document.querySelector<HTMLButtonElement>('main [data-patron="general"]')!.click());
    await pause(600);
    const rapport = await mesure();
    expect(rapport.attend).toBe(2);
    expect(rapport.contenu).toBeLessThanOrEqual(375);
  });
});
