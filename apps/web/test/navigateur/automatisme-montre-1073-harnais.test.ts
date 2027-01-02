/** Harnais d'audit de #1073 — point 13 (C9, D54, D55) : les deux panneaux, l'automatisme à enregistrer montré, à 320, 375 et 1 280 px, sur l'exemple (D108). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'puppeteer-core';
import { allerÀ, navigateur, ouvrirLExemple, ouvrirLeSite, toutesLesOperations, type Site } from '../harnais.js';

const pause = (ms = 300) => new Promise((r) => setTimeout(r, ms));
const mesurer = (page: Page) =>
  page.evaluate(() => {
    const p = document.querySelector('.panneau-selection')!;
    const r = p.getBoundingClientRect();
    const corps = p.querySelector('.panneau-corps')!;
    const cibles = [...p.querySelectorAll('.reunion label.check, .reunion button, .semblables label.check, .semblables button, form.plusieurs button[type=submit]')];
    return {
      deborde: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      corpsDeborde: corps.scrollWidth - corps.clientWidth,
      dehors: r.left < -0.5 || r.right > window.innerWidth + 0.5 || r.top < -0.5 || r.bottom > window.innerHeight + 0.5,
      petites: cibles.filter((e) => e.getBoundingClientRect().height < 43.5 || e.getBoundingClientRect().width < 43.5).map((e) => e.textContent!.trim()),
    };
  });
const choisirUneCategorie = (page: Page) =>
  page.evaluate(() => {
    const s = [...document.querySelectorAll('.panneau-selection label.f')].find((l) => l.textContent!.trim().startsWith('Catégorie'))!.querySelector('select')!;
    s.value = [...s.options].find((o) => o.value)!.value;
    s.dispatchEvent(new Event('change', { bubbles: true }));
  });

describe.skipIf(!navigateur)('[niveau 1] #1073 · C9. · l’automatisme à enregistrer, dans les deux panneaux', () => {
  let site: Site;
  beforeAll(async () => void (site = await ouvrirLeSite()), 180_000);
  afterAll(() => site?.fermer());

  for (const [largeur, hauteur] of [[320, 640], [375, 812], [1280, 720]] as const)
    it(`point 13 — à ${largeur} × ${hauteur}`, async () => {
      const page = await ouvrirLExemple(site, largeur, hauteur);
      await allerÀ(page, 'Opérations');
      await toutesLesOperations(page);
      await pause();
      const presser = (nom: string, quoi: string) =>
        page.evaluate((nom, quoi) => ([...document.querySelectorAll('main [data-operation]')].find((l) => l.querySelector('button.label strong')?.textContent === nom && l.querySelector('.pill')?.textContent === 'non traitée')!.querySelector(quoi) as HTMLElement).click(), nom, quoi);
      const verifier = async () => {
        expect(await page.$$('.panneau-selection .automatisme-a-enregistrer [data-retenue]')).not.toHaveLength(0);
        const m = await mesurer(page);
        expect(m).toMatchObject({ deborde: 0, corpsDeborde: 0, dehors: false });
        if (largeur < 1000) expect(m.petites).toEqual([]);
        // La liste repousse le bouton : le panneau défile jusqu'à lui, à la molette comme au doigt.
        const { x, y, deltaY } = await page.evaluate(() => {
          const c = document.querySelector('.panneau-selection .panneau-corps')!.getBoundingClientRect();
          const b = [...document.querySelectorAll('.panneau-selection button')].find((e) => e.textContent!.endsWith('et enregistrer l’automatisme'))!.getBoundingClientRect();
          const y = c.top + c.height / 2;
          return { x: c.left + c.width / 2, y, deltaY: b.top + b.height / 2 - y };
        });
        await page.mouse.move(x, y);
        await page.mouse.wheel({ deltaY });
        await pause();
        const bouton = await page.evaluate(() => {
          const b = [...document.querySelectorAll('.panneau-selection button')].find((x) => x.textContent!.endsWith('et enregistrer l’automatisme'))!;
          const r = b.getBoundingClientRect();
          const la = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return !!la && b.contains(la);
        });
        expect(bouton, 'le bouton qui enregistre, atteint en défilant').toBe(true);
        if (process.env['CAPTURES']) await page.screenshot({ path: `${process.env['CAPTURES']}/bas-${largeur}-${Date.now()}.png` });
        await page.mouse.wheel({ deltaY: -deltaY });
        await pause();
      };
      await presser('CARTE RESTAURANT EN FAMILLE', 'label.cocher input');
      await presser('CARTE EPICERIE DU QUARTIER', 'label.cocher input');
      await pause();
      await choisirUneCategorie(page);
      await page.click('.panneau-selection .reunion label.check');
      await pause();
      await verifier();
      if (process.env['CAPTURES']) await page.screenshot({ path: `${process.env['CAPTURES']}/plusieurs-${largeur}.png` });
      // Cinq textes de 80 caractères sans espace.
      await page.evaluate((motif: string) => {
        document.querySelector('.phrase-automatisme')!.textContent = `Le libellé contient ${Array.from({ length: 5 }, () => `« ${motif} »`).join(' ou ')}`;
        document.querySelector('[data-retenue] .label')!.firstChild!.textContent = motif;
      }, 'X'.repeat(80));
      await verifier();

      await page.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>('.panneau-selection button')].find((b) => b.textContent!.trim() === 'Fermer')!.click());
      await pause();
      await presser('CARTE PHARMACIE', 'button.label');
      await pause();
      await choisirUneCategorie(page);
      await page.waitForSelector('.panneau-selection .semblables label.check');
      await page.click('.panneau-selection .semblables label.check');
      await pause();
      await verifier();
      if (process.env['CAPTURES']) await page.screenshot({ path: `${process.env['CAPTURES']}/une-${largeur}.png` });
      await page.close();
    }, 60_000);
});
