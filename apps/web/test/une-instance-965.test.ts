// @vitest-environment jsdom
/** Tests du codeur de #965, points 1 à 6, par l'écran, sans navigateur : une seule instance de chaque jeu, et commencer sans l'appareil perdu. Données inventées (D84). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { currentEntryRequest, currentInvitation, approveEntry, DEVICE_LOST_WARNINGS, entryReplyText, inviteThroughRelay, inviteToGroup, memberList, needsNewInvitation, readEntryRequest, refuseEntry, serveEntryThroughRelay, setRelayAddress, type LedgerStore } from '@tirelire/core';
import { app, attendre, rendu } from './ecran';
import { approuverIci, bouton, champ, lire, montree, nombre, ouvrir, page, presser, remplir, valeur, vienne } from './groupeDEssai';
import { retenu } from './jeuxDEssai';
import { approuverQuandIlVient, commencer, demander, ecrire, lignes, neuf, relais, RELAIS } from './salonDEssai';
import { donnerLaCle } from './jeuDAvant';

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
async function rejoindre(texte: string, geste = 'Rejoindre') {
  await coller(texte);
  const jeu = app.jeu;
  await presser(geste);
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
const datasets = () => app.jeux.map((j) => (j.id === app.jeu ? app.store.datasetId : j.dataset));
/** Ouvert sur un jeu qui a des données, il rejoint, puis le quitte : l'autre attend, à côté. Rend l'hôte et les deux jeux. */
async function quiAttend(avecDonnees = true) {
  const a = await hote();
  await ouvrir(avecDonnees);
  const premier = app.jeu;
  await rejoindre(await inviter(a));
  const attend = app.jeu;
  return { a, premier, attend };
}

describe('[niveau 4] #965 · une seule instance de chaque jeu', () => {
  it('1 · quitter le jeu qui attend, puis rejoindre par une nouvelle invitation, y revient ; la même garde le même nombre ; approuvé, les données y arrivent', async () => {
    const { a, premier, attend } = await quiAttend();
    expect(attend).not.toBe(premier);
    const nom = app.nomDuJeu;
    await aller(premier);
    const texte = await inviter(a);
    await coller(texte);
    expect(page()).toContain(`« ${nom} » attend déjà`);
    expect(champ('Nom du nouveau jeu')).toBeUndefined();
    await rejoindre(texte);
    const n = nombre();
    expect([app.jeu, app.jeux.length]).toEqual([attend, 2]);
    await aller(premier);
    await rejoindre(texte);
    expect([app.jeu, app.jeux.length, nombre()]).toEqual([attend, 2, n]);
    await approuverQuandIlVient(a);
    await vienne('Relié avec Ordinateur');
    await attendre(() => ids(app.store).includes('chez-a'), 'les données');
    expect([app.jeu, app.jeux.length]).toEqual([attend, 2]);
  });

  it('1 · passé les dix minutes, depuis un jeu ouvert vierge, et sans relais, par texte', async () => {
    const { a, premier, attend } = await quiAttend();
    await aller(premier);
    await app.creerJeu({ nom: 'Vide' });
    app.go('sync');
    await rendu();
    await retenu();
    expect([app.store.isBlank(), app.jeux.length]).toEqual([true, 3]);
    vi.setSystemTime(Date.now() + 11 * 60_000);
    await rejoindre(inviteToGroup(a, { ...parRelais, withoutRelay: true }));
    expect([app.jeu, app.jeux.length]).toEqual([attend, 3]);
    await presser('Copier ma demande');
    await attendre(() => !!valeur('Votre demande (texte)'), 'la demande');
    await readEntryRequest(a, valeur('Votre demande (texte)')!);
    expect(currentInvitation(a)!.asking!.number).toBe(nombre());
    approveEntry(a, currentInvitation(a)!.asking!);
    await remplir('Réponse de l’appareil qui invite', (await entryReplyText(a))!.text);
    await presser('Lire la réponse');
    await attendre(() => !!memberList(app.store), 'l’entrée');
    expect([app.jeu, app.store.datasetId, app.jeux.length]).toEqual([attend, a.datasetId, 3]);
  });

  it('1 · en direct, la réponse se montre dans le jeu qui attendait', async () => {
    const { a, premier, attend } = await quiAttend();
    await aller(premier);
    await coller(inviteToGroup(a, { ...parRelais, withoutRelay: true, offer: 'offre' }));
    await presser('Rejoindre');
    await attendre(() => app.jeu === attend && page().includes('Montrez d’abord cette réponse'), 'la réponse');
    expect(app.jeux.length).toBe(2);
  });

  it('2 · on a écrit dans celui qui attendait : rien n’y change, et un jeu s’ouvre à côté', async () => {
    const { a, premier, attend } = await quiAttend();
    app.upsert('categories', { id: 'écrit', name: 'écrit', nature: 'expense' });
    const demande = app.store.getLocal('entry_request');
    await aller(premier);
    await coller(await inviter(a));
    expect(page()).toContain('il s’ouvrira à côté');
    expect(champ('Nom du nouveau jeu')).toBeDefined();
    await rejoindre(app.invitationRecue);
    expect(app.jeux.length).toBe(3);
    await aller(attend);
    expect([ids(app.store), app.store.getLocal('entry_request')]).toEqual([['écrit'], demande]);
  });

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

  for (const ajoute of [true, false])
    it(`3 · approuvée alors qu’un autre jeu tient ces données depuis : le jeu ${ajoute ? 'ajouté s’en va' : 'vierge qui était là reste'}, et l’écran mène à l’autre, qui ne change pas`, async () => {
      const { a, attend, premier } = await quiAttend(ajoute);
      if (!ajoute) expect(attend).toBe(premier);
      await app.creerJeu(ajoute ? { nom: 'Du fichier' } : { nom: 'Du fichier', nomDuSeul: 'Vierge' }, a.export());
      const tient = app.jeu;
      const avant = lignes(app.store);
      await retenu();
      expect(datasets().filter((d) => d === a.datasetId)).toHaveLength(1);
      await aller(attend);
      const nb = app.jeux.length;
      await approuverQuandIlVient(a);
      await vienne('ces données sont déjà sur cet appareil : c’est votre jeu « Du fichier »');
      if (ajoute) await attendre(() => app.jeux.length === nb - 1, 'le départ du jeu ajouté');
      else {
        expect([app.jeu, app.jeux.length, app.store.isBlank(), currentEntryRequest(app.store), memberList(app.store)]).toEqual([attend, 2, true, undefined, undefined]);
        await presser('Ouvrir « Du fichier »');
        await attendre(() => app.jeu === tient && app.ready, 'l’autre jeu');
      }
      expect([app.jeu, lignes(app.store), memberList(app.store)]).toEqual([tient, avant, undefined]);
      expect(datasets().filter((d) => d === a.datasetId)).toHaveLength(1);
    });
});

describe('[niveau 4] #965 · commencer sans l’appareil perdu, par l’écran', () => {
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
