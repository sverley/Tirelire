/**
 * Harnais d'audit de #1038 — point 9 (C9), dans le navigateur : le champ « Libellé » ouvert, à 320, 375 et 1 280 px, sur
 * l'exemple (D108) ; le libellé de 80 caractères sans espace est inventé. Test du codeur, retenu. Le reste est dans
 * `../renommer-1038-ecran-harnais.test.ts`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'puppeteer-core';
import { allerÀ, navigateur, ouvrirLExemple, ouvrirLeSite, type Site } from '../harnais.js';

const EPICERIE = 'CARTE EPICERIE DU QUARTIER';
const RESTO = 'CARTE RESTAURANT EN FAMILLE';
const LONG = 'E'.repeat(80);
const pause = (ms = 250) => new Promise((r) => setTimeout(r, ms));

const clic = async (page: Page, selecteur: string, texte?: string) => {
  await page.evaluate(
    (s: string, x?: string) => ([...document.querySelectorAll<HTMLElement>(s)].find((e) => x === undefined || e.textContent?.trim() === x)!).click(),
    selecteur,
    texte,
  );
  await pause();
};
const frapper = (page: Page, nom: string) =>
  page.evaluate((n: string) => [...document.querySelectorAll<HTMLElement>('main [data-operation] > button.label')].find((b) => b.querySelector('strong')?.textContent === n)!.click(), nom).then(() => pause());
const cocher = (page: Page, nom: string) => clic(page, `label.cocher[aria-label="Sélectionner l’opération ${nom}"] input`);

const mesurer = (page: Page) =>
  page.evaluate(() => {
    const p = document.querySelector('.panneau-selection')!;
    const r = p.getBoundingClientRect();
    const corps = p.querySelector('.panneau-corps')!;
    const champ = [...p.querySelectorAll<HTMLElement>('.renommage input, .renommage button, .panneau-tete button')];
    const dedans = (e: Element) => e.getBoundingClientRect().top >= r.top - 0.5 && e.getBoundingClientRect().bottom <= r.bottom + 0.5;
    return {
      deborde: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      corpsDeborde: corps.scrollWidth - corps.clientWidth,
      dehors: r.left < -0.5 || r.right > window.innerWidth + 0.5 || r.top < -0.5 || r.bottom > window.innerHeight + 0.5,
      petites: window.innerWidth < 1000 ? champ.filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => e.textContent?.trim() || e.tagName) : [],
      champVisible: dedans(p.querySelector('.renommage input')!),
    };
  });
const bien = { deborde: 0, corpsDeborde: 0, dehors: false, petites: [], champVisible: true };
const saisir = async (page: Page, texte: string) => {
  await page.type('.panneau-selection .renommage input', texte);
  await pause();
};

describe.skipIf(!navigateur)('[niveau 1] #1038 · C9. · le champ « Libellé » dans le panneau', () => {
  let site: Site;
  beforeAll(async () => void (site = await ouvrirLeSite()), 180_000);
  afterAll(() => site?.fermer());

  for (const [largeur, hauteur] of [[320, 640], [375, 812], [1280, 720]] as const) {
    it(`à ${largeur} px : une opération, puis plusieurs ; un libellé de 80 caractères`, async () => {
      const page = await ouvrirLExemple(site, largeur, hauteur);
      await allerÀ(page, 'Opérations');
      const hauteurDe = () => page.evaluate(() => Math.round(document.querySelector('main [data-operation].selectionnee')!.getBoundingClientRect().height));
      await frapper(page, EPICERIE);
      const avant = await hauteurDe();
      await clic(page, '.panneau-tete button', 'Renommer');
      expect(await mesurer(page)).toEqual(bien);
      await page.evaluate(() => { const i = document.querySelector<HTMLInputElement>('.renommage input')!; i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); });
      await saisir(page, LONG);
      expect(await mesurer(page)).toEqual(bien);
      await clic(page, '.renommage button', 'Enregistrer');
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
      expect(await hauteurDe()).toBeLessThanOrEqual(avant);
      // Le nom se lit entier dans le panneau : il défile dans la tête, sans rien couper en largeur.
      expect(
        await page.evaluate(() => {
          const nom = document.querySelector('.panneau-nom')!;
          return [nom.scrollWidth - nom.clientWidth, document.querySelector('.panneau-tete .libelle-entier')!.textContent];
        }),
      ).toEqual([0, LONG]);
      await cocher(page, RESTO);
      await clic(page, '.panneau-tete button', 'Renommer');
      await saisir(page, 'Repas');
      expect(await mesurer(page)).toEqual(bien);
      await page.close();
    }, 90_000);
  }
});
