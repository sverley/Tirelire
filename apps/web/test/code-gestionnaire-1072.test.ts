// @vitest-environment jsdom
/**
 * Un code que le gestionnaire de mots de passe garde et remplit (#1072, D107), sans navigateur ; chaque titre dit le point du « Fait
 * quand ». Ce que seul un navigateur mesure ou frappe est dans `navigateur/code-gestionnaire-1072.test.ts`. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { newRescueCode } from '@tirelire/core';
import { app, ecran, ouvrirLApplication, pause, rendu, rouvrirLApplication, t, tous } from './ecran';
import { avecLeCodeSeul, dAilleurs, donnerDansReglages, parCode } from './fichiersChiffresDEssai';
import { bouton, page } from './jeuxDEssai';
import { demandes, fenetre, passkeys, retirerLesPasskeys } from './passkeyDEssai';
import { appuyer, avis, chaqueTestSurUnAppareilNeuf, CODE, h1, instantane, leCode, ouverte, PASSKEY, primaires, VERROU } from './protectionDEssai';
import { appuyerIci, section } from './verrouillerDEssai';

chaqueTestSurUnAppareilNeuf();

const SEUL = 'Protéger par un code seul';
const DEJA = 'J’ai déjà un code de secours';
const AUTRE = 'Essayer une autre passkey';
const SANS = 'Continuer sans chiffrement…';
const boutons = () => tous<HTMLButtonElement>('main button').map(t);
const ici = () => tous<HTMLButtonElement>('[data-reglage="protection"] button').map(t);
const neuf = () => [document.querySelector<HTMLInputElement>('main input[name="username"]')!, document.querySelector<HTMLInputElement>('main input[name="password"]')!] as const;
const valeurs = () => neuf().map((c) => c.value);
const champ = () => document.querySelector<HTMLInputElement>('main input[autocomplete="current-password"]')!;
const premier = () => ouvrirLApplication('/', 'auVerrou');

/** Point 3 : deux champs visibles, étiquetés, remplis, dans le formulaire du bouton, sans double caché. */
function verifierLeFormulaire(): void {
  const [nom, mdp] = neuf();
  const f = nom.form!;
  expect([...f.elements].filter((e) => e instanceof HTMLInputElement)).toEqual([nom, mdp]);
  expect([nom, mdp].map((c) => [t(c.labels![0]), c.type, c.autocomplete, c.readOnly, c.disabled, c.className, c.tabIndex, c.getAttribute('aria-hidden')])).toEqual([
    ['Identifiant', 'text', 'username', false, false, '', 0, null],
    ['Mot de passe', 'password', 'new-password', false, false, '', 0, null],
  ]);
  expect(nom.value).toMatch(/^Tirelire · /);
  expect(mdp.value).toBe(leCode());
  expect(t(f.querySelector('button[type="submit"]'))).toBe('J’ai gardé ce code');
  expect(!!bouton('Copier le code')).toBe(true);
  for (const dit of ['rien à y taper', 'copiez-le et créez-y une entrée', 'écrit sur un papier rangé ailleurs', 'est perdu, sauf sur un autre appareil relié']) expect(page()).toContain(dit);
}

describe('[niveau 4] #1072 · choisir le code d’emblée', () => {
  it('1, 2, 3 · au premier lancement : l’ordre des choix, la phrase, puis le code seul, sans passkey ; il ouvre ensuite', async () => {
    await premier();
    expect([boutons(), primaires()]).toEqual([['Créer ma passkey', SEUL, DEJA, 'J’ai déjà Tirelire ailleurs', SANS], ['Créer ma passkey']]);
    expect(page()).toMatch(/code de secours peut protéger cet appareil à lui seul.*gestionnaire de mots de passe peut le garder et le remplir/);
    await appuyer(SEUL);
    expect([h1(), demandes.length, primaires()]).toEqual([CODE, 0, ['J’ai gardé ce code']]);
    expect(page()).toContain('l’unique moyen');
    verifierLeFormulaire();
    const code = leCode();
    await appuyer('J’ai gardé ce code');
    await ouverte();
    expect(document.querySelector('main input[name="username"]')).toBeNull();
    await rouvrirLApplication('/', 'auVerrou');
    champ().value = code;
    await appuyer('Ouvrir avec le code');
    await ouverte();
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

describe('[niveau 4] #1072 · ce qui se garde est ce qui ouvrira', () => {
  it('3, 4 · avec une passkey aussi ; ce qu’un outil pose dans les champs ne change rien, annoncé ou non', async () => {
    await premier();
    await appuyer('Créer ma passkey');
    verifierLeFormulaire();
    const vrais = valeurs();
    for (const c of neuf()) {
      c.value = 'autre chose';
      c.dispatchEvent(new Event('input', { bubbles: true }));
    }
    expect(valeurs()).toEqual(vrais);
    for (const c of neuf()) c.value = 'sans rien dire';
    let lus: string[] = [];
    const f = neuf()[0].form!;
    f.addEventListener('submit', () => (lus = valeurs()), { once: true });
    await appuyer('J’ai gardé ce code');
    expect(lus).toEqual(vrais);
    await ouverte();
    await rouvrirLApplication('/', 'auVerrou');
    champ().value = vrais[1]!;
    await appuyer('Ouvrir avec le code');
    await ouverte();
  });

  it('8 · ni l’identifiant ni le code ne se gardent', async () => {
    await premier();
    await appuyer(SEUL);
    const [nom, code] = valeurs() as [string, string];
    await appuyer('J’ai gardé ce code');
    await ouverte();
    const garde = JSON.stringify(instantane()) + window.location.href + document.documentElement.outerHTML;
    for (const secret of [nom, code, code.replaceAll('-', '')]) expect(garde).not.toContain(secret);
  });
});

describe('[niveau 4] #1072 · donner le code que le gestionnaire remplit', () => {
  /** Le champ se reconnaît ; un outil y pose le code sans l'annoncer, rien ne part, puis Entrée l'envoie. */
  async function remplirEtValider(code: string): Promise<void> {
    const c = champ();
    expect([c.type, c.readOnly, c.disabled, t(c.labels![0])]).toEqual(['password', false, false, 'Code de secours']);
    const avant = h1();
    c.value = code;
    await pause(60);
    await rendu();
    expect([h1(), champ() === c, app.verrou.occupe]).toEqual([avant, true, '']);
    c.form!.requestSubmit();
    await rendu();
  }

  it('6 · sous « J’ai déjà un code », sur l’écran verrouillé, et pour confirmer', async () => {
    await premier();
    const code = newRescueCode();
    await appuyer(DEJA);
    await remplirEtValider(code);
    await ouverte();
    await rouvrirLApplication('/', 'auVerrou');
    expect(h1()).toBe(VERROU);
    await remplirEtValider(code);
    await ouverte();
    await ecran('Réglages');
    await appuyer('Retirer le chiffrement…');
    await appuyer('Continuer');
    await remplirEtValider(code);
    for (let i = 0; i < 300 && !app.sansChiffrement; i++) await pause(20);
    expect(app.sansChiffrement).toBe(true);
  });

  it('6 · pour ouvrir un fichier', async () => {
    await avecLeCodeSeul();
    const code = newRescueCode();
    const { ferme } = await dAilleurs([parCode(code)]);
    await donnerDansReglages(ferme);
    for (let i = 0; i < 300 && !champ(); i++) await pause(20);
    await remplirEtValider(code);
    for (let i = 0; i < 300 && champ(); i++) await pause(20);
    expect(champ()).toBeNull();
  });
});

describe('[niveau 4] #1072 · essayer une autre passkey', () => {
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
