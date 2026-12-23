/**
 * #593 — plusieurs pages du même navigateur, sur le site construit : le point 7 ; les autres points sont
 * dans le harnais d'audit (`une-seule-page-593-harnais.test.ts`). Les pages d'un test partagent un contexte,
 * donc leur stockage.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { BrowserContext, Page } from 'puppeteer-core';
import { navigateur, ouvrirLeSite, type Site } from '../harnais.js';

const MESSAGE = 'Tirelire est déjà ouvert ailleurs dans ce navigateur';

let site: Site;
let contexte: BrowserContext;

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const texte = (p: Page) => p.evaluate(() => (document.body.textContent ?? '').replace(/\s+/g, ' '));
async function jusqua(p: Page, quoi: string, condition: (t: string) => boolean, delai = 10_000): Promise<void> {
  const fin = Date.now() + delai;
  let vu = '';
  while (Date.now() < fin) {
    vu = await texte(p).catch(() => '');
    if (condition(vu)) return;
    await pause(30);
  }
  throw new Error(`${quoi} n’est pas venu : « ${vu.slice(0, 400)} »`);
}
const ouverte = (p: Page) => jusqua(p, 'l’application', (t) => t.includes('Opérations') && t.includes('Bilan') && !t.includes('Ouverture de la base') && !t.includes(MESSAGE));
const enAttente = (p: Page) => jusqua(p, 'le message', (t) => t.includes(MESSAGE));

async function aller(p: Page, adresse = ''): Promise<Page> {
  await p.goto(site.url + adresse, { waitUntil: 'load' });
  return p;
}
const nouvelle = async (adresse = '') => aller(await contexte.newPage(), adresse);

async function cliquer(p: Page, libelle: string): Promise<void> {
  await p.evaluate((l: string) => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.includes(l));
    if (!b) throw new Error(`pas de bouton « ${l} »`);
    b.click();
  }, libelle);
}
const utiliserIci = (p: Page) => cliquer(p, 'Utiliser Tirelire ici');

describe.skipIf(!navigateur)('[niveau 4] #593 · une seule page à la fois se sert des données', () => {
  beforeAll(async () => {
    site = await ouvrirLeSite();
  }, 120_000);
  afterAll(async () => {
    await site?.fermer();
  });
  beforeEach(async () => {
    contexte = await site.chrome.createBrowserContext();
  });
  afterEach(async () => {
    await contexte.close();
  });

  it('7 · un budget porté par l’adresse se lit une fois la main prise', async () => {
    const a = await nouvelle();
    await ouverte(a);
    const adresse = '#budget=' + encodeURIComponent('pas un budget');
    const b = await nouvelle(adresse);
    await enAttente(b);
    expect(await b.evaluate(() => location.hash)).toBe(adresse);
    await utiliserIci(b);
    await jusqua(b, 'la lecture du budget', (t) => t.includes("Le budget de l'adresse n'a pas été importé"));
    // Une page qui a perdu la main, à qui on donne ensuite une adresse, la lit aussi en la reprenant.
    await enAttente(a);
    await a.evaluate((h: string) => void (location.hash = h), adresse);
    await pause(100);
    await utiliserIci(a);
    await jusqua(a, 'la lecture du budget', (t) => t.includes("Le budget de l'adresse n'a pas été importé"));
  });
});
