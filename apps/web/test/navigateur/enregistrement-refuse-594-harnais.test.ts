/**
 * Harnais d'audit de #594, deuxième fichier : C4, niveau 0, au registre — le test du codeur, retenu. Le cas du
 * constat (points 9 et 5) sur le site construit, avec un stockage réellement plein et la confirmation de fermeture,
 * qui n'existent que dans un navigateur.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CDPSession, Page } from 'puppeteer-core';
import initSqlJs from 'sql.js';
import { LedgerStore } from '@tirelire/core';
import { ouvrirLeFichierRemis } from '../fichierDEssai.js';
import { codeDe, navigateur, nouvellePage, ouvrirLeSite, type Site } from '../harnais.js';

const MESSAGE = '.refus-enregistrement';
const BANQUE = 'main .principal input[placeholder^="Banque"]';
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

let site: Site;

/**
 * Le stockage de l'origine est plein : son quota se réduit ; `null` rend la place. Chromium retient un
 * moment la place qu'il a constatée sous une base ouverte : le quota se réduit donc avant d'ouvrir l'application, qui
 * demande de quoi protéger l'appareil, puis ce qui reste est pris (`remplir`).
 */
async function quota(cdp: CDPSession, octets: number | null): Promise<void> {
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(site.url).origin, ...(octets === null ? {} : { quotaSize: octets }) });
}
/** De quoi protéger un appareil vide (D107), et guère plus. */
const PLACE = 3_000_000;
/** Prend toute la place qui reste à l'origine, dans une base à part, jusqu'au dernier refus. */
const remplir = (p: Page) =>
  p.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((oui, non) => {
      const r = indexedDB.open('lest', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('lest', { autoIncrement: true });
      r.onsuccess = () => oui(r.result);
      r.onerror = () => non(r.error);
    });
    for (let taille = 1 << 20; taille >= 64; ) {
      const pris = await new Promise<boolean>((fin) => {
        const tx = db.transaction('lest', 'readwrite');
        tx.objectStore('lest').add(new Uint8Array(taille));
        tx.oncomplete = () => fin(true);
        tx.onabort = () => fin(false);
      });
      if (!pris) taille >>= 1;
    }
    db.close();
  });
const ouverte = (p: Page) => p.waitForFunction(() => !!document.querySelector('.tabbar') && !document.body.textContent?.includes('Ouverture de la base'));

/** L'écran Comptes, atteint par de vrais clics : sans geste, Chromium ne demande aucune confirmation. */
async function comptes(p: Page): Promise<void> {
  await p.click('.tabbar button[aria-label="Plus"]');
  await p.evaluate(() => [...document.querySelectorAll<HTMLElement>('main button, main a')].find((x) => x.textContent?.trim().startsWith('Comptes'))!.click());
  await p.waitForSelector(BANQUE);
}
async function saisirLaBanque(p: Page, valeur: string): Promise<void> {
  await p.click(BANQUE, { count: 3 });
  await p.type(BANQUE, valeur);
  await p.keyboard.press('Tab');
}

describe.skipIf(!navigateur)('[niveau 0] C4 · #594 · un stockage réellement plein', () => {
  beforeAll(async () => {
    site = await ouvrirLeSite();
  }, 120_000);
  afterAll(async () => {
    await site?.fermer();
  });

  it('9, 5. le message, la copie qui contient la modification, la confirmation ; la place rendue, tout s’enregistre et rien n’est plus demandé', async () => {
    const p = await nouvellePage(site);
    const dialogues: string[] = [];
    p.on('dialog', (d) => {
      dialogues.push(d.type());
      void d.dismiss();
    });
    const cdp = await p.createCDPSession();
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-594-'));
    await quota(cdp, PLACE);
    await p.goto(site.url, { waitUntil: 'load' });
    await ouverte(p);
    await remplir(p);
    const contexte = (await cdp.send('Target.getTargetInfo')).targetInfo.browserContextId;
    const navigation = await site.chrome.target().createCDPSession();
    await navigation.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dossier, ...(contexte ? { browserContextId: contexte } : {}) });
    await comptes(p);

    const debut = Date.now();
    await saisirLaBanque(p, 'Banque Pleine');
    await p.waitForSelector(MESSAGE, { timeout: 4000 });
    expect(Date.now() - debut).toBeLessThan(4000);

    await p.click(`${MESSAGE} button`);
    for (let i = 0; i < 100 && !readdirSync(dossier).some((f) => f.endsWith('.tirelire')); i++) await pause(50);
    const nom = readdirSync(dossier).find((f) => f.endsWith('.tirelire'))!;
    const copie = await LedgerStore.create({ sqlJs: await initSqlJs(), bytes: await ouvrirLeFichierRemis(readFileSync(join(dossier, nom)), codeDe(p)) });
    expect(copie.load().accounts.map((c) => c.bank)).toContain('Banque Pleine');
    expect(await p.$(MESSAGE)).not.toBeNull();

    // Recharger demande confirmation ; refusée, la page reste, et la modification avec elle.
    void p.evaluate(() => location.reload()).catch(() => undefined);
    for (let i = 0; i < 60 && !dialogues.length; i++) await pause(50);
    expect(dialogues).toEqual(['beforeunload']);
    expect(await p.$eval(BANQUE, (i) => (i as HTMLInputElement).value)).toBe('Banque Pleine');

    await quota(cdp, null);
    await p.waitForFunction((s) => !document.querySelector(s), { timeout: 60_000 }, MESSAGE);
    await p.reload({ waitUntil: 'load' });
    await ouverte(p);
    expect(dialogues).toHaveLength(1);
    await comptes(p);
    expect(await p.$eval(BANQUE, (i) => (i as HTMLInputElement).value)).toBe('Banque Pleine');
    await p.close();
  });
});
