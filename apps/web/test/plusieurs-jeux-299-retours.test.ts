// @vitest-environment jsdom
/**
 * Plusieurs jeux de données (#299), à l'écran, sans navigateur : un seul geste qui change de jeu à la fois, et ce que
 * dit le refus d'un fichier dont l'application tient déjà le jeu. Données inventées (D84).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveCopilot } from '@tirelire/core';
import { app, attendre, ecran, ouvrirLApplication, rendu } from './ecran';
import { aLaCategorie, bouton, categorie, deuxJeux, donner, ouvrir, page, presser } from './jeuxDEssai';

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await ouvrirLApplication();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const gestes: Array<[string, () => Promise<boolean>, string]> = [
  ['un autre jeu s’ouvre', () => app.ouvrirJeu('premier'), 'Jeu 1'],
  ['un jeu se crée', () => app.creerJeu({ nom: 'Jeu 3' }), 'Jeu 3'],
];

describe('[niveau 4] #299 · un seul geste à la fois', () => {
  it.each(gestes)('6 · « Utiliser Tirelire ici » demandé pendant qu’%s ne rouvre rien par-dessus : ce qu’on y saisit reste', async (_, geste, nom) => {
    await deuxJeux();
    const enCours = geste();
    const ici = app.utiliserIci();
    expect([app.priseEnCours, app.changementsDeJeu > 0]).toEqual([false, true]);
    expect(await enCours).toBe(true);
    const depot = app.store;
    categorie('saisie');
    await ici;
    await app.ecrireMaintenant();
    await rendu();
    expect([app.nomDuJeu, app.store === depot, aLaCategorie('saisie'), app.changementsDeJeu]).toEqual([nom, true, true, 0]);
  });

  it('6 · un jeu qui ne s’ouvre pas rend la main aux autres gestes', async () => {
    await deuxJeux();
    await attendre(() => app.changementsDeJeu === 0, 'la fin de la création');
    await expect(app.creerJeu({ nom: 'Jeu 1' })).rejects.toThrow('s’appelle déjà');
    expect(app.changementsDeJeu).toBe(0);
    await ouvrir('premier');
  });
});

describe('[niveau 4] #299 · un fichier dont l’application tient déjà le jeu', () => {
  const creerDepuis = async (octets: Uint8Array) => {
    await ecran('Jeux de données');
    await presser('Créer un jeu de données');
    await donner('Créer depuis un fichier', octets);
    await attendre(() => page().includes('Rien n’a changé.'), 'le refus');
  };

  it('13 · à plusieurs : le jeu ouvert se dit ouvert, un autre se propose à l’ouverture', async () => {
    const second = await deuxJeux();
    categorie('vacances');
    const duSecond = await app.exportBytes();
    await creerDepuis(duSecond);
    expect(page()).toContain('Ces données sont celles du jeu déjà ouvert, « Jeu 2 » : restaurez-y ce fichier');
    expect(page()).not.toContain('Ouvrez-le');
    await ouvrir('premier');
    await creerDepuis(duSecond);
    expect(page()).toContain('c’est votre jeu « Jeu 2 ». Ouvrez-le');
    expect(app.jeux.map((j) => j.id)).toEqual(['premier', second]);
  });

  it('1, 12, 13 · le seul jeu qui reste ne se nomme pas, même s’il a gardé un nom', async () => {
    const second = await deuxJeux();
    await ouvrir('premier');
    await app.retirerJeu(second);
    expect(app.jeux.map((j) => j.nom)).toEqual(['Jeu 1']);
    await creerDepuis(await app.exportBytes());
    expect(page()).toContain('Ces données sont celles du jeu déjà ouvert : restaurez-y ce fichier');
    // Le nom ne paraît que là où l'on nomme les deux jeux, avant d'en créer un second.
    await presser('Annuler');
    expect([page().includes('Jeu 1'), !!bouton('Ouvrir « Jeu 1 »')]).toEqual([false, false]);
  });
});

describe('[niveau 4] #299 · le rapport, d’un jeu à l’autre', () => {
  it('6, 7, 12 · chaque jeu retient ses patrons ; rien de ce qu’on lisait ne passe dans l’autre ; un jeu retiré emporte les siens', async () => {
    const { blocsVus, dernierPatron, noterLePatron, noterLesBlocs, ouverture } = await import('../src/lib/rapport/patrons.svelte');
    const lus = () => [dernierPatron(), ouverture.id, blocsVus('x')];
    const noter = (id: string) => {
      noterLePatron(id);
      ouverture.id = id;
      noterLesBlocs('x', [{ block: id }]);
    };
    noter('a');
    expect(Object.keys(localStorage)).toEqual(expect.arrayContaining(['tirelire.dernierPatron', 'tirelire.patronDOuverture', 'tirelire.blocsVus.x']));
    const second = await deuxJeux();
    expect(lus()).toEqual([undefined, undefined, undefined]);
    noter('b');
    app.rapport = { patron: 'b', bloc: 'durationTotals' };
    app.bilanAuRetour = { duree: { periods: 1 }, showIncome: true };
    app.operationAMontrer = 'op';
    app.aCorriger = { quoi: 'besoin', id: 'n' };
    saveCopilot(app.store, { address: 'https://llm.exemple.invalid/v1', key: 'cle-du-second' });
    await app.garderLeCopilote();
    await ouvrir('premier');
    expect(lus()).toEqual(['a', 'a', [{ block: 'a' }]]);
    expect([app.rapport, app.bilanAuRetour, app.operationAMontrer, app.aCorriger, app.copilote]).toEqual([{}, undefined, undefined, undefined, undefined]);
    await app.retirerJeu(second);
    expect(Object.keys(localStorage).filter((c) => c.includes(second))).toEqual([]);
    expect(lus()).toEqual(['a', 'a', [{ block: 'a' }]]);
  });
});
