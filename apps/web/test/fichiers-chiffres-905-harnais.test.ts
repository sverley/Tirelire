// @vitest-environment jsdom
/**
 * Harnais d'audit de #905, premier fichier : I7, C5 et C8, niveaux 0 et 1, au registre — composé des tests du codeur, complétés.
 * Ce que l'application enregistre est chiffré, et ce qu'on lui donne s'ouvre dans les deux formes, par les écrans, sans navigateur. Chaque
 * titre dit le point du « Fait quand » qu'il tranche. Les niveaux 2 et 3 sont dans `fichiers-chiffres-905-ecran-harnais.test.ts` ; ce qui
 * demande une vraie page, dans `navigateur/fichiers-chiffres-905-harnais.test.ts`. Données inventées (D84).
 */
import { datasetFileKeys, newRescueCode, readFileKind, sealFile, type FileKey } from '@tirelire/core';
import { dansSonJeu } from './jeuDEssai';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { executer } from '../../../packages/core/bin/commandes';
import { differences, lire, type Lectures } from '../../../packages/core/test/formats-publies/lectures';
import { fichierDe, jsonDe, lignesDe, surLeDisque } from '../../../packages/core/test/formats-publies/verifier';
import { fichierV04 } from '../../../packages/core/test/version-precedente/projet';
import { contenu } from './baseEnMemoire';
import { app, attendre, codeDeSecours, ecran, ouvrirLApplication, rendu, rouvrirLApplication, saisir, t, tous } from './ecran';
import { attendreLaDemande, avecLeCodeSeul, avecPasskey, dAilleurs, demande, dernier, ditLaPage, donnerDansReglages, octets, ouvrirAvec, parCode, parPasskey, remisApres, sansRequete, serruresDe, taperDansLaDemande, texte, TITRE, verifierQuIlEstChiffre } from './fichiersChiffresDEssai';
import { poserLeJeu, toutGarde } from './garde';
import { aLaCategorie, bouton, categorie, cleDe, deuxJeux, donner, page, presser, retenu } from './jeuxDEssai';
import { demandes, passkeys } from './passkeyDEssai';
import { appuyer, autrePage, avis, base64, chaqueTestSurUnAppareilNeuf, deuxJeuxEnClair, h1, leCode, ouverte, proteger, remis, taper, VERROU } from './protectionDEssai';
import { sqlJs } from './salonDEssai';

vi.mock('../../../packages/core/bin/machine-page', async () => ({
  ...(await import('node:fs/promises')),
  ...(await import('node:path')),
  DEPOT: process.cwd(),
  dossierDAppel: () => process.cwd(),
}));

chaqueTestSurUnAppareilNeuf();

/** Chacune de ces clés ouvre cette copie, seule, et y trouve un jeu. Partagée avec le témoin rouge. */
async function verifierQuElleSOuvre(copie: Uint8Array, cles: FileKey[]): Promise<void> {
  for (const cle of cles) expect(readFileKind(await ouvrirAvec(copie, cle)).kind).toBe('dataset');
}
/** Le format que la v0.5 et la v0.6 ont écrit, et que porte la référence chiffrée. */
const PUBLIE = 17;
/** Ces données rendent les soldes, le plan et les opérations de la référence. Partagée avec le témoin rouge. */
async function verifierLesChiffres(donnees: Uint8Array): Promise<void> {
  const { luLe, lectures } = jsonDe<Lectures>(surLeDisque, `fichier-${PUBLIE}/lectures.json`);
  const voulues = ['soldes', 'plan', 'operations'];
  const lu = await lire(donnees, executer, luLe, Object.fromEntries(voulues.map((n) => [n, lectures[n]!.commande])));
  for (const n of voulues) expect(differences(lectures[n]!.rendu, lu.lectures[n]!.rendu, { exact: false }), n).toEqual([]);
}

describe('[niveau 0] I7 · #905 · tout ce que l’application enregistre est chiffré', () => {
  it('1, 2, 5, 16 · Réglages : chiffré, par le code, la passkey et la clé du jeu, daté ; ouvert, les octets d’avant', async () => {
    const code = await avecPasskey();
    categorie('foyer');
    dansSonJeu(app.store);
    const appels = sansRequete();
    await ecran('Réglages');
    const attendu = app.store.export();
    const ferme = await remisApres(() => presser('Enregistrer une copie'));
    expect(remis[0]!.nom).toMatch(/^tirelire-\d{4}-\d\d-\d\d\.tirelire$/);
    verifierQuIlEstChiffre(ferme, ['code', 'jeu', 'passkey'], new RegExp(`foyer|${code}|${cleDe(app.store)}`));
    for (const cle of [parCode(code), parPasskey(), datasetFileKeys(app.store)[0]!]) expect(base64(await ouvrirAvec(ferme, cle))).toBe(base64(attendu));
    expect(app.sauvegarde).toBeDefined();
    expect(appels).not.toHaveBeenCalled();
  });

  it.fails('témoin rouge · un fichier enregistré en clair', async () => {
    await avecPasskey();
    verifierQuIlEstChiffre(app.store.export(), [], /foyer/);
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
    // Ce que l'appareil garde de ses clés de fichier est abîmé : la page le relit avant de fermer un fichier (#906).
    contenu().set(`profil/${(await import('../src/lib/profil')).profilOuvert()!.id}/fichiers`, new Uint8Array(3));
    await ecran('Réglages');
    await presser('Enregistrer une copie');
    await ditLaPage('Ce fichier ne s’enregistre pas');
    expect([remis.length, app.sauvegarde]).toEqual([0, undefined]);
    // Le jeu a une clé : elle suffit.
    dansSonJeu(app.store);
    expect(serruresDe(await remisApres(() => presser('Enregistrer une copie')))).toEqual(['jeu']);
    await rendu();
    expect(page()).not.toContain('Ce fichier ne s’enregistre pas');
  });

  it('1, 4 · un format refusé, et le format 11 : tels quels, avec la clé du jeu, et ce qui les rouvrira', async () => {
    for (const [clair, geste, dit, nom] of [
      [octets('ceci n’est pas une base'), 'Enregistrer ces données telles quelles', 'seule une version de Tirelire qui lit leur format, et les fichiers chiffrés, la rouvrira', /^tirelire-ancien-format\.tirelire$/],
      [fichierV04(), 'Enregistrer une copie', 's’ouvre avec cette version de Tirelire, pas avec l\'ancienne', /^tirelire-v0\.4-.*\.tirelire$/],
    ] as Array<[Uint8Array, string, string, RegExp]>) {
      const code = await avecPasskey();
      dansSonJeu(app.store);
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

  it('2 · un jeu dont la clé ne se lit pas s’enregistre avec les autres clés', async () => {
    const code = await avecPasskey();
    dansSonJeu(app.store);
    await app.ecrireMaintenant();
    await retenu();
    poserLeJeu({ fichier: octets('ceci n’est pas une base'), instance: '{"local":', marque: 'autre' });
    await rouvrirLApplication('/', 'auVerrou');
    await taper(code);
    await ouverte();
    verifierQuIlEstChiffre(await remisApres(() => presser('Enregistrer ces données telles quelles')), ['code', 'passkey'], /ceci/);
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

describe('[niveau 1] C5 · #905 · une copie se rouvre, et les écrans disent ce qui l’ouvre', () => {
  it('3, 14 · le code et la passkey reçus l’ouvrent, sans avoir protégé ; protégé ailleurs, le message dit de garder ce code', async () => {
    await deuxJeuxEnClair();
    await appuyer('Créer ma passkey');
    const code = leCode();
    for (const dit of ['Il ouvre aussi les fichiers que vous enregistrerez depuis cet appareil', 'ne s’ouvrirait plus, elle aussi, que sur un autre appareil relié']) expect(page()).toContain(dit);
    await appuyer('J’ai gardé ce code');
    expect(page()).toContain('même si vous vous arrêtez ici, avant de protéger');
    await appuyer('Enregistrer une copie de « Jeu 1 »');
    const ferme = await dernier();
    await verifierQuElleSOuvre(ferme, [parCode(code), parPasskey()]);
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

  it('7, 9 · sa propre copie se restaure sans rien demander, avec la confirmation, et sans avertissement', async () => {
    await avecLeCodeSeul();
    const ferme = await remisApres(() => app.saveBackup());
    categorie('apres');
    const questions: string[] = [];
    window.confirm = (m) => (questions.push(String(m)), true);
    await donnerDansReglages(ferme);
    await ditLaPage('Fichier importé.');
    expect([aLaCategorie('foyer'), aLaCategorie('apres'), questions.length, app.fichierEnClair, !!demande()]).toEqual([true, false, 1, false, false]);
  });

  it('7, 9 · la clé d’un jeu tenu, qui n’est pas ouvert, suffit ; le jeu est dit déjà tenu', async () => {
    await avecLeCodeSeul();
    dansSonJeu(app.store);
    await app.ecrireMaintenant();
    const ferme = octets(await sealFile(app.store.export(), datasetFileKeys(app.store)));
    await deuxJeux();
    await donnerDansReglages(ferme);
    await ditLaPage('Vous tenez déjà ces données');
    expect(demande()).toBeUndefined();
  });

  it('8, 9, 10 · un fichier d’ailleurs : la demande, un mauvais code qui reste tapé, puis le bon, et rien de la protection ne change', async () => {
    await avecLeCodeSeul();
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

  it.fails('témoin rouge · une copie que le code reçu n’ouvre pas', async () => {
    const { ferme } = await dAilleurs();
    await verifierQuElleSOuvre(ferme, [parCode(newRescueCode())]);
  });

  it('14 · l’écran verrouillé dit où une copie se rouvre', async () => {
    await ouvrirLApplication('/', 'auVerrou');
    await proteger();
    await rouvrirLApplication('/', 'auVerrou');
    const perdu = t(document.querySelector('main details'));
    expect(perdu).toContain('sans passkey ni code, elle ne s’ouvre plus que sur un autre appareil relié');
    expect(perdu).toContain('elle se rouvre toujours');
  });
});

describe('[niveau 1] C8 · #905 · ce que la v0.5 a enregistré en clair s’ouvre sur un appareil protégé', () => {
  beforeEach(avecLeCodeSeul);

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

  it('18 · les références : en clair de la v0.5, et chiffrées par chaque serrure, avec leurs chiffres', async () => {
    const cles = jsonDe<{ code: string; passkey: string; jeu: string }>(surLeDisque, 'enveloppe-1/cles.json');
    const chiffree = surLeDisque('enveloppe-1/jeu.tirelire')!;
    const clair = fichierDe(sqlJs, PUBLIE);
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
      expect(app.fichierEnClair).toBe(o === clair);
      await verifierLesChiffres(app.store.export());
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

  it.fails('témoin rouge · une référence dont une opération manque', async () => {
    await verifierLesChiffres(fichierDe(sqlJs, PUBLIE, (db) => db.run('DELETE FROM operations WHERE id IN (SELECT id FROM operations LIMIT 1)')));
  });

  it('6, 13 · un budget en clair de la v0.5, par un fichier ou collé : l’assistant, sans rien demander ni avertir', async () => {
    const budget = surLeDisque('budget-11/budget.json')!;
    for (const geste of [
      () => donner('Un fichier de votre appareil', budget),
      async () => {
        await saisir(document.querySelector('main textarea') as unknown as HTMLInputElement, texte(budget));
        await presser('Importer ce texte');
      },
    ]) {
      app.switchTab('more');
      app.go('importBudget');
      await rendu();
      await geste();
      await attendre(() => app.view === 'wizard' && !!app.assistant, 'l’assistant');
      expect([app.fichierEnClair, !!demande(), page().includes('n’est pas chiffré')]).toEqual([false, false, false]);
      app.abandonnerAssistant();
    }
  });
});
