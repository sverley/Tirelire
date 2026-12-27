/**
 * Harnais d'audit de #816, point 11 (C9), repris du codeur : à 375 px, une tirelire et une période dépliées, montants à quatre
 * chiffres et long libellé compris, la page ne défile pas en largeur et aucun texte ne recouvre un montant.
 * Seule cette mesure demande un navigateur ; le reste se vérifie dans `../annee-des-tirelires-816-ecran-harnais.test.ts`.
 * Données inventées (D84) : l'exemple de l'application, un gros mouvement au long libellé.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { LEDGER_KEYS, LedgerStore, exampleLedger } from '@tirelire/core';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site, choisirLecture } from '../harnais.js';

const SQL = await initSqlJs();
const pause = (ms = 200) => new Promise((r) => setTimeout(r, ms));

async function fichier(): Promise<string> {
  const l = exampleLedger();
  const label = 'PRELEVEMENT EUROPEEN REFERENCE-INVENTEE-0000000000000000000123456789 MENSUALITE';
  l.operations.push({ id: 'gros', accountId: 'acc-principal', origin: 'imported', date: '2026-09-04', label, normalizedLabel: label, amount: -987654, state: 'untreated' } as never);
  l.subOperations.push({ id: 's-gros', operationId: 'gros', share: { kind: 'variable' }, tirelireId: 'env-alim' } as never);
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'mesure-816' });
  for (const clé of LEDGER_KEYS) for (const r of l[clé]) store.upsert(clé, r as never);
  for (const clé of ['periodStartDay', 'principalCushion', 'transferThreshold', 'orderRounding'] as const) store.setSetting(clé, l.settings[clé]);
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-816-'));
  const chemin = join(dossier, 'grand-livre.sqlite');
  writeFileSync(chemin, store.export());
  store.close();
  return chemin;
}

describe.skipIf(!navigateur)('#816 · « Vos tirelires, période par période » à 375 px', () => {
  let site: Site;
  let chemin: string;
  beforeAll(async () => {
    site = await ouvrirLeSite();
    chemin = await fichier();
  });
  afterAll(async () => {
    await site?.fermer();
    if (chemin) rmSync(join(chemin, '..'), { recursive: true, force: true });
  });

  it('[niveau 1] C9 — une tirelire et une période dépliées : ni défilement en largeur, ni montant recouvert', async () => {
    const page = await nouvellePage(site);
    page.on('dialog', (d) => void d.accept());
    await page.goto(site.url, { waitUntil: 'networkidle0' });
    await pause(1_000);
    await allerÀ(page, 'Plus');
    expect(await cliquer(page, 'Réglages')).toBe(true);
    await pause(300);
    const champ = (await page.evaluateHandle(() => [...document.querySelectorAll<HTMLInputElement>('main input[type="file"]')].find((c) => /sqlite/i.test(c.accept)) ?? null)).asElement();
    await (champ as unknown as { uploadFile(p: string): Promise<void> }).uploadFile(chemin);
    await pause(1_500);
    await allerÀ(page, 'Bilan');
    expect(await choisirLecture(page, 'Ce qui a été dépensé')).toBe(true);
    await pause();
    expect(await cliquer(page, '12 périodes')).toBe(true);
    await pause();
    const r = await page.evaluate(async () => {
      const bloc = document.querySelector<HTMLElement>('[data-tirelire="env-alim"]')!;
      bloc.querySelector('button')!.click();
      await new Promise((f) => setTimeout(f, 100));
      const periode = bloc.querySelector<HTMLElement>('[data-periode="2026-09"]')!;
      periode.querySelector('button')!.click();
      await new Promise((f) => setTimeout(f, 100));
      const textes = [...bloc.querySelectorAll<HTMLElement>('.nom, .chiffres span, .quoi, .montant')].map((e) => ({ e, r: e.getBoundingClientRect() }));
      const recouvrements = textes.flatMap((a, i) =>
        textes.slice(i + 1).flatMap((b) => (a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1 ? [`${a.e.textContent} / ${b.e.textContent}`] : [])),
      );
      return {
        largeur: document.documentElement.clientWidth,
        defile: document.documentElement.scrollWidth,
        long: periode.textContent?.includes('REFERENCE-INVENTEE') ?? false,
        debordent: textes.filter((x) => x.e.scrollWidth > x.e.clientWidth + 1 && x.e.clientWidth > 0 && getComputedStyle(x.e).display !== 'inline').map((x) => x.e.textContent),
        recouvrements,
      };
    });
    expect(r.largeur).toBe(375);
    expect(r.long).toBe(true);
    expect(r.defile).toBeLessThanOrEqual(r.largeur);
    expect(r.recouvrements).toEqual([]);
    expect(r.debordent).toEqual([]);
    await page.close();
  });
});
