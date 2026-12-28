// @vitest-environment jsdom
/**
 * Harnais d'audit de #299, second fichier : hors registre, niveau 2 — composé des tests du codeur, complétés. Sans
 * navigateur : ce que l'écran montre, propose et refuse. Ce qui se perdrait ou se mélangerait est au premier
 * fichier, `plusieurs-jeux-299-harnais.test.ts` ; deux pages en même temps, dans `navigateur/`. Données inventées (D84).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app, attendre, cliquerExactement, ecran, ouvrirLApplication, pause, rendu, rouvrirLApplication, saisir, t } from './ecran';
import { abrisGardes, lieuGarde, poserLeJeu, poserLeJeuDeLaPage, poserUnAbri } from './garde';
import { aLaCategorie, bouton, categorie, champ, deuxJeux, donner, duPremier, garde, invite, ouvrir, page, presser, retenu, sansStockage } from './jeuxDEssai';
import { inviteToGroup } from '@tirelire/core';
import { approuverQuandIlVient, ecrire, neuf } from './salonDEssai';
import { vienne } from './groupeDEssai';

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  URL.createObjectURL = () => 'blob:essai';
  URL.revokeObjectURL = () => undefined;
  HTMLAnchorElement.prototype.click = () => undefined;
  await ouvrirLApplication();
});
afterEach(() => {
  vi.restoreAllMocks();
  window.confirm = () => true;
  Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
});

describe('[niveau 2] #299 · un seul jeu', () => {
  it('1, 2 · rien de plus : ni nom, ni choix, ni entrée ajoutée ; l’écran le liste sans nom', async () => {
    categorie('foyer');
    await app.ecrireMaintenant();
    expect(Object.keys(await garde()).sort()).toEqual(['instance.json', 'ledger.sqlite', 'marque']);
    expect(document.querySelector('.topbar .jeu')).toBeNull();
    await ecran('Jeux de données');
    expect(page()).toContain('Vos données Ouvert ici');
    expect([!!bouton('Renommer'), page().includes('Retirer')]).toEqual([false, false]);
    await rouvrirLApplication();
    expect([app.jeu, aLaCategorie('foyer')]).toEqual(['premier', true]);
  });
});

describe('[niveau 2] #299 · tenir plusieurs jeux', () => {
  it('3, 4, 5 · créer : « Jeu 1 » et « Jeu 2 », le nom se voit, le nouveau est vide et ouvert ; renommer refuse le vide et le doublon', async () => {
    await deuxJeux();
    expect(app.jeux.map((j) => j.nom)).toEqual(['Jeu 1', 'Jeu 2']);
    expect(t(document.querySelector('.topbar .jeu'))).toBe('Jeu 2');
    expect([app.store.isBlank(), app.view, app.history]).toEqual([true, 'plan', []]);
    await app.saveBackup();
    await ecran('Jeux de données');
    await attendre(() => /Jeu 1 Fermé Dernière sauvegarde : jamais Dernière synchronisation : jamais.*Jeu 2 Ouvert ici Dernière sauvegarde : (?!jamais).* Dernière synchronisation : jamais/.test(page()), 'les dates de chacun');
    for (const [nom, dit] of [[' ', 'Donnez un nom'], ['jeu 1', 's’appelle déjà']] as const) {
      await presser('Renommer « Jeu 2 »');
      await saisir(champ('Nouveau nom')!, nom);
      await presser('Enregistrer');
      await attendre(() => page().includes(dit), dit);
      await presser('Renommer « Jeu 2 »');
    }
    await presser('Renommer « Jeu 2 »');
    await saisir(champ('Nouveau nom')!, 'Vacances : été/hiver');
    await presser('Enregistrer');
    await attendre(() => app.nomDuJeu === 'Vacances : été/hiver', 'le nom');
    // Le nom reste à l'appareil : ni dans le fichier, ni dans une invitation ; il ne va que dans le nom de la copie (point 15).
    expect([Buffer.from(app.store.export()).includes('Vacances'), inviteToGroup(app.store, { kind: 'appareil' }).includes('Vacances')]).toEqual([false, false]);
    const copies: string[] = [];
    HTMLAnchorElement.prototype.click = function () { copies.push(this.download); };
    await app.saveBackup();
    expect(copies).toEqual([expect.stringMatching(/^tirelire-Vacances été hiver-\d{4}-\d\d-\d\d\.tirelire$/)]);
  });

  it('6, 9 · ouvrir : rien du jeu quitté, la saisie enregistrée ; rechargée, la page garde le sien, une neuve ouvre le dernier', async () => {
    await deuxJeux();
    categorie('vacances');
    app.asOf = '2026-01-01';
    app.conflicts = [{ id: 'x' } as never];
    app.go('operations');
    const second = app.jeu;
    await ouvrir('premier');
    expect([aLaCategorie('foyer'), aLaCategorie('vacances'), app.view, app.history, app.conflicts, app.readingToday]).toEqual([true, false, 'plan', [], [], true]);
    await retenu();
    await ouvrir(second);
    expect(aLaCategorie('vacances')).toBe(true);
    await retenu();
    // Une autre page a ouvert le premier depuis : celle-ci, rechargée, garde le sien.
    poserLeJeuDeLaPage('premier');
    await rouvrirLApplication();
    expect(app.jeu).toBe('premier');
    await retenu();
    await ouvrir(second);
    await retenu();
    sessionStorage.clear();
    await rouvrirLApplication();
    expect(app.jeu).toBe(second);
  });

  it('6 · l’assistant non validé : renoncer ne change rien, continuer l’abandonne', async () => {
    await deuxJeux();
    const { jeu } = app;
    app.demanderAssistant();
    app.ouvrirAssistant();
    app.assistantUpsert('categories', { id: 'brouillon', name: 'Brouillon', nature: 'expense' });
    window.confirm = () => false;
    expect(await app.ouvrirJeu('premier')).toBe(false);
    expect([app.jeu, app.assistantPrepare]).toEqual([jeu, true]);
    window.confirm = () => true;
    await ouvrir('premier');
    expect(app.assistant).toBeUndefined();
  });

  it('10, 16 · un jeu ouvert dans une autre page : « déjà ouvert ailleurs », qui propose l’autre jeu', async () => {
    await deuxJeux();
    const request = (nom: string, o: { ifAvailable?: boolean; signal?: AbortSignal }, tenir: (v: unknown) => unknown) =>
      nom !== lieuGarde().verrou
        ? Promise.resolve(tenir({}))
        : new Promise((_r, non) => (o.ifAvailable ? tenir(null) : o.signal?.addEventListener('abort', () => non(new DOMException('délai', 'AbortError')))));
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
    const second = app.jeu;
    await ouvrir('premier');
    expect(page()).toContain('Une autre page se sert de votre jeu de données « Jeu 1 »');
    await presser('Ouvrir « Jeu 2 »');
    await attendre(() => app.jeu === second && app.ready, 'le second');
    await expect(app.retirerJeu('premier')).rejects.toThrow(/ouvert dans une autre page/);
    expect(app.jeux).toHaveLength(2);
  });

  it('11 · un jeu d’un autre format n’empêche pas d’ouvrir les autres, et repartir à neuf ne remplace que lui', async () => {
    await deuxJeux();
    categorie('vacances');
    await app.ecrireMaintenant();
    const second = app.jeu;
    poserLeJeu({ fichier: new Uint8Array(200) });
    await ouvrir('premier');
    expect(page()).toContain("Ces données ne s'ouvrent pas ici");
    await presser('Jeux de données');
    await presser('Ouvrir « Jeu 2 »');
    await attendre(() => app.ready, 'le second');
    expect(aLaCategorie('vacances')).toBe(true);
    await ouvrir('premier');
    await presser("Repartir d'un fichier neuf");
    await attendre(() => app.ready, 'le premier, neuf');
    await ouvrir(second);
    expect(aLaCategorie('vacances')).toBe(true);
  });

  it('12 · retirer : dit ce qui se perd, efface tout du jeu et rien des autres ; seul, plus de nom', async () => {
    await deuxJeux();
    categorie('vacances');
    const second = app.jeu;
    await ouvrir('premier');
    const inutile = { forme: 1, le: 1, marques: [], taille: 0, somme: 0, blocs: [], contenu: new Uint8Array(), instance: '{}' } as const;
    poserUnAbri('x', { ...inutile, marques: [], blocs: [] }, second);
    poserUnAbri('y', { ...inutile, marques: [], blocs: [] });
    await ecran('Jeux de données');
    let demande = '';
    window.confirm = (m) => ((demande = m!), false);
    await retenu();
    const avant = await garde();
    await presser('Retirer « Jeu 2 » de cet appareil');
    await rendu();
    expect(demande).toMatch(/« Jeu 2 »[\s\S]*Dernière sauvegarde : jamais[\s\S]*gardent leur copie[\s\S]*tout sera perdu/);
    expect(await garde()).toEqual(avant);
    window.confirm = () => true;
    await sansStockage(() => expect(app.retirerJeu(second)).rejects.toThrow(/refuse d’enregistrer.*rien n’a été effacé/));
    expect(await garde()).toEqual(avant);
    expect(abrisGardes(second)).toHaveLength(1);
    await app.relireLesJeux();
    await presser('Retirer « Jeu 2 » de cet appareil');
    await attendre(() => app.jeux.length === 1, 'le retrait');
    expect([app.nomDuJeu, aLaCategorie('foyer'), Object.keys(await garde()).length]).toEqual(['', true, 4]);
    expect([abrisGardes(second).length, abrisGardes().length]).toEqual([0, 1]);
    await expect(app.retirerJeu('premier')).rejects.toThrow(/est ouvert/);
  });

  it('12 · le premier jeu retiré, l’autre s’ouvre seul, et le retrouve au lancement', async () => {
    await deuxJeux();
    categorie('vacances');
    await app.retirerJeu('premier');
    await rouvrirLApplication();
    expect([app.jeux.length, aLaCategorie('vacances'), (await garde())['ledger.sqlite']]).toEqual([1, true, undefined]);
  });
});

describe('[niveau 2] #299 · un jeu, une seule instance ; importer ; les copies', () => {
  it('13, 14 · le fichier d’un jeu tenu est refusé, dans la liste et dans Réglages, et propose de l’ouvrir', async () => {
    categorie('foyer');
    const foyer = app.store.export();
    await deuxJeux();
    await app.ecrireMaintenant();
    const avant = await garde();
    await ecran('Jeux de données');
    await presser('Créer un jeu de données');
    await donner('Créer depuis un fichier', foyer);
    await attendre(() => page().includes('c’est votre jeu « Jeu 1 »'), 'le refus');
    await ecran('Réglages');
    await donner('Importer un fichier', foyer);
    await attendre(() => page().includes('c’est votre jeu « Jeu 1 »'), 'le refus dans Réglages');
    await expect(app.importFile(foyer)).rejects.toThrow('Jeu 1');
    expect(await garde()).toEqual(avant);
    await presser('Ouvrir « Jeu 1 »');
    await attendre(() => app.jeu === 'premier', 'le premier');
  });

  it('4 · un fichier illisible, ou un navigateur qui refuse d’enregistrer : rien n’est créé', async () => {
    categorie('foyer');
    await app.ecrireMaintenant();
    const avant = await garde();
    await expect(app.creerJeu({ nom: 'B', nomDuSeul: 'A' }, new Uint8Array(100))).rejects.toThrow('n’est pas une base de données');
    await sansStockage(() => expect(app.creerJeu({ nom: 'B', nomDuSeul: 'A' })).rejects.toThrow(/refuse d’enregistrer.*n’a pas été créé/));
    expect([await garde(), app.jeu, app.jeux.length]).toEqual([avant, 'premier', 1]);
  });

  it('14 · Réglages, le fichier d’un autre jeu : renoncer, ouvrir à côté, ou remplacer', async () => {
    const autre = await neuf('autre');
    ecrire(autre, 'ailleurs');
    categorie('foyer');
    await app.ecrireMaintenant();
    const avant = await duPremier();
    await ecran('Réglages');
    await donner('Importer un fichier', autre.export());
    await attendre(() => page().includes("Ce fichier porte d'autres données"), 'le choix');
    await presser('Annuler');
    expect(await duPremier()).toEqual(avant);
    await donner('Importer un fichier', autre.export());
    await presser('Ouvrir à côté');
    await attendre(() => app.jeu !== 'premier', 'le jeu à côté');
    expect([app.store.datasetId, aLaCategorie('foyer')]).toEqual([autre.datasetId, false]);
    expect(await duPremier()).toEqual(avant);
    let demande = '';
    window.confirm = (m) => ((demande = m!), false);
    await ecran('Réglages');
    await presser('Tout effacer');
    expect(demande).toMatch(/du jeu « Jeu 2 » \?.*Vos autres jeux de données ne changent pas/);
    const { nomDeLaCopie } = await import('@tirelire/core');
    expect([nomDeLaCopie('2026-01-02'), nomDeLaCopie('2026-01-02', 'Été : a/b?'), nomDeLaCopie('2026-01-02', '///')]).toEqual(['tirelire-2026-01-02.sqlite', 'tirelire-Été a b-2026-01-02.sqlite', 'tirelire-2026-01-02.sqlite']);
  });

  it('14 · « Remplacer » : le jeu ouvert prend les données du fichier, comme avant', async () => {
    const autre = await neuf('autre');
    ecrire(autre, 'ailleurs');
    categorie('foyer');
    await ecran('Réglages');
    await donner('Importer un fichier', autre.export());
    await presser('Remplacer les données ouvertes');
    await attendre(() => app.store.datasetId === autre.datasetId, 'le remplacement');
    expect([app.jeux.length, aLaCategorie('foyer')]).toEqual([1, false]);
  });
});

describe('[niveau 2] #299 · rejoindre à côté', () => {
  it('16 · vierge et inconnu : comme avant, aucun jeu ne s’ajoute', async () => {
    const { a, texte } = await invite('c');
    app.invitationRecue = texte;
    app.go('sync');
    await rendu();
    await cliquerExactement('Rejoindre');
    await approuverQuandIlVient(a);
    await vienne('Relié avec Ordinateur');
    expect(app.store.datasetId).toBe(a.datasetId);
    expect([app.jeux.length, app.nomDuJeu]).toEqual([1, '']);
  });
});
