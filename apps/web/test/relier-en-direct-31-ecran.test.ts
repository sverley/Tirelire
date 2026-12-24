// @vitest-environment jsdom
/**
 * Tests du codeur de #31, points 10 à 12 : sans relais, à l'écran. La connexion est remplacée par un transport en
 * mémoire ; l'invitation, la réponse, l'écran et l'échange sont les vrais. La vraie connexion :
 * `navigateur/relier-en-direct-31.test.ts`. Données inventées (D84).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAnswer, createInvitation, joinWithInvitation, memoryTransportPair, readAnswer, readInvitation, runSync, type Transport } from '@tirelire/core';
import { app, attendre, ouvrirLApplication, rendu, saisir, t, tous } from './ecran';
import { ecrire, lignes, neuf, relais } from './salonDEssai';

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
const champ = (libelle: string) => tous<HTMLLabelElement>('label').find((l) => t(l).startsWith(libelle))?.querySelector('textarea') as unknown as HTMLInputElement;
async function presser(nom: string) {
  await attendre(() => !!bouton(nom) && !bouton(nom)!.disabled, `« ${nom} »`);
  bouton(nom)!.click();
  await rendu();
}
async function repondre(texte: string) {
  await saisir(champ('Réponse de l'), texte);
  await presser('Relier');
}
beforeEach(async () => {
  await ouvrirLApplication();
});
async function inviter() {
  app.upsert('categories', { id: 'ici', name: 'Courses d’ici', nature: 'expense' });
  app.go('sync');
  await rendu();
  await presser('Inviter un autre appareil');
  await presser('Relier sans relais');
  await attendre(() => !!champ('Invitation (texte)'), 'l’invitation');
  return readInvitation(champ('Invitation (texte)').value);
}

describe('[niveau 4] #31 · 10 à 12. sans relais', () => {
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
    const encore = readInvitation(champ('Invitation (texte)').value);
    expect([encore.key, encore.offer === inv.offer]).toEqual([inv.key, false]);
    await repondre(await createAnswer(b, encore.offer!, 'muette'));
    refuserLaConnexion!(new Error('Les deux appareils n’ont pas pu se connecter.'));
    await attendre(() => !!bouton('Recommencer') && !!bouton('Passer par le relais'), 'la suite');
    expect(page()).toContain('n’ont pas pu se connecter. Cet appareil garde la clé, et rien n\'est perdu.');
    await presser('Passer par le relais');
    await attendre(() => !!bouton('Utiliser ce relais'), 'le relais');
  });

  it('l’appareil qui rejoint : un clic, puis sa réponse ; une offre qui ne vaut plus garde la clé', async () => {
    const a = await neuf('a');
    ecrire(a, 'chez-a');
    app.invitationRecue = createInvitation(a, { name: 'Fixe', offer: 'muette' });
    app.go('sync');
    await rendu();
    expect(page()).toMatch(/gardez les deux ouverts.*Un serveur public/);
    await presser('Rejoindre');
    await attendre(() => !!champ('Réponse (texte)'), 'la réponse');
    expect(await readAnswer(a, 'muette', champ('Réponse (texte)').value)).toBe('reponse-a-muette');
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
