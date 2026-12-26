// @vitest-environment jsdom
/** #913 — faire effacer le relais, et un relais plein : l'écran, et les autres appareils. Données inventées (D84). */
import { describe, expect, it, vi } from 'vitest';
import { announceKeyChange, changeDatasetKey, createInvitation, eraseRelayDeposits, joinWithInvitation, openMessage, pendingKeyNotices, readInvitation, RELAY_FULL_TEXT, RELAY_STOPPED_TEXT, relayRoom, relayStoppedText, setRelayAddress } from '@tirelire/core';
import { app, attendre } from './ecran';
import { A, bouton, departs, page, presser, reliee, retenir, vers } from './relaisQuitte';
import { copie, deposes, ecrire, groupe, lignes, neuf, relais, RELAIS, sync } from './salonDEssai';

/** Le relais, à une autre adresse que la page, n'autorise pas la méthode : le navigateur refuse sans dire pourquoi. */
function sansPreVol() {
  const vrai = globalThis.fetch;
  vi.stubGlobal('fetch', async (u: string, i?: RequestInit) => (i?.method === 'DELETE' ? Promise.reject(new TypeError('Failed to fetch')) : vrai(u, i)));
}

describe('[niveau 4] #913 · 2. les autres appareils s’en remettent sans geste', () => {
  it('ce que B n’avait pas lu, ses propres dépôts non lus, une demande et un nouvel arrivant : tous finissent dans le même état', async () => {
    const [a, b, c] = await groupe('b', 'c');
    ecrire(a!, 'de-a');
    await sync(a!);
    ecrire(b!, 'de-b');
    await sync(b!); // B a lu A ; C n'a rien lu, A n'a pas lu B
    const d = await neuf('d');
    joinWithInvitation(d, readInvitation(createInvitation(a!)));
    expect(await eraseRelayDeposits(a!, RELAIS)).toBe(true);
    expect(deposes(relayRoom(a!))).toEqual([]);
    const tous = [a!, b!, c!, d];
    for (let i = 0; i < 4; i++) for (const s of tous) await sync(s);
    for (const s of tous) expect(lignes(s)).toEqual(lignes(a!));
    expect(lignes(d).map((l) => l.id)).toEqual(expect.arrayContaining(['un', 'de-a', 'de-b']));
    // Puis plus rien ne part.
    const calme = deposes(relayRoom(a!)).length;
    for (const s of tous) await sync(s);
    expect(deposes(relayRoom(a!))).toHaveLength(calme);
  });

  it('effacé pendant un échange, entre la lecture et le dépôt : rien ne se perd', async () => {
    const [a, b] = await groupe('b');
    ecrire(a!, 'de-a');
    await sync(a!);
    ecrire(b!, 'de-b');
    const vrai = globalThis.fetch;
    vi.stubGlobal('fetch', async (u: string, i?: RequestInit) => {
      const r = await vrai(u, i);
      if (!i?.method) relais.salon(relayRoom(a!))!.depots = [];
      return r;
    });
    await sync(b!);
    vi.stubGlobal('fetch', vrai);
    for (let i = 0; i < 3; i++) for (const s of [a!, b!]) await sync(s);
    expect(lignes(b!)).toEqual(lignes(a!));
    expect(lignes(a!).map((l) => l.id)).toEqual(expect.arrayContaining(['de-a', 'de-b']));
  });
});

describe('[niveau 4] #913 · 3. « Arrêter et effacer »', () => {
  it('se propose à part ; « Arrêter le relais » seul n’efface rien ; effacé, l’écran le dit, et plus rien ne part', async () => {
    await reliee();
    const salon = relayRoom(app.store);
    expect(page()).toMatch(/cela vaut pour tous les appareils de ces données, qui les gardent toutes/);
    const avant = lignes(app.store);
    await presser('Arrêter et effacer');
    await attendre(() => app.sansRelais, 'le relais arrêté');
    expect(deposes(salon)).toEqual([]);
    expect(page()).toContain(relayStoppedText(true));
    expect([app.relais, bouton('Arrêter et effacer'), lignes(app.store)]).toEqual([undefined, undefined, avant]);
    expect(departs).toEqual([`DELETE ${A}/r/${salon}`]);
  });

  it('sans l’effacement, rien ne part', async () => {
    await reliee();
    await presser('Arrêter le relais');
    await attendre(() => page().includes(RELAY_STOPPED_TEXT), 'le relais arrêté');
    expect([departs, deposes(relayRoom(app.store)).length]).toEqual([[], 1]);
  });

  for (const [cas, empecher] of [
    ['ne répond pas', () => void (relais.muet = true)],
    ['ne sait pas effacer (405)', () => void (relais.efface = false)],
    ['d’avant, à une autre adresse', sansPreVol],
  ] as const)
    it(`le relais ${cas} : arrêté quand même, et l’écran dit les 90 jours`, async () => {
      await reliee();
      empecher();
      await presser('Arrêter et effacer');
      await attendre(() => app.sansRelais, 'le relais arrêté');
      expect(page()).toContain(relayStoppedText(false));
      expect(relayStoppedText(false)).toMatch(/s’effacera de lui-même au bout de 90 jours/);
      expect(deposes(relayRoom(app.store)).length).toBeGreaterThan(0);
    });

  it('une clé remplacée ailleurs : effacer ne se propose pas, l’annonce reste', async () => {
    await reliee();
    const autre = await neuf('cccccccccccc');
    joinWithInvitation(autre, readInvitation(createInvitation(app.store)));
    changeDatasetKey(autre);
    setRelayAddress(autre, A);
    const salon = relayRoom(app.store);
    joinWithInvitation(await copie(app.store, 'z'), readInvitation(createInvitation(app.store)));
    const c = await copie(app.store, 'y');
    changeDatasetKey(c);
    await announceKeyChange(c);
    await presser('Synchroniser maintenant');
    await attendre(() => app.cleRemplacee, 'la clé remplacée');
    expect([bouton('Arrêter et effacer'), await eraseRelayDeposits(app.store, RELAIS), deposes(salon)]).toEqual([undefined, false, [expect.anything()]]);
  });

  it('un ancien salon qui restait à prévenir s’efface aussi', async () => {
    await reliee();
    const salon = relayRoom(app.store);
    changeDatasetKey(app.store);
    expect(await eraseRelayDeposits(app.store, RELAIS)).toBe(true);
    expect([deposes(salon).length, pendingKeyNotices(app.store)]).toEqual([1, []]);
  });
});

describe('[niveau 4] #913 · 4. « Changer la clé » efface l’ancien salon, puis y dépose l’annonce', () => {
  it('à l’écran, il ne reste que l’annonce ; le nouveau salon reçoit tout', async () => {
    await reliee();
    const salon = relayRoom(app.store);
    const temoin = await copie(app.store, 'temoin');
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await presser('Changer la clé');
    await attendre(() => deposes(relayRoom(app.store)).length > 0, 'le nouveau salon');
    expect(deposes(salon)).toHaveLength(1);
    expect(await openMessage(temoin, deposes(salon)[0]!.envelope)).toMatchObject({ type: 'cle_remplacee' });
    expect(vers(`${A}/r/${salon}`, 0)).toEqual([`DELETE ${A}/r/${salon}`, `POST ${A}/r/${salon}`]);
  });

  for (const [cas, empecher] of [['405', () => void (relais.efface = false)], ['une demande que le navigateur retient', sansPreVol]] as const)
    it(`un relais qui ne sait pas effacer (${cas}) reçoit l’annonce comme aujourd’hui`, async () => {
      const [a, b] = await groupe('b');
      const salon = relayRoom(a!);
      const avant = deposes(salon).length;
      changeDatasetKey(a!);
      empecher();
      expect(await announceKeyChange(a!)).toBe(true);
      expect([deposes(salon).length, pendingKeyNotices(a!)]).toEqual([avant + 1, []]);
      expect((await sync(b!)).keyReplaced).toBe(true);
    });

  it('un relais muet, ou en panne à l’effacement, est repris à une synchronisation suivante', async () => {
    const [a, b] = await groupe('b');
    const salon = relayRoom(a!);
    const avant = deposes(salon).length;
    changeDatasetKey(a!);
    const vrai = globalThis.fetch;
    vi.stubGlobal('fetch', async (u: string, i?: RequestInit) => (i?.method === 'DELETE' ? new Response('{}', { status: 500 }) : vrai(u, i)));
    expect([await announceKeyChange(a!), deposes(salon).length]).toEqual([false, avant]);
    vi.stubGlobal('fetch', vrai);
    relais.muet = true;
    expect(await announceKeyChange(a!)).toBe(false);
    relais.muet = false;
    await sync(a!);
    expect([deposes(salon).length, pendingKeyNotices(a!)]).toEqual([1, []]);
    expect((await sync(b!)).keyReplaced).toBe(true);
  });

  it('le relais quitté pendant l’effacement : l’annonce ne part pas (#851)', async () => {
    await reliee();
    const porte = retenir((_, m) => m === 'DELETE');
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await presser('Changer la clé');
    await attendre(() => porte.retenus() === 1, 'l’effacement');
    await presser('Arrêter le relais');
    const n = departs.length;
    porte.lacher();
    await attendre(() => !bouton('Changer la clé')!.disabled, 'la fin');
    expect(departs.slice(n)).toEqual([]);
  });
});

describe('[niveau 4] #913 · 8. un relais plein', () => {
  it('l’écran le dit, rien ne se perd, et ce qui restait part ensuite', async () => {
    await reliee();
    const salon = relayRoom(app.store);
    const avant = deposes(salon).length;
    [relais.accepte, relais.refus] = [0, 507];
    await presser('Synchroniser maintenant');
    await attendre(() => page().includes(RELAY_FULL_TEXT), 'le relais plein');
    expect(page()).toContain('Ce qui restait à déposer partira à la prochaine synchronisation.');
    expect(deposes(salon)).toHaveLength(avant);
    relais.accepte = Infinity;
    await presser('Synchroniser maintenant');
    await attendre(() => deposes(salon).length === avant + 1, 'le dépôt');
    expect(page()).not.toContain(RELAY_FULL_TEXT);
  });
});
