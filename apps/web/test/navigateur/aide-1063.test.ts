/** #1063, point 6 (D54, D55) : le repère et l'aide ouverte à 320, 375 et 412 px, sur « Bienvenue dans Tirelire ». */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { navigateur, nouvellePage, ouvrirLeSite, type Site } from '../harnais.js';

describe.skipIf(!navigateur)('#1063 [niveau 4] la place de l’aide', () => {
  let site: Site;
  beforeAll(async () => {
    site = await ouvrirLeSite();
  }, 120_000);
  afterAll(async () => {
    await site?.fermer();
  });

  it.each([[320, 812], [375, 812], [412, 915], [320, 420]])('[niveau 4] à %i x %i px', async (largeur, hauteur) => {
    const page = await nouvellePage(site, largeur, hauteur);
    await page.goto(site.url, { waitUntil: 'networkidle0' });
    await page.waitForSelector('main .aide-repere');
    const repere = await page.evaluate(() => {
      const b = document.querySelector('main .aide-repere')!.getBoundingClientRect();
      const h = document.querySelector('main .titre-aide h2')!.getBoundingClientRect();
      return { l: b.width, h: b.height, apres: b.left >= h.right, memeLigne: b.top < h.bottom && b.bottom > h.top };
    });
    expect(repere).toEqual({ l: expect.any(Number), h: expect.any(Number), apres: true, memeLigne: true });
    expect(Math.min(repere.l, repere.h)).toBeGreaterThanOrEqual(44);
    for (const touche of ['Enter', 'Space'] as const) {
      await page.focus('main .aide-repere');
      await page.keyboard.press(touche);
      await page.waitForSelector('dialog.aide-panneau');
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('dialog') && document.activeElement?.classList.contains('aide-repere'));
    }
    await page.click('main .aide-repere');
    await page.waitForSelector('dialog.aide-panneau');
    const aide = await page.evaluate(() => {
      const d = document.querySelector<HTMLElement>('dialog.aide-panneau')!;
      const corps = d.querySelector<HTMLElement>('.aide-corps')!;
      const r = d.getBoundingClientRect();
      corps.scrollTop = corps.scrollHeight;
      const visible = (e: Element) => {
        const b = e.getBoundingClientRect();
        return b.top >= r.top && b.bottom <= r.bottom && e.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
      };
      return {
        marge: Math.min(r.left, r.top, window.innerWidth - r.right, window.innerHeight - r.bottom),
        enLargeur: Math.max(corps.scrollWidth - corps.clientWidth, document.documentElement.scrollWidth - window.innerWidth),
        tete: visible(d.querySelector('h2')!) && visible(d.querySelector('button')!),
        defile: corps.scrollHeight > corps.clientHeight,
        atteintLaFin: corps.scrollTop >= corps.scrollHeight - corps.clientHeight - 1,
        auClavier: corps.tabIndex,
        page: getComputedStyle(document.documentElement).overflow,
      };
    });
    expect(aide.marge).toBeGreaterThanOrEqual(8);
    expect([aide.enLargeur, aide.tete, aide.atteintLaFin, aide.page]).toEqual([0, true, true, 'hidden']);
    if (hauteur < 500) expect([aide.defile, aide.auClavier]).toEqual([true, 0]);
    // La molette sur le panneau ne fait pas défiler la page.
    const avant = await page.evaluate(() => window.scrollY);
    await page.mouse.move(largeur / 2, hauteur / 2);
    await page.mouse.wheel({ deltaY: 600 });
    await new Promise((fin) => setTimeout(fin, 200));
    expect(await page.evaluate(() => window.scrollY)).toBe(avant);
    await page.mouse.click(2, 2);
    await page.waitForFunction(() => !document.querySelector('dialog'));
    await page.close();
  });
});
