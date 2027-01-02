// @vitest-environment jsdom
/**
 * Harnais d'audit de #983, second fichier, hors registre : choisir de s'en servir sans chiffrement, et ce que les écrans en disent. Sans navigateur ;
 * chaque titre dit le point du « Fait quand ». Les niveaux 0 et 1 sont dans `sans-chiffrement-983-harnais.test.ts`. Données inventées (D84).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fileKeyFromSecret, memberList, newRescueCode, syncGroup } from '@tirelire/core';
import { toutOublier } from './baseEnMemoire';
import { app, attendre, ecran, ouvrirLApplication, rendu, rouvrirLApplication, t, tous } from './ecran';
import { dAilleurs, donnerDansReglages, attendreLaDemande, taperDansLaDemande } from './fichiersChiffresDEssai';
import { suivreLeProfil } from './garde';
import { inviterPar, vienne } from './groupeDEssai';
import { demander, neuf, RELAIS } from './salonDEssai';
import type { View } from '../src/lib/state.svelte';
import { aLaCategorie, categorie, page, presser } from './jeuxDEssai';
import { demandes } from './passkeyDEssai';
import { appuyer, chaqueTestSurUnAppareilNeuf, CODE, h1, leCode, PASSKEY, remis } from './protectionDEssai';
import { leCodeDIci, nature, protege, relie } from './passkey927';
import { choisirSans, cles, duProfil, section, sansVerrous, retirer } from './sansChiffrementDEssai';
import { remettreLHeure, ecouler } from './verrouillerDEssai';

chaqueTestSurUnAppareilNeuf();
beforeEach(async () => {
  sansVerrous();
  await suivreLeProfil();
});
afterEach(remettreLHeure);

describe('[niveau 2] #983 · choisir au premier lancement', () => {
  it('1, 2 · après la passkey, « Continuer sans chiffrement » ; ce que cela veut dire se lit avant ; on revient ; confirmé, l’application s’ouvre, et de même rechargée', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    expect(tous<HTMLButtonElement>('main button').map(t)).toEqual(['Créer ma passkey', 'Protéger par un code seul', 'J’ai déjà un code de secours', 'J’ai déjà Tirelire ailleurs', 'Continuer sans chiffrement…']);
    await appuyer('Continuer sans chiffrement…');
    expect(page()).toMatch(/Vos données ne (sont|seront) pas chiffrées sur cet appareil, mais elles ne (sont|seront) accessibles que depuis lui/);
    for (const dit of ['ne seront pas chiffrés non plus', 'Ce qui s’échange entre vos appareils reste chiffré', 'chiffrer vos données plus tard']) expect(page()).toContain(dit);
    expect(cles()).toEqual([]);
    await appuyer('Revenir');
    expect(h1()).toBe(PASSKEY);
    await choisirSans();
    expect([app.page, app.sansChiffrement, app.protection, demandes.length]).toEqual(['active', true, undefined, 0]);
    categorie('ici');
    await app.ecrireMaintenant();
    await rouvrirLApplication('/', 'auVerrou');
    expect([app.page, app.sansChiffrement, aLaCategorie('ici')]).toEqual(['active', true, true]);
    expect(duProfil()).toEqual([]);
    await ecouler(600);
    expect(app.verrouillee).toBe(false);
  });

  it('1 · l’écran du code offre la même sortie, et y revenir montre le même code ; là où aucune passkey n’est possible aussi', async () => {
    const { PublicKeyCredential } = window as unknown as { PublicKeyCredential: unknown };
    delete (window as { PublicKeyCredential?: unknown }).PublicKeyCredential;
    try {
      await ouvrirLApplication('/', 'auVerrou');
      expect(tous('main button').map(t)).toEqual(['Continuer avec un code', 'J’ai déjà un code de secours', 'Continuer sans chiffrement…']);
      await appuyer('Continuer avec un code');
      const code = leCode();
      await appuyer('Continuer sans chiffrement…');
      expect(page()).toContain('Le code que vous venez de voir n’ouvrira rien');
      await appuyer('Revenir');
      expect([h1(), leCode()]).toEqual([CODE, code]);
      await choisirSans();
      expect(app.sansChiffrement).toBe(true);
    } finally {
      Object.assign(window, { PublicKeyCredential });
    }
  });

  it('4 · le navigateur vidé ramène au premier écran', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    await choisirSans();
    await app.ecrireMaintenant();
    toutOublier();
    await rouvrirLApplication('/', 'auVerrou');
    expect(h1()).toBe(PASSKEY);
  });
});

describe('[niveau 2] #983 · s’en servir', () => {
  beforeEach(async () => {
    await ouvrirLApplication('/', 'auVerrou');
    await choisirSans();
  });

  it('6 · un budget sort en JSON', async () => {
    expect(await app.remettre('budget.json', new TextEncoder().encode('{}'), [])).toBe(true);
    expect([remis.at(-1)!.nom, new TextDecoder().decode(await remis.at(-1)!.octets)]).toEqual(['budget.json', '{}']);
  });

  it('6 · un fichier .tirelire s’ouvre toujours, par son code', async () => {
    const code = newRescueCode();
    const { ferme } = await dAilleurs([{ code: fileKeyFromSecret({ code }) }]);
    await donnerDansReglages(ferme);
    await attendreLaDemande();
    expect(page()).not.toContain('d’ici.');
    await taperDansLaDemande(code);
    await attendre(() => /d'autres données|Fichier importé/.test(page()), 'la lecture du fichier');
  });

  it('5, 7 · un appareil entre par une confirmation simple, qui nomme le geste, échange, puis se radie de même ; rien n’est demandé, et aucune passkey n’entre', async () => {
    categorie('ici');
    app.go('sync');
    await rendu();
    const invitation = await inviterPar(RELAIS.url);
    const autre = await neuf('bbbbbbbbbbbb');
    await demander(autre, invitation, 'Portable');
    await vienne('« Portable » demande à entrer');
    const confirme = () => {
      const carte = document.querySelector('[aria-label="Confirmer"]')!;
      return [t(carte.querySelector('p')), [...carte.querySelectorAll('button')].map(t), carte.querySelectorAll('input').length];
    };
    await presser('Approuver');
    expect(confirme()).toEqual(['Approuver « Portable ».', ['Confirmer', 'Renoncer'], 0]);
    vi.setSystemTime(Date.now() + 1000);
    await presser('Confirmer');
    await vienne('La réponse est au relais');
    await syncGroup(autre, RELAIS.url, { name: 'Portable' });
    await vienne('Relié avec Portable');
    expect(autre.load().categories.some((c) => c.id === 'ici')).toBe(true);
    expect(memberList(app.store)!.members.filter((m) => m.kind === 'passkey')).toEqual([]);
    await presser('Radier Portable');
    await presser('Radier cet appareil');
    expect(confirme()).toEqual(['Radier « Portable ».', ['Confirmer', 'Renoncer'], 0]);
    vi.setSystemTime(Date.now() + 1000);
    await presser('Confirmer');
    await vienne('« Portable » : radié');
    expect(demandes).toEqual([]);
    // La page s'arrête avant que le relais du test ne disparaisse.
    await rouvrirLApplication('/', 'sansEcrans');
  });

  it('8 · aucun écran ne dit cet appareil protégé, verrouillé ou chiffré', async () => {
    await app.loadExample();
    const vus = new Map<string, string>();
    for (const vue of ['plan', 'operations', 'import', 'report', 'more', 'accounts', 'tirelires', 'categories', 'flows', 'entries', 'automations', 'sync', 'importBudget', 'copilot', 'settings', 'jeux'] as View[]) {
      app.go(vue);
      await rendu();
      for (const e of tous('p, li, label, button, h1, h2, h3, summary')) if (/passkey|code de secours|verrouill|chiffr|protég/i.test(t(e))) vus.set(t(e), vue);
    }
    // Vrai aussi sans chiffrement : ce qui s'échange est chiffré, une opération classée à la main est verrouillée, et l'appareil peut se protéger.
    const vrais = [/^Un relais est un site qui garde un temps vos données chiffrées/, /^Ce qui s’échange entre vos appareils reste chiffré\.$/, /Un paquet est chiffré/, /opérations non verrouillées/, /^Chiffrer mes données…$/,
      /Elle n’est pas chiffrée, comme vos données sur cet appareil/, /^Vos données ne sont pas chiffrées sur cet appareil, mais elles ne sont accessibles que depuis lui\./,
      /^Comment lire ce chiffre$/]; // Un nombre, pas un chiffrement (#1027).
    expect([...vus].filter(([dit]) => !vrais.some((v) => v.test(dit)))).toEqual([]);
    expect([...vus.values()]).toContain('settings');
  });

});

describe('[niveau 2] #983 · une passkey membre du groupe', () => {
  it('10 · l’écran le dit avant et après, et mène à la radier ; elle reste membre', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    await protege();
    await relie();
    expect(nature('passkey').length).toBe(1);
    await ecran('Réglages');
    await appuyer('Retirer le chiffrement…');
    expect(page()).toContain('fera toujours entrer un appareil neuf');
    await appuyer('Renoncer');
    await retirer(leCodeDIci);
    expect(section()).toContain('fait encore entrer un appareil neuf');
    expect(nature('passkey').length).toBe(1);
    await appuyer('Radier cette passkey…');
    await attendre(() => page().includes('Radier «'), 'la radiation');
    expect(app.view).toBe('sync');
  });
});
