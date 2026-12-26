// @vitest-environment jsdom
/**
 * Tests du codeur de #895 : un seul bouton, en en-tête, choisit le bilan, et la page charge ce bilan. L'application
 * montée sans navigateur, sur des données inventées (D84). La mise en page (point 12) :
 * `navigateur/un-seul-bouton-895.test.ts`.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createReportTemplate, type Ledger } from '@tirelire/core';
import { allerA, app, choisirLecture, lectureAffichee, lecturesDuBilan, ouvrirLApplication, ouvrirLaListeDesBilans, presser, rendu, rouvrirLApplication, t, tous } from './ecran';
import { JOUR, tousLesBlocs } from './rapport-629-donnees';

window.scrollTo = (() => {}) as typeof window.scrollTo;
window.scrollBy = (() => {}) as typeof window.scrollBy;

const bouton = () => tous('main [data-bilan-affiche]')[0]!;
const affiche = () => t(bouton().firstElementChild);
const h1 = () => tous('main h1').map(t);
const annonces = () => tous('main [role="status"]').map(t).join(' ');
const contenu = () => JSON.stringify(app.store.load());
const patron = async (id: string) => {
  await ouvrirLaListeDesBilans();
  await presser(tous(`main [data-patron="${id}"]`)[0]!);
};
const geste = (texte: string, dans: ParentNode = document) => tous<HTMLButtonElement>('button', dans).find((b) => t(b) === texte)!;
/** Un patron personnel inventé, écrit au fichier. */
function aMoi(): string {
  const r = createReportTemplate(app.ledger, { composition: { description: '', blocks: [{ block: 'missingFlows' }] } }, { name: 'Le mien', scope: {} }, () => 'le-mien');
  if (!r.ok) throw new Error(r.message);
  app.upsert('reportTemplates', r.template);
  return r.template.id;
}
async function poser(l: Ledger) {
  await app.replaceWith(l);
  app.asOf = JOUR;
  await rendu();
}

beforeEach(async () => {
  localStorage.clear();
  await ouvrirLApplication();
});

describe('[niveau 4] #895 · choisir', () => {
  it('[niveau 4] points 1 et 2 · un seul bouton, et la liste dans son ordre, « À ajuster » avec son nombre, « Nouveau patron vide » au bas', async () => {
    await poser(tousLesBlocs());
    await allerA('Bilan');
    expect(tous('main [data-bilan-affiche]')).toHaveLength(1);
    expect(affiche()).toBe('Rapport général');
    expect(h1()).toHaveLength(1);
    expect((await lecturesDuBilan())[1]).toMatch(/^À ajuster · \d+$/);
    await ouvrirLaListeDesBilans();
    expect(tous('main #liste-des-bilans .eyebrow').map(t)).toEqual(['Patrons de l’application', 'En détail']);
    expect(tous('main [data-lecture] .phrase').map(t).every((x) => x.length > 20)).toBe(true);
    expect(t(tous('main #liste-des-bilans button').at(-1))).toBe('Nouveau patron vide');
    expect(t(tous('main #liste-des-bilans [aria-current="true"]')[0])).toContain('✓ affiché');
  });

  it('[niveau 4] points 3 et 4 · choisir affiche, renomme le bouton, s’annonce, sans changer la date ni écrire, sans étape au retour', async () => {
    await poser(tousLesBlocs());
    await allerA('Bilan');
    const avant = contenu();
    for (const titre of ['Où j’en suis', 'À ajuster', 'Ce qui a été dépensé']) {
      await choisirLecture(titre);
      expect([affiche(), ...h1()]).toEqual([titre, titre]);
      expect(tous('main #liste-des-bilans')).toEqual([]);
      expect(annonces()).toContain(`Bilan affiché : ${titre}.`);
      expect(bouton().getAttribute('aria-label')).toBe(`Bilan affiché : ${titre}. Choisir un autre bilan`);
      expect(app.history).toEqual([]);
    }
    await patron('general');
    expect(affiche()).toBe('Rapport général');
    expect(app.view).toBe('report');
    expect(app.history).toEqual([]);
    expect(app.asOf).toBe(JOUR);
    expect(contenu()).toBe(avant);
  });

  it('[niveau 4] point 3 · un patron qui demande ce qu’il doit lire ouvre son panneau ; « Annuler » rend le bilan d’avant', async () => {
    await poser(tousLesBlocs());
    await allerA('Bilan');
    await choisirLecture('Où j’en suis');
    await patron('rental');
    expect(h1()).toEqual(['Nouveau rapport : Gestion immobilière']);
    expect(tous('main [data-bilan-affiche]')).toHaveLength(1);
    await presser(geste('Annuler'));
    expect(lectureAffichee()).toBe('Où j’en suis');
  });
});

describe('[niveau 4] #895 · ouvrir', () => {
  it('[niveau 4] points 5 et 6 · général, puis le dernier choisi, même rouvert ; le désigné passe avant ; rien au fichier', async () => {
    await poser(tousLesBlocs());
    await allerA('Bilan');
    expect(affiche()).toBe('Rapport général');
    await choisirLecture('Ce qui a été dépensé');
    await rouvrirLApplication();
    await allerA('Bilan');
    expect(affiche()).toBe('Ce qui a été dépensé');

    await presser(tous('main [data-ouvrir-d-office]')[0]!);
    expect(t(tous('main [data-ouvrir-d-office]')[0])).toBe('✓ Le Bilan s’ouvre sur « Ce qui a été dépensé »');
    await choisirLecture('À ajuster');
    await allerA('Plan');
    await allerA('Bilan');
    expect(affiche()).toBe('Ce qui a été dépensé');
    await presser(tous('main [data-ouvrir-d-office]')[0]!);
    await allerA('Plan');
    await allerA('Bilan');
    expect(affiche()).toBe('À ajuster');
    expect(new TextDecoder('latin1').decode(app.store.export())).not.toContain('lecture:');
  });

  it('[niveau 4] point 5 · ce qu’un appareil a retenu avant vaut encore ; un bilan inconnu rend le Rapport général', async () => {
    await poser(tousLesBlocs());
    localStorage.setItem('tirelire.dernierPatron', aMoi());
    localStorage.setItem('tirelire.patronDOuverture', 'disparu');
    await allerA('Bilan');
    expect(affiche()).toBe('Le mien');
    await allerA('Plan');
    localStorage.setItem('tirelire.dernierPatron', 'lecture:inconnue');
    await allerA('Bilan');
    expect(affiche()).toBe('Rapport général');
  });

  it('[niveau 4] point 5 · un patron enregistré devient le dernier choisi', async () => {
    await poser(tousLesBlocs());
    await allerA('Bilan');
    await presser(geste('Modifier ce patron'));
    await presser(geste('Enregistrer'));
    const cree = app.store.load().reportTemplates[0]!;
    await allerA('Plan');
    await allerA('Bilan');
    expect(app.rapport.patron).toBe(cree.id);
  });

  it('[niveau 4] point 7 · sur une base vide, chaque bilan dit ce qui le remplira et offre de construire et d’importer', async () => {
    await allerA('Bilan');
    for (const titre of ['Où j’en suis', 'À ajuster', 'Ce qui a été dépensé']) {
      await choisirLecture(titre);
      expect(t(document.querySelector('main')), titre).toContain('Le Bilan lira votre budget');
      expect(tous('main .card.accent button').map(t), titre).toEqual(['Construire mon budget', 'Importer un relevé']);
    }
  });
});

describe('[niveau 4] #895 · agir', () => {
  it('[niveau 4] points 9 et 10 · un geste d’un bloc ne fait rien retenir ; un autre patron choisi après lui, le retour rend encore le rapport et le bloc quittés', async () => {
    await poser(tousLesBlocs());
    await allerA('Bilan');
    const bloc = () => tous('main [data-bloc="categorySpending"]')[0]!;
    await presser(geste('Ouvrir « Ce qui a été dépensé »', bloc()));
    expect(affiche()).toBe('Ce qui a été dépensé');
    expect(localStorage.getItem('tirelire.dernierPatron')).toBeNull();
    await patron(aMoi());
    expect(app.view).toBe('report');
    expect(affiche()).toBe('Le mien');
    app.retourner();
    await rendu();
    expect(affiche()).toBe('Rapport général');
    expect((document.activeElement as HTMLElement).dataset['bloc']).toBe('categorySpending');
  });

  it('[niveau 4] point 11 · les gestes du patron sont au bas de la page ; supprimer montre la lecture désignée', async () => {
    await poser(tousLesBlocs());
    await allerA('Bilan');
    const gestes = () => tous('main [data-gestes-patron]')[0]!;
    expect(tous('main .bloc').at(-1)!.compareDocumentPosition(gestes()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await presser(geste('Modifier ce patron'));
    await presser(geste('Enregistrer'));
    await choisirLecture('Où j’en suis');
    await presser(tous('main [data-ouvrir-d-office]')[0]!);
    await patron(app.store.load().reportTemplates[0]!.id);
    await presser(geste('Supprimer'));
    expect(lectureAffichee()).toBe('Où j’en suis');
  });
});
