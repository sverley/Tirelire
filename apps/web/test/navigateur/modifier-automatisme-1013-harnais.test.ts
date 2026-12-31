/*
 * Harnais d'audit de #1013, point 8 du « Fait quand » (C9, D54, D55) : « Modifier », la modification ouverte et le panneau d'une
 * opération que deux automatismes classent, à 320, 375 et 1 280 px. Motif de 80 caractères et opérations inventés (D84).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { LEDGER_KEYS, LedgerStore, exampleLedger, normalizeLabel } from '@tirelire/core';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site } from '../harnais.js';

const SQL = await initSqlJs();
const pause = (ms = 300) => new Promise((r) => setTimeout(r, ms));
const MOTIF = `AB${'X'.repeat(78)}`;

async function fichier(): Promise<string> {
  const l = exampleLedger();
  for (let i = 0; i < 3; i++) l.operations.push({ id: `long-${i}`, accountId: 'acc-principal', origin: 'imported', date: `2026-08-1${i}`, label: MOTIF, normalizedLabel: normalizeLabel(MOTIF), amount: -123456789, state: 'reconciled' });
  l.subOperations.push(...[0, 1, 2].map((i) => ({ id: `part-${i}`, operationId: `long-${i}`, share: { kind: 'variable' as const }, categoryId: 'cat-courses' })));
  l.automations.push({ id: 'long', rank: '2', selection: { labelPattern: MOTIF }, action: { categoryId: 'cat-courses' } }, { id: 'etat', rank: '1', selection: { labelPattern: `^${MOTIF}` }, action: { state: 'reconcile' } });
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'essai-1013' });
  for (const clé of LEDGER_KEYS) for (const r of l[clé]) store.upsert(clé, r as never);
  for (const clé of ['periodStartDay', 'principalCushion', 'transferThreshold', 'orderRounding'] as const) store.setSetting(clé, l.settings[clé]);
  const chemin = join(mkdtempSync(join(tmpdir(), 'tirelire-1013-')), 'grand-livre.sqlite');
  writeFileSync(chemin, store.export());
  store.close();
  return chemin;
}

describe.skipIf(!navigateur)('[niveau 1] #1013 · 8 · C9. modifier un automatisme, et l’atteindre depuis une opération', () => {
  let site: Site;
  let chemin: string;
  beforeAll(async () => {
    site = await ouvrirLeSite();
    chemin = await fichier();
  }, 180_000);
  afterAll(async () => {
    await site?.fermer();
    if (chemin) rmSync(join(chemin, '..'), { recursive: true, force: true });
  });

  it.each([320, 375, 1280])('à %i px : rien ne défile en largeur, rien ne se recouvre, chaque geste fait 44 px', async (largeur) => {
    const page = await nouvellePage(site, largeur);
    page.on('dialog', (d) => void d.accept());
    await page.goto(site.url, { waitUntil: 'networkidle0' });
    await pause(1_000);
    await allerÀ(page, 'Plus');
    expect(await cliquer(page, 'Réglages')).toBe(true);
    await pause();
    const champ = (await page.evaluateHandle(() => [...document.querySelectorAll<HTMLInputElement>('main input[type="file"]')].find((c) => /sqlite/i.test(c.accept)) ?? null)).asElement();
    await (champ as unknown as { uploadFile(p: string): Promise<void> }).uploadFile(chemin);
    await pause(1_500);

    const mesurer = (...gestes: string[]) =>
      page.evaluate((gestes: string[]) => {
        const recouverts = [...document.querySelectorAll('main .row')].filter((r) => {
          const a = r.querySelector(':scope > .label')?.getBoundingClientRect();
          const b = r.querySelector(':scope > .num')?.getBoundingClientRect();
          return !!a && !!b && a.right > b.left + 0.5 && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
        }).length;
        const coupes = [...document.querySelectorAll('main .label, main .num, main .modification > *, main .classee-par *')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').length;
        const boutons = gestes.flatMap((g) => [...document.querySelectorAll<HTMLElement>('main button')].filter((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim().startsWith(g)));
        const petits = boutons.filter((b) => b.getBoundingClientRect().width < 44 || b.getBoundingClientRect().height < 44).length;
        return { defile: document.documentElement.scrollWidth - document.documentElement.clientWidth, recouverts, coupes, petits, trouves: boutons.length >= gestes.length };
      }, gestes);
    const bien = { defile: 0, recouverts: 0, coupes: 0, petits: 0, trouves: true };

    await allerÀ(page, 'Opérations');
    expect(await cliquer(page, 'Automatismes')).toBe(true);
    await pause();
    expect(await mesurer('Modifier l’automatisme', 'Nouvel automatisme')).toEqual(bien);
    await page.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>('main [data-automatisme="long"] button')].find((b) => b.textContent!.trim() === 'Modifier')!.click());
    await page.waitForSelector('main form.modification');
    await page.select('main form.modification select', 'cat-abos');
    await pause(500);
    expect(await page.$$eval('main form.modification .card .row', (r) => r.length)).toBe(3);
    expect(await mesurer('Enregistrer les modifications', 'Annuler')).toEqual(bien);
    await page.click('main [data-operation="long-1"] button.label');
    await page.waitForSelector('main .panneau-selection .classee-par button');
    await pause();
    expect(await page.$$eval('main .classee-par button', (b) => b.length)).toBe(2);
    expect(await mesurer('Le libellé')).toEqual(bien);
    const panneau = () => page.evaluate(() => {
      const p = document.querySelector('main .panneau-selection')!.getBoundingClientRect();
      return p.top >= 0 && p.left >= 0 && p.right <= innerWidth + 0.5 && p.bottom <= innerHeight + 0.5;
    });
    expect(await panneau()).toBe(true);
    await page.click('main .classee-par button:last-of-type');
    await page.waitForSelector('main [data-automatisme="etat"]');
    await pause(800);
    // L'automatisme atteint est tout entier entre l'en-tête et la barre d'onglets, avec le focus.
    expect(await page.evaluate(() => {
      const e = document.activeElement as HTMLElement;
      const b = e.getBoundingClientRect();
      return [e.dataset['automatisme'], b.top >= document.querySelector('.topbar')!.getBoundingClientRect().bottom - 0.5, b.bottom <= document.querySelector('.tabbar')!.getBoundingClientRect().top + 0.5];
    })).toEqual(['etat', true, true]);
    await page.close();
  });
});
