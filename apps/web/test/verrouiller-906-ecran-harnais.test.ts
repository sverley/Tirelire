// @vitest-environment jsdom
/**
 * Harnais d'audit de #906, second fichier, hors registre : niveaux 2 à 4 — composé des tests du codeur, complétés. Le réglage du
 * délai, ce que l'écran verrouillé dit, et la proposition après le code, sans navigateur. Chaque titre dit le point du « Fait quand »
 * qu'il tranche. Le reste est dans `verrouiller-906-harnais.test.ts`. Données inventées (D84).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { contenu, pannes } from './baseEnMemoire';
import { app, attendre, avancer, ecran, ouvrirLApplication, passerLeVerrou, rendu, rouvrirLApplication, saisir, t } from './ecran';
import { attendreLaDemande, avecPasskey, dAilleurs, demande, donnerDansReglages } from './fichiersChiffresDEssai';
import { bouton, deuxJeux, presser } from './jeuxDEssai';
import { appuyer, chaqueTestSurUnAppareilNeuf, instantane, ouverte, taper } from './protectionDEssai';
import { appuyerIci, delai, ecouler, estVerrouillee, FERMEE, geste, libreDeRefaire, profilTenu, refaire, refaireParLeCodeSeul, reglages, remettreLHeure, secondePage, section, visible } from './verrouillerDEssai';

const propose = () => t(document.body).includes('Si votre passkey est perdue');

describe('[niveau 2] #906 · le réglage, et ce que l’écran verrouillé dit', () => {
  chaqueTestSurUnAppareilNeuf();
  afterEach(remettreLHeure);

  it('1, 2 · la section dit par quoi l’appareil s’ouvre ; quinze minutes, ou celui qu’on choisit, retrouvé après un rechargement', async () => {
    const code = await avecPasskey();
    await reglages();
    expect(section()).toContain('par votre passkey, ou par votre code de secours');
    expect([app.delai, delai().value, [...delai().options].map((o) => o.value)]).toEqual([15, '15', ['1', '5', '15', '60', '0']]);
    await saisir(delai(), '5');
    await attendre(() => app.delai === 5, 'le délai');
    await ecouler(4);
    expect(app.verrouillee).toBe(false);
    geste();
    await ecouler(5);
    expect(estVerrouillee()).toEqual(FERMEE);
    await rouvrirLApplication('/', 'auVerrou');
    await taper(code);
    await ouverte();
    expect(app.delai).toBe(5);
    await reglages();
    await saisir(delai(), '0');
    await attendre(() => app.delai === 0, 'le délai');
    expect(section()).toContain('restée en arrière-plan se rouvre alors sans rien demander');
    await ecouler(600);
    expect(app.verrouillee).toBe(false);
  });

  it('1 · protégé par le code seul, elle le dit ; 2 · refusé, le choix se dit non enregistré et l’ancien vaut ; illisible, quinze minutes', async () => {
    await avecPasskey();
    await refaireParLeCodeSeul();
    expect(section()).toContain('par votre code de secours seul');
    pannes.ecriture = (c) => c.endsWith('/reglages');
    await saisir(delai(), '1');
    await attendre(() => section().includes('le délai n’a pas changé'), 'le refus');
    expect([app.delai, delai().value]).toEqual([15, '15']);
    pannes.ecriture = undefined;
    await saisir(delai(), '60');
    await attendre(() => app.delai === 60, 'le délai');
    contenu().set(`profil/${(await profilTenu()).id}/reglages`, new Uint8Array(9));
    await app.relireLaProtection();
    expect(app.delai).toBe(15);
  });

  it('2 · choisi, le délai vaut aussitôt dans l’autre page', async () => {
    const autre = await secondePage(await avecPasskey());
    await app.changerLeDelai(60);
    await attendre(() => autre.delai === 60, 'le délai de l’autre page');
    await app.changerLeDelai(0);
    await attendre(() => autre.delai === 0, 'le délai de l’autre page');
  });

  it('3 · au profil : un autre jeu, tout effacer, l’exemple, une restauration et la protection refaite le gardent ; il est gardé chiffré, dans aucun fichier', async () => {
    await avecPasskey();
    await app.changerLeDelai(5);
    const fichier = app.store.export();
    await app.eraseAll();
    await app.loadExample();
    await app.importFile(fichier);
    await deuxJeux();
    await refaire();
    expect(app.delai).toBe(5);
    await app.relireLaProtection();
    expect(app.delai).toBe(5);
    const { base } = instantane();
    const cle = `profil/${(await profilTenu()).id}/reglages`;
    expect(base.filter(([c]) => c === cle)).toHaveLength(1);
    expect(Buffer.from(contenu().get(cle) as Uint8Array).toString('latin1')).not.toContain('delai');
    expect(Buffer.from(app.store.export()).toString('latin1')).not.toContain('"delai"');
  });

  it('6 · une fenêtre de passkey ne laisse pas la page se verrouiller ; le délai repart quand elle se ferme', async () => {
    await avecPasskey();
    await reglages();
    await appuyerIci('Refaire la protection…');
    await appuyerIci('Continuer');
    let rendre!: () => void;
    const vraie = navigator.credentials.create.bind(navigator.credentials);
    vi.spyOn(navigator.credentials, 'create').mockImplementation(async (o) => {
      await new Promise<void>((r) => (rendre = r));
      return vraie(o);
    });
    await presser('Créer ma passkey');
    await ecouler(40);
    expect(app.verrouillee).toBe(false);
    rendre();
    await libreDeRefaire();
    await rendu();
    await ecouler(14);
    expect([app.verrouillee, app.refaire.etape]).toEqual([false, 'code']);
    await ecouler(1);
    expect(app.verrouillee).toBe(true);
  });

  it('11 · une nouvelle version : verrouillée, elle demande d’ouvrir d’abord ; ouverte, elle se propose', async () => {
    const code = await avecPasskey();
    const { miseAJour } = await import('../src/lib/miseAJour.svelte');
    miseAJour.prete = true;
    await ecouler();
    expect(visible()).toContain('Ouvrez d’abord Tirelire');
    expect(visible()).not.toContain('Recharger');
    await taper(code);
    expect(visible()).toContain('Recharger');
    miseAJour.prete = false;
  });

  it('14 · l’assistant se retrouve à la même étape, avec son brouillon', async () => {
    await avecPasskey();
    app.go('wizard');
    await rendu();
    await avancer();
    const champ = document.querySelector<HTMLInputElement>('.ouvert main input:not([type]), .ouvert main input[type="text"]')!;
    champ.value = 'Compte à moitié';
    champ.dispatchEvent(new Event('input', { bubbles: true }));
    await rendu();
    const assistant = () => t(document.querySelector('.ouvert main'));
    const voulu = assistant();
    await ecouler();
    expect(visible()).not.toContain('Construire mon budget');
    await appuyer('Ouvrir avec ma passkey');
    expect([app.verrouillee, app.view, assistant(), champ.isConnected && champ.value]).toEqual([false, 'wizard', voulu, 'Compte à moitié']);
  });

  it('14 · un fichier qui attend son secret l’attend encore', async () => {
    const code = await avecPasskey();
    const { ferme } = await dAilleurs();
    await donnerDansReglages(ferme);
    await attendreLaDemande();
    await ecouler();
    expect(estVerrouillee()).toEqual(FERMEE);
    await taper(code);
    expect(!!demande()).toBe(true);
  });
});

describe('[niveau 3] #906 · ouvert par le code', () => {
  chaqueTestSurUnAppareilNeuf();
  afterEach(remettreLHeure);

  it('26 · propose de refaire, mène à « Protection », se ferme jusqu’au prochain chargement ; par la passkey, rien', async () => {
    const code = await avecPasskey();
    expect(propose()).toBe(false);
    await ecouler();
    await appuyer('Ouvrir avec ma passkey');
    expect(propose()).toBe(false);
    await ecouler();
    await taper(code);
    expect(propose()).toBe(true);
    await presser('Voir la protection');
    expect(app.view).toBe('settings');
    await presser('Fermer');
    expect(propose()).toBe(false);
    await ecouler();
    await taper(code);
    expect(propose()).toBe(false);
    await rouvrirLApplication('/', 'auVerrou');
    await taper(code);
    await ouverte();
    await rendu();
    expect(propose()).toBe(true);
  });

  it('26 · protégé par le code seul, rien', async () => {
    await avecPasskey();
    const code = await refaireParLeCodeSeul();
    await ecouler();
    expect(bouton('Ouvrir avec ma passkey')).toBeUndefined();
    await taper(code);
    expect(propose()).toBe(false);
  });
});

describe('[niveau 4] #906 · l’entrée commune des tests', () => {
  afterEach(remettreLHeure);

  it('28 · l’entrée commune des tests rouvre une page verrouillée', async () => {
    await ouvrirLApplication();
    await ecouler();
    expect(app.verrouillee).toBe(true);
    await passerLeVerrou();
    expect(app.verrouillee).toBe(false);
  });
});
