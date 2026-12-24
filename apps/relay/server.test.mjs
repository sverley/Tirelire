import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { demarrerServeurNode } from '../../packages/gardes/serveur-d-essai.mjs';

/**
 * Ce que le relais doit faire : accepter les dépôts, puis ne rendre à un appareil que ce que les
 * autres ont déposé, et refuser un salon invalide. Écrit à part pour être rejoué tel quel sur un
 * relais volontairement cassé : c'est le témoin rouge du harnais I8 (docs/gardes.md), plus bas.
 */
async function dépôtPuisRetraitFiltré(racine) {
  const base = `${racine}/r/salon-de-test-1234`;
  const post = async (site) =>
    (await fetch(base, { method: 'POST', body: JSON.stringify({ site, envelope: { iv: 'aa', blob: `de-${site}` } }) })).json();
  assert.equal((await post('A')).id, 1);
  assert.equal((await post('B')).id, 2);
  const forA = await (await fetch(`${base}?site=A&after=0`)).json();
  assert.deepEqual(forA.records, [{ id: 2, envelope: { iv: 'aa', blob: 'de-B' } }]);
  const forB = await (await fetch(`${base}?site=B&after=1`)).json();
  assert.equal(forB.records.length, 0);
  const bad = await fetch(`${racine}/r/x`);
  assert.equal(bad.status, 400);
}

// Niveau 1 (D83) : le besoin est I8, nommé au registre. Un relais qui rend mal les dépôts ne perd
// rien pour de bon : les données restent sur les appareils, et un dépôt manqué se retrouve par un
// échange direct ou par fichier (docs/synchronisation.md) ; et le relais ne voit que des paquets
// chiffrés (I7, gardé ailleurs).
describe('[niveau 1] I8 · harnais du registre : le relais ne rend à un appareil que ce que les autres ont déposé', () => {
  test('push puis pull filtré par appareil', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'relay-'));
    const relais = await demarrerServeurNode('server.mjs', { env: { ...process.env, PORT: '0', TIRELIRE_RELAY_DATA: dir } });
    try {
      await dépôtPuisRetraitFiltré(`http://127.0.0.1:${relais.port}`);
    } finally {
      await relais.arreter();
    }
  });

  /**
   * Le relais volontairement cassé : il enregistre tout, mais rend à chacun ce qu'il a lui-même
   * déposé — un appareil se resynchronise alors avec son propre passé, et le paramètre `site` ne sert
   * plus à rien. Les mêmes assertions doivent échouer ; faute de `test.fails` dans `node:test`,
   * l'échec attendu tient dans `assert.rejects` (docs/gardes.md, #66).
   */
  function relaisSansFiltre() {
    const enregistrés = [];
    return createServer((req, res) => {
      const url = new URL(req.url, 'http://localhost');
      if (!/^\/r\/[a-z0-9-]{8,}$/.test(url.pathname)) {
        res.writeHead(400).end('{}');
        return;
      }
      if (req.method === 'POST') {
        const morceaux = [];
        req.on('data', (c) => morceaux.push(c));
        req.on('end', () => {
          const reçu = JSON.parse(Buffer.concat(morceaux).toString());
          enregistrés.push({ id: enregistrés.length + 1, ...reçu });
          res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ id: enregistrés.length, generation: 'g' }));
        });
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ generation: 'g', oldest: 1, latest: enregistrés.length, records: enregistrés.map(({ id, envelope }) => ({ id, envelope })) }));
    });
  }

  test('témoin rouge · un relais qui rend à chaque appareil ce qu’il a lui-même déposé', async () => {
    const serveur = relaisSansFiltre();
    await new Promise((r) => serveur.listen(0, '127.0.0.1', r));
    try {
      await assert.rejects(() => dépôtPuisRetraitFiltré(`http://127.0.0.1:${serveur.address().port}`), /Expected values to be strictly (?:deep-)?equal/);
    } finally {
      serveur.close();
    }
  });
});
