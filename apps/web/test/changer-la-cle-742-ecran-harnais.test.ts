// @vitest-environment jsdom
// Harnais d'audit de #742, hors registre : l'écran Synchronisation (points 1, 2, 3, 7 et 11), la demande sans réponse (7), et
// les cas limites de l'annonce. Le reste : `changer-la-cle-742-harnais.test.ts`, et le cœur pour la ligne de commande.
/** Tests du codeur retenus. */
import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  changeDatasetKey, createInvitation, instanceApresRemplacement, joinWithInvitation, keyId, LedgerStore, pendingKeyNotices, readInvitation, relayRoom, requestUnanswered, setRelayAddress,
} from '@tirelire/core';
import { announceKeyChange, relaySync } from '../src/lib/relay';
import { app, ouvrirLApplication, rendu, rouvrirLApplication, t } from './ecran';
import { copie, deposes, ecrire, groupe, invite, lignes, neuf, relais, RELAIS, sqlJs, sync } from './salonDEssai';

const REMPLACEE = 'La clé de ce jeu a été remplacée. Demandez une nouvelle invitation. Vos données sont toujours là.';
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
const bouton = (nom: string) => [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === nom);
async function presser(nom: string) {
  bouton(nom)!.click();
  await rendu();
  await vi.waitFor(() => expect(bouton('Changer la clé')?.disabled ?? false).toBe(false));
  await rendu();
}
const invitationMontree = () => [...document.querySelectorAll('textarea')].find((x) => x.readOnly)?.value;

describe('[niveau 2] #742 · l’écran Synchronisation', () => {
  it('1 et 2. dit ce que cela entraîne, attend la confirmation, montre la nouvelle invitation, même relais muet', async () => {
    await ouvrirLApplication();
    app.go('sync');
    await rendu();
    expect(bouton('Changer la clé')).toBeUndefined();
    app.store.setSetting('periodStartDay', 5);
    setRelayAddress(app.store, RELAIS.url);
    app.reload();
    await presser('Inviter un autre appareil');
    await vi.waitFor(() => expect(invitationMontree()).toBeDefined());
    const ancienne = invitationMontree()!;
    const [salon, kid] = [relayRoom(app.store), keyId(app.store)];
    const demande = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await presser('Changer la clé');
    expect(demande.mock.calls[0]![0]).toMatch(/ne se synchroniseront plus tant qu’ils n’auront pas la nouvelle invitation.*déjà reçu, elle le garde/);
    // Avant l'accord, le salon n'a que l'état déposé pour inviter (#31).
    expect([keyId(app.store), invitationMontree(), deposes(salon).length]).toEqual([kid, ancienne, 1]);
    demande.mockReturnValue(true);
    relais.muet = true;
    await presser('Changer la clé');
    expect(readInvitation(invitationMontree()!).key).not.toBe(readInvitation(ancienne).key);
    expect(page()).toContain('il le sera à une prochaine synchronisation');
    relais.muet = false;
    await rouvrirLApplication();
    app.go('sync');
    await rendu();
    await presser('Synchroniser maintenant');
    await vi.waitFor(() => expect(deposes(salon)).toHaveLength(2));
    demande.mockRestore();
  });

  it('3 et 7. dit la clé remplacée jusqu’à une nouvelle invitation, et la demande restée sans réponse', async () => {
    await ouvrirLApplication();
    const a = await neuf('a');
    ecrire(a, 'un');
    setRelayAddress(a, RELAIS.url);
    app.invitationRecue = createInvitation(a);
    app.rejoindre();
    app.go('sync');
    await rendu();
    await presser('Synchroniser maintenant');
    await vi.waitFor(() => expect(page()).toContain(MANQUE));
    expect(page()).not.toContain(SILENCE);
    const jour = Date.now();
    vi.setSystemTime(jour + 91 * JOUR);
    app.reload();
    await rendu();
    expect(page()).toContain(SILENCE);
    vi.setSystemTime(jour);
    changeDatasetKey(a);
    await announceKeyChange(a);
    await presser('Synchroniser maintenant');
    await vi.waitFor(() => expect(page()).toContain(`rien n’a été déposé. ${REMPLACEE}`));
    expect([page().includes(MANQUE), bouton('Inviter un autre appareil'), app.synchronisation?.moyen]).toEqual([false, undefined, 'relais']);
    await rouvrirLApplication();
    app.go('sync');
    await rendu();
    expect(page()).toContain(REMPLACEE);
    app.invitationRecue = createInvitation(a);
    app.rejoindre();
    await rendu();
    expect(page()).not.toContain(REMPLACEE);
  });

  it('11. la clé déjà remplacée ailleurs, la confirmation dit de réinviter, et rien ne part ; ensuite, l’annonce se promet et part', async () => {
    await ouvrirLApplication();
    const a = await neuf('a');
    ecrire(a, 'un');
    setRelayAddress(a, RELAIS.url);
    app.invitationRecue = createInvitation(a);
    app.rejoindre();
    app.go('sync');
    await rendu();
    changeDatasetKey(a);
    await announceKeyChange(a);
    bouton('Synchroniser maintenant')!.click();
    await vi.waitFor(() => expect(app.cleRemplacee).toBe(true));
    await rendu();
    relais.requetes.length = 0;

    // Depuis #31, l'écran synchronise aussitôt le nouveau salon ; l'ancien ne reçoit ni ne rend plus rien.
    const ancien = relayRoom(app.store);
    const vers = (salon: string) => relais.requetes.map((r) => `${r.methode} ${r.url.pathname.split('/').at(-1)}`).filter((r) => r.endsWith(salon));
    const demande = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await presser('Changer la clé');
    const dit = String(demande.mock.calls[0]![0]);
    expect(dit).toMatch(/n’apprendront pas d’eux-mêmes.*il faut les réinviter/);
    expect(dit).not.toMatch(/message chiffré|Aucun relais/);
    expect([vers(ancien), pendingKeyNotices(app.store)]).toEqual([[], []]);
    expect(page()).not.toContain('L’ancien relais');
    expect(readInvitation(invitationMontree()!).key).not.toBe(readInvitation(createInvitation(a)).key);

    // La clé qu'elle vient de poser est la sienne : la changer encore s'annonce.
    const salon = relayRoom(app.store);
    await vi.waitFor(() => expect(deposes(salon).length).toBeGreaterThan(0));
    const avant = deposes(salon).length;
    relais.requetes.length = 0;
    await presser('Changer la clé');
    expect(String(demande.mock.calls[1]![0])).toMatch(/Un message chiffré le dira aux autres appareils/);
    expect([vers(salon).filter((r) => r.startsWith('POST')), deposes(salon).length]).toEqual([[`POST ${salon}`], avant + 1]);
    demande.mockRestore();
  });
});
