/**
 * #570, point 16 (C9, D54, D55) : au Bilan, « À ajuster », une simulation affichée et le panneau de la nouvelle
 * cible ouvert, le document ne défile pas en largeur, et les cases comme les boutons font 44 px. Foyer inventé (D84).
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import type { Page } from 'puppeteer-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LEDGER_KEYS, LedgerStore, emptyLedger, euros, type Ledger, type Need } from '@tirelire/core';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site } from '../harnais.js';
import { mesurer, mesurerLeTexte, mesurerLesCibles } from './mesures.js';

const pause = (ms = 250) => new Promise((r) => setTimeout(r, ms));

function foyer(): Ledger {
  const mensuel = (anchorDate: string) => ({ interval: 1, unit: 'month' as const, anchorDate });
  const l = emptyLedger({ principalCushion: euros(3000), periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte courant commun du foyer', kind: 'principal', openingBalance: euros(10000), openingDate: '2025-12-31' });
  l.accounts.push({ id: 'acc-livret', name: 'Livret de développement durable', kind: 'epargne', openingBalance: euros(10000), openingDate: '2025-12-31' });
  l.plannedFlows.push({ id: 'flow-salaire', name: 'Salaire', kind: 'income', amount: euros(3000), accountId: 'acc-principal', periodicity: mensuel('2026-01-02'), dateWindowDays: 3 });
  l.plannedFlows.push({ id: 'flow-ordre', name: 'Virement livret', kind: 'transfer', amount: euros(-12345), accountId: 'acc-principal', transferAccountId: 'acc-livret', periodicity: mensuel('2026-01-03'), dateWindowDays: 3 } as never);
  const tirelire = (id: string, name: string, solde: number, need: Partial<Need> & { kind: Need['kind'] }) => {
    l.tirelires.push({ id, name, placement: [{ accountId: 'acc-livret', share: { kind: 'variable' } }], openingBalances: [{ accountId: 'acc-livret', amount: euros(solde) }], openingDate: '2026-01-01' });
    l.needs.push({ id: `n-${id}`, tirelireId: id, priority: 20, ...need } as Need);
  };
  tirelire('prec', 'Épargne de précaution', 600, { kind: 'goal', amount: euros(500), monthlyAmount: euros(50), priority: 30 });
  tirelire('voyage', 'Voyage', 600, { kind: 'goal', amount: euros(500), monthlyAmount: euros(60), priority: 31 });
  tirelire('enf', 'Enfants et loisirs', -2400, { kind: 'recurring', amount: euros(200), periodicity: mensuel('2026-01-01') });
  return l;
}

async function ouvrirSur(site: Site, l: Ledger, largeur: number): Promise<Page> {
  const store = await LedgerStore.create({ sqlJs: await initSqlJs() });
  for (const cle of LEDGER_KEYS) for (const r of l[cle]) store.upsert(cle, r as never);
  for (const cle of ['periodStartDay', 'principalCushion'] as const) store.setSetting(cle, l.settings[cle]);
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-570-'));
  const chemin = join(dossier, 'grand-livre.sqlite');
  writeFileSync(chemin, store.export());
  store.close();
  try {
    const page = await nouvellePage(site, largeur);
    page.on('dialog', (d) => void d.accept());
    await page.goto(site.url, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => !!document.querySelector('main') && !document.body.textContent?.includes('Ouverture de la base'));
    await allerÀ(page, 'Plus');
    expect(await cliquer(page, 'Réglages')).toBe(true);
    await pause();
    const champ = (await page.evaluateHandle(() => [...document.querySelectorAll<HTMLInputElement>('main input[type="file"]')].find((c) => /sqlite/i.test(c.accept)) ?? null)).asElement();
    await (champ as unknown as { uploadFile(p: string): Promise<void> }).uploadFile(chemin);
    await pause(1_500);
    await allerÀ(page, 'Bilan');
    expect(await cliquer(page, 'À ajuster')).toBe(true);
    await pause();
    return page;
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

describe.skipIf(!navigateur)('[niveau 4] #570 · 16. la simulation et le panneau, sur un téléphone (C9)', () => {
  let site: Site;
  beforeAll(async () => {
    site = await ouvrirLeSite();
  }, 120_000);
  afterAll(async () => {
    await site?.fermer();
  });

  it('à 375 px : ni débordement, ni chevauchement, cibles de 44 px', async () => {
    const page = await ouvrirSur(site, foyer(), 375);
    try {
      for (const cle of ['goalReached:n-prec', 'cushionCut:2026-10-01', 'deficitCatchUp:enf']) {
        await page.evaluate((k) => document.querySelector<HTMLInputElement>(`[data-gestes="${k}"] input`)!.click(), cle);
        await pause(100);
      }
      await page.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>('[data-gestes="goalReached:n-voyage"] button')].find((b) => b.textContent === 'Relever la cible')!.click());
      await pause(500);
      if (process.env['CAPTURE_570']) await page.screenshot({ path: process.env['CAPTURE_570'], fullPage: true });
      expect(await page.evaluate(() => [!!document.querySelector('[data-simulation] [data-marges] .row'), !!document.querySelector('[data-simulation] [data-ordres] .row'), !!document.querySelector('main form.edit')])).toEqual([true, true, true]);
      const mise = await page.evaluate(mesurer);
      expect(mise.scrollWidth).toBeLessThanOrEqual(375);
      expect(mise.chevauchements).toEqual([]);
      expect((await page.evaluate(mesurerLesCibles, 44, 12)).tropPetites).toEqual([]);
      const texte = await page.evaluate(mesurerLeTexte, 12, 4.5);
      expect([texte.tropPetits, texte.tropPâles]).toEqual([[], []]);
    } finally {
      await page.close();
    }
  }, 90_000);
});
