// Harnais d'audit de #994, second fichier, dans le navigateur, hors registre : il reprend et amende celui de #279 (points 2
// et 3) et tranche les points 4, 9, 10 et 11 de #994. Le premier est apps/web/test/signaux-279-harnais.test.ts.
/**
 * #279, points 2 et 3 : la place des signaux et leurs seuils tactiles, à 375 et 320 px, sur les cinq à la
 * fois. La persistance est refusée par la page, la date de lecture est changée par l'en-tête ; l'appareil
 * en avance et les lignes modifiées des deux côtés viennent d'un paquet importé dans Réglages.
 *
 * #994 : à plusieurs, ils se lisent dans le panneau ; au-dessus de l'écran, la ligne des signaux seule.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import type { ElementHandle, Page } from 'puppeteer-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { exampleLedger, LEDGER_KEYS, LedgerStore, makeBundleFile } from '@tirelire/core';
import { allerÀ, cliquer, JOUR_DES_TESTS, navigateur, nouvellePage, ouvrirLeSite, type Site } from '../harnais.js';
import { entrerParTexte } from './groupe.js';

const NOM = 'Téléphone de la salle à manger, celui des courses';
const pause = (ms = 300) => new Promise((r) => setTimeout(r, ms));

/**
 * Une seconde instance du même jeu, avec l'exemple : la page y entre par `entrer`, puis deux paquets. Le premier donne ses données à
 * l'application ; le second, en avance de trois jours, change le début de période, que l'application change aussi de son côté.
 */
async function lAutre(dossier: string, entrer: (store: LedgerStore) => Promise<void>): Promise<{ donnees: string; enAvance: string }> {
  let avance = 0;
  const store = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'aaaaaaaaaaaa', now: () => Date.parse(JOUR_DES_TESTS) + avance });
  const l = exampleLedger();
  for (const cle of LEDGER_KEYS) for (const r of l[cle] as { id: string }[]) store.upsert(cle, r as never);
  await entrer(store);
  const ecrire = async (nom: string) => {
    const chemin = join(dossier, `paquet-${nom}-${Math.random().toString(36).slice(2)}.json`);
    writeFileSync(chemin, (await makeBundleFile(store, undefined, NOM)).text);
    return chemin;
  };
  const donnees = await ecrire('donnees');
  avance = 3 * 86_400_000 + 3_600_000;
  store.setSetting('periodStartDay', 7);
  return { donnees, enAvance: await ecrire('en-avance') };
}

/** Entre, par l'écran Synchronisation et par texte, dans le groupe de cette instance (#925). */
async function entrer(page: Page, store: LedgerStore): Promise<void> {
  await allerÀ(page, 'Plus');
  expect(await cliquer(page, 'Synchronisation')).toBe(true);
  await pause();
  await entrerParTexte(page, store);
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
  const { donnees, enAvance } = await lAutre(dossier, (store) => entrer(page, store));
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
  // Les cinq signaux se lisent à l'écran où l'application s'ouvre, l'accueil (#987, point 11).
  await page.click('.topbar .accueil-entree');
  await page.$eval('header input[type=date]', (i) => {
    (i as HTMLInputElement).value = '2026-10-25';
    i.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await pause();
  return page;
}

const lire = (page: Page) =>
  page.evaluate(() => {
    const signaux = [...document.querySelectorAll<HTMLElement>('main dialog .signal')];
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

  /** La place de la ligne, du panneau et de ce qui suit, et ce qui recouvre ou déborde. */
  const lirePlace = (page: Page) =>
    page.evaluate(() => {
      const ligne = document.querySelector<HTMLElement>('main .signaux-ligne')!;
      const boite = document.querySelector<HTMLElement>('main dialog');
      const rect = (e: Element) => e.getBoundingClientRect().toJSON() as DOMRect;
      let suivant = ligne.nextElementSibling;
      while (suivant && suivant.tagName === 'DIALOG') suivant = suivant.nextElementSibling;
      const texte = ligne.querySelector('strong')!;
      /** L'élément touché au centre de `e` est-il `e` ? */
      const atteint = (e: Element) => {
        const r = e.getBoundingClientRect();
        return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
      };
      const fermer = boite?.querySelector('.signaux-tete button');
      const titre = boite?.querySelector('h2');
      const corps = boite?.querySelector('.signaux-corps');
      return {
        document: document.documentElement.scrollHeight,
        deborde: document.documentElement.scrollWidth - window.innerWidth,
        ligne: rect(ligne),
        lignesDeTexte: Math.round(texte.getBoundingClientRect().height / parseFloat(getComputedStyle(texte).lineHeight)),
        police: Math.min(...[ligne, texte, ...(boite ? [titre!, fermer!] : [])].map((e) => parseFloat(getComputedStyle(e).fontSize))),
        ecart: rect(suivant!).top - rect(ligne).top,
        panneau: boite && rect(boite),
        fermer: fermer && { r: rect(fermer), atteint: atteint(fermer) },
        titreRecouvre: !!(titre && fermer && rect(titre).right > rect(fermer).left + 0.5 && rect(titre).bottom > rect(fermer).top),
        defile: !!corps && corps.scrollHeight > corps.clientHeight,
        ligneAtteinte: !boite && atteint(ligne),
      };
    });

  const focus = (page: Page) =>
    page.evaluate(() => {
      const a = document.activeElement;
      return a?.classList.contains('signaux-ligne') ? 'ligne' : a?.closest('main dialog') ? 'panneau' : (a?.tagName ?? '');
    });

  for (const largeur of [375, 320]) {
    it(`[niveau 2] #279 points 2 et 3, #994 points 4, 9 et 10 : à ${largeur} px, la ligne des signaux puis le panneau, fermés puis ouverts`, async () => {
      const page = await cinqSignaux(site, largeur, dossier);
      try {
        expect(await page.$$('main .signal')).toHaveLength(1);
        const avant = await lirePlace(page);
        expect(avant.ligne.height).toBeGreaterThanOrEqual(44);
        expect(avant.ligne.width).toBeGreaterThanOrEqual(44);
        expect(avant.police).toBeGreaterThanOrEqual(12);
        expect(avant.deborde).toBeLessThanOrEqual(0);
        expect(avant.ligneAtteinte).toBe(true);
        if (largeur === 375) {
          expect(avant.ligne.height).toBeLessThanOrEqual(56);
          expect(avant.lignesDeTexte).toBeLessThanOrEqual(2);
          // La ligne est le premier de ce qui précède l'écran : ce qui la suit n'est descendu que de cet écart.
          expect(avant.ecart).toBeLessThanOrEqual(64);
        }
        await page.click('main .signaux-ligne');
        await page.waitForSelector('main dialog .signal');
        const fermes = await lire(page);
        expect(fermes.signaux.length).toBe(5);
        if (largeur === 375)
          for (const s of fermes.signaux) {
            expect(s.hauteur, s.titre).toBeLessThanOrEqual(56);
            expect(s.ecart, s.titre).toBeLessThanOrEqual(8);
            expect(s.lignes, s.titre).toBeLessThanOrEqual(2);
          }
        const panneauFerme = await lirePlace(page);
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
        // Un écran bas : le panneau, plus haut que lui, défile en lui-même, et « Fermer » reste sous le doigt.
        await page.setViewport({ ...page.viewport()!, height: 420 });
        await pause();
        const bas = await lirePlace(page);
        expect(bas.defile).toBe(true);
        for (const lu of [panneauFerme, bas]) {
          expect(lu.deborde).toBeLessThanOrEqual(0);
          expect(lu.panneau!.left).toBeGreaterThanOrEqual(0);
          expect(lu.panneau!.right).toBeLessThanOrEqual(largeur);
          expect(lu.panneau!.top).toBeGreaterThanOrEqual(0);
          expect(lu.fermer!.r.width).toBeGreaterThanOrEqual(44);
          expect(lu.fermer!.r.height).toBeGreaterThanOrEqual(44);
          expect(lu.fermer!.atteint).toBe(true);
          expect(lu.titreRecouvre).toBe(false);
          expect(lu.police).toBeGreaterThanOrEqual(12);
        }
        expect(bas.panneau!.bottom).toBeLessThanOrEqual(420);
        await page.$eval('main .signaux-corps', (e) => (e.scrollTop = e.scrollHeight));
        expect((await lirePlace(page)).fermer!.atteint).toBe(true);
        // Ouvert ou fermé, rien de l'écran n'a bougé.
        await page.setViewport({ ...page.viewport()!, height: 812 });
        await pause();
        expect((await lirePlace(page)).document).toBe(avant.document);
        expect((await lirePlace(page)).ligne).toEqual(avant.ligne);
        expect((await lirePlace(page)).ecart).toBe(avant.ecart);
        await page.click('main .signaux-tete button');
        await pause();
        const apres = await lirePlace(page);
        expect([apres.document, apres.ligne, apres.ecart]).toEqual([avant.document, avant.ligne, avant.ecart]);
      } finally {
        await page.close();
      }
    }, 90_000);
  }

  it('[niveau 3] #994 point 11 : Entrée et Espace ouvrent le panneau, le clavier n’en sort pas et revient à la ligne', async () => {
    const page = await cinqSignaux(site, 375, dossier);
    try {
      for (const touche of ['Enter', 'Space'] as const) {
        await page.focus('main .signaux-ligne');
        await page.keyboard.press(touche);
        await page.waitForSelector('main dialog');
        expect(await focus(page)).toBe('panneau');
        for (let i = 0; i < 20; i++) {
          await page.keyboard.press('Tab');
          expect(await focus(page)).toBe('panneau');
        }
        await page.keyboard.press('Escape');
        await pause();
        expect(await page.$('main dialog')).toBeNull();
        expect(await focus(page)).toBe('ligne');
      }
      // Le geste qui retire le signal qui avait le clavier : la tabulation reste dans le panneau, et Échap le ferme.
      await page.keyboard.press('Enter');
      await page.waitForSelector('main dialog');
      await page.evaluate(() => {
        const titre = [...document.querySelectorAll<HTMLElement>('main dialog .signal-titre')].find((b) => b.textContent!.includes('effacer'))!;
        titre.click();
      });
      await pause();
      const masquer = await page.evaluateHandle(() => [...document.querySelectorAll<HTMLElement>('main dialog button')].find((b) => b.textContent!.trim() === 'Masquer')!);
      await (masquer as ElementHandle<HTMLElement>).focus();
      await page.keyboard.press('Enter');
      await pause();
      await page.keyboard.press('Tab');
      expect(await focus(page)).toBe('panneau');
      await page.keyboard.press('Escape');
      await pause();
      expect(await focus(page)).toBe('ligne');
    } finally {
      await page.close();
    }
  }, 90_000);
});
