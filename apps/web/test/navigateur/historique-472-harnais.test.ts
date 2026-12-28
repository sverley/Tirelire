/**
 * Harnais d'audit de #472, composé parmi les tests du codeur, dans le navigateur : les seuls points
 * de la ligne « Navigateur » de l'issue, au niveau 1 (C9, D54, D55). À 375 px, l'écran Opérations avec ses deux points d'entrée, l'écran Saisie et la liste des
 * opérations avec une correction, une correction masquée et un lissage de trois parts, l'écran
 * Automatismes : le document ne défile pas en largeur, aucun libellé n'y recouvre son montant (D54),
 * les cibles tactiles — les deux points d'entrée, « × » — font 44 px (D55). Le projet est l'exemple,
 * ainsi complété, importé par le champ « Importer un fichier… » de Réglages.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import type { Page } from 'puppeteer-core';
import { LEDGER_KEYS, LedgerStore, applyPatchToLedger, correctPlannedOperation, euros, exampleLedger, smoothingAnswer, type Ledger } from '@tirelire/core';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site } from '../harnais.js';

const SQL = await initSqlJs();
const pause = (ms = 300) => new Promise((r) => setTimeout(r, ms));

function projet(): Ledger {
  let l = exampleLedger();
  l = applyPatchToLedger(l, correctPlannedOperation(l, 'flow-loyer', '2026-10-05', euros(650), '2026-10-07'));
  l = applyPatchToLedger(l, correctPlannedOperation(l, 'flow-internet', '2026-10-12', 0, '2026-10-12'));
  l = { ...l, shortfallAnswers: [], operations: l.operations.filter((o) => o.id !== 'op-lissage-tf'), subOperations: l.subOperations.filter((s) => s.operationId !== 'op-lissage-tf') };
  const w = smoothingAnswer(l, 'need-tf', '2026-10-15', [
    { amount: euros(30), date: '2026-08-28' },
    { amount: euros(30), date: '2026-09-28' },
    { amount: euros(40), date: '2026-10-10' },
  ]);
  l = applyPatchToLedger(l, w.patch);
  l = { ...l, shortfallAnswers: [...l.shortfallAnswers, w.answer] };
  // Celui-ci seul : l'exemple a les siens depuis #899.
  l.automations = [{ id: 'auto-long', name: 'Courses du supermarché, un nom assez long pour la ligne', rank: 'm', selection: { labelPattern: 'SUPERMARCHE' }, action: { categoryId: 'cat-alim', state: 'reconcile' } }];
  return l;
}

async function pageAvec(site: Site, l: Ledger): Promise<Page> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'codeur-472' });
  for (const clé of LEDGER_KEYS) for (const r of l[clé]) store.upsert(clé, r as never);
  const octets = store.export();
  store.close();
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-472-'));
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
    await pause();
    const champ = (await page.evaluateHandle(() => [...document.querySelectorAll<HTMLInputElement>('main input[type="file"]')].find((c) => /sqlite/i.test(c.accept)) ?? null)).asElement();
    await (champ as unknown as { uploadFile(p: string): Promise<void> }).uploadFile(chemin);
    await pause(1_500);
    return page;
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

/** Ce qui se mesure de l'écran : défilement en largeur, recouvrements, cibles trop petites parmi `cibles`. */
const mesurer = (page: Page, cibles: string) =>
  page.evaluate((sel: string) => {
    const main = document.querySelector('main')!;
    const recouvrements: string[] = [];
    for (const r of main.querySelectorAll('.row')) {
      const l = r.querySelector(':scope > .label')?.getBoundingClientRect();
      const n = r.querySelector(':scope > .num')?.getBoundingClientRect();
      if (l && n && l.right > n.left + 0.5 && l.bottom > n.top && n.bottom > l.top) recouvrements.push((r as HTMLElement).innerText.slice(0, 60));
    }
    const petites = [...main.querySelectorAll(sel)]
      .map((e) => [e, e.getBoundingClientRect()] as const)
      .filter(([, b]) => b.width > 0 && (b.height < 44 || b.width < 44))
      .map(([e, b]) => `${(e as HTMLElement).innerText.slice(0, 30)} ${Math.round(b.width)}×${Math.round(b.height)}`);
    const t = (e: Element | null) => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();
    return {
      h1: t(main.querySelector('h1')),
      cibles: main.querySelectorAll(sel).length,
      texte: t(main),
      largeur: document.documentElement.clientWidth,
      defile: document.documentElement.scrollWidth,
      recouvrements,
      petites,
    };
  }, cibles);

/** Les deux points d'entrée, et les « × » des lignes. */
const POINTS = '.entrees-historique > button';
const CROIX = '.row button.danger';

describe.skipIf(!navigateur)('#472 · l’historique à 375 px', () => {
  let site: Site;
  let page: Page;
  beforeAll(async () => {
    site = await ouvrirLeSite();
  });
  afterAll(async () => {
    await page?.close();
    await site?.fermer();
  });

  it('[niveau 1] C9, D54, D55 — Opérations et ses deux points d’entrée, la Saisie et la liste avec une correction, une correction masquée et un lissage de trois parts, les Automatismes : sans défilement en largeur, sans recouvrement, cibles de 44 px', async () => {
    page = await pageAvec(site, projet());

    // L'écran Opérations, sur toutes les opérations : les points d'entrée et la liste.
    await allerÀ(page, 'Opérations');
    await page.evaluate(() => {
      const s = [...document.querySelectorAll<HTMLSelectElement>('main select')].find((x) => [...x.options].some((o) => o.textContent?.trim() === 'Non traitées'))!;
      s.value = [...s.options].find((o) => o.textContent?.trim() === 'Toutes')!.value;
      s.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.evaluate(() => {
      // « Voir plus » jusqu'au bout : les corrections d'octobre et le lissage dans la liste.
      for (let i = 0; i < 10; i++) [...document.querySelectorAll('main button')].find((b) => /^Afficher \d+ de plus$/.test(b.textContent ?? ''))?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await pause();
    const ops = await mesurer(page, POINTS);
    expect(ops.largeur).toBe(375);
    expect(ops.cibles).toBe(2);
    expect(ops.texte).toContain('correction de l’opération prévue « Loyer locatif »');
    expect(ops.texte).toContain('masquée, elle n’aura pas lieu');
    expect(ops.texte).toContain('lissage décidé · 3 parts');
    expect(ops.defile, `le document défile en largeur : ${ops.defile} px`).toBeLessThanOrEqual(ops.largeur);
    expect(ops.recouvrements, 'un libellé recouvre son montant').toEqual([]);
    expect(ops.petites, 'des cibles tactiles de moins de 44 px').toEqual([]);

    // La Saisie.
    expect(await cliquer(page, 'Saisie manuelle')).toBe(true);
    await pause();
    const saisie = await mesurer(page, CROIX);
    expect(saisie.h1).toBe('Saisie manuelle');
    expect(saisie.cibles).toBeGreaterThanOrEqual(3);
    expect(saisie.texte).toContain('lissage décidé · 3 parts');
    expect(saisie.defile).toBeLessThanOrEqual(saisie.largeur);
    expect(saisie.recouvrements).toEqual([]);
    expect(saisie.petites).toEqual([]);

    // Les automatismes.
    await allerÀ(page, 'Opérations');
    expect(await cliquer(page, 'Automatismes')).toBe(true);
    await pause();
    const auto = await mesurer(page, CROIX);
    expect(auto.h1).toBe('Automatismes');
    expect(auto.cibles).toBe(1);
    expect(auto.defile).toBeLessThanOrEqual(auto.largeur);
    expect(auto.petites).toEqual([]);
  });
});
