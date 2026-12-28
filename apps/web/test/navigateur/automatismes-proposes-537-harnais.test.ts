/**
 * Harnais d'audit de #537, composé parmi les tests du codeur : ligne « Navigateur » de l'issue (C9, D54, D55) : à 375 px, l'écran « Automatismes » avec deux
 * propositions, dont une avec contradictions, leurs trois listes dépliées : le document ne défile pas en
 * largeur, aucun libellé n'y recouvre son montant, et ses boutons font 44 px. Données inventées (D84).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import type { Page } from 'puppeteer-core';
import { LEDGER_KEYS, LedgerStore, applyBulkAction, applyPatchToLedger, exampleLedger, normalizeLabel, type Ledger } from '@tirelire/core';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site } from '../harnais.js';

const SQL = await initSqlJs();
const pause = (ms = 300) => new Promise((r) => setTimeout(r, ms));

function projet(): Ledger {
  let l = exampleLedger();
  const compte = l.accounts.find((a) => a.kind === 'principal')!.id;
  l.categories.push({ id: 'cat-longue', name: 'Courses du quotidien et de la maison', nature: 'expense', parentId: 'cat-alim' });
  for (const [nom, contre] of [['SUPERMARCHE DU CENTRE COMMERCIAL DES QUATRE VENTS', 0], ['PRLVSEPAREFERENCEINTERMINABLESANSAUCUNEESPACEDUCREANCIER', 1]] as const) {
    const ids = Array.from({ length: 8 }, (_, i) => {
      const label = `CARTE X1234 0${i + 1}/03 ${nom}`;
      l.operations.push({ id: `${nom}-${i}`, accountId: compte, origin: 'imported', date: `2026-08-0${i + 1}`, label, normalizedLabel: normalizeLabel(label), amount: -123456 - i, state: 'untreated', suggestedCategory: 'Hypermarchés et supermarchés' });
      return `${nom}-${i}`;
    });
    l = applyPatchToLedger(l, applyBulkAction(l, ids.slice(0, 4), { categoryId: 'cat-longue', state: 'lock' }));
    if (contre) l = applyPatchToLedger(l, applyBulkAction(l, ids.slice(4, 5), { categoryId: 'cat-alim', state: 'lock' }));
  }
  return l;
}

async function pageAvec(site: Site, l: Ledger): Promise<Page> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'codeur-537' });
  for (const clé of LEDGER_KEYS) for (const r of l[clé]) store.upsert(clé, r as never);
  const octets = store.export();
  store.close();
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-537-'));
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

describe.skipIf(!navigateur)('[niveau 1] #537 · les automatismes proposés à 375 px', () => {
  let site: Site;
  let page: Page;
  beforeAll(async () => {
    site = await ouvrirLeSite();
  });
  afterAll(async () => {
    await page?.close();
    await site?.fermer();
  });

  it('[niveau 1] C9, D54, D55 — trois propositions, dont celle de l’exemple (#899), leurs listes dépliées : sans défilement en largeur, sans recouvrement, boutons de 44 px', async () => {
    page = await pageAvec(site, projet());
    await allerÀ(page, 'Opérations');
    expect(await cliquer(page, 'Automatismes')).toBe(true);
    await pause();
    await page.evaluate(() => document.querySelectorAll<HTMLButtonElement>('.proposition .deplier').forEach((b) => b.click()));
    await pause();
    const m = await page.evaluate(() => {
      const recouvrements: string[] = [];
      for (const r of document.querySelectorAll('main .row')) {
        const l = r.querySelector(':scope > .label')?.getBoundingClientRect();
        const n = r.querySelector(':scope > .num')?.getBoundingClientRect();
        if (l && n && l.right > n.left + 0.5 && l.bottom > n.top && n.bottom > l.top) recouvrements.push((r as HTMLElement).innerText.slice(0, 60));
      }
      const boutons = [...document.querySelectorAll<HTMLElement>('.proposition button')];
      const petits = boutons.map((b) => [b.innerText, b.getBoundingClientRect()] as const).filter(([, b]) => b.height < 44 || b.width < 44);
      return {
        propositions: document.querySelectorAll('.proposition').length,
        listes: document.querySelectorAll('.proposition .operations').length,
        boutons: boutons.map((b) => b.innerText.replace(/ \(.*/, '')),
        largeur: document.documentElement.clientWidth,
        defile: document.documentElement.scrollWidth,
        recouvrements,
        petits: petits.map(([t, b]) => `${t} ${Math.round(b.width)}×${Math.round(b.height)}`),
      };
    });
    expect(m.largeur).toBe(375);
    expect(m.propositions).toBe(3);
    expect(m.listes).toBe(6);
    expect(new Set(m.boutons)).toEqual(new Set(['Garder', 'Modifier', 'Écarter', 'Classées à la main', 'Classées autrement', 'À classer']));
    expect(m.defile).toBeLessThanOrEqual(m.largeur);
    expect(m.recouvrements).toEqual([]);
    expect(m.petits).toEqual([]);
    if (process.env.CAPTURE) await page.screenshot({ path: process.env.CAPTURE, fullPage: true });
  });
});
