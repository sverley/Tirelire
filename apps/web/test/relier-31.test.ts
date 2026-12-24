// @vitest-environment jsdom
/**
 * Tests du codeur de #31 : relier deux appareils par une seule invitation, à l'écran, sans navigateur. L'autre
 * appareil est un dépôt du cœur ; le relais est en mémoire. Données inventées (D84).
 */
import QRCode from 'qrcode';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInvitation, invitationEffect, joinThroughRelay, readInvitation, relayRoom, relayRoomAt, setRelayAddress, type LedgerStore } from '@tirelire/core';
import { app, attendre, ouvrirLApplication, rendu, rouvrirLApplication, saisir, t, tous } from './ecran';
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
  Object.defineProperty(document, 'hidden', { configurable: true, value: false });
});

describe('[niveau 4] #31 · 1 à 5. le relais se propose à la première mise en lien', () => {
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

  it('le choix se retient ; arrêter le relais fait que plus rien ne part ; l’activer redit l’avertissement ; un autre jeu l’oublie', async () => {
    await ouvrir();
    await inviterPar(RELAIS.url);
    await attendre(() => !!montree(), 'l’invitation');
    const premiere = montree();
    await rouvrirLApplication();
    app.go('sync');
    await rendu();
    app.upsert('categories', { id: 'neuve', name: 'Neuve', nature: 'expense' });
    await presser('Inviter un autre appareil');
    await attendre(() => !!montree(), 'l’invitation');
    expect(montree()).toBe(premiere);
    expect(deposes(relayRoom(app.store))).toHaveLength(2);

    await presser('Arrêter le relais');
    await attendre(() => page().includes('s’effacera de lui-même'), 'l’arrêt');
    relais.requetes.length = 0;
    expect([app.relais, app.sansRelais, montree(), bouton('Synchroniser maintenant')]).toEqual([undefined, true, undefined, undefined]);
    await presser('Inviter un autre appareil');
    await attendre(() => !!montree(), 'l’invitation sans relais');
    expect([readInvitation(montree()!).relay, relais.requetes]).toEqual([undefined, []]);

    await presser('Activer un relais');
    expect(page()).toContain('Ce qu’il ne voit jamais');
    expect(relais.requetes).toEqual([]);
    await presser('Activer ce relais');
    await attendre(() => !!app.relais, 'le relais');
    app.refuserLeRelais();
    await app.eraseAll();
    expect([app.relais, app.sansRelais]).toEqual([undefined, false]);
  });
});

describe('[niveau 4] #31 · 6 à 9. un seul scan, avec un relais', () => {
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

  it('qui invite voit arriver l’autre sans geste, même s’il n’a rien à envoyer, et n’a rien déposé en attendant', async () => {
    await ouvrir();
    await inviterPar(RELAIS.url);
    await attendre(() => !!montree(), 'l’invitation');
    const inv = readInvitation(montree()!) as ReturnType<typeof readInvitation> & { relay: string };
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

  it('des dépôts anciens effacés : qui rejoint le dit, relit de lui-même, et finit par tout avoir', async () => {
    const a = await neuf('a');
    ecrire(a, 'ancienne');
    createInvitation(a);
    await sync(a);
    ecrire(a, 'neuve');
    await sync(a);
    relais.salon(relayRoomAt(a, RELAIS.url).url)!.depots.shift();
    await ouvrir(false);
    app.invitationRecue = createInvitation(a);
    await rendu();
    await presser('Rejoindre');
    await attendre(() => page().includes('Il manque encore des données'), 'ce qui manque');
    await sync(a);
    await vi.waitFor(() => expect(page()).not.toContain('Il manque'), { timeout: 10_000 });
    memesLignes(a);
    expect(page()).toContain(`Relié avec un autre appareil ${lignes(a).length} lignes reçues`);
  }, 20_000);

  it('la page cachée arrête l’attente, et l’écran propose de la reprendre', async () => {
    await ouvrir();
    await inviterPar(RELAIS.url);
    await attendre(() => page().includes("En attente de l'autre appareil"), 'l’attente');
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await attendre(() => !!bouton("Reprendre l'attente"), 'la reprise');
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    const avant = relais.requetes.length;
    await new Promise((r) => setTimeout(r, 4_500));
    expect(relais.requetes.length).toBe(avant);
    await presser("Reprendre l'attente");
    await attendre(() => relais.requetes.length > avant, 'une lecture');
    // L'écran quitté, plus rien ne se lit.
    app.switchTab('plan');
    await rendu();
    const apres = relais.requetes.length;
    await new Promise((r) => setTimeout(r, 4_500));
    expect(relais.requetes.length).toBe(apres);
  }, 20_000);
});

describe('[niveau 4] #31 · 13 et 14. le QR code, et le relais écarté', () => {
  it('le QR code porte le texte à copier ; trop long, l’écran le dit et le texte reste', async () => {
    const qr = vi.spyOn(QRCode, 'toDataURL');
    await ouvrir();
    await inviterPar(RELAIS.url);
    await attendre(() => !!montree(), 'l’invitation');
    expect([qr.mock.calls.at(-1)![0], !!document.querySelector('img[alt="QR code de l\'invitation"]')]).toEqual([montree(), true]);
    await presser('Cacher');
    qr.mockRejectedValue(new Error('trop long'));
    await presser('Inviter un autre appareil');
    await attendre(() => page().includes('trop long pour un QR code'), 'le texte seul');
    expect(readInvitation(montree()!).key).toBeTruthy();
  });

  it('une invitation dont le relais est en http:// : il est écarté en le disant, la clé se prend, une autre adresse se donne', async () => {
    const a = await neuf('a');
    ecrire(a, 'un');
    const contenu = JSON.parse(atob(createInvitation(a).split('=')[1]!.replace(/-/g, '+').replace(/_/g, '/'))) as object;
    const recue = '#rejoindre=' + btoa(JSON.stringify({ ...contenu, relay: 'http://relais.exemple.invalid' })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    await ouvrir(false);
    app.invitationRecue = recue;
    await rendu();
    expect(page()).toContain('est écartée. Cette adresse commence par http://');
    expect([bouton('Rejoindre'), !!bouton('Rejoindre sans relais'), relais.requetes]).toEqual([undefined, true, []]);
    await sync(a);
    await presser('Utiliser une autre adresse');
    await remplir('Adresse du relais', RELAIS.url);
    expect(page()).toContain(`déposées, chiffrées, à l’adresse ${RELAIS.url}`);
    await presser('Rejoindre');
    await attendre(() => page().includes('Relié avec'), 'le lien');
    memesLignes(a);
    expect(app.relais).toBe(RELAIS.url);
  });
});
