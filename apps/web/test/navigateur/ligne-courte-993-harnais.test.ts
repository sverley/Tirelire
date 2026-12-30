/**
 * Harnais d'audit de #993 dans le navigateur — niveau 3 (lisibilité) : les mesures des points 4 à 7 du « Fait quand », à
 * 320, 375 et 1 280 px, sur l'exemple (D108). Le libellé long du point 5 est celui d'une opération inventée (D84).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import type { Page } from 'puppeteer-core';
import { LEDGER_KEYS, LedgerStore, exampleLedger, normalizeLabel } from '@tirelire/core';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLExemple, ouvrirLeSite, type Site } from '../harnais.js';

const SQL = await initSqlJs();
/** 120 caractères en mots séparés par des espaces, inventés (point 5). */
const LONG = 'PRLV SEPA ASSOCIATION INVENTEE DES VOISINS '.repeat(3).slice(0, 119) + 'Z';

const LOYER = 'VIR LOYER DU LOCATAIRE';
const RESTO = 'CARTE RESTAURANT EN FAMILLE';
const EPICERIE = 'CARTE EPICERIE DU QUARTIER';
const pause = () => new Promise((r) => setTimeout(r, 200));

const hauteurs = (page: Page) =>
  page.evaluate(
    (noms: string[]) =>
      noms.map((n) => {
        const r = [...document.querySelectorAll('main [data-operation]')].find((x) => x.querySelector('button.label strong')?.textContent === n)!;
        return Math.round(r.getBoundingClientRect().height);
      }),
    [LOYER, RESTO, EPICERIE],
  );
/** La hauteur de chaque ligne de la liste, par son libellé. */
const toutes = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries([...document.querySelectorAll('main [data-operation]')].map((r) => [r.getAttribute('data-operation')!, Math.round(r.getBoundingClientRect().height)])),
  );
/** Point 7 : largeur du document, libellés sur leur montant, cibles des lignes sous 44 px (C9). */
const miseEnPage = (page: Page) =>
  page.evaluate(() => {
    const lignes = [...document.querySelectorAll('main [data-operation]')];
    const recouverts = lignes.filter((r) => {
      const l = r.querySelector('button.label strong')?.getBoundingClientRect();
      const n = r.querySelector('button.label > .num')?.getBoundingClientRect();
      return !!l && !!n && l.right > n.left + 0.5 && l.top < n.bottom - 0.5;
    }).length;
    const cibles = lignes.flatMap((r) => [...r.querySelectorAll(':scope > label.cocher, :scope > button')]);
    const petites = cibles
      .map((c) => ({ nom: c.textContent?.trim().slice(0, 30), r: c.getBoundingClientRect() }))
      .filter((c) => c.r.width < 43.5 || c.r.height < 43.5)
      .map((c) => `${c.nom} ${Math.round(c.r.width)}×${Math.round(c.r.height)}`);
    return { deborde: document.documentElement.scrollWidth - document.documentElement.clientWidth, recouverts, petites };
  });
const cocher = async (page: Page, nom: string) => {
  await page.evaluate((n: string) => (document.querySelector(`label.cocher[aria-label="Sélectionner l’opération ${n}"] input`) as HTMLInputElement).click(), nom);
  await pause();
};

describe.skipIf(!navigateur)('[niveau 3] #993 · ligne d’opération courte', () => {
  let site: Site;
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-993-'));
  const chemin = join(dossier, 'grand-livre.sqlite');
  beforeAll(async () => {
    site = await ouvrirLeSite();
    const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'audit-993' });
    const l = exampleLedger();
    for (const clé of LEDGER_KEYS) for (const r of l[clé]) store.upsert(clé, r as never);
    store.upsert('operations', { id: 'op-993', accountId: 'acc-principal', origin: 'imported', date: '2026-08-15', label: LONG, normalizedLabel: normalizeLabel(LONG), amount: -12345, state: 'untreated' });
    writeFileSync(chemin, store.export());
    store.close();
  }, 120_000);
  afterAll(async () => {
    await site?.fermer();
    rmSync(dossier, { recursive: true, force: true });
  });

  for (const [largeur, courte, proposee] of [[375, 100, 180], [320, 120, 200], [1280, 72, 110]] as const) {
    it(`points 4 et 7 · hauteurs et mise en page à ${largeur} px`, async () => {
      const page = await ouvrirLExemple(site, largeur, 900);
      await allerÀ(page, 'Opérations');
      await pause();
      const [loyer, resto, epicerie] = await hauteurs(page);
      expect(resto).toBeLessThanOrEqual(courte);
      expect(epicerie).toBeLessThanOrEqual(courte);
      expect(loyer).toBeLessThanOrEqual(proposee);
      const repos = await toutes(page);
      expect(await miseEnPage(page)).toEqual({ deborde: 0, recouverts: 0, petites: [] });

      // Panneau ouvert (#1024, point 9) : à 320 et 375 px aucune ligne ne change de hauteur ; à 1 280 px, elles restent dans leurs bornes.
      const panneauOuvert = async () => {
        if (largeur !== 1280) return expect(await toutes(page)).toEqual(repos);
        const [l, r, e] = await hauteurs(page);
        expect(r).toBeLessThanOrEqual(courte);
        expect(e).toBeLessThanOrEqual(courte);
        expect(l).toBeLessThanOrEqual(proposee);
      };
      await cocher(page, RESTO);
      await panneauOuvert();
      expect(await miseEnPage(page)).toEqual({ deborde: 0, recouverts: 0, petites: [] });

      await cocher(page, EPICERIE);
      await panneauOuvert();
      await cocher(page, RESTO);
      await cocher(page, EPICERIE);
      expect(await toutes(page)).toEqual(repos);
      await page.close();
    }, 60_000);
  }

  for (const largeur of [375, 320, 1280] as const) {
    it(`point 5 · un libellé de 120 caractères à ${largeur} px : la ligne ne s’allonge pas, l’opération ouverte le montre en entier`, async () => {
      const page = await nouvellePage(site, largeur, 900);
      page.on('dialog', (d) => void d.accept());
      await page.goto(site.url, { waitUntil: 'networkidle0' });
      await page.waitForFunction(() => !!document.querySelector('main') && !document.body.textContent?.includes('Ouverture de la base'), { timeout: 15_000 });
      await allerÀ(page, 'Plus');
      expect(await cliquer(page, 'Réglages')).toBe(true);
      await pause();
      const champ = (await page.evaluateHandle(() => [...document.querySelectorAll<HTMLInputElement>('main input[type="file"]')].find((c) => /sqlite/i.test(c.accept)) ?? null)).asElement();
      await (champ as unknown as { uploadFile(p: string): Promise<void> }).uploadFile(chemin);
      await new Promise((r) => setTimeout(r, 1_500));
      await allerÀ(page, 'Opérations');
      await pause();
      const lire = () =>
        page.evaluate(() => {
          const r = document.querySelector('main [data-operation="op-993"]')!;
          const s = r.querySelector('button.label strong')!;
          const entier = document.querySelector('.panneau-selection .libelle-entier');
          return {
            ligne: r.getBoundingClientRect().height,
            libelle: s.getBoundingClientRect().height,
            interligne: parseFloat(getComputedStyle(s).lineHeight),
            texte: s.textContent,
            cache: !!s.closest('[aria-hidden="true"]') || !!r.querySelector('button.label[aria-label]'),
            ouvert: entier && { texte: entier.textContent, coupe: entier.scrollHeight - entier.clientHeight },
          };
        });
      const ferme = await lire();
      if (largeur === 375) expect(ferme.ligne).toBeLessThanOrEqual(120);
      expect(ferme.libelle).toBeLessThanOrEqual(2 * ferme.interligne + 1);
      expect([ferme.texte, ferme.cache], 'un lecteur d’écran lit le libellé entier').toEqual([LONG, false]);
      expect(await miseEnPage(page)).toEqual({ deborde: 0, recouverts: 0, petites: [] });
      await page.evaluate(() => document.querySelector<HTMLElement>('main [data-operation="op-993"] > button.label')!.click());
      await pause();
      expect((await lire()).ouvert).toEqual({ texte: LONG, coupe: 0 });
      await page.close();
    }, 60_000);
  }

  it('point 6 · le premier écran à 1 280 × 720', async () => {
    const page = await ouvrirLExemple(site, 1280, 720);
    await allerÀ(page, 'Opérations');
    await page.evaluate(() => window.scrollTo(0, 0));
    await pause();
    const r = await page.evaluate((loyer: string) => {
      const barre = document.querySelector('.tabbar')!.getBoundingClientRect().top;
      const groupe = document.querySelector('main [data-groupe]')!.getBoundingClientRect().bottom;
      const ligne = [...document.querySelectorAll('main [data-operation]')].find((x) => x.querySelector('button.label strong')?.textContent === loyer)!.getBoundingClientRect().bottom;
      // Les entrées et les commandes qui restent au premier écran, sous leurs noms : le bas de chacune.
      const bas = (selecteur: string, debut: string) => {
        const e = [...document.querySelectorAll(selecteur)].find((x) => x.textContent?.trim().startsWith(debut));
        return e ? e.getBoundingClientRect().bottom : Infinity;
      };
      const restent = {
        saisie: bas('main button', 'Saisie manuelle'),
        automatismes: bas('main button', 'Automatismes'),
        recherche: bas('main button', 'Recherche'),
        libelle: bas('main label', 'Libellé contient'),
        filtre: bas('main select', 'Non traitées'),
        periode: document.querySelector('main .affichage label.btn')!.getBoundingClientRect().bottom,
        actions: bas('main button', 'Actions sur '),
        cocher: bas('main button', 'Tout cocher'),
      };
      return { barre, groupe, ligne, restent };
    }, LOYER);
    expect(r.groupe).toBeLessThanOrEqual(r.barre);
    expect(r.ligne).toBeLessThanOrEqual(r.barre);
    for (const [nom, y] of Object.entries(r.restent)) expect(y, nom).toBeLessThanOrEqual(r.barre);
    await page.close();
  }, 60_000);
});
