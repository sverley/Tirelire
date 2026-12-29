/**
 * Harnais d'audit de #457 — le panneau « En faire un flux prévu » à 375 px, dans le navigateur, pour les
 * seuls points de la ligne « Navigateur » de l'issue. Reprend le test du codeur (niveaux marqués par
 * l'auditeur, D83). Ouvert depuis une opération et depuis la sélection, avec plus de 12 occurrences :
 * le document ne défile pas en largeur, aucun libellé n'y recouvre son montant (D54), ses cibles
 * tactiles font 44 px (D55), et il arrive dans le champ de vision (D59). Le projet, sans budget ni
 * tirelire, est importé par le champ « Importer un fichier… » de Réglages, comme le harnais du Bilan le
 * fait. Le reste du besoin se vérifie sans navigateur, dans `../flux-depuis-operations-harnais.test.ts`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import type { Page } from 'puppeteer-core';
import { LEDGER_KEYS, LedgerStore, emptyLedger, euros, normalizeLabel, type Ledger, type Operation } from '@tirelire/core';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site, toutesLesOperations } from '../harnais.js';

const SQL = await initSqlJs();
const pause = (ms = 200) => new Promise((r) => setTimeout(r, ms));
const LOYER = 'PRLV SEPA LOYER IMMOBILIER RESIDENCE DES TILLEULS';

/** Quinze loyers mensuels importés, sans budget ni tirelire. */
function historique(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' });
  for (let k = 0; k < 15; k++) {
    const date = new Date(Date.UTC(2025, 5 + k, 5)).toISOString().slice(0, 10);
    const o: Operation = { id: `loyer-${k}`, accountId: 'acc-principal', origin: 'imported', date, label: LOYER, normalizedLabel: normalizeLabel(LOYER), amount: -euros(1234.56), state: 'untreated' };
    l.operations.push(o);
  }
  return l;
}

async function pageAvec(site: Site, l: Ledger): Promise<Page> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'codeur-457' });
  for (const clé of LEDGER_KEYS) for (const r of l[clé]) store.upsert(clé, r as never);
  const octets = store.export();
  store.close();
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-457-'));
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
    await allerÀ(page, 'Opérations');
    await toutesLesOperations(page);
    await pause(300);
    return page;
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

interface Mesure {
  largeur: number;
  defile: number;
  recouvrements: string[];
  petites: string[];
  occurrences: number;
  haut: number;
  bas: number;
  y: number;
  hauteur: number;
}

/** Ce qui se mesure du panneau ouvert. */
async function mesurer(page: Page): Promise<Mesure> {
  await pause(900); // le défilement doux qui l'amène dans le champ de vision
  return page.evaluate(() => {
    const p = document.querySelector('.panneau-flux') as HTMLElement;
    const recouvrements: string[] = [];
    for (const r of p.querySelectorAll('.row')) {
      const l = r.querySelector(':scope > .label')?.getBoundingClientRect();
      const n = r.querySelector(':scope > .num')?.getBoundingClientRect();
      if (l && n && l.right > n.left + 0.5 && l.bottom > n.top && n.bottom > l.top) recouvrements.push((r as HTMLElement).innerText.slice(0, 60));
    }
    const petites = [...p.querySelectorAll('button, label.cocher, input:not([type=checkbox]), select')]
      .map((e) => [e, e.getBoundingClientRect()] as const)
      .filter(([, b]) => b.width > 0 && (b.height < 44 || b.width < 44))
      .map(([e, b]) => `${(e as HTMLElement).innerText || e.tagName} ${Math.round(b.width)}×${Math.round(b.height)}`);
    const b = p.getBoundingClientRect();
    return {
      largeur: document.documentElement.clientWidth,
      defile: document.documentElement.scrollWidth,
      recouvrements,
      petites,
      occurrences: p.querySelectorAll('.occurrence').length,
      haut: b.top,
      bas: b.bottom,
      y: window.scrollY,
      hauteur: window.innerHeight,
    };
  });
}

function verifier(m: Mesure) {
  expect(m.largeur).toBe(375);
  expect(m.defile, `le document défile en largeur : ${m.defile} px pour ${m.largeur}`).toBeLessThanOrEqual(m.largeur);
  expect(m.recouvrements, 'un libellé recouvre son montant').toEqual([]);
  expect(m.petites, 'des cibles tactiles de moins de 44 px').toEqual([]);
  expect(m.occurrences).toBe(12);
  expect(m.haut, `le panneau n’arrive pas dans le champ de vision : ${JSON.stringify(m)}`).toBeGreaterThanOrEqual(0);
  expect(m.haut).toBeLessThan(m.hauteur);
}

describe.skipIf(!navigateur)('#457 · le panneau du flux prévu à 375 px', () => {
  let site: Site;
  let page: Page;
  beforeAll(async () => {
    site = await ouvrirLeSite();
  });
  afterAll(async () => {
    await page?.close();
    await site?.fermer();
  });

  it('[niveau 2] depuis l’opération ouverte : pas de défilement en largeur, aucun recouvrement, cibles de 44 px, dans le champ de vision', async () => {
    page = await pageAvec(site, historique());
    await page.evaluate((libelle: string) => {
      const b = [...document.querySelectorAll<HTMLButtonElement>('button.label')].find((x) => x.textContent?.includes(libelle));
      b?.click();
    }, LOYER);
    await pause();
    expect(await cliquer(page, 'En faire un flux prévu')).toBe(true);
    verifier(await mesurer(page));
    expect(await cliquer(page, 'Fermer')).toBe(true);
  });

  it('[niveau 2] depuis la sélection : de même', async () => {
    await page.evaluate(() => {
      const c = [...document.querySelectorAll('label.f')].find((x) => x.textContent?.includes('Libellé contient'))?.querySelector('input') as HTMLInputElement;
      c.value = 'LOYER';
      c.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await pause();
    expect(await cliquer(page, 'Actions sur')).toBe(true);
    expect(await cliquer(page, 'En faire un flux prévu')).toBe(true);
    verifier(await mesurer(page));
  });
});
