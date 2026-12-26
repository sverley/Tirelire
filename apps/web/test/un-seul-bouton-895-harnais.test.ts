// @vitest-environment jsdom
/**
 * Harnais d'audit de #895 : un seul bouton, en en-tête, choisit le bilan, et la page charge ce bilan. Tests du codeur
 * retenus et complétés par l'auditeur ; l'application montée sans navigateur, sur des données inventées (D84). La mise
 * en page (point 12) : `navigateur/un-seul-bouton-895-harnais.test.ts`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { REPORT_PATTERNS, createReportTemplate, exampleLedger, type Ledger } from '@tirelire/core';
import { allerA, app, choisirLecture, lectureAffichee, lecturesDuBilan, ouvrirLApplication, ouvrirLaListeDesBilans, presser, rendu, rouvrirLApplication, t, tous } from './ecran';
import { JOUR, tousLesBlocs } from './rapport-629-donnees';

window.scrollTo = (() => {}) as typeof window.scrollTo;
window.scrollBy = (() => {}) as typeof window.scrollBy;

const bouton = () => tous('main [data-bilan-affiche]')[0]!;
const affiche = () => t(bouton().firstElementChild);
const h1 = () => tous('main h1').map(t);
const annonces = () => tous('main [role="status"]').map(t).join(' ');
const contenu = () => JSON.stringify(app.store.load());
const LECTURES = ['Où j’en suis', 'À ajuster', 'Ce qui a été dépensé'];
/** Le premier élément de l'écran, sous les signaux de l'application, qui sont à elle et non au Bilan. */
const premier = () => [...document.querySelector('main')!.querySelectorAll('button, a, h1, h2, p')].find((e) => !e.closest('.signal'));
const dernier = () => [...document.querySelector('main')!.querySelectorAll('button, h1, h2')].at(-1);
const touche = async (key: string) => {
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  await rendu();
};
const focus = () => document.activeElement as HTMLElement;
const garde = () => localStorage.getItem('tirelire.dernierPatron');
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

describe('[niveau 2] #895 · choisir', () => {
  it('points 1 et 2 · un seul bouton, et la liste dans son ordre, « À ajuster » avec son nombre, « Nouveau patron vide » au bas', async () => {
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
    for (const p of REPORT_PATTERNS) {
      const ligne = tous(`main [data-patron="${p.id}"]`)[0]!;
      expect(t(ligne.querySelector('.nom')), p.id).toContain(p.name);
      expect(t(ligne.querySelector('.phrase')), p.id).toBe(t({ textContent: p.description } as Element));
    }
  });

  it('point 2 · les patrons de l’utilisateur d’abord, sous « Vos patrons »', async () => {
    await poser(tousLesBlocs());
    const id = aMoi();
    await allerA('Bilan');
    await ouvrirLaListeDesBilans();
    expect(tous('main #liste-des-bilans .eyebrow').map(t)).toEqual(['Vos patrons', 'Patrons de l’application', 'En détail']);
    expect(tous('main #liste-des-bilans [data-patron]')[0]!.dataset['patron']).toBe(id);
  });

  it('points 1 et 4 · pour tout bilan, base vide et panneau compris : le bouton d’abord, seul, et un seul titre de niveau 1', async () => {
    for (const l of [undefined, tousLesBlocs()]) {
      await ouvrirLApplication();
      if (l) await poser(l);
      await allerA('Bilan');
      const verifier = (ou: string) => {
        expect(tous('main [data-bilan-affiche]'), ou).toHaveLength(1);
        expect(premier(), ou).toBe(bouton());
        expect(h1(), ou).toHaveLength(1);
        expect(tous('main [data-groupes], main [data-entree-rapport]'), ou).toEqual([]);
      };
      verifier('à l’ouverture');
      for (const titre of LECTURES) {
        await choisirLecture(titre);
        verifier(titre);
      }
      for (const id of REPORT_PATTERNS.map((p) => p.id)) {
        await patron(id);
        verifier(id);
      }
    }
  });

  it('[niveau 3] point 4 · au clavier, toutes les lignes, lectures et « Nouveau patron vide » comprises ; Échap rend le bouton', async () => {
    await poser(tousLesBlocs());
    await allerA('Bilan');
    await ouvrirLaListeDesBilans();
    expect(focus().dataset['patron']).toBe('general');
    await touche('End');
    expect(t(focus())).toBe('Nouveau patron vide');
    await touche('ArrowUp');
    expect(focus().dataset['lecture']).toBe('depense');
    await touche('Home');
    expect(focus().dataset['patron']).toBe('general');
    for (let i = 0; i < REPORT_PATTERNS.length; i++) await touche('ArrowDown');
    expect(focus().dataset['lecture']).toBe('situation');
    await touche('Escape');
    expect(tous('main #liste-des-bilans')).toEqual([]);
    expect(focus()).toBe(bouton());
    expect(bouton().getAttribute('aria-expanded')).toBe('false');
  });

  it('[niveau 1] points 3 et 4, I10 · choisir affiche depuis le haut, renomme le bouton, s’annonce, sans changer la date ni écrire, sans étape au retour', async () => {
    await poser(tousLesBlocs());
    await allerA('Bilan');
    const avant = contenu();
    const haut = vi.spyOn(window, 'scrollTo');
    for (const titre of ['Où j’en suis', 'À ajuster', 'Ce qui a été dépensé']) {
      haut.mockClear();
      await choisirLecture(titre);
      expect(haut).toHaveBeenCalledWith(0, 0);
      expect([affiche(), ...h1()]).toEqual([titre, titre]);
      expect(tous('main #liste-des-bilans')).toEqual([]);
      expect(annonces()).toContain(`Bilan affiché : ${titre}.`);
      expect(bouton().getAttribute('aria-label')).toBe(`Bilan affiché : ${titre}. Choisir un autre bilan`);
      expect(app.history).toEqual([]);
    }
    haut.mockClear();
    await patron('general');
    expect(haut).toHaveBeenCalledWith(0, 0);
    haut.mockRestore();
    expect(affiche()).toBe('Rapport général');
    expect(annonces()).toContain('Patron affiché : Rapport général.');
    expect(app.view).toBe('report');
    expect(app.history).toEqual([]);
    expect(app.asOf).toBe(JOUR);
    expect(contenu()).toBe(avant);
  });

  it('point 3 · un patron qui demande ce qu’il doit lire ouvre son panneau ; « Annuler » rend le bilan d’avant', async () => {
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

describe('[niveau 2] #895 · ouvrir', () => {
  it('[niveau 1] points 5 et 6, I4 · général sans rien choisir, puis le dernier choisi, même rouvert ; le désigné passe avant ; rien au fichier', async () => {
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

  it('point 5 · chacune des trois lectures peut être le dernier choisi, ou être désignée', async () => {
    await poser(tousLesBlocs());
    for (const titre of LECTURES) {
      await allerA('Bilan');
      await choisirLecture(titre);
      await allerA('Plan');
      await allerA('Bilan');
      expect(affiche(), titre).toBe(titre);
      await presser(tous('main [data-ouvrir-d-office]')[0]!);
      await patron('general');
      await allerA('Plan');
      await allerA('Bilan');
      expect(affiche(), titre).toBe(titre);
      await presser(tous('main [data-ouvrir-d-office]')[0]!);
    }
  });

  it('point 6 · chaque jeu a son bilan choisi et son bilan désigné', async () => {
    await poser(tousLesBlocs());
    localStorage.setItem('tirelire.dernierPatron', 'lecture:depense');
    localStorage.setItem('tirelire/jeu/autre/dernierPatron', 'lecture:ajuster');
    const premierJeu = app.jeu;
    app.jeu = 'autre';
    await allerA('Bilan');
    expect(affiche()).toBe('À ajuster');
    localStorage.setItem('tirelire/jeu/autre/patronDOuverture', 'lecture:situation');
    await allerA('Plan');
    await allerA('Bilan');
    expect(affiche()).toBe('Où j’en suis');
    app.jeu = premierJeu;
    await allerA('Plan');
    await allerA('Bilan');
    expect(affiche()).toBe('Ce qui a été dépensé');
  });

  it('point 5 · ce qu’un appareil a retenu avant vaut encore ; un bilan inconnu rend le Rapport général', async () => {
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

  it('point 5 · un patron créé, dupliqué ou enregistré devient le dernier choisi', async () => {
    await poser(tousLesBlocs());
    await allerA('Bilan');
    await presser(geste('Modifier ce patron'));
    await presser(geste('Enregistrer'));
    const cree = app.store.load().reportTemplates[0]!;
    expect(garde()).toBe(cree.id);
    await choisirLecture('À ajuster');
    await patron('general');
    await presser(geste('Modifier ce patron'));
    await presser(geste('Annuler'));
    expect(garde()).toBe('general');
    await patron(cree.id);
    await presser(geste('Dupliquer'));
    const copie = app.store.load().reportTemplates.find((x) => x.id !== cree.id)!;
    expect(garde()).toBe(copie.id);
    await choisirLecture('À ajuster');
    await ouvrirLaListeDesBilans();
    await presser(tous('main [data-patron-vide]')[0]!);
    await presser(geste('Annuler'));
    expect(affiche()).toBe('À ajuster');
    expect(garde()).toBe('lecture:ajuster');
    await allerA('Plan');
    await allerA('Bilan');
    expect(affiche()).toBe('À ajuster');
  });

  it('[niveau 1] point 7, I3, I5 · sur une base vide, chaque bilan dit ce qui le remplira et offre de construire et d’importer', async () => {
    await allerA('Bilan');
    for (const titre of ['Où j’en suis', 'À ajuster', 'Ce qui a été dépensé']) {
      await choisirLecture(titre);
      expect(t(document.querySelector('main')), titre).toContain('Le Bilan lira votre budget');
      // Offerts ensemble, sur la même rangée ; leur relief sur les lectures est celui de #39, point 3.
      expect(tous('main .card.accent .actions button').map(t), titre).toEqual(['Construire mon budget', 'Importer un relevé']);
    }
    await patron('general');
    expect(tous('main [data-amorce] button.primary').map(t)).toEqual(['Construire mon budget', 'Importer un relevé']);
  });
});

describe('[niveau 2] #895 · agir', () => {
  it('points 9 et 10 · un geste d’un bloc ne fait rien retenir ; un autre patron choisi après lui, le retour rend encore le rapport et le bloc quittés', async () => {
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

  it('point 11 · les gestes du patron sont au bas de la page ; supprimer montre la lecture désignée', async () => {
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

  it('point 11 · chaque lecture, base vide comprise, a au bas le geste qui la désigne, le dit et le retire', async () => {
    for (const l of [undefined, exampleLedger()]) {
      await ouvrirLApplication();
      if (l) await poser(l);
      await allerA('Bilan');
      for (const titre of LECTURES) {
        await choisirLecture(titre);
        const d = () => tous('main [data-ouvrir-d-office]')[0]!;
        expect(dernier(), titre).toBe(d());
        expect(t(d())).toBe(`Ouvrir le Bilan sur « ${titre} »`);
        await presser(d());
        expect([t(d()), d().getAttribute('aria-pressed')]).toEqual([`✓ Le Bilan s’ouvre sur « ${titre} »`, 'true']);
        await presser(d());
        expect([t(d()), d().getAttribute('aria-pressed')]).toEqual([`Ouvrir le Bilan sur « ${titre} »`, 'false']);
      }
    }
  });

  it('point 8 · la période choisie n’est pas retenue d’une visite à l’autre', async () => {
    await poser(tousLesBlocs());
    await allerA('Bilan');
    await choisirLecture('Ce qui a été dépensé');
    const periode = () => tous<HTMLButtonElement>('main [aria-pressed="true"]').map(t).filter((x) => /période|historique/.test(x));
    const dOffice = periode();
    await presser(geste('12 périodes'));
    expect(periode()).toEqual(['12 périodes']);
    await allerA('Plan');
    await allerA('Bilan');
    expect(affiche()).toBe('Ce qui a été dépensé');
    expect(periode()).toEqual(dOffice);
  });

  it('point 3 · depuis un Plan qui a mené au Bilan, choisir n’ajoute pas d’étape : le retour mène au Plan', async () => {
    await poser(tousLesBlocs());
    await allerA('Plan');
    app.go('review');
    await rendu();
    await patron('general');
    await choisirLecture('Où j’en suis');
    expect(app.history).toEqual(['plan']);
    app.retourner();
    await rendu();
    expect(app.view).toBe('plan');
  });
});
