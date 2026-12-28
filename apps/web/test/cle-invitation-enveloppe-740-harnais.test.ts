// Harnais d'audit de #740 : niveaux 0 et 1, cité en entier par le registre (I8, docs/gardes.md).
// Il est ici, et non au cœur, parce que le relais y est : les trois voies se jouent ensemble. Hors registre :
// `cle-invitation-enveloppe-740-ecran-harnais.test.ts`, et `-coeur-harnais.test.ts` dans packages/core/test.
/**
 * Par les trois voies — direct, relais, fichier —, ce qui voyage ne s'ouvre qu'avec la clé courante, et tout le
 * reste est refusé sans rien écrire (#740, points 1, 6 à 11). Tests du codeur retenus. Données inventées (D84).
 */
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addMember,
  beginGroup,
  exportBundle,
  importBundle,
  instanceIdentity,
  keyId,
  LedgerStore,
  makeBundleFile,
  memoryTransportPair,
  noterSynchronisation,
  openMessage,
  receiveBundleFile,
  relayAddress,
  relayRoom,
  runSync,
  sealMessage,
  type Envelope,
} from '@tirelire/core';
import { relaySync } from '@tirelire/core';
import { CLE, dansSonJeu, rejoint } from './jeuDEssai';
import { RelaisEnMemoire } from './relaisEnMemoire';
import { faireEntrer } from './salonDEssai';

const SQL = await initSqlJs();
const RELAIS = { url: 'https://relais.exemple.invalid/t/' };
let relais: RelaisEnMemoire;
beforeEach(() => void (relais = new RelaisEnMemoire().brancher()));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const neuf = (siteId: string) => LedgerStore.create({ sqlJs: SQL, siteId });
const garni = async (siteId: string) => {
  const s = await neuf(siteId);
  ecrire(s, `cat-${siteId}`, `Courses de ${siteId}`);
  return s;
};
const ouvrir = (bytes: Uint8Array) => LedgerStore.create({ sqlJs: SQL, bytes, verifier: true });
const refus = (p: Promise<unknown>) => p.then(() => 'accepté', (e: Error) => e.message);
const ecrire = (s: LedgerStore, id: string, name = `Nom de ${id}`) => s.upsert('categories', { id, name, nature: 'expense' });
const lignes = (s: LedgerStore) => s.rowsNewerThan({}).sort((x, y) => (x.t + x.id < y.t + y.id ? -1 : 1));
const tout = (s: LedgerStore) => ({ octets: Buffer.from(s.export()).toString('base64'), instance: s.instanceState() });
const invite = rejoint;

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

describe('[niveau 1] #740 · 6 et 11. les trois voies', () => {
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

  it('une clé différente : l’instance lit le nouveau salon depuis le début et y dépose tout son état', async () => {
    const [a, b] = [await neuf('a'), await neuf('b')];
    ecrire(a, 'courses');
    invite(a, b);
    await voies['relais']!(a, b);
    const jumelle = await LedgerStore.create({ sqlJs: SQL, bytes: a.export(), verifier: true });
    ecrire(jumelle, 'de-la-jumelle');
    beginGroup(jumelle); // le même jeu, dans un autre groupe
    await relaySync(jumelle, RELAIS);
    await faireEntrer(jumelle, a);
    const r = await relaySync(a, RELAIS);
    expect([r.pulledBundles, r.pushed, relais.salons.size]).toEqual([1, lignes(a).length, 2]);
    expect(lignes(a)).toEqual(lignes(jumelle));
  });
});

/** Deux instances du même jeu, dont l'une a une autre clé. */
async function deuxCles(): Promise<void> {
  const a = dansSonJeu(await garni('a'));
  const b = await ouvrir(a.export());
  beginGroup(b);
  const avant = [tout(a), tout(b)];
  const [x, y] = memoryTransportPair();
  for (const r of await Promise.all([refus(runSync(a, x)), refus(runSync(b, y))])) expect(r).toMatch(/pas la même clé/);
  expect([tout(a), tout(b)]).toEqual(avant);
}

describe('[niveau 0] #740 · 1 et 7 à 10. sans la clé courante, rien ne se lit ni ne s’écrit', () => {
  it('le relais ne reçoit que site et l’enveloppe, au salon dérivé de la clé ; ni la clé ni l’identité du jeu n’y paraissent', async () => {
    const a = await neuf('a');
    ecrire(a, 'courses');
    beginGroup(a);
    const [key, dataset] = [a.getLocal('dataset_key')!, a.datasetId];
    await relaySync(a, RELAIS, 'Téléphone');
    expect(relais.requetes.map((d) => [d.methode, d.url.pathname])).toEqual([['GET', `/t/r/${relayRoom(a)}`], ['POST', `/t/r/${relayRoom(a)}`]]);
    const { envelope, ...reste } = relais.requetes[1]!.corps!;
    expect([Object.keys(reste), Object.keys(envelope as Envelope).sort()]).toEqual([['site'], ['blob', 'format', 'iv', 'kid', 'v']]);
    for (const mot of [key, dataset, 'Téléphone', 'courses']) expect(JSON.stringify(relais.requetes)).not.toContain(mot);
    // L'adresse dont l'utilisateur s'est servi se retient, pour l'invitation suivante.
    expect(relayAddress(a)).toBe(RELAIS.url);
  });

  it('sans clé, rien ne part, rien ne s’écrit et aucune clé ne naît, par aucune voie', async () => {
    const [a, sans] = [dansSonJeu(await garni('a')), await garni('s')];
    const paquet = (await makeBundleFile(a)).text;
    const avant = tout(sans);
    const partis: Envelope[] = [];
    const [x] = memoryTransportPair();
    for (const essai of [runSync(sans, { ...x, send: (m) => void partis.push(m) }), relaySync(sans, RELAIS), makeBundleFile(sans), receiveBundleFile(sans, paquet)])
      expect(await refus(essai)).toMatch(/pas de clé.*Invitez.*rejoignez/);
    expect([partis, relais.requetes, tout(sans)]).toEqual([[], [], avant]);
  });

  it('un dépôt abîmé, ou fait avec une autre clé, se passe en le disant : rien n’en est écrit, et ce qu’il portait revient (#673)', async () => {
    const autreCle = await garni('c');
    beginGroup(autreCle);
    const abimer: Array<(bon: Envelope) => unknown> = [
      (bon) => ({ ...bon, blob: bon.blob.slice(0, -2) + (bon.blob.endsWith('AA') ? 'BB' : 'AA') }),
      (bon) => ({ ...bon, iv: 'AAAAAAAAAAAAAAAA' }),
      () => ({ iv: btoa('ancien iv 12'), blob: btoa('chiffre avec la phrase') }),
      () => sealMessage(autreCle, exportBundle(autreCle)),
    ];
    for (const abime of abimer) {
      relais = new RelaisEnMemoire().brancher();
      const [a, b] = [await neuf('a'), await neuf('b')];
      ecrire(a, 'courses');
      beginGroup(a);
      invite(a, b);
      await relaySync(a, RELAIS);
      const depot = relais.depots[0]!;
      depot.envelope = (await abime(depot.envelope as unknown as Envelope)) as Record<string, unknown>;
      const { octets, instance } = tout(b);
      expect(await relaySync(b, RELAIS)).toMatchObject({ skipped: 1, pulledBundles: 0, applied: 0, conflicts: [], heard: [] });
      expect([tout(b).octets, b.getKnowledge(), b.instanceState().lastHlc]).toEqual([octets, {}, instance.lastHlc]);
      await relaySync(a, RELAIS);
      expect(await relaySync(b, RELAIS)).toMatchObject({ skipped: 0, applied: 1 });
      expect(lignes(b)).toEqual(lignes(a));
    }
  });

  it('recevoir ne prend jamais l’identité d’un autre jeu, même vierge et avec la même clé', async () => {
    const a = dansSonJeu(await garni('a'));
    for (const v of [dansSonJeu(await neuf('v')), dansSonJeu(await garni('w'))]) {
      // Chacun de confiance pour l'autre : seule l'identité du jeu les sépare.
      for (const [s, autre] of [[a, v], [v, a]] as const) addMember(s, { ...instanceIdentity(autre), site: autre.siteId, name: autre.siteId, kind: 'appareil' });
      const avant = tout(v);
      expect(() => importBundle(v, exportBundle(a))).toThrow(/deux jeux/);
      expect(await refus(receiveBundleFile(v, (await makeBundleFile(a)).text))).toMatch(/deux jeux/);
      const [x, y] = memoryTransportPair();
      for (const r of await Promise.all([refus(runSync(a, x)), refus(runSync(v, y))])) expect(r).toMatch(/deux jeux/);
      expect(tout(v)).toEqual(avant);
    }
  });

  it('le même message, deux fois sous enveloppe, donne deux iv et deux blob ; rien ne s’y relit', async () => {
    const a = dansSonJeu(await garni('a'));
    const [p, q] = [JSON.parse((await makeBundleFile(a, undefined, 'Téléphone')).text), JSON.parse((await makeBundleFile(a, undefined, 'Téléphone')).text)] as [Envelope, Envelope];
    expect(Object.keys(p)).toEqual(['format', 'v', 'kid', 'iv', 'blob']);
    expect([p.format, p.v, p.kid === q.kid, p.iv === q.iv, p.blob === q.blob]).toEqual(['tirelire-enveloppe', 2, true, false, false]);
    const lisible = JSON.stringify(p) + Buffer.from(p.blob, 'base64url').toString('latin1');
    for (const mot of ['Courses', 'Téléphone', a.datasetId, 'cat-a']) expect(lisible).not.toContain(mot);
  });

  it('en direct, tout message passe sous enveloppe', async () => {
    const a = dansSonJeu(await garni('a'));
    const b = rejoint(a, await neuf('b'));
    const [x, y] = memoryTransportPair();
    const vus: Envelope[] = [];
    const espion = (t: typeof x) => ({ ...t, send: (e: Envelope) => (vus.push(e), t.send(e)) });
    await Promise.all([runSync(a, espion(x), { name: 'A' }), runSync(b, espion(y), { name: 'B' })]);
    expect(vus.length).toBe(6); // de chaque côté, la demande, les lignes, la fin
    for (const e of vus) expect(Object.keys(e)).toEqual(['format', 'v', 'kid', 'iv', 'blob']);
    expect(lignes(b)).toEqual(lignes(a));
  });

  it('chaque refus dit son cas et quoi faire, et rien ne change', async () => {
    const a = dansSonJeu(await garni('a'));
    const b = rejoint(a, await neuf('b'));
    await receiveBundleFile(b, (await makeBundleFile(a, undefined, 'A')).text);
    b.setLocal('relay_pulled_after', '3');
    noterSynchronisation(b, { date: '2026-11-02', moyen: 'paquet' });
    a.upsert('categories', { id: 'plus', name: 'Plus', nature: 'expense' });
    const autreCle = await ouvrir(a.export());
    beginGroup(autreCle);
    const bon = JSON.parse((await makeBundleFile(a)).text) as Envelope;
    const ABIME = /abîmé/;
    const cas: Array<[string, unknown, RegExp]> = [
      ['autre clé', JSON.parse((await makeBundleFile(autreCle)).text), /pas la même clé.*Invitez l’un depuis l’autre/],
      ['format', { ...bon, format: 'tirelire-enveloppf' }, ABIME],
      ['v', { ...bon, v: 0 }, ABIME],
      ['v plus grand, contenu d’ici', { ...bon, v: 3 }, ABIME],
      ['v absent', { ...bon, v: undefined }, ABIME],
      ['kid', { ...bon, kid: keyId(autreCle) }, ABIME],
      ['iv', { ...bon, iv: 'AAAAAAAAAAAAAAAA' }, ABIME],
      ['iv et blob échangés', { ...bon, iv: bon.blob, blob: bon.iv }, ABIME],
      ['blob tronqué', { ...bon, blob: bon.blob.slice(0, -4) }, ABIME],
      ['v plus grand', { ...bon, v: 3, blob: 'AAAA' }, /version plus récente.*mettez à jour Tirelire sur cet appareil/],
      ['en clair', exportBundle(a), /version antérieure.*mettez à jour/],
      ['en clair, d’avant D58', { format: 'tirelire-changes', entries: [] }, /version antérieure/],
      ['message direct en clair', { type: 'hello', site: 'x' }, /version antérieure/],
      ['étranger', { nom: 'x' }, /pas un paquet/],
      ['étranger', [1], /pas un paquet/],
    ];
    const avant = tout(b);
    for (const [nom, e, dit] of cas) {
      expect(await refus(receiveBundleFile(b, JSON.stringify(e))), nom).toMatch(dit);
      // En direct, le même refus, dit aussi à l'autre.
      const [x, y] = memoryTransportPair();
      const envoyes: Envelope[] = [];
      const fin = refus(runSync(b, { ...x, send: (m) => void envoyes.push(m) }));
      await y.send(e as Envelope);
      expect(await fin, nom).toMatch(dit);
      expect(await openMessage(a, envoyes.at(-1)), nom).toMatchObject({ type: 'bye', refused: expect.stringMatching(dit) });
      expect(tout(b), nom).toEqual(avant);
    }
    expect(await refus(receiveBundleFile(b, 'pas du JSON'))).toMatch(/illisible/);
    expect(tout(b)).toEqual(avant);
    expect((await receiveBundleFile(b, JSON.stringify(bon))).applied).toBe(1);
  });

  it('un caractère changé n’importe où dans l’iv, le blob ou le kid se refuse', async () => {
    const a = dansSonJeu(await garni('a'));
    const bon = await sealMessage(a, { type: 'x' });
    for (const champ of ['kid', 'iv', 'blob'] as const)
      for (let i = 0; i < bon[champ].length; i++) {
        const c = bon[champ];
        const e = { ...bon, [champ]: c.slice(0, i) + (c[i] === 'A' ? 'B' : 'A') + c.slice(i + 1) };
        expect(await refus(openMessage(a, e)), `${champ} ${i}`).toMatch(/abîmé/);
      }
  });

  it('en direct, deux clés différentes : les deux appareils le disent', deuxCles);

  it.fails('témoin rouge · une clé que toutes les instances ont, sans invitation', async () => {
    const vrai = LedgerStore.prototype.getLocal;
    vi.spyOn(LedgerStore.prototype, 'getLocal').mockImplementation(function (this: LedgerStore, k) {
      return k === 'dataset_key' ? CLE : vrai.call(this, k);
    });
    await deuxCles();
  });
});
