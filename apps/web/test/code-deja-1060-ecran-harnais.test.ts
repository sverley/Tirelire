// @vitest-environment jsdom
/**
 * Harnais d'audit de #1060, second fichier, hors registre : où le second choix paraît, en revenir, et ce que la saisie dit. Sans navigateur ;
 * chaque titre dit le point du « Fait quand ». Les niveaux 0 et 1 sont dans `code-deja-1060-harnais.test.ts`. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { newRescueCode } from '@tirelire/core';
import { ecran, ouvrirLApplication, rendu, saisir, t, tous } from './ecran';
import { page } from './jeuxDEssai';
import { fenetre, installerLesPasskeys, retirerLesPasskeys } from './passkeyDEssai';
import { appuyer, avis, chaqueTestSurUnAppareilNeuf, CODE, h1, leCode, ouverte, PASSKEY, primaires } from './protectionDEssai';

chaqueTestSurUnAppareilNeuf();

const SAISIE = 'Donnez votre code de secours';
const DEJA = 'J’ai déjà un code de secours';
const boutons = () => tous('main button').map(t);
const champ = () => tous<HTMLInputElement>('main input[autocomplete="current-password"]')[0]!;
async function donner(code: string): Promise<void> {
  await saisir(champ(), code);
  await appuyer('Continuer avec ce code');
}
/** Le premier écran sur un appareil qui ne peut pas demander de passkey. */
async function sansPasskeyPossible(): Promise<void> {
  retirerLesPasskeys();
  await ouvrirLApplication('/', 'auVerrou');
}

describe('[niveau 2] #1060 · le second choix paraît là où un code protège seul', () => {
  it('1 · il suit le code neuf là où celui-ci protège seul, et nulle part ailleurs', async () => {
    await sansPasskeyPossible();
    expect(boutons()).toEqual(['Continuer avec un code', DEJA, 'Continuer sans chiffrement…']);
    expect(primaires()).toEqual(['Continuer avec un code']);
    await appuyer('Continuer avec un code');
    expect([h1(), boutons().includes(DEJA)]).toEqual([CODE, false]);
    installerLesPasskeys();
    await ouvrirLApplication('/', 'auVerrou');
    expect(boutons()[boutons().indexOf('Protéger par un code seul') + 1]).toBe(DEJA);
    await appuyer('J’ai déjà Tirelire ailleurs');
    expect(boutons()).not.toContain(DEJA);
    fenetre.donner = 'annule';
    await appuyer('Prendre ma passkey sans rien demander au relais');
    expect(boutons()[boutons().indexOf('Protéger par un code seul') + 1]).toBe(DEJA);
    await appuyer('Revenir');
    fenetre.creer = 'annule';
    await appuyer('Créer ma passkey');
    expect(boutons()[boutons().indexOf('Protéger par un code seul') + 1]).toBe(DEJA);
    fenetre.creer = 'sansSecret';
    await appuyer('Recommencer');
    expect(boutons()[boutons().indexOf('Continuer avec un code') + 1]).toBe(DEJA);
  });

  it('1 · refaire la protection ne le propose pas', async () => {
    await sansPasskeyPossible();
    await appuyer(DEJA);
    await donner(newRescueCode());
    await ouverte();
    await ecran('Réglages');
    await appuyer('Refaire la protection…');
    await appuyer('Continuer');
    expect(boutons()).toContain('Continuer avec un code');
    expect(boutons()).not.toContain(DEJA);
  });
});

describe('[niveau 2] #1060 · revenir de la saisie', () => {
  it('5 · revenir ramène au choix, sans avis ; le code neuf ensuite n’est pas celui tapé', async () => {
    await sansPasskeyPossible();
    const code = newRescueCode();
    await appuyer(DEJA);
    await donner('pas un code');
    await appuyer('Revenir');
    expect([h1(), avis(), boutons()]).toEqual([PASSKEY, '', ['Continuer avec un code', DEJA, 'Continuer sans chiffrement…']]);
    await appuyer(DEJA);
    expect(champ().value).toBe('');
    await saisir(champ(), code);
    await appuyer('Revenir');
    await appuyer('Continuer avec un code');
    expect([h1(), leCode() === code]).toEqual([CODE, false]);
  });
});

describe('[niveau 3] #1060 · ce que la saisie dit', () => {
  it('2 · la saisie dit, avant le champ, ce que le code fera et ne fera pas', async () => {
    await sansPasskeyPossible();
    await appuyer(DEJA);
    expect(h1()).toBe(SAISIE);
    const avantLeChamp = document.querySelector('main ul')!;
    expect(avantLeChamp.compareDocumentPosition(champ()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    for (const dit of ['sur un autre appareil, ou ici auparavant', 'sans code neuf', 'les copies enregistrées qu’il ouvre déjà', 'l’unique moyen d’ouvrir cet appareil', 'ne fait pas venir les données', 'ouvrez une copie enregistrée', 'faites approuver cet appareil', 'qui l’invite depuis son écran Synchronisation', 'mieux vaut un code neuf']) expect(page()).toContain(dit);
    expect([champ().type, primaires(), boutons()]).toEqual(['password', ['Continuer avec ce code'], ['Continuer avec ce code', 'Revenir']]);
    tous<HTMLInputElement>('main input[type="checkbox"]')[0]!.click();
    await rendu();
    expect(tous<HTMLInputElement>('main input[autocomplete="current-password"]')[0]!.type).toBe('text');
  });
});
