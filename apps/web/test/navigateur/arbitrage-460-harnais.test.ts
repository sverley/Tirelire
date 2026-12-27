/**
 * Harnais d'audit de #460 : « Ce que vos revenus permettent » au Bilan à 375 px, dans le navigateur, pour les
 * seuls points de la ligne « Navigateur » de l'issue — le bloc ouvert, des besoins non couverts, aux longs noms
 * et aux grands montants : pas de défilement en largeur, aucun libellé sur son montant (D54), des cibles de
 * 44 px (D55).
 * Repris du test du codeur ; niveau 1, par C9.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import type { Page } from 'puppeteer-core';
import { LEDGER_KEYS, LedgerStore, emptyLedger, euros, normalizeLabel, type Ledger } from '@tirelire/core';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site, choisirLecture } from '../harnais.js';

const SQL = await initSqlJs();
const pause = (ms = 200) => new Promise((r) => setTimeout(r, ms));

/** Quatre catégories aux longs noms, une taxe annuelle, un revenu qui n'en couvre qu'une part. */
function historique(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' });
  for (let c = 0; c < 4; c++) {
    l.categories.push({ id: `cat-${c}`, name: `Alimentation et approvisionnement du foyer ${c}`, nature: 'expense' });
    for (let k = 0; k < 7; k++) {
      const label = `CARTE HYPERMARCHE ${c}-${k}`;
      l.operations.push({ id: `o-${c}-${k}`, accountId: 'acc-principal', origin: 'imported', date: new Date(Date.UTC(2026, 1 + k, 5)).toISOString().slice(0, 10), label, normalizedLabel: normalizeLabel(label), amount: -euros(12345.67 - c), state: 'untreated' });
      l.subOperations.push({ id: `s-${c}-${k}`, operationId: `o-${c}-${k}`, categoryId: `cat-${c}`, share: { kind: 'variable' } });
    }
  }
  const flux = { accountId: 'acc-principal', dateWindowDays: 5 };
  l.plannedFlows.push(
    { ...flux, id: 'taxe', name: 'Taxe foncière et enlèvement des ordures ménagères', kind: 'fixedCharge', amount: -euros(98765.43), periodicity: { interval: 1, unit: 'year', anchorDate: '2025-10-15' } },
    { ...flux, id: 'salaire', name: 'Salaire', kind: 'income', amount: euros(23456.78), periodicity: { interval: 1, unit: 'month', anchorDate: '2025-01-02' } },
  );
  return l;
}

async function pageAvec(site: Site, l: Ledger): Promise<Page> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'codeur-460' });
  for (const clé of LEDGER_KEYS) for (const r of l[clé]) store.upsert(clé, r as never);
  const octets = store.export();
  store.close();
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-460-'));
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
    await allerÀ(page, 'Bilan');
    expect(await choisirLecture(page, 'À ajuster')).toBe(true);
    await pause(300);
    return page;
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

describe.skipIf(!navigateur)('#460 · l’arbitrage à 375 px', () => {
  let site: Site;
  let page: Page;
  beforeAll(async () => {
    site = await ouvrirLeSite();
  });
  afterAll(async () => {
    await page?.close();
    await site?.fermer();
  });

  it('[niveau 1] C9 · la partie lue sur ses périodes, avec des besoins non couverts : sans défilement en largeur, sans recouvrement, cibles de 44 px', async () => {
    page = await pageAvec(site, historique());
    expect(await cliquer(page, 'Voir les propositions')).toBe(true);
    await pause();
    const m = await page.evaluate(() => {
      const partie = document.querySelector('.arbitrage') as HTMLElement;
      const recouvrements: string[] = [];
      for (const r of partie.querySelectorAll('.row, .rubrique')) {
        const [l, n] = [r.children[0]!.getBoundingClientRect(), r.children[1]!.getBoundingClientRect()];
        if (l.right > n.left + 0.5 && l.bottom > n.top && n.bottom > l.top) recouvrements.push((r as HTMLElement).innerText.slice(0, 60));
      }
      const petites = [...partie.querySelectorAll('button')].map((b) => b.getBoundingClientRect()).filter((b) => b.height < 44 || b.width < 44).length;
      return {
        largeur: document.documentElement.clientWidth,
        defile: document.documentElement.scrollWidth,
        deborde: Math.max(...[...partie.querySelectorAll('*')].map((e) => e.getBoundingClientRect().right)) - partie.getBoundingClientRect().right,
        periodes: partie.querySelectorAll('[data-periode-arbitrage]').length,
        nonCouverts: partie.querySelectorAll('.non-couvert').length,
        boutons: partie.querySelectorAll('button').length,
        recouvrements,
        petites,
      };
    });
    expect(m.largeur).toBe(375);
    expect(m.defile).toBeLessThanOrEqual(m.largeur);
    expect(m.deborde).toBeLessThanOrEqual(0.5);
    expect(m.periodes).toBe(4);
    expect(m.nonCouverts).toBeGreaterThan(4);
    expect(m.boutons).toBe(1);
    expect(m.recouvrements, 'un libellé recouvre son montant').toEqual([]);
    expect(m.petites, 'des cibles tactiles de moins de 44 px').toBe(0);
  });
});
