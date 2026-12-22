/**
 * Garde de mise en page mobile.
 *
 * Le défaut corrigé le 8 septembre 2026 : `.num` interdisait le retour à la ligne, si bien que la
 * ligne « retenu … · croisière … · demandé … » d'une tirelire formait une boîte insécable plus
 * large que l'écran. Le document débordait (scrollWidth 462 pour un clientWidth de 375), la barre
 * d'onglets prenait cette largeur et son cinquième onglet sortait de l'écran.
 *
 * Ce test charge l'exemple dans un vrai navigateur et vérifie, à 320 et 375 px, que le document ne
 * défile pas latéralement et qu'aucun libellé ne recouvre le montant de sa ligne.
 *
 * Il lui faut un Chrome ou un Chromium déjà installé : `TIRELIRE_NAV` (ou `CHROME_BIN`,
 * `CHROME_PATH`, `PUPPETEER_EXECUTABLE_PATH`), sinon les emplacements habituels. Sans navigateur il
 * s'abstient, sauf si `TIRELIRE_STRICT` est posé — ce que fait l'intégration continue, pour
 * qu'une garde muette ne passe pas pour une garde verte.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { navigateur, ouvrirLExemple, ouvrirLeSite, type Site } from '../harnais.js';
import { mesurer } from './mesures.js';

/** Ce que les mesures doivent dire d'un écran qui tient dans la largeur qu'on lui donne. */
function vérifier(r: ReturnType<typeof mesurer>, largeur: number) {
  expect(r.clientWidth).toBe(largeur);
  expect(r.scrollWidth, `défilement horizontal à ${largeur} px`).toBeLessThanOrEqual(r.clientWidth);
  expect(r.chevauchements, 'un libellé recouvre le montant de sa ligne').toEqual([]);
  expect(r.ongletsHorsÉcran, 'un onglet de la barre du bas sort de la fenêtre').toEqual([]);
}

/**
 * Témoin rouge du harnais C9 (docs/gardes.md) : les mêmes assertions, rejouées sur la mesure
 * d'une page volontairement cassée — celle du 8 septembre 2026, relevée telle quelle. Il doit
 * échouer ; `it.fails` tient l'échec attendu (#66). Il se joue sans navigateur : c'est la règle
 * qu'on garde ici, pas une seconde mesure de l'application.
 */
// Niveau 1 (D83) : le besoin est C9, nommé au registre, qui cite tout ce fichier (D54) ; un écran
// qui déborde ne perd aucune donnée.
describe('[niveau 1] C9 · harnais du registre : l’écran Plan ne déborde pas à 320 et 375 px (D54)', () => {
  it.fails('témoin rouge · une page dont une ligne insécable déborde de l’écran', () => {
    vérifier(
      {
        clientWidth: 375,
        scrollWidth: 462,
        chevauchements: ['« retenu 900,00 · croisière 100,00 · dem » 402 > 300'],
        ongletsHorsÉcran: ['Plus'],
      },
      375,
    );
  });

  describe.skipIf(!navigateur)('mise en page mobile de l’écran Plan', () => {
    let site: Site;

    beforeAll(async () => {
      site = await ouvrirLeSite();
    }, 120_000);

    afterAll(async () => {
      await site?.fermer();
    });

    for (const largeur of [320, 375]) {
      it(`ne déborde pas et ne se chevauche pas à ${largeur} px`, async () => {
        const page = await ouvrirLExemple(site, largeur);
        const r = await page.evaluate(mesurer);
        await page.close();

        vérifier(r, largeur);
      });
    }
  });
});
