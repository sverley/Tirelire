// Harnais d'audit de #31 : niveau 1, cité en entier par le registre (I8, docs/gardes.md). Test du codeur retenu.
// Il est à part de `../relier-31-harnais.test.ts` parce qu'il lui faut un navigateur : une vraie connexion WebRTC (ligne « Navigateur » de l'issue).
// Sans navigateur, l'écran du direct : `../relier-31-ecran-harnais.test.ts`.
/**
 * Point 10 : deux pages se relient en direct, sans relais ni appareil photo, par deux
 * textes, et finissent dans le même état ; et la réponse se lit encore quand elle a mis du temps à revenir —
 * plus que ce que le navigateur attend avant de dire la connexion échouée.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'puppeteer-core';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLExemple, ouvrirLeSite, type Site } from '../harnais.js';
import { approuver } from './groupe.js';

const pause = (ms: number) => new Promise((fin) => setTimeout(fin, ms));
/** Chromium déclare la connexion échouée après une quinzaine de secondes sans l'autre. */
const LENTEUR = 45_000;

async function presser(page: Page, texte: string): Promise<void> {
  await page.waitForFunction((t: string) => [...document.querySelectorAll('button')].some((b) => b.textContent?.trim() === t && !b.disabled), { timeout: 15_000 }, texte);
  await page.evaluate((t: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === t)!.click(), texte);
}
async function lire(page: Page, libelle: string): Promise<string> {
  await page.waitForFunction((l: string) => [...document.querySelectorAll('label')].some((x) => x.textContent?.includes(l)), { timeout: 15_000 }, libelle);
  return page.evaluate((l: string) => [...document.querySelectorAll('label')].find((x) => x.textContent?.includes(l))!.querySelector('textarea')!.value, libelle);
}
const coller = (page: Page, libelle: string, texte: string) =>
  page.evaluate(
    (l: string, v: string) => {
      const champ = [...document.querySelectorAll('label')].find((x) => x.textContent?.includes(l))!.querySelector('textarea')!;
      champ.value = v;
      champ.dispatchEvent(new Event('input', { bubbles: true }));
    },
    libelle,
    texte,
  );
async function synchronisation(page: Page): Promise<void> {
  await allerÀ(page, 'Plus');
  await cliquer(page, 'Synchronisation');
}
async function categories(page: Page): Promise<string[]> {
  await allerÀ(page, 'Plus');
  await cliquer(page, 'Catégories');
  await page.waitForSelector('.ligne-categorie input.nom');
  return page.evaluate(() => [...document.querySelectorAll<HTMLInputElement>('.ligne-categorie input.nom')].map((i) => i.value).sort());
}

describe('[niveau 1] I8 · #31 · deux pages reliées en direct, par deux textes', () => {
  describe.skipIf(!navigateur)('dans le navigateur', () => {
    let site: Site;
    beforeAll(async () => void (site = await ouvrirLeSite()), 120_000);
    afterAll(async () => site?.fermer());

    it('une réponse lente, puis le même parcours pour une synchronisation de plus', async () => {
      const a = await ouvrirLExemple(site);
      const b = await nouvellePage(site);
      await b.goto(site.url, { waitUntil: 'networkidle0' });
      await synchronisation(a);
      await synchronisation(b);
      for (const [premiere, lenteur] of [[true, LENTEUR], [false, 0]] as const) {
        await presser(a, 'Inviter un autre appareil');
        if (premiere) await presser(a, 'Relier sans relais');
        await coller(b, 'Invitation reçue', await lire(a, 'Invitation (texte)'));
        await presser(b, premiere ? 'Rejoindre' : 'Accepter la synchronisation');
        const reponse = await lire(b, 'Réponse (texte)');
        await pause(lenteur);
        await coller(a, 'Réponse de l', reponse);
        await presser(a, 'Relier');
        // La première fois, on compare le nombre et l'on approuve ; deux membres, non (#925).
        if (premiere) await approuver(a, b);
        for (const p of [a, b]) await p.waitForFunction(() => document.body.innerText.includes('Relié avec'), { timeout: 30_000 });
      }
      const [deA, deB] = [await categories(a), await categories(b)];
      expect(deA.length).toBeGreaterThan(3);
      expect(deB).toEqual(deA);
      await a.close();
      await b.close();
    }, 240_000);
  });
});
