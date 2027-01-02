// @vitest-environment jsdom
/**
 * Harnais d'audit de #1060, premier fichier : I7 et C5, niveaux 0 et 1, au registre — composé des tests du codeur, complétés.
 * Protéger l'appareil avec un code de secours que l'on a déjà. Sans navigateur ; chaque titre dit le point du « Fait quand ».
 * Les autres niveaux sont dans `code-deja-1060-ecran-harnais.test.ts`, le point 9 dans `navigateur/code-deja-1060-harnais.test.ts`.
 * Données inventées (D84).
 */
import { describe, expect, it, vi } from 'vitest';
import { newRescueCode } from '@tirelire/core';
import { pannes } from './baseEnMemoire';
import { app, attendre, ecran, ouvrirLApplication, rendu, rouvrirLApplication, saisir, tous } from './ecran';
import { demande, ditLaPage, donnerDansReglages, parCode, ouvrirAvec } from './fichiersChiffresDEssai';
import { suivreLeProfil } from './garde';
import { aLaCategorie, categorie, page } from './jeuxDEssai';
import { demandes, fenetre, retirerLesPasskeys } from './passkeyDEssai';
import { appuyer, autrePage, avis, chaqueTestSurUnAppareilNeuf, CODE, COPIE, deuxJeuxEnClair, h1, instantane, leCode, ouverte, remis, taper, VERROU } from './protectionDEssai';
import { choisirSans, section } from './sansChiffrementDEssai';

chaqueTestSurUnAppareilNeuf();

/** Ni le code, avec ou sans tirets, dans ce que le navigateur garde ni dans l'adresse. Partagée avec le témoin rouge. */
function verifierQueRienNeGarde(code: string): void {
  const garde = `${JSON.stringify(instantane())} ${location.href}`.toUpperCase();
  for (const forme of [code, code.replaceAll('-', '')]) expect(garde).not.toContain(forme);
}
const SAISIE = 'Donnez votre code de secours';
/** La copie s'ouvre par ce code. Partagée avec le témoin rouge. */
const verifierQueLaCopieSOuvre = (octets: Uint8Array, code: string) => ouvrirAvec(octets, parCode(code));
const DEJA = 'J’ai déjà un code de secours';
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

describe('[niveau 0] I7 · #1060 · le code donné protège seul, sans rien perdre, et ne se garde ni ne sort', () => {
  it('3, 8 · il protège seul, sans code montré ni rien au relais, et ouvre sous toutes ses écritures', async () => {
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
    await donner(` ${code.toLowerCase().replaceAll('-', ' ')} `);
    await ouverte();
    await suivreLeProfil({ code });
    expect(app.verrou.code).toBe('');
    expect(document.querySelector('main .code')).toBeNull();
    expect(requetes).not.toHaveBeenCalled();
    expect(demandes.filter((d) => d.quoi === 'create')).toEqual([]);
    verifierQueRienNeGarde(code);
    await rouvrirLApplication('/', 'auVerrou');
    await taper(newRescueCode());
    expect(h1()).toBe(VERROU);
    await taper(code.replaceAll('-', '').toLowerCase());
    await ouverte();
  });

  it('3 · il se propose au gestionnaire de mots de passe comme un code neuf, sous le nom de cette protection', async () => {
    await sansPasskeyPossible();
    const gardes: Array<{ id: string; password: string }> = [];
    Object.defineProperty(navigator, 'credentials', { configurable: true, value: { store: async (c: { id: string; password: string }) => void gardes.push(c) } });
    (window as { PasswordCredential?: unknown }).PasswordCredential = class {
      constructor(d: object) {
        Object.assign(this, d);
      }
    };
    try {
      const code = newRescueCode();
      await appuyer(DEJA);
      await donner(code.toLowerCase());
      await ouverte();
      expect(gardes.map((g) => g.password)).toEqual([code]);
      expect(gardes[0]!.id).toMatch(/^Tirelire · /);
    } finally {
      delete (window as { PasswordCredential?: unknown }).PasswordCredential;
    }
  });

  it('3 · deux appareils au même code n’ont pas la même clé ; la copie de l’un s’ouvre sur l’autre sans le redemander', async () => {
    const code = newRescueCode();
    const cle = async () => Buffer.from((await suivreLeProfil({ code }))!.cle).toString('base64');
    await sansPasskeyPossible();
    await appuyer(DEJA);
    await donner(code);
    await ouverte();
    categorie('premier');
    await app.ecrireMaintenant();
    const premiere = await cle();
    await ecran('Réglages');
    await app.saveBackup();
    await attendre(() => remis.length === 1, 'la copie');
    const copie = await remis[0]!.octets;
    await ouvrirLApplication('/', 'auVerrou');
    await appuyer(DEJA);
    await donner(code);
    await ouverte();
    expect(await cle()).not.toBe(premiere);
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

  it.fails('témoin rouge · un appareil qui garde le code donné', () => {
    const code = newRescueCode();
    localStorage.setItem('tirelire.code', code);
    verifierQueRienNeGarde(code);
  });
});

describe('[niveau 1] C5 · #1060 · la copie d’avant de protéger s’ouvre par le code donné', () => {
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
    await verifierQueLaCopieSOuvre(await remis[0]!.octets, code);
    await appuyer('Protéger mes données');
    await ouverte();
    await suivreLeProfil({ code });
  });

  it.fails('témoin rouge · une copie que le code donné n’ouvre pas', async () => {
    retirerLesPasskeys();
    await deuxJeuxEnClair();
    await appuyer(DEJA);
    await donner(newRescueCode());
    await appuyer('Enregistrer une copie de « Jeu 2 »');
    await attendre(() => remis.length === 1, 'la copie');
    await verifierQueLaCopieSOuvre(await remis[0]!.octets, newRescueCode());
  });
});
