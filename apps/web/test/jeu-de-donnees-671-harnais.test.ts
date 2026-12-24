// Harnais d'audit de #671 : niveaux 0 et 1, cité en entier par le registre (I8, docs/gardes.md).
// Il est ici, et non au cœur, parce que le relais y est : les trois voies se jouent ensemble. Au niveau 2,
// hors registre : `jeu-de-donnees-671-ecran-harnais.test.ts`, et `-coeur-harnais.test.ts` dans packages/core/test.
/**
 * Deux jeux de données ne se mélangent par aucune des trois voies — fichier, direct, relais —, et une
 * instance vierge prend l'identité du jeu qu'elle rejoint (D100, points 5 à 10). Données inventées (D84).
 */
import initSqlJs from 'sql.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  exportBundle,
  importBundle,
  instanceApresRemplacement,
  LedgerStore,
  memoryTransportPair,
  noterSynchronisation,
  runSync,
  type InstanceState,
  type StateBundle,
} from '@tirelire/core';
import { relaySync } from '../src/lib/relay';

const SQL = await initSqlJs();
const RELAIS = { url: 'https://relais.exemple.invalid', room: 'salon', passphrase: 'phrase inventée' };
const DEUX_JEUX = /deux jeux de données différents.*Rien n’a été écrit.*enregistrez une copie.*Tout effacer.*recommencez/;

let depots: Array<{ id: number; site: string; iv: string; blob: string }> = [];
/** Un relais en mémoire, à la place du réseau. */
beforeEach(() => {
  depots = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') return new Response(JSON.stringify({ id: depots.push({ ...JSON.parse(String(init.body)), id: depots.length + 1 }) }));
    const q = new URL(url).searchParams;
    return new Response(JSON.stringify({ records: depots.filter((d) => d.site !== q.get('site') && d.id > Number(q.get('after'))) }));
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const neuf = (siteId: string) => LedgerStore.create({ sqlJs: SQL, siteId });
const garni = async (siteId: string) => {
  const s = await neuf(siteId);
  s.upsert('categories', { id: `cat-${siteId}`, name: siteId, nature: 'expense' });
  return s;
};
const lignes = (s: LedgerStore) => s.rowsNewerThan({}).sort((x, y) => (x.t + x.id < y.t + y.id ? -1 : 1));
/** Le fichier, octet pour octet, et tout ce que l'instance garde à côté. */
const tout = (s: LedgerStore) => ({ octets: Buffer.from(s.export()).toString('base64'), instance: s.instanceState() });
const parFichier = (de: LedgerStore, vers: LedgerStore) => importBundle(vers, JSON.parse(JSON.stringify(exportBundle(de))) as StateBundle);
function enDirect(a: LedgerStore, b: LedgerStore) {
  const [x, y] = memoryTransportPair();
  return Promise.allSettled([runSync(a, x), runSync(b, y)]);
}
/** Une instance qui a déjà échangé dans son jeu : elle a des pairs, des curseurs, une date. */
async function dejaReliee(siteId: string): Promise<LedgerStore> {
  const s = await garni(siteId);
  await enDirect(s, await neuf(`${siteId}-pair`));
  s.setLocal('relay_pulled_after', '0');
  s.setLocal('relay_pushed', JSON.stringify(s.getKnowledge()));
  noterSynchronisation(s, { date: '2026-11-02', moyen: 'direct' });
  expect(s.listPeers()).toHaveLength(1);
  return s;
}

async function refusParFichier(): Promise<void> {
  const [a, b] = [await dejaReliee('a'), await dejaReliee('b')];
  const avant = tout(b);
  expect(() => parFichier(a, b)).toThrow(DEUX_JEUX);
  expect(tout(b)).toEqual(avant);
}

describe('[niveau 0] #671 · 6. un autre jeu est refusé sans rien écrire', () => {
  it('par fichier : le fichier et ce que l’instance retient de ses échanges sont les mêmes', refusParFichier);

  it('en direct : les deux appareils le disent, et rien ne change d’un côté ni de l’autre', async () => {
    const [a, b] = [await dejaReliee('a'), await dejaReliee('b')];
    const avant = [tout(a), tout(b)];
    for (const r of await enDirect(a, b)) {
      expect(r.status).toBe('rejected');
      expect(String((r as PromiseRejectedResult).reason.message)).toMatch(DEUX_JEUX);
    }
    expect([tout(a), tout(b)]).toEqual(avant);
  });

  it('par le relais : rien n’est écrit, rien n’est déposé, et le message propose aussi un autre salon', async () => {
    const [a, b] = [await garni('a'), await dejaReliee('b')];
    await relaySync(a, RELAIS);
    b.upsert('categories', { id: 'a-deposer', name: 'À déposer', nature: 'expense' });
    const avant = tout(b);
    const erreur = await relaySync(b, RELAIS).then(() => '', (e: Error) => e.message);
    expect(erreur).toMatch(DEUX_JEUX);
    expect(erreur).toContain('un autre salon');
    expect(tout(b)).toEqual(avant);
    expect(depots).toHaveLength(1);
  });

  it('une instance qui n’a écrit qu’un réglage, ou dont tout a été supprimé ligne par ligne, n’est pas vierge : elle refuse', async () => {
    const [reglee, videe, a] = [await neuf('r'), await garni('v'), await garni('a')];
    reglee.setSetting('periodStartDay', 5);
    videe.remove('categories', 'cat-v');
    for (const s of [reglee, videe]) {
      const avant = tout(s);
      expect(() => parFichier(a, s)).toThrow(DEUX_JEUX);
      expect(tout(s)).toEqual(avant);
    }
  });

  it.fails('témoin rouge · un paquet reçu sans regarder de quel jeu il vient', async () => {
    const vrai = LedgerStore.prototype.receive;
    vi.spyOn(LedgerStore.prototype, 'receive').mockImplementation(function (this: LedgerStore, rows, { dataset: _, ...opts }) {
      return vrai.call(this, rows, opts);
    });
    await refusParFichier();
  });
});

describe('[niveau 1] #671 · 5, 7, 8 et 10. rejoindre un jeu, et continuer d’échanger', () => {
  for (const voie of ['fichier', 'direct, elle propose', 'direct, elle répond', 'relais'] as const)
    it(`une instance vierge prend l’identité du jeu avec ses lignes, puis les deux échangent dans les deux sens : ${voie}`, async () => {
      const [a, v] = [await garni('a'), await neuf('v')];
      const jeu = a.datasetId;
      const echanger = async (premier: boolean) => {
        if (voie === 'fichier') {
          parFichier(a, v);
          if (!premier) parFichier(v, a);
        } else if (voie === 'relais') for (const s of [a, v, a]) await relaySync(s, RELAIS);
        else expect((await (voie === 'direct, elle propose' ? enDirect(v, a) : enDirect(a, v))).map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
      };
      await echanger(true);
      expect([a.datasetId, v.datasetId]).toEqual([jeu, jeu]);
      expect(lignes(v)).toEqual(lignes(a));
      v.upsert('categories', { id: 'de-v', name: 'V', nature: 'expense' });
      a.upsert('categories', { id: 'de-a', name: 'A', nature: 'expense' });
      await echanger(false);
      expect(lignes(v)).toEqual(lignes(a));
      expect(lignes(a).filter((r) => r.t === 'categories')).toHaveLength(3);
      // L'identité ne paraît jamais en clair au relais (I7).
      for (const d of depots) expect(Object.keys(d).sort()).toEqual(['blob', 'id', 'iv', 'site']);
      expect(JSON.stringify(depots)).not.toContain(jeu);
    });

  it('deux instances vierges en direct gardent toutes deux la plus petite identité, puis échangent', async () => {
    for (let i = 0; i < 6; i++) {
      const [a, b] = [await neuf('a'), await neuf('b')];
      const min = [a.datasetId, b.datasetId].sort()[0];
      await enDirect(a, b);
      expect([a.datasetId, b.datasetId, a.isBlank(), b.isBlank()]).toEqual([min, min, true, true]);
      a.upsert('categories', { id: 'de-a', name: 'A', nature: 'expense' });
      b.upsert('categories', { id: 'de-b', name: 'B', nature: 'expense' });
      await enDirect(a, b);
      expect(lignes(a)).toEqual(lignes(b));
      expect(lignes(a).filter((r) => r.t === 'categories')).toHaveLength(2);
    }
  });

  it('un jeu remplacé ou rejoint : le premier dépôt dans un salon neuf porte toutes ses lignes', async () => {
    const ancienne = await dejaReliee('a');
    // L'instance prétend avoir déjà déposé tout ce que porte l'autre jeu.
    const autre = await garni('autre');
    ancienne.setLocal('relay_pushed', JSON.stringify({ ...ancienne.getKnowledge(), ...autre.getKnowledge() }));
    ancienne.setLocal('relay_pulled_after', '7');
    const etat = ancienne.instanceState();
    const ouvert = (instance: InstanceState) => LedgerStore.create({ sqlJs: SQL, bytes: autre.export(), verifier: true, instance });
    const rejointe = await neuf('n');
    rejointe.setLocal('relay_pushed', JSON.stringify(autre.getKnowledge()));
    rejointe.setLocal('relay_pulled_after', '7');
    parFichier(autre, rejointe);
    for (const s of [await ouvert(etat), await ouvert(instanceApresRemplacement(etat)), rejointe]) {
      depots = [];
      await relaySync(s, RELAIS);
      const v = await neuf('v');
      await relaySync(v, RELAIS);
      expect([v.datasetId, lignes(v)]).toEqual([autre.datasetId, lignes(autre)]);
    }
  });
});
