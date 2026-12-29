/**
 * Harnais d'audit de #550, point 7, dans le navigateur (C9, niveau 1) — le test du codeur : à 375 px, le champ « Mois » déplié, à l'écran Flux
 * prévus comme dans le panneau d'un flux proposé, ne fait pas déborder la page ; chaque case se touche, avec
 * son nom, sur au moins 44 px de haut (D55), et chaque nom de mois se lit en entier.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import type { Page } from 'puppeteer-core';
import { LEDGER_KEYS, LedgerStore, MONTHS_FR, emptyLedger, euros, normalizeLabel, type Ledger } from '@tirelire/core';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site, toutesLesOperations } from '../harnais.js';

const SQL = await initSqlJs();
const pause = (ms = 300) => new Promise((r) => setTimeout(r, ms));
const LIBELLE = 'PRLV SEPA ECOLE SCOLARITE';

function livre(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' });
  l.accounts.push({ id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2020-01-01' });
  l.plannedFlows.push({ id: 'cantine', name: 'Cantine', kind: 'fixedCharge', amount: -euros(60), accountId: 'acc-principal', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-05-05', months: [1, 2, 3, 4, 5, 6, 7, 10, 11, 12] }, dateWindowDays: 5 });
  l.plannedFlows.push({ id: 'virement', name: 'Vers le livret', kind: 'transfer', amount: -euros(50), accountId: 'acc-principal', counterpartAccountId: 'livret', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-05-05' }, dateWindowDays: 5 });
  for (const m of ['05', '06', '07', '08']) l.operations.push({ id: `op${m}`, accountId: 'acc-principal', origin: 'imported', date: `2026-${m}-12`, label: LIBELLE, normalizedLabel: normalizeLabel(LIBELLE), amount: -euros(440), state: 'untreated' });
  return l;
}

async function pageAvec(site: Site, l: Ledger): Promise<Page> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'codeur-550' });
  for (const clé of LEDGER_KEYS) for (const r of l[clé]) store.upsert(clé, r as never);
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-550-'));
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

/** Déplie le champ, comme on le touche, et vérifie le point 7. */
async function verifier(page: Page) {
  await page.evaluate(() => (document.querySelector('.champ-mois summary') as HTMLElement).click());
  await pause(900);
  const m = await page.evaluate(() => {
    const champ = document.querySelector('.champ-mois') as HTMLDetailsElement;
    const vise = [...champ.querySelectorAll<HTMLElement>('summary, button')].map((e) => e.getBoundingClientRect().height);
    const cases = [...champ.querySelectorAll('label')].map((l) => {
      const plage = document.createRange();
      plage.selectNodeContents(l);
      const encre = Math.max(...[...plage.getClientRects()].map((r) => r.right));
      const b = l.getBoundingClientRect();
      return { nom: l.innerText.trim(), haut: b.height, entier: encre <= b.right + 0.5 && b.right <= document.documentElement.clientWidth };
    });
    return { ouvert: champ.open, vise, cases, largeur: document.documentElement.clientWidth, defile: document.documentElement.scrollWidth };
  });
  if (process.env['CAPTURE_550']) await page.screenshot({ path: `${process.env['CAPTURE_550']}-${Date.now()}.png` as `${string}.png` });
  expect(m.ouvert).toBe(true);
  expect(m.largeur).toBe(375);
  expect(m.defile).toBeLessThanOrEqual(m.largeur);
  expect(m.cases.map((c) => c.nom)).toEqual(MONTHS_FR);
  expect(m.cases.filter((c) => c.haut < 44 || !c.entier)).toEqual([]);
  expect(m.vise.filter((h) => h < 44)).toEqual([]);
}
const modifier = (page: Page, nom: string) =>
  page.evaluate((n: string) => {
    const l = [...document.querySelectorAll<HTMLElement>('.ligne-flux, .row')].find((x) => (x.querySelector<HTMLInputElement>('.nom')?.value ?? x.querySelector('strong')?.textContent) === n)!;
    [...l.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Modifier')!.click();
  }, nom);

describe.skipIf(!navigateur)('[niveau 1] #550 · 7. le champ « Mois » déplié à 375 px', () => {
  let site: Site;
  let page: Page;
  beforeAll(async () => {
    site = await ouvrirLeSite();
    page = await pageAvec(site, livre());
  });
  afterAll(async () => {
    await page?.close();
    await site?.fermer();
  });

  it('l’écran Flux prévus : le formulaire d’ajout, le panneau d’une charge fixe, celui d’un virement', async () => {
    await allerÀ(page, 'Plus');
    expect(await cliquer(page, 'Flux prévus')).toBe(true);
    await pause();
    expect(await cliquer(page, 'Ajouter une charge fixe')).toBe(true);
    await pause();
    await verifier(page);
    for (const nom of ['Cantine', 'Vers le livret']) {
      await modifier(page, nom);
      await pause();
      await verifier(page);
    }
  });
  it('le panneau d’un flux proposé', async () => {
    await allerÀ(page, 'Opérations');
    await toutesLesOperations(page);
    await pause();
    await page.evaluate((libelle: string) => [...document.querySelectorAll<HTMLButtonElement>('button.label')].find((x) => x.textContent?.includes(libelle))?.click(), LIBELLE);
    await pause();
    expect(await cliquer(page, 'En faire un flux prévu')).toBe(true);
    expect(await cliquer(page, 'Modifier avant d’enregistrer')).toBe(true);
    await pause();
    await verifier(page);
  });
});
