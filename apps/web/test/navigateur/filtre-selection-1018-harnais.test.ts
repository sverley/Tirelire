/** Harnais d'audit de #1018, dans le navigateur : la mise en page du panneau avec la case du filtre (point 10), sur l'exemple (D108). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'puppeteer-core';
import { allerÀ, navigateur, ouvrirLExemple, ouvrirLeSite, toutesLesOperations, type Site } from '../harnais.js';

const pause = (ms = 250) => new Promise((r) => setTimeout(r, ms));
const presser = async (page: Page, debut: string) => {
  await page.evaluate((d: string) => [...document.querySelectorAll<HTMLElement>('.panneau-selection button, .panneau-selection label.check')].find((e) => e.textContent!.trim().startsWith(d))!.click(), debut);
  await pause();
};
const mesurer = (page: Page) =>
  page.evaluate(() => {
    const p = document.querySelector('.panneau-selection')!;
    const r = p.getBoundingClientRect();
    const corps = p.querySelector('.panneau-corps')!;
    const cibles = [...p.querySelectorAll('.reunion label.check, .reunion button')];
    return {
      deborde: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      corpsDeborde: corps.scrollWidth - corps.clientWidth,
      dehors: r.left < -0.5 || r.right > window.innerWidth + 0.5 || r.top < -0.5 || r.bottom > window.innerHeight + 0.5,
      cibles: cibles.length,
      petites: cibles.filter((e) => e.getBoundingClientRect().height < 43.5 || e.getBoundingClientRect().width < 43.5).map((e) => e.textContent!.trim()),
    };
  });

describe.skipIf(!navigateur)('[niveau 1] #1018 · C9. · le panneau avec le filtre proposé', () => {
  let site: Site;
  beforeAll(async () => void (site = await ouvrirLeSite()), 180_000);
  afterAll(() => site?.fermer());

  for (const [largeur, hauteur] of [[320, 640], [375, 812], [1280, 720]] as const) {
    it(`point 10 — à ${largeur} × ${hauteur}`, async () => {
      const page = await ouvrirLExemple(site, largeur, hauteur);
      await allerÀ(page, 'Opérations');
      await toutesLesOperations(page);
      await pause();
      await page.evaluate(() => {
        for (const l of [...document.querySelectorAll('main [data-operation]')].filter((l) => l.querySelector('button.label strong')?.textContent === 'CARTE PHARMACIE' && l.querySelector('.pill')?.textContent === 'non traitée'))
          (l.querySelector('label.cocher input') as HTMLInputElement).click();
      });
      await pause();
      await presser(page, 'Classer de même');
      await page.evaluate(() => {
        const champ = [...document.querySelectorAll('.panneau-selection label.f')].find((l) => l.textContent!.trim().startsWith('Catégorie'))!.querySelector('select')!;
        champ.value = [...champ.options].find((o) => o.value)!.value;
        champ.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await presser(page, 'Il retient aussi');
      expect(await page.$$('.panneau-selection [data-retenue]')).toHaveLength(2);
      const attendu = { deborde: 0, corpsDeborde: 0, dehors: false };
      const m = await mesurer(page);
      expect(m).toMatchObject(attendu);
      expect(m.cibles).toBe(3);
      if (largeur < 1000) expect(m.petites).toEqual([]);
      await page.evaluate((motif: string) => void (document.querySelector('.phrase-automatisme')!.textContent = `Le libellé contient « ${motif} »`), 'X'.repeat(80));
      expect(await mesurer(page)).toMatchObject(attendu);
      await page.close();
    }, 60_000);
  }
});
