// @vitest-environment jsdom
/**
 * Harnais d'audit de #909, second fichier, hors registre : niveaux 2 et 3 — composé des tests du codeur, complétés. Ce que
 * disent et font les écrans de la protection (D107), sans navigateur ; le premier est `protection-909-harnais.test.ts`. Données inventées (D84).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { ecrireBudgetJson, exampleLedger } from '@tirelire/core';
import { contenu } from './baseEnMemoire';
import { app, attendre, cliquer, ouvrirLApplication, pause, rendu, rouvrirLApplication, saisir, t, tous } from './ecran';
import { lieuGarde, suivreLeProfil } from './garde';
import { aLaCategorie, bouton, categorie, deuxJeux, invite, page, presser, retenu } from './jeuxDEssai';
import { demandes, fenetre, passkeys, retirerLesPasskeys } from './passkeyDEssai';
import { appuyer, avis, base64, chaqueTestSurUnAppareilNeuf, CODE, h1, instantane, leCode, ouverte, PASSKEY, primaires, proteger, taper, VERROU, verrouillee } from './protectionDEssai';

chaqueTestSurUnAppareilNeuf();

describe('[niveau 2] #909 · la passkey, au premier lancement', () => {
  beforeEach(() => ouvrirLApplication('/', 'auVerrou'));

  it('3 · la passkey se demande chaque fois déverrouillée, sous la même valeur ; une déjà faite sert telle quelle', async () => {
    expect(page()).toContain('deux fois de suite');
    await appuyer('Créer ma passkey');
    const [creation] = demandes;
    expect(creation!.options['authenticatorSelection']).toMatchObject({ residentKey: 'required', userVerification: 'required' });
    await ouvrirLApplication('/', 'auVerrou');
    await appuyer('J’ai déjà Tirelire ailleurs');
    await appuyer('Prendre ma passkey sans rien demander au relais');
    expect(h1()).toBe(CODE);
    const choix = demandes.at(-1)!;
    expect([choix.quoi, choix.options['userVerification'], choix.options['allowCredentials'], passkeys.length]).toEqual(['get', 'required', undefined, 1]);
  });

  it('3 · le système ne rend le secret qu’en la redemandant : c’est cette passkey-là, et elle ouvre ensuite', async () => {
    fenetre.creer = 'apresCoup';
    await proteger();
    expect(demandes.map((d) => d.quoi)).toEqual(['create', 'get']);
    expect(base64(demandes[1]!.options['allowCredentials'][0].id)).toBe(base64(passkeys[0]!.id));
    await rouvrirLApplication('/', 'auVerrou');
    await appuyer('Ouvrir avec ma passkey');
    await ouverte();
  });

  it('5 · sans secret : dit, avec le nom de celle qui vient de naître pour rien ; choisie, aucun nom', async () => {
    fenetre.creer = 'sansSecret';
    await appuyer('Créer ma passkey');
    expect(t(document.querySelector('main .nom'))).toBe(passkeys[0]!.nom.replace(/\s+/g, ' '));
    expect(primaires()).toEqual(['Continuer avec un code']);
    await ouvrirLApplication('/', 'auVerrou');
    fenetre.donner = 'sansSecret';
    await appuyer('J’ai déjà Tirelire ailleurs');
    await appuyer('Prendre ma passkey sans rien demander au relais');
    expect(page()).toContain('ne donne pas à Tirelire de quoi protéger');
    expect(document.querySelector('main .nom')).toBeNull();
  });

  it('5 · la fenêtre annulée : dit ; recommencer, ou le code seul, jamais d’office', async () => {
    expect(bouton('Protéger par un code seul')).toBeUndefined();
    fenetre.creer = 'annule';
    await appuyer('Créer ma passkey');
    expect([h1(), primaires()]).toEqual([PASSKEY, ['Recommencer']]);
    expect(avis()).toContain('Recommencez');
    fenetre.creer = 'secret';
    await appuyer('Recommencer');
    expect(page()).not.toContain('l’unique moyen');
    await ouvrirLApplication('/', 'auVerrou');
    fenetre.creer = 'annule';
    await appuyer('Créer ma passkey');
    await appuyer('Protéger par un code seul');
    expect(page()).toContain('l’unique moyen');
  });

  it('3, 5 · en choisir une, la fenêtre annulée : recommencer le redemande, et n’en crée pas une autre', async () => {
    passkeys.push({ id: new Uint8Array(16).fill(7), nom: 'Tirelire d’un autre appareil' });
    fenetre.donner = 'annule';
    await appuyer('J’ai déjà Tirelire ailleurs');
    await appuyer('Prendre ma passkey sans rien demander au relais');
    expect(avis()).toContain('Recommencez');
    fenetre.donner = 'secret';
    await appuyer('Recommencer');
    expect([demandes.map((d) => d.quoi), passkeys.length, h1()]).toEqual([['get', 'get'], 1, CODE]);
  });

  it('5 · née, puis pas donnée : recommencer la redemande, sans en créer une autre', async () => {
    fenetre.creer = 'apresCoup';
    fenetre.donner = 'annule';
    await appuyer('Créer ma passkey');
    fenetre.donner = 'secret';
    await appuyer('Recommencer');
    expect([h1(), passkeys.length]).toEqual([CODE, 1]);
  });
});

describe('[niveau 3] #909 · l’écran du code', () => {
  beforeEach(() => ouvrirLApplication('/', 'auVerrou'));

  it('6 · le code, et ce qu’il faut en savoir ; le copier dit s’il a réussi', async () => {
    await appuyer('Créer ma passkey');
    expect(leCode()).toMatch(/^([0-9A-Z]{4}-){6}[0-9A-Z]{4}$/);
    for (const dit of ['Il ne se montrera plus', 'gestionnaire de mots de passe', 'Ne le donnez à personne', 'est perdu, sauf sur un autre appareil relié', 'Il ouvre aussi les fichiers que vous enregistrerez depuis cet appareil', 'Une copie enregistrée d’ici ne s’ouvrirait plus, elle aussi, que sur un autre appareil relié']) expect(page()).toContain(dit);
    await appuyer('Copier le code');
    expect(page()).toContain('Rien n’a été copié');
    const copies: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (x: string) => void copies.push(x) } });
    await appuyer('Copier le code');
    await attendre(() => page().includes('Code copié'));
    expect(copies).toEqual([leCode()]);
  });
});

describe('[niveau 2] #909 · ouvrir', () => {
  let code: string;
  beforeEach(async () => {
    await ouvrirLApplication('/', 'auVerrou');
    code = await proteger();
    categorie('foyer');
    await app.ecrireMaintenant();
    await rouvrirLApplication('/', 'auVerrou');
  });

  it('14 · une adresse qui arrive pendant que l’écran est verrouillé attend, n’est pas montrée, puis se lit une fois', async () => {
    const adresse = `#budget=${encodeURIComponent('pas un budget')}`;
    window.location.hash = adresse;
    await pause(60);
    await rendu();
    verrouillee();
    expect([window.location.hash, page().includes("Le budget de l'adresse")]).toEqual([adresse, false]);
    await taper(code);
    await ouverte();
    await attendre(() => page().includes("Le budget de l'adresse n'a pas été importé"), 'la lecture');
    expect(window.location.hash).toBe('');
  });

  it('13 · protégé par le code seul, ou sans passkey possible d’ici : le code, et l’écran le dit', async () => {
    retirerLesPasskeys();
    await rouvrirLApplication('/', 'auVerrou');
    expect([primaires(), !!bouton('Ouvrir avec ma passkey')]).toEqual([['Ouvrir avec le code'], false]);
    expect(page()).toContain('seul le code de secours');
    await taper(code);
    await ouverte();
    expect(aLaCategorie('foyer')).toBe(true);
  });

  it('15, 17 · le code en minuscules, avec des espaces, relu à la demande, par la touche Entrée ; la passkey n’est pas demandée', async () => {
    const champ = tous<HTMLInputElement>('main input[autocomplete="current-password"]')[0]!;
    expect(champ.type).toBe('password');
    tous<HTMLInputElement>('main .lisible input')[0]!.click();
    await rendu();
    expect(champ.type).toBe('text');
    await saisir(champ, ` ${code.toLowerCase().replaceAll('-', ' ')} `);
    champ.form!.requestSubmit();
    await ouverte();
    expect(demandes).toHaveLength(1);
    expect(aLaCategorie('foyer')).toBe(true);
  });

  it('18 · une nouvelle version prête se propose sur l’écran verrouillé', async () => {
    const { miseAJour } = await import('../src/lib/miseAJour.svelte');
    miseAJour.prete = true;
    await rendu();
    expect(page()).toContain('Une nouvelle version de Tirelire est prête');
    expect(!!bouton('Recharger')).toBe(true);
    miseAJour.prete = false;
  });

  it('19 · ouverte : un autre jeu, l’exemple, « Tout effacer », une restauration ne redemandent rien, et la même passkey ouvre ensuite', async () => {
    await taper(code);
    await ouverte();
    await suivreLeProfil({ code });
    await deuxJeux();
    expect(await app.ouvrirJeu('premier')).toBe(true);
    const copie = await app.exportBytes();
    await app.loadExample();
    await app.eraseAll();
    expect(aLaCategorie('foyer')).toBe(false);
    await app.importFile(copie);
    expect(aLaCategorie('foyer')).toBe(true);
    await app.ecrireMaintenant();
    await retenu();
    expect(app.page).toBe('active');
    expect(demandes).toHaveLength(1);
    await rouvrirLApplication('/', 'auVerrou');
    await appuyer('Ouvrir avec ma passkey');
    await ouverte();
    expect([app.jeux.length, aLaCategorie('foyer')]).toEqual([2, true]);
  });
});

describe('[niveau 2] #909 · ce qui attendait, et ce qui ne se lit pas', () => {
  let code: string;
  beforeEach(async () => {
    await ouvrirLApplication('/', 'auVerrou');
    code = await proteger();
  });

  it('24 · une saisie mise à l’abri illisible se signale une fois, sans rien bloquer', async () => {
    categorie('foyer');
    await app.ecrireMaintenant();
    await rouvrirLApplication('/', 'auVerrou');
    localStorage.setItem(`${lieuGarde().abri}abime`, 'n’importe quoi');
    await taper(code);
    await ouverte();
    await attendre(() => app.abriIllisible, 'le signal');
    await rendu();
    expect(page()).toMatch(/n’a pas pu être (?:relue|lue|reprise)/);
    expect(aLaCategorie('foyer')).toBe(true);
    await presser('J’ai vu');
    expect(app.abriIllisible).toBe(false);
    // Il reste jusqu'au prochain enregistrement (#908, point 23), et ne se dit plus ensuite.
    categorie('apres');
    await app.ecrireMaintenant();
    await rouvrirLApplication('/', 'auVerrou');
    await taper(code);
    await ouverte();
    await rendu();
    expect(app.abriIllisible).toBe(false);
  });

  it('23 · un jeu abîmé, seul : il se retire sur un geste confirmé, et l’écran dit ensuite ce qui est', async () => {
    categorie('foyer');
    await app.ecrireMaintenant();
    contenu().set(lieuGarde().fichier, (contenu().get(lieuGarde().fichier) as Uint8Array).slice(0, -5));
    await rouvrirLApplication('/', 'auVerrou');
    await taper(code);
    await attendre(() => !!app.error, 'le refus');
    await cliquer('Jeux de données');
    window.confirm = () => false;
    await presser("Effacer ces données et repartir d'un jeu vide");
    await pause();
    expect(app.ready).toBe(false);
    window.confirm = () => true;
    await presser("Effacer ces données et repartir d'un jeu vide");
    await attendre(() => app.ready, 'le jeu vide');
    await app.ecrireMaintenant();
    await rendu();
    expect(app.ledger.categories).toEqual([]);
    expect(page()).not.toMatch(/abîmé|Rien n’a été effacé/i);
  });

  it('25 · une autre page retient la base pendant un enregistrement : dit de la fermer, la saisie à l’abri, puis enregistrée d’elle-même [niveau 3]', async () => {
    await app.ecrireMaintenant();
    const figee = await new Promise<IDBDatabase>((fin) => {
      const r = indexedDB.open('tirelire');
      r.onsuccess = () => fin(r.result);
    });
    const change = indexedDB.open('tirelire', 99);
    change.onsuccess = () => change.result.close();
    await pause();
    categorie('foyer');
    for (let i = 0; i < 200 && !app.enregistrementRefuse; i++) await pause(50);
    await rendu();
    const m = t(document.querySelector('.refus-enregistrement'));
    expect(m).toMatch(/fermez les autres onglets.*à l’abri/);
    expect(m).not.toMatch(/navigateur les refuse|seront perdues/);
    const fermeture = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(fermeture);
    expect(fermeture.defaultPrevented, 'à l’abri : rien à confirmer').toBe(false);
    figee.close();
    for (let i = 0; i < 200 && app.enregistrementRefuse; i++) await pause(50);
    expect(app.enregistrementRefuse).toBe(false);
    await rouvrirLApplication('/', 'auVerrou');
    await taper(code);
    await ouverte();
    expect(aLaCategorie('foyer')).toBe(true);
  }, 30_000);

  it('14 · une invitation portée par l’adresse attend derrière le verrou, rechargement compris, puis se propose', async () => {
    const { texte } = await invite('ordinateur');
    await rouvrirLApplication(`/${texte.slice(texte.indexOf('#'))}`, 'auVerrou');
    await rouvrirLApplication(window.location.pathname + window.location.hash, 'auVerrou');
    verrouillee();
    expect(page()).not.toMatch(/Ordinateur|nvitation/);
    await taper(code);
    await ouverte();
    await attendre(() => page().includes('Invitation reçue'), 'l’invitation');
    expect([app.view, window.location.hash]).toEqual(['sync', '']);
  });
});

describe('[niveau 2] #909 · une adresse au premier lancement', () => {
  beforeEach(() => ouvrirLApplication('/', 'auVerrou'));

  it('14 · un budget porté par l’adresse attend la protection, puis le verrou, et se traite une fois', async () => {
    const l = { ...exampleLedger(), operations: [], subOperations: [], shortfallAnswers: [] };
    const adresse = `/#budget=${encodeURIComponent(JSON.stringify(ecrireBudgetJson({ ...l, categories: [{ ...l.categories[0]!, name: 'Budget inventé' }, ...l.categories.slice(1)] })))}`;
    await ouvrirLApplication(adresse, 'auVerrou');
    expect(h1()).toBe(PASSKEY);
    expect(page()).not.toContain('inventé');
    await proteger();
    await attendre(() => !!app.assistant && JSON.stringify(app.assistant).includes('inventé'), 'le budget de l’adresse');
    await rouvrirLApplication(adresse, 'auVerrou');
    await rouvrirLApplication(window.location.pathname + window.location.hash, 'auVerrou');
    expect(h1()).toBe(VERROU);
    expect(page()).not.toContain('inventé');
    await appuyer('Ouvrir avec ma passkey');
    await ouverte();
    await attendre(() => !!app.assistant && JSON.stringify(app.assistant).includes('inventé'), 'le budget de l’adresse');
  });
});
