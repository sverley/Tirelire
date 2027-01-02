// @vitest-environment jsdom
/**
 * Harnais d'audit de #1072, second fichier, hors registre : les choix et leur ordre, Réglages, la protection refaite, donner le code ailleurs
 * que sur l'écran verrouillé, et essayer une autre passkey. Sans navigateur ; chaque titre dit le point du « Fait quand ». Les niveaux 0 et 1
 * sont dans `code-gestionnaire-1072-harnais.test.ts`. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { newRescueCode } from '@tirelire/core';
import { champ, DEJA, remplirEtValider, SEUL, valeurs, verifierLeFormulaire } from './codeDuGestionnaireDEssai';
import { app, attendre, ecran, ouvrirLApplication, rendu, t, tous } from './ecran';
import { avecLeCodeSeul, dAilleurs, donnerDansReglages, parCode } from './fichiersChiffresDEssai';
import { bouton, page } from './jeuxDEssai';
import { demandes, fenetre, passkeys, retirerLesPasskeys } from './passkeyDEssai';
import { appuyer, avis, chaqueTestSurUnAppareilNeuf, CODE, h1, leCode, ouverte, PASSKEY, primaires } from './protectionDEssai';
import { appuyerIci, section } from './verrouillerDEssai';

chaqueTestSurUnAppareilNeuf();

const AUTRE = 'Essayer une autre passkey';
const SANS = 'Continuer sans chiffrement…';
const boutons = () => tous<HTMLButtonElement>('main button').map(t);
const ici = () => tous<HTMLButtonElement>('[data-reglage="protection"] button').map(t);
const premier = () => ouvrirLApplication('/', 'auVerrou');

describe('[niveau 2] #1072 · choisir le code d’emblée', () => {
  it('1 · au premier lancement : l’ordre des choix, un seul bouton primaire, et la phrase, sans nommer de gestionnaire', async () => {
    await premier();
    expect([boutons(), primaires()]).toEqual([['Créer ma passkey', SEUL, DEJA, 'J’ai déjà Tirelire ailleurs', SANS], ['Créer ma passkey']]);
    expect(page()).toMatch(/code de secours peut protéger cet appareil à lui seul.*gestionnaire de mots de passe peut le garder et le remplir/);
    expect(page()).not.toMatch(/bitwarden|keepass/i);
  });

  it('1 · après un échec, les mêmes choix, sans doublon ; sans passkey possible, la même phrase', async () => {
    await premier();
    fenetre.creer = 'annule';
    await appuyer('Créer ma passkey');
    expect(boutons()).toEqual(['Recommencer', SEUL, DEJA, 'J’ai déjà Tirelire ailleurs', SANS]);
    retirerLesPasskeys();
    await premier();
    expect(boutons()).toEqual(['Continuer avec un code', DEJA, SANS]);
    expect(page()).toContain('gestionnaire de mots de passe peut le garder et le remplir');
  });

  it('1, 3, 7 · depuis Réglages, puis en refaisant la protection', async () => {
    await premier();
    await appuyer(SANS);
    await appuyer('Ouvrir sans chiffrement');
    await ouverte();
    await ecran('Réglages');
    await appuyer('Chiffrer mes données…');
    const choix = ['Créer ma passkey', SEUL, DEJA, 'Choisir une passkey déjà faite pour Tirelire', 'Renoncer'];
    expect(ici()).toEqual(choix);
    fenetre.creer = 'sansSecret';
    await appuyer('Créer ma passkey');
    expect(ici()).toEqual(['Continuer avec un code', DEJA, AUTRE, 'Renoncer']);
    await appuyer(AUTRE);
    expect(ici()).toEqual(choix);
    await appuyer(SEUL);
    verifierLeFormulaire();
    await appuyer('J’ai gardé ce code');
    if (bouton('Protéger mes données')) await appuyer('Protéger mes données');
    await rendu();

    await appuyerIci('Refaire la protection…');
    expect(section()).toMatch(/une nouvelle passkey et un nouveau code de secours pour cet appareil, ou ce code seul/);
    await appuyerIci('Continuer');
    const refaire = ['Créer ma passkey', SEUL, 'Choisir une passkey déjà faite pour Tirelire', 'Renoncer'];
    expect(ici()).toEqual(refaire);
    fenetre.donner = 'annule';
    await appuyerIci('Choisir une passkey déjà faite pour Tirelire');
    expect(ici()).toEqual(['Recommencer', SEUL, 'Créer ma passkey', 'Renoncer']);
    fenetre.donner = 'sansSecret';
    await appuyerIci('Recommencer');
    expect(ici()).toEqual(['Continuer avec un code', AUTRE, 'Renoncer']);
    await appuyerIci(AUTRE);
    expect(ici()).toEqual(refaire);
    await appuyerIci(SEUL);
    verifierLeFormulaire();
    await appuyerIci('J’ai gardé ce code');
    expect(app.refaire.etape).toBe('fait');
  });
});

describe('[niveau 2] #1072 · donner le code que le gestionnaire remplit', () => {
  it('6 · pour confirmer un geste', async () => {
    const code = newRescueCode();
    await premier();
    await appuyer(DEJA);
    await remplirEtValider(code);
    await ouverte();
    await ecran('Réglages');
    await appuyer('Retirer le chiffrement…');
    await appuyer('Continuer');
    await remplirEtValider(code);
    await attendre(() => app.sansChiffrement, 'le chiffrement retiré');
  });

  it('6 · là où une passkey confirme aussi, le même champ, replié sous « Avec le code de secours »', async () => {
    await premier();
    await appuyer('Créer ma passkey');
    const code = leCode();
    await appuyer('J’ai gardé ce code');
    await ouverte();
    await ecran('Réglages');
    fenetre.donner = 'annule';
    await appuyer('Retirer le chiffrement…');
    await appuyer('Continuer');
    await attendre(() => !!champ() && !bouton('Confirmer avec le code')!.disabled, 'la fenêtre fermée');
    const replie = champ().closest('details')!;
    expect([replie.open, t(replie.querySelector('summary'))]).toEqual([false, 'Avec le code de secours']);
    await remplirEtValider(code);
    await attendre(() => app.sansChiffrement, 'le chiffrement retiré');
  });

  it('6 · pour ouvrir un fichier', async () => {
    await avecLeCodeSeul();
    const code = newRescueCode();
    const { ferme } = await dAilleurs([parCode(code)]);
    await donnerDansReglages(ferme);
    await attendre(() => !!champ(), 'la demande');
    await remplirEtValider(code);
    await attendre(() => !champ(), 'le fichier ouvert');
  });
});

describe('[niveau 2] #1072 · essayer une autre passkey', () => {
  it('7 · créée sans secret : le conseil, le choix de nouveau, et rien de la refusée', async () => {
    await premier();
    fenetre.creer = 'sansSecret';
    await appuyer('Créer ma passkey');
    expect([boutons(), primaires()]).toEqual([['Continuer avec un code', DEJA, AUTRE, SANS], ['Continuer avec un code']]);
    expect(page()).toContain('dans la fenêtre du système, choisissez un autre endroit où la garder');
    await appuyer(AUTRE);
    expect([h1(), avis(), document.querySelector('main .nom'), boutons()[0]]).toEqual([PASSKEY, '', null, 'Créer ma passkey']);
    fenetre.creer = 'secret';
    await appuyer('Créer ma passkey');
    expect([demandes.map((d) => d.quoi), passkeys.length, h1()]).toEqual([['create', 'create'], 2, CODE]);
    expect(passkeys[1]!.nom).not.toBe(passkeys[0]!.nom);
    expect(valeurs()[0]).toBe(passkeys[1]!.nom);
  });

  it('7 · redemandée après coup, puis sans secret : elle ne se redemande plus', async () => {
    await premier();
    Object.assign(fenetre, { creer: 'apresCoup', donner: 'annule' });
    await appuyer('Créer ma passkey');
    fenetre.donner = 'sansSecret';
    await appuyer('Recommencer');
    await appuyer(AUTRE);
    fenetre.creer = 'secret';
    await appuyer('Créer ma passkey');
    expect([demandes.at(-1)!.quoi, passkeys.length, h1()]).toEqual(['create', 2, CODE]);
  });

  it('1, 7 · « J’ai déjà Tirelire ailleurs » ne change pas, et l’on y revient', async () => {
    await premier();
    await appuyer('J’ai déjà Tirelire ailleurs');
    const choix = boutons();
    expect(choix).not.toContain(SEUL);
    passkeys.push({ id: new Uint8Array(16).fill(7), nom: 'Tirelire d’un autre appareil' });
    fenetre.donner = 'sansSecret';
    await appuyer('Prendre ma passkey sans rien demander au relais');
    expect(boutons()).toEqual(['Continuer avec un code', DEJA, AUTRE, 'Revenir']);
    await appuyer(AUTRE);
    expect([h1(), boutons()]).toEqual(['Retrouver vos comptes ici', choix]);
  });
});
