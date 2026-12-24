/**
 * Ce que la relecture d'un écran ne dit pas et qu'une mesure dit : la taille de ce qu'on vise du
 * pouce, la lisibilité d'un texte gris au soleil, et ce qu'une barre fixe recouvre.
 *
 * Ces quatre gardes viennent de l'audit du 8 septembre 2026. Elles encodent des seuils, pas des
 * opinions : 44 px de cible (Material en demande 48, Apple 44 ; on prend le moins-disant pour ne
 * pas gonfler des listes denses), 12 px de texte, 4,5:1 de contraste — le seuil AA de WCAG 2.1
 * pour du texte courant — et l'impossibilité pour un champ qu'on vient d'atteindre de se retrouver
 * sous la barre d'onglets.
 *
 * Ce qu'elles ne mesurent pas, faute de pouvoir le faire dans un navigateur de bureau : les marges
 * du bord à bord Android, le vrai clavier logiciel, le rendu des polices système. Cela reste à
 * vérifier sur l'appareil.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'puppeteer-core';
import { allerÀ, cliquer, navigateur, ouvrirLExemple, ouvrirLeSite, type Site } from '../harnais.js';
import { mesurerLeTexte, mesurerLesCibles } from './mesures.js';

/** Le plus petit côté acceptable pour une cible tactile, en pixels CSS. */
const CIBLE = 44;
/** La plus petite taille de texte lisible sur un téléphone. */
const TEXTE = 12;
/** Contraste minimum d'un texte courant sur son fond (WCAG 2.1 AA). */
const CONTRASTE = 4.5;
/** Un bouton destructif ne doit pas être collé à son voisin : on veut de quoi ne pas se tromper. */
const ÉCART_DESTRUCTIF = 12;

// ---------------------------------------------------------------------------
// Mesures, exécutées dans la page
// ---------------------------------------------------------------------------

/**
 * Un champ atteint reste-t-il visible ? On le met au point, on l'amène à l'écran comme le
 * navigateur le fait, et on regarde ce qui occupe son centre : si c'est la barre d'onglets, le
 * champ est dessous.
 */
function mesurerLOcclusion() {
  const champs = [...document.querySelectorAll('form.edit input, form.edit select')].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }) as HTMLElement[];
  const masqués: string[] = [];
  for (const champ of champs) {
    champ.focus();
    champ.scrollIntoView({ block: 'nearest' });
    const r = champ.getBoundingClientRect();
    const dessus = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (dessus && dessus !== champ && !champ.contains(dessus)) {
      const par = (dessus.closest('.tabbar') && 'la barre d’onglets') || (dessus.closest('.topbar') && 'la barre du haut') || dessus.tagName.toLowerCase();
      const étiquette = (champ.closest('label')?.textContent ?? champ.getAttribute('aria-label') ?? '?').trim().slice(0, 30);
      masqués.push(`« ${étiquette} » recouvert par ${par}`);
    }
  }
  return { champs: champs.length, masqués: [...new Set(masqués)] };
}

// ---------------------------------------------------------------------------
// Ce que les mesures doivent dire, et le témoin rouge qui le garde
// ---------------------------------------------------------------------------

function vérifierLesCibles(r: { tropPetites: string[]; collés: string[] }, écran: string) {
  expect(r.tropPetites, `cibles sous ${CIBLE} px sur l'écran ${écran}`).toEqual([]);
  expect(r.collés, `bouton destructif à moins de ${ÉCART_DESTRUCTIF} px de son voisin`).toEqual([]);
}

function vérifierLeTexte(r: { tropPetits: string[]; tropPâles: string[] }, écran: string) {
  expect(r.tropPetits, `texte sous ${TEXTE} px sur l'écran ${écran}`).toEqual([]);
  expect(r.tropPâles, `contraste sous ${CONTRASTE}:1 sur l'écran ${écran}`).toEqual([]);
}

/**
 * Témoin rouge du harnais C9 (docs/gardes.md) : les mêmes assertions, rejouées sur la mesure d'un
 * écran volontairement cassé — cibles de 20 px, destructif collé à son voisin, texte de 9 px en
 * gris pâle. Il doit échouer ; `it.fails` tient l'échec attendu (#66). Il se joue sans navigateur :
 * ce sont les seuils qu'on garde ici, pas une seconde mesure de l'application.
 */
// Niveau 1 (D83) : le besoin est C9, nommé au registre, qui cite tout ce fichier (D55) ; aucun de
// ces seuils ne perd de donnée.
describe('[niveau 1] C9 · harnais du registre : cibles, texte et contraste mesurés (D55)', () => {
  it.fails('témoin rouge · un écran aux cibles de 20 px et au texte gris pâle', () => {
    vérifierLesCibles({ tropPetites: ['Modifier — 20×20'], collés: ['Supprimer à 2 px de Modifier'] }, 'inventé');
    vérifierLeTexte({ tropPetits: ['« Solde à régler » à 9 px'], tropPâles: ['« Solde à régler » 2.10:1 (rgb(180, 180, 180) sur fond)'] }, 'inventé');
  });

  describe.skipIf(!navigateur)('ergonomie au doigt', () => {
    let site: Site;

    beforeAll(async () => {
      site = await ouvrirLeSite();
    }, 120_000);

    afterAll(async () => {
      await site?.fermer();
    });

    /** Les écrans où l'on passe du temps, et où l'on agit ligne par ligne. */
    const ÉCRANS: Array<{ nom: string; onglet: string; suite?: (page: Page) => Promise<void> }> = [
      { nom: 'Plan', onglet: 'Plan' },
      { nom: 'Opérations', onglet: 'Opérations' },
      { nom: 'Bilan', onglet: 'Bilan' },
      {
        nom: 'Tirelires',
        onglet: 'Plus',
        suite: async (page) => {
          await cliquer(page, 'Tirelires');
        },
      },
      {
        nom: 'Copilote',
        onglet: 'Plus',
        // Renseigné, puis accepté : l'écran montre alors tous ses gestes (#614).
        suite: async (page) => {
          await cliquer(page, 'Copilote');
          await page.type('main input', 'https://service.exemple.fr/v1');
          await cliquer(page, 'Enregistrer');
          await page.waitForFunction(() => document.body.textContent!.includes('Avant de l’utiliser') || document.body.textContent!.includes("Avant de l'utiliser"));
          await cliquer(page, 'Accepter d');
          await page.waitForFunction(() => document.body.textContent!.includes('Essayer le copilote'));
        },
      },
      {
        nom: 'Conversation',
        onglet: 'Plus',
        // Vide, avec un copilote prêt (#616) : le champ, les exemples, et ce qui rejoint le réglage.
        suite: async (page) => {
          await cliquer(page, 'Copilote');
          await page.type('main input', 'https://service.exemple.fr/v1');
          await cliquer(page, 'Enregistrer');
          await page.waitForFunction(() => document.body.textContent!.includes('Accepter d'));
          await cliquer(page, 'Accepter d');
          await page.waitForSelector('.ouvrir-copilote');
          await page.click('.ouvrir-copilote');
          await page.waitForSelector('main textarea');
        },
      },
    ];

    for (const écran of ÉCRANS) {
      it(`${écran.nom} : rien de plus petit que ${CIBLE} px sous le doigt`, async () => {
        const page = await ouvrirLExemple(site);
        await allerÀ(page, écran.onglet);
        await écran.suite?.(page);
        const r = await page.evaluate(mesurerLesCibles, CIBLE, ÉCART_DESTRUCTIF);
        await page.close();

        vérifierLesCibles(r, écran.nom);
      }, 60_000);

      it(`${écran.nom} : rien sous ${TEXTE} px ni sous ${CONTRASTE}:1`, async () => {
        const page = await ouvrirLExemple(site);
        await allerÀ(page, écran.onglet);
        await écran.suite?.(page);
        const r = await page.evaluate(mesurerLeTexte, TEXTE, CONTRASTE);
        await page.close();

        vérifierLeTexte(r, écran.nom);
      }, 60_000);
    }

    it('un champ atteint ne passe pas sous la barre d’onglets, clavier ouvert', async () => {
      // 375 × 380 : ce qui reste d'un écran de téléphone quand le clavier logiciel occupe le bas.
      const page = await ouvrirLExemple(site, 375, 380);
      await allerÀ(page, 'Plus');
      await cliquer(page, 'Tirelires');
      await cliquer(page, 'Ajouter une tirelire');
      const r = await page.evaluate(mesurerLOcclusion);
      await page.close();

      expect(r.champs, 'aucun champ trouvé : le formulaire ne s’est pas ouvert').toBeGreaterThan(0);
      expect(r.masqués, 'un champ mis au point reste sous une barre fixe').toEqual([]);
    }, 60_000);
  });
});
