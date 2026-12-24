// @vitest-environment jsdom
/** #742 : changer la clé, par le vrai client du relais et l'écran Synchronisation, sans navigateur (points 1 à 7). Données inventées (D84). */
import { randomBytes } from 'node:crypto';
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  changeDatasetKey, createInvitation, instanceApresRemplacement, joinWithInvitation, keyId, LedgerStore, makeBundleFile, memoryTransportPair, needsNewInvitation, openMessage, pendingKeyNotices, readInvitation,
  receiveBundleFile, relayRoom, requestUnanswered, runSync, sealMessage, setRelayAddress, type StoreOptions,
} from '@tirelire/core';
import { app, ouvrirLApplication, rendu, rouvrirLApplication, t } from './ecran';
import { announceKeyChange, relaySync } from '../src/lib/relay';

const RELAIS = { url: 'https://relais.exemple.invalid' };
const REMPLACEE = 'La clé de ce jeu a été remplacée. Demandez une nouvelle invitation. Vos données sont toujours là.';
const SILENCE = 'Aucun autre appareil n’a répondu depuis 90 jours. Si les autres se synchronisent encore, demandez-leur une nouvelle invitation.';
const MANQUE = 'Il manque des données à cet appareil.';
const sqlJs = await initSqlJs();

/** Un relais en mémoire, à la place du réseau : un salon par adresse. */
const relais = { salons: new Map<string, Array<{ id: number; site: string; iv: string; blob: string }>>(), requetes: [] as string[], muet: false };
const deposes = (salon: string) => relais.salons.get(salon) ?? [];
beforeEach(() => {
  Object.assign(relais, { salons: new Map(), requetes: [], muet: false });
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (relais.muet) throw new TypeError('réseau coupé');
    const u = new URL(url);
    const salon = u.pathname.split('/r/')[1]!;
    relais.requetes.push(`${init?.method ?? 'GET'} ${salon}`);
    const depots = deposes(salon);
    relais.salons.set(salon, depots);
    if (init?.method === 'POST') return new Response(JSON.stringify({ id: depots.push({ ...JSON.parse(String(init.body)), id: depots.length + 1 }) }));
    return new Response(JSON.stringify({ records: depots.filter((d) => d.site !== u.searchParams.get('site') && d.id > Number(u.searchParams.get('after'))) }));
  });
});
afterEach(() => vi.unstubAllGlobals());

const neuf = (siteId: string, o: StoreOptions = {}) => LedgerStore.create({ sqlJs, siteId, ...o });
const ecrire = (s: LedgerStore, id: string, name = id) => s.upsert('categories', { id, name, nature: 'expense' });
const lignes = (s: LedgerStore) => s.rowsNewerThan({}).sort((x, y) => (x.t + x.id < y.t + y.id ? -1 : 1));
const sync = (s: LedgerStore) => relaySync(s, RELAIS);
const invite = (par: LedgerStore, qui: LedgerStore) => joinWithInvitation(qui, readInvitation(createInvitation(par)));
/** A et ses invitées, au calme, qui ont toutes le même état. */
async function groupe(...sites: string[]) {
  const a = await neuf('a');
  ecrire(a, 'un');
  setRelayAddress(a, RELAIS.url);
  createInvitation(a);
  const autres: LedgerStore[] = [];
  for (const s of sites) {
    const x = await neuf(s);
    invite(a, x);
    autres.push(x);
  }
  const tous = [a, ...autres];
  for (let i = 0; i < 3; i++) for (const s of tous) await sync(s);
  for (const s of autres) expect(lignes(s)).toEqual(lignes(a));
  return tous;
}
/** Une copie de l'instance telle qu'elle est, comme un appareil rouvert — ou volé. */
const copie = (s: LedgerStore, siteId = s.siteId) => LedgerStore.create({ sqlJs, bytes: s.export(), instance: { ...s.instanceState(), siteId } });

describe('[niveau 4] I8 · #742 · 1 et 2. changer la clé, et le dire à l’ancien salon', () => {
  it('une clé neuve, les mêmes données, la même identité ; l’annonce ne porte ni la nouvelle clé ni rien qui y mène', async () => {
    const [a, b] = (await groupe('b')) as [LedgerStore, LedgerStore];
    const [octets, jeu, kid, salon] = [Buffer.from(a.export()), a.datasetId, keyId(a), relayRoom(a)];
    const avant = deposes(salon).length;
    changeDatasetKey(a);
    expect(Buffer.from(a.export()).equals(octets)).toBe(true);
    expect([a.datasetId, keyId(a) === kid, relayRoom(a) === salon]).toEqual([jeu, false, false]);
    expect(await announceKeyChange(a, 'Téléphone')).toBe(true);
    expect(deposes(salon)).toHaveLength(avant + 1);
    const { iv, blob } = deposes(salon).at(-1)!;
    const message = (await openMessage(b, { format: 'tirelire-enveloppe', v: 1, kid, iv, blob })) as Record<string, unknown>;
    expect(Object.keys(message).sort()).toEqual(['dataset', 'format', 'min', 'name', 'sentAt', 'site', 'type', 'version']);
    const nouvelle = readInvitation(createInvitation(a)).key;
    for (const secret of [nouvelle, keyId(a), relayRoom(a)]) expect(JSON.stringify(message)).not.toContain(secret);
    // Une fois l'annonce partie, l'ancienne clé s'oublie.
    expect(JSON.stringify(a.instanceState())).not.toContain(readInvitation(createInvitation(b)).key);
  });

  it('sans relais enregistré, rien ne part ; un relais muet n’empêche rien, et l’annonce part plus tard, même après une fermeture', async () => {
    const seul = await neuf('s');
    createInvitation(seul);
    changeDatasetKey(seul);
    expect([await announceKeyChange(seul), relais.requetes]).toEqual([true, []]);

    let [a, b] = (await groupe('b')) as [LedgerStore, LedgerStore];
    const salon = relayRoom(a);
    relais.muet = true;
    changeDatasetKey(a);
    expect(await announceKeyChange(a)).toBe(false);
    await expect(sync(a)).rejects.toThrow('réseau coupé');
    relais.muet = false;
    a = await copie(a);
    const avant = deposes(salon).length;
    await sync(a);
    expect(deposes(salon)).toHaveLength(avant + 1);
    expect((await sync(b)).keyReplaced).toBe(true);
    await sync(a);
    expect(deposes(salon)).toHaveLength(avant + 1);
  });

  it('l’annonce part à l’adresse d’alors, et un ancien relais mort n’empêche pas la synchronisation', async () => {
    const [a] = await groupe('b');
    changeDatasetKey(a!);
    const vrai = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => (url.startsWith(RELAIS.url) ? Promise.reject(new TypeError('mort')) : vrai(url, init)));
    expect((await relaySync(a!, { url: 'https://autre.exemple.invalid/' })).pushed).toBeGreaterThan(0);
    expect(pendingKeyNotices(a!)).toHaveLength(1);
  });

  it('un échange en cours quand la clé change ne dépose ni ne retient rien de l’ancien salon', async () => {
    const [a] = await groupe('b');
    const vrai = globalThis.fetch;
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const r = await vrai(url, init);
      if (!init?.method) changeDatasetKey(a!);
      return r;
    });
    await expect(sync(a!)).rejects.toThrow('La clé a changé pendant l’échange');
    expect(a!.getLocal('relay_pulled_after')).toBeUndefined();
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
});

describe('[niveau 4] I8 · #742 · 3 à 6. absente, réinvitée, exclue', () => {
  it('3. C applique ce qui précède, rien de ce qui suit, même illisible ; ne dépose rien ; le redit sans plus toucher au salon', async () => {
    const [a, , c] = (await groupe('b', 'c')) as [LedgerStore, LedgerStore, LedgerStore];
    const z = await copie(c, 'z');
    const salon = relayRoom(a);
    ecrire(a, 'avant');
    await sync(a);
    ecrire(c, 'de-c');
    changeDatasetKey(a);
    await announceKeyChange(a);
    ecrire(z, 'apres');
    const { iv, blob } = await sealMessage(z, { n: 1 });
    deposes(salon).push({ id: deposes(salon).length + 1, site: 'z', iv, blob }, { id: deposes(salon).length + 2, site: 'z', iv: 'x', blob: 'x' });
    const combien = deposes(salon).length;
    expect(await sync(c)).toMatchObject({ applied: 1, pushed: 0, keyReplaced: true });
    const ids = lignes(c).map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining(['avant', 'de-c']));
    expect(ids).not.toContain('apres');
    relais.requetes = [];
    for (let i = 0; i < 2; i++) expect(await sync(await copie(c))).toMatchObject({ applied: 0, keyReplaced: true });
    expect([relais.requetes, deposes(salon).length]).toEqual([[], combien]);
    // Elle n'invite plus avec cette clé, et une ancienne invitation ne la remet pas dans ce salon.
    expect(() => createInvitation(c)).toThrow(REMPLACEE);
    expect(() => invite(z, c)).toThrow(/clé qui a été remplacée/);
    // Par fichier et en direct : le refus de #740.
    const paquet = (await makeBundleFile(a)).text;
    await expect(receiveBundleFile(c, paquet)).rejects.toThrow(/pas la même clé/);
    const [x, y] = memoryTransportPair();
    const directs = await Promise.allSettled([runSync(a, x, { timeoutMs: 500 }), runSync(c, y, { timeoutMs: 500 })]);
    expect(directs.map((d) => (d.status === 'rejected' ? String(d.reason) : ''))).toEqual([expect.stringMatching(/pas la même clé/), expect.stringMatching(/pas la même clé/)]);
  });

  it('4. réinvitées, B et C retrouvent tout et gardent ce qu’elles n’avaient pas envoyé ; les conflits se montrent', async () => {
    const [a, b, c] = (await groupe('b', 'c')) as [LedgerStore, LedgerStore, LedgerStore];
    ecrire(b, 'de-b');
    ecrire(b, 'un', 'vu par B');
    ecrire(c, 'de-c');
    changeDatasetKey(a);
    ecrire(a, 'un', 'vu par A');
    await sync(a);
    invite(a, b);
    const conflits = [];
    for (const s of [b, a, b, a]) conflits.push(...(await sync(s)).conflicts);
    expect(lignes(b)).toEqual(lignes(a));
    expect(lignes(a).map((r) => r.id)).toContain('de-b');
    expect(new Set(conflits.map((x) => x.rowId))).toEqual(new Set(['un']));
    ecrire(a, 'plus-tard');
    await sync(a);
    expect((await sync(c)).keyReplaced).toBe(true);
    invite(b, c);
    for (let i = 0; i < 2; i++) for (const s of [c, a, b]) await sync(s);
    for (const s of [b, c]) expect(lignes(s)).toEqual(lignes(a));
    expect(lignes(a).map((r) => r.id)).toContain('de-c');
    for (const s of [a, b, c]) expect([needsNewInvitation(s), (await sync(s)).pushed]).toEqual([false, 0]);
  });

  it('5. Z n’ouvre rien de ce qui s’échange ensuite, et rien de ce qu’il dépose ne parvient', async () => {
    const [a, b] = (await groupe('b')) as [LedgerStore, LedgerStore];
    const z = await copie(b, 'z');
    const ancien = relayRoom(z);
    changeDatasetKey(a);
    invite(a, b);
    ecrire(a, 'secret');
    for (const s of [a, b, a]) await sync(s);
    ecrire(z, 'de-z');
    await sync(z);
    expect(needsNewInvitation(z)).toBe(true);
    for (const { iv, blob } of deposes(relayRoom(a))) await expect(openMessage(z, { format: 'tirelire-enveloppe', v: 1, kid: keyId(a), iv, blob })).rejects.toThrow(/pas la même clé/);
    const { iv, blob } = await sealMessage(z, { n: 1 });
    deposes(ancien).push({ id: 99, site: 'z', iv, blob });
    for (const s of [a, b]) {
      await sync(s);
      expect(lignes(s).map((r) => r.id)).not.toContain('de-z');
    }
    await expect(receiveBundleFile(z, (await makeBundleFile(a)).text)).rejects.toThrow(/pas la même clé/);
    await expect(receiveBundleFile(a, (await makeBundleFile(z)).text)).rejects.toThrow(/pas la même clé/);
  });

  it('6. deux changements à la fois : chacune garde ses données, et inviter l’une depuis l’autre les remet ensemble', async () => {
    const [a, b] = (await groupe('b')) as [LedgerStore, LedgerStore];
    ecrire(a, 'de-a');
    ecrire(b, 'de-b');
    changeDatasetKey(a);
    changeDatasetKey(b);
    for (const s of [a, b]) expect((await sync(s)).keyReplaced).toBe(false);
    invite(a, b);
    for (const s of [b, a, b, a]) await sync(s);
    expect(lignes(b)).toEqual(lignes(a));
    expect(lignes(a).map((r) => r.id)).toEqual(expect.arrayContaining(['de-a', 'de-b']));
  });
});

const JOUR = 24 * 60 * 60 * 1000;
describe('[niveau 4] I8 · #742 · 7. une demande sans réponse', () => {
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

// ── L'écran ───────────────────────────────────────────────────────────────────────────────────

const page = () => t(document.body);
const bouton = (nom: string) => [...document.querySelectorAll('button')].find((x) => x.textContent?.trim() === nom);
async function presser(nom: string) {
  bouton(nom)!.click();
  await rendu();
  await vi.waitFor(() => expect(bouton('Changer la clé')?.disabled ?? false).toBe(false));
  await rendu();
}
const invitationMontree = () => [...document.querySelectorAll('textarea')].find((x) => x.readOnly)?.value;

describe('[niveau 4] #742 · l’écran Synchronisation', () => {
  it('1 et 2. dit ce que cela entraîne, attend la confirmation, montre la nouvelle invitation, même relais muet', async () => {
    await ouvrirLApplication();
    app.go('sync');
    await rendu();
    expect(bouton('Changer la clé')).toBeUndefined();
    app.store.setSetting('periodStartDay', 5);
    setRelayAddress(app.store, RELAIS.url);
    await presser('Inviter un autre appareil');
    const ancienne = invitationMontree()!;
    const [salon, kid] = [relayRoom(app.store), keyId(app.store)];
    const demande = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await presser('Changer la clé');
    expect(demande.mock.calls[0]![0]).toMatch(/ne se synchroniseront plus tant qu’ils n’auront pas la nouvelle invitation.*déjà reçu, elle le garde/);
    expect([keyId(app.store), invitationMontree(), relais.requetes]).toEqual([kid, ancienne, []]);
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
    await vi.waitFor(() => expect(deposes(salon)).toHaveLength(1));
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
});

it('[niveau 4] #742 · 1. la clé neuve n’est pas dérivée de l’ancienne', async () => {
  const s = await neuf('a');
  joinWithInvitation(s, { dataset: s.datasetId, key: randomBytes(32).toString('base64url') });
  const c = await copie(s);
  changeDatasetKey(s);
  changeDatasetKey(c);
  expect(keyId(s)).not.toBe(keyId(c));
});
