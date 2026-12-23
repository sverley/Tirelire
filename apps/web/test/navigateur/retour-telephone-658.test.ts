/**
 * #658, sur le site construit : ce qui n'existe que dans un navigateur — sortir de la page (point 3), des
 * retours rapprochés (point 4), le rechargement (point 6), « page suivante » (point 7).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { BrowserContext, Page } from 'puppeteer-core';
import { navigateur, ouvrirLeSite, type Site } from '../harnais.js';

const AVANT = 'about:blank';
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

let site: Site;
let contexte: BrowserContext;
let p: Page;

const onglet = (nom: string) => p.click(`.tabbar button[aria-label="${nom}"]`);
async function pret(): Promise<void> {
  await p.waitForSelector('.tabbar button[aria-label="Plus"]');
  await p.waitForFunction(() => !document.body.textContent?.includes('Ouverture de la base'));
}
async function comptes(): Promise<void> {
  await onglet('Plus');
  const lien = await p.waitForSelector('::-p-xpath(//main//button[contains(., "Comptes")])');
  await lien!.click();
  await p.waitForSelector('button.back');
}
const ecranAffiche = () => p.evaluate(() => [document.querySelector('.tabbar button.active')?.getAttribute('aria-label'), !!document.querySelector('button.back')]);
async function historique(geste: 'back' | 'forward', fois = 1): Promise<void> {
  for (let i = 0; i < fois; i++) {
    await p.evaluate((g) => window.history[g](), geste);
    await pause(150);
  }
  await pause(300);
}

describe.skipIf(!navigateur)('[niveau 4] #658 · le retour du navigateur', () => {
  beforeAll(async () => {
    site = await ouvrirLeSite();
  }, 120_000);
  afterAll(async () => {
    await site?.fermer();
  });
  beforeEach(async () => {
    contexte = await site.chrome.createBrowserContext();
    p = await contexte.newPage();
    await p.goto(AVANT);
    await p.goto(site.url, { waitUntil: 'load' });
    await pret();
  });
  afterEach(async () => {
    await contexte.close();
  });

  it('3, 4 · trois retours rapprochés : Configuration, Plan, la sortie', async () => {
    await comptes();
    await historique('back');
    expect(await ecranAffiche()).toEqual(['Plus', false]);
    await historique('back');
    expect(await ecranAffiche()).toEqual(['Plan', false]);
    await historique('back');
    expect(p.url()).toBe(AVANT);
  });

  it('3, 4 · après un changement d’onglet, un seul retour sort', async () => {
    await comptes();
    await onglet('Plan');
    await pause(300);
    await historique('back');
    expect(p.url()).toBe(AVANT);
  });

  it('6 · après un rechargement, le Plan, et un seul retour sort', async () => {
    await comptes();
    await p.reload({ waitUntil: 'load' });
    await pause(1000);
    await pret();
    expect(await ecranAffiche()).toEqual(['Plan', false]);
    await historique('back');
    expect(p.url()).toBe(AVANT);
  });

  it('7 · « page suivante » ne change pas l’écran ni la suite', async () => {
    await comptes();
    await historique('back');
    await historique('forward');
    expect(await ecranAffiche()).toEqual(['Plus', false]);
    await historique('back');
    expect(await ecranAffiche()).toEqual(['Plan', false]);
    await historique('back');
    expect(p.url()).toBe(AVANT);
  });

  it('8 · un budget arrivé par l’adresse dans l’application ouverte : retours sans écran perdu', async () => {
    await comptes();
    await p.evaluate(() => (location.hash = '#budget=%7B'));
    await p.waitForSelector('main [role="alert"]');
    await pause(300);
    await historique('back');
    expect(await ecranAffiche()).toEqual(['Plus', false]);
  });
});
