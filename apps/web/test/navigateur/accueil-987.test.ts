/** Tests du codeur de #987 : la place de l'accueil, et sa lisibilité sous le doigt (points 9 et 10). */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import type { Page } from 'puppeteer-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ecrireLeProjet, LedgerStore } from '@tirelire/core';
import { fichierInvente } from '../../../../packages/core/test/accueil-987-donnees.js';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site } from '../harnais.js';

const pause = (ms = 300) => new Promise((r) => setTimeout(r, ms));

async function surLeFichier(site: Site, largeur: number, chemin: string): Promise<Page> {
  const page = await nouvellePage(site, largeur, 812);
  page.on('dialog', (d) => void d.accept());
  await page.goto(site.url, { waitUntil: 'networkidle0' });
  await allerÀ(page, 'Plus');
  await cliquer(page, 'Réglages');
  await pause();
  const champ = await page.waitForSelector('input[type=file][accept*=".sqlite"]');
  await (champ as unknown as { uploadFile(p: string): Promise<void> }).uploadFile(chemin);
  await page.waitForSelector('.topbar .accueil-entree');
  await page.click('.topbar .accueil-entree');
  await page.waitForSelector('.accueil [data-tirelire]');
  // Les signaux, et l'avis d'un fichier ouvert non chiffré, sont au-dessus et ne sont pas l'accueil : la mesure de la
  // place se prend sans eux.
  await page.addStyleTag({ content: 'main > .card { display: none !important; }' });
  return page;
}

describe.skipIf(!navigateur)('[niveau 4] #987 · l’accueil dans le navigateur', () => {
  let site: Site;
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-987-'));
  const chemin = join(dossier, 'invente.sqlite');

  beforeAll(async () => {
    const store = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'aaaaaaaaaaaa' });
    ecrireLeProjet(store, fichierInvente());
    writeFileSync(chemin, store.export());
    site = await ouvrirLeSite();
  });
  afterAll(async () => {
    await site?.fermer();
    rmSync(dossier, { recursive: true, force: true });
  });

  it.each([320, 375])('9 et 10 — à %i px', async (largeur) => {
    const page = await surLeFichier(site, largeur, chemin);
    const m = await page.evaluate(() => {
      const r = (e: Element) => e.getBoundingClientRect();
      const lignes = [...document.querySelectorAll('.accueil .ligne')];
      const textes = [...document.querySelectorAll('.accueil *')].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()));
      return {
        hauteurs: lignes.map((e) => ({ h: r(e).height, manque: !!e.querySelector('.neg.sub') })),
        total: r(lignes.at(-1)!).bottom - r(document.querySelector('.accueil h2')!).top,
        premiere: r(document.querySelector('.accueil [data-tirelire]')!).top + window.scrollY,
        tirelires: document.querySelectorAll('[data-tirelire]').length,
        comptes: document.querySelectorAll('[data-compte]').length,
        large: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        chevauche: [...document.querySelectorAll('.accueil .ligne:not(.geste)')].filter((l) => {
          const [nom, montant] = [r(l.children[0]!), r(l.children[1]!)];
          return nom.right > montant.left + 0.5 && nom.bottom > montant.top && montant.bottom > nom.top;
        }).length,
        petits: textes.filter((e) => parseFloat(getComputedStyle(e).fontSize) < 12).length,
        commandes: [...document.querySelectorAll('.accueil button, .topbar .accueil-entree, .tabbar button')].map((b) => ({ t: b.textContent!.trim(), w: r(b).width, h: r(b).height, coupe: b.scrollWidth - b.clientWidth })),
      };
    });
    expect(m.large).toBeLessThanOrEqual(0);
    expect(m.chevauche).toBe(0);
    expect(m.petits).toBe(0);
    for (const c of m.commandes) {
      expect(c.w, c.t).toBeGreaterThanOrEqual(44);
      expect(c.h, c.t).toBeGreaterThanOrEqual(44);
      expect(c.coupe, c.t).toBeLessThanOrEqual(0);
    }
    if (largeur === 375) {
      for (const l of m.hauteurs) expect(l.h).toBeLessThanOrEqual(l.manque ? 76 : 56);
      // La formule du point 9 vaut sans rien en manque ; le fichier en a : chaque ligne en manque a 20 px de plus.
      const enManque = m.hauteurs.filter((l) => l.manque).length;
      expect(m.total).toBeLessThanOrEqual(320 + 56 * (m.tirelires + m.comptes) + 20 * enManque);
      expect(m.premiere).toBeLessThanOrEqual(400);
    }
    await page.close();
  });

  it('9 — sans rien en manque, l’exemple tient dans la formule', async () => {
    const page = await nouvellePage(site, 375, 812);
    await page.goto(site.url, { waitUntil: 'networkidle0' });
    await cliquer(page, 'Charger l\'exemple');
    await page.waitForSelector('.topbar .accueil-entree');
    await page.click('.topbar .accueil-entree');
    await page.waitForSelector('.accueil [data-tirelire]');
    const m = await page.evaluate(() => {
      const r = (e: Element) => e.getBoundingClientRect();
      const lignes = [...document.querySelectorAll('.accueil .ligne')];
      return {
        total: r(lignes.at(-1)!).bottom - r(document.querySelector('.accueil h2')!).top,
        bornes: document.querySelectorAll('[data-tirelire], [data-compte]').length,
        manques: lignes.filter((e) => e.querySelector('.neg.sub')).length,
        hautes: lignes.filter((e) => r(e).height > (e.querySelector('.neg.sub') ? 76 : 56)).length,
      };
    });
    expect(m.hautes).toBe(0);
    expect(m.total).toBeLessThanOrEqual(320 + 56 * m.bornes + 20 * m.manques);
    await page.close();
  });

  it('10 — le clavier seul parcourt l’accueil et fait ses gestes', async () => {
    const page = await surLeFichier(site, 375, chemin);
    const attendus = await page.$$eval('.accueil button', (b) => b.length);
    const atteints = new Set<string>();
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press('Tab');
      const vu = await page.evaluate(() => (document.activeElement?.closest('.accueil') ? document.activeElement.textContent!.trim() : ''));
      if (vu) atteints.add(vu);
    }
    expect(atteints.size).toBe(attendus);
    await page.focus('[data-accueil="a-faire"] button');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.querySelector('.accueil'));
    await page.close();
  });
});
