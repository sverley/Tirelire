/** Les trois voies sous la même enveloppe : le relais, et la convergence à trois instances (#740, points 1, 6, 9 et 11). Données inventées (D84). */
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createInvitation,
  joinWithInvitation,
  LedgerStore,
  makeBundleFile,
  memoryTransportPair,
  readInvitation,
  receiveBundleFile,
  relayAddress,
  relayRoom,
  runSync,
} from '@tirelire/core';
import { relaySync } from '../src/lib/relay';

const SQL = await initSqlJs();
const RELAIS = { url: 'https://relais.exemple.invalid/t/' };
type Depot = { id: number; site: string; iv: string; blob: string };
let salons: Map<string, Depot[]>;
let demandes: Array<{ methode: string; url: URL; corps: Record<string, unknown> | undefined }>;

/** Un relais en mémoire : un salon par adresse, et des dépôts dont il ne garde que ce que gardent les vrais. */
beforeEach(() => {
  salons = new Map();
  demandes = [];
  vi.stubGlobal('fetch', async (adresse: string, init?: RequestInit) => {
    const url = new URL(adresse);
    const corps = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
    demandes.push({ methode: init?.method ?? 'GET', url, corps });
    const depots = salons.get(url.pathname) ?? [];
    salons.set(url.pathname, depots);
    if (corps) {
      const { site, iv, blob } = corps as unknown as Depot;
      return new Response(JSON.stringify({ id: depots.push({ id: depots.length + 1, site, iv, blob }) }));
    }
    return new Response(JSON.stringify({ records: depots.filter((d) => d.site !== url.searchParams.get('site') && d.id > Number(url.searchParams.get('after'))) }));
  });
});
afterEach(() => void vi.unstubAllGlobals());

const neuf = (siteId: string) => LedgerStore.create({ sqlJs: SQL, siteId });
const ecrire = (s: LedgerStore, id: string, name = `Nom de ${id}`) => s.upsert('categories', { id, name, nature: 'expense' });
const lignes = (s: LedgerStore) => s.rowsNewerThan({}).sort((x, y) => (x.t + x.id < y.t + y.id ? -1 : 1));
const tout = (s: LedgerStore) => ({ octets: Buffer.from(s.export()).toString('base64'), instance: s.instanceState() });
const invite = (de: LedgerStore, vers: LedgerStore) => joinWithInvitation(vers, readInvitation(createInvitation(de)));

const voies: Record<string, (a: LedgerStore, b: LedgerStore) => Promise<unknown>> = {
  fichier: async (a, b) => {
    await receiveBundleFile(b, (await makeBundleFile(a)).text);
    await receiveBundleFile(a, (await makeBundleFile(b)).text);
  },
  direct: (a, b) => {
    const [x, y] = memoryTransportPair();
    return Promise.all([runSync(a, x), runSync(b, y)]);
  },
  relais: async (a, b) => {
    for (const s of [a, b, a]) await relaySync(s, RELAIS);
  },
};

describe('[niveau 4] #740 · les trois voies', () => {
  for (const [voie, echanger] of Object.entries(voies))
    it(`par ${voie} : trois instances reliées par invitation convergent, conflit montré`, async () => {
      const [a, b, c] = [await neuf('a'), await neuf('b'), await neuf('c')];
      ecrire(a, 'commune');
      invite(a, b);
      invite(b, c);
      await echanger(a, b);
      await echanger(b, c);
      expect(lignes(c)).toEqual(lignes(a));
      ecrire(a, 'commune', 'Vue de A');
      ecrire(c, 'commune', 'Vue de C');
      ecrire(b, 'de-b');
      const recu = vi.spyOn(LedgerStore.prototype, 'receive');
      await echanger(a, b);
      await echanger(b, c);
      await echanger(b, a);
      expect(recu.mock.results.flatMap((r) => (r.value as { conflicts: unknown[] }).conflicts).length).toBeGreaterThan(0);
      recu.mockRestore();
      expect(lignes(b)).toEqual(lignes(a));
      expect(lignes(c)).toEqual(lignes(a));
      expect(lignes(a).filter((r) => r.t === 'categories')).toHaveLength(2);
    });

  it('le relais ne reçoit que site, iv et blob, au salon dérivé de la clé ; ni la clé ni l’identité du jeu n’y paraissent', async () => {
    const a = await neuf('a');
    ecrire(a, 'courses');
    const { key, dataset } = readInvitation(createInvitation(a));
    await relaySync(a, RELAIS, 'Téléphone');
    expect(demandes.map((d) => [d.methode, d.url.pathname])).toEqual([['GET', `/t/r/${relayRoom(a)}`], ['POST', `/t/r/${relayRoom(a)}`]]);
    expect(Object.keys(demandes[1]!.corps!).sort()).toEqual(['blob', 'iv', 'site']);
    for (const mot of [key, dataset, 'Téléphone', 'courses']) expect(JSON.stringify(demandes)).not.toContain(mot);
    // L'adresse dont l'utilisateur s'est servi entre dans l'invitation suivante.
    expect(readInvitation(createInvitation(a)).relay).toBe(relayAddress(a));
  });

  it('sans clé, rien ne part au relais', async () => {
    const a = await neuf('a');
    ecrire(a, 'courses');
    const avant = tout(a);
    await expect(relaySync(a, RELAIS)).rejects.toThrow(/pas de clé/);
    expect([demandes, tout(a)]).toEqual([[], avant]);
  });

  it('un dépôt abîmé, ou fait avec une autre clé, arrête l’échange sans rien écrire ni déposer', async () => {
    const [a, b] = [await neuf('a'), await neuf('b')];
    ecrire(a, 'courses');
    invite(a, b);
    await relaySync(a, RELAIS);
    const depot = [...salons.values()][0]![0]!;
    const bon = { ...depot };
    const avant = tout(b);
    for (const mauvais of [{ blob: bon.blob.slice(0, -2) + (bon.blob.endsWith('AA') ? 'BB' : 'AA') }, { iv: 'AAAAAAAAAAAAAAAA' }, { iv: btoa('ancien iv 12') , blob: btoa('chiffré avec la phrase d’avant'.normalize('NFD').replace(/[^\x00-\x7f]/g, '')) }]) {
      Object.assign(depot, bon, mauvais);
      await expect(relaySync(b, RELAIS)).rejects.toThrow(/abîmé/);
      expect(tout(b)).toEqual(avant);
    }
    expect(demandes.filter((d) => d.methode === 'POST')).toHaveLength(1);
    Object.assign(depot, bon);
    expect((await relaySync(b, RELAIS)).applied).toBe(1);
  });

  it('une clé différente : l’instance lit le nouveau salon depuis le début et y dépose tout son état', async () => {
    const [a, b] = [await neuf('a'), await neuf('b')];
    ecrire(a, 'courses');
    invite(a, b);
    await voies['relais']!(a, b);
    const jumelle = await LedgerStore.create({ sqlJs: SQL, bytes: a.export(), verifier: true });
    ecrire(jumelle, 'de-la-jumelle');
    createInvitation(jumelle);
    await relaySync(jumelle, RELAIS);
    invite(jumelle, a);
    const r = await relaySync(a, RELAIS);
    expect([r.pulledBundles, r.pushed, salons.size]).toEqual([1, lignes(a).length, 2]);
    expect(lignes(a)).toEqual(lignes(jumelle));
  });
});
