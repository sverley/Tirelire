/** Harnais d'audit de #1075 — point 10 (C9, D54, D55) : la recherche ouverte, avec un texte puis trois, à 320, 375 et 1 280 px, sur l'exemple (D108). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'puppeteer-core';
import { allerÀ, navigateur, ouvrirLExemple, ouvrirLeSite, type Site } from '../harnais.js';

const pause = () => new Promise((r) => setTimeout(r, 200));
const mesurer = (page: Page) =>
  page.evaluate(() => {
    const carte = document.querySelector('.card.recherche')!;
    return {
      deborde: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      dehors: [...carte.querySelectorAll('input, button, label')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.left < 0 || r.right > window.innerWidth + 0.5); }).length,
      petites: [...carte.querySelectorAll('.recherche-libelle label.check, .recherche-libelle button, .recherche-gestes button')].filter((e) => { const r = e.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5; }).map((e) => e.textContent!.trim()),
    };
  });

describe.skipIf(!navigateur)('[niveau 1] #1075 · C9. · la recherche', () => {
  let site: Site;
  beforeAll(async () => void (site = await ouvrirLeSite()), 180_000);
  afterAll(() => site?.fermer());

  for (const [largeur, hauteur] of [[320, 640], [375, 812], [1280, 720]] as const)
    it(`point 10 — à ${largeur} × ${hauteur}`, async () => {
      const page = await ouvrirLExemple(site, largeur, hauteur);
      await allerÀ(page, 'Opérations');
      const ecrire = async (rang: number, texte: string) => {
        await (await page.$$('.textes-du-libelle input'))[rang]!.type(texte);
        await pause();
      };
      const verifier = async (nom: string) => {
        const m = await mesurer(page);
        expect(m).toMatchObject({ deborde: 0, dehors: 0 });
        if (largeur < 1000) expect(m.petites).toEqual([]);
        if (process.env['CAPTURES']) await page.screenshot({ path: `${process.env['CAPTURES']}/${nom}-${largeur}.png` });
      };
      await ecrire(0, 'pharmacie');
      await verifier('un');
      for (const [i, texte] of ['épicerie du quartier', 'X'.repeat(80)].entries()) {
        await page.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>('.recherche-libelle button')].find((b) => b.textContent === 'Ou un autre texte')!.click());
        await pause();
        await ecrire(i + 1, texte);
      }
      expect(await page.$$('.textes-du-libelle input')).toHaveLength(3);
      await verifier('trois');
      await page.close();
    }, 60_000);
});
