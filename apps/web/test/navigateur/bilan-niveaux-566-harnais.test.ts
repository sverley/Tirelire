/**
 * Harnais d'audit de #566 dans le navigateur (test du codeur), point 7, à 375 px : avec une catégorie de quatrième niveau qui a des dépenses, le Bilan ne
 * défile pas en largeur, et le libellé d'aucune ligne ne recouvre son montant (C9, D54). Données inventées (D84). Niveau 1 (D83).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import type { Page } from 'puppeteer-core';
import { LEDGER_KEYS, LedgerStore } from '@tirelire/core';
import { foyer, poser } from '../../../../packages/core/test/bilan-niveaux-566-foyer.js';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site, choisirLecture } from '../harnais.js';

const pause = (ms = 300) => new Promise((r) => setTimeout(r, ms));

async function fichier(chemin: string) {
  const store = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'codeur-566' });
  const l = foyer(false);
  // Un nom de vingt caractères, un nom sans espace où couper, et un montant à cinq chiffres.
  l.categories.find((c) => c.id === 'chauffage')!.name = 'Chauffage électrique';
  l.categories.find((c) => c.id === 'eau')!.name = 'Approvisionnementeneaupotable';
  poser(l, 'travaux', '2026-08-20', -54321, ['chauffage', 54321]);
  poser(l, 'rentree', '2026-09-03', -12345, ['chauffage', 12345]);
  for (const k of LEDGER_KEYS) for (const r of l[k]) store.upsert(k, r as never);
  writeFileSync(chemin, store.export());
  store.close();
}

describe.skipIf(!navigateur)('[niveau 1] #566 · les niveaux du Bilan à 375 px', () => {
  let site: Site;
  let page: Page;
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-566-'));
  beforeAll(async () => {
    await fichier(join(dossier, 'budget.sqlite'));
    site = await ouvrirLeSite();
    page = await nouvellePage(site);
    page.on('dialog', (d) => void d.accept());
    await page.goto(site.url, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => !!document.querySelector('main') && !document.body.textContent?.includes('Ouverture de la base'), { timeout: 15_000 });
    await allerÀ(page, 'Plus');
    expect(await cliquer(page, 'Réglages')).toBe(true);
    await pause();
    const champ = (await page.evaluateHandle(() => [...document.querySelectorAll<HTMLInputElement>('main input[type="file"]')].find((c) => /sqlite/i.test(c.accept)) ?? null)).asElement();
    await (champ as unknown as { uploadFile(p: string): Promise<void> }).uploadFile(join(dossier, 'budget.sqlite'));
    await pause(1_500);
  }, 120_000);
  afterAll(async () => {
    await page?.close();
    await site?.fermer();
    rmSync(dossier, { recursive: true, force: true });
  });

  it('7 — rien ne défile en largeur, chaque niveau est plus en retrait, aucun libellé ne recouvre son montant', async () => {
    await allerÀ(page, 'Bilan');
    expect(await choisirLecture(page, 'Ce qui a été dépensé')).toBe(true);
    await pause();
    const lu = await page.evaluate(() => ({
      fenetre: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth,
      lignes: [...document.querySelectorAll('.ligne-bilan')].map((l) => {
        const boite = (e: Element) => {
          const r = document.createRange();
          r.selectNodeContents(e);
          return r.getBoundingClientRect();
        };
        const montant = l.querySelector('button.row > .num');
        return {
          nom: l.querySelector('strong')!.textContent!,
          niveau: Number((l as HTMLElement).dataset['niveau']),
          gauche: boite(l.querySelector('strong')!).left,
          droite: Math.max(...[...l.querySelectorAll('.label strong, .label .sub')].map((e) => boite(e).right)),
          montant: montant ? { g: boite(montant).left, d: boite(montant).right } : undefined,
          haut: l.querySelector('button.row')!.getBoundingClientRect().height,
        };
      }),
    }));
    expect(lu.fenetre).toBe(375);
    expect(lu.document).toBeLessThanOrEqual(375);
    const chaine = ['Logement', 'Énergie', 'Électricité', 'Chauffage électrique'].map((n) => lu.lignes.find((l) => l.nom === n)!);
    expect(chaine.map((l) => l.niveau)).toEqual([1, 2, 3, 4]);
    for (let i = 1; i < 4; i++) expect(chaine[i]!.gauche).toBeGreaterThan(chaine[i - 1]!.gauche + 10);
    for (const l of lu.lignes) {
      expect(l.haut, l.nom).toBeGreaterThanOrEqual(44);
      if (!l.montant) continue;
      expect(l.droite, l.nom).toBeLessThanOrEqual(l.montant.g);
      expect(l.montant.d, l.nom).toBeLessThanOrEqual(375);
    }
  });
});
