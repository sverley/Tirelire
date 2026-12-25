/**
 * Harnais d'audit de #844, point 13 : à 375 px, une carte à quatre ordres, dont un en écart et un gardé, se lit sans débordement, et chaque
 * bouton est dans le cadre de son ordre. Pour la ligne « Navigateur » de l'issue. Données inventées (D84).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import type { Page } from 'puppeteer-core';
import { LEDGER_KEYS, LedgerStore, type Ledger } from '@tirelire/core';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site } from '../harnais.js';

import { ranges } from '../ordres-844-donnees.js';

const SQL = await initSqlJs();
const pause = (ms = 200) => new Promise((r) => setTimeout(r, ms));

async function pageAvec(site: Site, l: Ledger): Promise<Page> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'codeur-844' });
  for (const clé of LEDGER_KEYS) for (const r of l[clé]) store.upsert(clé, r as never);
  const octets = store.export();
  store.close();
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-844-'));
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
    await allerÀ(page, 'Plan');
    await pause(300);
    return page;
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

describe.skipIf(!navigateur)('#844 · quatre ordres à 375 px', () => {
  let site: Site;
  let page: Page;
  beforeAll(async () => {
    site = await ouvrirLeSite();
  });
  afterAll(async () => {
    await page?.close();
    await site?.fermer();
  });

  it('[niveau 3] point 13 · sans débordement ni recouvrement, chaque bouton dans le cadre de son ordre', async () => {
    const nom = (x: string) => `Provision pour l’entretien et l’équipement ${x}`;
    page = await pageAvec(
      site,
      ranges([
        { id: 'a', nom: nom('de la maison'), demande: 123456, vire: 100000 },
        { id: 'b', nom: nom('de la voiture'), demande: 234567, vire: 98765, garde: true },
        { id: 'c', nom: 'Taxe', demande: 10000, vire: 10000 },
        { id: 'd', nom: 'Vacances', demande: 20000, vire: 20000 },
      ]),
    );
    const m = await page.evaluate(() => {
      const carte = document.querySelector('[data-compte-plan="livret"]') as HTMLElement;
      const ordres = [...carte.querySelectorAll<HTMLElement>('[data-ordre-plan]')];
      const recouvrements: string[] = [];
      for (const r of carte.querySelectorAll('.row')) {
        const [l, n] = [r.children[0]!.getBoundingClientRect(), r.children[1]!.getBoundingClientRect()];
        if (l.right > n.left + 0.5 && l.bottom > n.top && n.bottom > l.top) recouvrements.push((r as HTMLElement).innerText.slice(0, 60));
      }
      return {
        largeur: document.documentElement.clientWidth,
        defile: document.documentElement.scrollWidth,
        deborde: Math.max(...ordres.flatMap((o) => [...o.querySelectorAll('*')].map((e) => e.getBoundingClientRect().right - o.getBoundingClientRect().right))),
        recouvrements,
        boutons: ordres.map((o) => [...o.querySelectorAll('.actions button')].map((b) => b.getAttribute('aria-label'))),
        petites: ordres.flatMap((o) => [...o.querySelectorAll('.actions button')]).filter((b) => b.getBoundingClientRect().height < 44).length,
      };
    });
    expect(m.largeur).toBe(375);
    expect(m.defile).toBeLessThanOrEqual(375);
    expect(m.deborde).toBeLessThanOrEqual(0.5);
    expect(m.recouvrements).toEqual([]);
    expect(m.boutons.map((b) => b.length)).toEqual([3, 2, 1, 1]);
    expect(m.boutons[1]![0]).toContain('Reprendre la proposition : « Virement Provision pour l’entretien et l’équipement de la voiture »');
    expect(m.petites).toBe(0);
  });
});
