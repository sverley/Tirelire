// @vitest-environment jsdom
/** Tests du codeur de #987 : l'accueil à l'écran, sans navigateur. */
import { describe, expect, it } from 'vitest';
import { ecrireLeProjet, readHome } from '@tirelire/core';
import { allerA, app, attendre, cliquer, ouvrirLApplication, presser, rendu, rouvrirLApplication, t, tous } from './ecran';
import { fichierInvente } from '../../../packages/core/test/accueil-987-donnees';

const accueil = () => document.querySelector<HTMLElement>('main .accueil');
const entree = () => document.querySelector<HTMLButtonElement>('.topbar .accueil-entree');
const titres = () => tous('main .accueil h2').map((e) => t(e).split(' ·')[0]);
const ligneAFaire = (nom: string) => tous<HTMLButtonElement>('[data-accueil="a-faire"] button').find((b) => t(b).startsWith(nom))!;

async function ouvrirSurLeFichier() {
  await ouvrirLApplication();
  ecrireLeProjet(app.store, fichierInvente());
  await app.ecrireMaintenant();
  await rouvrirLApplication();
  await attendre(() => !!accueil(), 'l’accueil');
}

describe('[niveau 4] #987 · l’accueil', () => {
  it('1 — sans donnée, le Plan et sa bienvenue ; l’accueil n’est ni affiché ni proposé', async () => {
    await ouvrirLApplication();
    expect(app.view).toBe('plan');
    expect(t(document.querySelector('main'))).toContain('Bienvenue dans Tirelire');
    expect(entree()).toBeNull();
  });

  it('1 et 2 — « Charger l’exemple » reste sur le Plan ; l’entrée « Accueil » y mène ; au lancement suivant, l’accueil', async () => {
    await ouvrirLApplication();
    await cliquer('Charger l\'exemple');
    await attendre(() => !!entree(), 'l’entrée Accueil');
    expect(app.view).toBe('plan');
    expect(t(entree())).toBe('Accueil');
    await presser(entree()!);
    expect(accueil()).not.toBeNull();
    await allerA('Plan');
    expect(accueil()).toBeNull();
    await rouvrirLApplication();
    await attendre(() => !!accueil(), 'l’accueil');
  });

  it('2 — à la racine d’un onglet, le retour mène à l’accueil, puis quitte', async () => {
    await ouvrirSurLeFichier();
    expect(app.profondeur).toBe(0);
    for (const onglet of ['Plan', 'Opérations', 'Plus']) {
      await allerA(onglet);
      expect(app.profondeur).toBe(1);
      expect(app.retourner()).toBe(true);
      await rendu();
      expect(app.view).toBe('accueil');
      expect(app.retourner()).toBe(false);
    }
  });

  it('3, 5, 6 et 8 — trois blocs dans l’ordre, les manques en tête, les soldes inconnus en une ligne, aucun paragraphe', async () => {
    await ouvrirSurLeFichier();
    const home = readHome(app.ledger, app.asOf);
    expect(titres()).toEqual(['À faire', 'Tirelires', 'Comptes']);
    expect(tous('[data-tirelire]').map((e) => e.dataset.tirelire)).toEqual(home.tirelires.map((x) => x.id));
    expect(t(document.querySelector('[data-tirelire="t3"]'))).toContain('Manque : −123,45 €');
    expect(tous('[data-compte]').map((e) => e.dataset.compte)).toEqual(['c3', 'acc-principal', 'c2']);
    expect(t(document.querySelector('[data-compte="c3"]'))).toContain('aucun relevé importé');
    expect(t(document.querySelector('[data-compte="acc-principal"]'))).toContain('relevé importé jusqu\'au');
    expect(t(accueil())).toContain('2 comptes au solde inconnu');
    expect(t(accueil())).not.toContain('Compte sans solde');
    expect(tous('.accueil p, .accueil details')).toHaveLength(0);
    await presser(tous<HTMLButtonElement>('[data-accueil="comptes"] button')[0]!);
    expect(app.view).toBe('accounts');
  });

  it('4 — « Opérations non traitées » mène à la liste, avec ce nombre', async () => {
    await ouvrirSurLeFichier();
    const n = readHome(app.ledger, app.asOf).untreated;
    expect(t(ligneAFaire('Opérations non traitées'))).toContain(String(n));
    await presser(ligneAFaire('Opérations non traitées'));
    expect(app.view).toBe('operations');
    expect(tous('main [data-operation]')).toHaveLength(n);
  });

  it('4 — « Virements à confirmer » mène au Rapport général, au bloc, même si un autre bilan était choisi', async () => {
    await ouvrirSurLeFichier();
    await allerA('Bilan');
    app.lecture = 'depense';
    app.view = 'review';
    await presser(entree()!);
    await presser(ligneAFaire('Virements à confirmer'));
    expect(app.view).toBe('report');
    expect(app.rapport.patron).toBe('general');
    await attendre(() => document.activeElement?.getAttribute('data-bloc') === 'transfersToConfirm', 'le bloc à l’écran');
  });

  it('4 et 5 — « Points à ajuster » mène à « À ajuster » ; « Détail » à « Où j’en suis »', async () => {
    await ouvrirSurLeFichier();
    await presser(ligneAFaire('Points à ajuster'));
    expect(app.view).toBe('review');
    expect(app.lecture).toBe('ajuster');
    await presser(entree()!);
    await presser(tous<HTMLButtonElement>('[data-accueil="tirelires"] button')[0]!);
    expect(app.view).toBe('review');
    expect(app.lecture).toBe('situation');
  });

  it('7 — la date de lecture change l’accueil', async () => {
    await ouvrirSurLeFichier();
    const avant = t(document.querySelector('[data-tirelire="t2"]'));
    app.asOf = '2026-10-20';
    await rendu();
    expect(t(document.querySelector('[data-tirelire="t2"]'))).not.toBe(avant);
  });

  it('11 — le signal sur la sûreté des données est à l’accueil, plus sur le Plan', async () => {
    await ouvrirSurLeFichier();
    app.persistance = 'refusee';
    await rendu();
    expect(t(document.querySelector('main'))).toContain('Le navigateur peut effacer vos données');
    await allerA('Plan');
    expect(t(document.querySelector('main'))).not.toContain('Le navigateur peut effacer vos données');
  });
});
