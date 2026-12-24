/**
 * Harnais d'audit de #785, hors registre, niveau 2 : l'adresse d'une page en attente, sur le site construit — ce
 * qui n'existe que dans un navigateur : deux pages qui partagent un stockage, une page rechargée, l'entrée que le
 * navigateur ajoute (points 1, 2, 4 et 5). Composé parmi les tests du codeur, complété. Le reste, sans navigateur :
 * `adresse-en-attente-785-ecran-harnais.test.ts`.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { BrowserContext, Page } from 'puppeteer-core';
import { navigateur, ouvrirLeSite, type Site } from '../harnais.js';

const MESSAGE = 'Tirelire est déjà ouvert ailleurs dans ce navigateur';
const REFUS = "Le budget de l'adresse n'a pas été importé";
const budget = (texte: string) => '#budget=' + encodeURIComponent(texte);
const UN = budget('pas un budget');
const DEUX = budget('{"non":1}');

let site: Site;
let contexte: BrowserContext;

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const texte = (p: Page) => p.evaluate(() => (document.body.textContent ?? '').replace(/\s+/g, ' '));
async function jusqua(p: Page, quoi: string, condition: (t: string) => boolean): Promise<void> {
  const fin = Date.now() + 10_000;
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
const lu = (p: Page) => jusqua(p, 'la lecture', (t) => t.includes(REFUS));
const adresse = (p: Page) => p.evaluate(() => location.hash);
const donner = async (p: Page, h: string) => {
  await p.evaluate((v: string) => void (location.hash = v), h);
  await pause(300);
};
async function historique(p: Page, geste: 'back' | 'forward'): Promise<void> {
  await p.evaluate((g) => window.history[g](), geste);
  await pause(500);
}
async function nouvelle(h = ''): Promise<Page> {
  const p = await contexte.newPage();
  await p.goto(site.url + h, { waitUntil: 'load' });
  return p;
}
const utiliserIci = (p: Page) =>
  p.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Utiliser Tirelire ici'))!.click());

/** Après la lecture : ni rechargement, ni retours, ni « page suivante » ne relisent quoi que ce soit. */
async function neSeRelitPas(p: Page): Promise<void> {
  await p.reload({ waitUntil: 'load' });
  await ouverte(p);
  for (const geste of ['back', 'forward'] as const) {
    await historique(p, geste);
    if (!p.url().startsWith(site.url)) return;
    await ouverte(p);
    expect([geste, await adresse(p), (await texte(p)).includes(REFUS)]).toEqual([geste, '', false]);
  }
}

describe.skipIf(!navigateur)('[niveau 2] #785 · l’adresse d’une page en attente', () => {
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

  it('1, 2, 4 · page qui a perdu la main, deux adresses données : seule la dernière reste, se lit, et une fois', async () => {
    const a = await nouvelle();
    await ouverte(a);
    // La main se perd depuis un écran profond : ses entrées d'historique restent à rendre.
    for (const nom of ['Plus', 'Synchronisation']) {
      await a.evaluate((n) => [...document.querySelectorAll('button')].find((x) => x.textContent?.includes(n))!.click(), nom);
      await pause(300);
    }
    const b = await nouvelle();
    await enAttente(b);
    await utiliserIci(b);
    await ouverte(b);
    await enAttente(a);
    await donner(a, UN);
    await donner(a, DEUX);
    expect(await adresse(a)).toBe(DEUX);
    expect((await texte(a)).includes(REFUS)).toBe(false);
    await a.reload({ waitUntil: 'load' });
    await enAttente(a);
    expect(await adresse(a)).toBe(DEUX);
    await utiliserIci(a);
    await lu(a);
    await pause(500);
    expect(await adresse(a)).toBe('');
    await neSeRelitPas(a);
  });

  it('1, 4 · page ouverte en attente sur une adresse, une autre donnée ensuite : un retour la quitte sans rien lire', async () => {
    const a = await nouvelle();
    await ouverte(a);
    const b = await nouvelle(UN);
    await enAttente(b);
    await donner(b, DEUX);
    expect(await adresse(b)).toBe(DEUX);
    await historique(b, 'back');
    expect(await adresse(b)).toBe('');
    await historique(b, 'forward');
    expect(await adresse(b)).toBe(DEUX);
    await utiliserIci(b);
    await lu(b);
    await pause(500);
    await neSeRelitPas(b);
  });

  it('2 · une invitation remplit Synchronisation une fois la main prise', async () => {
    const a = await nouvelle();
    await ouverte(a);
    const b = await nouvelle();
    await enAttente(b);
    await donner(b, '#rejoindre=abc');
    expect(await adresse(b)).toBe('#rejoindre=abc');
    await utiliserIci(b);
    await jusqua(b, 'Synchronisation', (t) => t.includes('Rejoindre'));
    expect(await b.evaluate(() => [...document.querySelectorAll('textarea')].map((z) => z.value))).toContain('#rejoindre=abc');
    expect(await adresse(b)).toBe('');
  });
});
