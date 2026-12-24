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
import { createAnswer, createInvitation, joinThroughRelay, joinWithInvitation, memoryTransportPair, readAnswer, readInvitation, relayRoom, relayRoomAt, runSync, type LedgerStore, type Transport } from '@tirelire/core';
import { app, attendre, ouvrirLApplication, rendu, rouvrirLApplication, saisir, t, tous } from './ecran';
import { deposes, ecrire, lignes, neuf, relais, RELAIS, sync } from './salonDEssai';
import { CADENCE, LIMITE, relire } from '../src/lib/attente';
import { relaySync, SILENCE } from '../src/lib/relay';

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

afterEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(document, 'hidden', { configurable: true, value: false });
});

async function repondre(texte: string) {
  await saisir(champ('Réponse de l')! as unknown as HTMLInputElement, texte);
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

describe('[niveau 2] #31 · 13 et 14. le QR code, et le relais écarté', () => {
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

async function inviter() {
  await ouvrirLApplication();
  app.upsert('categories', { id: 'ici', name: 'Courses d’ici', nature: 'expense' });
  app.go('sync');
  await rendu();
  await presser('Inviter un autre appareil');
  await presser('Relier sans relais');
  await attendre(() => !!champ('Invitation (texte)'), 'l’invitation');
  return readInvitation(champ('Invitation (texte)')!.value);
}

describe('[niveau 2] #31 · 10 à 12. sans relais', () => {
  it('l’appareil qui invite : une réponse d’une autre invitation ou abîmée se refuse et laisse recommencer ; la bonne relie', async () => {
    const inv = await inviter();
    expect(page()).toMatch(/Gardez Tirelire ouvert.*Un serveur public.*ne reçoit aucune de vos données/);
    const b = await neuf('b');
    joinWithInvitation(b, inv);
    const bonne = await createAnswer(b, inv.offer!, 'r');
    for (const [texte, dit] of [[await createAnswer(b, 'autre', 'r'), 'pour une autre invitation'], [bonne.slice(0, -9), 'incomplète ou abîmée']] as const) {
      await repondre(texte);
      await attendre(() => page().includes(dit), dit);
    }
    expect(acceptees).toEqual([]);
    const [x, y] = memoryTransportPair();
    ici = x;
    const pair = runSync(b, y, { name: 'Portable' });
    await repondre(bonne);
    await pair;
    await attendre(() => page().includes('Relié avec Portable'), 'le lien');
    expect([lignes(b), relais.requetes, app.synchronisation?.moyen]).toEqual([lignes(app.store), [], 'direct']);
    // Ensuite, la question ne se repose pas.
    await presser('Inviter un autre appareil');
    await attendre(() => !!champ('Invitation (texte)'), 'l’invitation');
    // La connexion ne s'établit pas : la clé reste, et l'écran propose de recommencer ou un relais.
    const encore = readInvitation(champ('Invitation (texte)')!.value);
    expect([encore.key, encore.offer === inv.offer]).toEqual([inv.key, false]);
    await repondre(await createAnswer(b, encore.offer!, 'muette'));
    refuserLaConnexion!(new Error('Les deux appareils n’ont pas pu se connecter.'));
    await attendre(() => !!bouton('Recommencer') && !!bouton('Passer par le relais'), 'la suite');
    expect(page()).toContain('n’ont pas pu se connecter. Cet appareil garde la clé, et rien n\'est perdu.');
    await presser('Passer par le relais');
    await attendre(() => !!bouton('Utiliser ce relais'), 'le relais');
  });

  it('l’appareil qui rejoint : un clic, puis sa réponse ; une offre qui ne vaut plus garde la clé', async () => {
    await ouvrirLApplication();
    const a = await neuf('a');
    ecrire(a, 'chez-a');
    app.invitationRecue = createInvitation(a, { name: 'Fixe', offer: 'muette' });
    app.go('sync');
    await rendu();
    expect(page()).toMatch(/gardez les deux ouverts.*Un serveur public/);
    await presser('Rejoindre');
    await attendre(() => !!champ('Réponse (texte)'), 'la réponse');
    expect(await readAnswer(a, 'muette', champ('Réponse (texte)')!.value)).toBe('reponse-a-muette');
    await presser('Recommencer');

    app.invitationRecue = createInvitation(a, { offer: 'perimee' });
    await rendu();
    expect(bouton('Rejoindre')).toBeUndefined();
    await presser('Accepter la synchronisation');
    await attendre(() => page().includes('Cet appareil garde la clé'), 'l’échec');
    expect(app.aLaCle).toBe(true);
    await presser('Recommencer');

    const [x, y] = memoryTransportPair();
    ici = x;
    const pair = runSync(a, y, { name: 'Fixe' });
    app.invitationRecue = createInvitation(a, { offer: 'bonne' });
    await rendu();
    await presser('Accepter la synchronisation');
    await pair;
    await attendre(() => page().includes('Relié avec Fixe'), 'le lien');
    expect([lignes(app.store), relais.requetes]).toEqual([lignes(a), []]);
  });
});

const jamais = () => new Promise<Response>(() => undefined);
/** Met `f` devant le relais en mémoire. */
const devant = (f: (init: RequestInit | undefined, suite: () => Promise<Response>) => Promise<Response>) =>
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => f(init, () => relais.fetch(url, init)));
const cacher = (hidden: boolean) => {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
  document.dispatchEvent(new Event('visibilitychange'));
};
/** B rejoint par l'invitation affichée, avec une ligne à elle. */
async function rejoint() {
  const b = await neuf('b');
  joinThroughRelay(b, readInvitation(montree()!) as ReturnType<typeof readInvitation> & { relay: string });
  ecrire(b, 'de-b');
  await relaySync(b, RELAIS, 'Téléphone');
  return b;
}

describe('[niveau 2] #31 · 4, 8 et 9. un relais muet, et l’arrivée lue hors de l’attente', () => {
  it('à l’invitation, un relais muet se dit, avec de quoi continuer ; pendant l’attente, la lecture suivante reprend', async () => {
    devant(jamais);
    await ouvrir();
    await inviterPar(RELAIS.url);
    await vi.waitFor(() => expect(page()).toContain('n’a pas répondu à temps'), { timeout: SILENCE + 5_000 });
    expect(['Réessayer', "Changer d'adresse", 'Continuer sans relais'].map((n) => !!bouton(n))).toEqual([true, true, true]);
    expect([app.relais, montree()]).toEqual([undefined, undefined]);
    relais.brancher();
    await presser('Réessayer');
    await attendre(() => page().includes("En attente de l'autre appareil"), 'l’attente');
    await rejoint();
    // La lecture suivante pend ; celle d'après voit B.
    let pendues = 0;
    devant((_, suite) => (pendues++ ? suite() : jamais()));
    await vi.waitFor(() => expect(page()).toContain('Relié avec Téléphone'), { timeout: SILENCE + 12_000 });
    expect(pendues).toBeGreaterThan(1);
  }, 60_000);

  it('B arrive pendant que la page est cachée : « Synchroniser maintenant » relie, et l’invitation se retire', async () => {
    await ouvrir();
    await inviterPar(RELAIS.url);
    await attendre(() => page().includes("En attente de l'autre appareil"), 'l’attente');
    // Sans arrivée, une synchronisation ne relie personne.
    cacher(true);
    await attendre(() => !!bouton("Reprendre l'attente"), 'la reprise');
    cacher(false);
    await presser('Synchroniser maintenant');
    await attendre(() => page().includes('0 paquets reçus'), 'l’échange');
    expect([!!montree(), page().includes('Relié avec')]).toEqual([true, false]);
    const b = await rejoint();
    // Le dépôt échoue après la lecture : l'arrivée ne se perd pas.
    relais.accepte = 0;
    await presser('Synchroniser maintenant');
    await attendre(() => page().includes('Relais : 500'), 'l’échec');
    expect(!!montree()).toBe(true);
    relais.accepte = Infinity;
    await presser('Synchroniser maintenant');
    await attendre(() => page().includes('Relié avec Téléphone 1 lignes reçues'), 'le lien');
    expect([montree(), bouton("Reprendre l'attente")]).toEqual([undefined, undefined]);
    await relaySync(b, RELAIS);
    expect(lignes(b)).toEqual(lignes(app.store));
  });

  it('B arrive pendant la synchronisation de « Changer la clé » : A est relié, et n’attend plus', async () => {
    await ouvrir();
    await inviterPar(RELAIS.url);
    await attendre(() => !!montree(), 'l’invitation');
    const ancienne = montree();
    vi.stubGlobal('confirm', () => true);
    let arrivee = false;
    devant(async (init, suite) => {
      if (!arrivee && init?.method !== 'POST' && montree() && montree() !== ancienne) {
        arrivee = true;
        await rejoint();
      }
      return suite();
    });
    await presser('Changer la clé');
    await attendre(() => page().includes('Relié avec Téléphone'), 'le lien');
    await attendre(() => !bouton('Changer la clé')!.disabled, 'la fin');
    expect([arrivee, montree(), page().includes('En attente de')]).toEqual([true, undefined, false]);
  });

  it('l’attente reprise pendant la synchronisation qui relie s’arrête avec elle', async () => {
    await ouvrir();
    await inviterPar(RELAIS.url);
    await attendre(() => page().includes("En attente de l'autre appareil"), 'l’attente');
    cacher(true);
    await attendre(() => !!bouton("Reprendre l'attente"), 'la reprise');
    cacher(false);
    await rejoint();
    // La première lecture est celle de la synchronisation ; son dépôt traîne.
    let deposer = () => {};
    const retenu = new Promise<void>((r) => (deposer = r));
    devant(async (init, suite) => {
      if (init?.method === 'POST') await retenu;
      return suite();
    });
    await presser('Synchroniser maintenant');
    await new Promise((r) => setTimeout(r, 300));
    await presser("Reprendre l'attente");
    await new Promise((r) => setTimeout(r, 300));
    deposer();
    await attendre(() => page().includes('Relié avec Téléphone'), 'le lien');
    await attendre(() => !!bouton('Synchroniser maintenant') && !bouton('Synchroniser maintenant')!.disabled, 'la fin de l’attente');
    const calme = relais.requetes.length;
    await new Promise((r) => setTimeout(r, 4_500));
    expect(relais.requetes.length).toBe(calme);
  }, 20_000);
});
