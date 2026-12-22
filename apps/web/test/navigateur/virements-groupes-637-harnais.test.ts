/**
 * Harnais d'audit de #637 — la ligne « Navigateur : » : l'aperçu de la confirmation groupée à 375 px.
 * Un fichier à part : un navigateur ne se joue pas avec les deux autres fichiers du harnais.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import type { Page } from 'puppeteer-core';
import { LEDGER_KEYS, LedgerStore } from '@tirelire/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site } from '../harnais.js';
import { CHARGES, grandLivre, mois, operation } from '../../../../packages/core/test/donnees-637';

const LONG = 'VIR RECU DE: M. DUPONT MOTIF: EAU REF 0000000000000000000000000000000000 REGULARISATION ANNUELLE';
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.runIf(navigateur)('#637 — l’aperçu à 375 px', () => {
  let site: Site;
  let page: Page;
  beforeAll(async () => {
    site = await ouvrirLeSite();
    const l = grandLivre();
    l.operations.push(operation('long', '2025-12-20', 5000, LONG), operation('face', '2025-12-20', -5000, LONG, CHARGES));
    l.operations.find((o) => o.id === mois(1))!.label = LONG;
    const store = await LedgerStore.create({ sqlJs: await initSqlJs() });
    for (const cle of LEDGER_KEYS) for (const r of l[cle]) store.upsert(cle, r as never);
    const base = join(mkdtempSync(join(tmpdir(), 'tirelire-637-')), 'grand-livre.sqlite');
    writeFileSync(base, store.export());
    store.close();
    page = await nouvellePage(site);
    page.on('dialog', (d) => void d.accept());
    await page.goto(site.url, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => !!document.querySelector('main') && !document.body.textContent?.includes('Ouverture de la base'));
    await allerÀ(page, 'Plus');
    expect(await cliquer(page, 'Réglages')).toBe(true);
    const champ = await page.waitForSelector('main input[type="file"][accept*="sqlite"]');
    await (champ as unknown as { uploadFile(p: string): Promise<void> }).uploadFile(base);
    await pause(1_500);
    await allerÀ(page, 'Opérations');
    expect(await cliquer(page, 'Actions sur')).toBe(true);
    await page.select('.compte-virements select', CHARGES);
    await pause(300);
  }, 120_000);
  afterAll(async () => site?.fermer());

  it('[niveau 3] le document ne défile pas en largeur, aucun libellé ne recouvre son montant (D54), chaque case offre 44 px (D55)', async () => {
    const vu = await page.evaluate(() => {
      const lignes = [...document.querySelectorAll('.apercu-virements .row')].map((r) => {
        const libelle = r.querySelector('.label')!.getBoundingClientRect();
        const montant = r.querySelector('.num')!.getBoundingClientRect();
        const caseCible = r.querySelector('label.cocher')!.getBoundingClientRect();
        return { chevauche: libelle.right > montant.left + 0.5, droite: montant.right, largeur: caseCible.width, hauteur: caseCible.height, texte: r.textContent ?? '' };
      });
      return { lignes, defile: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    });
    expect(vu.lignes).toHaveLength(13);
    expect(vu.lignes.some((l) => l.texte.includes('S’appariera') && l.texte.includes('Aussi proposée') && l.texte.includes(LONG))).toBe(true);
    expect(vu.defile).toBeLessThanOrEqual(0);
    for (const l of vu.lignes) {
      expect(l.chevauche).toBe(false);
      expect(l.droite).toBeLessThanOrEqual(375);
      expect(Math.min(l.largeur, l.hauteur)).toBeGreaterThanOrEqual(44);
    }
  });
});
