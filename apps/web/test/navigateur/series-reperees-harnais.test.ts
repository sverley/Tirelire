/**
 * Harnais d'audit de #458 — « Séries repérées » sur le Bilan, à 375 px, dans le navigateur, pour les
 * seuls points de la ligne « Navigateur » de l'issue. Reprend le test du codeur (niveau marqué par
 * l'auditeur, D83 : C9, par D54, D55 et D59). Plus de 12 séries, une ligne dont les opérations sont
 * dépliées (plus de 12), et le panneau ouvert depuis une ligne : le document ne défile pas en largeur,
 * aucun libellé n'y recouvre son montant (D54), les cibles tactiles du bloc, de la ligne et du panneau
 * font 44 px (D55), et le panneau arrive dans le champ de vision (D59). Le projet, sans budget ni
 * tirelire, est importé par le champ « Importer un fichier… » de Réglages. Le reste se vérifie sans
 * navigateur (`../series-reperees-harnais.test.ts`).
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
const LOYER = 'PRLV SEPA LOYER IMMOBILIER RESIDENCE DES TILLEULS';

/** Sans budget ni tirelire : quinze loyers mensuels importés, au long libellé, et quatorze autres séries mensuelles. */
function historique(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' });
  const ajouter = (id: string, date: string, label: string, amount: number) =>
    l.operations.push({ id, accountId: 'acc-principal', origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated' } satisfies Operation);
  for (let k = 0; k < 15; k++) ajouter(`loyer-${k}`, new Date(Date.UTC(2025, 5 + k, 5)).toISOString().slice(0, 10), LOYER, -euros(1234.56));
  for (let a = 0; a < 14; a++) {
    const label = `PRLV SEPA ABONNEMENTSERVICE${a} TRES LONG LIBELLE DE PRELEVEMENT MENSUEL`;
    for (let k = 0; k < 6; k++) ajouter(`abo-${a}-${k}`, new Date(Date.UTC(2026, 2 + k, 12)).toISOString().slice(0, 10), label, -euros(1000 + a * 3.33));
  }
  return l;
}

async function pageAvec(site: Site, l: Ledger): Promise<Page> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'codeur-458' });
  for (const clé of LEDGER_KEYS) for (const r of l[clé]) store.upsert(clé, r as never);
  const octets = store.export();
  store.close();
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-458-'));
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
    // Depuis #473 (point 3, vi), le bloc est dans le groupe « À ajuster » du Bilan.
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
    const bloc = document.querySelector('.series-reperees') as HTMLElement;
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
    const p = document.querySelector('.panneau-flux') as HTMLElement | null;
    const b = p?.getBoundingClientRect();
    return {
      largeur: document.documentElement.clientWidth,
      defile: document.documentElement.scrollWidth,
      recouvrements,
      petites,
      series: bloc.querySelectorAll('.serie').length,
      operations: bloc.querySelectorAll('.operation-serie').length,
      panneau: !!p,
      haut: b?.top ?? -1,
      bas: b?.bottom ?? -1,
      sousEnTete: document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0,
      auDessusOnglets: document.querySelector('.tabbar')?.getBoundingClientRect().top ?? window.innerHeight,
      hauteur: window.innerHeight,
    };
  });
}

describe.skipIf(!navigateur)('#458 · les séries repérées à 375 px', () => {
  let site: Site;
  let page: Page;
  beforeAll(async () => {
    site = await ouvrirLeSite();
  });
  afterAll(async () => {
    await page?.close();
    await site?.fermer();
  });

  it('[niveau 1] C9 · la liste de plus de 12 séries, une ligne dépliée, le panneau ouvert depuis une ligne : sans défilement en largeur, sans recouvrement, cibles de 44 px, panneau dans le champ de vision', async () => {
    page = await pageAvec(site, historique());
    expect(await cliquer(page, 'Voir les séries')).toBe(true);
    await pause();
    expect(await cliquer(page, 'Ses opérations (15)')).toBe(true);
    await pause();
    const deplie = await mesurer(page);
    expect(deplie.largeur).toBe(375);
    expect(deplie.series).toBe(12);
    expect(deplie.operations).toBe(12);
    expect(deplie.defile, `le document défile en largeur : ${deplie.defile} px`).toBeLessThanOrEqual(deplie.largeur);
    expect(deplie.recouvrements, 'un libellé recouvre son montant').toEqual([]);
    expect(deplie.petites, 'des cibles tactiles de moins de 44 px').toEqual([]);
    // Le panneau, ouvert depuis la dernière ligne affichée : il vient sous elle, dans le champ de vision.
    await page.evaluate(() => {
      const lignes = [...document.querySelectorAll('.series-reperees .serie')];
      (lignes[lignes.length - 1]!.querySelector('button.garder') as HTMLButtonElement).click();
    });
    const ouvert = await mesurer(page);
    expect(ouvert.panneau).toBe(true);
    expect(ouvert.defile).toBeLessThanOrEqual(ouvert.largeur);
    expect(ouvert.recouvrements).toEqual([]);
    expect(ouvert.petites).toEqual([]);
    // Entier entre l'en-tête collant et la barre d'onglets fixe (D59) ; plus grand que la zone, son haut est sous l'en-tête.
    expect(ouvert.haut, `le panneau est sous l’en-tête : ${JSON.stringify(ouvert)}`).toBeGreaterThanOrEqual(ouvert.sousEnTete - 1);
    const tient = ouvert.bas - ouvert.haut <= ouvert.auDessusOnglets - ouvert.sousEnTete;
    if (tient) expect(ouvert.bas, `le panneau est caché par la barre d’onglets : ${JSON.stringify(ouvert)}`).toBeLessThanOrEqual(ouvert.auDessusOnglets + 1);
    else expect(ouvert.haut, `le panneau, plus grand que la zone, n’a pas son haut sous l’en-tête : ${JSON.stringify(ouvert)}`).toBeLessThanOrEqual(ouvert.sousEnTete + 16);
  });
});
