// @vitest-environment jsdom
/**
 * #909, second tour : ce que propose l'écran après une passkey choisie sans succès, et ce que dit « Jeux de données » du jeu
 * vide que le navigateur refuse d'enregistrer. Sans navigateur ; chaque titre dit le point du « Fait quand ». Données inventées (D84).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { contenu, pannes } from './baseEnMemoire';
import { app, attendre, cliquer, ouvrirLApplication, rendu, rouvrirLApplication } from './ecran';
import { lieuGarde } from './garde';
import { bouton, categorie, page, presser } from './jeuxDEssai';
import { demandes, fenetre, passkeys } from './passkeyDEssai';
import { appuyer, chaqueTestSurUnAppareilNeuf, CODE, h1, primaires, proteger, taper } from './protectionDEssai';

chaqueTestSurUnAppareilNeuf();
beforeEach(() => ouvrirLApplication('/', 'auVerrou'));

describe('[niveau 4] #909 · recommencer refait le geste qui a échoué', () => {
  it('5 · choisir a échoué : recommencer, en créer une ou le code seul se proposent, un seul bouton primaire', async () => {
    await appuyer('J’ai déjà Tirelire ailleurs');
    await appuyer('Prendre ma passkey sans rien demander au relais'); // il n'y en a aucune
    expect(primaires()).toEqual(['Recommencer']);
    expect(!!bouton('Prendre ma passkey sans rien demander au relais'), 'le même geste ne se propose pas deux fois').toBe(false);
    expect(!!bouton('Protéger par un code seul')).toBe(true);
    await appuyer('Créer ma passkey');
    expect([demandes.map((d) => d.quoi), passkeys.length, h1()]).toEqual([['get', 'create'], 1, CODE]);
  });

  it('5 · choisir, puis créer, échouent : recommencer suit le dernier geste, et une passkey déjà née se redemande', async () => {
    fenetre.creer = 'apresCoup';
    fenetre.donner = 'annule';
    await appuyer('J’ai déjà Tirelire ailleurs');
    await appuyer('Prendre ma passkey sans rien demander au relais');
    await appuyer('Créer ma passkey');
    await appuyer('Prendre ma passkey sans rien demander au relais');
    await appuyer('Recommencer');
    fenetre.donner = 'secret';
    await appuyer('Créer ma passkey');
    expect([demandes.map((d) => d.quoi), passkeys.length, h1()]).toEqual([['get', 'create', 'get', 'get', 'get', 'get'], 1, CODE]);
  });
});

describe('[niveau 4] #909 · un jeu abîmé, seul, remplacé', () => {
  it('23 · le navigateur refuse d’enregistrer le jeu vide : il se dit ouvert, et le refus se dit', async () => {
    const code = await proteger();
    categorie('foyer');
    await app.ecrireMaintenant();
    const { fichier } = lieuGarde();
    contenu().set(fichier, (contenu().get(fichier) as Uint8Array).slice(0, -5));
    await rouvrirLApplication('/', 'auVerrou');
    await taper(code);
    await attendre(() => !!app.error, 'le refus');
    await cliquer('Jeux de données');
    pannes.ecriture = () => true;
    await presser("Effacer ces données et repartir d'un jeu vide");
    await attendre(() => app.ready && app.enregistrementRefuse, 'le jeu vide, non enregistré');
    await app.ecrireMaintenant();
    await rendu();
    expect(page()).toContain('Ouvert ici');
    expect(page()).not.toMatch(/abîmé/i);
    expect(document.querySelector('.refus-enregistrement')).not.toBeNull();
  });
});
