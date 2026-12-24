// Le relais PHP répond comme le relais Node (`apps/relay/server.test.mjs`).
// Sauté si `php` n'est pas installé, sauf si `TIRELIRE_STRICT` est posé, comme en CI : il échoue alors (#59).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { demarrerServeur } from '../../packages/gardes/serveur-d-essai.mjs';

const phpPresent = spawnSync('php', ['-v'], { stdio: 'ignore' }).status === 0;

const strict = Boolean(process.env.TIRELIRE_STRICT);

// Même besoin que le relais Node, donc même niveau (D83) : I8, nommé au registre, niveau 1.
describe('[niveau 1] I8 · harnais du registre : le relais PHP ne rend à un appareil que ce que les autres ont déposé', () => {
  test('relais PHP : push puis pull filtré par appareil', { skip: !phpPresent && !strict && 'php absent' }, async () => {
    assert.ok(phpPresent, 'php absent, alors que TIRELIRE_STRICT le rend obligatoire');
    const dir = mkdtempSync(path.join(tmpdir(), 'relais-php-'));
    // Le serveur intégré de PHP joue le rôle d'Apache : relais.php lit le salon dans le chemin.
    // Au port 0, il prend un port libre et le dit en démarrant.
    const serveur = await demarrerServeur('php', ['-S', '127.0.0.1:0', '-t', 'serveur', 'serveur/relais.php'], {
      cwd: path.dirname(new URL(import.meta.url).pathname),
      env: { ...process.env, TIRELIRE_RELAIS_DONNEES: path.join(dir, 'donnees') },
      annonce: /Development Server \(http:\/\/127\.0\.0\.1:(\d+)\) started/,
    });
    try {
      const racine = `http://127.0.0.1:${serveur.port}`;
      const base = `${racine}/r/salon-de-test-1234`;
      const post = async (site) =>
        (await fetch(base, { method: 'POST', body: JSON.stringify({ site, upTo: 3, iv: 'aa', blob: 'bb' }) })).json();
      assert.equal((await post('A')).id, 1);
      assert.equal((await post('B')).id, 2);
      const forA = await (await fetch(`${base}?site=A&after=0`)).json();
      assert.deepEqual(forA.records.map((r) => r.site), ['B']);
      assert.equal(forA.records[0].blob, 'bb');
      const forB = await (await fetch(`${base}?site=B&after=1`)).json();
      assert.equal(forB.records.length, 0);
      const bad = await fetch(`${racine}/r/x`);
      assert.equal(bad.status, 400);
      const invalide = await fetch(base, { method: 'POST', body: '{"site":"A"}' });
      assert.equal(invalide.status, 400);
    } finally {
      await serveur.arreter();
    }
  });
});
