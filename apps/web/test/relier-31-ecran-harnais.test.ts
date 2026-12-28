// @vitest-environment jsdom
// Harnais d'audit de #31 : niveaux 2 et 3, hors registre. Tests du codeur retenus.
// Le registre cite `relier-31-harnais.test.ts` et `navigateur/relier-en-direct-31-harnais.test.ts`.
/**
 * L'écran Synchronisation (#31), sans navigateur : l'autre appareil est un dépôt du cœur, le relais est en mémoire, et la
 * connexion directe est remplacée par un transport en mémoire ; l'invitation, la réponse, l'écran et l'échange sont les vrais.
 * Données inventées (D84).
 */
import QRCode from 'qrcode';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cancelInvitation, createEntryAnswer, currentEntryRequest, enterDirect, inviteThroughRelay, inviteToGroup, memoryTransportPair, readEntryAnswer, readEntryInvitation, relayRoom, relayRoomAt, relaySync, requestEntry, SILENCE,
  syncGroup, welcomeDirect, approveEntry, currentInvitation, type LedgerStore, type Transport,
} from '@tirelire/core';
import { app, attendre, rendu, rouvrirLApplication } from './ecran';
import { approuverIci, bouton, champ, inviterPar, montree, nombre, ouvrir, page, presser, remplir, vienne } from './groupeDEssai';
import { approuverQuandIlVient, commencer, demander, deposes, ecrire, lignes, neuf, relais, RELAIS, retoucher, sync } from './salonDEssai';
import { CADENCE, LIMITE, relire } from '../src/lib/attente';

const appareil = { kind: 'appareil' } as const;
let ici: Transport;
let refuserLaConnexion: ((e: Error) => void) | undefined;
let offres = 0;
const acceptees: string[] = [];
vi.doMock('../src/lib/webrtc', () => ({
  WebRtcPeer: class {
    connecter!: () => void;
    connected = new Promise<void>((oui, non) => ((this.connecter = oui), (refuserLaConnexion = non)));
    constructor() {
      this.connected.catch(() => undefined);
    }
    createOffer = async () => ({ code: `offre-${++offres}` });
    acceptOffer = async (code: string) => {
      if (code === 'perimee') throw new Error('offre illisible');
      if (code !== 'muette') this.connecter();
      return { code: `reponse-a-${code}` };
    };
    acceptAnswer = async (code: string) => {
      acceptees.push(code);
      if (code !== 'muette') this.connecter();
    };
    transport = () => ici;
    close() {}
  },
}));

const memesLignes = (x: LedgerStore) => expect(lignes(x)).toEqual(lignes(app.store));

afterEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(document, 'hidden', { configurable: true, value: false });
});

async function repondre(texte: string) {
  await remplir('Réponse de l\'autre', texte);
  await presser('Relier');
}
describe('[niveau 2] #31 · 5. le choix du relais', () => {
  it('le choix se retient ; arrêter le relais fait que plus rien ne part ; l’activer redit l’avertissement ; un autre jeu l’oublie', async () => {
    await ouvrir();
    await inviterPar(RELAIS.url);
    await attendre(() => !!montree(), 'l’invitation');
    const premiere = montree();
    await rouvrirLApplication();
    app.go('sync');
    await rendu();
    app.upsert('categories', { id: 'neuve', name: 'Neuve', nature: 'expense' });
    // Rechargée, la page retrouve l'invitation ; annulée, une autre se fait par le même relais.
    await attendre(() => !!montree(), 'l’invitation');
    expect(montree()).toBe(premiere);
    await presser('Annuler l’invitation');
    await presser('Inviter un autre appareil');
    await attendre(() => !!montree(), 'l’invitation');
    expect([montree() === premiere, readEntryInvitation(montree()!).relay]).toEqual([false, RELAIS.url]);
    expect(deposes(relayRoom(app.store))).toHaveLength(2);

    await presser('Arrêter le relais');
    await attendre(() => page().includes('s’effacera de lui-même'), 'l’arrêt');
    relais.requetes.length = 0;
    expect([app.relais, app.sansRelais, bouton('Synchroniser maintenant')]).toEqual([undefined, true, undefined]);
    if (montree()) await presser('Annuler l’invitation');
    relais.requetes.length = 0;
    await presser('Inviter un autre appareil');
    await attendre(() => !!montree(), 'l’invitation sans relais');
    expect([readEntryInvitation(montree()!).relay, relais.requetes]).toEqual([undefined, []]);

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

describe('[niveau 2] #31 · 8 et 9. l’attente', () => {
  it('moins de dix secondes entre deux lectures ; dix minutes au plus ; un tour en cours s’interrompt', async () => {
    // `ecran.ts` ne fige que la date ; ici, les minuteurs aussi.
    const jour = new Date();
    vi.useRealTimers();
    vi.useFakeTimers({ now: jour });
    expect([CADENCE < 10_000, LIMITE]).toEqual([true, 600_000]);
    let tours = 0;
    const jamais = relire(async () => (tours++, false), new AbortController().signal);
    await vi.advanceTimersByTimeAsync(LIMITE);
    expect(await jamais).toBe(false);
    expect(tours).toBe(LIMITE / CADENCE);
    const long = relire((arret) => new Promise((r) => arret.addEventListener('abort', () => r(false))), new AbortController().signal);
    await vi.advanceTimersByTimeAsync(LIMITE);
    expect(await long).toBe(false);
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date'], now: jour });
  });

  it('des dépôts anciens effacés : qui rejoint le dit, relit de lui-même, et finit par tout avoir', async () => {
    const a = commencer(await neuf('a'), 'Ordinateur');
    ecrire(a, 'ancienne');
    const texte = await inviteThroughRelay(a, RELAIS.url, { ...appareil, name: 'Ordinateur' });
    ecrire(a, 'neuve');
    await sync(a);
    await ouvrir(false);
    app.invitationRecue = texte;
    await rendu();
    await presser('Rejoindre');
    await vienne('En attente d’être approuvé');
    await attendre(() => !!nombre(), 'le nombre');
    await approuverQuandIlVient(a);
    relais.salon(relayRoomAt(a, RELAIS.url).url)!.depots.shift();
    await vienne('Il manque encore des données');
    await sync(a);
    await vi.waitFor(() => expect(page()).not.toContain('Il manque'), { timeout: 10_000 });
    memesLignes(a);
    expect(page()).toContain('Relié avec Ordinateur');
  }, 40_000);

  it('la page cachée arrête l’attente, qui reprend d’elle-même ; l’écran quitté, rien ne se lit', async () => {
    await ouvrir();
    await inviterPar(RELAIS.url);
    await vienne("En attente de l'autre appareil");
    cacher(true);
    await rendu();
    await new Promise((r) => setTimeout(r, 300));
    const avant = relais.requetes.length;
    await new Promise((r) => setTimeout(r, 4_500));
    expect(relais.requetes.length).toBe(avant);
    cacher(false);
    await attendre(() => relais.requetes.length > avant, 'une lecture');
    // L'écran quitté, plus rien ne se lit.
    app.switchTab('plan');
    await rendu();
    const apres = relais.requetes.length;
    await new Promise((r) => setTimeout(r, 4_500));
    expect(relais.requetes.length).toBe(apres);
  }, 20_000);
});

describe('[niveau 2] #31 · 13 et 14. le QR code, et le relais écarté', () => {
  it('le QR code porte le texte à copier ; trop long, l’écran le dit et le texte reste', async () => {
    const qr = vi.spyOn(QRCode, 'toDataURL');
    await ouvrir();
    await inviterPar(RELAIS.url);
    await attendre(() => !!montree(), 'l’invitation');
    await attendre(() => !!document.querySelector('img[alt="QR code de l\'invitation"]'), 'le QR code');
    expect([qr.mock.calls.at(-1)![0], !!document.querySelector('img[alt="QR code de l\'invitation"]')]).toEqual([montree(), true]);
    await presser('Annuler l’invitation');
    qr.mockRejectedValue(new Error('trop long'));
    await presser('Inviter un autre appareil');
    await attendre(() => page().includes('trop long pour un QR code'), 'le texte seul');
    expect(readEntryInvitation(montree()!).secret).toBeTruthy();
  });

  it('une invitation dont le relais est en http:// : il est écarté en le disant, et la demande se fait sans lui', async () => {
    const a = commencer(await neuf('a'));
    ecrire(a, 'un');
    const texte = retoucher(inviteToGroup(a, appareil), { relay: 'http://relais.exemple.invalid' });
    await ouvrir(false);
    app.invitationRecue = texte;
    await rendu();
    expect(page()).toContain('est écartée. Cette adresse commence par http://');
    expect([bouton('Rejoindre'), !!bouton('Rejoindre sans relais'), relais.requetes]).toEqual([undefined, true, []]);
    await presser('Rejoindre sans relais');
    await attendre(() => !!nombre(), 'le nombre');
    expect([!!bouton('Copier ma demande'), app.relais, relais.requetes]).toEqual([true, undefined, []]);
  });
});

async function inviter() {
  await ouvrir();
  await presser('Inviter un autre appareil');
  await presser('Relier sans relais');
  await attendre(() => !!montree(), 'l’invitation');
  return readEntryInvitation(montree()!);
}
/** B demande à entrer par cette invitation, et rend sa réponse à la connexion. */
async function repond(b: LedgerStore, i: ReturnType<typeof readEntryInvitation>, code = 'r') {
  requestEntry(b, i, { name: 'Portable' });
  return createEntryAnswer(b, code);
}

describe('[niveau 2] #31 · 10 à 12. sans relais', () => {
  it('l’appareil qui invite : une réponse d’une autre invitation ou abîmée se refuse et laisse recommencer ; la bonne relie, une fois approuvée', async () => {
    const inv = await inviter();
    expect(page()).toContain('Gardez Tirelire ouvert');
    const b = await neuf('b');
    const ailleurs = commencer(await neuf('z'));
    const autre = await repond(await neuf('c'), readEntryInvitation(inviteToGroup(ailleurs, { ...appareil, offer: 'autre' })));
    const bonne = await repond(b, inv);
    for (const texte of [autre, bonne.slice(0, -9)]) {
      await repondre(texte);
      await attendre(() => !!document.querySelector('[role="alert"]'), 'le refus');
    }
    expect(acceptees).toEqual([]);
    const [x, y] = memoryTransportPair();
    ici = x;
    const pair = enterDirect(b, y, { name: 'Portable' });
    await repondre(bonne);
    await vienne('« Portable » demande à entrer');
    expect([nombre(), lignes(b)]).toEqual([currentEntryRequest(b)!.number, []]);
    await approuverIci();
    await pair;
    await vienne('Relié avec Portable');
    expect([lignes(b), relais.requetes, app.synchronisation?.moyen]).toEqual([lignes(app.store), [], 'direct']);
    // Ensuite, la question ne se repose pas.
    await presser('Inviter un autre appareil');
    await attendre(() => !!montree(), 'l’invitation');
    // La connexion ne s'établit pas : l'écran propose de recommencer ou un relais.
    const encore = readEntryInvitation(montree()!);
    expect([encore.dataset, encore.offer === inv.offer]).toEqual([inv.dataset, false]);
    await repondre(await repond(b, encore, 'muette'));
    refuserLaConnexion!(new Error('Les deux appareils n’ont pas pu se connecter.'));
    await attendre(() => !!bouton('Recommencer') && !!bouton('Passer par le relais'), 'la suite');
    expect(page()).toContain('n’ont pas pu se connecter. Rien n\'est perdu.');
    await presser('Passer par le relais');
    await attendre(() => !!bouton('Utiliser ce relais'), 'le relais');
  }, 20_000);

  it('l’appareil qui rejoint : un clic, puis sa réponse et le nombre ; une offre qui ne vaut plus se dit ; déjà membres, ni nombre ni confirmation', async () => {
    await ouvrir(false);
    const a = commencer(await neuf('a'), 'Fixe');
    ecrire(a, 'chez-a');
    const invite = (offer: string) => inviteToGroup(a, { ...appareil, name: 'Fixe', offer });
    app.invitationRecue = invite('muette');
    await rendu();
    expect(page()).toMatch(/gardez les deux ouverts.*Passer par Internet, cette fois.*aucune de vos données/);
    await presser('Rejoindre');
    await attendre(() => !!champ('Réponse (texte)'), 'la réponse');
    expect([await readEntryAnswer(a, champ('Réponse (texte)')!.value), !!nombre()]).toEqual(['reponse-a-muette', true]);
    await presser('Annuler la demande');

    app.invitationRecue = invite('perimee');
    await rendu();
    await presser('Rejoindre');
    await attendre(() => page().includes('ne permet pas, ou plus, de se connecter'), 'l’échec');
    expect(app.aLaCle).toBe(false);
    await presser('Compris');
    await presser('Annuler la demande');

    const [x, y] = memoryTransportPair();
    ici = x;
    if (currentInvitation(a)) cancelInvitation(a);
    app.invitationRecue = invite('bonne');
    let vu = '';
    const pair = welcomeDirect(a, y, {
      name: 'Fixe',
      decide: async () => {
        const qui = currentInvitation(a)!.asking!;
        vu = qui.number;
        approveEntry(a, qui);
      },
    });
    await rendu();
    await presser('Rejoindre');
    await pair;
    await vienne('Relié avec Fixe');
    expect([lignes(app.store), relais.requetes, vu]).toEqual([lignes(a), [], expect.stringMatching(/^\d{8}$/)]);

    // Deux membres : la même connexion, sans demander à entrer.
    ecrire(a, 'plus-tard');
    const [v, w] = memoryTransportPair();
    ici = v;
    app.invitationRecue = invite('encore');
    await rendu();
    expect(bouton('Rejoindre')).toBeUndefined();
    const suite = welcomeDirect(a, w, { name: 'Fixe', decide: () => Promise.reject(new Error('rien à décider')) });
    await presser('Accepter la synchronisation');
    await suite;
    await attendre(() => app.ledger.categories.some((c) => c.id === 'plus-tard'), 'la ligne');
    expect(nombre()).toBe('');
  }, 20_000);
});

const jamais = () => new Promise<Response>(() => undefined);
/** Met `f` devant le relais en mémoire. */
const devant = (f: (init: RequestInit | undefined, suite: () => Promise<Response>) => Promise<Response>) =>
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => f(init, () => relais.fetch(url, init)));
const cacher = (hidden: boolean) => {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
  document.dispatchEvent(new Event('visibilitychange'));
};
/** B demande à entrer par l'invitation affichée ; approuvé ici, il reçoit tout, avec une ligne à lui. */
async function rejoint() {
  const b = await neuf('b');
  await demander(b, montree()!, 'Téléphone');
  await approuverIci();
  await vienne('La réponse est au relais');
  await syncGroup(b, RELAIS.url, { name: 'Téléphone' });
  ecrire(b, 'de-b');
  await relaySync(b, RELAIS, 'Téléphone');
  return b;
}

describe('[niveau 2] #31 · 4, 8 et 9. un relais muet, et l’arrivée lue hors de l’attente', () => {
  it('à l’invitation, un relais muet se dit, avec de quoi continuer ; pendant l’attente, la lecture suivante reprend', async () => {
    devant(jamais);
    await ouvrir();
    await presser('Inviter un autre appareil');
    await presser('Utiliser une autre adresse');
    await remplir('Adresse du relais', RELAIS.url);
    await presser('Utiliser ce relais');
    await vi.waitFor(() => expect(page()).toContain('n’a pas répondu à temps'), { timeout: SILENCE + 5_000 });
    expect(['Réessayer', "Changer d'adresse", 'Continuer sans relais'].map((n) => !!bouton(n))).toEqual([true, true, true]);
    expect([app.relais, montree()]).toEqual([undefined, undefined]);
    relais.brancher();
    await presser('Réessayer');
    await vienne("En attente de l'autre appareil");
    await rejoint();
    // La lecture suivante pend ; celle d'après voit B.
    let pendues = 0;
    devant((_, suite) => (pendues++ ? suite() : jamais()));
    await vienne('Relié avec Téléphone', SILENCE + 12_000);
    expect(pendues).toBeGreaterThan(1);
  }, 60_000);

  it('B arrive pendant que la page est cachée : « Synchroniser maintenant » relie, même si le dépôt échoue ensuite', async () => {
    await ouvrir();
    await inviterPar(RELAIS.url);
    await vienne("En attente de l'autre appareil");
    // Sans arrivée, une synchronisation ne relie personne.
    await presser('Synchroniser maintenant');
    await attendre(() => page().includes('0 paquets reçus'), 'l’échange');
    expect([!!montree(), page().includes('Relié avec')]).toEqual([true, false]);
    const b = await neuf('b');
    await demander(b, montree()!, 'Téléphone');
    await approuverIci();
    await vienne('La réponse est au relais');
    cacher(true);
    await rendu();
    await syncGroup(b, RELAIS.url, { name: 'Téléphone' });
    ecrire(b, 'de-b');
    await relaySync(b, RELAIS, 'Téléphone');
    ecrire(app.store, 'pas-encore');
    relais.accepte = 0;
    await presser('Synchroniser maintenant');
    await attendre(() => page().includes('Relais : 500') || page().includes('Relié avec Téléphone'), 'l’échange');
    relais.accepte = Infinity;
    await presser('Synchroniser maintenant');
    await attendre(() => page().includes('Relié avec Téléphone') && bouton('Synchroniser maintenant')?.disabled === false, 'le lien');
    cacher(false);
    await relaySync(b, RELAIS);
    expect(lignes(b)).toEqual(lignes(app.store));
  }, 40_000);
});
