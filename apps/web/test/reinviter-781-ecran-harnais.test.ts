// @vitest-environment jsdom
// Harnais d'audit de #781, hors registre : l'écran Synchronisation (points 1 à 6 et 8). L'application est B, montée sans
// navigateur ; A, C et D sont des instances du cœur, au relais en mémoire. Données inventées (D84). La ligne de commande
// (point 7) : `packages/core/test/reinviter-781-harnais.test.ts`.
/** Tests du codeur retenus, complétés. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { changeDatasetKey, createInvitation, joinThroughRelay, KEY_REPLACED_NOTICE, KEY_REPLACEMENT_WARNING, pendingKeyNotices, readInvitation, relayRoom, setRelayAddress, type LedgerStore } from '@tirelire/core';
import { app, attendre, ecran, ouvrirLApplication, rendu, rouvrirLApplication } from './ecran';
import { categorie, deuxJeux, ouvrir, page, presser } from './jeuxDEssai';
import { copie, deposes, ecrire, lignes, neuf, RELAIS, relais, sync } from './salonDEssai';

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await ouvrirLApplication();
});

const rejoint = (s: LedgerStore, texte: string) => {
  const i = readInvitation(texte);
  joinThroughRelay(s, { ...i, relay: i.relay! });
};

/** B (l'application) dans le jeu de A, puis A change sa clé. */
async function chacunLaSienne() {
  const a = await neuf('a');
  ecrire(a, 'chez-a');
  createInvitation(a);
  setRelayAddress(a, RELAIS.url);
  await sync(a);
  // La première fois, l'appareil n'avait pas de clé : rien à dire, ni avant ni après (point 4).
  const avant = await recevoir(createInvitation(a), 'Rejoindre');
  expect([avant.includes(KEY_REPLACEMENT_WARNING), dit()]).toEqual([false, false]);
  changeDatasetKey(a);
  await sync(a);
  return a;
}

async function recevoir(texte: string, bouton: string) {
  await ecran('Synchronisation');
  app.invitationRecue = texte;
  await rendu();
  const avant = page();
  await presser(bouton);
  await attendre(() => app.invitationRecue === '', 'l’invitation prise');
  return avant;
}
const dit = () => page().includes(KEY_REPLACED_NOTICE);

describe('[niveau 2] #781 · prendre une autre clé', () => {
  it.each(['Rejoindre', 'Rejoindre sans relais'])('1, 2, 4 · dit avant et après « %s », jusqu’à « J’ai vu »', async (bouton) => {
    const a = await chacunLaSienne();
    expect(dit()).toBe(false);
    const avant = await recevoir(createInvitation(a), bouton);
    expect(avant).toContain(KEY_REPLACEMENT_WARNING);
    await attendre(dit, 'le message');
    await ecran('Jeux de données');
    await ecran('Synchronisation');
    expect(dit()).toBe(true);
    // La même clé : rien ne s'ajoute avant, et le message déjà là reste.
    app.invitationRecue = createInvitation(a);
    await rendu();
    expect(page()).not.toContain(KEY_REPLACEMENT_WARNING);
    app.invitationRecue = '';
    await presser('J’ai vu');
    expect(dit()).toBe(false);
    await ecran('Jeux de données');
    await ecran('Synchronisation');
    expect(dit()).toBe(false);
  });

  it('2 · fermer l’application retire le message', async () => {
    const a = await chacunLaSienne();
    await recevoir(createInvitation(a), 'Rejoindre sans relais');
    expect(dit()).toBe(true);
    await rouvrirLApplication();
    await ecran('Synchronisation');
    expect(dit()).toBe(false);
  });

  it('4 · un jeu tenu sans clé, qui en reçoit une : rien n’est ajouté', async () => {
    categorie('foyer');
    const d = await copie(app.store, 'd');
    const avant = await recevoir(createInvitation(d), 'Rejoindre');
    expect(app.aLaCle).toBe(true);
    expect([avant.includes(KEY_REPLACEMENT_WARNING), dit()]).toEqual([false, false]);
  });

  it('2 · même si l’échange qui suit échoue', async () => {
    const a = await chacunLaSienne();
    const texte = createInvitation(a);
    relais.muet = true;
    await recevoir(texte, 'Rejoindre');
    await attendre(() => page().includes('n\'a pas pu se synchroniser'), 'l’échec');
    expect(dit()).toBe(true);
  });

  it('5 · la clé prise ne valait plus : le message s’en va', async () => {
    const a = await chacunLaSienne();
    const vieille = createInvitation(a);
    changeDatasetKey(a);
    await sync(a);
    await recevoir(vieille, 'Rejoindre');
    await attendre(() => app.cleRemplacee, 'le remplacement appris');
    await rendu();
    expect([dit(), app.autreClePrise]).toEqual([false, false]);
    // Sa clé sue remplacée : la suivante n'ajoute rien, ni avant ni après.
    const avant = await recevoir(createInvitation(a), 'Rejoindre');
    expect([avant.includes(KEY_REPLACEMENT_WARNING), dit()]).toEqual([false, false]);
  });

  it('3 · un autre jeu tenu à côté : le message se montre dans ce jeu-là seulement', async () => {
    const a = await neuf('a');
    ecrire(a, 'chez-a');
    createInvitation(a);
    categorie('foyer');
    setRelayAddress(a, RELAIS.url);
    await sync(a);
    await deuxJeux();
    await recevoir(createInvitation(a), 'Rejoindre sans relais');
    const duJeu = app.jeu;
    expect(duJeu).not.toBe('premier');
    await ouvrir('premier');
    changeDatasetKey(a);
    const avant = await recevoir(createInvitation(a), 'Rejoindre');
    expect(avant).not.toContain(KEY_REPLACEMENT_WARNING);
    await attendre(() => app.jeu === duJeu && app.autreClePrise, 'le jeu à côté');
    await ecran('Synchronisation');
    expect(dit()).toBe(true);
    await ouvrir('premier');
    await ecran('Synchronisation');
    expect(dit()).toBe(false);
    await ouvrir(duJeu);
    await ecran('Synchronisation');
    expect(dit()).toBe(true);
  });

  it('8 · C, seule avec la clé de B, retrouve les autres une fois réinvitée depuis B', async () => {
    const a = await chacunLaSienne();
    // B change aussi la clé, et invite C avec la sienne.
    app.changerLaCle();
    await app.prevenirDuChangement();
    await ecran('Synchronisation');
    const c = await neuf('c');
    setRelayAddress(app.store, RELAIS.url);
    rejoint(c, app.inviter());
    ecrire(c, 'ecrit-seule');
    // B rejoint A : C reste seule.
    const avant = await recevoir(createInvitation(a), 'Rejoindre');
    expect(avant).toContain(KEY_REPLACEMENT_WARNING);
    await attendre(dit, 'le message');
    await sync(c);
    for (const s of [app.store, a]) await sync(s);
    expect(lignes(a).some((l) => l.id === 'ecrit-seule')).toBe(false);
    // B réinvite C.
    setRelayAddress(app.store, RELAIS.url);
    rejoint(c, app.inviter());
    for (let i = 0; i < 3; i++) for (const s of [c, app.store, a]) await sync(s);
    expect(lignes(a).some((l) => l.id === 'ecrit-seule')).toBe(true);
    expect(lignes(c)).toEqual(lignes(a));
    expect(lignes(app.store)).toEqual(lignes(a));
  });
});

// Niveau 1 : une annonce déposée en rejoignant fermerait un salon où d'autres se synchronisent encore (I8).
describe('[niveau 1] #781 · rejoindre ne dit pas la clé quittée remplacée', () => {
  it('6 · rien ne se dépose dans le salon quitté, et rien n’y reste à déposer', async () => {
    const a = await chacunLaSienne();
    const quitte = relayRoom(app.store);
    const depots = deposes(quitte).length;
    await recevoir(createInvitation(a), 'Rejoindre');
    await attendre(() => page().includes('lignes reçues'), 'l’échange dans le nouveau salon');
    await sync(app.store);
    expect(pendingKeyNotices(app.store)).toEqual([]);
    expect(deposes(quitte)).toHaveLength(depots);
  });

  it('6 · une annonce déjà à déposer, pour une clé changée ici, part comme avant', async () => {
    relais.sachantFermer = false; // sinon, A a fermé ce salon, et il n'est plus à prévenir (#913)
    const a = await chacunLaSienne();
    const quitte = relayRoom(app.store);
    app.changerLaCle(); // l'annonce n'est pas encore partie
    const depots = deposes(quitte).at(-1)!.id;
    await recevoir(createInvitation(a), 'Rejoindre sans relais');
    expect(pendingKeyNotices(app.store).map((n) => n.room.url.endsWith(quitte))).toEqual([true]);
    setRelayAddress(app.store, RELAIS.url);
    await sync(app.store);
    expect(pendingKeyNotices(app.store)).toEqual([]);
    expect(deposes(quitte).map((d) => d.id)).toEqual([depots + 1]); // elle seule (#913)
  });
});
