// @vitest-environment jsdom
/**
 * Se servir de Tirelire sans chiffrement (#983) : le choisir, s'en servir, protéger plus tard. Sans navigateur ; chaque titre dit le
 * point du « Fait quand ». Retirer le chiffrement est dans `sans-chiffrement-983-retirer.test.ts`. Données inventées (D84).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FORMAT_VERSION, memberList, newRescueCode, syncGroup } from '@tirelire/core';
import { executer } from '../../../packages/core/bin/commandes';
import { differences, lire, type Lectures } from '../../../packages/core/test/formats-publies/lectures';
import { fichierDe, jsonDe, surLeDisque } from '../../../packages/core/test/formats-publies/verifier';
import { contenu, pannes, toutOublier } from './baseEnMemoire';
import { app, attendre, ecran, ouvrirLApplication, pause, rendu, rouvrirLApplication, t, tous } from './ecran';
import { dAilleurs, donnerDansReglages, attendreLaDemande, remisApres, taperDansLaDemande } from './fichiersChiffresDEssai';
import { jeuGarde, suivreLeProfil, toutGarde } from './garde';
import { inviterPar, vienne } from './groupeDEssai';
import { demander, neuf, RELAIS, sqlJs } from './salonDEssai';
import type { View } from '../src/lib/state.svelte';
import { aLaCategorie, categorie, deuxJeux, page, presser, retenu } from './jeuxDEssai';
import { demandes } from './passkeyDEssai';
import { appuyer, autrePage, avis, chaqueTestSurUnAppareilNeuf, CODE, deuxJeuxEnClair, h1, leCode, ouverte, PASSKEY, remis, VERROU } from './protectionDEssai';
import { choisirSans, cles, duProfil, EN_CLAIR, protegerDansReglages, SANS, section, sansVerrous, stockage } from './sansChiffrementDEssai';
import { remettreLHeure, secondePage as pageProtegee, ecouler } from './verrouillerDEssai';

vi.mock('../../../packages/core/bin/machine-page', async () => ({
  ...(await import('node:fs/promises')),
  ...(await import('node:path')),
  DEPOT: process.cwd(),
  dossierDAppel: () => process.cwd(),
}));

chaqueTestSurUnAppareilNeuf();
beforeEach(async () => {
  sansVerrous();
  await suivreLeProfil();
});
afterEach(remettreLHeure);

describe('[niveau 4] #983 · choisir au premier lancement', () => {
  it('1, 2 · après la passkey, « Continuer sans chiffrement » ; ce que cela veut dire se lit avant ; on revient ; confirmé, l’application s’ouvre, et de même rechargée', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    expect(tous<HTMLButtonElement>('main button').map(t)).toEqual(['Créer ma passkey', 'J’ai déjà Tirelire ailleurs', 'Continuer sans chiffrement…']);
    await appuyer('Continuer sans chiffrement…');
    for (const dit of ['Vos données ne sont pas chiffrées sur cet appareil, mais elles ne sont accessibles que depuis lui', 'ne seront pas chiffrés non plus', 'Ce qui s’échange entre vos appareils reste chiffré', 'chiffrer vos données plus tard']) expect(page()).toContain(dit);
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
      expect(tous('main button').map(t)).toEqual(['Continuer avec un code', 'Continuer sans chiffrement…']);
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

  it('2, 3 · des données d’avant, en clair : elles ne valent pas choix, et rien ne s’écrit avant ; choisi, aucun octet n’en change', async () => {
    const avant = await deuxJeuxEnClair();
    const brut = stockage();
    expect(h1()).toBe(PASSKEY);
    await rouvrirLApplication('/', 'auVerrou');
    expect([h1(), stockage()]).toEqual([PASSKEY, brut]);
    await choisirSans();
    await pause(500);
    expect(toutGarde()).toEqual(avant);
    expect(app.jeux.map((j) => j.nom)).toEqual(['Jeu 1', 'Jeu 2']);
    expect(aLaCategorie('vacances')).toBe(true);
    await rouvrirLApplication('/', 'auVerrou');
    expect(aLaCategorie('vacances')).toBe(true);
    expect(toutGarde()).toEqual(avant);
  });

  it('3 · le navigateur refuse de retenir le choix : dit, rien ne s’ouvre ni ne change ; recommencer aboutit', async () => {
    await deuxJeuxEnClair();
    const brut = stockage();
    await appuyer('Continuer sans chiffrement…');
    pannes.ecriture = () => true;
    await appuyer('Ouvrir sans chiffrement');
    expect([h1(), app.page]).toEqual([SANS, 'protection']);
    expect(avis()).toContain('votre choix n’est pas retenu');
    expect(stockage()).toEqual(brut);
    pannes.ecriture = undefined;
    await appuyer('Ouvrir sans chiffrement');
    await ouverte();
    expect(app.sansChiffrement).toBe(true);
  });

  it('3 · une autre page a protégé entre-temps : le choix ne passe pas, l’écran verrouillé paraît', async () => {
    await deuxJeuxEnClair();
    await appuyer('Continuer sans chiffrement…');
    await (await autrePage()).proteger({ code: newRescueCode() });
    const garde = stockage();
    await appuyer('Ouvrir sans chiffrement');
    expect([h1(), app.page]).toEqual([VERROU, 'protection']);
    expect(avis()).toContain('vient d’être protégé depuis une autre page');
    expect(avis()).not.toContain('le code que vous venez de voir');
    expect(stockage()).toEqual(garde);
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

describe('[niveau 4] #983 · s’en servir', () => {
  beforeEach(async () => {
    await ouvrirLApplication('/', 'auVerrou');
    await choisirSans();
  });

  it('5 · plusieurs jeux, l’exemple, une saisie à l’abri quand la page se ferme : tout revient', async () => {
    const second = await deuxJeux();
    await app.loadExample();
    await app.ecrireMaintenant();
    await retenu();
    pannes.ecriture = () => true;
    categorie('dernière');
    window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    await pause(60);
    expect(Object.keys({ ...localStorage }).some((c) => c.startsWith(`tirelire/jeu/${second}/abri/`))).toBe(true);
    (app as unknown as { page: string }).page = 'attente';
    const suite = rouvrirLApplication('/', 'auVerrou');
    await pause(35);
    pannes.ecriture = undefined;
    await suite;
    expect([app.jeu, aLaCategorie('dernière')]).toEqual([second, true]);
    expect(await app.ouvrirJeu('premier')).toBe(true);
    expect(aLaCategorie('foyer')).toBe(true);
  });

  it('6 · une copie sort en clair, à l’octet près, sous son nom ; l’écran le dit ; rouverte, tout revient', async () => {
    categorie('ici');
    await ecran('Réglages');
    expect(page()).toContain('Elle n’est pas chiffrée');
    expect(page()).not.toMatch(/passkey ou le code|passkey et code/);
    const octets = await remisApres(() => app.saveBackup());
    expect(remis.at(-1)!.nom).toMatch(/\.sqlite$/);
    expect(new TextDecoder().decode(octets.slice(0, 15))).toBe('SQLite format 3');
    expect(app.sauvegarde).toBeTruthy();
    await app.eraseAll();
    expect(aLaCategorie('ici')).toBe(false);
    await app.importFile(octets, true);
    expect([aLaCategorie('ici'), app.fichierEnClair]).toEqual([true, false]);
  });

  it('6 · la ligne de commande lit la copie, et rend les soldes, le plan et les opérations de la référence', async () => {
    await app.importFile(fichierDe(sqlJs, FORMAT_VERSION), true);
    const copie = await remisApres(() => app.saveBackup());
    const { luLe, lectures } = jsonDe<Lectures>(surLeDisque, `fichier-${FORMAT_VERSION}/lectures.json`);
    const voulues = ['soldes', 'plan', 'operations'];
    const lu = await lire(copie, executer, luLe, Object.fromEntries(voulues.map((n) => [n, lectures[n]!.commande])));
    for (const n of voulues) expect(differences(lectures[n]!.rendu, lu.lectures[n]!.rendu, { exact: false }), n).toEqual([]);
  });

  it('6 · un budget sort en JSON', async () => {
    expect(await app.remettre('budget.json', new TextEncoder().encode('{}'), [])).toBe(true);
    expect([remis.at(-1)!.nom, new TextDecoder().decode(await remis.at(-1)!.octets)]).toEqual(['budget.json', '{}']);
  });

  it('6 · un fichier .tirelire s’ouvre toujours, par son code', async () => {
    const code = newRescueCode();
    const { fileKeyFromSecret } = await import('@tirelire/core');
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
      /Elle n’est pas chiffrée, comme vos données sur cet appareil/, /^Vos données ne sont pas chiffrées sur cet appareil, mais elles ne sont accessibles que depuis lui\./];
    expect([...vus].filter(([dit]) => !vrais.some((v) => v.test(dit)))).toEqual([]);
    expect([...vus.values()]).toContain('settings');
  });

  it('6 · le clair ne sort que par choix : ni sans avoir choisi, ni protégé avec des clés qui ne se lisent pas', async () => {
    await protegerDansReglages();
    const { enregistrerEnClair } = await import('../src/lib/fichierChiffre');
    const { profilOuvert } = await import('../src/lib/profil');
    const nombre = remis.length;
    await expect(enregistrerEnClair('x.sqlite', new Uint8Array(3))).rejects.toThrow('rien n’est enregistré en clair');
    const profil = profilOuvert()!;
    contenu().set(`profil/${profil.id}/fichiers`, new Uint8Array(40));
    profil.fichiers = new Uint8Array(40);
    expect(await app.saveBackup()).toBe(false);
    expect([app.copieImpossible !== '', remis.length]).toEqual([true, nombre]);
  });
});

describe('[niveau 4] #983 · protéger depuis Réglages', () => {
  it('9 · la section dit l’appareil sans chiffrement ; renoncer, ou quitter l’écran, ne change rien ; protégé, rien n’est en clair ni perdu, le brouillon de l’assistant compris', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    await choisirSans();
    const second = await deuxJeux();
    categorie('vacances');
    await app.ecrireMaintenant();
    await retenu();
    const avant = toutGarde();
    const brut = stockage();
    await ecran('Réglages');
    expect(section()).toContain(EN_CLAIR);
    await appuyer('Chiffrer mes données…');
    expect(t(document.querySelector('[data-reglage="protection"] h3'))).toBe(PASSKEY);
    expect(page()).not.toContain('Continuer sans chiffrement');
    await appuyer('Créer ma passkey');
    await appuyer('Renoncer');
    expect(section()).toContain(EN_CLAIR);
    await appuyer('Chiffrer mes données…');
    app.go('sync');
    await rendu();
    expect(app.verrou.depuisReglages).toBe(false);
    expect(stockage()).toEqual(brut);
    app.assistant = { essai: 1 } as never;
    const code = await protegerDansReglages({ passkey: true });
    expect([app.jeu, app.sansChiffrement, app.protection?.par.toSorted(), (app.assistant as unknown as { essai: number }).essai]).toEqual([second, false, ['code', 'passkey'], 1]);
    expect(toutGarde()).toEqual({ ...avant, 'jeux.json': toutGarde()['jeux.json'] });
    expect(cles().filter((c) => !c.startsWith('profil/'))).toEqual([]);
    app.assistant = undefined;
    await rouvrirLApplication('/', 'auVerrou');
    expect(h1()).toBe(VERROU);
    await app.verrou.ouvrirParCode(code);
    await ouverte();
    expect(aLaCategorie('vacances')).toBe(true);
  });

  it('9 · le navigateur refuse : dit, l’appareil reste sans chiffrement et s’enregistre ; recommencer aboutit avec le même code', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    await choisirSans();
    categorie('ici');
    await app.ecrireMaintenant();
    await ecran('Réglages');
    await appuyer('Chiffrer mes données…');
    app.verrou.montrerLeCode();
    await rendu();
    const code = leCode();
    await appuyer('J’ai gardé ce code');
    // La copie offerte avant de protéger sort chiffrée, comme son écran le dit.
    expect(page()).toContain('Cette copie est chiffrée');
    const copie = await remisApres(async () => tous<HTMLButtonElement>('[data-reglage="protection"] button').find((b) => t(b) === 'Enregistrer une copie')!.click());
    expect(new TextDecoder().decode(copie.slice(0, 15))).not.toBe('SQLite format 3');
    expect(remis.at(-1)!.nom).toMatch(/\.tirelire$/);
    const brut = stockage();
    pannes.ecriture = (c) => c.endsWith('ledger.sqlite');
    await appuyer('Protéger mes données');
    pannes.ecriture = undefined;
    expect(section()).toContain('vos données ne sont pas protégées');
    expect(stockage()).toEqual(brut);
    expect(app.sansChiffrement).toBe(true);
    categorie('après');
    expect(await app.ecrireMaintenant()).toBe(true);
    const octets = await remisApres(() => app.saveBackup());
    expect(new TextDecoder().decode(octets.slice(0, 6))).toBe('SQLite');
    await appuyer('Protéger mes données');
    await ouverte();
    await suivreLeProfil({ code });
    expect([aLaCategorie('ici'), aLaCategorie('après'), !!jeuGarde().fichier]).toEqual([true, true, true]);
  });

  it('11 · une autre page protège : celle qui était sans chiffrement suit, et n’écrit plus en clair', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    await choisirSans();
    categorie('ici');
    const code = newRescueCode();
    const p = await autrePage();
    await p.proteger({ code });
    await attendre(() => app.page === 'attente', 'l’attente');
    expect(cles().filter((c) => !c.startsWith('profil/'))).toEqual([]);
    const b = await pageProtegee(code);
    expect(b.ledger.categories.some((c) => c.id === 'ici')).toBe(true);
  });
});
