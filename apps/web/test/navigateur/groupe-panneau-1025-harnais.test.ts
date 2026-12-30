/**
 * Harnais d'audit de #1025, point 9 (C9, D54, D55) : un groupe d'opérations semblables ouvert, à 320, 375 et 1 280 px, sur
 * l'exemple. Test du codeur, repris et complété par l'auditeur. Ce qu'il fait se vérifie sans navigateur
 * (`groupe-panneau-1025-harnais.test.ts`).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { allerÀ, navigateur, ouvrirLExemple, ouvrirLeSite, type Site } from '../harnais.js';

const pause = (ms = 300) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!navigateur)('[niveau 1] #1025 · 9 · C9. un groupe ouvert, et son panneau', () => {
  let site: Site;
  beforeAll(async () => void (site = await ouvrirLeSite()), 180_000);
  afterAll(() => site?.fermer());

  // La hauteur d'une ligne : celle de #993 (point 4).
  for (const [largeur, hauteur, ligneAuPlus] of [[320, 640, 120], [375, 812, 100], [1280, 720, 72]] as const) {
    it(`à ${largeur} × ${hauteur}`, async () => {
      const page = await ouvrirLExemple(site, largeur, hauteur);
      await allerÀ(page, 'Opérations');
      await page.waitForSelector('main .ligne-groupe');
      /** Cet élément est tout entier entre l'en-tête et la barre d'onglets, hors du panneau. */
      const visible = (selecteur: string, i = 0) =>
        page.evaluate(
          ({ selecteur, i }: { selecteur: string; i: number }) => {
            const b = document.querySelectorAll(selecteur)[i]!.getBoundingClientRect();
            const p = document.querySelector('.panneau-selection')?.getBoundingClientRect();
            const haut = document.querySelector('.topbar')!.getBoundingClientRect().bottom;
            const bas = document.querySelector('.tabbar')!.getBoundingClientRect().top;
            return b.top >= haut - 0.5 && b.bottom <= bas + 0.5 && b.left >= 0 && (!p || b.bottom <= p.top + 0.5 || b.right <= p.left + 0.5);
          },
          { selecteur, i },
        );
      // Au bas de la fenêtre, là où le panneau du téléphone la couvrirait.
      await page.evaluate(() => {
        const g = document.querySelector<HTMLElement>('main .ligne-groupe')!;
        window.scrollBy(0, g.getBoundingClientRect().bottom - document.querySelector('.tabbar')!.getBoundingClientRect().top);
        g.click();
      });
      await page.waitForSelector('main .panneau-selection form.plusieurs [data-categorie-proposee]');
      await pause();
      expect(await visible('main .ligne-groupe')).toBe(true);
      await page.evaluate(() => document.querySelector<HTMLElement>('main form.plusieurs label.check input')!.click());
      await pause();
      const m = await page.evaluate(() => {
        const boite = (e: Element) => e.getBoundingClientRect();
        const p = boite(document.querySelector('.panneau-selection')!);
        const corps = document.querySelector('.panneau-corps')!;
        const siennes = [...document.querySelectorAll('main .ligne-groupe, main [data-operation].du-groupe')];
        const cibles = [...document.querySelectorAll('main .ligne-groupe, main .du-groupe label.cocher, main .du-groupe > button.label, main form.plusieurs label.check, main form.plusieurs button, main form.plusieurs select')];
        const recouverts = [...siennes, ...document.querySelectorAll('.panneau-selection .row')].filter((r) => {
          const texte = r.querySelector('button.label strong') ?? r.querySelector('.label strong') ?? r.querySelector('.label');
          const [l, n] = [texte, r.querySelector('.num')].map((e) => {
            const zone = document.createRange();
            zone.selectNodeContents(e!);
            return zone.getBoundingClientRect();
          });
          return l!.left < n!.right - 0.5 && l!.right > n!.left + 0.5 && l!.top < n!.bottom - 0.5 && l!.bottom > n!.top + 0.5;
        });
        return {
          deborde: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          corpsDeborde: corps.scrollWidth - corps.clientWidth,
          dehors: p.left < -0.5 || p.right > window.innerWidth + 0.5 || p.top < boite(document.querySelector('.topbar')!).bottom - 0.5 || p.bottom > boite(document.querySelector('.tabbar')!).top + 0.5,
          recouverts: recouverts.length,
          petites: cibles.filter((c) => boite(c).height < 43.5 || boite(c).width < 43.5).length,
          cibles: cibles.length,
          hauteurs: [...document.querySelectorAll('main [data-operation].du-groupe')].map((r) => boite(r).height),
        };
      });
      expect(m).toMatchObject({ deborde: 0, corpsDeborde: 0, dehors: false, recouverts: 0, petites: 0 });
      // La ligne du groupe et, pour chacune de ses deux, la case et le libellé, plus le panneau : ses choix, sa case, ses boutons.
      expect(m.cibles).toBeGreaterThanOrEqual(5 + 6);
      for (const h of m.hauteurs) expect(h).toBeLessThanOrEqual(ligneAuPlus);
      // Chacune de ses lignes s'amène, en défilant, tout entière au-dessus du panneau ; elle s'y décoche et s'y recoche.
      for (const i of [1, 0]) {
        await page.evaluate((i: number) => document.querySelectorAll('main .du-groupe')[i]!.scrollIntoView({ block: 'end' }), i);
        await pause();
        expect(await visible('main .du-groupe', i)).toBe(true);
        for (const cochee of [false, true]) {
          const c = (await page.$$('main .du-groupe label.cocher'))[i]!;
          await c.click();
          await pause();
          expect(await page.evaluate((i: number) => document.querySelectorAll<HTMLInputElement>('main .du-groupe label.cocher input')[i]!.checked, i)).toBe(cochee);
        }
      }
      if (process.env['CAPTURE_1025']) await page.screenshot({ path: `${process.env['CAPTURE_1025']}-${largeur}.png` });
      await page.close();
    }, 90_000);
  }
});
