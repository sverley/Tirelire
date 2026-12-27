// Harnais d'audit de #563 — point 10, dans le navigateur.
/**
 * Le test du codeur, retenu au niveau 1 (C9). Point 10 du « Fait quand » : sur un téléphone, à 320 et 375 px, sur
 * plus de treize périodes d'opérations inventées, « Tout l'historique », détail par période et une
 * catégorie dépliés : rien ne défile en largeur, aucun libellé ne recouvre son montant (D54), les cibles
 * du groupe font 44 px (D55). Ce qui se mesure n'existe que dans un navigateur.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import type { Page } from 'puppeteer-core';
import { LEDGER_KEYS, LedgerStore, exampleLedger } from '@tirelire/core';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site, choisirLecture } from '../harnais.js';
import { mesurer, mesurerLesCibles } from './mesures.js';

const pause = (ms = 200) => new Promise((r) => setTimeout(r, ms));

/** L'exemple, avec de gros montants sur quinze mois, et des opérations des deux sens sans catégorie. */
async function fichier(): Promise<Uint8Array> {
  const l = exampleLedger();
  l.operations = [];
  l.subOperations = [];
  l.shortfallAnswers = [];
  const add = (id: string, date: string, amount: number) =>
    l.operations.push({ id, accountId: 'acc-principal', origin: 'imported', date, label: id.toUpperCase(), normalizedLabel: id.toUpperCase(), amount, state: 'reconciled' });
  for (let i = 0; i < 15; i++) {
    const d = new Date(Date.UTC(2025, 2 + i, 1)).toISOString().slice(0, 10);
    add(`paie${i}`, d, 123456789);
    add(`achat${i}`, d, -98765432);
    add(`courses${i}`, d, -87654321);
    l.subOperations.push({ id: `p${i}`, operationId: `courses${i}`, categoryId: 'cat-alim', tirelireId: 'env-alim', share: { kind: 'fixed', amount: -87654321 } });
  }
  const store = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'audit-563' });
  for (const cle of LEDGER_KEYS) for (const r of l[cle]) store.upsert(cle, r as never);
  const octets = store.export();
  store.close();
  return octets;
}

async function ouvrir(site: Site, largeur: number): Promise<Page> {
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-563-'));
  const chemin = join(dossier, 'grand-livre.sqlite');
  writeFileSync(chemin, await fichier());
  try {
    const page = await nouvellePage(site, largeur);
    page.on('dialog', (d) => void d.accept());
    await page.goto(site.url, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => !!document.querySelector('main') && !document.body.textContent?.includes('Ouverture de la base'));
    await allerÀ(page, 'Plus');
    await cliquer(page, 'Réglages');
    await pause(300);
    const champ = (await page.evaluateHandle(() => [...document.querySelectorAll<HTMLInputElement>('main input[type="file"]')].find((c) => /sqlite/i.test(c.accept)) ?? null)).asElement();
    await (champ as unknown as { uploadFile(p: string): Promise<void> }).uploadFile(chemin);
    await pause(1_500);
    await allerÀ(page, 'Bilan');
    await choisirLecture(page, 'Ce qui a été dépensé');
    return page;
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

describe.skipIf(!navigateur)('[niveau 1] #563 · la synthèse du Bilan sur un téléphone', () => {
  let site: Site;
  beforeAll(async () => {
    site = await ouvrirLeSite();
  });
  afterAll(async () => {
    await site?.fermer();
  });

  it.each([320, 375])('[niveau 1] à %i px : ni défilement, ni recouvrement, ni cible sous 44 px', async (largeur) => {
    const page = await ouvrir(site, largeur);
    expect(await cliquer(page, 'Tout l’historique')).toBe(true);
    expect(await cliquer(page, 'Détail par période')).toBe(true);
    expect(await cliquer(page, 'par période ·')).toBe(true);
    expect(await page.evaluate(() => document.querySelectorAll('[data-detail] [data-periode]').length)).toBeGreaterThanOrEqual(13);
    expect(await page.evaluate(() => document.querySelectorAll('main tbody tr').length)).toBeGreaterThanOrEqual(13);

    for (const durée of ['tout l’historique', 'Dates…']) {
      if (durée === 'Dates…') expect(await cliquer(page, durée)).toBe(true);
      const m = await page.evaluate(mesurer);
      expect(m.clientWidth).toBe(largeur);
      expect(m.scrollWidth, `défile en largeur (${durée})`).toBeLessThanOrEqual(largeur);
      expect(m.chevauchements).toEqual([]);
      expect((await page.evaluate(mesurerLesCibles, 44, 12)).tropPetites).toEqual([]);
    }
    await page.close();
  });
});
