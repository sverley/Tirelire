// @vitest-environment jsdom
/**
 * Harnais d'audit de #965, second fichier de l'interface, hors registre : niveau 2 — composé des tests du codeur, complétés.
 * Point 3, les données venues par la passkey ; point 4, la demande refusée ou annulée ; points 5 et 6, commencer sans l'appareil perdu ; le tout par
 * l'écran, sans navigateur. Les points 1 à 3 sont dans `une-instance-965-harnais.test.ts`. Données inventées (D84).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { currentInvitation, DEVICE_LOST_WARNINGS, inviteThroughRelay, memberList, needsNewInvitation, refuseEntry, serveEntryThroughRelay, setRelayAddress, type LedgerStore } from '@tirelire/core';
import { app, attendre, ouvrirLApplication, rendu } from './ecran';
import { approuverIci, bouton, lire, montree, nombre, ouvrir, page, presser, vienne } from './groupeDEssai';
import { retenu } from './jeuxDEssai';
import { approuverQuandIlVient, commencer, demander, ecrire, lignes, neuf, relais, RELAIS } from './salonDEssai';
import { donnerLaCle } from './jeuDAvant';
import { ailleurs, parSynchronisation, passkeyDAilleurs, protege } from './passkey927';
import { chaqueTestSurUnAppareilNeuf } from './protectionDEssai';

vi.setConfig({ testTimeout: 60_000 });
vi.doMock('../src/lib/attente', async (vrai) => ({ ...(await vrai<typeof import('../src/lib/attente')>()), CADENCE: 150 }));
vi.doMock('../src/lib/webrtc', () => ({
  WebRtcPeer: class {
    connected = new Promise(() => undefined);
    createOffer = async () => ({ code: 'offre' });
    acceptOffer = async () => ({ code: 'reponse' });
    close() {}
  },
}));
afterEach(async () => {
  relais.muet = false;
  await retenu();
  await app.ecrireMaintenant();
});

const parRelais = { kind: 'appareil', name: 'Ordinateur' } as const;
const inviter = (a: LedgerStore) => inviteThroughRelay(a, RELAIS.url, parRelais);
const ids = (s: LedgerStore) => s.load().categories.map((c) => c.id).sort();
async function hote() {
  const a = commencer(await neuf('aaaaaaaaaaaa'), 'Ordinateur');
  ecrire(a, 'chez-a');
  return a;
}
async function coller(texte: string) {
  app.invitationRecue = texte;
  await rendu();
}
async function rejoindre(texte: string) {
  await coller(texte);
  const jeu = app.jeu;
  await presser('Rejoindre');
  await attendre(() => !!nombre(), 'le nombre');
  await retenu();
  return jeu;
}
async function aller(jeu: string) {
  await app.ouvrirJeu(jeu);
  app.go('sync');
  await rendu();
  await retenu();
}
/** Ouvert sur un jeu qui a des données, il rejoint, puis le quitte : l'autre attend, à côté. Rend l'hôte et le premier jeu. */
async function quiAttend() {
  const a = await hote();
  await ouvrir();
  const premier = app.jeu;
  await rejoindre(await inviter(a));
  return { a, premier };
}

describe('[niveau 2] #965 · une seule instance de chaque jeu, par l’écran', () => {
  it('4 · refusée après la nouvelle invitation, aucun jeu vide ne reste', async () => {
    const { a, premier } = await quiAttend();
    await aller(premier);
    await rejoindre(await inviter(a));
    await attendre(() => relais.requetes.some((r) => r.methode === 'POST'), 'la demande');
    for (let i = 0; i < 100 && !currentInvitation(a)?.asking; i++) {
      await new Promise((r) => setTimeout(r, 25));
      await serveEntryThroughRelay(a);
    }
    refuseEntry(a, currentInvitation(a)!.asking!);
    await serveEntryThroughRelay(a);
    await attendre(() => app.jeu === premier && app.ready && app.jeux.length === 1, 'le retour');
  });

  it('4 · annulée après la nouvelle invitation, aucun jeu vide ne reste', async () => {
    const { a, premier } = await quiAttend();
    await aller(premier);
    await rejoindre(await inviter(a));
    await presser('Annuler la demande');
    await attendre(() => app.jeu === premier && app.ready && app.jeux.length === 1, 'le retour');
  });
});

describe('[niveau 2] #965 · commencer sans l’appareil perdu, par l’écran', () => {
  /** Un jeu d'avant dont la clé a été remplacée ailleurs. */
  async function remplacee(avecRelais: boolean) {
    await ouvrir();
    donnerLaCle(app.store);
    if (avecRelais) setRelayAddress(app.store, RELAIS.url);
    const { keyId } = await import('@tirelire/core');
    app.store.setLocal('replaced_keys', JSON.stringify([keyId(app.store)]));
    app.reload();
    await rendu();
    expect([needsNewInvitation(app.store), !!bouton('Inviter un autre appareil')]).toEqual([true, false]);
    await lire('faites-vous inviter par lui');
  }
  it('5, 6 · le geste dit d’abord ce qu’il fait ; renoncer ne change rien ; le relais muet, réessayer ; l’invité a tout', async () => {
    await remplacee(true);
    const avant = JSON.stringify(app.store.instanceState().local);
    await presser('Je n’ai plus cet appareil');
    for (const l of DEVICE_LOST_WARNINGS) expect(page()).toContain(l);
    await presser('Renoncer');
    expect([JSON.stringify(app.store.instanceState().local), relais.requetes.length]).toEqual([avant, 0]);
    relais.muet = true;
    await presser('Je n’ai plus cet appareil');
    await presser('Continuer');
    await vienne('Rien n’a commencé');
    expect([memberList(app.store), needsNewInvitation(app.store)]).toEqual([undefined, true]);
    relais.muet = false;
    await presser('Réessayer');
    await attendre(() => !!montree(), 'l’invitation');
    const b = await neuf('bbbbbbbbbbbb');
    await demander(b, montree()!, 'Portable');
    await approuverIci();
    await vienne('La réponse est au relais');
    const { syncGroup } = await import('@tirelire/core');
    await syncGroup(b, RELAIS.url, { name: 'Portable' });
    await vienne('Relié avec Portable');
    expect([ids(b), app.aApprouver]).toEqual([ids(app.store), false]);
  });
  it('6 · sans relais retenu, le choix se demande, avec son avertissement ; sans relais, rien ne part', async () => {
    await remplacee(false);
    await presser('Je n’ai plus cet appareil');
    await presser('Continuer');
    await lire('Comment garder vos appareils à jour ?');
    await presser('Relier sans relais');
    await attendre(() => !!montree(), 'l’invitation');
    expect([memberList(app.store)?.members.length, relais.requetes.length]).toEqual([1, 0]);
  });
});

describe('[niveau 2] #965 · les données venues par la passkey', () => {
  chaqueTestSurUnAppareilNeuf();
  beforeEach(() => ouvrirLApplication('/', 'auVerrou'));

  it('3 · la passkey a fait entrer ces données à côté du jeu qui attend : approuvé ensuite, il s’en va, et l’écran mène à elles', async () => {
    const a = await ailleurs(passkeyDAilleurs(), 'Ordinateur');
    await protege();
    app.go('sync');
    await rendu();
    const premier = await rejoindre(await inviter(a));
    const attend = app.jeu;
    await aller(premier);
    await parSynchronisation();
    const tient = app.jeuTenu(a.datasetId)!;
    expect([app.jeux.length, tient.id === attend]).toEqual([3, false]);
    await aller(tient.id);
    const avant = lignes(app.store);
    await aller(attend);
    await approuverQuandIlVient(a);
    await vienne(`ces données sont déjà sur cet appareil : c’est votre jeu « ${tient.nom} »`);
    await attendre(() => app.jeux.length === 2 && app.jeu === tient.id && app.ready, 'le jeu de la passkey');
    expect(lignes(app.store)).toEqual(avant);
  });
});
