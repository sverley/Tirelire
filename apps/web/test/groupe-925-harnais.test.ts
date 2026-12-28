// @vitest-environment jsdom
/**
 * Harnais d'audit de #925, premier fichier : I7, I8, C2 et C8, niveaux 0 et 1, au registre — composé des tests du codeur, complétés.
 * Entrer dans un groupe, y échanger et en radier, par les écrans, sans navigateur ; avec la ligne de commande aussi. Chaque titre dit les points du
 * « Fait quand » qu'il tranche. Les niveaux 2 à 4 sont dans `groupe-925-ecran-harnais.test.ts` ; ce qui demande une vraie page, dans
 * `navigateur/groupe-925-harnais.test.ts`. Données inventées (D84).
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  currentEntryRequest, currentInvitation, enterDirect, entryRequestText, FIRST_INVITATION_WARNING, groupStanding, INVITATION_LIFE_MS, inviteThroughRelay, inviteToGroup, keyAnnouncementText,
  makeBundleFile, memberList, memoryTransportPair, readEntryInvitation, readEntryReply, receiveBundleFile, removeMembers, requestEntry, setDeviceName, setRelayAddress, syncGroup,
  type LedgerStore, type Transport,
} from '@tirelire/core';
// En premier : l'écran donne à sql.js son binaire, qu'emploie aussi la ligne de commande.
import { app, attendre, codeDeSecours, pause, rendu, rouvrirLApplication, t, tous } from './ecran';
import { executer } from '../../../packages/core/bin/commandes';
import { Poste } from '../../../packages/core/test/groupe-941-essai';
import { toutGarde } from './garde';
import { approuverIci, bouton, champ, confirmer, inviterPar, inviterSansRelais, lire, membres, montree, nombre, ouvrir, page, presser, remplir, valeur, vienne } from './groupeDEssai';
import { avecPasskey } from './fichiersChiffresDEssai';
import { demandes, fenetre, installerLesPasskeys, passkeys, retirerLesPasskeys, secretDe } from './passkeyDEssai';
import { approuver, approuverQuandIlVient, commencer, copie, demander, deposes, ecrire, faireEntrer, lignes, neuf, relais, RELAIS, sync } from './salonDEssai';
import { apprendre, deposerDAvant, depotDAvant, donnerLaCle, invitationDAvant, lireCode, lireDAvant, reponseDAvant } from './jeuDAvant';
import { nommerLAppareil } from '../src/lib/nomDeLAppareil';

vi.setConfig({ testTimeout: 60_000 });

/** L'écran relit le relais souvent : ces tests ne jugent pas la cadence (`relier-31-ecran-harnais.test.ts`). */
vi.doMock('../src/lib/attente', async (vrai) => ({ ...(await vrai<typeof import('../src/lib/attente')>()), CADENCE: 150 }));

/** La ligne de commande, ici, tourne sur la machine, et non dans la page. */
vi.mock('../../../packages/core/bin/machine-page', async () => {
  const fs = await import('node:fs/promises');
  // Des octets de Node ne sont pas ceux de jsdom : ils se copient.
  const readFile = async (chemin: string, code?: BufferEncoding) => (code ? fs.readFile(chemin, code) : new Uint8Array(await fs.readFile(chemin)));
  return { ...fs, readFile, ...(await import('node:path')), DEPOT: resolve(process.cwd(), '../..') };
});

/** La connexion directe : absente, ou l'autre bout de `fil`. */
let fil: Transport | undefined;
vi.doMock('../src/lib/webrtc', () => ({
  WebRtcPeer: class {
    connected = Promise.resolve();
    createOffer = async () => {
      if (!fil) throw new Error('pas de connexion directe ici');
      return { code: 'offre' };
    };
    acceptOffer = async () => ({ code: 'reponse' });
    acceptAnswer = async () => undefined;
    transport = () => fil!;
    close() {}
  },
}));
afterEach(() => {
  fil = undefined;
  vi.setSystemTime(new Date('2026-09-20T12:00:00+02:00'));
});

const parRelais = { kind: 'appareil', name: 'Ordinateur' } as const;
const ids = (s: LedgerStore) => s.load().categories.map((c) => c.id).sort();
const idDe = (s: LedgerStore, nom: string) => memberList(s)!.members.find((m) => m.name === nom)!.id;
/** L'application, « Téléphone », et d'autres appareils approuvés par elle, dans un même groupe, au calme. */
async function enGroupe(...noms: string[]): Promise<LedgerStore[]> {
  await ouvrir();
  nommerLAppareil('Téléphone');
  commencer(app.store, 'Téléphone');
  setRelayAddress(app.store, RELAIS.url);
  const autres: LedgerStore[] = [];
  for (const [i, n] of noms.entries()) {
    const x = await neuf('bcdef'[i]!.repeat(12));
    await faireEntrer(app.store, x, n);
    autres.push(x);
  }
  for (let i = 0; i < 3; i++) for (const s of [app.store, ...autres]) await sync(s);
  app.reload();
  await rendu();
  return autres;
}

/** Les gestes de l'autre appareil, par le relais, jusqu'à ce qu'il ait tout remis et reçu. */
async function auCalme(...tous: LedgerStore[]) {
  for (let i = 0; i < 3; i++) for (const s of tous) await sync(s);
  app.reload();
  await rendu();
  for (const s of tous) expect(lignes(s)).toEqual(lignes(tous[0]!));
}
/** Colle cette invitation, et « Rejoindre ». */
async function rejoindre(texte: string, bouton = 'Rejoindre') {
  app.invitationRecue = texte;
  await rendu();
  await presser(bouton);
  await attendre(() => !!nombre(), 'le nombre');
}
async function inviterEncore(): Promise<string> {
  await presser('Inviter un autre appareil');
  await attendre(() => !!montree(), 'l’invitation');
  return montree()!;
}
/** `x` entre par l'invitation que montre l'application, qui l'approuve. */
async function entrerIci(x: LedgerStore, texte: string, nom: string) {
  const n = await demander(x, texte, nom);
  await vienne(`« ${nom} » demande à entrer`);
  expect([nombre(), membres()?.includes(nom) ?? false]).toEqual([n, false]);
  await approuverIci();
  await vienne('La réponse est au relais');
  await syncGroup(x, RELAIS.url, { name: nom });
  await vienne(`Relié avec ${nom}`);
  expect(lignes(x)).toEqual(lignes(app.store));
}
async function radier(nom: string) {
  await presser(`Radier ${nom}`);
  await presser('Radier cet appareil');
  await confirmer();
  await lire(`« ${nom} » : radié`);
}

/** Radier pendant que le relais se tait : la coupure se redit, puis se finit. `jamais` : une version cassée, où elle ne repartirait pas. */
async function radierRelaisMuet(jamais = false) {
  const [b, c] = await enGroupe('Portable', 'Tablette');
  const ancien = relais.salon((await import('@tirelire/core')).relayRoom(app.store))!;
  ecrire(c!, 'de-c, pas encore parti');
  relais.muet = true;
  await radier('Portable');
  await attendre(() => app.groupe.cuts.length === 1, 'la coupure due');
  expect(app.groupe.cuts[0]!.text).toMatch(/Portable.*relais\.exemple\.invalid/);
  await rouvrirLApplication();
  app.go('sync');
  await rendu();
  expect(page()).toContain(app.groupe.cuts[0]!.text.replace(/\s+/g, ' '));
  expect(page()).toContain('un appareil radié peut encore y lire');
  relais.muet = false;
  if (!jamais) await presser('Synchroniser maintenant');
  await attendre(() => app.groupe.cuts.length === 0, 'la fin de la coupure');
  expect([ancien.ferme, ancien.depots.length]).toEqual([true, 1]);
  ecrire(app.store, 'apres');
  await auCalme(app.store, c!);
  expect(ids(c!)).toEqual(expect.arrayContaining(['apres', 'de-c, pas encore parti']));
  await sync(b!);
  expect([ids(b!).includes('apres'), groupStanding(b!)?.status]).toEqual([false, 'removed']);
}

describe('[niveau 0] I8 · #925 · par l’écran : entrer, échanger, radier, sans perte', () => {
  it('5, 6, 8, 20, 21, 23 · par le relais : l’application invite et approuve deux appareils ; l’un radié, l’autre continue sans geste', async () => {
    await ouvrir();
    const [b, c] = [await neuf('bbbbbbbbbbbb'), await neuf('cccccccccccc')];
    await entrerIci(b, await inviterPar(RELAIS.url), 'Portable');
    await entrerIci(c, await inviterEncore(), 'Tablette');
    ecrire(b, 'de-b');
    await sync(b);
    ecrire(c, 'de-c, pas encore parti');
    ecrire(app.store, 'd-ici');
    await radier('Portable');
    await lire('La coupure est finie');
    ecrire(b, 'apres, de-b');
    await sync(b);
    await auCalme(app.store, c);
    expect(ids(c)).toEqual(expect.arrayContaining(['ici', 'de-b', 'd-ici', 'de-c, pas encore parti']));
    expect([ids(c).includes('apres, de-b'), ids(b).includes('d-ici'), groupStanding(b)?.status]).toEqual([false, false, 'removed']);
  });

  it('10 à 12, 9, 24 · l’application rejoint, rechargée, l’hôte fermé ; radiée, elle garde ses données et le dit ; approuvée de nouveau, elle apporte tout', async () => {
    const a = commencer(await neuf('aaaaaaaaaaaa'), 'Ordinateur');
    ecrire(a, 'chez-a');
    await ouvrir(false);
    await rejoindre(await inviteThroughRelay(a, RELAIS.url, parRelais));
    const n = nombre();
    expect([app.aLaCle, app.relais, app.store.isBlank()]).toEqual([false, undefined, true]);
    await rouvrirLApplication();
    app.go('sync');
    await attendre(() => nombre() === n, 'le même nombre');
    await approuverQuandIlVient(a);
    await vienne('Relié avec Ordinateur');
    await attendre(() => ids(app.store).includes('chez-a'), 'les lignes');
    await auCalme(a, app.store);

    removeMembers(a, [memberList(a)!.members.find((m) => m.name !== 'Ordinateur')!.id]);
    await sync(a);
    ecrire(a, 'apres');
    await sync(a);
    await presser('Synchroniser maintenant');
    await vienne('Cet appareil a été radié du groupe');
    ecrire(app.store, 'saisi radié');
    app.reload();
    await rendu();
    expect([ids(app.store).includes('chez-a'), ids(app.store).includes('apres')]).toEqual([true, false]);
    expect(['Synchroniser maintenant', 'Inviter un autre appareil', 'Radier Ordinateur'].map((b) => !!bouton(b))).toEqual([false, false, false]);
    await rejoindre(await inviteThroughRelay(a, RELAIS.url, parRelais));
    await approuverQuandIlVient(a);
    await vienne('Relié avec Ordinateur');
    await auCalme(a, app.store);
    expect(ids(a)).toEqual(['apres', 'chez-a', 'saisi radié']);
  });

  it('14, 15 · en direct : refusé, rien n’est parti ; approuvé, tout s’échange ; deux membres, ensuite, sans nombre ni confirmation, même la clé changée d’un côté', async () => {
    await ouvrir();
    const vierge = await neuf('cccccccccccc');
    for (const accorde of [false, true]) {
      const [x, y] = memoryTransportPair();
      fil = x;
      if (!accorde) await inviterSansRelais();
      else await inviterEncore();
      requestEntry(vierge, readEntryInvitation(montree()!), { name: 'Portable' });
      const { createEntryAnswer } = await import('@tirelire/core');
      const rend = await createEntryAnswer(vierge, 'r');
      const entre = enterDirect(vierge, y, { name: 'Portable' });
      await remplir('Réponse de l\'autre', rend);
      await presser('Relier');
      await vienne('« Portable » demande à entrer');
      expect([nombre(), ids(vierge), membres()?.length]).toEqual([currentEntryRequest(vierge)!.number, [], 1]);
      if (accorde) await approuverIci();
      else await presser('Refuser');
      expect((await entre).entry).toMatchObject({ accepted: accorde });
      if (accorde) await vienne('Relié avec Portable');
      else await lire('« Portable » est refusé : rien ne lui a été donné');
      expect(ids(vierge)).toEqual(accorde ? ids(app.store) : []);
    }
    // La clé change chez l'un ; ils se retrouvent en direct.
    const tiers = await neuf('dddddddddddd');
    await faireEntrer(vierge, tiers, 'Vieux');
    removeMembers(vierge, [idDe(vierge, 'Vieux')]);
    ecrire(vierge, 'plus-tard');
    ecrire(app.store, 'ici-aussi');
    const [x, y] = memoryTransportPair();
    fil = x;
    const texte = await inviterEncore();
    requestEntry(vierge, readEntryInvitation(texte), { name: 'Portable' });
    const { createEntryAnswer } = await import('@tirelire/core');
    const rend = await createEntryAnswer(vierge, 'r');
    const entre = enterDirect(vierge, y, { name: 'Portable' });
    await remplir('Réponse de l\'autre', rend);
    await presser('Relier');
    await entre;
    await attendre(() => ids(app.store).includes('plus-tard'), 'la ligne');
    expect([nombre(), !!document.querySelector('[aria-label="Confirmer"]'), lignes(vierge)]).toEqual(['', false, lignes(app.store)]);
    expect([app.store.getLocal('dataset_key') === vierge.getLocal('dataset_key'), relais.requetes]).toEqual([true, []]);
  });

  it('8 · la réponse qui n’a pas pu partir part à la synchronisation suivante, même après les dix minutes', async () => {
    await ouvrir();
    const texte = await inviterPar(RELAIS.url);
    const b = await neuf('bbbbbbbbbbbb');
    await demander(b, texte, 'Portable');
    await vienne('demande à entrer');
    relais.muet = true;
    await approuverIci();
    await lire('n’a pas pu partir');
    app.switchTab('plan');
    vi.setSystemTime(Date.now() + INVITATION_LIFE_MS + 60_000);
    await rouvrirLApplication();
    app.go('sync');
    relais.muet = false;
    await rendu();
    if (bouton('Synchroniser maintenant')) await presser('Synchroniser maintenant');
    await attendre(() => app.groupe.replies.length === 0, 'la réponse partie');
    await rendu();
    expect(page()).not.toContain('n’a pas pu partir');
    await syncGroup(b, RELAIS.url, { name: 'Portable' });
    expect(lignes(b)).toEqual(lignes(app.store));
  });

  it('13 · un autre jeu s’ouvre à côté ; refusée, l’application fermée entre-temps, il s’en va, et celui d’avant se rouvre avec ses données', async () => {
    const a = commencer(await neuf('aaaaaaaaaaaa'), 'Ordinateur');
    ecrire(a, 'chez-a');
    await ouvrir();
    const premier = app.jeu;
    await rejoindre(await inviteThroughRelay(a, RELAIS.url, parRelais));
    expect(app.jeu).not.toBe(premier);
    await rouvrirLApplication();
    app.go('sync');
    await attendre(() => !!nombre(), 'le nombre');
    const { refuseEntry, serveEntryThroughRelay } = await import('@tirelire/core');
    for (let i = 0; i < 100 && !currentInvitation(a)?.asking; i++) {
      await pause();
      await serveEntryThroughRelay(a);
    }
    refuseEntry(a, currentInvitation(a)!.asking!);
    await serveEntryThroughRelay(a);
    await attendre(() => app.jeu === premier && app.ready && app.jeux.length === 1, 'le retour');
    expect([ids(app.store), currentEntryRequest(app.store), memberList(app.store)]).toEqual([['ici'], undefined, undefined]);
    await lire('refusé');
  });

  it('21, 23 · radier, le relais muet : la coupure due se redit après une fermeture, et se finit à la synchronisation suivante, sans perte', () => radierRelaisMuet());
  it.fails('témoin rouge · une radiation dont l’ancien salon reste ouvert', () => radierRelaisMuet(true));

  it('22, 24 · sans relais, l’annonce que donne l’écran apprend la clé à ceux qui restent, et au radié qu’il l’est', async () => {
    const [b, c] = await enGroupe('Portable', 'Tablette');
    app.refuserLeRelais();
    await rendu();
    const n = relais.requetes.length;
    await radier('Portable');
    await presser('Copier l’annonce');
    await attendre(() => !!valeur('Annonce (texte)'), 'l’annonce');
    const annonce = valeur('Annonce (texte)')!;
    const { readKeyAnnouncement } = await import('@tirelire/core');
    await readKeyAnnouncement(c!, annonce);
    await readKeyAnnouncement(b!, annonce);
    expect([groupStanding(c!), groupStanding(b!)?.status, relais.requetes.length]).toEqual([undefined, 'removed', n]);
    ecrire(c!, 'de-c');
    await receiveBundleFile(app.store, (await makeBundleFile(c!)).text);
    expect(ids(app.store)).toContain('de-c');
    // Collée dans l'écran : une clé changée ailleurs s'apprend, puis la radiation d'ici.
    removeMembers(c!, [memberList(c!)!.members.find((m) => m.name === 'Téléphone')!.id]);
    app.invitationRecue = await keyAnnouncementText(c!);
    await rendu();
    await presser('Lire l’annonce');
    await lire('Cet appareil a été radié du groupe');
    expect(ids(app.store)).toContain('de-c');
  });
});

/** Un poste de la ligne de commande. Pendant qu'il joue, l'écran d'à côté peut interroger le relais : ce qui part n'est pas ici ce que l'on juge. */
class Session extends Poste {
  override async jouer(commande: string, ...args: string[]) {
    let [sortie, erreur] = ['', ''];
    const code = await executer([commande, 'budget.sqlite', ...args], { cwd: this.cwd, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
    return { code, erreur, json: sortie ? (JSON.parse(sortie) as Record<string, any>) : {} };
  }
}
async function session(nom: string): Promise<Session> {
  const p = new Session(nom);
  await p.parLeCoeur((s) => setDeviceName(s, nom));
  return p;
}

/** « Synchroniser maintenant », jusqu'au bout : reçu, puis déposé. */
async function synchroIci() {
  await presser('Synchroniser maintenant');
  await attendre(() => bouton('Synchroniser maintenant')?.disabled === false, 'la fin de l’échange');
}

/** L'application et la ligne de commande convergent. `sourde` : une version cassée, dont la dernière écriture ne partirait pas. */
async function avecLaLigneDeCommande(sourde = false) {
  await ouvrir();
  const p = await session('Session');
  // Par le relais, l'application invite.
  writeFileSync(p.chemin('i.txt'), await inviterPar(RELAIS.url));
  const { number } = await p.fait('rejoindre', '--invitation', 'i.txt');
  await p.synchro();
  await vienne('« Session » demande à entrer');
  expect(nombre()).toBe(number);
  await approuverIci();
  await vienne('La réponse est au relais');
  expect((await p.synchro())['entry']).toMatchObject({ status: 'approved' });
  await vienne('Relié avec Session');
  await p.ecrire('de la session');
  if (!sourde) await p.synchro();
  app.upsert('categories', { id: 'de l’application', name: 'x', nature: 'expense' });
  await synchroIci();
  expect(ids(app.store)).toContain('de la session');
  await p.synchro();
  expect(await p.lignes()).toEqual(ids(app.store));
  // La session fait entrer un poste par fichier ; l'application le radie, et la session continue sans geste.
  const q = await session('Autre session');
  const { invitation } = await p.bien('inviter', '--sans-relais');
  const { request } = await q.fait('rejoindre', '--invitation', invitation as string);
  const { reply } = await p.fait('approuver', '--demande', request as string);
  expect(await q.fait('rejoindre', '--reponse', reply as string)).toMatchObject({ accepted: true });
  await p.synchro();
  await synchroIci();
  expect(membres()).toContain('Autre session');
  await radier('Autre session');
  await lire('La coupure est finie');
  await p.ecrire('après la radiation');
  await p.synchro();
  await synchroIci();
  expect(await p.lignes()).toEqual(ids(app.store));
  expect(ids(app.store)).toContain('après la radiation');
  expect([p.membres().map((m) => m.name).sort(), p.cle()]).toEqual([membres(), app.store.getLocal('dataset_key')]);
}

describe('[niveau 0] I8 · #925 · l’application et la ligne de commande', () => {
  it('26 · l’application fait entrer la ligne de commande par le relais ; elles convergent, et la radiation faite à l’écran se suit', () => avecLaLigneDeCommande());
  it.fails('témoin rouge · une session dont l’écriture n’arrive pas à l’écran', () => avecLaLigneDeCommande(true));

  it('26 · la ligne de commande fait entrer l’application, par le relais', async () => {
    const p = await session('Session');
    await p.ecrire('de la session');
    const { invitation } = await p.fait('inviter', '--relais', RELAIS.url);
    await ouvrir(false);
    await rejoindre(p.lire((invitation as string).split('/').at(-1)!));
    await vienne('En attente d’être approuvé');
    await attendre(() => relais.requetes.some((r) => r.methode === 'POST'), 'la demande');
    let asking: { number: string }[] = [];
    for (let i = 0; i < 50 && !asking.length; i++) asking = ((await p.synchro())['askingToEnter'] ?? []) as typeof asking;
    expect(asking).toMatchObject([{ number: nombre() }]);
    await p.fait('approuver');
    await p.synchro();
    await vienne('Relié avec Session');
    await attendre(() => ids(app.store).includes('de la session'), 'les lignes');
    expect([app.relais, app.store.getLocal('dataset_key')]).toEqual([RELAIS.url, p.cle()]);
  });

  it('26, 16 · l’une et l’autre se font entrer par fichier et par texte, sans aucune requête ; les paquets s’échangent', async () => {
    await ouvrir();
    const p = await session('Session');
    writeFileSync(p.chemin('i.txt'), await inviterSansRelais());
    const { request, number } = await p.fait('rejoindre', '--invitation', 'i.txt');
    await remplir('Demande de l’autre appareil', p.lire((request as string).split('/').at(-1)!));
    await presser('Lire la demande');
    await vienne('« Session » demande à entrer');
    expect(nombre()).toBe(number);
    await approuverIci();
    await presser('Copier la réponse');
    await attendre(() => !!valeur('Réponse (texte)'), 'la réponse');
    writeFileSync(p.chemin('r.txt'), valeur('Réponse (texte)')!);
    expect(await p.fait('rejoindre', '--reponse', 'r.txt')).toMatchObject({ accepted: true });
    writeFileSync(p.chemin('p.json'), (await makeBundleFile(app.store)).text);
    await p.fait('recevoir-paquet', '--paquet', 'p.json');
    expect([await p.lignes(), relais.requetes]).toEqual([['ici'], []]);
  });
});

describe('[niveau 1] C2 · #925 · sans relais, sans direct, sans appareil photo et sans passkey', () => {
  it('7, 16 · l’application invite et approuve par des textes et le code de secours ; un texte au mauvais endroit se dit ; la suite mène aux paquets', async () => {
    await ouvrir();
    const texte = await inviterSansRelais();
    expect([bouton('Scanner la réponse'), app.protection?.par.includes('passkey') ?? false]).toEqual([undefined, false]);
    const b = await neuf('bbbbbbbbbbbb');
    requestEntry(b, readEntryInvitation(texte), { name: 'Portable' });
    await remplir('Demande de l’autre appareil', texte);
    await presser('Lire la demande');
    await attendre(() => /demande/i.test(document.querySelector('[role="alert"]')?.textContent ?? ''), 'le refus, et le texte qu’il faut');
    await remplir('Demande de l’autre appareil', await entryRequestText(b));
    await presser('Lire la demande');
    await approuverIci();
    await presser('Copier la réponse');
    await attendre(() => !!valeur('Réponse (texte)'), 'la réponse');
    expect(await readEntryReply(b, valeur('Réponse (texte)')!)).toMatchObject({ accepted: true });
    await presser('C’est donné');
    await presser('Ouvrir les paquets, dans Réglages');
    await attendre(() => !!bouton('Exporter un paquet'), 'les paquets');
    await receiveBundleFile(b, (await makeBundleFile(app.store)).text);
    expect([lignes(b), relais.requetes]).toEqual([lignes(app.store), []]);
  });

  /** `muette` : une version cassée, qui ne dirait pas quel texte il faut. */
  const parTexte = async (muette = false) => {
    const { approveEntry, entryReplyText, readEntryRequest } = await import('@tirelire/core');
    const a = commencer(await neuf('aaaaaaaaaaaa'), 'Ordinateur');
    ecrire(a, 'chez-a');
    await ouvrir(false);
    await rejoindre(inviteToGroup(a, parRelais));
    await presser('Copier ma demande');
    await attendre(() => !!valeur('Votre demande (texte)'), 'la demande');
    if (!muette) await remplir('Réponse de l’appareil qui invite', valeur('Votre demande (texte)')!);
    if (!muette) await presser('Lire la réponse');
    await attendre(() => /réponse/i.test(document.querySelector('[role="alert"]')?.textContent ?? ''), 'le refus, et le texte qu’il faut');
    await readEntryRequest(a, valeur('Votre demande (texte)')!);
    expect(currentInvitation(a)!.asking!.number).toBe(nombre());
    approveEntry(a, currentInvitation(a)!.asking!);
    await remplir('Réponse de l’appareil qui invite', (await entryReplyText(a))!.text);
    await presser('Lire la réponse');
    await lire('Ouvrir les paquets, dans Réglages');
    await receiveBundleFile(app.store, (await makeBundleFile(a)).text);
    expect([lignes(app.store), relais.requetes]).toEqual([lignes(a), []]);
  };
  it('16 · l’application demande, et lit la réponse', () => parTexte());
  it.fails('témoin rouge · un texte au mauvais endroit que rien ne dit', () => parTexte(true));
});

/** Répond « Non » ou « Oui… » à la question des passkeys (#927). */
async function cocher(reponse: string) {
  tous<HTMLLabelElement>('label').find((l) => t(l) === reponse)!.querySelector('input')!.click();
  await rendu();
}

/** Tout ce que garde le navigateur, et tout ce que montre la page, son adresse et son histoire. */
const vu = () => [page(), location.href, JSON.stringify(history.state), ...[...document.querySelectorAll('input, textarea')].map((c) => (c as HTMLInputElement).value)].join('\n');
const secretsIci = () => [app.store.getLocal('dataset_key'), app.store.getLocal('identity_secret'), app.store.getLocal('requested_identity_secret')].filter((x): x is string => !!x);
const envoye = () => relais.requetes.map((r) => `${r.url.href} ${JSON.stringify(r.corps)}`).join('\n');
const garde = () => JSON.stringify([...toutGardeEnTexte()]);
function* toutGardeEnTexte() {
  for (const [c, v] of Object.entries(toutGarde() as Record<string, unknown>)) yield `${c} ${typeof v === 'string' ? v : JSON.stringify(v)}`;
}

/** Une invitation périmée, l'application sur un autre écran. `gardee` : une version cassée, qui en garderait le secret. */
async function secretOublie(gardee = false) {
  await ouvrir();
  const { secret } = readEntryInvitation(await inviterPar(RELAIS.url));
  await app.ecrireMaintenant();
  expect(garde()).toContain(secret);
  app.switchTab('plan');
  await rendu();
  // Aucun geste : seule l'heure passe.
  vi.useRealTimers();
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: new Date('2026-09-20T12:00:00+02:00') });
  try {
    app.lireLeGroupe();
    const reste = app.groupe.invitation!.until! - Date.now();
    vi.advanceTimersByTime(gardee ? reste - 1000 : reste + 100);
  } finally {
    const now = Date.now();
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date'], now });
  }
  await app.ecrireMaintenant();
  await pause(1000);
  expect([garde().includes(secret), secretsIci().length]).toEqual([false, 2]);
}

describe('[niveau 0] I7 · #925 · rien ne s’approuve ni ne se radie sans confirmer, et rien ne sort', () => {
  it('7, 20, 28 · fenêtre annulée, mauvais code, passkey d’un autre profil : rien ; chaque geste se confirme, sans requête ni secret gardé ; refuser, non', async () => {
    // La passkey d'ici est du groupe aussi, dès qu'il passe par un relais (#927) : seuls les appareils se comptent.
    const appareils = () => app.groupe.members?.filter((m) => m.kind === 'appareil');
    installerLesPasskeys();
    try {
      const code = await avecPasskey();
      app.go('sync');
      await rendu();
      const b = await neuf('bbbbbbbbbbbb');
      await demander(b, await inviterPar(RELAIS.url), 'Portable');
      await vienne('demande à entrer');
      await attendre(() => !!app.passkeys.statut?.upToDate, 'le trousseau');
      const departs = () => relais.requetes.filter((r) => r.methode !== 'GET').length;
      const [avant, fenetres] = [departs(), demandes.length];
      fenetre.donner = 'annule';
      await presser('Approuver');
      await lire('Rien n’est confirmé, et rien n’est fait');
      expect([appareils()?.length, demandes.length - fenetres]).toEqual([1, 1]);
      // Sans saisie : la passkey d'un autre profil, puis un mauvais code.
      await expect(app.confirmer({ passkey: new Uint8Array(32).fill(7) })).rejects.toThrow();
      await confirmer('AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA');
      await attendre(() => !!document.querySelector('[aria-label="Confirmer"] [role="alert"]'), 'le refus');
      expect([appareils()?.length, departs()]).toEqual([1, avant]);
      fenetre.donner = 'secret';
      await presser('Confirmer avec la passkey');
      await vienne('La réponse est au relais');
      await syncGroup(b, RELAIS.url, { name: 'Portable' });
      await vienne('Relié avec Portable');
      // Radier demande de nouveau : approuver n'a rien ouvert.
      const apres = demandes.length;
      fenetre.donner = 'annule';
      await presser('Radier Portable');
      await cocher('Non');
      await presser('Radier cet appareil');
      await lire('Rien n’est confirmé, et rien n’est fait');
      expect([appareils()?.length, demandes.length - apres]).toEqual([2, 1]);
      await presser('Renoncer');
      expect(appareils()).toHaveLength(2);
      fenetre.donner = 'secret';
      // Refuser ne se confirme pas.
      const c = await neuf('cccccccccccc');
      await demander(c, await inviterEncore(), 'Inconnu');
      await vienne('« Inconnu » demande à entrer');
      const n = demandes.length;
      await presser('Refuser');
      await lire('« Inconnu » est refusé');
      expect([appareils()?.length, demandes.length]).toEqual([2, n]);
      await app.ecrireMaintenant();
      const valeurPrf = demandes.at(-1)!.options['extensions'].prf.eval.first as Uint8Array;
      const secretPasskey = Buffer.from(secretDe(passkeys[0]!, valeurPrf));
      for (const s of [code, code.replace(/-/g, ''), secretPasskey.toString('base64'), secretPasskey.toString('base64url')]) expect([garde().includes(s), envoye().includes(s), page().includes(s)]).toEqual([false, false, false]);
    } finally {
      retirerLesPasskeys();
    }
  });

  it('6, 7 · un autre demandeur pendant la confirmation : rien ne s’approuve, et l’écran propose de refaire ; un radié ne peut qu’être refusé', async () => {
    const [b] = await enGroupe('Portable');
    const texte = await inviterEncore();
    const [c, d] = [await neuf('cccccccccccc'), await neuf('dddddddddddd')];
    await demander(c, texte, 'Tablette');
    await vienne('« Tablette » demande à entrer');
    await presser('Approuver');
    await attendre(() => !!document.querySelector('[aria-label="Confirmer"]'), 'la confirmation');
    await demander(d, texte, 'Tablette');
    await confirmer();
    await attendre(() => !!bouton('Refaire l’invitation'), 'la suite');
    expect([membres(), bouton('Approuver')]).toEqual([['Portable', 'Téléphone'], undefined]);
    // Portable, qui ignore qu'il est radié, demande encore.
    const encore = await copie(b!);
    await presser('Annuler l’invitation');
    await radier('Portable');
    await lire('La coupure est finie');
    const neuve = await inviterEncore();
    await demander(encore, neuve, 'Portable');
    await vienne('« Portable » demande à entrer');
    expect([bouton('Approuver'), !!bouton('Refuser'), page().includes('a été radié de ce groupe')]).toEqual([undefined, true, true]);
  });

  it('9 · l’heure passée, le secret de l’invitation s’oublie de ce que l’appareil garde, sur un autre écran', () => secretOublie());
  it('9 · et à la réouverture, si l’application était fermée ; l’écran propose de refaire l’invitation', async () => {
    await ouvrir();
    const { secret } = readEntryInvitation(await inviterPar(RELAIS.url));
    await app.ecrireMaintenant();
    vi.setSystemTime(Date.now() + INVITATION_LIFE_MS + 1000);
    await rouvrirLApplication();
    await pause(1000);
    await app.ecrireMaintenant();
    expect(garde()).not.toContain(secret);
    app.go('sync');
    await rendu();
    expect([montree(), !!bouton('Refaire l’invitation')]).toEqual([undefined, true]);
  });
  it.fails('témoin rouge · un secret d’invitation gardé après son heure', () => secretOublie(true));

  it('28 · rien ne part avant le relais choisi ni avant « Rejoindre » ; à chaque étape, ni la clé ni le secret d’une identité ne se voient ni ne partent', async () => {
    const vus: string[] = [];
    const regarder = () => {
      vus.push(vu());
      for (const s of secretsIci()) expect([vus.some((t) => t.includes(s)), envoye().includes(s)]).toEqual([false, false]);
    };
    await ouvrir();
    relais.requetes = [];
    await presser('Inviter un autre appareil');
    await pause(400);
    expect(relais.requetes).toEqual([]);
    await presser('Annuler');
    const texte = await inviterPar(RELAIS.url);
    regarder();
    const b = await neuf('bbbbbbbbbbbb');
    await demander(b, texte, 'Portable');
    await vienne('demande à entrer');
    regarder();
    await presser('Approuver');
    regarder();
    await confirmer();
    await vienne('La réponse est au relais');
    regarder();
    await syncGroup(b, RELAIS.url, { name: 'Portable' });
    await vienne('Relié avec Portable');
    await radier('Portable');
    regarder();
    await presser('Copier l’annonce');
    await attendre(() => !!valeur('Annonce (texte)'), 'l’annonce');
    regarder();
  });
  it('28 · de même pour l’application qui rejoint : rien ne part avant « Rejoindre », et ses secrets ne se voient pas', async () => {
    const a = commencer(await neuf('aaaaaaaaaaaa'), 'Ordinateur');
    const texte = await inviteThroughRelay(a, RELAIS.url, parRelais);
    await ouvrir(false);
    relais.requetes = [];
    app.invitationRecue = texte;
    await rendu();
    await pause(400);
    expect([page().includes('Ce qu’il ne voit jamais'), relais.requetes]).toEqual([true, []]);
    await rejoindre(texte);
    const dits = [vu()];
    await presser('Copier ma demande');
    await attendre(() => !!valeur('Votre demande (texte)'), 'la demande');
    dits.push(vu());
    await approuverQuandIlVient(a);
    await vienne('Relié avec Ordinateur');
    dits.push(vu());
    for (const s of [...secretsIci(), a.getLocal('dataset_key')!, a.getLocal('identity_secret')!]) expect([dits.some((t) => t.includes(s)), envoye().includes(s)]).toEqual([false, false]);
  });
});

/** Un appareil de la version d'avant, relié à deux autres : l'application, mise à jour. Chacun a saisi quelque chose que les autres n'ont pas. */
async function davant() {
  await ouvrir();
  donnerLaCle(app.store, app.store.datasetId);
  setRelayAddress(app.store, RELAIS.url);
  await deposerDAvant(app.store);
  const autres = [await neuf('bbbbbbbbbbbb'), await neuf('cccccccccccc')];
  for (const [i, s] of autres.entries()) {
    donnerLaCle(s, app.store.datasetId);
    setRelayAddress(s, RELAIS.url);
    setDeviceName(s, ['Portable', 'Tablette'][i]!);
  }
  await lireDAvant(...autres);
  for (const s of autres) expect(ids(s)).toEqual(ids(app.store));
  for (const [s, id] of [[app.store, 'd-ici'], [autres[0]!, 'de-b'], [autres[1]!, 'de-c']] as const) ecrire(s, id);
  await deposerDAvant(autres[0]!); // B a déposé le sien, C non
  app.reload();
  await rendu();
  relais.requetes = [];
  return autres as [LedgerStore, LedgerStore];
}
const TOUT = ['d-ici', 'de-b', 'de-c', 'ici'];
/** L'application se met à jour la première. `perdre` : une version cassée, qui perdrait ce que C n'avait pas envoyé. */
async function miseAJourAvant(perdre = false) {
  const [b, c] = await davant();
  // 1 et 2 : l'écran le dit, et rien ne s'échange.
  expect(page()).toMatch(/à approuver.*identité.*en écarter un sans rien refaire.*une fois.*Commencez sur un seul.*Rien n’est perdu/);
  expect(bouton('Synchroniser maintenant')).toBeUndefined();
  await expect(app.garderAvantDEnvoyer(app.store)).resolves.toBeUndefined();
  app.go('settings');
  await rendu();
  expect(bouton('Exporter un paquet')).toBeUndefined();
  app.go('sync');
  await rendu();
  // 3 : renoncer, puis le relais muet : rien ne commence.
  await presser('Inviter un autre appareil');
  expect(page()).toContain(FIRST_INVITATION_WARNING.replace(/\s+/g, ' '));
  await presser('Renoncer');
  expect([memberList(app.store), relais.requetes]).toEqual([undefined, []]);
  relais.muet = true;
  await presser('Inviter un autre appareil');
  await presser('Continuer');
  await attendre(() => !!bouton('Continuer sans relais'), 'l’échec');
  expect([memberList(app.store), app.aApprouver]).toEqual([undefined, true]);
  relais.muet = false;
  await presser('Réessayer');
  await attendre(() => !!montree(), 'l’invitation');
  expect(ids(app.store)).toEqual(['d-ici', 'de-b', 'ici']); // lu avant de commencer
  const texte = montree()!;
  // 4 : les appareils d'avant l'apprennent de l'ancien salon, et ne lisent pas l'invitation ; leur invitation se refuse ici.
  expect([lireCode(texte)['v'], 'key' in lireCode(texte)]).toEqual([2, false]);
  for (const s of [b, c]) await apprendre(s);
  // Mis à jour, puis approuvés, ils apportent tout.
  let suite = texte;
  const c2 = perdre ? await neuf('dddddddddddd') : c;
  await entrerIci(b, suite, 'Portable');
  suite = await inviterEncore();
  await entrerIci(c2, suite, 'Tablette');
  await auCalme(app.store, b, c2);
  expect(ids(app.store)).toEqual(TOUT);
}

describe('[niveau 0] C8 · #925 · un appareil d’avant le groupe, relié à deux autres', () => {
  it('1 à 4 · mis à jour le premier, il commence le groupe ; les autres, approuvés, apportent tout ce qu’ils avaient écrit', () => miseAJourAvant());
  it.fails('témoin rouge · un appareil mis à jour qui n’apporte pas ce qu’il avait écrit', () => miseAJourAvant(true));

  it('3 · mis à jour le dernier : un autre a commencé ; l’écran dit de se faire inviter par lui, et rien n’est perdu', async () => {
    const [b, c] = await davant();
    const invitation = await inviteThroughRelay(b, RELAIS.url, { kind: 'appareil', name: 'Portable' });
    await presser('Inviter un autre appareil');
    await presser('Continuer');
    await vienne('faites-vous inviter par lui');
    expect([memberList(app.store), bouton('Inviter un autre appareil'), ids(app.store).includes('d-ici')]).toEqual([undefined, undefined, true]);
    await rejoindre(invitation);
    await approuverQuandIlVient(b);
    await vienne('Relié avec Portable');
    await apprendre(c);
    requestEntry(c, readEntryInvitation(await inviteThroughRelay(b, RELAIS.url, { kind: 'appareil', name: 'Portable' })), { name: 'Tablette', relay: true });
    const { pursueEntryThroughRelay } = await import('@tirelire/core');
    await pursueEntryThroughRelay(c);
    await approuver(b);
    await syncGroup(c, RELAIS.url, { name: 'Tablette' });
    await auCalme(app.store, b, c);
    expect(ids(app.store)).toEqual(TOUT);
  });

  it('4 · l’invitation, la réponse et le paquet d’un appareil d’avant se refusent, sans rien changer, en disant de le mettre à jour', async () => {
    const [b] = await davant();
    const vieux = await copie(b); // celui-là ne se met pas à jour
    await presser('Inviter un autre appareil');
    await presser('Continuer');
    await attendre(() => !!montree(), 'l’invitation');
    const avant = lignes(app.store);
    await expect(receiveBundleFile(app.store, JSON.stringify(await depotDAvant(vieux)))).rejects.toThrow(/mett(ez|re) à jour/i);
    await presser('Annuler l’invitation');
    fil = memoryTransportPair()[0];
    app.refuserLeRelais();
    await inviterSansRelais();
    await remplir('Réponse de l\'autre', await reponseDAvant(vieux));
    await presser('Relier');
    await attendre(() => /mett(ez|re) à jour/i.test(document.querySelector('[role="alert"]')?.textContent ?? ''), 'la mise à jour');
    await presser('Annuler l’invitation');
    app.invitationRecue = invitationDAvant(vieux, { name: 'Portable' });
    await rendu();
    expect([/mett(ez|re) à jour/i.test(page()), bouton('Rejoindre')?.disabled]).toEqual([true, true]);
    expect([lignes(app.store), membres()?.length]).toEqual([avant, 1]);
  });
});
