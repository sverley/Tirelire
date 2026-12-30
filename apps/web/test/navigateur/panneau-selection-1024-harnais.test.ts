/**
 * Harnais d'audit de #1024 dans le navigateur, des tests du codeur retenus et complétés — le panneau des opérations sélectionnées : sa place (point 3) et la mise en
 * page (point 9), à 320, 375 et 1 280 px, sur l'exemple (D108). Ce qu'il porte se vérifie sans navigateur
 * (`panneau-selection-1024-ecran-harnais.test.ts`).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'puppeteer-core';
import { allerÀ, cliquer, navigateur, ouvrirLExemple, ouvrirLeSite, type Site } from '../harnais.js';

const RESTO = 'CARTE RESTAURANT EN FAMILLE';
const EPICERIE = 'CARTE EPICERIE DU QUARTIER';
const pause = (ms = 250) => new Promise((r) => setTimeout(r, ms));

const frapper = async (page: Page, nom: string) => {
  await page.evaluate((n: string) => [...document.querySelectorAll<HTMLElement>('main [data-operation] > button.label')].find((b) => b.querySelector('strong')?.textContent === n)!.click(), nom);
  await pause();
};
const cocher = async (page: Page, nom: string) => {
  await page.evaluate((n: string) => (document.querySelector(`label.cocher[aria-label="Sélectionner l’opération ${n}"] input`) as HTMLInputElement).click(), nom);
  await pause();
};
const hauteurs = (page: Page) =>
  page.evaluate(() => Object.fromEntries([...document.querySelectorAll('main [data-operation]')].map((r) => [r.getAttribute('data-operation')!, Math.round(r.getBoundingClientRect().height)])));

/** Tout ce que les points 3 et 9 bornent, panneau ouvert. */
const mesurer = (page: Page) =>
  page.evaluate(() => {
    const boite = (e: Element) => e.getBoundingClientRect();
    const p = document.querySelector('.panneau-selection')!;
    const r = boite(p);
    const [haut, bas] = [boite(document.querySelector('.topbar')!).bottom, boite(document.querySelector('.tabbar')!).top];
    const corps = p.querySelector('.panneau-corps')!;
    const cibles = [...p.querySelectorAll('button:not(.au-clavier), select, input:not([type="checkbox"]):not([type="radio"]), label.check, label.cocher')].filter((e) => boite(e).width > 0);
    // Une cible de l'en-tête, de la barre ou du copilote reçoit bien le clic en son centre.
    const cachees = [...document.querySelectorAll<HTMLElement>('.topbar button, .topbar a, .tabbar button, .tabbar a, .ouvrir-copilote')]
      .filter((e) => boite(e).width > 0)
      .filter((e) => { const b = boite(e); const x = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !x || !(e.contains(x) || x.contains(e)); })
      .map((e) => e.textContent?.trim());
    const copilote = document.querySelector('.ouvrir-copilote');
    const c = copilote && boite(copilote);
    // Ce qui se tient à gauche sur ordinateur : la page, moins le panneau.
    const page = [...document.querySelector('main')!.querySelectorAll('*')].filter((e) => !p.contains(e) && boite(e).width > 0 && !e.closest('.au-clavier'));
    return {
      deborde: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      corpsDeborde: corps.scrollWidth - corps.clientWidth,
      dehors: r.left < -0.5 || r.right > window.innerWidth + 0.5 || r.top < haut - 0.5 || r.bottom > bas + 0.5,
      ecartBarre: Math.round(bas - r.bottom),
      ecartEntete: Math.round(r.top - haut),
      part: r.height / window.innerHeight,
      largeur: Math.round(r.width),
      gauche: Math.round(r.left),
      droite: Math.round(window.innerWidth - r.right),
      petites: cibles.filter((e) => boite(e).height < 43.5 || boite(e).width < 43.5).map((e) => `${e.tagName} ${e.textContent?.trim().slice(0, 30)} ${Math.round(boite(e).width)}×${Math.round(boite(e).height)}`),
      cachees,
      copiloteDessus: !!c && c.left < r.right && c.right > r.left && c.top < r.bottom && c.bottom > r.top,
      listeDessous: page.filter((e) => boite(e).right > r.left + 0.5).length,
      focusDedans: p.contains(document.activeElement),
    };
  });
/** La case de la ligne est tout entière dans la fenêtre, hors du panneau, de l'en-tête et de la barre. */
const caseVisible = (page: Page, nom: string) =>
  page.evaluate((n: string) => {
    const b = document.querySelector(`label.cocher[aria-label="Sélectionner l’opération ${n}"]`)!.getBoundingClientRect();
    const p = document.querySelector('.panneau-selection')?.getBoundingClientRect();
    const haut = document.querySelector('.topbar')!.getBoundingClientRect().bottom;
    const bas = document.querySelector('.tabbar')!.getBoundingClientRect().top;
    return b.top >= haut - 0.5 && b.bottom <= bas + 0.5 && b.left >= 0 && (!p || b.bottom <= p.top + 0.5 || b.right <= p.left + 0.5);
  }, nom);

describe.skipIf(!navigateur)('[niveau 1] #1024 · C9. · la place et la mise en page du panneau', () => {
  let site: Site;
  beforeAll(async () => void (site = await ouvrirLeSite()), 180_000);
  afterAll(() => site?.fermer());

  for (const [largeur, hauteur] of [[320, 640], [375, 812], [1280, 720]] as const) {
    it(`points 3 et 9 — à ${largeur} × ${hauteur}, une opération puis plusieurs`, async () => {
      const page = await ouvrirLExemple(site, largeur, hauteur);
      const telephone = largeur < 1000;
      await allerÀ(page, 'Opérations');
      await pause();
      const repos = await hauteurs(page);
      const verifier = async (quand: string) => {
        const m = await mesurer(page);
        expect(m, quand).toMatchObject({ deborde: 0, corpsDeborde: 0, dehors: false, ecartBarre: 0, petites: [], cachees: [], copiloteDessus: false, focusDedans: false, droite: 0 });
        if (telephone) {
          expect(m, quand).toMatchObject({ gauche: 0, largeur });
          expect(m.part, quand).toBeLessThanOrEqual(0.5);
          expect(await hauteurs(page), quand).toEqual(repos);
        } else expect(m, quand).toMatchObject({ ecartEntete: 0, listeDessous: 0 });
        if (process.env['CAPTURE_1024']) await page.screenshot({ path: `${process.env['CAPTURE_1024']}-${largeur}-${quand}.png` });
        return m;
      };
      await frapper(page, RESTO);
      expect(await caseVisible(page, RESTO)).toBe(true);
      const une = await verifier('une');
      // Une ligne frappée au bas de la fenêtre, là où le panneau du téléphone la couvrirait : sa case reste hors de lui (point 3).
      await frapper(page, RESTO);
      await page.evaluate((n: string) => {
        const l = document.querySelector(`label.cocher[aria-label="Sélectionner l’opération ${n}"]`)!.closest('[data-operation]')!;
        window.scrollBy(0, l.getBoundingClientRect().bottom - document.querySelector('.tabbar')!.getBoundingClientRect().top);
      }, RESTO);
      await frapper(page, RESTO);
      expect(await caseVisible(page, RESTO), 'frappée au bas de la fenêtre').toBe(true);
      await cocher(page, EPICERIE);
      expect(await caseVisible(page, EPICERIE)).toBe(true);
      const deux = await verifier('plusieurs');
      expect([deux.gauche, deux.largeur]).toEqual([une.gauche, une.largeur]);
      // Son contenu défile dans le panneau ; son nom et « Fermer » restent en tête, et la page ne bouge pas.
      const defile = await page.evaluate(() => {
        const [y, corps] = [window.scrollY, document.querySelector('.panneau-corps')!];
        corps.scrollTop = corps.scrollHeight;
        const p = document.querySelector('.panneau-selection')!.getBoundingClientRect();
        const [nom, fermer] = ['.libelle-entier', 'button'].map((s) => document.querySelector(`.panneau-tete ${s}`)!.getBoundingClientRect());
        return { defile: corps.scrollTop > 0, page: window.scrollY - y, tete: nom!.top >= p.top && fermer!.bottom <= p.bottom && fermer!.top >= p.top };
      });
      expect(defile).toEqual({ defile: true, page: 0, tete: true });
      // La page défile sous le panneau, qui ne bouge pas ; la dernière ligne s'amène tout entière au-dessus de lui.
      const fond = await page.evaluate(async () => {
        const haut = () => document.querySelector('.panneau-selection')!.getBoundingClientRect().top;
        const avant = haut();
        window.scrollTo(0, document.documentElement.scrollHeight);
        await new Promise((r) => setTimeout(r, 150));
        const p = document.querySelector('.panneau-selection')!.getBoundingClientRect();
        const l = [...document.querySelectorAll('main [data-operation]')].at(-1)!.getBoundingClientRect();
        return { bouge: haut() - avant, dessus: p.left < l.right ? p.top - l.bottom : document.querySelector('.tabbar')!.getBoundingClientRect().top - l.bottom };
      });
      expect(fond.bouge).toBe(0);
      expect(fond.dessus).toBeGreaterThanOrEqual(0);
      await page.close();
    }, 90_000);
  }

  it('point 3 — le bouton du copilote reste entier et cliquable, hors du panneau, sur téléphone comme sur ordinateur', async () => {
    const page = await ouvrirLExemple(site, 375, 812);
    await allerÀ(page, 'Plus');
    await cliquer(page, 'Copilote');
    // Une adresse inventée : le bouton paraît dès que le copilote est réglé et accepté, sans qu'il réponde.
    await page.type('main input', 'http://127.0.0.1:9/v1');
    await cliquer(page, 'Enregistrer');
    await page.waitForFunction(() => document.body.textContent?.includes('Réglage enregistré.'));
    await cliquer(page, 'Accepter d');
    await allerÀ(page, 'Opérations');
    await page.waitForSelector('.ouvrir-copilote');
    await pause();
    for (const [width, height] of [[320, 640], [375, 812], [1280, 720]] as const) {
      await page.setViewport({ width, height, isMobile: true, hasTouch: true });
      await pause();
      await frapper(page, RESTO);
      expect(await mesurer(page), `${width}`).toMatchObject({ deborde: 0, dehors: false, cachees: [], copiloteDessus: false, petites: [] });
      await frapper(page, RESTO);
    }
    await page.close();
  }, 90_000);
});
