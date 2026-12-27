// @vitest-environment jsdom
/**
 * Harnais d'audit de #905, deuxième fichier, hors registre : niveaux 2 et 3 — composé des tests du codeur, complétés. Ce qui n'ouvre pas, ce que
 * l'on oublie, les autres endroits où un fichier se donne, et les textes. Le premier est `fichiers-chiffres-905-harnais.test.ts`. Données inventées (D84).
 */
import { newRescueCode, sealFile, type FileKey } from '@tirelire/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { surLeDisque } from '../../../packages/core/test/formats-publies/verifier';
import { app, attendre, ecran, pause, rendu, saisir, t, tous } from './ecran';
import { attendreLaDemande, avecLeCodeSeul, dAilleurs, demande, ditLaPage, donnerDansReglages, octets, parCode, parPasskey, taperDansLaDemande, texte, VALEUR } from './fichiersChiffresDEssai';
import { aLaCategorie, bouton, donner, page, presser } from './jeuxDEssai';
import { fenetre } from './passkeyDEssai';
import { chaqueTestSurUnAppareilNeuf } from './protectionDEssai';

chaqueTestSurUnAppareilNeuf();
beforeEach(avecLeCodeSeul);

describe('[niveau 2] #905 · ouvrir un fichier donné', () => {
  it('8, 10 · la passkey : annulée, sans secret, une autre, puis la bonne', async () => {
    await navigator.credentials.create({ publicKey: { user: { name: 'autre' }, extensions: { prf: { eval: { first: VALEUR } } } } } as never);
    await navigator.credentials.create({ publicKey: { user: { name: 'bonne' }, extensions: { prf: { eval: { first: VALEUR } } } } } as never);
    const { ferme } = await dAilleurs([parPasskey(1), parCode(newRescueCode())]);
    await donnerDansReglages(ferme);
    await attendreLaDemande();
    expect(tous('main section button.primary').map(t)).toEqual(['Ouvrir avec la passkey']);
    fenetre.donner = 'annule';
    await presser('Ouvrir avec la passkey');
    await ditLaPage('la fenêtre s’est fermée');
    fenetre.donner = 'sansSecret';
    await presser('Ouvrir avec la passkey');
    await ditLaPage('ne donne pas à Tirelire de quoi ouvrir');
    fenetre.donner = 'secret';
    await presser('Ouvrir avec la passkey');
    await ditLaPage('Cette passkey n’ouvre pas ce fichier');
    fenetre.laquelle = 1;
    await presser('Ouvrir avec la passkey');
    await ditLaPage('Ce fichier porte d\'autres données');
  });

  it('10 · abîmé, ou plus récent : dit, sans rien demander', async () => {
    const { ferme } = await dAilleurs();
    for (const [o, dit] of [
      [ferme.slice(0, 200), 'est abîmé'],
      [octets(texte(ferme).replace('"v":1', '"v":2')), 'version plus récente'],
    ] as Array<[Uint8Array, string]>) {
      await donnerDansReglages(o);
      await ditLaPage(dit);
      expect(demande()).toBeUndefined();
    }
    expect(aLaCategorie('foyer')).toBe(true);
  });

  it('11 · un budget pour un jeu, et l’inverse, en clair et chiffrés', async () => {
    const budget = surLeDisque('budget-11/budget.json')!;
    const cle = await app.clesPourFermer();
    for (const o of [budget, octets(await sealFile(budget, cle))]) {
      await ecran('Jeux de données');
      await donnerDansReglages(o);
      await ditLaPage('Ce fichier porte un budget, pas un jeu de données');
    }
    const jeu = app.store.export();
    for (const o of [jeu, octets(await sealFile(jeu, cle))]) {
      app.switchTab('more');
      app.go('importBudget');
      await rendu();
      await donner('Un fichier de votre appareil', o);
      await ditLaPage('Ce fichier porte un jeu de données, pas un budget');
      expect(app.assistant).toBeUndefined();
    }
  });

  it('12 · renoncer, donner un autre fichier ou quitter l’écran oublie le fichier et ce qui était en cours', async () => {
    const { code, ferme } = await dAilleurs();
    await donnerDansReglages(ferme);
    await attendreLaDemande();
    await saisir(demande()!.querySelector<HTMLInputElement>('input[autocomplete="current-password"]')!, code);
    await presser('Renoncer');
    expect(demande()).toBeUndefined();
    await donner('Importer un fichier', ferme);
    await attendreLaDemande();
    expect(demande()!.querySelector<HTMLInputElement>('input[autocomplete="current-password"]')!.value).toBe('');
    // Le bon code part, et l'écran est quitté aussitôt : rien ne s'ouvre.
    await saisir(demande()!.querySelector<HTMLInputElement>('input[autocomplete="current-password"]')!, code);
    bouton('Ouvrir avec le code')!.click();
    app.switchTab('plan');
    await rendu();
    await pause(100);
    await ecran('Réglages');
    expect(demande()).toBeUndefined();
    expect(page()).not.toContain('Ce fichier porte');
  });

  it('6, 8 · Jeux de données : la demande, puis le jeu', async () => {
    const { code, ferme } = await dAilleurs();
    await ecran('Jeux de données');
    await presser('Créer un jeu de données');
    await donner('Créer depuis un fichier', ferme);
    await attendreLaDemande();
    expect(app.jeux).toHaveLength(1);
    await taperDansLaDemande(code);
    await attendre(() => aLaCategorie('ailleurs'), 'le jeu');
    expect([app.jeux.length, app.fichierEnClair]).toEqual([2, false]);
  });

  it('6, 9 · un budget chiffré, collé ou par l’adresse', async () => {
    const budget = surLeDisque('budget-11/budget.json')!;
    const code = newRescueCode();
    const ferme = await sealFile(budget, [parCode(code)]);
    app.switchTab('more');
    app.go('importBudget');
    await rendu();
    await saisir(document.querySelector<HTMLTextAreaElement>('main textarea') as unknown as HTMLInputElement, ferme);
    await presser('Importer ce texte');
    await attendreLaDemande();
    await taperDansLaDemande(code);
    await attendre(() => app.view === 'wizard', 'l’assistant');
    expect(app.fichierEnClair).toBe(false);
    app.abandonnerAssistant();
    app.switchTab('plan');
    // Par l'adresse : la même demande, sur le même écran ; une clé d'ici n'en demande aucune.
    for (const [cles, demandee] of [[[parCode(code)], true], [await app.clesPourFermer(), false]] as Array<[FileKey[], boolean]>) {
      window.location.hash = `#budget=${encodeURIComponent(await sealFile(budget, cles))}`;
      window.dispatchEvent(new Event('hashchange'));
      if (demandee) {
        await attendreLaDemande();
        expect(window.location.hash).toBe('');
        await taperDansLaDemande(code);
      }
      await attendre(() => app.view === 'wizard' && !!app.assistant, 'l’assistant');
      app.abandonnerAssistant();
      app.switchTab('plan');
      await rendu();
    }
  });
});

describe('[niveau 3] #905 · ce que les écrans disent et laissent choisir', () => {
  it('6 · le choix de fichier laisse prendre un .tirelire ; sur Android, il ne filtre rien', async () => {
    await ecran('Réglages');
    const filtre = () => tous<HTMLInputElement>('main input[type="file"]')[0]!.getAttribute('accept');
    expect(filtre()).toBe('.tirelire,.sqlite,.db,application/x-sqlite3');
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Linux; Android 14) Chrome/140');
    app.switchTab('plan');
    await rendu();
    await ecran('Réglages');
    expect(filtre()).toBeNull();
  });

  it('15 · Réglages, Jeux de données et l’import d’un budget disent ce qui ouvre une copie, sans parler de SQLite ni d’exporter un fichier', async () => {
    await ecran('Réglages');
    for (const dit of ['Elle est chiffrée', 'votre passkey ou le code de secours de cet appareil l\'ouvre', 'La sauvegarde la plus sûre est un second appareil relié']) expect(page()).toContain(dit);
    const lus = [page()];
    await ecran('Jeux de données');
    lus.push(page());
    app.switchTab('more');
    app.go('importBudget');
    await rendu();
    lus.push(page());
    for (const lu of lus) expect(lu).not.toMatch(/SQLite|exporte[rz] (?:le |un |votre )?fichier/i);
  });
});
