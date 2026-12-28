// Harnais d'audit de #671 : niveaux 0 et 1, cité en entier par le registre (I8, docs/gardes.md).
// Il est ici, et non au cœur, parce que le relais y est : les trois voies se jouent ensemble. Au niveau 2,
// hors registre : `jeu-de-donnees-671-ecran-harnais.test.ts`, et `-coeur-harnais.test.ts` dans packages/core/test.
/**
 * Deux jeux de données ne se mélangent par aucune des trois voies — fichier, direct, relais —, et une
 * instance reliée par une invitation (#740) échange ensuite par les trois. Données inventées (D84).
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
import { relaySync } from '@tirelire/core';
import { dansSonJeu, membre, rejoint } from './jeuDEssai';
import { RelaisEnMemoire } from './relaisEnMemoire';

const SQL = await initSqlJs();
const RELAIS = { url: 'https://relais.exemple.invalid' };
const DEUX_JEUX = /deux jeux de données différents.*Rien n’a été écrit.*demandez une invitation.*rejoignez-le avec elle.*l’ouvre à côté/;

let relais: RelaisEnMemoire;
beforeEach(() => void (relais = new RelaisEnMemoire().brancher()));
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
/** Une instance qui a déjà échangé dans son jeu : elle a des pairs, des curseurs, une date. Tous les jeux ont ici la même clé : seule l'identité les distingue. */
async function dejaReliee(siteId: string): Promise<LedgerStore> {
  const s = dansSonJeu(await garni(siteId));
  await enDirect(s, rejoint(s, await neuf(`${siteId}-pair`)));
  s.setLocal('relay_pulled_after', '0');
  s.setLocal('relay_pushed', JSON.stringify(s.getKnowledge()));
  noterSynchronisation(s, { date: '2026-11-02', moyen: 'direct' });
  expect(s.listPeers()).toHaveLength(1);
  return s;
}

/** Deux instances du même groupe et de la même clé, chacune dans son jeu : seule l'identité du jeu les sépare. */
async function deuxJeux(): Promise<[LedgerStore, LedgerStore]> {
  const [a, b] = [await dejaReliee('a'), await dejaReliee('b')];
  membre(a, b);
  return [a, b];
}

async function refusParFichier(): Promise<void> {
  const [a, b] = await deuxJeux();
  const avant = tout(b);
  expect(() => parFichier(a, b)).toThrow(DEUX_JEUX);
  expect(tout(b)).toEqual(avant);
}

describe('[niveau 0] #671 · 6. un autre jeu est refusé sans rien écrire', () => {
  it('par fichier : le fichier et ce que l’instance retient de ses échanges sont les mêmes', refusParFichier);

  it('en direct : les deux appareils le disent, et rien ne change d’un côté ni de l’autre', async () => {
    const [a, b] = await deuxJeux();
    const avant = [tout(a), tout(b)];
    for (const r of await enDirect(a, b)) {
      expect(r.status).toBe('rejected');
      expect(String((r as PromiseRejectedResult).reason.message)).toMatch(DEUX_JEUX);
    }
    expect([tout(a), tout(b)]).toEqual(avant);
  });

  it('par le relais : le dépôt se passe et se dit, rien n’en est écrit (#673)', async () => {
    const [a, b] = [dansSonJeu(await garni('a')), await dejaReliee('b')];
    membre(a, b);
    await relaySync(a, RELAIS);
    b.upsert('categories', { id: 'a-deposer', name: 'À déposer', nature: 'expense' });
    const avant = tout(b);
    expect(await relaySync(b, RELAIS)).toMatchObject({ skipped: 2, pulledBundles: 0, applied: 0, conflicts: [], heard: [] });
    const { octets, instance } = tout(b);
    expect([octets, instance.dataset, instance.lastHlc, instance.knowledge, instance.peers]).toEqual([avant.octets, avant.instance.dataset, avant.instance.lastHlc, avant.instance.knowledge, avant.instance.peers]);
  });

  it('une instance qui n’a écrit qu’un réglage, ou dont tout a été supprimé ligne par ligne, n’est pas vierge : elle refuse', async () => {
    const [reglee, videe, a] = [await neuf('r'), await garni('v'), await garni('a')];
    reglee.setSetting('periodStartDay', 5);
    videe.remove('categories', 'cat-v');
    dansSonJeu(a);
    for (const s of [reglee, videe]) {
      membre(a, dansSonJeu(s));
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
    it(`une instance reliée prend les lignes du jeu, puis les deux échangent dans les deux sens : ${voie}`, async () => {
      const a = dansSonJeu(await garni('a'));
      const v = rejoint(a, await neuf('v'));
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
      for (const { corps } of relais.requetes) if (corps) expect(Object.keys(corps).sort()).toEqual(['envelope', 'site']);
      for (const d of relais.depots) expect(Object.keys(d.envelope).sort()).toEqual(['blob', 'format', 'iv', 'kid', 'v']);
      expect(JSON.stringify(relais.requetes)).not.toContain(jeu);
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
    for (const s of [await ouvert(etat), await ouvert(instanceApresRemplacement(etat)), rejointe]) {
      relais = new RelaisEnMemoire().brancher();
      rejoint(autre, s);
      if (s === rejointe) parFichier(autre, rejointe);
      await relaySync(s, RELAIS);
      const v = rejoint(autre, await neuf(`v-${s.siteId}`));
      await relaySync(v, RELAIS);
      expect([v.datasetId, lignes(v)]).toEqual([autre.datasetId, lignes(autre)]);
    }
  });
});
