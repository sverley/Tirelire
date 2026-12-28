// @vitest-environment jsdom
/**
 * Harnais d'audit de #912 · points 5 à 7, sans navigateur : « Relier sans relais » n'interroge aucun serveur, sauf si l'utilisateur coche
 * « Passer par Internet », sur l'appareil qui invite comme sur celui qui rejoint ; un échec le propose. La connexion
 * est remplacée par une connexion muette qui retient les serveurs qu'on lui a donnés. Données inventées (D84).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEntryAnswer, inviteToGroup, readEntryInvitation, requestEntry } from '@tirelire/core';
import { app, attendre, ouvrirLApplication, rendu, saisir, t, tous } from './ecran';
import { commencer, neuf, RELAIS } from './salonDEssai';

const GOOGLE = 'stun:stun.l.google.com:19302';
/** Pour chaque connexion créée, les serveurs qu'elle interrogerait. */
const connexions: string[][] = [];
let refuser: ((e: Error) => void) | undefined;

vi.doMock('../src/lib/webrtc', async (original) => {
  const { WebRtcPeer: Vraie } = await original<typeof import('../src/lib/webrtc')>();
  return {
    WebRtcPeer: class {
      connected = new Promise<void>((_, non) => (refuser = non));
      constructor(role: 'offer' | 'answer', parInternet?: boolean) {
        this.connected.catch(() => undefined);
        new Vraie(role, parInternet); // le vrai, pour ce qu'il donne à `RTCPeerConnection`
      }
      createOffer = async () => ({ code: 'offre' });
      acceptOffer = async () => ({ code: 'reponse' });
      acceptAnswer = async () => undefined;
      transport = () => ({});
      close() {}
    },
  };
});

beforeEach(() => {
  connexions.length = 0;
  vi.stubGlobal('RTCPeerConnection', class {
    constructor(c: RTCConfiguration) {
      connexions.push((c.iceServers ?? []).flatMap((s) => s.urls));
    }
    createDataChannel = () => ({ addEventListener() {} });
    addEventListener() {}
  });
});
afterEach(() => vi.restoreAllMocks());

const page = () => t(document.body);
const bouton = (nom: string) => tous<HTMLButtonElement>('button').find((b) => t(b) === nom);
const champ = (libelle: string) => tous<HTMLLabelElement>('label').find((l) => t(l).startsWith(libelle))?.querySelector<HTMLTextAreaElement>('textarea');
const choix = () => tous<HTMLLabelElement>('label').filter((l) => t(l).startsWith('Passer par Internet')).map((l) => l.querySelector('input')!);
async function presser(nom: string) {
  await attendre(() => !!bouton(nom) && !bouton(nom)!.disabled, `« ${nom} »`);
  bouton(nom)!.click();
  await rendu();
}
async function cocher() {
  await attendre(() => choix().length > 0, 'le choix');
  expect(choix().map((c) => c.checked), 'un seul choix, décoché').toEqual([false]);
  choix()[0]!.click();
  await rendu();
}
const invitee = () => attendre(() => !!champ('Invitation (texte)'), 'l’invitation');
async function ouvrir() {
  await ouvrirLApplication();
  app.go('sync');
  await rendu();
}
/** L'appareil qui invite lit une réponse, et les deux ne se trouvent pas. */
async function echouer() {
  const b = await neuf('b');
  requestEntry(b, readEntryInvitation(champ('Invitation (texte)')!.value));
  await saisir(champ('Réponse de l')! as unknown as HTMLInputElement, await createEntryAnswer(b, 'r'));
  await presser('Relier');
  refuser!(new Error('Les deux appareils n’ont pas pu se connecter.'));
  await attendre(() => !!bouton('Recommencer'), 'l’échec');
}

describe('[niveau 1] principe 4 · #912 · se relier sans relais ne joint aucun tiers, sauf choix', () => {
  it('5 et 6 · celui qui invite : aucun serveur par défaut, à la première fois comme aux suivantes ; coché, pour cette fois', async () => {
    await ouvrir();
    await presser('Inviter un autre appareil');
    await attendre(() => !!bouton('Relier sans relais'), 'la question du relais');
    expect(page()).toMatch(/pas sur le même réseau.*Le serveur public de Google verra l'adresse internet de cet appareil, et aucune de vos données/);
    expect(choix().map((c) => c.checked)).toEqual([false]);
    await presser('Relier sans relais');
    await invitee();
    expect(connexions).toEqual([[]]);
    await presser('Annuler l’invitation');
    // Le jeu n'a pas de relais : « Inviter » relie aussitôt, donc le choix se voit avant.
    await cocher();
    await presser('Inviter un autre appareil');
    await invitee();
    expect(connexions.at(-1)).toEqual([GOOGLE]);
    const avant = JSON.stringify({ ...localStorage });
    expect(avant).not.toMatch(/internet/i);
    await presser('Annuler l’invitation');
    expect(choix().map((c) => c.checked), 'il ne vaut que pour cette fois').toEqual([false]);
    await presser('Inviter un autre appareil');
    await invitee();
    expect(connexions.at(-1)).toEqual([]);
  });

  it('6 · un jeu qui a un relais : le choix se propose avant « Synchroniser en direct », et s’oublie si l’on passe par le relais ou si l’on annule', async () => {
    await ouvrir();
    await presser('Inviter un autre appareil');
    await cocher();
    await presser('Annuler');
    await presser('Inviter un autre appareil');
    await cocher();
    await presser('Utiliser une autre adresse');
    await saisir(tous<HTMLLabelElement>('label').find((l) => t(l).startsWith('Adresse du relais'))!.querySelector('input')!, RELAIS.url);
    await presser('Utiliser ce relais');
    await invitee();
    await presser('Annuler l’invitation');
    await cocher();
    await presser('Synchroniser en direct, sans le relais');
    await invitee();
    expect(connexions).toEqual([[GOOGLE]]);
  });

  it.each([false, true])('5 et 6 · celui qui rejoint, coché : %s ; à côté d’un autre jeu aussi', async (coche) => {
    for (const aCote of [false, true]) {
      await ouvrir();
      if (aCote) {
        app.upsert('categories', { id: 'ici', name: 'Courses d’ici', nature: 'expense' });
        await rendu();
      }
      const a = commencer(await neuf('a'));
      app.invitationRecue = inviteToGroup(a, { kind: 'appareil', offer: 'offre' });
      await rendu();
      expect(connexions, 'rien avant le geste').toEqual([]);
      if (coche) await cocher();
      else expect(choix().map((c) => c.checked)).toEqual([false]);
      await presser('Rejoindre');
      await attendre(() => !!champ('Réponse (texte)'), 'la réponse');
      expect(connexions, aCote ? 'à côté' : 'dans ce jeu').toEqual([coche ? [GOOGLE] : []]);
      connexions.length = 0;
    }
  });

  it('[niveau 3] 7 · un échec sans ce serveur le dit, et propose le choix, le relais ou un fichier ; avec lui, il ne le propose plus', async () => {
    await ouvrir();
    await presser('Inviter un autre appareil');
    await presser('Relier sans relais');
    await invitee();
    await echouer();
    expect(page()).toMatch(/n’ont pas pu se connecter.*recommencez en passant par Internet.*passer par un relais/);
    expect(!!bouton('Passer par le relais')).toBe(true);
    await cocher();
    await presser('Recommencer');
    await invitee();
    expect(connexions).toEqual([[], [GOOGLE]]);
    await echouer();
    expect(page()).not.toContain('recommencez en passant par Internet');
    expect(page()).toContain('Vous pouvez aussi passer par un relais');
  });
});
