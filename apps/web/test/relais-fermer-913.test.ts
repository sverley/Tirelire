// @vitest-environment jsdom
/** #913, point 4 — « Changer la clé » ferme l'ancien salon : les instances et l'écran. Données inventées (D84). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { announceKeyChange, changeDatasetKey, eraseRelayDeposits, openMessage, pendingKeyNotices, RelayRoomClosed, relayRoom, relayStoppedText } from '@tirelire/core';
import { app, attendre } from './ecran';
import { page, presser, reliee } from './relaisQuitte';
import { copie, deposes, ecrire, groupe, invite, lignes, relais, RELAIS, sync } from './salonDEssai';

beforeEach(() => void (relais.sachantFermer = true));
const versLeSalon = (salon: string) => relais.requetes.filter((r) => r.url.pathname.endsWith(salon)).map((r) => [r.methode, Boolean(r.corps)]);
/** L'annonce a expiré : le salon reste fermé, sans plus rien. */
const expirer = (salon: string) => void (relais.salon(salon)!.depots = []);

describe('[niveau 4] I8 · #913 · 4. l’ancien salon se ferme', () => {
  it('d’un seul geste ; l’écarté n’y lit que l’annonce, ne peut ni l’effacer ni la remplacer, et l’appareil gardé l’apprend', async () => {
    const [a, b, z] = await groupe('b', 'z');
    ecrire(a!, 'de-a');
    await sync(a!);
    const salon = relayRoom(a!);
    relais.requetes = [];
    changeDatasetKey(a!);
    expect([await announceKeyChange(a!), pendingKeyNotices(a!), versLeSalon(salon)]).toEqual([true, [], [['DELETE', true]]]);
    const seule = deposes(salon);
    expect(seule).toHaveLength(1);
    expect(await openMessage(z!, seule[0]!.envelope)).toMatchObject({ type: 'cle_remplacee' });
    // Z efface, puis ferme à son tour, puis dépose : rien n'y fait.
    expect(await eraseRelayDeposits(z!, RELAIS)).toBe(false);
    changeDatasetKey(z!);
    expect([await announceKeyChange(z!), pendingKeyNotices(z!)]).toEqual([true, []]);
    expect(deposes(salon)).toEqual(seule);
    ecrire(b!, 'de-b');
    expect((await sync(b!)).keyReplaced).toBe(true);
    expect(deposes(salon)).toEqual(seule);
    invite(a!, b!);
    for (const s of [b!, a!, b!]) await sync(s);
    expect(lignes(b!)).toEqual(lignes(a!));
    expect(lignes(a!).map((l) => l.id)).toEqual(expect.arrayContaining(['de-a', 'de-b']));
  });

  it('fermé entre la lecture et le dépôt : le refus fait relire, l’annonce se dit, et rien ne se perd', async () => {
    const [a, b] = await groupe('b');
    const salon = relayRoom(a!);
    ecrire(b!, 'de-b');
    const vrai = globalThis.fetch;
    changeDatasetKey(a!);
    vi.stubGlobal('fetch', async (u: string, i?: RequestInit) => {
      if (i?.method === 'POST' && u.endsWith(salon) && !relais.salon(salon)!.ferme) {
        vi.stubGlobal('fetch', vrai);
        await announceKeyChange(a!);
      }
      return vrai(u, i);
    });
    expect(await sync(b!)).toMatchObject({ keyReplaced: true, pushed: 0 });
    expect(relais.salon(salon)!.ferme).toBe(true);
    invite(a!, b!);
    for (const s of [b!, a!]) await sync(s);
    expect(lignes(a!)).toEqual(lignes(b!));
    expect(lignes(a!).map((l) => l.id)).toContain('de-b');
  });

  it('l’annonce expirée : le salon fermé se dit, à chaque dépôt refusé ; réinvité, l’appareil dépose tout', async () => {
    const [a, b] = await groupe('b');
    const salon = relayRoom(a!);
    changeDatasetKey(a!);
    await sync(a!);
    expirer(salon);
    ecrire(b!, 'de-b');
    for (let i = 0; i < 2; i++) await expect(sync(b!)).rejects.toThrow(RelayRoomClosed);
    expect(deposes(salon)).toEqual([]);
    invite(a!, b!);
    for (const s of [b!, a!, b!]) await sync(s);
    expect(lignes(a!)).toEqual(lignes(b!));
    expect(lignes(a!).map((l) => l.id)).toContain('de-b');
  });

  it('un relais occupé (429), muet ou en panne : rien ne change, et tout se refait ensuite', async () => {
    const [a] = await groupe('b');
    const salon = relayRoom(a!);
    const avant = [...deposes(salon)];
    changeDatasetKey(a!);
    const vrai = globalThis.fetch;
    for (const status of [429, 507, 500]) {
      vi.stubGlobal('fetch', async () => new Response('{}', { status }));
      expect([await announceKeyChange(a!), pendingKeyNotices(a!).length]).toEqual([false, 1]);
    }
    vi.stubGlobal('fetch', vrai);
    expect(deposes(salon)).toEqual(avant);
    await sync(a!);
    expect([deposes(salon).length, relais.salon(salon)!.ferme, pendingKeyNotices(a!)]).toEqual([1, true, []]);
  });

  it('le relais quitté pendant une fermeture : elle compte si le relais l’accepte, et la suivante ne part pas (#851)', async () => {
    const [a] = await groupe('b');
    const salons = [relayRoom(a!)];
    changeDatasetKey(a!);
    salons.push(relayRoom(a!));
    changeDatasetKey(a!);
    relais.requetes = [];
    const quitter = new AbortController();
    const vrai = globalThis.fetch;
    vi.stubGlobal('fetch', async (u: string, i?: RequestInit) => {
      const r = await vrai(u, i);
      quitter.abort();
      return r;
    });
    expect(await announceKeyChange(a!, undefined, undefined, undefined, quitter.signal)).toBe(false);
    expect([versLeSalon(salons[0]!), versLeSalon(salons[1]!), pendingKeyNotices(a!).length]).toEqual([[['DELETE', true]], [], 1]);
  });

  it('un relais qui efface sans ranger l’annonce la reçoit ensuite ; fermé entre-temps, il n’est plus à prévenir', async () => {
    const [a, b] = await groupe('b');
    const salon = relayRoom(a!);
    relais.sachantFermer = false;
    relais.requetes = [];
    changeDatasetKey(a!);
    const c = await copie(b!, 'c');
    changeDatasetKey(c);
    expect(await announceKeyChange(a!)).toBe(true);
    expect([versLeSalon(salon), deposes(salon).length]).toEqual([[['DELETE', true], ['POST', true]], 1]);
    relais.salon(salon)!.ferme = true;
    const vrai = globalThis.fetch;
    vi.stubGlobal('fetch', async (u: string, i?: RequestInit) => (i?.method === 'DELETE' ? new Response('{}', { status: 405 }) : vrai(u, i)));
    expect([await announceKeyChange(c), pendingKeyNotices(c), deposes(salon).length]).toEqual([true, [], 1]);
  });
});

describe('[niveau 4] I8 · #913 · 4. à l’écran', () => {
  it('« Changer la clé » ferme l’ancien salon et dépose tout dans le nouveau', async () => {
    await reliee();
    const salon = relayRoom(app.store);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await presser('Changer la clé');
    await attendre(() => deposes(relayRoom(app.store)).length > 0, 'le nouveau salon');
    expect([deposes(salon).length, relais.salon(salon)!.ferme]).toEqual([1, true]);
  });

  it('un salon fermé dont l’annonce a expiré se dit ; « Arrêter et effacer » arrête quand même', async () => {
    await reliee();
    const salon = relayRoom(app.store);
    Object.assign(relais.salon(salon)!, { ferme: true, depots: [] });
    ecrire(app.store, 'pas-depose');
    await presser('Synchroniser maintenant');
    await attendre(() => page().includes(new RelayRoomClosed().message), 'le salon fermé');
    expect(lignes(app.store).map((l) => l.id)).toContain('pas-depose');
    await presser('Arrêter et effacer');
    await attendre(() => app.sansRelais, 'le relais arrêté');
    expect(page()).toContain(relayStoppedText(false));
  });
});
