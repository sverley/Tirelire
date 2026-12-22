/**
 * Harnais d'audit de #473 — point 9 (C9), le test du codeur retenu au niveau 1 : sur un téléphone, à 320 et 375 px, sur l'exemple lu à sa date, chacun des
 * trois groupes du Bilan — « Où j’en suis », « À ajuster », « Ce qui a été dépensé » — ne fait pas défiler le
 * document en largeur, aucun libellé n'y recouvre son montant (D54), ses cibles font 44 px et son texte 12 px, au
 * contraste de 4,5:1 (D55). Les mesures sont celles des gardes de C9 (`mesures.ts`). Dans « Où j’en suis », le détail
 * du premier compte est déplié : ses opérations portent « Corriger » et « Masquer ».
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'puppeteer-core';
import { allerÀ, cliquer, navigateur, ouvrirLExemple, ouvrirLeSite, type Site } from '../harnais.js';
import { mesurer, mesurerLeTexte, mesurerLesCibles } from './mesures.js';

const CIBLE = 44;
const TEXTE = 12;
const CONTRASTE = 4.5;
const ÉCART_DESTRUCTIF = 12;
const GROUPES = ['Où j’en suis', 'À ajuster', 'Ce qui a été dépensé'];

/** Va au groupe du Bilan dont le bouton commence par `groupe`. */
async function groupe(page: Page, nom: string): Promise<boolean> {
  const fait = await page.evaluate((n: string) => {
    const b = [...document.querySelectorAll('main [data-groupes] button')].find((x) => (x.textContent ?? '').trim().startsWith(n));
    (b as HTMLButtonElement | undefined)?.click();
    return !!b;
  }, nom);
  await new Promise((r) => setTimeout(r, 200));
  return fait;
}

describe.skipIf(!navigateur)('[niveau 1] #473 · point 9 — le Bilan en trois groupes, sur un téléphone (C9)', () => {
  let site: Site;
  beforeAll(async () => {
    site = await ouvrirLeSite();
  }, 120_000);
  afterAll(async () => {
    await site?.fermer();
  });

  for (const largeur of [320, 375]) {
    for (const nom of GROUPES) {
      it(`« ${nom} » à ${largeur} px : ni défilement en largeur, ni chevauchement, cibles de ${CIBLE} px, texte de ${TEXTE} px à ${CONTRASTE}:1`, async () => {
        const page = await ouvrirLExemple(site, largeur);
        try {
          await allerÀ(page, 'Bilan');
          expect(await groupe(page, nom), `pas de groupe « ${nom} »`).toBe(true);
          if (nom === 'Où j’en suis') expect(await cliquer(page, 'Détail ·'), 'aucun détail à déplier').toBe(true);
          const mise = await page.evaluate(mesurer);
          expect(mise.clientWidth).toBe(largeur);
          expect(mise.scrollWidth, `le groupe « ${nom} » défile en largeur`).toBeLessThanOrEqual(largeur);
          expect(mise.chevauchements, 'un libellé recouvre le montant de sa ligne').toEqual([]);
          const cibles = await page.evaluate(mesurerLesCibles, CIBLE, ÉCART_DESTRUCTIF);
          expect(cibles.tropPetites, `cibles sous ${CIBLE} px`).toEqual([]);
          const texte = await page.evaluate(mesurerLeTexte, TEXTE, CONTRASTE);
          expect(texte.tropPetits, `texte sous ${TEXTE} px`).toEqual([]);
          expect(texte.tropPâles, `contraste sous ${CONTRASTE}:1`).toEqual([]);
        } finally {
          await page.close();
        }
      }, 60_000);
    }
  }
});
