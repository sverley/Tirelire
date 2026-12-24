// @vitest-environment jsdom
// Harnais d'audit de #31 : niveaux 0 et 1, cité en entier par le registre (I7, I8 et C3, docs/gardes.md). Tests du codeur retenus et complétés.
// Le direct, par une vraie connexion : `navigateur/relier-en-direct-31-harnais.test.ts`. Hors registre : `relier-31-ecran-harnais.test.ts` et, au cœur, `relier-31-coeur-harnais.test.ts`.
/** Relier deux appareils par une seule invitation (#31), à l'écran, sans navigateur : l'autre appareil est un dépôt du cœur, le relais est en mémoire. Données inventées (D84). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInvitation, invitationEffect, joinThroughRelay, readInvitation, relayAddressProblem, relayRoom, setRelayAddress, type LedgerStore } from '@tirelire/core';
import { app, attendre, ouvrirLApplication, rendu, saisir, t, tous } from './ecran';
import { deposes, ecrire, lignes, neuf, relais, RELAIS, sync } from './salonDEssai';
import { relaySync } from '../src/lib/relay';

const page = () => t(document.body);
const bouton = (nom: string) => tous<HTMLButtonElement>('button').find((b) => t(b) === nom);
const champ = (libelle: string) => tous<HTMLLabelElement>('label').find((l) => t(l).startsWith(libelle))?.querySelector<HTMLTextAreaElement>('input, textarea');
const montree = () => champ('Invitation (texte)')?.value;
async function presser(nom: string) {
  await attendre(() => !!bouton(nom) && !bouton(nom)!.disabled, `« ${nom} »`);
  bouton(nom)!.click();
  await rendu();
}
const remplir = (libelle: string, texte: string) => saisir(champ(libelle)! as unknown as HTMLInputElement, texte);
async function ouvrir(avecDonnees = true) {
  await ouvrirLApplication();
  if (avecDonnees) app.upsert('categories', { id: 'ici', name: 'Courses d’ici', nature: 'expense' });
  app.go('sync');
  await rendu();
}
async function inviterPar(url: string) {
  await presser('Inviter un autre appareil');
  await presser('Utiliser une autre adresse');
  await remplir('Adresse du relais', url);
  await presser('Utiliser ce relais');
}
const memesLignes = (x: LedgerStore) => expect(lignes(x)).toEqual(lignes(app.store));
const SITE = 'http://localhost:3000';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('[niveau 0] I7 · #31 · rien ne part avant le choix du relais ou « Rejoindre », avertissement affiché', () => {
  it('la question d’abord : ni requête ni invitation ; l’adresse du site et l’avertissement sont là, sans champ à remplir', async () => {
    await ouvrir();
    await presser('Inviter un autre appareil');
    await attendre(() => !!bouton('Utiliser ce relais'), 'la question');
    expect([relais.requetes, montree(), champ('Adresse du relais'), app.aLaCle]).toEqual([[], undefined, undefined, false]);
    const site = window.location.origin;
    expect(site.startsWith(SITE.slice(0, 16))).toBe(true);
    for (const dit of [`déposées, chiffrées, à l’adresse ${site}`, 'effacées après 90 jours', 'un nom de salon tiré de la clé, un numéro par appareil, l’adresse internet des appareils, la date et la taille de chaque dépôt', 'jamais : vos données, le nom des appareils et la clé'])
      expect(page()).toContain(dit);
    expect(document.querySelector('details')).toBeNull();
    // Le relais ne répond pas : rien n'est retenu.
    relais.muet = true;
    await presser('Utiliser ce relais');
    await attendre(() => !!bouton('Réessayer'), 'l’échec');
    expect(page()).toContain('Relais injoignable');
    expect([app.relais, app.sansRelais, montree()]).toEqual([undefined, false, undefined]);
    expect([!!bouton('Changer d\'adresse'), !!bouton('Continuer sans relais')]).toEqual([true, true]);
    relais.muet = false;
    await presser('Réessayer');
    await attendre(() => !!montree(), 'l’invitation');
    expect(readInvitation(montree()!).relay).toBe(app.relais);
    // Tout l'état est au relais avant que l'invitation ne se montre.
    const b = await neuf('b');
    joinThroughRelay(b, readInvitation(montree()!) as ReturnType<typeof readInvitation> & { relay: string });
    await relaySync(b, { url: app.relais! });
    memesLignes(b);
  });

  it('rejoindre : un clic, avertissement affiché ; tout est là même si l’autre est fermé ; rien ne part avant', async () => {
    const a = await neuf('a');
    for (let i = 0; i < 5; i++) ecrire(a, `a${i}`);
    createInvitation(a);
    await sync(a);
    relais.requetes.length = 0;
    await ouvrir(false);
    app.invitationRecue = createInvitation(a, { name: 'Ordinateur' });
    await rendu();
    expect(page()).toContain(`déposées, chiffrées, à l’adresse ${RELAIS.url}`);
    expect(page()).toContain('puis en recevra les données');
    expect(relais.requetes).toEqual([]);
    await presser('Rejoindre');
    await attendre(() => page().includes('Relié avec Ordinateur'), 'le lien');
    memesLignes(a);
    expect(page()).toContain(`${lignes(a).length} lignes reçues`);
    expect(page()).not.toContain('Il manque');
    // Son arrivée laisse une trace, une fois ; au calme, plus rien ne se dépose.
    const [avant] = [relais.depots.length];
    await sync(a);
    await presser('Synchroniser maintenant');
    await attendre(() => page().includes('0 lignes déposées'), 'la synchronisation');
    await sync(a);
    expect(relais.depots.length).toBe(avant + 1);
  });

  it('rejoindre sans relais : la clé, et rien ne part', async () => {
    const a = await neuf('a');
    ecrire(a, 'un');
    setRelayAddress(a, RELAIS.url);
    await ouvrir(false);
    app.invitationRecue = createInvitation(a);
    await rendu();
    await presser('Rejoindre sans relais');
    await attendre(() => app.aLaCle, 'la clé');
    expect([app.relais, app.sansRelais, relais.requetes]).toEqual([undefined, true, []]);
  });
});

type AvecRelais = ReturnType<typeof readInvitation> & { relay: string };
/** A montre l'invitation, puis se ferme ; B rejoint par elle, seul. `deposer` : A a d'abord déposé ce qu'il tient. */
async function autreFerme(deposer: boolean) {
  const a = await neuf('a');
  ecrire(a, 'un');
  setRelayAddress(a, RELAIS.url);
  const invitation = readInvitation(createInvitation(a)) as AvecRelais;
  if (deposer) await sync(a);
  const b = await neuf('b');
  joinThroughRelay(b, invitation);
  await sync(b);
  expect(lignes(b)).toEqual(lignes(a));
}

describe('[niveau 1] I8 · #31 · une seule invitation, par le relais, relie deux instances', () => {
  it('qui rejoint a tout, même si l’autre s’est fermé', () => autreFerme(true));

  it('qui invite voit arriver l’autre sans geste, même s’il n’a rien à envoyer, et n’a rien déposé en attendant', async () => {
    await ouvrir();
    await inviterPar(RELAIS.url);
    await attendre(() => !!montree(), 'l’invitation');
    const inv = readInvitation(montree()!) as AvecRelais;
    const salon = relayRoom(app.store);
    await new Promise((r) => setTimeout(r, 5_000));
    expect([deposes(salon).length, page().includes("En attente de l'autre appareil")]).toEqual([1, true]);
    const b = await neuf('b');
    joinThroughRelay(b, inv);
    await relaySync(b, RELAIS, 'Téléphone');
    await vi.waitFor(() => expect(page()).toContain('Relié avec Téléphone'), { timeout: 10_000 });
    expect(montree()).toBeUndefined();
    // Le même appareil, avec la même invitation, se revoit arriver.
    await presser('Inviter un autre appareil');
    await attendre(() => !!montree(), 'l’invitation');
    ecrire(b, 'de-b');
    expect(invitationEffect(b, inv)).toBe('key');
    joinThroughRelay(b, inv);
    await relaySync(b, RELAIS);
    await vi.waitFor(() => expect(page()).toMatch(/Relié avec Téléphone ?1 lignes reçues/), { timeout: 10_000 });
    memesLignes(b);
    const calme = deposes(salon).length;
    await relaySync(b, RELAIS);
    await relaySync(app.store, RELAIS);
    expect(deposes(salon)).toHaveLength(calme);
  }, 40_000);
});

/** Aucune adresse en HTTP hors de la machine ne passe `juger` ; celles de la machine, et en HTTPS, passent. */
function refuseHttp(juger: typeof relayAddressProblem) {
  for (const m of ['http://relais.exemple.invalid', ' HTTP://192.168.1.2/x ', 'http://localhost.exemple.invalid', 'http://127.0.0.1@exemple.invalid', 'http://[::2]']) expect(juger(m), m).toMatch(/commence par http:\/\/.*Utilisez une adresse en https:\/\//);
  for (const bonne of [RELAIS.url, 'http://localhost:8787', 'http://127.0.0.1', 'http://[::1]:8787/r']) expect(juger(bonne), bonne).toBeUndefined();
}
const HTTP = 'http://relais.exemple.invalid';

describe('[niveau 1] C3 · #31 · un relais en HTTP est refusé, en disant quoi corriger, avant toute requête', () => {
  it('la règle : HTTPS, ou cette machine', () => refuseHttp(relayAddressProblem));

  it('une adresse en http:// se refuse dès la saisie, sans requête', async () => {
    await ouvrir();
    await presser('Inviter un autre appareil');
    await presser('Utiliser une autre adresse');
    for (const [adresse, dit] of [['http://relais.exemple.invalid', 'le navigateur bloquerait l’échange. Utilisez une adresse en https://.'], ['relais', 'Cette adresse n’est pas celle d’un site']] as const) {
      await remplir('Adresse du relais', adresse);
      expect([page().includes(dit), bouton('Utiliser ce relais')!.disabled]).toEqual([true, true]);
    }
    expect(relais.requetes).toEqual([]);
  });

  it('retenue ou reçue dans une invitation : rien n’y part, et la clé se prend', async () => {
    const a = await neuf('a');
    ecrire(a, 'un');
    createInvitation(a);
    await expect(relaySync(a, { url: HTTP })).rejects.toThrow('Utilisez une adresse en https://.');
    setRelayAddress(a, HTTP);
    expect(readInvitation(createInvitation(a))).not.toHaveProperty('relay');
    const contenu = JSON.parse(Buffer.from(createInvitation(a).split('=')[1]!, 'base64url').toString()) as object;
    await ouvrir(false);
    app.invitationRecue = '#rejoindre=' + Buffer.from(JSON.stringify({ ...contenu, relay: HTTP })).toString('base64url');
    await rendu();
    expect(page()).toContain('est écartée. Cette adresse commence par http://');
    await presser('Rejoindre sans relais');
    await attendre(() => app.aLaCle, 'la clé');
    expect([app.store.datasetId, app.relais, relais.requetes]).toEqual([a.datasetId, undefined, []]);
  });
});

/** B a l'invitation sous les yeux, avertissement affiché, et n'a rien choisi : rien n'est parti. `avant` : ce qu'un écran fautif ferait alors. */
async function rienAvantRejoindre(avant: () => Promise<unknown> = async () => undefined) {
  const a = await neuf('a');
  ecrire(a, 'un');
  setRelayAddress(a, RELAIS.url);
  await ouvrir(false);
  app.invitationRecue = createInvitation(a);
  await rendu();
  expect(page()).toContain(`déposées, chiffrées, à l’adresse ${RELAIS.url}`);
  await avant();
  await rendu();
  expect([relais.requetes, app.aLaCle]).toEqual([[], false]);
}

describe('[niveau 0] I7 · #31 · avant « Rejoindre »', () => {
  it('l’invitation ouverte ne fait rien partir', () => rienAvantRejoindre());
  it.fails('témoin rouge · une requête partie avant « Rejoindre »', () => rienAvantRejoindre(() => fetch(`${RELAIS.url}/r/salon?site=b&after=0`)));
});

describe('[niveau 1] #31 · témoins rouges', () => {
  it.fails('témoin rouge · une invitation montrée avant que les données soient au relais', () => autreFerme(false));
  it.fails('témoin rouge · un relais en http:// pris tel quel', () => refuseHttp(() => undefined));
});
