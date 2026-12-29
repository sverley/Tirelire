/**
 * Test du codeur de #487 dans le navigateur, à 375 px, sur le point de sa ligne « Navigateur : » : le
 * panneau d'une opération non classée qui porte une proposition, la catégorie et la sous-catégorie de la
 * banque longues (D54, D55). L'exemple, et une opération inventée (D84).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import type { Page } from 'puppeteer-core';
import { LEDGER_KEYS, LedgerStore, exampleLedger, normalizeLabel } from '@tirelire/core';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site } from '../harnais.js';

const SQL = await initSqlJs();
const pause = (ms = 300) => new Promise((r) => setTimeout(r, ms));
const LONGUE = 'Dépenses de la maison, entretien, réparations et aménagements divers';
const SOUS = 'Anticonstitutionnellementetsansaucunblancpourcouperlaligne';
const LIBELLE = 'ZZ OPERATION A PROPOSITION';

describe.skipIf(!navigateur)('[niveau 4] #487 · la proposition de la banque à 375 px', () => {
  let site: Site;
  let page: Page;
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-487-'));
  beforeAll(async () => {
    site = await ouvrirLeSite();
    const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'codeur-487' });
    const l = exampleLedger();
    for (const clé of LEDGER_KEYS) for (const r of l[clé]) store.upsert(clé, r as never);
    store.upsert('categories', { id: 'c-longue', name: LONGUE, nature: 'expense' });
    store.upsert('operations', { id: 'op-487', accountId: 'acc-principal', origin: 'imported', date: '2026-08-15', label: LIBELLE, normalizedLabel: normalizeLabel(LIBELLE), amount: -123456789, state: 'untreated', suggestedCategory: LONGUE, suggestedSubcategory: SOUS });
    const chemin = join(dossier, 'grand-livre.sqlite');
    writeFileSync(chemin, store.export());
    store.close();
    page = await nouvellePage(site);
    page.on('dialog', (d) => void d.accept());
    await page.goto(site.url, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => !!document.querySelector('main') && !document.body.textContent?.includes('Ouverture de la base'), { timeout: 15_000 });
    await allerÀ(page, 'Plus');
    expect(await cliquer(page, 'Réglages')).toBe(true);
    await pause();
    const champ = (await page.evaluateHandle(() => [...document.querySelectorAll<HTMLInputElement>('main input[type="file"]')].find((c) => /sqlite/i.test(c.accept)) ?? null)).asElement();
    await (champ as unknown as { uploadFile(p: string): Promise<void> }).uploadFile(chemin);
    await pause(1_500);
  }, 120_000);
  afterAll(async () => {
    await page?.close();
    await site?.fermer();
    rmSync(dossier, { recursive: true, force: true });
  });

  it('le document ne défile pas en largeur, aucun libellé ne recouvre son montant, le bouton fait 44 px', async () => {
    await allerÀ(page, 'Opérations');
    await pause();
    await page.evaluate((l: string) => [...document.querySelectorAll<HTMLElement>('main .row > button.label')].find((b) => b.textContent!.includes(l))!.click(), LIBELLE);
    await pause();
    const m = await page.evaluate((l: string) => {
      const boite = (e: Element) => {
        const r = document.createRange();
        r.selectNodeContents(e);
        const b = r.getBoundingClientRect();
        return { g: b.left, d: b.right, h: b.top, b: b.bottom };
      };
      const bouton = document.querySelector('[data-categorie-banque] button')!;
      const b = bouton.getBoundingClientRect();
      const ligne = [...document.querySelectorAll('main .row')].find((r) => r.querySelector(':scope > button.label')?.textContent!.includes(l))!;
      return {
        fenetre: document.documentElement.clientWidth,
        document: document.documentElement.scrollWidth,
        texte: document.querySelector('[data-categorie-banque] p')!.textContent,
        phrase: boite(document.querySelector('[data-categorie-banque] p')!),
        bouton: { nom: bouton.textContent, g: b.left, d: b.right, h: b.height, dansLeBouton: boite(bouton) },
        // Le montant flotte à côté du libellé, dans le bouton de la ligne (#993).
        libelle: boite(ligne.querySelector(':scope > button.label strong')!),
        montant: boite(ligne.querySelector(':scope > button.label > .num')!),
      };
    }, LIBELLE);
    expect(m.fenetre).toBe(375);
    expect(m.document).toBeLessThanOrEqual(m.fenetre);
    expect(m.texte).toContain(`${LONGUE} / ${SOUS}`);
    expect(m.bouton.nom).toBe(`Classer dans « ${LONGUE} »`);
    expect(m.bouton.h).toBeGreaterThanOrEqual(44);
    for (const x of [m.phrase, m.bouton]) {
      expect(x.g).toBeGreaterThanOrEqual(0);
      expect(x.d).toBeLessThanOrEqual(375);
    }
    expect(m.bouton.dansLeBouton.d).toBeLessThanOrEqual(m.bouton.d + 1);
    expect(m.libelle.d <= m.montant.g + 1 || m.libelle.b <= m.montant.h + 1 || m.montant.b <= m.libelle.h + 1, JSON.stringify([m.libelle, m.montant])).toBe(true);
  });
});
