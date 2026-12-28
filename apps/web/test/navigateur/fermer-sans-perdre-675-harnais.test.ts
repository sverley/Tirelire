/**
 * Harnais d'audit de #675, deuxième fichier du registre : C4, niveau 0 — les tests du codeur, retenus. Fermer ou
 * recharger ne perd aucune saisie, sur le site construit : les points 1, 2, 4, 5 et 7, qui n'existent que dans un
 * navigateur. Le geste se répète `FOIS` fois par cas : la perte est irrégulière quand la page se ferme pendant
 * l'écriture (6 à 15 % des gestes sur `main`), et un geste seul la manquerait presque toujours.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer, { type Browser, type BrowserContext, type Page } from 'puppeteer-core';
import { codeDe, navigateur, ouvrirLeSite, ouvrirParLeCode, retenirLeCode, type Site } from '../harnais.js';

const FOIS = Number(process.env['FOIS'] ?? 10);
const NUMERO = 'main .principal input[placeholder^="FR76"]';
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

let site: Site;
let contexte: BrowserContext;

async function ouvrir(c: { newPage(): Promise<Page> }, code?: string): Promise<Page> {
  const p = await c.newPage();
  if (code) retenirLeCode(p, site.url, code);
  await p.goto(site.url, { waitUntil: 'load' });
  return p;
}
async function comptes(p: Page): Promise<void> {
  await p.waitForSelector('.tabbar button[aria-label="Plus"]');
  await p.waitForFunction(() => !document.body.textContent?.includes('Ouverture de la base'));
  await p.click('.tabbar button[aria-label="Plus"]');
  await p.evaluate(() => [...document.querySelectorAll<HTMLElement>('main button, main a')].find((x) => x.textContent?.trim().startsWith('Comptes'))!.click());
  await p.waitForSelector(NUMERO);
}
const numero = (p: Page) => p.$eval(NUMERO, (i) => (i as HTMLInputElement).value);
/** Tape le numéro du compte principal ; quitte le champ, ou non. */
async function taper(p: Page, valeur: string, quitter: boolean): Promise<void> {
  await p.click(NUMERO, { count: 3 });
  await p.keyboard.type(valeur);
  if (quitter) await p.keyboard.press('Tab');
}
/** Aucune confirmation n'est demandée ; s'il en venait une, elle est notée, et acceptée. */
function noter(p: Page): string[] {
  const dialogues: string[] = [];
  p.on('dialog', (d) => {
    dialogues.push(d.type());
    void d.accept();
  });
  return dialogues;
}

describe.skipIf(!navigateur)('[niveau 0] C4 · #675 · fermer ne perd aucune saisie', () => {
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

  it.each([true, false])('1, 2 · recharger aussitôt après une saisie, champ quitté : %s', async (quitte) => {
    const p = await ouvrir(contexte);
    const dialogues = noter(p);
    const perdues: string[] = [];
    await comptes(p);
    for (let i = 0; i < FOIS; i++) {
      await taper(p, `FR76 R${i}`, quitte);
      await p.reload({ waitUntil: 'load' });
      await comptes(p);
      if ((await numero(p)) !== `FR76 R${i}`) perdues.push(`${i} : « ${await numero(p)} »`);
    }
    expect(perdues).toEqual([]);
    expect(dialogues).toEqual([]);
  }, 300_000);

  it.each([
    ['quitté', true, true],
    ['non quitté', false, true],
    ['quitté, sans `beforeunload`', true, false],
    ['non quitté, sans `beforeunload`', false, false],
  ])('1, 2 · fermer l’onglet aussitôt après une saisie, champ %s', async (_nom, quitte, runBeforeUnload) => {
    await contexte.newPage(); // le contexte garde un onglet
    const perdues: string[] = [];
    for (let i = 0; i < FOIS; i++) {
      const p = await ouvrir(contexte);
      const dialogues = noter(p);
      await comptes(p);
      if (i && (await numero(p)) !== `FR76 F${i - 1}`) perdues.push(`${i - 1} : « ${await numero(p)} »`);
      await taper(p, `FR76 F${i}`, quitte);
      const partie = new Promise((fin) => p.once('close', fin));
      await p.close({ runBeforeUnload });
      await partie;
      expect(dialogues).toEqual([]);
    }
    const p = await ouvrir(contexte);
    await comptes(p);
    expect(await numero(p)).toBe(`FR76 F${FOIS - 1}`);
    expect(perdues).toEqual([]);
  }, 300_000);

  it('4 · cachée aussitôt après une saisie, puis arrêtée sans préavis une seconde plus tard', async () => {
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-675-'));
    const lancer = async () => ouvrirParLeCode(await puppeteer.launch({ executablePath: navigateur!, headless: true, userDataDir: dossier, args: ['--no-sandbox', '--disable-dev-shm-usage'] }));
    let chrome: Browser | undefined;
    try {
      chrome = await lancer();
      const p = await ouvrir(chrome);
      await comptes(p);
      await pause(600);
      await taper(p, 'FR76 0000', true);
      const autre = await chrome.newPage();
      await autre.bringToFront();
      expect(await p.evaluate(() => document.visibilityState)).toBe('hidden');
      await pause(1000);
      const code = codeDe(p);
      const mort = new Promise((fin) => chrome!.process()!.once('exit', fin));
      chrome.process()!.kill('SIGKILL');
      await mort;
      chrome = await lancer();
      const q = await ouvrir(chrome, code);
      await comptes(q);
      expect(await numero(q)).toBe('FR76 0000');
    } finally {
      await chrome?.close();
      rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
    }
  });

  it('5 · ce qui ne tient pas à l’abri : fermer demande confirmation, rester laisse finir, puis plus rien n’est demandé', async () => {
    const p = await ouvrir(contexte);
    const dialogues: string[] = [];
    p.on('dialog', (d) => {
      dialogues.push(d.type());
      void d.dismiss();
    });
    await comptes(p);
    // Le stockage synchrone, presque plein : ce qu'une grosse saisie y trouverait.
    await p.evaluate(() => {
      for (let n = 5 * 1024 * 1024; n >= 1024; n = Math.floor(n / 2)) {
        for (let i = 0; ; i++) {
          try {
            localStorage.setItem(`plein-${n}-${i}`, 'x'.repeat(n));
          } catch {
            break;
          }
        }
      }
    });
    await taper(p, 'FR76 1111', true);
    void p.evaluate(() => location.reload()).catch(() => undefined);
    for (let i = 0; i < 60 && !dialogues.length; i++) await pause(50);
    expect(dialogues).toEqual(['beforeunload']);
    await pause(1500);
    await p.reload({ waitUntil: 'load' });
    await comptes(p);
    expect(dialogues).toHaveLength(1);
    expect(await numero(p)).toBe('FR76 1111');
  });

  it('7 · la page active fermée aussitôt après une saisie : la page en attente qui prend la main la montre', async () => {
    for (let i = 0; i < FOIS; i++) {
      const a = await ouvrir(contexte);
      await comptes(a);
      const b = await ouvrir(contexte);
      await b.waitForFunction(() => document.body.textContent?.includes('Tirelire est déjà ouvert ailleurs'));
      await a.bringToFront();
      await taper(a, `FR76 P${i}`, i % 2 === 0);
      const partie = new Promise((fin) => a.once('close', fin));
      await a.close({ runBeforeUnload: true });
      await partie;
      await b.bringToFront();
      await b.evaluate(() => [...document.querySelectorAll('button')].find((x) => x.textContent?.includes('Utiliser Tirelire ici'))!.click());
      await comptes(b);
      expect(await numero(b)).toBe(`FR76 P${i}`);
      await b.close();
    }
  }, 300_000);
});
