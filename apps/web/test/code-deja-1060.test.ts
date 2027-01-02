// @vitest-environment jsdom
/**
 * #1060 : protéger l'appareil avec un code de secours que l'on a déjà. Sans navigateur ; chaque titre dit le point du « Fait quand ».
 * Données inventées (D84).
 */
import { describe, expect, it, vi } from 'vitest';
import { newRescueCode } from '@tirelire/core';
import { pannes } from './baseEnMemoire';
import { app, attendre, ecran, ouvrirLApplication, rendu, rouvrirLApplication, saisir, t, tous } from './ecran';
import { demande, ditLaPage, donnerDansReglages, parCode, ouvrirAvec } from './fichiersChiffresDEssai';
import { suivreLeProfil } from './garde';
import { aLaCategorie, categorie, page } from './jeuxDEssai';
import { demandes, fenetre, installerLesPasskeys, retirerLesPasskeys } from './passkeyDEssai';
import { appuyer, autrePage, avis, chaqueTestSurUnAppareilNeuf, CODE, COPIE, deuxJeuxEnClair, h1, instantane, leCode, ouverte, PASSKEY, primaires, remis, taper, VERROU } from './protectionDEssai';
import { choisirSans, section } from './sansChiffrementDEssai';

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

describe('[niveau 4] #1060 · le second choix', () => {
  it('1 · il suit le code neuf là où celui-ci protège seul, et nulle part ailleurs', async () => {
    await sansPasskeyPossible();
    expect(boutons()).toEqual(['Continuer avec un code', DEJA, 'Continuer sans chiffrement…']);
    expect(primaires()).toEqual(['Continuer avec un code']);
    await appuyer('Continuer avec un code');
    expect([h1(), boutons().includes(DEJA)]).toEqual([CODE, false]);
    installerLesPasskeys();
    await ouvrirLApplication('/', 'auVerrou');
    expect(boutons()).not.toContain(DEJA);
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

describe('[niveau 4] #1060 · donner son code', () => {
  it('2, 3, 8 · la saisie dit ce que le code fera, puis il protège seul, sans code montré ni rien au relais, et ouvre sous toutes ses écritures', async () => {
    const requetes = vi.spyOn(globalThis, 'fetch');
    const code = newRescueCode();
    await ouvrirLApplication('/', 'auVerrou');
    fenetre.donner = 'annule';
    await appuyer('J’ai déjà Tirelire ailleurs');
    await appuyer('Donner ma passkey');
    await appuyer('Protéger par un code seul');
    expect(h1()).toBe(CODE);
    await ouvrirLApplication('/', 'auVerrou');
    await appuyer('J’ai déjà Tirelire ailleurs');
    await appuyer('Donner ma passkey');
    await appuyer(DEJA);
    expect(h1()).toBe(SAISIE);
    for (const dit of ['sans code neuf', 'les copies enregistrées qu’il ouvre déjà', 'l’unique moyen d’ouvrir cet appareil', 'ne fait pas venir les données', 'ouvrez une copie enregistrée', 'faites approuver cet appareil', 'mieux vaut un code neuf']) expect(page()).toContain(dit);
    expect([champ().type, primaires()]).toEqual(['password', ['Continuer avec ce code']]);
    await donner(` ${code.toLowerCase().replaceAll('-', ' ')} `);
    await ouverte();
    await suivreLeProfil({ code });
    expect(document.querySelector('main .code')).toBeNull();
    expect(requetes).not.toHaveBeenCalled();
    expect(demandes.filter((d) => d.quoi === 'create')).toEqual([]);
    const garde = JSON.stringify(instantane()).toUpperCase();
    for (const forme of [code, code.replaceAll('-', '')]) expect(`${garde} ${location.href.toUpperCase()}`).not.toContain(forme);
    await rouvrirLApplication('/', 'auVerrou');
    await taper(newRescueCode());
    expect(h1()).toBe(VERROU);
    await taper(code.replaceAll('-', '').toLowerCase());
    await ouverte();
  });

  it('3 · deux appareils au même code n’ont pas la même clé ; la copie de l’un s’ouvre sur l’autre sans le redemander', async () => {
    const code = newRescueCode();
    const cle = () => JSON.stringify(instantane().base.filter(([c]) => String(c).endsWith('/cle')));
    await sansPasskeyPossible();
    await appuyer(DEJA);
    await donner(code);
    await ouverte();
    categorie('premier');
    await app.ecrireMaintenant();
    const premiere = cle();
    await ecran('Réglages');
    await app.saveBackup();
    await attendre(() => remis.length === 1, 'la copie');
    const copie = await remis[0]!.octets;
    await ouvrirLApplication('/', 'auVerrou');
    await appuyer(DEJA);
    await donner(code);
    await ouverte();
    expect(cle()).not.toBe(premiere);
    await donnerDansReglages(copie);
    await ditLaPage('Fichier importé.');
    expect([aLaCategorie('premier'), !!demande()]).toEqual([true, false]);
  });

  it('4 · ce qui n’est pas un code se refuse, sans rien changer ni le redire ; le champ le garde', async () => {
    await sansPasskeyPossible();
    await appuyer(DEJA);
    const bon = newRescueCode();
    const avant = instantane();
    for (const faux of ['', bon.slice(0, -1), `${bon}A`, `${bon.slice(0, -1)}0`]) {
      await donner(faux);
      expect(avis()).toMatch(/n’est pas un code de secours de Tirelire.*en entier.*Rien n’a changé/);
      expect([h1(), champ().value]).toEqual([SAISIE, faux]);
      if (faux) expect(page()).not.toContain(faux);
      expect(instantane()).toEqual(avant);
    }
  });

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

  it('5, 7 · refusé par le navigateur : rien n’est perdu ; revenir oublie le code, recommencer reprend avec lui', async () => {
    await sansPasskeyPossible();
    const code = newRescueCode();
    await appuyer(DEJA);
    pannes.ecriture = () => true;
    await donner(code);
    expect([h1(), !!avis()]).toEqual([SAISIE, true]);
    await appuyer('Revenir');
    await appuyer('Continuer avec un code');
    expect(leCode()).not.toBe(code);
    pannes.ecriture = undefined;
    await ouvrirLApplication('/', 'auVerrou');
    await appuyer(DEJA);
    pannes.ecriture = () => true;
    await donner(code);
    pannes.ecriture = undefined;
    await appuyer('Continuer avec ce code');
    await ouverte();
    await suivreLeProfil({ code });
  });

  it('3, 5 · depuis Réglages : renoncer oublie le code ; protégé, l’application reste ouverte et le dit', async () => {
    retirerLesPasskeys();
    await ouvrirLApplication('/', 'auVerrou');
    await choisirSans();
    const code = newRescueCode();
    await ecran('Réglages');
    await appuyer('Chiffrer mes données…');
    await appuyer(DEJA);
    await saisir(champ(), code);
    await appuyer('Renoncer');
    expect([app.sansChiffrement, app.verrou.code]).toEqual([true, '']);
    await appuyer('Chiffrer mes données…');
    await appuyer(DEJA);
    expect(champ().value).toBe('');
    await donner(code);
    if (h1() === COPIE || section().includes('Protéger mes données')) await appuyer('Protéger mes données');
    await attendre(() => section().includes('Cet appareil est protégé.'), 'le compte rendu');
    await suivreLeProfil({ code });
    expect([app.sansChiffrement, app.verrou.code]).toEqual([false, '']);
  });

  it('3, 6 · avec des données : la copie d’abord, qui le dit donné et s’ouvre par lui', async () => {
    retirerLesPasskeys();
    await deuxJeuxEnClair();
    const code = newRescueCode();
    await appuyer(DEJA);
    await donner(code);
    expect(h1()).toBe(COPIE);
    expect(page()).toContain('le code que vous venez de donner l’ouvrira');
    expect(page()).not.toContain('vous venez de garder');
    await appuyer('Enregistrer une copie de « Jeu 2 »');
    await attendre(() => remis.length === 1, 'la copie');
    await ouvrirAvec(await remis[0]!.octets, parCode(code));
    await appuyer('Protéger mes données');
    await ouverte();
    await suivreLeProfil({ code });
  });

  it.each([false, true])('7 · une autre page a protégé entre-temps (copie enregistrée : %s) : le code donné n’est pas dit inutile', async (avecCopie) => {
    retirerLesPasskeys();
    await deuxJeuxEnClair();
    const code = newRescueCode();
    await appuyer(DEJA);
    await donner(code);
    if (avecCopie) {
      await appuyer('Enregistrer une copie de « Jeu 2 »');
      await attendre(() => remis.length === 1, 'la copie');
    }
    await (await autrePage()).proteger({ code: newRescueCode() });
    await appuyer('Protéger mes données');
    await rendu();
    expect(h1()).toBe(VERROU);
    expect(avis()).toContain('le code que vous avez donné ici n’a pas servi à protéger cet appareil');
    expect(avis().includes('la copie que vous venez d’enregistrer')).toBe(avecCopie);
    expect(avis()).not.toMatch(/n’ouvre rien|ne le gardez pas/);
    expect(app.verrou.code).toBe('');
  });
});
