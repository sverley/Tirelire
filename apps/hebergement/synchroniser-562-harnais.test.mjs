// Harnais d'audit de #562 : niveau 0, cité en entier par le registre (I8, docs/gardes.md). Une ligne de commande et
// une instance de l'application convergent sans perte par le relais PHP et par le relais Node, coupure, arrêt brutal et
// changement de clé compris (points 7, 12, 13 et 19 ; `synchroniser-562-scenario.mjs`). Test du codeur retenu et complété. Ici, parce que cet ensemble de tests lit les deux relais et le cœur. PHP absent : sauté, sauf si `TIRELIRE_STRICT` est posé (#59).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { demarrerServeur, demarrerServeurNode } from '../../packages/gardes/serveur-d-essai.mjs';

const ici = path.dirname(new URL(import.meta.url).pathname);
const phpPresent = spawnSync('php', ['-v'], { stdio: 'ignore' }).status === 0;
const strict = Boolean(process.env.TIRELIRE_STRICT);

const RELAIS = {
  PHP: (donnees) =>
    demarrerServeur('php', ['-S', '127.0.0.1:0', '-t', 'serveur', 'serveur/relais.php'], {
      cwd: ici,
      env: { ...process.env, TIRELIRE_RELAIS_DONNEES: donnees },
      annonce: /Development Server \(http:\/\/127\.0\.0\.1:(\d+)\) started/,
    }),
  Node: (donnees) => demarrerServeurNode('../relay/server.mjs', { cwd: ici, env: { ...process.env, PORT: '0', TIRELIRE_RELAY_DATA: donnees } }),
};
const precharge = (chemin) => ['--import', new URL(chemin, import.meta.url).href];

/** Joue le scénario contre un relais ; rend son code de sortie et ce qu'il a dit. `plus` : ce qu'un témoin rouge y casse. */
async function jouer(lancer, ...plus) {
  const donnees = mkdtempSync(path.join(tmpdir(), 'relais-562-'));
  const serveur = await lancer(path.join(donnees, 'donnees'));
  try {
    const p = spawn(process.execPath, [...precharge('../../packages/gardes/sans-sortie.mjs'), '--experimental-transform-types', '--no-warnings', ...precharge('../../packages/core/bin/resolution-ts.mjs'), 'synchroniser-562-scenario.mjs', `http://127.0.0.1:${serveur.port}`, ...plus], { cwd: ici });
    let dit = '';
    for (const s of [p.stdout, p.stderr]) s.setEncoding('utf8').on('data', (t) => (dit += t));
    return { code: await new Promise((ok, ko) => p.on('error', ko).on('close', ok)), dit };
  } finally {
    await serveur.arreter();
    rmSync(donnees, { recursive: true, force: true });
  }
}

describe('[niveau 0] I8 · #562 · 19. la ligne de commande et l’application, par un vrai relais', () => {
  for (const [nom, lancer] of Object.entries(RELAIS))
    test(`le relais ${nom} : les deux sens, coupure, arrêt brutal et changement de clé`, { skip: nom === 'PHP' && !phpPresent && !strict && 'php absent' }, async () => {
      const { code, dit } = await jouer(lancer);
      assert.equal(code, 0, dit);
    });

  // Faute de `test.fails` dans `node:test`, l'échec attendu se constate ici (docs/gardes.md, #66).
  test('témoin rouge · une synchronisation coupée qui retient sa lecture sans en écrire les lignes', async () => {
    const { code, dit } = await jouer(RELAIS.Node, 'lignes-non-ecrites');
    assert.equal(code, 1, dit);
    assert.match(dit, /ERR_ASSERTION/);
    assert.match(dit, /la ligne « trois » est perdue/);
  });
});
