// Harnais d'audit de #279, second fichier : la place et les seuils (points 2 et 3), dans le navigateur, hors
// registre. Le premier est apps/web/test/signaux-279-harnais.test.ts.
/**
 * #279, points 2 et 3 : la place des signaux et leurs seuils tactiles, à 375 et 320 px, sur les cinq à la
 * fois. La persistance est refusée par la page, la date de lecture est changée par l'en-tête ; l'appareil
 * en avance et les lignes modifiées des deux côtés viennent d'un paquet importé dans Réglages.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import type { ElementHandle, Page } from 'puppeteer-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createInvitation, exampleLedger, LEDGER_KEYS, LedgerStore, makeBundleFile } from '@tirelire/core';
import { allerÀ, cliquer, JOUR_DES_TESTS, navigateur, nouvellePage, ouvrirLeSite, type Site } from '../harnais.js';

const NOM = 'Téléphone de la salle à manger, celui des courses';
const pause = (ms = 300) => new Promise((r) => setTimeout(r, ms));

/**
 * Une seconde instance du même jeu, avec l'exemple : son invitation et deux paquets. Le premier donne ses données à
 * l'application ; le second, en avance de trois jours, change le début de période, que l'application change aussi de son côté.
 */
async function lAutre(dossier: string): Promise<{ invitation: string; donnees: string; enAvance: string }> {
  let avance = 0;
  const store = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'aaaaaaaaaaaa', now: () => Date.parse(JOUR_DES_TESTS) + avance });
  const l = exampleLedger();
  for (const cle of LEDGER_KEYS) for (const r of l[cle] as { id: string }[]) store.upsert(cle, r as never);
  const invitation = createInvitation(store);
  const ecrire = async (nom: string) => {
    const chemin = join(dossier, `paquet-${nom}-${Math.random().toString(36).slice(2)}.json`);
    writeFileSync(chemin, (await makeBundleFile(store, undefined, NOM)).text);
    return chemin;
  };
  const donnees = await ecrire('donnees');
  avance = 3 * 86_400_000 + 3_600_000;
  store.setSetting('periodStartDay', 7);
  return { invitation, donnees, enAvance: await ecrire('en-avance') };
}

/** Rejoint, par l'écran Synchronisation, le jeu dont `invitation` porte la clé (#740). */
async function rejoindre(page: Page, invitation: string): Promise<void> {
  await allerÀ(page, 'Plus');
  expect(await cliquer(page, 'Synchronisation')).toBe(true);
  await pause();
  await page.evaluate((texte: string) => {
    const champ = [...document.querySelectorAll('label')].find((l) => l.textContent?.includes('Invitation reçue'))!.querySelector('textarea')!;
    champ.value = texte;
    champ.dispatchEvent(new Event('input', { bubbles: true }));
  }, invitation);
  await pause();
  expect(await cliquer(page, 'Rejoindre')).toBe(true);
  await pause();
}

/** Importe un paquet par l'écran Réglages, ouvert de nouveau. */
async function importer(page: Page, fichier: string): Promise<void> {
  await allerÀ(page, 'Plus');
  expect(await cliquer(page, 'Réglages')).toBe(true);
  await pause();
  const champ = (await page.$('input[type=file][accept^=".json"]')) as ElementHandle<HTMLInputElement>;
  await champ.uploadFile(fichier);
  const fini = () => page.waitForFunction(() => /lignes mises à jour|Import impossible|Rien n’est encore écrit/.test(document.body.textContent ?? ''));
  await fini();
  // Une ligne modifiée des deux côtés se montre avant que rien ne s'écrive (#224) : le bandeau y mène.
  if (await page.evaluate(() => document.body.textContent!.includes('Rien n’est encore écrit'))) {
    expect(await cliquer(page, 'Voir')).toBe(true);
    await pause();
    expect(await cliquer(page, 'Continuer')).toBe(true);
    await fini();
  }
}

async function cinqSignaux(site: Site, largeur: number, dossier: string): Promise<Page> {
  const page = await nouvellePage(site, largeur, 812);
  await page.evaluateOnNewDocument(() => {
    Object.defineProperty(navigator.storage, 'persisted', { value: async () => false });
    Object.defineProperty(navigator.storage, 'persist', { value: async () => false });
  });
  await page.goto(site.url, { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => [...document.querySelectorAll('button')].some((x) => x.textContent?.includes("Charger l'exemple")));
  const { invitation, donnees, enAvance } = await lAutre(dossier);
  await rejoindre(page, invitation);
  await importer(page, donnees);
  await page.evaluate(() => {
    const h = [...document.querySelectorAll('main h2')].find((x) => x.textContent === 'Début de la période budgétaire')!;
    const champ = h.nextElementSibling!.querySelector<HTMLInputElement>('input')!;
    champ.value = '9';
    champ.dispatchEvent(new Event('input', { bubbles: true }));
    h.nextElementSibling!.querySelector<HTMLButtonElement>('button')!.click();
  });
  await pause();
  await allerÀ(page, 'Plan');
  await importer(page, enAvance);
  await allerÀ(page, 'Plan');
  await page.$eval('header input[type=date]', (i) => {
    (i as HTMLInputElement).value = '2026-10-25';
    i.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await pause();
  return page;
}

const lire = (page: Page) =>
  page.evaluate(() => {
    const signaux = [...document.querySelectorAll<HTMLElement>('main .signal')];
    return {
      deborde: document.documentElement.scrollWidth - window.innerWidth,
      signaux: signaux.map((s, i) => {
        const titre = s.querySelector<HTMLElement>('.signal-titre strong')!;
        const r = titre.getBoundingClientRect();
        const boutons = [...s.querySelectorAll<HTMLElement>('button')].map((b) => ({ nom: b.textContent!.trim(), r: b.getBoundingClientRect() }));
        const gestes = [...s.querySelectorAll<HTMLElement>('.signal-gestes button')].map((b) => b.getBoundingClientRect());
        const textes = [s, ...s.querySelectorAll<HTMLElement>('*')].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()));
        return {
          titre: titre.textContent!.replace(/\s+/g, ' ').trim(),
          hauteur: s.getBoundingClientRect().height,
          ecart: i + 1 < signaux.length ? signaux[i + 1]!.getBoundingClientRect().top - s.getBoundingClientRect().bottom : 0,
          lignes: Math.round(r.height / parseFloat(getComputedStyle(titre).lineHeight)),
          recouvre: gestes.some((g) => r.right > g.left + 0.5 && r.left < g.right && r.bottom > g.top && r.top < g.bottom),
          petits: boutons.filter((b) => b.r.width < 44 || b.r.height < 44).map((b) => b.nom),
          police: Math.min(...textes.map((e) => parseFloat(getComputedStyle(e).fontSize))),
        };
      }),
    };
  });

describe.skipIf(!navigateur)('#279 — la place et les seuils des signaux', () => {
  let site: Site;
  let dossier: string;
  beforeAll(async () => {
    dossier = mkdtempSync(join(tmpdir(), 'tirelire-279-'));
    site = await ouvrirLeSite();
  }, 120_000);
  afterAll(async () => {
    await site?.fermer();
    rmSync(dossier, { recursive: true, force: true });
  });

  for (const largeur of [375, 320]) {
    it(`[niveau 2] points 2 et 3 : à ${largeur} px, les cinq signaux fermés puis ouverts`, async () => {
      const page = await cinqSignaux(site, largeur, dossier);
      try {
        const fermes = await lire(page);
        expect(fermes.signaux.length).toBe(5);
        if (largeur === 375)
          for (const s of fermes.signaux) {
            expect(s.hauteur, s.titre).toBeLessThanOrEqual(56);
            expect(s.ecart, s.titre).toBeLessThanOrEqual(8);
            expect(s.lignes, s.titre).toBeLessThanOrEqual(2);
          }
        await page.evaluate(() => document.querySelectorAll<HTMLElement>('main .signal-titre').forEach((b) => b.click()));
        await pause();
        for (const lu of [fermes, await lire(page)]) {
          expect(lu.deborde).toBeLessThanOrEqual(0);
          for (const s of lu.signaux) {
            expect(s.recouvre, s.titre).toBe(false);
            expect(s.petits, s.titre).toEqual([]);
            expect(s.police, s.titre).toBeGreaterThanOrEqual(12);
          }
        }
      } finally {
        await page.close();
      }
    }, 60_000);
  }
});
