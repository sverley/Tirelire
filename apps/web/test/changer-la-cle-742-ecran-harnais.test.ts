// @vitest-environment jsdom
// Harnais d'audit de #742, hors registre : l'écran Synchronisation (points 1, 2, 3, 7 et 11), la demande sans réponse (7), et
// les cas limites de l'annonce. Le reste : `changer-la-cle-742-harnais.test.ts`, et le cœur pour la ligne de commande.
/** Tests du codeur retenus. */
import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  changeDatasetKey, createInvitation, instanceApresRemplacement, joinWithInvitation, keyId, LedgerStore, memberList, pendingKeyNotices, relayRoom, removeMembers, requestUnanswered, setRelayAddress,
} from '@tirelire/core';
import { relaySync } from '@tirelire/core';
import { app, ouvrirLApplication, rendu, rouvrirLApplication, t } from './ecran';
import { bouton, confirmer, presser } from './groupeDEssai';
import { commencer, copie, deposes, ecrire, faireEntrer, groupe, invite, lignes, neuf, relais, RELAIS, sqlJs, sync } from './salonDEssai';

const SILENCE = 'Aucun autre appareil n’a répondu depuis 90 jours. Si les autres se synchronisent encore, demandez-leur une nouvelle invitation.';
const MANQUE = 'Il manque des données à cet appareil.';

describe('[niveau 2] #742 · 1 et 2. l’annonce et la clé', () => {
  it('l’annonce part à l’adresse d’alors, et un ancien relais mort n’empêche pas la synchronisation', async () => {
    const [a] = await groupe('b');
    changeDatasetKey(a!);
    const vrai = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => (url.startsWith(RELAIS.url) ? Promise.reject(new TypeError('mort')) : vrai(url, init)));
    expect((await relaySync(a!, { url: 'https://autre.exemple.invalid/' })).pushed).toBeGreaterThan(0);
    expect(pendingKeyNotices(a!)).toHaveLength(1);
  });

  it('la clé remplacée et l’annonce due s’oublient avec un autre jeu, et suivent une restauration du même', async () => {
    const [a] = await groupe('b');
    changeDatasetKey(a!);
    const restaure = await LedgerStore.create({ sqlJs, bytes: a!.export(), verifier: true, instance: instanceApresRemplacement(a!.instanceState()) });
    expect(pendingKeyNotices(restaure)).toHaveLength(1);
    const autre = await neuf('z');
    ecrire(autre, 'autre');
    const efface = await LedgerStore.create({ sqlJs, bytes: autre.export(), verifier: true, instance: instanceApresRemplacement(a!.instanceState()) });
    expect(pendingKeyNotices(efface)).toEqual([]);
    expect(Object.keys(efface.instanceState().local ?? {}).filter((k) => /key|room|relay/.test(k))).toEqual([]);
  });

  it('la clé neuve n’est pas dérivée de l’ancienne', async () => {
    const s = await neuf('a');
    joinWithInvitation(s, { dataset: s.datasetId, key: randomBytes(32).toString('base64url') });
    const c = await copie(s);
    changeDatasetKey(s);
    changeDatasetKey(c);
    expect(keyId(s)).not.toBe(keyId(c));
  });
});

const JOUR = 24 * 60 * 60 * 1000;
describe('[niveau 2] · #742 · 7. une demande sans réponse', () => {
  it('se dit après 90 jours, cesse à la première réponse, ou à une nouvelle invitation, qui la redépose', async () => {
    let maintenant = Date.UTC(2027, 0, 1);
    const now = () => maintenant;
    const a = await neuf('a', { now });
    ecrire(a, 'un');
    createInvitation(a);
    const b = await neuf('b', { now });
    invite(a, b);
    expect(requestUnanswered(b)).toBe(false);
    await sync(b);
    maintenant += 90 * JOUR;
    expect(requestUnanswered(b)).toBe(false);
    maintenant += 1;
    expect(requestUnanswered(b)).toBe(true);
    await sync(b);
    expect(requestUnanswered(await LedgerStore.create({ sqlJs, bytes: b.export(), instance: b.instanceState(), now }))).toBe(true);
    // Une nouvelle invitation, même avec la même clé.
    const depots = deposes(relayRoom(b)).length;
    invite(a, b);
    expect(requestUnanswered(b)).toBe(false);
    await sync(b);
    expect(deposes(relayRoom(b))).toHaveLength(depots + 1);
    maintenant += 91 * JOUR;
    expect(requestUnanswered(b)).toBe(true);
    await sync(a);
    await sync(b);
    expect([requestUnanswered(b), lignes(b)]).toEqual([false, lignes(a)]);
  });
});

const page = () => t(document.body);
const groupeAvecB = async () => {
  await ouvrirLApplication();
  const a = commencer(await neuf('aaaaaaaaaaaa'), 'Ordinateur');
  ecrire(a, 'un');
  setRelayAddress(a, RELAIS.url);
  await faireEntrer(a, app.store, 'Téléphone');
  app.reload();
  app.go('sync');
  await rendu();
  return a;
};
async function synchroniser() {
  await presser('Synchroniser maintenant');
  await vi.waitFor(() => expect(page()).not.toContain('Échange…'));
  await rendu();
}

// « Changer la clé » a quitté l'écran (#925, point 23) : une clé s'y change en radiant.
describe('[niveau 2] #742 · l’écran Synchronisation', () => {
  it('1 et 2. radier dit ce que cela entraîne, attend la confirmation, et change la clé, même relais muet', async () => {
    await groupeAvecB();
    await synchroniser();
    const [salon, kid] = [relayRoom(app.store), keyId(app.store)];
    expect(bouton('Changer la clé')).toBeUndefined();
    await presser('Radier Ordinateur');
    expect(page()).toMatch(/Vos autres appareils continuent.*Radier ne reprend pas ce qu’il a déjà/);
    await presser('Renoncer');
    expect(keyId(app.store)).toBe(kid);
    relais.muet = true;
    await presser('Radier Ordinateur');
    await presser('Radier cet appareil');
    expect(keyId(app.store)).toBe(kid);
    await confirmer();
    await vi.waitFor(() => expect(keyId(app.store)).not.toBe(kid));
    await vi.waitFor(() => expect(page()).toContain('La coupure n’est pas finie'));
    relais.muet = false;
    await app.ecrireMaintenant();
    await rouvrirLApplication();
    app.go('sync');
    await rendu();
    await synchroniser();
    await vi.waitFor(() => expect(deposes(salon)).toHaveLength(1)); // l'annonce seule (#913)
    expect(relais.salon(salon)!.ferme).toBe(true);
  });

  it('3 et 7. dit que cet appareil est radié jusqu’à une nouvelle invitation, et la demande restée sans réponse', async () => {
    const a = await groupeAvecB();
    await synchroniser();
    expect(page()).toContain(MANQUE);
    expect(page()).not.toContain(SILENCE);
    const jour = Date.now();
    vi.setSystemTime(jour + 91 * JOUR);
    app.reload();
    await rendu();
    expect(page()).toContain(SILENCE);
    vi.setSystemTime(jour);
    removeMembers(a, [memberList(a)!.members.find((m) => m.name === 'Téléphone')!.id]);
    await sync(a);
    await presser('Synchroniser maintenant');
    await vi.waitFor(() => expect(page()).toContain('Cet appareil a été radié du groupe par « Ordinateur »'));
    expect([page().includes(MANQUE), bouton('Inviter un autre appareil'), bouton('Synchroniser maintenant')]).toEqual([false, undefined, undefined]);
    await app.ecrireMaintenant();
    await rouvrirLApplication();
    app.go('sync');
    await rendu();
    expect(page()).toContain('Cet appareil a été radié du groupe');
    await faireEntrer(a, app.store, 'Téléphone');
    app.reload();
    await rendu();
    expect(page()).not.toContain('radié du groupe');
  });

  it('11. la clé déjà remplacée ailleurs par un appareil du groupe : elle se suit sans geste, et radier ensuite s’annonce et part', async () => {
    const a = await groupeAvecB();
    const c = await neuf('cccccccccccc');
    await faireEntrer(a, c, 'Tablette');
    for (let i = 0; i < 2; i++) for (const s of [a, c, app.store]) await sync(s);
    removeMembers(a, [memberList(a)!.members.find((m) => m.name === 'Tablette')!.id]);
    await sync(a);
    app.reload();
    await synchroniser();
    expect([keyId(app.store), app.cleRemplacee, app.groupe.standing]).toEqual([keyId(a), false, undefined]);
    // La clé qu'elle tient est celle du groupe : radier la change encore, et s'annonce.
    const salon = relayRoom(app.store);
    relais.requetes.length = 0;
    await presser('Radier Ordinateur');
    await presser('Radier cet appareil');
    await confirmer();
    await vi.waitFor(() => expect(page()).toContain('La coupure est finie'));
    const vers = relais.requetes.map((r) => `${r.methode} ${r.url.pathname.split('/').at(-1)}`).filter((r) => r.endsWith(salon) && !r.startsWith('GET'));
    expect([vers, deposes(salon).length]).toEqual([[`DELETE ${salon}`], 1]);
  });
});
