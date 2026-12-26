// @vitest-environment jsdom
// Harnais d'audit de #913 : niveaux 0 et 1, cité en entier par le registre (I8, docs/gardes.md). Tests du codeur retenus.
// Le contrat des deux relais est jugé dans apps/hebergement, la ligne de commande dans packages/core.
/** #913 — faire effacer le relais, et un relais plein : l'écran, et les autres appareils. Données inventées (D84). */
import { describe, expect, it, vi } from 'vitest';
import { announceKeyChange, changeDatasetKey, createInvitation, eraseRelayDeposits, joinWithInvitation, openMessage, pendingKeyNotices, readInvitation, RELAY_FULL_TEXT, RELAY_STOPPED_TEXT, RelayRoomClosed, relayRoom, relayStoppedText, setRelayAddress } from '@tirelire/core';
import { app, attendre } from './ecran';
import { A, bouton, departs, page, presser, reliee, retenir, vers } from './relaisQuitte';
import { copie, deposes, ecrire, groupe, invite, lignes, neuf, relais, RELAIS, sync } from './salonDEssai';

/** Le relais, à une autre adresse que la page, n'autorise pas la méthode : le navigateur refuse sans dire pourquoi. */
function sansPreVol() {
  const vrai = globalThis.fetch;
  vi.stubGlobal('fetch', async (u: string, i?: RequestInit) => (i?.method === 'DELETE' ? Promise.reject(new TypeError('Failed to fetch')) : vrai(u, i)));
}

describe('[niveau 0] I8 · #913 · 2. les autres appareils s’en remettent sans geste', () => {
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

  it('un appareil qui n’avait rien lu le demande de lui-même, sans qu’aucun autre ne dépose avant lui', async () => {
    const [a, , c] = await groupe('b', 'c');
    ecrire(a!, 'de-a');
    await sync(a!);
    await eraseRelayDeposits(a!, RELAIS);
    for (const s of [c!, a!, c!]) await sync(s);
    expect(lignes(c!)).toEqual(lignes(a!));
  });

  it('effacé pendant un échange, après la lecture puis après le dépôt : rien ne se perd', async () => {
    const [a, b] = await groupe('b');
    ecrire(a!, 'de-a');
    await sync(a!);
    ecrire(b!, 'de-b');
    const vrai = globalThis.fetch;
    vi.stubGlobal('fetch', async (u: string, i?: RequestInit) => {
      const r = await vrai(u, i);
      relais.salon(relayRoom(a!))!.depots = [];
      return r;
    });
    await sync(b!);
    vi.stubGlobal('fetch', vrai);
    for (let i = 0; i < 3; i++) for (const s of [a!, b!]) await sync(s);
    expect(lignes(b!)).toEqual(lignes(a!));
    expect(lignes(a!).map((l) => l.id)).toEqual(expect.arrayContaining(['de-a', 'de-b']));
  });
});

describe('[niveau 1] I8 · #913 · 3. « Arrêter et effacer »', () => {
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

/** 4. L'ancien salon après un changement de clé : la personne écartée n'y lit plus que l'annonce. */
async function ancienSalonApres() {
  const [a, , z] = await groupe('b', 'z');
  ecrire(a!, 'de-a');
  await sync(a!);
  const salon = relayRoom(a!);
  changeDatasetKey(a!);
  await announceKeyChange(a!);
  const lus = await Promise.all(deposes(salon).map((d) => openMessage(z!, d.envelope)));
  expect(lus.map((m) => (m as { type: string }).type)).toEqual(['cle_remplacee']);
}

describe('[niveau 1] I8 · #913 · 4. « Changer la clé » ne laisse à l’ancien salon que l’annonce', () => {
  it('à l’écran, il ne reste que l’annonce ; le nouveau salon reçoit tout', async () => {
    await reliee();
    const salon = relayRoom(app.store);
    const temoin = await copie(app.store, 'temoin');
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await presser('Changer la clé');
    await attendre(() => deposes(relayRoom(app.store)).length > 0, 'le nouveau salon');
    expect(deposes(salon)).toHaveLength(1);
    expect(await openMessage(temoin, deposes(salon)[0]!.envelope)).toMatchObject({ type: 'cle_remplacee' });
    expect([vers(`${A}/r/${salon}`, 0), relais.salon(salon)!.ferme]).toEqual([[`DELETE ${A}/r/${salon}`], true]);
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

  it('[niveau 0] le relais quitté pendant l’effacement : l’annonce ne part pas (#851)', async () => {
    await reliee();
    relais.sachantFermer = false; // il efface sans ranger l'annonce, qui resterait à déposer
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

const versLeSalon = (salon: string) => relais.requetes.filter((r) => r.url.pathname.endsWith(salon)).map((r) => [r.methode, Boolean(r.corps)]);
/** L'annonce a expiré : le salon reste fermé, sans plus rien. */
const expirer = (salon: string) => void (relais.salon(salon)!.depots = []);

describe('[niveau 1] I8 · #913 · 4. l’ancien salon se ferme', () => {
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

  it('[niveau 0] fermé entre la lecture et le dépôt : le refus fait relire, l’annonce se dit, et rien ne se perd', async () => {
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

  it('[niveau 0] l’annonce expirée : le salon fermé se dit, à chaque dépôt refusé ; réinvité, l’appareil dépose tout', async () => {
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
      vi.stubGlobal('fetch', async (u: string, i?: RequestInit) => (i?.method === 'DELETE' ? new Response('{}', { status }) : vrai(u, i)));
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

describe('[niveau 1] I8 · #913 · 8. un relais plein', () => {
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

describe('[niveau 1] I8 · #913 · 4. qui est écarté', () => {
  it('la clé changée, qui est écarté ne lit plus que l’annonce', ancienSalonApres);

  it.fails('témoin rouge · un ancien salon prévenu, mais pas effacé', () => {
    relais.efface = false;
    return ancienSalonApres();
  });
});
