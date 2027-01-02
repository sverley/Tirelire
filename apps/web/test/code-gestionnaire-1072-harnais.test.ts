// @vitest-environment jsdom
/**
 * Harnais d'audit de #1072, premier fichier : C2, C4 et I7, niveaux 0 et 1, au registre — composé des tests du codeur, complétés.
 * Un code que le gestionnaire de mots de passe garde et remplit (D107). Sans navigateur ; chaque titre dit le point du « Fait quand ».
 * Les autres niveaux sont dans `code-gestionnaire-1072-ecran-harnais.test.ts` ; ce qui se mesure et se frappe, dans
 * `navigateur/code-gestionnaire-1072-harnais.test.ts`. Données inventées (D84).
 */
import { describe, expect, it, vi } from 'vitest';
import { newRescueCode } from '@tirelire/core';
import { champ, DEJA, neuf, remplirEtValider, SEUL, valeurs, verifierLeFormulaire } from './codeDuGestionnaireDEssai';
import { app, ouvrirLApplication, rouvrirLApplication } from './ecran';
import { page } from './jeuxDEssai';
import { demandes } from './passkeyDEssai';
import { appuyer, chaqueTestSurUnAppareilNeuf, CODE, h1, instantane, ouverte, primaires, VERROU } from './protectionDEssai';

chaqueTestSurUnAppareilNeuf();

const premier = () => ouvrirLApplication('/', 'auVerrou');

describe('[niveau 1] C2 · #1072 · sans passkey, ou sans vouloir d’elle, on se protège et on ouvre par un code que le gestionnaire garde et remplit', () => {
  it('1, 2, 3, 6 · au premier lancement, avant tout échec : le code seul, son formulaire, puis le code rempli ouvre', async () => {
    await premier();
    await appuyer(SEUL);
    expect([h1(), primaires()]).toEqual([CODE, ['J’ai gardé ce code']]);
    expect(page()).toContain('l’unique moyen');
    verifierLeFormulaire();
    const code = valeurs()[1]!;
    await appuyer('J’ai gardé ce code');
    await ouverte();
    await rouvrirLApplication('/', 'auVerrou');
    expect(h1()).toBe(VERROU);
    await remplirEtValider(code);
    await ouverte();
    expect(demandes).toEqual([]);
  });

  it('1, 6 · de même avec un code que l’on a déjà, que le gestionnaire remplit', async () => {
    const code = newRescueCode();
    await premier();
    await appuyer(DEJA);
    await remplirEtValider(code);
    await ouverte();
    await rouvrirLApplication('/', 'auVerrou');
    await remplirEtValider(code);
    await ouverte();
    expect(demandes).toEqual([]);
  });

  it.fails('témoin rouge · un formulaire en lecture seule, que les gestionnaires ignorent', async () => {
    await premier();
    await appuyer(SEUL);
    for (const c of neuf()) c.readOnly = true;
    verifierLeFormulaire();
  });
});

/** Point 4 : un outil pose autre chose dans les deux champs, et l'annonce ; rien n'y change. Partagée avec le témoin rouge. */
function verifierQueRienNyChange(): void {
  const vrais = valeurs();
  for (const c of neuf()) {
    c.value = 'autre chose';
    c.dispatchEvent(new Event('input', { bubbles: true }));
  }
  expect(valeurs()).toEqual(vrais);
}

describe('[niveau 0] C4 · #1072 · le code que le gestionnaire garde est celui qui ouvrira', () => {
  it.each([SEUL, 'Créer ma passkey'])('4 · « %s » : ce qu’un outil pose dans les champs, annoncé ou non, ne change ni ce qui s’envoie ni ce qui ouvre', async (choix) => {
    await premier();
    await appuyer(choix);
    const vrais = valeurs();
    verifierQueRienNyChange();
    for (const c of neuf()) c.value = 'sans rien dire';
    let lus: string[] = [];
    neuf()[0].form!.addEventListener('submit', () => (lus = valeurs()), { once: true });
    await appuyer('J’ai gardé ce code');
    expect(lus).toEqual(vrais);
    await ouverte();
    await rouvrirLApplication('/', 'auVerrou');
    champ().value = lus[1]!;
    await appuyer('Ouvrir avec le code');
    await ouverte();
  });

  it.fails('témoin rouge · un champ qui garde ce qu’un outil y pose', async () => {
    await premier();
    await appuyer(SEUL);
    neuf()[0].form!.parentElement!.addEventListener('input', (e) => e.stopPropagation(), true);
    verifierQueRienNyChange();
  });
});

/** Point 8 : ni dans ce que le navigateur garde, ni dans l'adresse, ni dans la page. Partagée avec le témoin rouge. */
function verifierQueRienNeReste([nom, code]: string[]): void {
  const garde = JSON.stringify(instantane()) + window.location.href + JSON.stringify(history.state) + document.documentElement.outerHTML + [...document.querySelectorAll('input')].map((c) => c.value).join();
  for (const secret of [nom!, code!, code!.replaceAll('-', '')]) expect(garde).not.toContain(secret);
}

describe('[niveau 0] I7 · #1072 · le code choisi d’emblée et son identifiant ne se gardent ni ne sortent', () => {
  it.each([
    ['faite', ['J’ai gardé ce code']],
    ['abandonnée', ['Continuer sans chiffrement…', 'Ouvrir sans chiffrement']],
  ])('8 · la protection %s, le formulaire quitte la page, et rien n’en reste ni n’est parti', async (_quoi, gestes) => {
    const requetes = vi.spyOn(globalThis, 'fetch');
    await premier();
    await appuyer(SEUL);
    const vus = valeurs();
    for (const g of gestes) await appuyer(g);
    await ouverte();
    await app.ecrireMaintenant();
    verifierQueRienNeReste(vus);
    expect([app.verrou.code, app.verrou.nom, neuf()]).toEqual(['', '', [null, null]]);
    expect(requetes).not.toHaveBeenCalled();
  });

  it.fails('témoin rouge · un appareil qui garde le code affiché', async () => {
    await premier();
    await appuyer(SEUL);
    const vus = valeurs();
    await appuyer('J’ai gardé ce code');
    await ouverte();
    localStorage.setItem('essai', vus[1]!);
    verifierQueRienNeReste(vus);
  });
});
