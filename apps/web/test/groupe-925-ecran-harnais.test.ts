// @vitest-environment jsdom
/**
 * Harnais d'audit de #925, second fichier : hors registre, niveaux 2 et 3 — composé des tests du codeur, complétés. Sans navigateur : ce que
 * l'écran montre, propose et retrouve. Ce qui se perdrait, ou sortirait, est au premier, `groupe-925-harnais.test.ts`. Données inventées (D84).
 */
import { describe, expect, it, vi } from 'vitest';
import {
  currentEntryRequest, currentInvitation, enteredThroughMembers, groupStanding, INVITATION_LIFE_MS, inviteThroughRelay, memberList, refuseEntry, serveEntryThroughRelay,
  setRelayAddress, type LedgerStore,
} from '@tirelire/core';
import { app, attendre, codeDeSecours, donnerLeCode, ecran, pause, rendu, rouvrirLApplication, t, tous } from './ecran';
import { nommerLAppareil } from '../src/lib/nomDeLAppareil';
import { bouton, champ, confirmer, lire, membres, montree, nombre, ouvrir, page, presser, remplir, vienne } from './groupeDEssai';
import { deuxJeux, ouvrir as ouvrirLeJeu } from './jeuxDEssai';
import { approuver, approuverQuandIlVient, commencer, demander, ecrire, faireEntrer, lignes, neuf, relais, RELAIS, sync } from './salonDEssai';
import { apprendre, deposerDAvant, donnerLaCle } from './jeuDAvant';

/** L'écran relit le relais souvent : ces tests ne jugent pas la cadence (`relier-31-ecran-harnais.test.ts`). */
vi.doMock('../src/lib/attente', async (vrai) => ({ ...(await vrai<typeof import('../src/lib/attente')>()), CADENCE: 150 }));

const parRelais = { kind: 'appareil', name: 'Ordinateur' } as const;
/** Un autre appareil, qui a tout déposé et invite. */
async function autre() {
  const a = commencer(await neuf('aaaaaaaaaaaa'), 'Ordinateur');
  ecrire(a, 'chez-a');
  return { a, texte: await inviteThroughRelay(a, RELAIS.url, parRelais) };
}

describe('[niveau 2] #925 · rejoindre par le relais', () => {
  it('12 · refusée : cela se dit, et tout est comme avant ; annulée, de même', async () => {
    const { a, texte } = await autre();
    await ouvrir(false);
    app.invitationRecue = texte;
    await rendu();
    await presser('Rejoindre');
    await attendre(() => !!nombre(), 'le nombre');
    await presser('Annuler la demande');
    await lire('tout est comme avant');
    expect([currentEntryRequest(app.store), app.aLaCle, bouton('Rejoindre')?.disabled]).toEqual([undefined, false, true]);
    app.invitationRecue = await inviteThroughRelay(a, RELAIS.url, parRelais);
    await rendu();
    await presser('Rejoindre');
    await attendre(() => !!nombre(), 'le nombre');
    await vienne('En attente d’être approuvé');
    for (let i = 0; i < 50 && !currentInvitation(a)?.asking; i++) {
      await pause();
      await serveEntryThroughRelay(a);
    }
    refuseEntry(a, currentInvitation(a)!.asking!);
    await serveEntryThroughRelay(a);
    await vienne('refusé');
    expect([app.aLaCle, app.relais, !!nombre()]).toEqual([false, undefined, false]);
  }, 40_000);

  it('12 · sans réponse après dix minutes, l’écran le dit, et propose de recommencer', async () => {
    const { texte } = await autre();
    await ouvrir(false);
    app.invitationRecue = texte;
    await rendu();
    await presser('Rejoindre');
    await attendre(() => !!nombre(), 'le nombre');
    vi.setSystemTime(Date.now() + INVITATION_LIFE_MS + 1000);
    app.lireDates();
    await rendu();
    expect([nombre(), !!bouton('Regarder encore une fois')]).toEqual(['', true]);
    await presser('Recommencer');
    await attendre(() => !!champ('Invitation reçue'), 'le champ');
    expect(currentEntryRequest(app.store)).toBeUndefined();
  }, 40_000);

  it('13, 19 · un autre jeu s’ouvre à côté ; annulée, il s’en va, et celui d’avant se rouvre', async () => {
    const { texte } = await autre();
    await ouvrir();
    const premier = app.jeu;
    app.invitationRecue = texte;
    await rendu();
    await presser('Rejoindre');
    await attendre(() => app.jeu !== premier && !!nombre(), 'le jeu ajouté');
    await presser('Annuler la demande');
    await attendre(() => app.jeu === premier && app.ready, 'le retour');
    await attendre(() => app.jeux.length === 1, 'le retrait');
    expect(app.ledger.categories.map((c) => c.id)).toEqual(['ici']);
    await lire('tout est comme avant');
  }, 40_000);
});

/** L'application et d'autres appareils, dans un même groupe, au calme. */
async function enGroupe(...noms: string[]): Promise<LedgerStore[]> {
  await ouvrir();
  nommerLAppareil('Téléphone');
  app.switchTab('plan');
  await rendu();
  app.go('sync');
  await rendu();
  commencer(app.store, 'Téléphone');
  setRelayAddress(app.store, RELAIS.url);
  const autres: LedgerStore[] = [];
  for (const [i, n] of noms.entries()) {
    const x = await neuf(`${'bcdef'[i]}`.repeat(12));
    await faireEntrer(app.store, x, n);
    autres.push(x);
  }
  for (let i = 0; i < 3; i++) for (const s of [app.store, ...autres]) await sync(s);
  app.reload();
  await rendu();
  return autres;
}

describe('[niveau 2] #925 · 17 à 24. les appareils du groupe', () => {
  it('17 et 18 · la liste : le nom, qui l’a fait entrer, vu ou non ; le nom de cet appareil suit chez les autres', async () => {
    const [b] = await enGroupe('Portable');
    expect(page()).toMatch(/cet appareil A commencé le groupe, le \d+ \S+ 2026/);
    expect(page()).toMatch(/Portable Approuvé par cet appareil, le .*Vu d’ici le/);
    await remplir('Nom de l\'appareil', 'Mon téléphone');
    await presser('Enregistrer');
    await presser('Synchroniser maintenant');
    await lire('lignes déposées');
    await sync(b!);
    expect(memberList(b!)!.members.map((m) => m.name)).toContain('Mon téléphone');
  }, 40_000);

  it('20, 21, 23 · radier : ce que cela fait, ceux qu’il a fait entrer, confirmé ; la coupure part seule, et les autres continuent', async () => {
    const [b, c] = await enGroupe('Portable', 'Tablette');
    const d = await neuf('dddddddddddd');
    await faireEntrer(b!, d, 'Vieux');
    for (let i = 0; i < 2; i++) for (const s of [b!, d, app.store, c!]) await sync(s);
    app.reload();
    await rendu();
    expect(enteredThroughMembers(app.store, [memberList(app.store)!.members.find((m) => m.name === 'Portable')!.id]).map((m) => m.name)).toEqual(['Vieux']);
    await presser('Radier Portable');
    expect(page()).toContain('Vieux');
    expect(document.querySelector<HTMLInputElement>('fieldset input')!.checked).toBe(false);
    await presser('Renoncer');
    expect(membres()).toHaveLength(4);
    await presser('Radier Portable');
    await presser('Radier cet appareil');
    await confirmer();
    await lire('« Portable » : radié. Vos autres appareils n’ont rien à refaire.');
    await lire('La coupure est finie');
    expect(membres()).toEqual(expect.arrayContaining(['Tablette', 'Vieux']));
    expect(membres()).toHaveLength(3);
    ecrire(app.store, 'apres');
    await sync(app.store);
    await sync(c!);
    await sync(d);
    await sync(b!);
    expect([lignes(c!), lignes(d)]).toEqual([lignes(app.store), lignes(app.store)]);
    expect([groupStanding(b!)?.status, b!.load().categories.some((x) => x.id === 'apres')]).toEqual(['removed', false]);
  }, 60_000);

});

describe('[niveau 2] #925 · ce qui se retrouve, et ce qui se dit', () => {
  it('9, 11 · verrouillée puis ouverte, la page retrouve l’invitation ; et la demande, avec le même nombre', async () => {
    const { a, texte } = await autre();
    await ouvrir(false);
    app.invitationRecue = texte;
    await rendu();
    await presser('Rejoindre');
    await attendre(() => !!nombre(), 'le nombre');
    const n = nombre();
    const verrouillerPuisOuvrir = async () => {
      app.verrouiller({ quoi: 'demande' });
      await rendu();
      expect([app.verrouillee, document.querySelector('.ouvert')?.hasAttribute('hidden')]).toEqual([true, true]);
      await donnerLeCode(codeDeSecours);
      await attendre(() => !app.verrouillee, 'l’ouverture');
      app.go('sync');
      await rendu();
    };
    await verrouillerPuisOuvrir();
    expect(nombre()).toBe(n);
    await approuverQuandIlVient(a);
    await vienne('Relié avec Ordinateur');
    await presser('Inviter un autre appareil');
    await attendre(() => !!montree(), 'l’invitation');
    const montrait = montree();
    await verrouillerPuisOuvrir();
    await attendre(() => montree() === montrait, 'la même invitation');
  }, 40_000);

  it('12 · le salon de l’invitation est fermé : cela se dit, et tout est comme avant', async () => {
    const { a, texte } = await autre();
    // Un premier demandeur est servi, et le salon se ferme.
    const b = await neuf('bbbbbbbbbbbb');
    await demander(b, texte, 'Portable');
    await approuver(a);
    await ouvrir(false);
    app.invitationRecue = texte;
    await rendu();
    await presser('Rejoindre');
    await vienne('nouvelle invitation');
    expect([currentEntryRequest(app.store), app.aLaCle, app.relais, bouton('Rejoindre')?.disabled]).toEqual([undefined, false, undefined, true]);
  }, 40_000);

  it('3, 21 · un jeu d’avant, le relais muet : « Continuer sans relais » commence le groupe ; l’ancien salon est prévenu à la synchronisation suivante', async () => {
    await ouvrir();
    donnerLaCle(app.store, app.store.datasetId);
    setRelayAddress(app.store, RELAIS.url);
    const autreAppareil = donnerLaCle(await neuf('bbbbbbbbbbbb'), app.store.datasetId);
    setRelayAddress(autreAppareil, RELAIS.url);
    await deposerDAvant(app.store, autreAppareil);
    app.reload();
    await rendu();
    relais.muet = true;
    await presser('Inviter un autre appareil');
    await presser('Continuer');
    await presser('Continuer sans relais');
    await attendre(() => !!montree(), 'l’invitation');
    expect([membres()?.length, app.relais]).toEqual([1, RELAIS.url]);
    relais.muet = false;
    await presser('Annuler l’invitation');
    await presser('Synchroniser maintenant');
    await lire('lignes déposées');
    await apprendre(autreAppareil);
  }, 40_000);

  it('19 · plusieurs jeux : inviter, rejoindre et radier disent qu’ils ne valent que pour celui-ci, par son nom', async () => {
    await enGroupe('Portable');
    const second = await deuxJeux();
    await ouvrirLeJeu('premier');
    app.go('sync');
    await rendu();
    const dit = 'Cela ne vaut que pour le jeu de données « Jeu 1 »';
    expect(second).not.toBe('premier');
    expect(page()).toContain(dit);
    await presser('Inviter un autre appareil');
    await attendre(() => !!montree(), 'l’invitation');
    expect(page()).toContain(dit);
    const [p] = [montree()!];
    const c = await neuf('cccccccccccc');
    await demander(c, p, 'Tablette');
    await vienne('« Tablette » demande à entrer');
    expect(page()).toContain(dit);
    await presser('Refuser');
    await presser('Radier Portable');
    expect(t(document.querySelector('section[aria-label="Radier Portable"]'))).toContain(dit);
  }, 40_000);

  it('23, 25 · « Changer la clé » n’est plus à l’écran ; refaire la protection mène à la liste des appareils', async () => {
    await enGroupe('Portable');
    expect(page()).not.toMatch(/Changer la clé|réinvit/i);
    await ecran('Réglages');
    await presser('Refaire la protection…');
    await lire('Aucun autre appareil');
    tous<HTMLAnchorElement>('[data-reglage="protection"] a').find((a) => t(a).includes('dans Synchronisation'))!.click();
    await rendu();
    expect([app.view, !!bouton('Radier Portable')]).toEqual(['sync', true]);
  }, 40_000);
});
