// @vitest-environment jsdom
/**
 * #905 · ce que l'application enregistre est chiffré, et ce qu'on lui donne s'ouvre dans les deux formes : par les écrans,
 * sans navigateur. Chaque titre dit le point du « Fait quand ». Données inventées (D84).
 */
import { createInvitation, datasetFileKeys, fileKeyFromSecret, FORMAT_VERSION, newRescueCode, openSealedFile, readFileKind, sealFile, type FileKey } from '@tirelire/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { executer } from '../../../packages/core/bin/commandes';
import { differences, lire, type Lectures } from '../../../packages/core/test/formats-publies/lectures';
import { fichierDe, jsonDe, lignesDe, surLeDisque } from '../../../packages/core/test/formats-publies/verifier';
import { fichierV04 } from '../../../packages/core/test/version-precedente/projet';
import { contenu } from './baseEnMemoire';
import { app, attendre, codeDeSecours, ecran, ouvrirLApplication, pause, rendu, rouvrirLApplication, saisir, t, tous } from './ecran';
import { lieuGarde, poserLeJeu, toutGarde } from './garde';
import { aLaCategorie, bouton, categorie, deuxJeux, donner, page, presser, retenu } from './jeuxDEssai';
import { demandes, fenetre, installerLesPasskeys, passkeys, retirerLesPasskeys, secretDe } from './passkeyDEssai';
import { appuyer, autrePage, avis, base64, chaqueTestSurUnAppareilNeuf, deuxJeuxEnClair, h1, leCode, ouverte, proteger, remis, taper, VERROU } from './protectionDEssai';
import { sqlJs } from './salonDEssai';

vi.mock('../../../packages/core/bin/machine-page', async () => ({
  ...(await import('node:fs/promises')),
  ...(await import('node:path')),
  DEPOT: process.cwd(),
  dossierDAppel: () => process.cwd(),
}));

chaqueTestSurUnAppareilNeuf();

const VALEUR = new TextEncoder().encode('tirelire/passkey/prf/v1');
const TITRE = 'Ce fichier est chiffré';
const texte = (o: Uint8Array) => new TextDecoder().decode(o);
const octets = (s: string) => new TextEncoder().encode(s);
const parCode = (code: string): FileKey => ({ code: fileKeyFromSecret({ code }) });
const parPasskey = (n = 0): FileKey => ({ passkey: fileKeyFromSecret({ passkey: secretDe(passkeys[n]!, VALEUR) }) });
const ouvrirAvec = async (ferme: Uint8Array, cle: FileKey) => (await openSealedFile(ferme, [cle])).bytes;
const serruresDe = (ferme: Uint8Array) => (readFileKind(ferme) as { openers: string[] }).openers.sort();
const dernier = () => remis.at(-1)!.octets;
const remisApres = async (geste: () => Promise<unknown>) => {
  const n = remis.length;
  await geste();
  await attendre(() => remis.length > n, 'le fichier');
  return dernier();
};
const demande = () => tous('main section[aria-label="Ouvrir un fichier chiffré"]')[0];
const attendreLaDemande = () => attendre(() => !!demande() && !(demande()!.querySelector('button') as HTMLButtonElement).disabled, 'la demande');
const taperDansLaDemande = async (code: string) => {
  await saisir(demande()!.querySelector<HTMLInputElement>('input[autocomplete="current-password"]')!, code);
  await presser('Ouvrir avec le code');
};
const ditLaPage = (dit: string | RegExp) => attendre(() => (typeof dit === 'string' ? page().includes(dit) : dit.test(page())), String(dit));
const sansRequete = () => vi.spyOn(globalThis, 'fetch');

/** Le fichier d'un autre appareil : un jeu à lui, qui porte la catégorie « ailleurs », et ce qui le ferme. */
async function dAilleurs(cles?: FileKey[]) {
  const { LedgerStore } = await import('@tirelire/core');
  const store = await LedgerStore.create({ sqlJs, siteId: 'cccccccccccc' });
  store.upsert('categories', { id: 'ailleurs', name: 'Catégorie ailleurs', nature: 'expense' });
  const code = newRescueCode();
  const clair = store.export();
  return { code, clair, ferme: octets(await sealFile(clair, cles ?? [parCode(code)])) };
}

describe('[niveau 4] #905 · enregistrer', () => {
  /** Ouvre l'application protégée par la passkey et le code ; rend le code. */
  const avecPasskey = async () => {
    await ouvrirLApplication('/', 'auVerrou');
    return proteger();
  };

  it('1, 2, 5, 16 · Réglages et le rappel : chiffré, par le code, la passkey et la clé du jeu, daté ; ouvert, les octets d’avant', async () => {
    const code = await avecPasskey();
    categorie('foyer');
    createInvitation(app.store);
    const appels = sansRequete();
    await ecran('Réglages');
    const attendu = app.store.export();
    const ferme = await remisApres(() => presser('Enregistrer une copie'));
    expect(remis[0]!.nom).toMatch(/^tirelire-\d{4}-\d\d-\d\d\.tirelire$/);
    expect(serruresDe(ferme)).toEqual(['code', 'jeu', 'passkey']);
    for (const cle of [parCode(code), parPasskey(), datasetFileKeys(app.store)[0]!]) expect(base64(await ouvrirAvec(ferme, cle))).toBe(base64(attendu));
    expect(texte(ferme)).not.toMatch(/foyer|SQLite/);
    expect(app.sauvegarde).toBeDefined();
    expect(appels).not.toHaveBeenCalled();
    expect(page()).not.toMatch(/SQLite|xporter le/);
  });

  it('2 · ouverte par le code, elle ferme aussi par la passkey', async () => {
    const code = await avecPasskey();
    await rouvrirLApplication('/', 'auVerrou');
    await taper(code);
    await ouverte();
    const ferme = await remisApres(() => app.saveBackup());
    expect(serruresDe(ferme)).toEqual(['code', 'passkey']);
    await ouvrirAvec(ferme, parPasskey());
  });

  it('2 · rien ne peut le fermer : rien n’est remis ni daté, cela se dit', async () => {
    await avecPasskey();
    categorie('foyer');
    ((await import('../src/lib/profil')).profilOuvert() as { fichiers?: unknown }).fichiers = undefined;
    await ecran('Réglages');
    await presser('Enregistrer une copie');
    await ditLaPage('Ce fichier ne s’enregistre pas');
    expect([remis.length, app.sauvegarde]).toEqual([0, undefined]);
    // Le jeu a une clé : elle suffit.
    createInvitation(app.store);
    expect(serruresDe(await remisApres(() => presser('Enregistrer une copie')))).toEqual(['jeu']);
    await rendu();
    expect(page()).not.toContain('Ce fichier ne s’enregistre pas');
  });

  it('1, 4 · un format refusé, et le format 11 : tels quels, avec la clé du jeu, et ce qui les rouvrira', async () => {
    for (const [clair, geste, dit, nom] of [
      [octets('ceci n’est pas une base'), 'Enregistrer ces données telles quelles', 'seule une version de Tirelire qui lit leur format, et les fichiers chiffrés, la rouvrira', /^tirelire-ancien-format\.tirelire$/],
      [fichierV04(), 'Enregistrer une copie', 's\'ouvre avec cette version de Tirelire, pas avec l\'ancienne', /^tirelire-v0\.4-.*\.tirelire$/],
    ] as Array<[Uint8Array, string, string, RegExp]>) {
      const code = await avecPasskey();
      createInvitation(app.store);
      await app.ecrireMaintenant();
      await retenu();
      poserLeJeu({ fichier: clair, marque: 'autre' });
      await rouvrirLApplication('/', 'auVerrou');
      await taper(code);
      await ouverte();
      await ditLaPage(dit);
      expect(page()).not.toContain('à ouvrir avec Tirelire');
      const ferme = await remisApres(() => presser(geste));
      expect(remis.at(-1)!.nom).toMatch(nom);
      expect(serruresDe(ferme)).toEqual(['code', 'jeu', 'passkey']);
      expect(base64(await ouvrirAvec(ferme, parCode(code)))).toBe(base64(clair));
      passkeys.length = 0;
    }
  });

  it('2 · un jeu dont l’état ne se lit pas s’enregistre avec les autres clés', async () => {
    const code = await avecPasskey();
    await app.ecrireMaintenant();
    await retenu();
    poserLeJeu({ fichier: octets('ceci n’est pas une base'), marque: 'autre' });
    contenu().set(lieuGarde().instance, new Uint8Array([1, 2, 3]));
    await rouvrirLApplication('/', 'auVerrou');
    await taper(code);
    await attendre(() => app.page === 'active' && (!!app.error || !!app.refused), 'l’ouverture');
    if (app.refused) expect(serruresDe(await remisApres(() => app.copierLeRefus()))).toEqual(['code', 'passkey']);
    expect(await app.clesPourFermer()).toHaveLength(2);
  });

  it('1 · le brouillon de l’assistant : chiffré, et repris par le même écran sans rien demander', async () => {
    const code = await avecPasskey();
    app.go('wizard');
    await rendu();
    const budget = texte(surLeDisque('budget-11/budget.json')!);
    expect(app.importerBudget(budget).ok).toBe(true);
    await rendu();
    await presser('Enregistrer ce brouillon (JSON)').catch(() => undefined);
    await attendre(() => remis.length > 0, 'le brouillon');
    const ferme = await dernier();
    expect(remis[0]!.nom).toMatch(/^tirelire-budget-.*\.tirelire$/);
    const clair = await ouvrirAvec(ferme, parCode(code));
    expect(readFileKind(clair).kind).toBe('budget');
    expect(texte(clair).endsWith('}\n')).toBe(true);
    await ditLaPage('Il est chiffré');
    app.abandonnerAssistant();
    app.switchTab('more');
    app.go('importBudget');
    await rendu();
    await donner('Un fichier de votre appareil', ferme);
    await attendre(() => app.view === 'wizard', 'l’assistant');
    expect(demandes.filter((d) => d.quoi === 'get')).toEqual([]);
  });
});

describe('[niveau 4] #905 · la copie avant de protéger', () => {
  it('3 · le code et la passkey reçus l’ouvrent, sans avoir protégé ; protégé ailleurs, le message dit de garder ce code', async () => {
    await deuxJeuxEnClair();
    await appuyer('Créer ma passkey');
    const code = leCode();
    expect(page()).toContain('Il ouvre aussi les fichiers que vous enregistrerez depuis cet appareil');
    await appuyer('J’ai gardé ce code');
    expect(page()).toContain('même si vous vous arrêtez ici, avant de protéger');
    await appuyer('Enregistrer une copie de « Jeu 1 »');
    const ferme = await dernier();
    expect(readFileKind(await ouvrirAvec(ferme, parCode(code))).kind).toBe('dataset');
    await ouvrirAvec(ferme, parPasskey());
    const autre = await autrePage();
    await autre.proteger({ code: newRescueCode() });
    await appuyer('Protéger mes données');
    expect(h1()).toBe(VERROU);
    expect(avis()).toContain('Gardez-le pour cette copie');
    expect(avis()).not.toContain('ne le gardez pas');
  });

  it('3 · sans copie, il dit encore de ne pas le garder', async () => {
    await deuxJeuxEnClair();
    await appuyer('Créer ma passkey');
    await appuyer('J’ai gardé ce code');
    await (await autrePage()).proteger({ code: newRescueCode() });
    await appuyer('Protéger mes données');
    expect(avis()).toContain('ne le gardez pas');
  });
});

describe('[niveau 4] #905 · ouvrir', () => {
  beforeEach(async () => {
    retirerLesPasskeys();
    await ouvrirLApplication();
    installerLesPasskeys();
    categorie('foyer');
    await app.ecrireMaintenant();
  });
  const donnerDansReglages = async (o: Uint8Array) => {
    await ecran('Réglages');
    await donner('Importer un fichier', o);
  };

  it('7, 9 · sa propre copie se restaure sans rien demander, avec la confirmation, et sans avertissement', async () => {
    const ferme = await remisApres(() => app.saveBackup());
    categorie('apres');
    const questions: string[] = [];
    window.confirm = (m) => (questions.push(String(m)), true);
    await donnerDansReglages(ferme);
    await ditLaPage('Fichier importé.');
    expect([aLaCategorie('foyer'), aLaCategorie('apres'), questions.length, app.fichierEnClair, !!demande()]).toEqual([true, false, 1, false, false]);
  });

  it('7, 9 · la clé d’un jeu tenu, qui n’est pas ouvert, suffit ; le jeu est dit déjà tenu', async () => {
    createInvitation(app.store);
    await app.ecrireMaintenant();
    const ferme = octets(await sealFile(app.store.export(), datasetFileKeys(app.store)));
    await deuxJeux();
    await donnerDansReglages(ferme);
    await ditLaPage('Vous tenez déjà ces données');
    expect(demande()).toBeUndefined();
  });

  it('8, 9, 10 · un fichier d’ailleurs : la demande, un mauvais code qui reste tapé, puis le bon, et rien de la protection ne change', async () => {
    const { code, clair, ferme } = await dAilleurs();
    const appels = sansRequete();
    const garde = () => [...contenu()].filter(([c]) => /\/(cle|fichiers)$/.test(String(c))).map(([, v]) => JSON.stringify(v));
    const protection = garde();
    await donnerDansReglages(ferme);
    await attendreLaDemande();
    for (const dit of [TITRE, 'l’appareil qui l’a enregistré', 'Ce n’est pas forcément le code d’ici', 'invitez-la']) expect(t(demande())).toContain(dit);
    expect(bouton('Ouvrir avec la passkey')).toBeUndefined();
    await taperDansLaDemande(codeDeSecours);
    await ditLaPage('Ce code n’ouvre pas ce fichier');
    expect(demande()!.querySelector<HTMLInputElement>('input[autocomplete="current-password"]')!.value).toBe(codeDeSecours);
    await taperDansLaDemande('court');
    await ditLaPage('ce n’est pas un code de secours de Tirelire');
    expect(aLaCategorie('foyer')).toBe(true);
    await taperDansLaDemande(` ${code.toLowerCase().replaceAll('-', ' ')} `);
    await ditLaPage('Ce fichier porte d\'autres données');
    expect(demande()).toBeUndefined();
    await presser('Ouvrir à côté');
    await attendre(() => aLaCategorie('ailleurs'), 'le jeu');
    expect(app.fichierEnClair).toBe(false);
    expect(differences(lignesDe(sqlJs, clair), lignesDe(sqlJs, app.store.export()), { exact: true })).toEqual([]);
    expect(garde()).toEqual(protection);
    expect(appels).not.toHaveBeenCalled();
    expect(JSON.stringify([toutGarde(), { ...localStorage }, { ...sessionStorage }, location.href])).not.toContain(code);
  });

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

  it('13 · un jeu en clair s’ouvre, et le dit une fois ; la copie chiffrée le fait partir', async () => {
    const { clair } = await dAilleurs();
    await ecran('Jeux de données');
    await presser('Créer un jeu de données');
    await donner('Créer depuis un fichier', clair);
    await attendre(() => aLaCategorie('ailleurs'), 'le jeu');
    await ditLaPage('n’est pas chiffré');
    expect(page()).toContain('Tirelire ne peut pas l’effacer');
    const ferme = await remisApres(() => presser('Enregistrer une copie chiffrée'));
    expect(readFileKind(ferme).kind).toBe('sealed');
    await attendre(() => !page().includes('Le fichier que vous venez d’ouvrir'), 'la fin');
    await donnerDansReglages(clair);
    await ditLaPage('Fichier importé.');
    expect(tous('main [role="status"]').filter((e) => t(e).includes('n’est pas chiffré'))).toHaveLength(1);
    await presser('J’ai vu');
    expect(page()).not.toContain('Le fichier que vous venez d’ouvrir');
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

  it('18 · les références : en clair de la v0.5, et chiffrées par chaque serrure, avec leurs chiffres', async () => {
    const cles = jsonDe<{ code: string; passkey: string; jeu: string }>(surLeDisque, 'enveloppe-1/cles.json');
    const chiffree = surLeDisque('enveloppe-1/jeu.tirelire')!;
    const clair = fichierDe(sqlJs, 17);
    const { luLe, lectures } = jsonDe<Lectures>(surLeDisque, `fichier-${FORMAT_VERSION}/lectures.json`);
    const verifier = async () => {
      const voulues = ['soldes', 'plan', 'operations'];
      const lu = await lire(app.store.export(), executer, luLe, Object.fromEntries(voulues.map((n) => [n, lectures[n]!.commande])));
      for (const n of voulues) expect(differences(lectures[n]!.rendu, lu.lectures[n]!.rendu, { exact: false }), n).toEqual([]);
    };
    const remplacer = async (o: Uint8Array, ouvre?: () => Promise<void>) => {
      await app.eraseAll();
      await ecran('Réglages');
      await donner('Importer un fichier', o);
      if (ouvre) {
        await attendreLaDemande();
        await ouvre();
      }
      await attendre(() => !!bouton('Remplacer les données ouvertes') || page().includes('Fichier importé.'), 'le fichier');
      if (bouton('Remplacer les données ouvertes')) await presser('Remplacer les données ouvertes');
      await attendre(() => app.ledger.operations.length > 30, 'les données');
      await verifier();
      app.switchTab('plan');
      await rendu();
    };
    await remplacer(clair);
    await remplacer(chiffree, () => taperDansLaDemande(cles.code));
    vi.spyOn(navigator.credentials, 'get').mockResolvedValue({ rawId: new ArrayBuffer(1), getClientExtensionResults: () => ({ prf: { results: { first: new Uint8Array(Buffer.from(cles.passkey, 'base64url')) } } }) } as never);
    await remplacer(chiffree, () => presser('Ouvrir avec la passkey'));
    // Par la clé du jeu, que l'application tient : rien n'est demandé.
    const jeux = [{ jeu: cles.jeu }];
    vi.spyOn(app, 'clesPourOuvrir').mockResolvedValue(jeux);
    await remplacer(chiffree);
  });
});

describe('[niveau 4] #905 · ce qui se dit ailleurs', () => {
  it('14 · l’écran verrouillé dit où une copie se rouvre', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    await proteger();
    await rouvrirLApplication('/', 'auVerrou');
    const perdu = t(document.querySelector('main details'));
    expect(perdu).toContain('sans passkey ni code, elle ne s’ouvre plus que sur un autre appareil relié');
    expect(perdu).toContain('elle se rouvre toujours');
  });

  it('6 · le choix de fichier laisse prendre un .tirelire ; sur Android, il ne filtre rien', async () => {
    retirerLesPasskeys();
    await ouvrirLApplication();
    await ecran('Réglages');
    const filtre = () => tous<HTMLInputElement>('main input[type="file"]')[0]!.getAttribute('accept');
    expect(filtre()).toBe('.tirelire,.sqlite,.db,application/x-sqlite3');
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Linux; Android 14) Chrome/140');
    app.switchTab('plan');
    await rendu();
    await ecran('Réglages');
    expect(filtre()).toBeNull();
  });
});
