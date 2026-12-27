/**
 * Harnais d'audit de #25, point 19 : à 375 px, le panneau d'un compte divisé en quatre ordres, avec six éléments, se
 * lit et se remplit sans débordement. Pour la ligne « Navigateur » de l'issue. Données inventées (D84).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import type { Page } from 'puppeteer-core';
import { LEDGER_KEYS, LedgerStore, type Ledger } from '@tirelire/core';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site } from '../harnais.js';

import { ranges } from '../ordres-844-donnees.js';

const SQL = await initSqlJs();
const pause = (ms = 200) => new Promise((r) => setTimeout(r, ms));

async function pageAvec(site: Site, l: Ledger): Promise<Page> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'audit-25' });
  for (const clé of LEDGER_KEYS) for (const r of l[clé]) store.upsert(clé, r as never);
  const octets = store.export();
  store.close();
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-25-'));
  const chemin = join(dossier, 'grand-livre.sqlite');
  writeFileSync(chemin, octets);
  try {
    const page = await nouvellePage(site);
    page.on('dialog', (d) => void d.accept());
    await page.goto(site.url, { waitUntil: 'networkidle0' });
    const fin = Date.now() + 15_000;
    while (Date.now() < fin && !(await page.evaluate(() => !!document.querySelector('main') && !document.body.textContent?.includes('Ouverture de la base')).catch(() => false))) await pause(100);
    await allerÀ(page, 'Plus');
    expect(await cliquer(page, 'Réglages')).toBe(true);
    await pause(300);
    const champ = (await page.evaluateHandle(() => [...document.querySelectorAll<HTMLInputElement>('main input[type="file"]')].find((c) => /sqlite/i.test(c.accept)) ?? null)).asElement();
    await (champ as unknown as { uploadFile(p: string): Promise<void> }).uploadFile(chemin);
    await pause(1_500);
    await allerÀ(page, 'Plan');
    await pause(300);
    return page;
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

describe.skipIf(!navigateur)('#25 · quatre ordres à ranger, à 375 px', () => {
  let site: Site;
  let page: Page;
  beforeAll(async () => {
    site = await ouvrirLeSite();
  });
  afterAll(async () => {
    await page?.close();
    await site?.fermer();
  });

  it('[niveau 3] point 19 · se lit et se remplit sans débordement', async () => {
    const nom = (x: string) => `Provision pour l’entretien et l’équipement ${x}`;
    const l = ranges([
      { id: 'a', nom: nom('de la maison'), demande: 123456, vire: 123500 },
      { id: 'b', nom: nom('de la voiture'), demande: 234567, vire: 235000 },
      { id: 'c', nom: 'Taxe', demande: 10000, vire: 10000 },
      { id: 'd', nom: 'Vacances', demande: 20000 },
      { id: 'e', nom: 'Noël', demande: 5000 },
      { id: 'f', nom: 'Anniversaires et cadeaux', demande: 7000 },
    ]);
    page = await pageAvec(site, l);
    expect(await cliquer(page, 'Ranger')).toBe(true);
    expect(await cliquer(page, 'Ajouter un ordre')).toBe(true);
    for (const id of ['d', 'e', 'f']) await page.select(`[data-element="${id}"] select`, 'nouveau-1');
    await pause(400);
    const mesurer = () =>
      page.evaluate(() => {
        const p = document.querySelector('[data-division]') as HTMLElement;
        const bord = p.getBoundingClientRect();
        const visibles = [...p.querySelectorAll<HTMLElement>('*')].filter((e) => e.getBoundingClientRect().width > 0 && e.tagName !== 'OPTION');
        return {
          largeur: document.documentElement.clientWidth,
          defile: document.documentElement.scrollWidth,
          deborde: Math.max(...visibles.map((e) => e.getBoundingClientRect().right - bord.right)),
          petites: [...p.querySelectorAll('button, input, select')].filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.textContent),
          ordres: p.querySelectorAll('[data-ordre-divise]').length,
          elements: p.querySelectorAll('[data-element]').length,
          somme: (() => { const r = p.querySelector('[data-somme]')?.getBoundingClientRect(); return !r || (r.top >= 0 && r.bottom <= innerHeight); })(),
          alerte: p.querySelector('[role="alert"]')?.textContent ?? '',
        };
      });
    const m = await mesurer();
    expect(m).toMatchObject({ largeur: 375, ordres: 4, elements: 6, petites: [], somme: true });
    expect(m.defile).toBeLessThanOrEqual(375);
    expect(m.deborde).toBeLessThanOrEqual(0.5);
    await page.type('input[aria-label="Jour du mois de « Nouvel ordre 1 »"]', '2');
    await page.click('[data-division] button[type="submit"]');
    await pause(300);
    expect(await page.$$eval('[data-division] .a-faire li', (l) => l.map((x) => x.textContent?.trim().split(' ')[0]))).toEqual(['Créer']);
    const r = await mesurer();
    expect(r.alerte).toBe('');
    expect(r.defile).toBeLessThanOrEqual(375);
    expect(r.deborde).toBeLessThanOrEqual(0.5);
    expect(r.petites).toEqual([]);
  });
});
