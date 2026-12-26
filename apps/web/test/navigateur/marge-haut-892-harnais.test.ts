/**
 * Harnais d'audit de #892, composé du test du codeur, complété (« ajouté par l'auditeur ») : la marge
 * système du haut, simulée par la variable de Capacitor et par l'émulation du navigateur, à 375 px.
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
      // Ajouté par l'auditeur : tout le haut de l'écran est à l'en-tête, pas un seul point.
      fond: [1, 24, 47].every((y) => [5, 100, 187, 280, 370].every((x) => document.elementFromPoint(x, y)?.closest('.topbar'))),
      rembourrage: [getComputedStyle(barre).paddingTop, getComputedStyle(barre).paddingBottom],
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
    let amenés = 0;
    for (const e of document.querySelectorAll('main h1, main h2, main h3, main input, main select')) {
      window.scrollTo(0, 100000);
      e.scrollIntoView({ block: 'start', behavior: 'instant' });
      const top = e.getBoundingClientRect().top;
      if (e.getBoundingClientRect().height) amenés++;
      if (e.getBoundingClientRect().height && top < bas() - 0.5) cachés.push(`${e.tagName} ${top} < ${bas()}`);
    }
    window.scrollTo(0, 300);
    const collé = document.querySelector('.topbar')!.getBoundingClientRect().top;
    // Ajouté par l'auditeur : rien du contenu dans la marge après défilement, et la même disposition.
    const enHaut = [1, 24, 47].every((y) => [5, 100, 187, 280, 370].every((x) => document.elementFromPoint(x, y)?.closest('.topbar')));
    const disposition = [...document.querySelectorAll('.topbar :is(.back, .brand, .jeu, label, input)')].map((e) => e.getBoundingClientRect().top);
    document.body.style.paddingBottom = '';
    return { cachés, amenés, collé, enHaut, disposition };
  });

describe.skipIf(!navigateur)('la marge système du haut [niveau 3]', () => {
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
      // Ajouté par l'auditeur : ce que le point 1 nomme est bien mesuré, et le point 3 amène quelque chose.
      const nommés = sans.contenus.map((c) => c.quoi).join(' ');
      for (const quoi of ['back', 'brand', 'INPUT', ...(nommé ? ['jeu'] : [])]) expect(nommés).toContain(quoi);
      // Point 4 : marge nulle, l'en-tête réserve autant en haut qu'en bas, comme avant.
      expect(sans.rembourrage[0]).toBe(sans.rembourrage[1]);
      const départ = await amener(p);
      expect(départ.cachés).toEqual([]);
      expect(départ.amenés).toBeGreaterThan(0);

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
        expect(await amener(p)).toEqual({ cachés: [], amenés: départ.amenés, collé: 0, enHaut: true, disposition: avec.contenus.map((c) => c.top) });
        if (façon === 'env') await cdp.send('Emulation.setSafeAreaInsetsOverride' as never, { insets: {} } as never);
        else await p.evaluate(() => document.documentElement.style.removeProperty('--safe-area-inset-top'));
        await cdp.detach();
        expect(await mesurer(p)).toEqual(sans);
      }
      // Ajouté par l'auditeur : les deux sources diffèrent, la variable passe avant `env()`.
      const cdp = await p.createCDPSession();
      await cdp.send('Emulation.setSafeAreaInsetsOverride' as never, { insets: { top: marge } } as never);
      await p.evaluate(() => document.documentElement.style.setProperty('--safe-area-inset-top', '30px'));
      expect((await mesurer(p)).hauteur).toBe(sans.hauteur + 30);
      await cdp.detach();
      console.log('MESURE', nommé, sans.hauteur, sans.padding);
      await p.close();
    }, 120_000);
  }
});
