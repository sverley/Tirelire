// @vitest-environment jsdom
/** #673 : l'instance retrouve ce qui lui manque (points 8 à 15), par le vrai client du relais et l'écran Synchronisation, sans navigateur. Données inventées (D84). */
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  awaitingRest, changeDatasetKey, createInvitation, exportBundle, instanceApresRemplacement, joinWithInvitation, LedgerStore, openMessage, readInvitation, relayRoomAt, requestUnanswered, roomCursor,
  sealMessage, setRelayAddress, type InstanceState, type RowState,
} from '@tirelire/core';
import { app, ouvrirLApplication, rendu, t } from './ecran';
import { relaySync } from '../src/lib/relay';
import { RelaisEnMemoire } from './relaisEnMemoire';

const UN = 'https://relais.exemple.invalid/un';
const DEUX = 'https://autre.exemple.invalid';
const JOUR = 24 * 60 * 60 * 1000;
const sqlJs = await initSqlJs();

let relais: RelaisEnMemoire;
beforeEach(() => void (relais = new RelaisEnMemoire().brancher()));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const ecrire = (s: LedgerStore, ...ids: string[]) => ids.forEach((id) => s.upsert('categories', { id, name: id, nature: 'expense' }));
const lignes = (s: LedgerStore) => s.rowsNewerThan({}).sort((x, y) => (x.t + x.id < y.t + y.id ? -1 : 1));
const noms = (s: LedgerStore) => lignes(s).map((r) => r.id).sort();
const neuf = (siteId: string) => LedgerStore.create({ sqlJs, siteId });
const invite = async (hote: LedgerStore, siteId: string) => {
  const s = await neuf(siteId);
  joinWithInvitation(s, readInvitation(createInvitation(hote)));
  return s;
};
const sync = async (url: string, ...stores: LedgerStore[]) => {
  let r!: Awaited<ReturnType<typeof relaySync>>;
  for (const s of stores) r = await relaySync(s, { url });
  return r;
};
const rouverte = (s: LedgerStore, instance: InstanceState | undefined = s.instanceState()) => LedgerStore.create({ sqlJs, bytes: s.export(), ...(instance ? { instance } : {}) });
const salon = (s: LedgerStore, url = UN) => relais.salon(relayRoomAt(s, url).url)!;
const vider = (s: LedgerStore, url = UN) => relais.salons.delete(relayRoomAt(s, url).url);
/** Vieillit des dépôts au-delà de la durée de garde. */
const expirer = (s: LedgerStore, lesquels: (id: number) => boolean = () => true) => salon(s).depots.forEach((d) => lesquels(d.id) && (d.at -= 91 * JOUR));
/** Un message d'une instance, tel qu'il est au relais : `n`, sa place depuis la fin. */
const message = async (s: LedgerStore, n = 1) => (await openMessage(s, salon(s).depots.at(-n)!.envelope)) as { type: string; rows?: RowState[] };

/** A et B, synchronisées par le premier relais, et au calme. */
async function paire(): Promise<[LedgerStore, LedgerStore]> {
  const a = await neuf('aaaaaaaaaaaa');
  ecrire(a, 'commune');
  const b = await invite(a, 'bbbbbbbbbbbb');
  await sync(UN, a, b, a, b, a);
  const avant = salon(a).latest;
  await sync(UN, a, b);
  expect([salon(a).latest, awaitingRest(b), lignes(b)]).toEqual([avant, false, lignes(a)]);
  return [a, b];
}
const memes = (...s: LedgerStore[]) => s.slice(1).forEach((x) => expect(lignes(x)).toEqual(lignes(s[0]!)));

describe('[niveau 4] I8 · #673 · 8 et 11. changer de relais', () => {
  it('8. B reçoit, C obtient tout l’état ; revenir au premier ne perd rien', async () => {
    const [a, b] = await paire();
    const curseur = roomCursor(a, relayRoomAt(a, UN).url);
    ecrire(a, 'neuve');
    const c = await invite(a, 'cccccccccccc');
    await sync(DEUX, a, b, c, a, c);
    memes(a, b, c);
    expect(roomCursor(a, relayRoomAt(a, UN).url)).toBe(curseur);
    ecrire(a, 'de-a');
    ecrire(b, 'de-b');
    const avant = salon(a).latest;
    await sync(UN, a, b, a);
    memes(a, b);
    // Rien n'a disparu : chacun n'a déposé que ce qui a changé depuis, sans demande.
    for (let n = 1; n <= salon(a).latest - avant; n++) expect((await message(a, n)).rows?.map((r) => r.id)).not.toContain('commune');
  });

  it('11. les curseurs restent hors du fichier et survivent à la fermeture ; un fichier sans son état relit tout', async () => {
    const [a, b] = await paire();
    await sync(DEUX, b);
    const [un, deux] = [relayRoomAt(a, UN).url, relayRoomAt(a, DEUX).url];
    const b2 = await rouverte(b);
    expect([roomCursor(b2, un), roomCursor(b2, deux)]).toEqual([roomCursor(b, un), roomCursor(b, deux)]);
    expect(roomCursor(b2, un)).toBeGreaterThan(0);
    for (const s of [await LedgerStore.create({ sqlJs, bytes: b.export() }), await rouverte(b, instanceApresRemplacement(b.instanceState()))]) {
      expect([roomCursor(s, un), roomCursor(s, deux)]).toEqual([0, 0]);
      expect(s.query('SELECT * FROM meta').some((l) => JSON.stringify(l).includes('/r/'))).toBe(false);
    }
  });
});

describe('[niveau 4] I8 · #673 · 9. un relais vidé, à la même adresse', () => {
  it('A et B modifient avant et après : elles convergent, C obtient tout, le relais est de nouveau rempli', async () => {
    const [a, b] = await paire();
    ecrire(a, 'avant-a');
    await sync(UN, a);
    ecrire(b, 'avant-b');
    vider(a);
    ecrire(a, 'apres-a');
    ecrire(b, 'apres-b');
    await sync(UN, a, b, a);
    memes(a, b);
    const c = await invite(b, 'cccccccccccc');
    await sync(UN, c);
    memes(a, c);
    expect(noms(c)).toEqual(['apres-a', 'apres-b', 'avant-a', 'avant-b', 'commune']);
  });

  it('vidé entre la lecture et le dépôt d’une même synchronisation', async () => {
    const [a, b] = await paire();
    ecrire(a, 'delta');
    let vide = false;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST' && !vide) vide = vider(a);
      return relais.fetch(url, init);
    });
    const r = await sync(UN, a);
    expect(r.pushed).toBe(2);
    const c = await invite(a, 'cccccccccccc');
    await sync(UN, c, b);
    memes(a, b, c);
  });

  it('un salon qui se vide à chaque dépôt s’arrête en le disant', async () => {
    const [a] = await paire();
    ecrire(a, 'delta');
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') vider(a);
      return relais.fetch(url, init);
    });
    // Le salon vide n'a pas de génération : le premier dépôt en apporte une, le suivant une autre.
    a.setLocal('relay_request', JSON.stringify({ wanted: true }));
    await expect(sync(UN, a)).rejects.toThrow('Le relais ne garde pas ce qu’il reçoit');
  });

  it('d’autres dépôts ont porté le salon vidé au-delà du curseur de B', async () => {
    const [a, b] = await paire();
    ecrire(b, 'de-b');
    vider(a);
    for (let i = 0; i < 9; i++) {
      ecrire(a, `a-${i}`);
      await sync(UN, a);
    }
    expect(salon(a).latest).toBeGreaterThan(roomCursor(b, relayRoomAt(b, UN).url));
    await sync(UN, b, a);
    memes(a, b);
    const c = await invite(a, 'cccccccccccc');
    await sync(UN, c);
    memes(a, c);
  });

  it('remis à une copie plus ancienne', async () => {
    const [a, b] = await paire();
    const copie = structuredClone(salon(a));
    ecrire(a, 'perdue-1');
    await sync(UN, a);
    ecrire(b, 'perdue-2');
    await sync(UN, b);
    Object.assign(salon(a), copie);
    ecrire(a, 'apres');
    await sync(UN, a, b, a);
    memes(a, b);
    const c = await invite(a, 'cccccccccccc');
    await sync(UN, c);
    memes(a, c);
  });
});

describe('[niveau 4] I8 · #673 · 10. des dépôts effacés avant d’être lus', () => {
  for (const [quoi, garde] of [['tous', 0], ['les premiers', 1]] as const)
    it(`${quoi} : B le demande par un dépôt, et reçoit tout après une synchronisation d’A puis une des siennes`, async () => {
      const [a, b] = await paire();
      for (const id of ['x', 'y', 'z']) {
        ecrire(a, id);
        await sync(UN, a);
      }
      const { latest } = salon(a);
      expirer(a, (id) => id <= latest - garde);
      await sync(UN, b);
      expect([(await message(b)).type, awaitingRest(b), noms(b)]).toEqual(['demande', true, ['commune']]);
      await sync(UN, a, b);
      memes(a, b);
      expect(awaitingRest(b)).toBe(false);
      const calme = salon(a).latest;
      await sync(UN, a, b);
      expect(salon(a).latest).toBe(calme);
    });

  it('rien d’effacé avant d’être lu : ni A ni B ne demandent, même quand tout a expiré, dépôts de chacun compris', async () => {
    const [a, b] = await paire();
    ecrire(b, 'de-b');
    await sync(UN, b, a, b);
    const avant = salon(a).latest;
    expirer(a);
    await sync(UN, a, b, a);
    expect([salon(a).latest, awaitingRest(a), awaitingRest(b)]).toEqual([avant, false, false]);
  });

  it('une demande effacée sans réponse se redépose, et le silence se compte depuis la première', async () => {
    const a = await neuf('aaaaaaaaaaaa');
    ecrire(a, 'un');
    const b = await invite(a, 'bbbbbbbbbbbb');
    await sync(UN, b);
    vi.setSystemTime(Date.now() + 91 * JOUR);
    const b2 = await sync(UN, b);
    expect([b2.pushed, salon(b).latest, requestUnanswered(b)]).toEqual([0, 2, true]);
    await sync(UN, b);
    expect(salon(b).latest).toBe(2);
    await sync(UN, a, b);
    memes(a, b);
    expect(requestUnanswered(b)).toBe(false);
  });
});

describe('[niveau 4] I8 · #673 · 12. un dépôt qui ne sera jamais lisible', () => {
  it('abîmé, d’une autre clé, d’un autre jeu, d’avant, ou aux lignes refusées : passé, compté une fois, demandé, sans perte', async () => {
    const [a, b] = await paire();
    const autreCle = await rouverte(a);
    changeDatasetKey(autreCle);
    const autreJeu = await neuf('dddddddddddd');
    ecrire(autreJeu, 'etrangere');
    autreJeu.setLocal('dataset_key', a.getLocal('dataset_key'));
    const url = relayRoomAt(a, UN).url;
    // Le dernier dépôt d'A, abîmé : lui seul portait « perdue ».
    ecrire(a, 'perdue');
    await sync(UN, a);
    salon(a).depots.at(-1)!.envelope['blob'] = 'AAAA';
    const p = exportBundle(a);
    for (const m of [
      await sealMessage(autreCle, p), await sealMessage(autreJeu, exportBundle(autreJeu)), await sealMessage(a, { ...p, version: 3, min: 3 }), { n: 1 },
      await sealMessage(a, { ...p, site: 'x', rows: [{ ...p.rows[0]!, id: 'refusee', v: { inconnue: 1 } }], knowledge: { x: '9999999999999-0000-x' } }),
    ])
      relais.ranger(url, 'x', m);
    ecrire(a, 'suivante');
    await sync(UN, a);
    ecrire(b, 'de-b');
    const r = await sync(UN, b);
    expect(r).toMatchObject({ skipped: 6, tooRecent: false, pushed: 1 });
    expect([noms(b), awaitingRest(b), roomCursor(b, url)]).toEqual([['commune', 'de-b'], true, salon(a).latest]);
    expect(b.instanceState().lastHlc! < '9').toBe(true);
    expect(Object.keys(b.getKnowledge())).not.toContain('x');
    await sync(UN, a);
    expect((await sync(UN, b)).skipped).toBe(0);
    memes(a, b);
    expect(noms(b)).toEqual(['commune', 'de-b', 'perdue', 'suivante']);
  });

  it('la réponse à la demande de B, abîmée : B redemande', async () => {
    const a = await neuf('aaaaaaaaaaaa');
    const b = await invite(a, 'bbbbbbbbbbbb');
    ecrire(a, 'un');
    await sync(UN, b, a);
    salon(a).depots.at(-1)!.envelope['blob'] = 'AAAA';
    await sync(UN, b, a, b);
    memes(a, b);
  });
});

describe('[niveau 4] I8 · #673 · 13. un dépôt trop récent', () => {
  it('arrête la lecture juste avant lui ; B dépose quand même ; mise à jour, elle lit la suite, même expirée', async () => {
    for (const expire of [false, true]) {
      relais = new RelaisEnMemoire().brancher();
      const [a, b] = await paire();
      const url = relayRoomAt(a, UN).url;
      ecrire(a, 'avant');
      await sync(UN, a);
      ecrire(a, 'recente');
      const p = exportBundle(a);
      const trop = relais.ranger(url, relayRoomAt(a, UN).site, await sealMessage(a, { ...p, version: 99, min: 99 }));
      await sync(UN, a);
      ecrire(b, 'de-b');
      for (let i = 0; i < 2; i++) {
        expect(await sync(UN, b)).toMatchObject({ tooRecent: true, skipped: 0 });
        expect([noms(b).includes('avant'), noms(b).includes('recente'), roomCursor(b, url)]).toEqual([true, false, trop.id - 1]);
        ecrire(b, `encore-${i}`);
      }
      await sync(UN, b, a);
      expect(noms(a)).toEqual(expect.arrayContaining(['de-b', 'encore-0', 'encore-1']));
      // « Mise à jour » : le même dépôt, que l'application sait désormais lire.
      trop.envelope = (await sealMessage(a, p)) as unknown as Record<string, unknown>;
      if (expire) expirer(a);
      await sync(UN, b, a, b);
      memes(a, b);
      expect(noms(b)).toContain('recente');
    }
  });

  it('une enveloppe d’une version plus récente aussi', async () => {
    const [a, b] = await paire();
    const curseur = roomCursor(b, relayRoomAt(b, UN).url);
    relais.ranger(relayRoomAt(a, UN).url, 'futur', { ...(await sealMessage(a, {})), v: 2, blob: 'AAAA' });
    expect(await sync(UN, b)).toMatchObject({ tooRecent: true });
    expect(roomCursor(b, relayRoomAt(b, UN).url)).toBe(curseur);
  });
});

it('[niveau 4] I7 · #673 · 14. le relais ne voit qu’un pseudonyme', async () => {
  const [a, b] = await paire();
  await relaySync(a, { url: UN }, 'Téléphone');
  await relaySync(a, { url: DEUX }, 'Téléphone');
  const vus = new Map<string, Set<string>>();
  for (const { url, corps } of relais.requetes) {
    const s = vus.get(url.origin) ?? new Set();
    vus.set(url.origin, s.add((corps?.['site'] as string | undefined) ?? url.searchParams.get('site')!));
  }
  expect([...vus.values()].map((s) => s.size)).toEqual([2, 1]);
  expect([...vus.values()].reduce((n, s) => n + s.size, 0)).toBe(new Set([...vus.values()].flatMap((s) => [...s])).size);
  const parti = JSON.stringify(relais.requetes);
  for (const secret of [a.siteId, b.siteId, a.datasetId, 'Téléphone']) expect(parti).not.toContain(secret);
  // La même adresse, écrite autrement, est le même salon.
  expect(relayRoomAt(a, 'HTTPS://Relais.exemple.invalid/un/')).toEqual(relayRoomAt(a, UN));
  // L'annonce à un ancien salon porte le pseudonyme de ce salon.
  const ancien = relayRoomAt(a, DEUX);
  setRelayAddress(a, DEUX);
  changeDatasetKey(a);
  await sync(DEUX, a);
  expect(relais.salon(ancien.url)!.depots.at(-1)!.site).toBe(ancien.site);
});

describe('[niveau 4] I8 · #673 · 15. un serveur qui ne tient pas ce contrat', () => {
  const bon = { generation: 'g', oldest: 1, latest: 2, records: [{ id: 1, envelope: {} }] };
  const mauvais: Array<[string, () => Response]> = [
    ['le relais d’avant', () => Response.json({ records: [] })],
    ['le relais d’avant, garni', () => Response.json({ records: [{ id: 1, site: 'x', iv: 'i', blob: 'b' }] })],
    ['une page web', () => new Response('<!doctype html><title>Bienvenue</title>')],
    ['une erreur', () => new Response('{}', { status: 500 })],
    ['une adresse inconnue', () => new Response('non', { status: 404 })],
    ...Object.entries({
      'sans génération': { ...bon, generation: undefined }, 'sans dernier numéro': { ...bon, latest: undefined }, 'des dépôts en désordre': { ...bon, records: [{ id: 2, envelope: {} }, { id: 1, envelope: {} }] },
      'un numéro au-delà du dernier': { ...bon, records: [{ id: 3, envelope: {} }] }, 'un dépôt sans enveloppe': { ...bon, records: [{ id: 1 }] }, 'un dépôt avant le plus ancien': { ...bon, oldest: 2 }, 'sans liste': { ...bon, records: {} },
    }).map(([n, r]): [string, () => Response] => [n, () => Response.json(r)]),
  ];
  it('se dit en français ; rien n’est écrit ni déposé, aucun curseur ne bouge', async () => {
    const [, b] = await paire();
    ecrire(b, 'a-deposer');
    const avant = [Buffer.from(b.export()).toString('base64'), b.instanceState()];
    for (const url of [UN, DEUX])
      for (const [quoi, reponse] of mauvais) {
        const envois: string[] = [];
        vi.stubGlobal('fetch', async (_u: string, init?: RequestInit) => (envois.push(init?.method ?? 'GET'), reponse()));
        await expect(sync(url, b), quoi).rejects.toThrow(/^Relais : .*Rien n’a été écrit ni déposé\.$/);
        expect([envois, [Buffer.from(b.export()).toString('base64'), b.instanceState()]], quoi).toEqual([['GET'], avant]);
      }
  });

  it('un champ inconnu s’ignore', async () => {
    const [a, b] = await paire();
    ecrire(a, 'neuve');
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const lu = (await (await relais.fetch(url, init)).json()) as Record<string, unknown>;
      if (Array.isArray(lu['records'])) lu['records'] = lu['records'].map((r) => ({ ...r, inconnu: 1 }));
      return Response.json({ ...lu, inconnu: { x: 1 } });
    });
    await sync(UN, a, b);
    memes(a, b);
  });

  it('un dépôt dont la réponse se perd, ou qui n’arrive pas, se reprend sans perte', async () => {
    for (const arrive of [true, false]) {
      relais = new RelaisEnMemoire().brancher();
      const [a, b] = await paire();
      ecrire(a, 'neuve');
      vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
        if (!init?.method || arrive) await relais.fetch(url, init);
        if (init?.method) throw new TypeError('coupé');
        return relais.fetch(url, init);
      });
      await expect(sync(UN, a)).rejects.toThrow('partira à la prochaine synchronisation');
      relais.brancher();
      const a2 = await rouverte(a);
      await sync(UN, a2, b, a2);
      memes(a2, b);
      expect(awaitingRest(a2)).toBe(false);
    }
  });
});

const page = () => t(document.body);
async function synchroniser() {
  [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === 'Synchroniser maintenant')!.click();
  await rendu();
  await vi.waitFor(() => expect(page()).not.toContain('Échange…'));
  await rendu();
}

describe('[niveau 4] #673 · l’écran Synchronisation', () => {
  it('dit les dépôts passés, la mise à jour à faire, le mauvais serveur ; et ce que la lecture a rendu, même si le dépôt échoue', async () => {
    await ouvrirLApplication();
    const a = await neuf('aaaaaaaaaaaa');
    ecrire(a, 'un');
    setRelayAddress(a, UN);
    app.invitationRecue = createInvitation(a);
    app.rejoindre();
    app.go('sync');
    await rendu();
    await sync(UN, a);
    await synchroniser();
    await sync(UN, a);
    await synchroniser();
    const url = relayRoomAt(a, UN).url;
    expect(page()).not.toContain('Il manque des données');

    relais.ranger(url, 'x', { n: 1 });
    await synchroniser();
    expect(page()).toContain('Un dépôt du relais est illisible et a été passé : rien n’en a été écrit.');
    expect(page()).toContain('Il manque des données à cet appareil. Synchronisez un autre appareil, puis de nouveau celui-ci.');
    await sync(UN, a);
    await synchroniser();
    expect(page()).not.toMatch(/illisible|Il manque des données/);

    // Modifiée des deux côtés, et le dépôt échoue : le conflit et le nombre se montrent.
    a.upsert('categories', { id: 'un', name: 'vu par A', nature: 'expense' });
    await sync(UN, a);
    app.upsert('categories', { id: 'un', name: 'vu ici', nature: 'expense' });
    relais.accepte = 0;
    await synchroniser();
    expect(page()).toMatch(/Relais : 1 paquets reçus, 0 lignes mises à jour, 1 modifiées des deux côtés \(ci-dessus\)\. Relais : 500\./);
    expect(app.conflicts).toHaveLength(1);
    relais.accepte = Infinity;

    relais.ranger(url, 'futur', await sealMessage(a, { ...exportBundle(a), version: 99, min: 99 }));
    await synchroniser();
    expect(page()).toContain('mettez à jour Tirelire sur cet appareil');

    vi.stubGlobal('fetch', async () => new Response('<!doctype html>'));
    await synchroniser();
    expect(page()).toContain('ne répond pas comme un relais Tirelire à jour');
  });
});
