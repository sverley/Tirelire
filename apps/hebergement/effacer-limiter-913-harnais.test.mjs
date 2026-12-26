// Harnais d'audit de #913 : niveau 1, cité en entier par le registre (I8, docs/gardes.md). Tests du codeur retenus.
// #913 : effacer à la demande, fermer un salon, et borner la place prise. Le même test sur le relais PHP et sur le relais Node ;
// PHP absent : sauté, sauf si `TIRELIRE_STRICT` est posé (#59). Données inventées (D84).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { demarrerServeur, demarrerServeurNode } from '../../packages/gardes/serveur-d-essai.mjs';

const ici = path.dirname(new URL(import.meta.url).pathname);
const phpPresent = spawnSync('php', ['-v'], { stdio: 'ignore' }).status === 0;
const strict = Boolean(process.env.TIRELIRE_STRICT);
const Mio = 1024 * 1024;
const Gio = 1024 * Mio;
const [SALON, AUTRE, NEUF] = ['salon-invente-913', 'autre-salon-invente', 'salon-neuf-invente'];
const ANNONCE = { site: 'a', envelope: { v: 1, inconnu: 'annonce', vide: {}, reel: 1.5 } };
const fichier = (r, nom) => path.join(r.donnees, nom);

const RELAIS = {
  PHP: (donnees) =>
    demarrerServeur('php', ['-S', '127.0.0.1:0', '-t', 'serveur', 'serveur/relais.php'], {
      cwd: ici,
      env: { ...process.env, PHP_CLI_SERVER_WORKERS: '4', TIRELIRE_RELAIS_DONNEES: donnees },
      annonce: /Development Server \(http:\/\/127\.0\.0\.1:(\d+)\) started/,
    }),
  Node: (donnees) => demarrerServeurNode('../relay/server.mjs', { cwd: ici, env: { ...process.env, PORT: '0', TIRELIRE_RELAY_DATA: donnees } }),
};

async function avecRelais(lancer, f) {
  const donnees = path.join(mkdtempSync(path.join(tmpdir(), 'relais-913-')), 'donnees');
  const serveur = await lancer(donnees);
  const adresse = (salon) => `http://127.0.0.1:${serveur.port}/r/${salon}`;
  const rendu = async (res) => ({ statut: res.status, ...(await res.json()) });
  const fichiers = () => (existsSync(donnees) ? readdirSync(donnees).filter((n) => n.endsWith('.jsonl')).sort() : []);
  try {
    await f({
      donnees,
      adresse,
      fichiers,
      rangement: () => Object.fromEntries(fichiers().map((n) => [n, readFileSync(path.join(donnees, n), 'utf8')])),
      disque: () => fichiers().map((n) => readFileSync(path.join(donnees, n), 'utf8')).join('\n'),
      /** Dépose une enveloppe ; `octets` : la taille de ce qu'elle porte. */
      deposer: async (salon = SALON, octets = 1, site = 'a') => rendu(await fetch(adresse(salon), { method: 'POST', body: JSON.stringify({ site, envelope: { b: 'x'.repeat(octets) } }) })),
      lire: async (salon = SALON, after = 0) => rendu(await fetch(`${adresse(salon)}?site=lecteur&after=${after}`)),
      effacer: async (salon = SALON) => rendu(await fetch(adresse(salon), { method: 'DELETE' })),
      fermer: async (salon = SALON, corps = ANNONCE) => rendu(await fetch(adresse(salon), { method: 'DELETE', body: typeof corps === 'string' ? corps : JSON.stringify(corps) })),
      /** Porte ce que range le relais à `total` octets, par un salon inventé, sans occuper le disque. */
      remplir: (total) => {
        const lest = path.join(donnees, 'lest-invente.depots.jsonl');
        writeFileSync(lest, '');
        truncateSync(lest, total - fichiers().reduce((n, f) => n + statSync(path.join(donnees, f)).size, 0));
      },
    });
  } finally {
    await serveur.arreter();
    rmSync(path.dirname(donnees), { recursive: true, force: true });
  }
}

/** 1. Un salon effacé ne laisse rien de ses dépôts, d'avant ce contrat compris, et continue ses numéros. */
async function effacerToutLeSalon(r) {
  const { generation } = await r.deposer(SALON, 5, 'a');
  await r.deposer(SALON, 5, 'b');
  await r.deposer(AUTRE, 7);
  writeFileSync(path.join(r.donnees, `${SALON}.jsonl`), `${JSON.stringify({ id: 1, site: 'x', blob: 'ancien', at: new Date().toISOString() })}\n`);
  writeFileSync(path.join(r.donnees, `${SALON}.neuf.jsonl`), 'coupe');
  assert.deepEqual(await r.effacer(), { statut: 200, generation, latest: 2 });
  assert.ok(!/ancien|coupe|"x{5}"/.test(r.disque()), 'plus rien du salon sur le disque');
  assert.ok(r.disque().includes('x'.repeat(7)));
  assert.deepEqual(await r.lire(), { statut: 200, generation, latest: 2, records: [] });
  assert.deepEqual(await r.effacer(), { statut: 200, generation, latest: 2 });
  assert.deepEqual(await r.deposer(), { statut: 201, id: 3, generation });
  assert.equal((await r.lire()).oldest, 3);
  assert.equal((await r.lire(AUTRE)).records.length, 1);
}

for (const [nom, lancer] of Object.entries(RELAIS))
  describe(`[niveau 1] I8 · #913 · le relais ${nom}`, { skip: nom === 'PHP' && !phpPresent && !strict && 'php absent' }, () => {
    const cas = (titre, f) => test(titre, () => avecRelais(lancer, f));

    cas('1. effacer : plus rien sur le disque, la génération et le compteur continuent, les autres salons restent', effacerToutLeSalon);

    cas('1. un salon où rien n’a été déposé : `latest: 0`, et rien ne se crée ; un compteur perdu s’efface aussi', async (r) => {
      assert.deepEqual(await r.effacer(), { statut: 200, latest: 0 });
      assert.deepEqual(r.fichiers(), []);
      await r.deposer();
      await r.lire();
      const avant = r.fichiers();
      assert.deepEqual(await r.effacer(AUTRE), { statut: 200, latest: 0 });
      assert.deepEqual(r.fichiers(), avant);
      writeFileSync(path.join(r.donnees, `${SALON}.depots.jsonl`), 'illisible\n{"id":1,"envelope":{"n":"reste"}}\n');
      writeFileSync(path.join(r.donnees, `${AUTRE}.jsonl`), `{"blob":"ancien","at":"${new Date().toISOString()}"}\n`);
      assert.deepEqual([await r.effacer(), await r.effacer(AUTRE)], [{ statut: 200, latest: 0 }, { statut: 200, latest: 0 }]);
      assert.deepEqual(r.fichiers(), ['relais.etat.jsonl']);
      assert.equal((await r.effacer('court')).statut, 400);
    });

    cas('1. une page d’une autre adresse peut le demander', async (r) => {
      const options = await fetch(r.adresse(SALON), { method: 'OPTIONS', headers: { origin: 'https://page.exemple.invalid', 'access-control-request-method': 'DELETE' } });
      assert.equal(options.status, 204);
      const efface = await fetch(r.adresse(SALON), { method: 'DELETE' });
      for (const res of [options, efface]) {
        assert.match(res.headers.get('access-control-allow-methods'), /\bDELETE\b/);
        assert.equal(res.headers.get('access-control-allow-origin'), '*');
      }
    });

    cas('6. un salon s’arrête à 100 Mio, sans rien changer ; lire et effacer restent, et la place se libère aussitôt', async (r) => {
      for (let i = 0; i < 5; i++) assert.equal((await r.deposer(SALON, 19 * Mio)).statut, 201);
      const fichier = path.join(r.donnees, `${SALON}.depots.jsonl`);
      const avant = statSync(fichier);
      const refus = await r.deposer(SALON, 19 * Mio);
      assert.equal(refus.statut, 507);
      assert.equal(refus.id, undefined);
      assert.deepEqual([statSync(fichier).size, statSync(fichier).mtimeMs], [avant.size, avant.mtimeMs]);
      assert.equal((await r.lire(SALON, 5)).latest, 5);
      assert.equal((await r.deposer(AUTRE, 19 * Mio)).statut, 201);
      // Au plus juste : ce qui tient encore passe, un octet de plus non.
      const reste = 100 * Mio - avant.size;
      const ligne = (await r.deposer(SALON, 1), statSync(fichier).size - avant.size - 1);
      const place = reste - (ligne + 1) - ligne;
      assert.equal((await r.deposer(SALON, place + 1)).statut, 507);
      assert.equal((await r.deposer(SALON, place)).id, 7);
      assert.equal(statSync(fichier).size, 100 * Mio);
      assert.equal((await r.effacer()).latest, 7);
      assert.equal((await r.deposer(SALON, 19 * Mio)).id, 8);
    });

    cas('6. au-delà de 1 Gio, plus de salon neuf ; à 2 Gio, plus aucun dépôt ; lire et effacer restent', async (r) => {
      const { generation } = await r.deposer(SALON, 1000);
      await r.lire(); // le passage du jour est fait : le lest ne se lit pas
      r.remplir(Gio);
      const avant = r.fichiers();
      assert.equal((await r.deposer(NEUF)).statut, 507);
      assert.deepEqual(r.fichiers(), avant);
      assert.deepEqual([(await r.lire(NEUF)).latest, (await r.effacer(NEUF)).latest], [0, 0]);
      assert.equal((await r.deposer()).id, 2);
      r.remplir(Gio - 1000);
      assert.equal((await r.deposer(NEUF)).statut, 201);
      r.remplir(2 * Gio);
      assert.equal((await r.deposer()).statut, 507);
      assert.equal((await r.lire()).records.length, 2);
      assert.deepEqual(await r.effacer(), { statut: 200, generation, latest: 2 });
      assert.equal((await r.deposer()).id, 3);
    });

    /** Dépôt, effacement et fermeture : refusés, sans rien changer. */
    const refuse = async (r, salon = SALON) => {
      await r.lire(); // le passage du jour est fait
      const avant = r.rangement();
      for (const geste of [r.deposer, r.effacer, r.fermer]) {
        const res = await geste(salon);
        assert.deepEqual([res.statut, res.id, res.generation], [409, undefined, undefined]);
      }
      assert.deepEqual(r.rangement(), avant);
    };

    cas('4. tout s’efface, l’annonce reste seule à la suite des numéros ; dépôt et effacements refusés ensuite', async (r) => {
      const { generation } = await r.deposer(SALON, 5);
      await r.deposer(SALON, 5);
      await r.deposer(AUTRE);
      writeFileSync(fichier(r, `${SALON}.jsonl`), `${JSON.stringify({ blob: 'ancien', at: new Date().toISOString() })}\n`);
      assert.deepEqual(await r.fermer(), { statut: 200, id: 3, generation });
      const { [`${AUTRE}.depots.jsonl`]: _autre, ...reste } = r.rangement();
      assert.ok(!/x{5}|ancien/.test(Object.values(reste).join('')));
      const lu = { statut: 200, generation, oldest: 3, latest: 3, records: [{ id: 3, envelope: ANNONCE.envelope }] };
      assert.deepEqual(await r.lire(), lu);
      await refuse(r);
      assert.deepEqual(await r.lire(), lu);
      assert.equal((await r.deposer(AUTRE)).id, 2);
    });

    cas('4. l’annonce expirée, il reste fermé', async (r) => {
      const { generation } = await r.deposer();
      await r.fermer();
      const f = fichier(r, `${SALON}.depots.jsonl`);
      writeFileSync(f, readFileSync(f, 'utf8').replace(/"at":"[^"]*"/, '"at":"2020-01-01T00:00:00Z"'));
      assert.deepEqual(await r.lire(), { statut: 200, generation, latest: 2, records: [] });
      assert.ok(!readFileSync(f, 'utf8').includes('annonce'));
      await refuse(r);
    });

    cas('4. un arrêt brutal : avant le geste, le salon est entier ; juste après, il est fermé et ne garde que l’annonce', async (r) => {
      await r.deposer();
      writeFileSync(fichier(r, `${SALON}.neuf.jsonl`), '{"generation":"x","latest":2,"ferme":true}\n{"id":2');
      assert.equal((await r.lire()).records.length, 1);
      assert.equal((await r.deposer()).id, 2);
      await r.fermer();
      writeFileSync(fichier(r, `${SALON}.jsonl`), `${JSON.stringify({ blob: 'ancien', at: new Date().toISOString() })}\n`);
      assert.equal((await r.lire()).records.length, 1);
      assert.ok(!r.fichiers().includes(`${SALON}.jsonl`));
      await refuse(r);
    });

    cas('4. un corps d’une autre forme : 400 ; trop gros : 413 ; rien ne s’efface ni ne se crée', async (r) => {
      assert.equal((await r.fermer(NEUF, '{}')).statut, 400);
      assert.deepEqual(r.fichiers().filter((n) => n.includes('salon')), []);
      await r.deposer();
      await r.lire();
      const avant = r.rangement();
      for (const corps of ['{}', 'x', ' ', '[]', 'null', { site: 1, envelope: {} }, { site: 'a', envelope: [] }, { site: 'a' }]) assert.equal((await r.fermer(SALON, corps)).statut, 400, JSON.stringify(corps));
      assert.equal((await r.fermer(SALON, { site: 'a', envelope: { b: 'x'.repeat(20 * 1024 * 1024) } })).statut, 413);
      assert.deepEqual(r.rangement(), avant);
    });

    cas('4. un salon où rien n’a été déposé se crée fermé, sous 1 Gio ; à 2 Gio, fermer reste possible s’il libère de la place', async (r) => {
      assert.equal((await r.fermer(NEUF)).id, 1);
      await refuse(r, NEUF);
      await r.deposer(SALON, 1000);
      await r.effacer(AUTRE);
      await r.lire(); // le passage du jour est fait : le lest ne se lit pas
      r.remplir(Gio);
      assert.equal((await r.fermer(AUTRE)).statut, 507);
      assert.equal((await r.lire(AUTRE)).latest, 0);
      r.remplir(2 * Gio);
      assert.equal((await r.fermer()).statut, 200);
    });
  });

describe('[niveau 1] I8 · #913 · témoin rouge du contrat', () => {
  // Faute de `test.fails` dans `node:test`, l'échec attendu tient dans `assert.rejects` (docs/gardes.md, #66).
  test('témoin rouge · un relais qui dit avoir effacé, et garde les dépôts d’avant ce contrat', async () => {
    const dossier = mkdtempSync(path.join(tmpdir(), 'relais-913-temoin-'));
    try {
      const vrai = readFileSync(path.join(ici, '../relay/server.mjs'), 'utf8');
      const casse = vrai.replace("  await rm(fichier(salon, ''), { force: true });\n  if (!s) {", '  if (!s) {');
      assert.notEqual(casse, vrai);
      const script = path.join(dossier, 'server.mjs');
      writeFileSync(script, casse);
      const lancer = (donnees) => demarrerServeurNode(script, { cwd: ici, env: { ...process.env, PORT: '0', TIRELIRE_RELAY_DATA: donnees } });
      await assert.rejects(() => avecRelais(lancer, effacerToutLeSalon), (e) => e.code === 'ERR_ASSERTION' && /plus rien du salon/.test(e.message));
    } finally {
      rmSync(dossier, { recursive: true, force: true });
    }
  });
});
