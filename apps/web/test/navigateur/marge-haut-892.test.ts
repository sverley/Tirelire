/**
 * Tests du codeur pour #892 : la marge système du haut, simulée par la variable de Capacitor et par
 * l'émulation du navigateur, à 375 px de large.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'puppeteer-core';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site } from '../harnais.js';

let site: Site;
const texte = (p: Page) => p.evaluate(() => (document.body.textContent ?? '').replace(/\s+/g, ' '));
async function jusqua(p: Page, condition: (t: string) => boolean): Promise<void> {
  let vu = '';
  for (let i = 0; i < 200; i++) {
    vu = await texte(p).catch(() => '');
    if (condition(vu)) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`rien n’est venu : « ${vu.slice(0, 500)} »`);
}
const prete = (p: Page) => jusqua(p, (t) => t.includes('Bilan') && !t.includes('Ouverture de la base'));

async function ouvrir(nommé: boolean): Promise<Page> {
  const p = await nouvellePage(site, 375);
  await p.goto(site.url, { waitUntil: 'load' });
  await prete(p);
  if (!nommé) return p;
  await allerÀ(p, 'Plus');
  await cliquer(p, 'Jeux de données');
  await cliquer(p, 'Créer un jeu de données');
  const remplir = (début: string, valeur: string) =>
    p.evaluate(
      (d, v) => {
        const i = [...document.querySelectorAll('label')].find((l) => l.textContent?.trim().startsWith(d))!.querySelector('input')!;
        i.value = v;
        i.dispatchEvent(new Event('input', { bubbles: true }));
      },
      début,
      valeur,
    );
  await remplir('Nom du jeu ouvert', 'Foyer');
  await remplir('Nom du nouveau jeu', 'Vacances');
  await cliquer(p, 'Créer un jeu vide');
  await p.waitForFunction(() => document.querySelector('.topbar .jeu')?.textContent === 'Vacances');
  await prete(p);
  return p;
}

const mesurer = (p: Page) =>
  p.evaluate(() => {
    window.scrollTo(0, 0);
    const r = (e: Element) => e.getBoundingClientRect();
    const barre = document.querySelector('.topbar')!;
    return {
      haut: r(barre).top,
      hauteur: r(barre).height,
      contenus: [...barre.querySelectorAll('.back, .brand, .jeu, label, input')].map((e) => ({ quoi: e.className || e.tagName, top: r(e).top, left: r(e).left })),
      fond: document.elementFromPoint(5, 1)?.closest('.topbar') !== null,
      padding: getComputedStyle(document.documentElement).scrollPaddingTop,
    };
  });

/** Fait défiler, puis amène chaque champ et titre en haut : aucun ne finit sous l'en-tête. */
const amener = (p: Page) =>
  p.evaluate(() => {
    // De la place sous le contenu, pour que chacun puisse monter jusqu'en haut.
    document.body.style.paddingBottom = '1000px';
    const bas = () => document.querySelector('.topbar')!.getBoundingClientRect().bottom;
    const cachés: string[] = [];
    for (const e of document.querySelectorAll('main h1, main h2, main h3, main input, main select')) {
      window.scrollTo(0, 100000);
      e.scrollIntoView({ block: 'start', behavior: 'instant' });
      const top = e.getBoundingClientRect().top;
      if (e.getBoundingClientRect().height && top < bas() - 0.5) cachés.push(`${e.tagName} ${top} < ${bas()}`);
    }
    window.scrollTo(0, 300);
    const collé = document.querySelector('.topbar')!.getBoundingClientRect().top;
    const enHaut = document.elementFromPoint(100, 1)?.closest('.topbar') !== null;
    document.body.style.paddingBottom = '';
    return { cachés, collé, enHaut };
  });

describe.skipIf(!navigateur)('la marge système du haut [niveau 4]', () => {
  beforeAll(async () => {
    site = await ouvrirLeSite();
  }, 300_000);
  afterAll(async () => {
    await site?.fermer();
  });

  for (const nommé of [false, true]) {
    it(`${nommé ? 'avec' : 'sans'} nom de jeu : sous la marge, collé, rien caché ; nulle, rien ne change`, async () => {
      const p = await ouvrir(nommé);
      await allerÀ(p, 'Plus');
      await cliquer(p, 'Réglages');
      const sans = await mesurer(p);
      expect((await amener(p)).cachés).toEqual([]);

      const marge = 48;
      for (const façon of ['variable', 'env'] as const) {
        const cdp = await p.createCDPSession();
        if (façon === 'env') await cdp.send('Emulation.setSafeAreaInsetsOverride' as never, { insets: { top: marge } } as never);
        else await p.evaluate((m) => document.documentElement.style.setProperty('--safe-area-inset-top', `${m}px`), marge);
        const avec = await mesurer(p);
        expect(avec.haut).toBe(0);
        expect(avec.fond).toBe(true);
        expect(avec.hauteur).toBe(sans.hauteur + marge);
        expect(avec.contenus.map((c) => ({ ...c, top: c.top - marge }))).toEqual(sans.contenus);
        expect(parseFloat(avec.padding)).toBe(parseFloat(sans.padding) + marge);
        expect(await amener(p)).toEqual({ cachés: [], collé: 0, enHaut: true });
        if (façon === 'env') await cdp.send('Emulation.setSafeAreaInsetsOverride' as never, { insets: {} } as never);
        else await p.evaluate(() => document.documentElement.style.removeProperty('--safe-area-inset-top'));
        await cdp.detach();
        expect(await mesurer(p)).toEqual(sans);
      }
      console.log(nommé, sans.hauteur, sans.padding);
      await p.close();
    }, 120_000);
  }
});
