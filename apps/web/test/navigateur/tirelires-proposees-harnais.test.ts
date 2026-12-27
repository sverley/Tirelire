/**
 * Harnais d'audit de #459 : le bloc « Tirelires proposées » du Bilan à 375 px, dans le navigateur, pour les
 * seuls points de la ligne « Navigateur » de l'issue — plus de 12 propositions, une ligne aux opérations
 * dépliées (plus de 12), le panneau « Modifier » ouvert : pas de défilement en largeur, aucun libellé sur
 * son montant (D54), des cibles de 44 px (D55), le panneau dans le champ de vision (D59). Le reste se
 * vérifie sous jsdom (`../tirelires-proposees-ecran-harnais.test.ts`) et au cœur.
 * Repris du test du codeur ; niveau 1, par C9.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import type { Page } from 'puppeteer-core';
import { LEDGER_KEYS, LedgerStore, emptyLedger, euros, normalizeLabel, type Ledger, type Operation } from '@tirelire/core';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site, choisirLecture } from '../harnais.js';

const SQL = await initSqlJs();
const pause = (ms = 200) => new Promise((r) => setTimeout(r, ms));

/** Sans budget : quinze catégories aux longs noms, trois dépenses par mois chacune, et une taxe annuelle gardée. */
function historique(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' });
  for (let c = 0; c < 15; c++) {
    l.categories.push({ id: `cat-${c}`, name: `Alimentation et approvisionnement du foyer ${c}`, nature: 'expense' });
    for (let k = 0; k < 21; k++) {
      const label = `CARTE HYPERMARCHE DU CENTRE COMMERCIAL DES TILLEULS ${c}-${k}`;
      const o: Operation = { id: `o-${c}-${k}`, accountId: 'acc-principal', origin: 'imported', date: new Date(Date.UTC(2026, 1 + Math.floor(k / 3), 5 + (k % 3))).toISOString().slice(0, 10), label, normalizedLabel: normalizeLabel(label), amount: -euros(1234.56 - c), state: 'untreated' };
      l.operations.push(o);
      l.subOperations.push({ id: `s-${c}-${k}`, operationId: o.id, categoryId: `cat-${c}`, share: { kind: 'variable' } });
    }
  }
  l.plannedFlows.push({ id: 'taxe', name: 'Taxe foncière et enlèvement des ordures ménagères', kind: 'fixedCharge', amount: -euros(98765.43), accountId: 'acc-principal', periodicity: { interval: 1, unit: 'year', anchorDate: '2025-10-15' }, dateWindowDays: 5 });
  return l;
}

async function pageAvec(site: Site, l: Ledger): Promise<Page> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'harnais-459' });
  for (const clé of LEDGER_KEYS) for (const r of l[clé]) store.upsert(clé, r as never);
  const octets = store.export();
  store.close();
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-459-'));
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
    // Depuis #473 (point 3, vii), le bloc est dans le groupe « À ajuster » du Bilan.
    expect(await choisirLecture(page, 'À ajuster')).toBe(true);
    await pause(300);
    return page;
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

/** Ce qui se mesure du bloc et du panneau ouvert. */
async function mesurer(page: Page) {
  // Le défilement doux qui amène le panneau dans le champ de vision : attendre qu'il s'arrête.
  let avant = -1;
  for (let fin = Date.now() + 5_000; Date.now() < fin; ) {
    await pause(300);
    const y = await page.evaluate(() => window.scrollY);
    if (y === avant) break;
    avant = y;
  }
  return page.evaluate(() => {
    const bloc = document.querySelector('.tirelires-proposees') as HTMLElement;
    const recouvrements: string[] = [];
    for (const r of bloc.querySelectorAll('.row')) {
      const l = r.querySelector(':scope > .label')?.getBoundingClientRect();
      const n = r.querySelector(':scope > .num')?.getBoundingClientRect();
      if (l && n && l.right > n.left + 0.5 && l.bottom > n.top && n.bottom > l.top) recouvrements.push((r as HTMLElement).innerText.slice(0, 60));
    }
    const petites = [...bloc.querySelectorAll('button, label.cocher, input:not([type=checkbox]), select')]
      .map((e) => [e, e.getBoundingClientRect()] as const)
      .filter(([, b]) => b.width > 0 && (b.height < 44 || b.width < 44))
      .map(([e, b]) => `${(e as HTMLElement).innerText || e.tagName} ${Math.round(b.width)}×${Math.round(b.height)}`);
    const p = document.querySelector('.panneau-proposition') as HTMLElement | null;
    const b = p?.getBoundingClientRect();
    return {
      largeur: document.documentElement.clientWidth,
      defile: document.documentElement.scrollWidth,
      recouvrements,
      petites,
      propositions: bloc.querySelectorAll('.proposition').length,
      operations: bloc.querySelectorAll('.operation-proposition').length,
      panneau: !!p,
      haut: b?.top ?? -1,
      bas: b?.bottom ?? -1,
      sousEnTete: document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0,
      auDessusOnglets: document.querySelector('.tabbar')?.getBoundingClientRect().top ?? window.innerHeight,
      hauteur: window.innerHeight,
    };
  });
}

describe.skipIf(!navigateur)('#459 · les tirelires proposées à 375 px', () => {
  let site: Site;
  let page: Page;
  beforeAll(async () => {
    site = await ouvrirLeSite();
  });
  afterAll(async () => {
    await page?.close();
    await site?.fermer();
  });

  it('[niveau 1] C9 · plus de 12 propositions, une ligne dépliée, le panneau « Modifier » ouvert : sans défilement en largeur, sans recouvrement, cibles de 44 px, panneau dans le champ de vision', async () => {
    page = await pageAvec(site, historique());
    expect(await cliquer(page, 'Voir les propositions')).toBe(true);
    await pause();
    // La deuxième ligne, sous l'échéance : dix-huit opérations sur les six périodes lues.
    await page.evaluate(() => (document.querySelectorAll('.proposition')[1]!.querySelector('.voir-operations') as HTMLElement).click());
    await pause();
    for (const rang of [0, 1, 11]) {
      await page.evaluate((i) => (document.querySelectorAll('.proposition')[i]!.querySelector('.modifier') as HTMLElement).click(), rang);
      const m = await mesurer(page);
      expect(m.largeur).toBe(375);
      expect(m.propositions).toBe(12);
      expect(m.operations).toBe(12);
      expect(m.defile, `le document défile en largeur : ${m.defile} px`).toBeLessThanOrEqual(m.largeur);
      expect(m.recouvrements, 'un libellé recouvre son montant').toEqual([]);
      expect(m.petites, 'des cibles tactiles de moins de 44 px').toEqual([]);
      expect(m.panneau).toBe(true);
      expect(m.haut).toBeGreaterThanOrEqual(m.sousEnTete - 1);
      expect(m.bas, `panneau de ${m.haut} à ${m.bas}`).toBeLessThanOrEqual(m.auDessusOnglets + 1);
    }
  });
});
