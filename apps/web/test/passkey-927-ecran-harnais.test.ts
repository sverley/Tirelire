// @vitest-environment jsdom
/**
 * Harnais d'audit de #927, second fichier, hors registre : ce que montrent les écrans, niveaux 2 et 3 — composé des tests du codeur, complétés.
 * Chaque titre dit les points du « Fait quand » qu'il tranche. Les niveaux 0 et 1 sont dans `passkey-927-harnais.test.ts`.
 * La passkey est remplacée par ce qu'elle rend. Données inventées (D84).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { memberList } from '@tirelire/core';
import { app, attendre, ouvrirLApplication, rendu, rouvrirLApplication } from './ecran';
import { bouton, lire, page, presser } from './groupeDEssai';
import { categorie, deuxJeux, retenu } from './jeuxDEssai';
import { demandes, fenetre, passkeys, retirerLesPasskeys } from './passkeyDEssai';
import { adresse, ailleurs, carte, cocher, entrerDAilleurs, leCodeDIci, nature, parLeCode, parSynchronisation, passkeyDAilleurs, prete, protege, relie, secretTire, synchroniser, trouves } from './passkey927';
import { appuyer, chaqueTestSurUnAppareilNeuf, h1, ouverte, PASSKEY, primaires, taper } from './protectionDEssai';
import { RELAIS, relais } from './salonDEssai';
import { appuyerIci, refaire, remettreLHeure } from './verrouillerDEssai';

vi.setConfig({ testTimeout: 60_000 });
chaqueTestSurUnAppareilNeuf();
afterEach(remettreLHeure);
beforeEach(() => ouvrirLApplication('/', 'auVerrou'));
const noms = () => app.ledger.categories.map((c) => c.name).sort();

describe('[niveau 2] #927 · « J’ai déjà Tirelire ailleurs »', () => {
  it('5, 6 · second bouton ; l’écran dit ce qui va se passer, l’adresse et l’avertissement ; revenir ne change rien', async () => {
    expect([primaires(), !!bouton('J’ai déjà Tirelire ailleurs'), !!bouton('Choisir une passkey déjà faite pour Tirelire')]).toEqual([['Créer ma passkey'], true, false]);
    await appuyer('J’ai déjà Tirelire ailleurs');
    for (const dit of ['elle protégera aussi cet appareil', 'vos comptes arriveront par le relais', 'Votre passkey n’est pas sur cet appareil ?', 'approuver depuis un autre']) expect(page()).toContain(dit);
    await adresse(RELAIS.url);
    expect(page()).toContain('chiffré');
    expect(primaires()).toEqual(['Donner ma passkey']);
    await presser('Revenir');
    expect([h1(), demandes.length, relais.requetes.length]).toEqual([PASSKEY, 0, 0]);
  });

  it('7 · annulée, puis sans secret : dit, et recommencer refait ce geste', async () => {
    passkeyDAilleurs();
    fenetre.donner = 'annule';
    await appuyer('J’ai déjà Tirelire ailleurs');
    await adresse(RELAIS.url);
    await appuyer('Donner ma passkey');
    expect([primaires(), page().includes('Aucune passkey n’a été donnée')]).toEqual([['Recommencer'], true]);
    fenetre.donner = 'sansSecret';
    await appuyer('Recommencer');
    expect(page()).toContain('ne donne pas à Tirelire de quoi protéger');
    expect([primaires(), relais.requetes.length]).toEqual([['Continuer avec un code'], 0]);
  });

  it('12 · un code seul et une base vide : le jeu prend sa place, et ce qui ouvre l’appareil ne change pas', async () => {
    const a = await ailleurs(passkeyDAilleurs(), 'Ordinateur');
    fenetre.creer = 'annule';
    await appuyer('Créer ma passkey');
    await appuyer('Protéger par un code seul');
    await presser('J’ai gardé ce code');
    await attendre(() => app.ready, 'l’application');
    await parSynchronisation();
    expect([app.jeux.length, noms(), app.protection!.par]).toEqual([1, a.load().categories.map((c) => c.name).sort(), ['code']]);
  });

  it('13 · sans passkey possible : rien ne la propose, et l’approbation est nommée', async () => {
    retirerLesPasskeys();
    await ouvrirLApplication('/', 'auVerrou');
    expect([!!bouton('J’ai déjà Tirelire ailleurs'), page().includes('approuver par un autre')]).toEqual([false, true]);
    await rouvrirLApplication();
    app.go('sync');
    await rendu();
    expect([!!bouton('J’ai déjà Tirelire ailleurs'), page().includes('Faites approuver cet appareil')]).toEqual([false, true]);
  });
});

describe('[niveau 2] #927 · la liste, l’annonce et radier', () => {
  it('14, 15 · un appareil entré par la passkey : dit dans la liste, annoncé une fois, avec quoi faire', async () => {
    await protege();
    await relie();
    await entrerDAilleurs(secretTire(), 'Tablette');
    await synchroniser();
    expect(page()).toMatch(/« Tablette » est entré dans ce groupe le .* par la passkey « Tirelire · .*Si ce n’est pas vous.*radiez cet appareil et la passkey/);
    const ligne = (n: string) => [...document.querySelectorAll('.liste li')].map((x) => x.textContent!.replace(/\s+/g, ' ')).find((x) => x.includes(n))!;
    expect(ligne('Tablette')).toMatch(/Entré par la passkey « Tirelire ·/);
    const laPasskey = ligne('une passkey');
    expect(laPasskey).toContain('celle de cet appareil');
    expect(laPasskey).toContain('Ajoutée par cet appareil');
    expect(laPasskey).not.toMatch(/Vu d’ici|Pas encore vu/);
    expect(laPasskey).toContain(passkeys[0]!.nom.split(' · ')[1]!);
    await presser('J’ai vu');
    await synchroniser();
    expect(page()).not.toContain('est entré dans ce groupe');
  });

  it('16, 19 · « Non » : l’appareil seul part ; confirmé par le code sans passkey en mémoire, ce qui attend se dit, avec le jour', async () => {
    await protege();
    await relie();
    await entrerDAilleurs(secretTire(), 'Tablette');
    await synchroniser();
    await rouvrirLApplication('/', 'auVerrou');
    await taper(leCodeDIci);
    await ouverte();
    app.go('sync');
    await rendu();
    await presser('Radier Tablette');
    await cocher('Non');
    await parLeCode('Radier cet appareil');
    await attendre(() => carte() === 'attend' && !app.groupe.cuts.length, 'ce qui attend');
    expect(page()).toMatch(/la clé de ces données a changé.*au plus tard le \d\d\/\d\d\/\d{4}/);
    await presser('Donner ma passkey');
    await prete();
    expect([nature('passkey').length, await trouves()]).toEqual([1, [[app.store.datasetId, 'join']]]);
  });

  it('18 · dans un seul jeu : l’écran nomme l’autre, et y mène', async () => {
    await protege();
    const second = await deuxJeux();
    categorie('vacances');
    await relie();
    expect(await app.ouvrirJeu('premier')).toBe(true);
    await retenu();
    await relie();
    await presser(`Radier ${passkeys[0]!.nom}`);
    await parLeCode('Radier cette passkey');
    await lire('fait encore entrer dans un autre');
    await presser('Ouvrir « Jeu 2 »');
    await attendre(() => app.jeu === second && app.view === 'sync', 'l’autre jeu');
    await retenu();
    expect(nature('passkey')).toHaveLength(1);
  });
});

describe('[niveau 2] #927 · refaire la protection', () => {
  it('20 · la neuve entre ; radier l’ancienne se propose, avec ses raisons, et se fait depuis la liste', async () => {
    await protege();
    await relie();
    const neuf = await refaire();
    expect(app.passkeyTenue).toBe(true);
    await attendre(() => nature('passkey').length === 2 && !!app.passkeys.statut?.upToDate, 'la neuve');
    expect(page()).toMatch(/L’ancienne passkey fait encore entrer.*perdue ou volée.*D’autres de vos appareils s’en servent peut-être/);
    await presser('Radier l’ancienne passkey…');
    await attendre(() => app.view === 'sync' && !!bouton('Radier cette passkey'), 'la liste');
    expect(page()).toContain('d’une protection d’avant de cet appareil');
    await parLeCode('Radier cette passkey', neuf);
    await lire('radiée');
    await attendre(() => !app.groupe.cuts.length && !!app.passkeys.statut?.upToDate, 'la suite');
    expect(nature('passkey')).toEqual([passkeys[1]!.nom]);
    expect([(await trouves(0)).filter(([, e]) => e !== 'refused'), await trouves(1)]).toEqual([[], [[app.store.datasetId, 'join']]]);
  });

  it('1, 20 · deux jeux : la neuve entre dans l’autre quand on l’ouvre, et l’ancienne s’y dit d’une protection d’avant', async () => {
    await protege();
    const second = await deuxJeux();
    categorie('vacances');
    await relie();
    await app.ouvrirJeu('premier');
    await retenu();
    await relie();
    await refaire();
    await attendre(() => nature('passkey').length === 2 && !!app.passkeys.statut?.upToDate, 'la neuve, ici');
    await app.ouvrirJeu(second);
    await retenu();
    await attendre(() => nature('passkey').length === 2 && !!app.passkeys.statut?.upToDate, 'la neuve');
    app.go('sync');
    await rendu();
    expect(page()).toContain('d’une protection d’avant de cet appareil');
    expect((await trouves(1)).map(([, e]) => e)).toEqual(['join', 'join']);
  });

  it('20 · refaite par un code seul : plus aucune passkey d’ici ne fait entrer', async () => {
    await protege();
    await relie();
    fenetre.creer = 'annule';
    app.go('settings');
    await rendu();
    for (const b of ['Refaire la protection…', 'Continuer', 'Créer ma passkey', 'Protéger par un code seul', 'J’ai gardé ce code']) await appuyerIci(b);
    expect(page()).toMatch(/plus aucune passkey d’ici ne fait entrer un appareil neuf.*L’ancienne passkey fait encore entrer/);
    expect([app.passkeyTenue, memberList(app.store)!.members.length]).toEqual([false, 2]);
  });
});
