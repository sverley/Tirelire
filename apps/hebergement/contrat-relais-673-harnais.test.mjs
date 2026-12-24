// Harnais d'audit de #673 : niveau 1, cité en entier par le registre (I8, docs/gardes.md). Tests du codeur retenus.
// Le contrat du relais (points 1 à 7), le même test sur le relais PHP et sur le relais Node. Il est ici
// parce que cet ensemble de tests lit les deux. PHP absent : sauté, sauf si `TIRELIRE_STRICT` est posé (#59).
// Données inventées (D84).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { demarrerServeur, demarrerServeurNode } from '../../packages/gardes/serveur-d-essai.mjs';

const ici = path.dirname(new URL(import.meta.url).pathname);
const phpPresent = spawnSync('php', ['-v'], { stdio: 'ignore' }).status === 0;
const strict = Boolean(process.env.TIRELIRE_STRICT);
const JOUR = 24 * 60 * 60 * 1000;
const SALON = 'salon-invente-673_A';
const AUTRE = 'autre-salon-invente';

const RELAIS = {
  PHP: (donnees) =>
    demarrerServeur('php', ['-S', '127.0.0.1:0', '-t', 'serveur', 'serveur/relais.php'], {
      cwd: ici,
      // Plusieurs requêtes à la fois, comme sur un hébergement.
      env: { ...process.env, PHP_CLI_SERVER_WORKERS: '8', TIRELIRE_RELAIS_DONNEES: donnees },
      annonce: /Development Server \(http:\/\/127\.0\.0\.1:(\d+)\) started/,
    }),
  Node: (donnees) => demarrerServeurNode('../relay/server.mjs', { cwd: ici, env: { ...process.env, PORT: '0', TIRELIRE_RELAY_DATA: donnees } }),
};

/** Un relais lancé sur un dossier de données neuf, et ce qu'il faut pour lui parler. */
async function avecRelais(lancer, f) {
  const donnees = path.join(mkdtempSync(path.join(tmpdir(), 'relais-673-')), 'donnees');
  let serveur = await lancer(donnees);
  const adresse = (salon) => `http://127.0.0.1:${serveur.port}/r/${salon}`;
  const r = {
    donnees,
    envoyer: (corps, salon = SALON) => fetch(adresse(salon), { method: 'POST', body: typeof corps === 'string' ? corps : JSON.stringify(corps) }),
    deposer: async (site, envelope = { n: site }, salon = SALON) => {
      const res = await r.envoyer({ site, envelope }, salon);
      assert.equal(res.status, 201);
      return res.json();
    },
    lire: async (after = 0, site = 'lecteur', salon = SALON) => {
      const res = await fetch(`${adresse(salon)}?site=${encodeURIComponent(site)}&after=${after}`);
      assert.equal(res.status, 200);
      return res.json();
    },
    statut: async (salon, options) => (await fetch(adresse(salon), options)).status,
    redemarrer: async (entre = () => {}) => {
      await serveur.arreter();
      entre();
      serveur = await lancer(donnees);
    },
    fichiers: () => (existsSync(donnees) ? readdirSync(donnees).filter((n) => n !== '.htaccess').sort() : []),
    disque: () => r.fichiers().map((n) => readFileSync(path.join(donnees, n), 'utf8')).join('\n'),
    /** Vieillit de `ms` les dépôts dont l'enveloppe contient `mot`, et le dernier passage du jour. */
    vieillir: (ms, mot = '') => {
      for (const n of r.fichiers()) {
        const vieux = readFileSync(path.join(donnees, n), 'utf8').split('\n').map((l) => (n === 'relais.etat.jsonl' || l.includes(mot) ? l.replace(/"at":"([^"]+)"/, (_, at) => `"at":"${new Date(Date.parse(at) - ms).toISOString()}"`) : l));
        writeFileSync(path.join(donnees, n), vieux.join('\n'));
      }
    },
  };
  try {
    await f(r);
  } finally {
    await serveur.arreter();
    rmSync(path.dirname(donnees), { recursive: true, force: true });
  }
}
const ids = (lu) => lu.records.map((d) => d.id);
const suite = (de, a) => Array.from({ length: a - de + 1 }, (_, i) => de + i);

/** Points 4, 5 et 7a : un effacement, même complet, et un redémarrage ne font resservir aucun numéro. */
async function effacementSansReprise(r) {
  const { generation } = await r.deposer('a', { n: 'vieux-1' });
  await r.deposer('a', { n: 'vieux-2' });
  await r.deposer('a', { n: 'recent-3' });
  r.vieillir(90 * JOUR + 60_000, 'vieux');
  r.vieillir(90 * JOUR - 60_000, 'recent');
  assert.deepEqual(await r.lire(), { generation, oldest: 3, latest: 3, records: [{ id: 3, envelope: { n: 'recent-3' } }] });
  assert.ok(!r.disque().includes('vieux-') && r.disque().includes('recent-3'));
  r.vieillir(120_000);
  assert.deepEqual(await r.lire(), { generation, latest: 3, records: [] });
  assert.ok(!r.disque().includes('recent-3'));
  await r.redemarrer();
  assert.deepEqual(await r.deposer('a'), { id: 4, generation });
  assert.deepEqual(await r.lire(), { generation, oldest: 4, latest: 4, records: [{ id: 4, envelope: { n: 'a' } }] });
}

for (const [nom, lancer] of Object.entries(RELAIS))
  describe(`[niveau 1] I8 · #673 · le contrat du relais ${nom}`, { skip: nom === 'PHP' && !phpPresent && !strict && 'php absent' }, () => {
    const cas = (titre, f) => test(titre, () => avecRelais(lancer, f));

    cas('1. déposer : 201, id et génération ; tout refus laisse le salon tel quel', async (r) => {
      const { generation } = await r.deposer('a');
      assert.match(generation, /^.{16,}$/);
      assert.equal((await r.envoyer({ site: 'a', envelope: {}, inconnu: [1] })).status, 201);
      const avant = await r.lire();
      for (const corps of ['', 'pas du JSON', '[]', 'null', '3', '{"site":"a"}', '{"envelope":{}}', '{"site":1,"envelope":{}}', '{"site":"a","envelope":[]}', '{"site":"a","envelope":"x"}', '{"site":"a","envelope":null}', '{"site":"a","iv":"x","blob":"y"}'])
        assert.equal((await r.envoyer(corps)).status, 400, corps);
      for (const salon of ['court', 'x'.repeat(65), 'salon%20invente', 'salon.invente']) assert.equal(await r.statut(salon, { method: 'POST', body: '{"site":"a","envelope":{}}' }), 400, salon);
      const corps = (n) => `{"site":"a","envelope":{"b":"${'x'.repeat(n - 32)}"}}`;
      assert.equal(corps(100).length, 100);
      assert.equal((await r.envoyer(corps(20 * 1024 * 1024 + 1))).status, 413);
      assert.deepEqual(await r.lire(), avant);
      assert.equal((await r.envoyer(corps(20 * 1024 * 1024))).status, 201);
      assert.equal((await r.lire(2)).records[0].envelope.b.length, 20 * 1024 * 1024 - 32);
    });

    cas('1. ce qui n’a pas pu être rangé rend une erreur, jamais un id', async (r) => {
      await r.deposer('a');
      const avant = await r.lire();
      const fichier = path.join(r.donnees, `${SALON}.depots.jsonl`);
      // Un dossier à la place du fichier : l'écriture échoue, même pour qui a tous les droits.
      const contenu = readFileSync(fichier);
      rmSync(fichier);
      mkdirSync(fichier);
      const res = await r.envoyer({ site: 'a', envelope: {} });
      assert.equal(res.status, 500);
      assert.equal((await res.json()).id, undefined);
      rmSync(fichier, { recursive: true });
      writeFileSync(fichier, contenu);
      assert.deepEqual(await r.lire(), avant);
    });

    cas('2. lire : ceux des autres au-delà de `after`, dans l’ordre ; un salon neuf ne se crée pas', async (r) => {
      assert.deepEqual(await r.lire(), { latest: 0, records: [] });
      assert.deepEqual(r.fichiers(), []);
      const { generation } = await r.deposer('a', { n: 1 });
      await r.deposer('b', { n: 2 });
      await r.deposer('a', { n: 3 });
      const neuf = r.fichiers();
      assert.deepEqual(await r.lire(0, 'x', AUTRE), { latest: 0, records: [] });
      assert.deepEqual(r.fichiers(), neuf);
      assert.deepEqual(await r.lire(0, 'b'), { generation, oldest: 1, latest: 3, records: [{ id: 1, envelope: { n: 1 } }, { id: 3, envelope: { n: 3 } }] });
      assert.deepEqual(await r.lire(1, 'b'), { generation, oldest: 1, latest: 3, records: [{ id: 3, envelope: { n: 3 } }] });
      assert.deepEqual(await r.lire(3), { generation, oldest: 1, latest: 3, records: [] });
    });

    cas('3. l’enveloppe est rendue telle quelle', async (r) => {
      const envelope = { format: 'futur', v: 99, vide: {}, liste: [], dedans: [{}, [], null, true, 1.5, -0.1, 9007199254740991, 1e21], '': 'clé vide', 7: 'x', texte: 'é "guillemets" \\ / \u2028 \n\t 🐖 ,"envelope":{', 'a\tb': { c: { d: {} } } };
      await r.deposer('a","envelope":{"n', envelope);
      assert.deepEqual((await r.lire()).records[0].envelope, envelope);
      assert.equal((await r.lire(0, 'a","envelope":{"n')).records.length, 0);
    });

    cas('4. cinquante dépôts envoyés ensemble : cinquante numéros qui se suivent, tous reçus une fois', async (r) => {
      let fini = false;
      const recus = [];
      const lecteur = (async () => {
        for (let after = 0, encore = true; encore; ) {
          encore = !fini;
          const lu = await r.lire(after);
          recus.push(...ids(lu));
          after = lu.latest;
        }
      })();
      const donnes = await Promise.all(suite(1, 50).map((n) => r.deposer(`site-${n}`)));
      fini = true;
      await lecteur;
      assert.deepEqual(donnes.map((d) => d.id).sort((a, b) => a - b), suite(1, 50));
      assert.equal(new Set(donnes.map((d) => d.generation)).size, 1);
      assert.deepEqual(recus, suite(1, 50));
    });

    cas('4, 5 et 7a. après un effacement, même complet, et un redémarrage, les numéros et la génération continuent', effacementSansReprise);

    cas('5. un salon vidé prend une autre génération', async (r) => {
      const { generation } = await r.deposer('a');
      await r.redemarrer(() => rmSync(r.donnees, { recursive: true }));
      assert.deepEqual(await r.lire(), { latest: 0, records: [] });
      const apres = await r.deposer('a');
      assert.equal(apres.id, 1);
      assert.notEqual(apres.generation, generation);
    });

    cas('6. un arrêt brutal pendant un dépôt ou un effacement ne perd ni ne répète rien', async (r) => {
      const coupe = (id) => appendFileSync(path.join(r.donnees, `${SALON}.depots.jsonl`), `{"id":${id},"at":"2027-01-01T00:00:00Z","site":"a","envelope":{"n":"cou`);
      const { generation } = await r.deposer('a', { n: 'vieux' });
      await r.deposer('a', { n: 'deux' });
      await r.redemarrer(() => {
        // Un dépôt et une réécriture coupés en route.
        coupe(3);
        writeFileSync(path.join(r.donnees, `${SALON}.neuf.jsonl`), '{"generation":"autre","latest":1}\n{"id":1');
        r.vieillir(91 * JOUR, 'vieux');
      });
      assert.deepEqual(await r.lire(), { generation, oldest: 2, latest: 2, records: [{ id: 2, envelope: { n: 'deux' } }] });
      assert.deepEqual(await r.deposer('a', { n: 'trois' }), { id: 3, generation });
      assert.deepEqual(ids(await r.lire()), [2, 3]);
      assert.ok(!r.disque().includes('vieux') && !r.disque().includes('cou'));
      // Sans rien à effacer, le dépôt suivant prend la place du dépôt coupé.
      await r.redemarrer(() => coupe(4));
      assert.deepEqual(ids(await r.lire()), [2, 3]);
      assert.deepEqual(await r.deposer('a', { n: 'quatre' }), { id: 4, generation });
      assert.deepEqual((await r.lire(3)).records, [{ id: 4, envelope: { n: 'quatre' } }]);
    });

    cas('6. tué pendant cinquante dépôts : tout numéro rendu se relit, et le suivant n’a jamais servi', async (r) => {
      const rendus = [];
      const envois = suite(1, 50).map((n) => r.deposer(`s${n}`, { n }).then((d) => rendus.push([d.id, n]), () => {}));
      await Promise.race(envois);
      await r.redemarrer();
      await Promise.all(envois);
      const lus = new Map((await r.lire()).records.map((d) => [d.id, d.envelope.n]));
      for (const [id, n] of rendus) assert.equal(lus.get(id), n);
      assert.ok((await r.deposer('a')).id > Math.max(...rendus.map(([id]) => id)));
    });

    cas('7b et 7c. un salon que plus personne n’ouvre s’efface à une requête sur un autre, dépôts d’avant compris', async (r) => {
      await r.deposer('a', { n: 'oublie' });
      const dAvant = (n, at) => `${JSON.stringify({ id: n, site: 'x', upTo: 1, iv: 'i', blob: `ancien-${n}`, at })}\n`;
      const [vieux, recent] = [91, 89].map((j) => new Date(Date.now() - j * JOUR).toISOString());
      writeFileSync(path.join(r.donnees, 'salon-d-avant.jsonl'), dAvant(1, vieux) + dAvant(2, recent));
      writeFileSync(path.join(r.donnees, 'salon-tres-vieux.jsonl'), dAvant(3, vieux));
      r.vieillir(91 * JOUR, 'oublie');
      await r.lire(0, 'x', AUTRE);
      assert.ok(!/oublie|ancien-1|ancien-3/.test(r.disque()));
      assert.ok(r.disque().includes('ancien-2'));
      assert.ok(!r.fichiers().includes('salon-tres-vieux.jsonl'));
      // Sur son propre salon : à la requête suivante, même si le passage du jour est fait.
      writeFileSync(path.join(r.donnees, `${SALON}.jsonl`), dAvant(4, vieux));
      assert.deepEqual((await r.lire()).latest, 1);
      assert.ok(!r.disque().includes('ancien-4'));
    });

    cas('7d. tout ce que range le relais échappe au dépôt du site et au web', async (r) => {
      await r.deposer('a');
      await r.lire();
      const exclus = /EXCLUSIONS='--exclude-glob donnees\/\*\.jsonl /.test(readFileSync(path.join(ici, 'deposer.sh'), 'utf8'));
      assert.ok(exclus && r.fichiers().length > 0);
      for (const f of r.fichiers()) assert.match(f, /^[^.].*\.jsonl$/);
    });
  });

describe('[niveau 1] I8 · #673 · témoin rouge du contrat', () => {
  // Faute de `test.fails` dans `node:test`, l'échec attendu tient dans `assert.rejects` (docs/gardes.md, #66).
  test('témoin rouge · un relais qui oublie son compteur en effaçant', async () => {
    const dossier = mkdtempSync(path.join(tmpdir(), 'relais-673-temoin-'));
    try {
      const vrai = readFileSync(path.join(ici, '../relay/server.mjs'), 'utf8');
      const casse = vrai.replace('enSalon(tete.generation, latest,', 'enSalon(tete.generation, 0,');
      assert.notEqual(casse, vrai);
      const script = path.join(dossier, 'server.mjs');
      writeFileSync(script, casse);
      const lancer = (donnees) => demarrerServeurNode(script, { cwd: ici, env: { ...process.env, PORT: '0', TIRELIRE_RELAY_DATA: donnees } });
      await assert.rejects(() => avecRelais(lancer, effacementSansReprise), (e) => e.code === 'ERR_ASSERTION' && e.actual?.id === 1 && e.expected?.id === 4);
    } finally {
      rmSync(dossier, { recursive: true, force: true });
    }
  });
});
