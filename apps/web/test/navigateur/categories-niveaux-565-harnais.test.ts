/**
 * Harnais d'audit de #565 dans le navigateur, à 375 px, composé des tests du codeur, sur les points de sa ligne « Navigateur : » :
 * le retrait de chaque niveau à l'écran Catégories (point 1), la ligne qui y tient (point 2), et les
 * écrans qui portent une liste de catégories, sa catégorie de quatrième niveau choisie (point 4). Le
 * projet est l'exemple, plus deux chaînes de quatre niveaux (`../categories-niveaux-565.ts`), importé par
 * le champ « Importer un fichier… » de Réglages. Le point 5 est au harnais d'I6.
 * Niveau 1 (D83) : à 375 px, sans défilement en largeur ni cible sous 44 px (C9).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import type { Page } from 'puppeteer-core';
import { LEDGER_KEYS, LedgerStore } from '@tirelire/core';
import { CHAINE, CHAINE_REVENUS, SERIE, projetANiveaux } from '../categories-niveaux-565.js';
import { allerÀ, cliquer, navigateur, nouvellePage, ouvrirLeSite, type Site, choisirLecture, toutesLesOperations } from '../harnais.js';

const SQL = await initSqlJs();
const pause = (ms = 300) => new Promise((r) => setTimeout(r, ms));

async function pageAvecLeProjet(site: Site): Promise<Page> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'codeur-565' });
  const l = projetANiveaux();
  for (const clé of LEDGER_KEYS) for (const r of l[clé]) store.upsert(clé, r as never);
  // Un fichier qui porte une boucle est refusé à l'import : elle se vérifie sans navigateur.
  for (const id of ['boucle-a', 'boucle-b']) store.upsert('categories', { id, name: id, nature: 'expense' });
  const octets = store.export();
  store.close();
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-565-'));
  const chemin = join(dossier, 'grand-livre.sqlite');
  writeFileSync(chemin, octets);
  try {
    const page = await nouvellePage(site);
    page.on('dialog', (d) => void d.accept());
    await page.goto(site.url, { waitUntil: 'networkidle0' });
    await page.waitForFunction(() => !!document.querySelector('main') && !document.body.textContent?.includes('Ouverture de la base'), { timeout: 15_000 });
    await allerÀ(page, 'Plus');
    expect(await cliquer(page, 'Réglages')).toBe(true);
    await pause();
    const champ = (await page.evaluateHandle(() => [...document.querySelectorAll<HTMLInputElement>('main input[type="file"]')].find((c) => /sqlite/i.test(c.accept)) ?? null)).asElement();
    await (champ as unknown as { uploadFile(p: string): Promise<void> }).uploadFile(chemin);
    await pause(1_500);
    return page;
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}

const largeurs = (page: Page) => page.evaluate(() => ({ fenetre: document.documentElement.clientWidth, document: document.documentElement.scrollWidth }));

/** Choisit la catégorie de quatrième niveau dans la dernière liste de ce libellé, puis constate que l'écran ne défile pas en largeur. */
async function choisirEtMesurer(page: Page, ou: string, libelle = 'Catégorie'): Promise<void> {
  await pause();
  const choisi = await page.evaluate(
    ([debut, nom]: string[]) => {
      const s = [...document.querySelectorAll('main form label.f')].filter((l) => l.textContent!.trim().startsWith(debut!)).map((l) => l.querySelector('select')).filter((x) => !!x).at(-1);
      const o = s && [...s.options].find((x) => x.textContent!.trim() === nom);
      if (!s || !o) return undefined;
      s.value = o.value;
      s.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    },
    [libelle, CHAINE[3]!],
  );
  expect(choisi, `${ou} : pas de liste « ${libelle} » qui offre « ${CHAINE[3]} »`).toBe(true);
  await pause();
  const montre = await page.evaluate((nom: string) => [...document.querySelectorAll<HTMLSelectElement>('main form select')].some((s) => s.selectedOptions[0]?.textContent?.trim() === nom), CHAINE[3]!);
  expect(montre, `${ou} : la catégorie choisie ne se montre pas`).toBe(true);
  const l = await largeurs(page);
  expect(l.fenetre).toBe(375);
  expect(l.document, `${ou} défile en largeur`).toBeLessThanOrEqual(l.fenetre);
}

const ouvrirDansPlus = async (page: Page, nom: string) => {
  await allerÀ(page, 'Plus');
  expect(await cliquer(page, nom), nom).toBe(true);
};
const presser = (page: Page, selecteur: string) => page.evaluate((s: string) => document.querySelector<HTMLElement>(s)!.click(), selecteur);

describe.skipIf(!navigateur)('[niveau 1] #565 · les niveaux de catégories à 375 px', () => {
  let site: Site;
  let page: Page;
  beforeAll(async () => {
    site = await ouvrirLeSite();
    page = await pageAvecLeProjet(site);
  }, 120_000);
  afterAll(async () => {
    await page?.close();
    await site?.fermer();
  });

  it('1 et 2 — chaque niveau commence plus à droite que sa parente ; chaque ligne garde son nom entier, « Modifier » et « Supprimer », à 44 px', async () => {
    await ouvrirDansPlus(page, 'Catégories');
    await pause();
    const lignes = await page.evaluate(() =>
      [...document.querySelectorAll('.ligne-categorie')].map((l) => {
        const nom = l.querySelector<HTMLInputElement>('.nom')!;
        const cibles = [nom, ...l.querySelectorAll<HTMLElement>('.actions button')];
        return {
          nom: nom.value,
          gauche: nom.getBoundingClientRect().left,
          coupe: nom.scrollWidth > nom.clientWidth,
          boutons: cibles.slice(1).map((b) => b.textContent!.trim()),
          cibles: cibles.map((c) => c.getBoundingClientRect()).map((b) => ({ g: b.left, d: b.right, h: b.height, l: b.width })),
        };
      }),
    );
    for (const chaine of [CHAINE, CHAINE_REVENUS]) {
      const gauches = chaine.map((n) => lignes.find((l) => l.nom === n)!.gauche);
      for (let i = 1; i < 4; i++) expect(gauches[i]!, chaine[i]).toBeGreaterThan(gauches[i - 1]! + 10);
    }
    for (const l of lignes) {
      expect(l.boutons, l.nom).toEqual(['Modifier', 'Supprimer']);
      expect(l.coupe, `« ${l.nom} » est coupé`).toBe(false);
      for (const c of l.cibles) {
        expect(c.g, l.nom).toBeGreaterThanOrEqual(0);
        expect(c.d, l.nom).toBeLessThanOrEqual(375);
        expect(Math.min(c.h, c.l), l.nom).toBeGreaterThanOrEqual(44);
      }
    }
    const l = await largeurs(page);
    expect(l.document).toBeLessThanOrEqual(l.fenetre);
  });

  it('4 — aucun écran qui porte une liste de catégories ne défile en largeur, sa catégorie de quatrième niveau choisie', async () => {
    await ouvrirDansPlus(page, 'Catégories');
    await cliquer(page, 'Ajouter une catégorie de dépenses');
    await choisirEtMesurer(page, 'Catégories, à l’ajout', 'Catégorie parente');

    await ouvrirDansPlus(page, 'Flux prévus');
    await presser(page, '.ligne-flux .actions button');
    await choisirEtMesurer(page, 'Flux prévus, champs avancés');
    await cliquer(page, 'Annuler');
    await cliquer(page, 'Ajouter une charge fixe');
    await choisirEtMesurer(page, 'Flux prévus, charge fixe à l’ajout');
    await cliquer(page, 'Annuler');
    await cliquer(page, 'Ajouter une échéance ou un virement');
    await choisirEtMesurer(page, 'Flux prévus, panneau d’un flux');

    await allerÀ(page, 'Plan');
    await cliquer(page, 'Corriger mon ordre');
    await cliquer(page, 'Ajouter une part');
    await choisirEtMesurer(page, 'Plan, ventilation d’un ordre');

    await allerÀ(page, 'Bilan');
    await choisirLecture(page, 'À ajuster');
    await presser(page, '.series-reperees .ouvrir-series');
    await pause();
    await presser(page, '.serie .modifier');
    await pause();
    await cliquer(page, 'Ajouter une part');
    await choisirEtMesurer(page, 'Bilan, flux d’une série repérée');

    await allerÀ(page, 'Opérations');
    await toutesLesOperations(page);
    // Par son nom : la carte d'un fichier ouvert en clair (#905) porte un bouton de plus au-dessus de l'écran.
    expect(await cliquer(page, 'Actions sur ')).toBe(true);
    await choisirEtMesurer(page, 'Opérations, action groupée');
    await cliquer(page, 'Fermer');
    expect(await cliquer(page, SERIE)).toBe(true);
    await cliquer(page, 'En faire un flux prévu');
    await pause();
    await cliquer(page, 'Ajouter une part');
    await choisirEtMesurer(page, 'Opérations, flux depuis une opération');
    // Le « Fermer » du flux, non celui de la tête du panneau des opérations sélectionnées (#1024).
    await page.evaluate(() => [...document.querySelectorAll<HTMLButtonElement>('.panneau-corps button')].find((b) => b.textContent?.trim() === 'Fermer')!.click());
    await choisirEtMesurer(page, 'Opérations, panneau d’une opération');

    await cliquer(page, 'Saisie manuelle');
    await cliquer(page, 'Saisir une opération');
    await choisirEtMesurer(page, 'Saisie');
  }, 60_000);
});
