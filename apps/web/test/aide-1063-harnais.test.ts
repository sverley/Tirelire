// @vitest-environment jsdom
// Harnais d'audit de #1063, premier fichier, sans navigateur, hors registre : les points 5, 7, 8 et 10 (le point 6 est dans
// navigateur/aide-1063-harnais.test.ts ; le point 9, dans sans-budget-39-second-harnais.test.ts).
import { describe, expect, it } from 'vitest';
import { app, attendre, ouvrirLApplication, presser, projet, rendu, t, tous } from './ecran';

const carte = () => document.querySelector<HTMLElement>('main .card.accent')!;
const repere = () => carte().querySelector<HTMLButtonElement>('.aide-repere')!;
const boite = () => document.querySelector<HTMLDialogElement>('main dialog');
const ouvrir = () => presser(repere());
const fermerPar = async (voie: 'Fermer' | 'Échap' | 'dehors') => {
  if (voie === 'Fermer') await presser(boite()!.querySelector('button')!);
  else if (voie === 'dehors') await presser(boite()!);
  else {
    boite()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await rendu();
  }
};

/** Point 10 : ni `title`, ni repli sans ligne de liste, champ ni bouton. */
function tientLaRegle(e: Element): void {
  expect(e.querySelectorAll('[title]')).toHaveLength(0);
  expect([...e.querySelectorAll('details')].filter((d) => !d.querySelector('li, .row, .ligne, input, select, textarea, button'))).toEqual([]);
}

describe('#1063 « Bienvenue dans Tirelire »', () => {
  it('[niveau 3] point 7 : le titre et son repère, quatre boutons, aucun paragraphe', async () => {
    await ouvrirLApplication();
    expect(t(carte().querySelector('h2'))).toBe('Bienvenue dans Tirelire');
    expect([repere().textContent, repere().getAttribute('aria-label'), repere().getAttribute('aria-haspopup')]).toEqual(['?', 'Aide : Par où commencer', 'dialog']);
    expect(tous('button', carte()).map(t)).toEqual(['?', 'Construire mon budget', 'Charger l\'exemple', 'Importer un relevé', 'Importer une sauvegarde']);
    expect(tous('button.primary', carte()).map(t)).toEqual(['Construire mon budget']);
    expect(t(carte())).toBe('Bienvenue dans Tirelire ? Construire mon budget Charger l\'exemple Importer un relevé Importer une sauvegarde');
    expect(carte().querySelector('p')).toBeNull();
    expect(boite()).toBeNull();
    tientLaRegle(carte());
  });

  it.each([
    ['Construire mon budget', 'wizard'],
    ['Charger l\'exemple', 'plan'],
    ['Importer un relevé', 'import'],
    ['Importer une sauvegarde', 'settings'],
  ])('[niveau 2] point 7 : « %s » fait son geste, sans ouvrir l’aide', async (libelle, vue) => {
    await ouvrirLApplication();
    const comptes = projet().accounts.length;
    await presser(tous('.actions button', carte()).find((b) => t(b) === libelle)!);
    // L'exemple s'enregistre après le geste : on l'attend, avant que le test suivant n'ouvre sa page.
    if (libelle === 'Charger l\'exemple') await attendre(() => projet().accounts.length > comptes, 'l’exemple');
    expect(app.view).toBe(vue);
    expect(projet().accounts.length > comptes).toBe(libelle === 'Charger l\'exemple');
    expect(document.querySelector('dialog')).toBeNull();
  });

  it('[niveau 3] point 8 : l’aide « Par où commencer », dans l’ordre, puis « Pour aller plus loin »', async () => {
    await ouvrirLApplication();
    await ouvrir();
    const d = boite()!;
    expect(t(document.getElementById(d.getAttribute('aria-labelledby')!))).toBe('Par où commencer');
    const corps = d.querySelector('.aide-corps')!;
    expect([...corps.children].map(t)).toEqual([
      'Une tirelire est une somme réservée à un usage précis, avec son propre solde : les vacances, la taxe foncière, les courses.',
      'Construire mon budget : répondez à quelques questions, et Tirelire construit votre budget : ce qui rentre, ce qui part, et ce qu\'il faut mettre de côté pour les dépenses qui ne tombent pas tous les mois.',
      'Charger l\'exemple : un budget inventé, pour voir le plan tout de suite.',
      'Importer un relevé : pour seulement suivre vos dépenses. Vos relevés se classent par catégorie ; ni budget ni tirelire n\'est nécessaire.',
      'Importer une sauvegarde : pour reprendre une copie que vous avez enregistrée depuis Tirelire.',
      'Pour aller plus loin',
      'Un budget et des relevés vont ensemble : une fois vos virements permanents en place, Tirelire vérifie sur vos relevés qu\'ils ont eu lieu.',
    ]);
    expect(tous('button, a, input, select, textarea', d).map(t)).toEqual(['Fermer']);
    tientLaRegle(d);
  });

  it('[niveau 2] point 5 : un bouton qui annonce une boîte de dialogue modale ; le clavier sur « Fermer », la tabulation reste ; chaque voie referme et revient au repère', async () => {
    await ouvrirLApplication();
    // Un bouton natif : le navigateur en fait le même geste au toucher, au clic, à Entrée et à Espace.
    expect([repere().tagName, repere().type]).toEqual(['BUTTON', 'button']);
    expect(t(document.body)).not.toContain('Une tirelire est une somme réservée');
    // jsdom n'a pas `showModal` : on constate que la boîte s'ouvre par lui, donc modale, le reste de la page hors d'atteinte.
    const modales: Element[] = [];
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      modales.push(this);
      this.setAttribute('open', '');
    };
    for (const voie of ['Fermer', 'Échap', 'dehors'] as const) {
      await ouvrir();
      expect(modales.at(-1)).toBe(boite());
      const b = boite()!.querySelector('button')!;
      expect(document.activeElement).toBe(b);
      for (const shiftKey of [false, true]) {
        const e = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true });
        b.dispatchEvent(e);
        expect([e.defaultPrevented, document.activeElement === b]).toEqual([true, true]);
      }
      await fermerPar(voie);
      expect(boite()).toBeNull();
      expect(t(document.body)).not.toContain('Une tirelire est une somme réservée');
      expect(document.activeElement).toBe(repere());
    }
  });

  it('[niveau 2] point 5 : l’aide se referme quand l’écran change et quand l’application se verrouille', async () => {
    await ouvrirLApplication();
    await ouvrir();
    app.go('settings');
    await rendu();
    expect(document.querySelector('.aide-panneau')).toBeNull();
    app.back();
    await rendu();
    expect(boite()).toBeNull();
    await ouvrir();
    app.verrouiller({ quoi: 'demande' });
    await rendu();
    expect(app.verrouillee).toBe(true);
    expect(document.querySelector('.aide-panneau')).toBeNull();
  });
});
