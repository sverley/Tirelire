/**
 * Harnais d'audit de #877 — point 20, dans le navigateur (C9), repris du codeur : à 375 px, la répartition ouverte par un geste qui écrit un virement, et
 * celle de l'aperçu groupé, ne font pas déborder l'écran Opérations. Données inventées (D84).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import type { Page } from 'puppeteer-core';
import { LEDGER_KEYS, LedgerStore, addMonths, normalizeLabel, type Ledger } from '@tirelire/core';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site } from '../harnais.js';
import { CHARGES, complement, divers, livre, retour } from '../../../../packages/core/test/repartition-confirmation-877.js';

const SQL = await initSqlJs();
const pause = (ms = 300) => new Promise((r) => setTimeout(r, ms));

/** L'exemple, deux mois plus tôt, pour se lire au jour des tests ; un libellé long, comme une banque en écrit. */
function plusTot(l: Ledger): Ledger {
  const avant = JSON.parse(JSON.stringify(l), (_k, v: unknown) => (typeof v === 'string' && /^20\d\d-\d\d-\d\d$/.test(v) ? addMonths(v, -2) : v)) as Ledger;
  const label = 'VIR INST COMPLEMENT REFERENCE 0123456789012345678901234567890123456789';
  return { ...avant, operations: avant.operations.map((o) => (o.id === 'complement' ? { ...o, label, normalizedLabel: normalizeLabel(label) } : o)) };
}

async function pageAvec(site: Site, largeur: number): Promise<Page> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'essai-877' });
  const l = plusTot(livre([retour, divers, complement], { facture: false, soldeConnu: false }));
  for (const cle of LEDGER_KEYS) for (const r of l[cle] ?? []) store.upsert(cle, r as never);
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-877-'));
  const chemin = join(dossier, 'grand-livre.sqlite');
  writeFileSync(chemin, store.export());
  store.close();
  try {
    const page = await nouvellePage(site, largeur);
    page.on('dialog', (d) => void d.accept());
    await page.goto(site.url, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => !!document.querySelector('main') && !document.body.textContent?.includes('Ouverture de la base'));
    await allerÀ(page, 'Plus');
    expect(await cliquer(page, 'Réglages')).toBe(true);
    await pause();
    const champ = (await page.evaluateHandle(() => [...document.querySelectorAll<HTMLInputElement>('main input[type="file"]')].find((c) => /sqlite/i.test(c.accept)) ?? null)).asElement();
    await (champ as unknown as { uploadFile(p: string): Promise<void> }).uploadFile(chemin);
    await pause(1_500);
    await allerÀ(page, 'Opérations');
    await pause();
    return page;
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

const mesurer = (page: Page, zone: string) =>
  page.evaluate((zone) => {
    const largeur = document.documentElement.clientWidth;
    const z = document.querySelector(zone);
    return {
      ouvert: !!z,
      page: document.documentElement.scrollWidth - largeur,
      dehors: [...(z?.querySelectorAll('*') ?? [])].filter((e) => e.getBoundingClientRect().right > largeur + 0.5).map((e) => e.className),
    };
  }, zone);
const capturer = async (page: Page, nom: string) => {
  if (process.env['CAPTURE_877']) await page.screenshot({ path: `${process.env['CAPTURE_877']}-${nom}.png`, fullPage: true });
};
const RIEN = { ouvert: true, page: 0, dehors: [] };

describe.skipIf(!navigateur)('[niveau 1] #877 · 20. rien ne déborde', () => {
  let site: Site;
  beforeAll(async () => void (site = await ouvrirLeSite()), 180_000);
  afterAll(() => site?.fermer());

  it.each([375, 1280])('à %i px : confirmer, choisir le compte à la main, confirmer plusieurs', async (largeur) => {
    const page = await pageAvec(site, largeur);
    await page.evaluate(() => (document.querySelector('[data-operation="retour"] .confirmer-compte') as HTMLElement).click());
    await pause();
    expect(await mesurer(page, '[data-operation="retour"] .repartition-du-geste')).toEqual(RIEN);
    await capturer(page, `confirmer-${largeur}`);
    await page.evaluate(() => (document.querySelector('[data-operation="complement"] button.label') as HTMLElement).click());
    await pause();
    await page.evaluate((compte) => {
      const s = [...document.querySelectorAll<HTMLSelectElement>('.panneau-selection select')].find((x) => x.options[0]?.textContent?.startsWith('Virement interne vers'))!;
      s.value = compte;
      s.dispatchEvent(new Event('change', { bubbles: true }));
    }, CHARGES);
    await pause();
    expect(await mesurer(page, '.panneau-selection .repartition-du-geste')).toEqual(RIEN);
    await capturer(page, `designer-${largeur}`);
    // Aucun « Actions sur … » tant qu'une opération est sélectionnée (#1024, point 6).
    await page.evaluate(() => (document.querySelector('.panneau-selection .panneau-tete button') as HTMLElement).click());
    await pause();
    await page.evaluate(() => ([...document.querySelectorAll('main button')].find((b) => /^\s*Actions sur/.test(b.textContent ?? '')) as HTMLElement).click());
    await pause();
    await page.evaluate((compte) => {
      const s = document.querySelector<HTMLSelectElement>('.compte-virements select')!;
      s.value = compte;
      s.dispatchEvent(new Event('change', { bubbles: true }));
    }, CHARGES);
    await pause();
    expect(await page.$$eval('.repartition-apercue', (x) => x.length)).toBeGreaterThan(3);
    expect(await page.$$eval('.reponse-repartition input', (x) => x.length)).toBe(2);
    expect(await mesurer(page, 'main form.edit')).toEqual(RIEN);
    await capturer(page, `groupe-${largeur}`);
  }, 90_000);
});
