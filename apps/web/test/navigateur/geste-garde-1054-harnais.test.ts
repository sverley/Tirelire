/**
 * Harnais d'audit de #1054, point 9 — à 320, 375 et 1 280 px, sur l'exemple : le panneau d'une opération classée, marquée
 * ponctuelle et renommée, la case cochée ; puis celui des deux « CARTE PHARMACIE », le libellé rempli. Rien ne défile en
 * largeur, le panneau tient dans la fenêtre, et ce que l'automatisme posera s'y lit en entier (C9, D54, D55).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BrowserContext, Page } from 'puppeteer-core';
import { allerÀ, navigateur, ouvrirLeSite, type Site } from '../harnais.js';

const pause = (ms: number) => new Promise((fin) => setTimeout(fin, ms));
/** 80 caractères sans espace. */
const LONG = 'Pharmacie'.padEnd(80, 'x');

const mesurer = (page: Page) =>
  page.evaluate(() => {
    const boite = (e: Element) => e.getBoundingClientRect();
    const panneau = document.querySelector('main .panneau-selection')!;
    const p = boite(panneau);
    const effet = panneau.querySelector('.effet-automatisme')!;
    const garde = effet.closest('.semblables, .reunion')!;
    const cibles = [garde.querySelector('label.check')!, panneau.querySelector('.semblables > button') ?? panneau.querySelector('form.plusieurs button[type="submit"]')!];
    return {
      deborde: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      dehors: p.left < -0.5 || p.top < -0.5 || p.right > window.innerWidth + 0.5 || p.bottom > window.innerHeight + 0.5,
      effetCoupe: effet.scrollWidth - effet.clientWidth,
      corpsDeborde: [...panneau.querySelectorAll('.panneau-corps')].reduce((s, e) => s + e.scrollWidth - e.clientWidth, 0),
      effet: effet.textContent,
      petites: cibles.map((c) => boite(c)).filter((b) => b.height < 43.5 || b.width < 43.5).map((b) => `${Math.round(b.width)}×${Math.round(b.height)}`),
    };
  });

describe.skipIf(!navigateur)('[niveau 1] #1054 · C9. · la proposition et l’effet de l’automatisme dans les deux panneaux', () => {
  let site: Site;
  beforeAll(async () => {
    site = await ouvrirLeSite();
  });
  afterAll(async () => {
    await site?.fermer();
  });

  const remplir = (page: Page, libelle: string, valeur: string) =>
    page.evaluate(
      (libelle, valeur) => {
        const champ = [...document.querySelectorAll('main .panneau-selection label.f')].find((l) => l.textContent?.trim().startsWith(libelle))!.querySelector<HTMLInputElement | HTMLSelectElement>('input, select')!;
        champ.value = champ instanceof HTMLSelectElement ? [...champ.options].find((o) => o.textContent?.trim() === valeur)!.value : valeur;
        champ.dispatchEvent(new Event(champ instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
      },
      libelle,
      valeur,
    );
  const presser = async (page: Page, nom: string) => {
    await page.evaluate((nom) => [...document.querySelectorAll<HTMLButtonElement>('main .panneau-selection button')].find((b) => b.textContent?.trim() === nom)!.click(), nom);
    await pause(150);
  };

  for (const largeur of [320, 375, 1280])
    for (const libelle of ['Pharmacie du coin', LONG])
      it(`point 9 — ${largeur} px, libellé de ${libelle.length} caractères`, async () => {
        const contexte: BrowserContext = await site.chrome.createBrowserContext();
        const page = await contexte.newPage();
        const telephone = largeur < 700;
        await page.setViewport({ width: largeur, height: telephone ? 700 : 800, isMobile: telephone, hasTouch: telephone });
        await page.goto(site.url, { waitUntil: 'networkidle0' });
        await page.waitForFunction(() => !document.body.textContent?.includes('Ouverture de la base'));
        await page.evaluate(() => [...document.querySelectorAll('button')].find((x) => x.textContent?.includes("Charger l'exemple"))?.click());
        await page.waitForFunction(() => [...document.querySelectorAll('h2')].some((h) => h.textContent === 'Tirelires'));
        await allerÀ(page, 'Opérations');
        await page.waitForSelector('main .ligne-groupe');
        const ouvrirLeGroupe = () => page.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>('main .ligne-groupe')].find((b) => b.textContent?.includes('PHARMACIE'))!.click());

        // Les deux, le champ « Libellé » rempli, une catégorie choisie, la case cochée.
        await ouvrirLeGroupe();
        await page.waitForSelector('main form.plusieurs');
        await remplir(page, 'Catégorie', 'Courses');
        await presser(page, 'Renommer');
        await remplir(page, 'Libellé', libelle);
        await page.click('main .reunion label.check');
        await page.waitForSelector('main .reunion .effet-automatisme');
        await pause(400);
        const plusieurs = await mesurer(page);
        expect(plusieurs.effet).toContain(libelle);
        expect(plusieurs).toMatchObject({ deborde: 0, dehors: false, effetCoupe: 0, corpsDeborde: 0, ...(telephone ? { petites: [] } : {}) });

        // Une seule : classée, marquée ponctuelle, renommée, la case cochée.
        await pause(100);
        await page.click('main [data-operation].du-groupe > button.label');
        await page.waitForSelector('main .panneau-selection form.edit:not(.plusieurs)');
        await remplir(page, 'Catégorie', 'Courses');
        await page.evaluate(() => [...document.querySelectorAll('main form.edit label.check')].find((l) => l.textContent?.includes('Dépense ponctuelle'))!.querySelector('input')!.click());
        await presser(page, 'Renommer');
        await remplir(page, 'Libellé', libelle);
        await presser(page, 'Enregistrer');
        await page.waitForSelector('main .semblables label.check');
        await page.click('main .semblables label.check');
        await page.waitForSelector('main .semblables .effet-automatisme');
        await pause(400);
        const une = await mesurer(page);
        expect(une.effet).toContain(libelle);
        expect(une.effet).toContain('dépense ponctuelle');
        expect(une).toMatchObject({ deborde: 0, dehors: false, effetCoupe: 0, corpsDeborde: 0, ...(telephone ? { petites: [] } : {}) });
        await contexte.close();
      });
});
