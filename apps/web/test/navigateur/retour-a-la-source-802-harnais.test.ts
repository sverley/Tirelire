/**
 * Harnais d'audit de #802, ligne « Navigateur : », point 6 : la seule mise en page, à 375 px (C9, D54, D55). L'aperçu
 * du retrait d'un automatisme se lit sans défiler en largeur, et ses boutons font 44 px. Données inventées (D84).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import type { Page } from 'puppeteer-core';
import { LEDGER_KEYS, LedgerStore, applyAutomations, applyPatchToLedger, exampleLedger, normalizeLabel, type Ledger } from '@tirelire/core';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site } from '../harnais.js';

const SQL = await initSqlJs();
const pause = (ms = 300) => new Promise((r) => setTimeout(r, ms));

/** Une opération au libellé sans espace, divisée en parts par une règle, qui revient à la division de son flux. */
function projet(): Ledger {
  const l = exampleLedger();
  const label = 'PRLVSEPAREFERENCEINTERMINABLESANSAUCUNEESPACEDUCREANCIER';
  l.categories.push({ id: 'cat-longue', name: 'Courses du quotidien et de la maison', nature: 'expense' });
  l.plannedFlows.find((f) => f.id === 'flow-internet')!.action = { allocation: [{ categoryId: 'cat-abos', share: { kind: 'fixed', amount: -5000 } }, { categoryId: 'cat-longue', share: { kind: 'variable' } }] };
  l.operations.push(
    { id: 'x', accountId: 'acc-principal', origin: 'imported', date: '2026-08-12', label, normalizedLabel: normalizeLabel(label), amount: -123456, state: 'reconciled', plannedFlowId: 'flow-internet', plannedDate: '2026-08-12' },
    { id: 'v', accountId: 'acc-principal', origin: 'imported', date: '2026-08-13', label: `${label} VIREMENT`, normalizedLabel: normalizeLabel(`${label} VIREMENT`), amount: -98765432, state: 'reconciled', transferAccountId: 'acc-livret' },
  );
  l.automations.push({ id: 'r', name: 'PrélèvementduncreancierauntresLongNomSansEspace', rank: 'm', selection: { labelPattern: 'INTERMINABLE' }, action: { oneOff: true, allocation: [{ categoryId: 'cat-longue', share: { kind: 'percent', pct: 40 } }, { categoryId: 'cat-alim', share: { kind: 'variable' } }] } });
  return applyPatchToLedger(l, applyAutomations(l));
}

async function pageAvec(site: Site, l: Ledger): Promise<Page> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'codeur-802' });
  for (const clé of LEDGER_KEYS) for (const r of l[clé]) store.upsert(clé, r as never);
  const octets = store.export();
  store.close();
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-802-'));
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

describe.skipIf(!navigateur)('[niveau 1] #802 · l’aperçu du retrait d’un automatisme à 375 px', () => {
  let site: Site;
  let page: Page;
  beforeAll(async () => {
    site = await ouvrirLeSite();
  });
  afterAll(async () => {
    await page?.close();
    await site?.fermer();
  });

  it('[niveau 1] C9, D54, D55 — l’aperçu d’un retrait : sans défilement en largeur, sans recouvrement, boutons de 44 px', async () => {
    page = await pageAvec(site, projet());
    await allerÀ(page, 'Opérations');
    expect(await cliquer(page, 'Automatismes')).toBe(true);
    await pause();
    await page.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>('main .row button')].find((b) => b.innerText === '×')!.click());
    await pause();
    const m = await page.evaluate(() => {
      const recouvrements: string[] = [];
      for (const r of document.querySelectorAll('main .row')) {
        const l = r.querySelector(':scope > .label')?.getBoundingClientRect();
        const n = r.querySelector(':scope > .num')?.getBoundingClientRect();
        if (l && n && l.right > n.left + 0.5 && l.bottom > n.top && n.bottom > l.top) recouvrements.push((r as HTMLElement).innerText.slice(0, 60));
      }
      const panneau = document.querySelector<HTMLElement>('main .retrait')!;
      const boutons = [...panneau.querySelectorAll('button')].map((b) => [b.innerText, b.getBoundingClientRect()] as const);
      return {
        operations: panneau.querySelectorAll('.row').length,
        boutons: boutons.map(([n]) => n),
        petits: boutons.filter(([, b]) => b.height < 44 || b.width < 44).map(([n]) => n),
        largeur: document.documentElement.clientWidth,
        defile: document.documentElement.scrollWidth,
        panneau: panneau.scrollWidth - panneau.clientWidth,
        recouvrements,
      };
    });
    if (process.env.CAPTURE) await page.screenshot({ path: process.env.CAPTURE as `${string}.png`, fullPage: true });
    expect(m).toEqual({ operations: 2, boutons: ['Supprimer', 'Annuler'], petits: [], largeur: 375, defile: expect.any(Number), panneau: 0, recouvrements: [] });
    expect(m.defile).toBeLessThanOrEqual(375);
  });
});
