// #913, point 4 : fermer un salon. Le même test sur le relais PHP et sur le relais Node ; PHP absent : sauté, sauf si
// `TIRELIRE_STRICT` est posé (#59). Données inventées (D84).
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
const Gio = 1024 ** 3;
const [SALON, AUTRE, NEUF] = ['salon-invente-913', 'autre-salon-invente', 'salon-neuf-invente'];
const ANNONCE = { site: 'a', envelope: { v: 1, inconnu: 'annonce', vide: {}, reel: 1.5 } };

const RELAIS = {
  PHP: (donnees) =>
    demarrerServeur('php', ['-S', '127.0.0.1:0', '-t', 'serveur', 'serveur/relais.php'], {
      cwd: ici,
      env: { ...process.env, PHP_CLI_SERVER_WORKERS: '4', TIRELIRE_RELAIS_DONNEES: donnees },
      annonce: /Development Server \(http:\/\/127\.0\.0\.1:(\d+)\) started/,
    }),
  Node: (donnees) => demarrerServeurNode('../relay/server.mjs', { cwd: ici, env: { ...process.env, PORT: '0', TIRELIRE_RELAY_DATA: donnees } }),
};

for (const [nom, lancer] of Object.entries(RELAIS))
  describe(`[niveau 4] I8 · #913 · 4. fermer un salon, relais ${nom}`, { skip: nom === 'PHP' && !phpPresent && !strict && 'php absent' }, () => {
    const cas = (titre, f) =>
      test(titre, async () => {
        const donnees = path.join(mkdtempSync(path.join(tmpdir(), 'relais-913-')), 'donnees');
        const serveur = await lancer(donnees);
        const appeler = async (methode, salon, corps) => {
          const res = await fetch(`http://127.0.0.1:${serveur.port}/r/${salon}${methode === 'GET' ? '?site=lecteur&after=0' : ''}`, { method: methode, ...(corps === undefined ? {} : { body: typeof corps === 'string' ? corps : JSON.stringify(corps) }) });
          return { statut: res.status, ...(await res.json()) };
        };
        const fichier = (n) => path.join(donnees, n);
        const fichiers = () => (existsSync(donnees) ? readdirSync(donnees).filter((n) => n.endsWith('.jsonl')).sort() : []);
        try {
          await f({
            fichier,
            fichiers,
            disque: () => Object.fromEntries(fichiers().map((n) => [n, readFileSync(fichier(n), 'utf8')])),
            deposer: (salon = SALON, corps = { site: 'b', envelope: { b: 'secret' } }) => appeler('POST', salon, corps),
            lire: (salon = SALON) => appeler('GET', salon),
            effacer: (salon = SALON) => appeler('DELETE', salon),
            fermer: (salon = SALON, corps = ANNONCE) => appeler('DELETE', salon, corps),
            remplir: (total) => {
              writeFileSync(fichier('lest-invente.depots.jsonl'), '');
              truncateSync(fichier('lest-invente.depots.jsonl'), total - fichiers().reduce((n, x) => n + statSync(fichier(x)).size, 0));
            },
          });
        } finally {
          await serveur.arreter();
          rmSync(path.dirname(donnees), { recursive: true, force: true });
        }
      });
    const refuse = async (r, salon = SALON) => {
      await r.lire(); // le passage du jour est fait
      const avant = r.disque();
      for (const geste of [r.deposer, r.effacer, r.fermer]) {
        const res = await geste(salon);
        assert.deepEqual([res.statut, res.id, res.generation], [409, undefined, undefined]);
      }
      assert.deepEqual(r.disque(), avant);
    };

    cas('tout s’efface, l’annonce reste seule à la suite des numéros ; dépôt et effacements refusés ensuite', async (r) => {
      const { generation } = await r.deposer();
      await r.deposer();
      await r.deposer(AUTRE);
      writeFileSync(r.fichier(`${SALON}.jsonl`), `${JSON.stringify({ blob: 'ancien', at: new Date().toISOString() })}\n`);
      assert.deepEqual(await r.fermer(), { statut: 200, id: 3, generation });
      const { [`${AUTRE}.depots.jsonl`]: _autre, ...reste } = r.disque();
      assert.ok(!/secret|ancien/.test(Object.values(reste).join('')));
      const lu = { statut: 200, generation, oldest: 3, latest: 3, records: [{ id: 3, envelope: ANNONCE.envelope }] };
      assert.deepEqual(await r.lire(), lu);
      await refuse(r);
      assert.deepEqual(await r.lire(), lu);
      assert.equal((await r.deposer(AUTRE)).id, 2);
    });

    cas('l’annonce expirée, il reste fermé', async (r) => {
      const { generation } = await r.deposer();
      await r.fermer();
      const f = r.fichier(`${SALON}.depots.jsonl`);
      writeFileSync(f, readFileSync(f, 'utf8').replace(/"at":"[^"]*"/, '"at":"2020-01-01T00:00:00Z"'));
      assert.deepEqual(await r.lire(), { statut: 200, generation, latest: 2, records: [] });
      assert.ok(!readFileSync(f, 'utf8').includes('annonce'));
      await refuse(r);
    });

    cas('un arrêt brutal : avant le geste, le salon est entier ; juste après, il est fermé et ne garde que l’annonce', async (r) => {
      await r.deposer();
      writeFileSync(r.fichier(`${SALON}.neuf.jsonl`), '{"generation":"x","latest":2,"ferme":true}\n{"id":2');
      assert.equal((await r.lire()).records.length, 1);
      assert.equal((await r.deposer()).id, 2);
      await r.fermer();
      writeFileSync(r.fichier(`${SALON}.jsonl`), `${JSON.stringify({ blob: 'ancien', at: new Date().toISOString() })}\n`);
      assert.equal((await r.lire()).records.length, 1);
      assert.ok(!r.fichiers().includes(`${SALON}.jsonl`));
      await refuse(r);
    });

    cas('un corps d’une autre forme : 400 ; trop gros : 413 ; rien ne s’efface ni ne se crée', async (r) => {
      assert.equal((await r.fermer(NEUF, '{}')).statut, 400);
      assert.deepEqual(r.fichiers().filter((n) => n.includes('salon')), []);
      await r.deposer();
      await r.lire();
      const avant = r.disque();
      for (const corps of ['{}', 'x', ' ', '[]', 'null', { site: 1, envelope: {} }, { site: 'a', envelope: [] }, { site: 'a' }]) assert.equal((await r.fermer(SALON, corps)).statut, 400, JSON.stringify(corps));
      assert.equal((await r.fermer(SALON, { site: 'a', envelope: { b: 'x'.repeat(20 * 1024 * 1024) } })).statut, 413);
      assert.deepEqual(r.disque(), avant);
    });

    cas('un salon où rien n’a été déposé se crée fermé, sous 1 Gio ; à 2 Gio, fermer reste possible s’il libère de la place', async (r) => {
      assert.equal((await r.fermer(NEUF)).id, 1);
      await refuse(r, NEUF);
      await r.deposer(SALON, { site: 'b', envelope: { b: 'x'.repeat(1000) } });
      await r.effacer(AUTRE);
      await r.lire(); // le passage du jour est fait : le lest ne se lit pas
      r.remplir(Gio);
      assert.equal((await r.fermer(AUTRE)).statut, 507);
      assert.equal((await r.lire(AUTRE)).latest, 0);
      r.remplir(2 * Gio);
      assert.equal((await r.fermer()).statut, 200);
    });
  });
