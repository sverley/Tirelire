/**
 * Harnais d'audit de #668 : des tests auxquels on peut se fier. Composé des tests du codeur, complétés.
 *
 * Points 1 à 4 du « Fait quand » : les serveurs que lancent les tests des relais et de l'hébergement
 * (`serveur-d-essai.mjs`). Points 6 à 8 : l'empreinte de l'interface sans navigateur, qui lit deux
 * workflows. Les points 5, 9 et 10 se vérifient par relecture.
 *
 * Niveau 2 (D83) : un test qui rougit à tort, ou une empreinte qui saute un test à refaire, rend faux
 * le verdict de l'outillage, sans qu'aucun énoncé du registre tombe. Hors registre.
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { ENSEMBLES, couvertureAuReady, couvre, empreinteDe, empreintesDesFichiers } from './attestation.mjs';
import { RACINE } from './gardes.mjs';
import { demarrerServeur, demarrerServeurNode, jouerEnGroupe } from './serveur-d-essai.mjs';

const dossier = mkdtempSync(join(tmpdir(), 'serveur-668-'));
after(() => rmSync(dossier, { recursive: true, force: true }));

const ecrire = (nom, contenu) => {
  const chemin = join(dossier, nom);
  writeFileSync(chemin, contenu);
  return chemin;
};
const vit = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
/** Attend qu'une condition soit vraie, dix secondes au plus. */
async function attendre(condition) {
  for (let i = 0; i < 200 && !condition(); i++) await new Promise((r) => setTimeout(r, 50));
  return condition();
}

/** Un serveur Node qui écrit son PID, démarre après `retard`, et répond après `lenteur`. */
const serveur = (nom, { retard = 0, lenteur = 0 } = {}) =>
  ecrire(
    `${nom}.mjs`,
    `import { createServer } from 'node:http';
import { writeFileSync } from 'node:fs';
writeFileSync(${JSON.stringify(join(dossier, `${nom}.pid`))}, String(process.pid));
await new Promise((r) => setTimeout(r, ${retard}));
createServer((_, res) => setTimeout(() => res.end(${JSON.stringify(nom)}), ${lenteur})).listen(Number(process.env.PORT), '127.0.0.1');
`,
  );
const pidDe = (nom) => Number(existsSync(join(dossier, `${nom}.pid`)) ? readFileSync(join(dossier, `${nom}.pid`), 'utf8') : 0);
const ENV = { ...process.env, PORT: '0' };

describe('[niveau 2] #668 · un serveur d’essai prend un port libre, s’attend, et ne survit pas à son test', () => {
  test('points 1 et 2 · deux serveurs lancés ensemble ont chacun leur port, et chacun répond de lui-même', async () => {
    const lances = await Promise.all(['un', 'deux'].map((n) => demarrerServeurNode(serveur(n), { env: ENV })));
    try {
      assert.notEqual(lances[0].port, lances[1].port);
      assert.deepEqual(await Promise.all(lances.map(async ({ port }) => (await fetch(`http://127.0.0.1:${port}/`)).text())), ['un', 'deux']);
    } finally {
      await Promise.all(lances.map((s) => s.arreter()));
    }
    assert.ok(!vit(pidDe('un')) && !vit(pidDe('deux')), 'un serveur arrêté tourne encore');
  });

  test('point 3 · un serveur qui met deux secondes à démarrer, et deux à répondre, ne fait pas échouer son test', async () => {
    const lent = await demarrerServeurNode(serveur('lent', { retard: 2000, lenteur: 2000 }), { env: ENV });
    try {
      assert.equal(await (await fetch(`http://127.0.0.1:${lent.port}/`)).text(), 'lent');
    } finally {
      await lent.arreter();
    }
  });

  test('point 2 · un serveur qui s’arrête, manque ou ne dit pas son port fait échouer en disant qu’il n’a pas démarré', async () => {
    await assert.rejects(demarrerServeurNode(ecrire('casse.mjs', "throw new Error('raison du serveur')"), { env: ENV }), /le serveur n'a pas démarré .*sorti avec le code 1[\s\S]*raison du serveur/);
    await assert.rejects(demarrerServeur('commande-absente-668', [], { annonce: /(\d+)/ }), /le serveur n'a pas démarré .*ENOENT/);
    await assert.rejects(demarrerServeurNode(serveur('muet', { retard: 60_000 }), { env: ENV, delai: 1500 }), /le serveur n'a pas démarré .*rien n'annonce son port/);
    assert.ok(pidDe('muet') && !vit(pidDe('muet')), 'le serveur muet tourne encore');
  });

  test('point 4 · un test qui s’arrête sans arrêter son serveur, erreur ou signal, ne le laisse pas en vie', async () => {
    const module = JSON.stringify(join(RACINE, 'packages/gardes/serveur-d-essai.mjs'));
    for (const [nom, fin] of [['erreur', "throw new Error('test rouge')"], ['sigterm', 'setInterval(() => {}, 1000)'], ['sigint', 'setInterval(() => {}, 1000)']]) {
      const parent = ecrire(`parent-${nom}.mjs`, `import { demarrerServeurNode } from ${module};\nawait demarrerServeurNode(${JSON.stringify(serveur(nom))}, { env: process.env });\nconsole.log('prêt');\n${fin};\n`);
      const p = spawn(process.execPath, [parent], { env: ENV, stdio: ['ignore', 'pipe', 'ignore'] });
      const fini = new Promise((r) => p.on('exit', (code, signal) => r(signal ?? code)));
      await new Promise((r) => p.stdout.once('data', r));
      if (nom !== 'erreur') p.kill(nom.toUpperCase());
      assert.equal(await fini, nom === 'erreur' ? 1 : nom.toUpperCase());
      assert.ok(pidDe(nom) && (await attendre(() => !vit(pidDe(nom)))), `${nom} : le serveur a survécu à son test`);
    }
  });

  test('point 4 · un script arrêté à son délai ne laisse pas en vie ce qu’il a lancé', async () => {
    const pid = join(dossier, 'enfant.pid');
    const r = jouerEnGroupe('bash', ['-c', `sleep 60 & echo $! > '${pid}'; wait`], { timeout: 1000 });
    assert.equal(r.error?.code, 'ETIMEDOUT');
    const enfant = Number(readFileSync(pid, 'utf8'));
    // Un processus tué reste visible tant que son parent d'adoption ne l'a pas relevé.
    const fini = () => !vit(enfant) || spawnSync('ps', ['-o', 'stat=', '-p', String(enfant)], { encoding: 'utf8' }).stdout.startsWith('Z');
    assert.ok(await attendre(fini), 'le processus lancé par le script tourne encore');
  });
});

describe('[niveau 2] #668 · les tests des relais et de l’hébergement ne dépendent d’aucun port choisi d’avance', () => {
  test('point 1 · deux lancements ensemble finissent verts, les anciens ports tous occupés', async () => {
    const occupants = await Promise.all(
      [18787, 18788, 18789, 2121, 2122, 2123].map(
        // Déjà pris par un autre programme : il est occupé, c'est ce qu'il faut.
        (port) => new Promise((r) => { const s = createServer((c) => c.end()); s.once('error', () => r(null)); s.listen(port, () => r(s)); }),
      ),
    );
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const jouer = (paquet, ...fichiers) =>
      new Promise((r) => {
        const p = spawn(process.execPath, ['--test', ...fichiers], { cwd: join(RACINE, paquet), env, stdio: ['ignore', 'pipe', 'pipe'] });
        let sortie = '';
        for (const flux of [p.stdout, p.stderr]) flux.on('data', (d) => (sortie += d));
        p.on('close', (code) => r({ paquet, code, sortie }));
      });
    const paquets = () => [jouer('apps/relay', 'server.test.mjs'), jouer('apps/hebergement', 'relais.test.mjs', 'deposer.test.mjs', 'apercu.test.mjs', 'racine-recette.test.mjs')];
    try {
      for (const { paquet, code, sortie } of await Promise.all([...paquets(), ...paquets()])) assert.equal(code, 0, `${paquet} :\n${sortie}`);
    } finally {
      for (const s of occupants) s?.close();
    }
  });
});

describe('[niveau 2] #668 · l’interface sans navigateur lit les deux workflows dont un de ses tests tire le nom des builds', () => {
  const ECRAN = 'apps/web/test/version-affichee-ecran.test.ts';
  const LUS = ['.github/workflows/ci.yml', '.github/workflows/version-forcee.yml'];
  // Tout le reste de ces deux dossiers, tel qu'il est suivi aujourd'hui (point 7).
  const NON_LUS = spawnSync('git', ['ls-files', '.github', '.githooks'], { cwd: RACINE, encoding: 'utf8' }).stdout.split('\n').filter((f) => f && !LUS.includes(f));
  const arbre = (change) => [...LUS, ...NON_LUS, ECRAN, 'apps/web/src/App.svelte'].map((chemin) => ({ mode: '100644', objet: chemin === change ? 'changé' : 'base', chemin }));
  const changent = (chemin) => ENSEMBLES.map((e) => e.id).filter((id) => empreinteDe(id, arbre(chemin)) !== empreinteDe(id, arbre()));

  test('points 6 à 8 · eux seuls changent son empreinte, et celle d’aucun autre ensemble que la garde et l’hébergement', () => {
    for (const f of LUS) {
      assert.deepEqual(changent(f), ['garde', 'hebergement', 'interface'], f);
      assert.notDeepEqual(empreintesDesFichiers([ECRAN], arbre(f)), empreintesDesFichiers([ECRAN], arbre()), f);
    }
    assert.ok(NON_LUS.length > 10, 'les autres fichiers de `.github/` et de `.githooks/` ne se listent pas');
    for (const f of NON_LUS) assert.deepEqual(changent(f), ['garde', 'hebergement'], f);
  });

  test('point 6 · la base commune avec main ne couvre plus l’interface quand l’un d’eux change', () => {
    const A = 'a'.repeat(40);
    const couvert = (f) =>
      couvre(
        couvertureAuReady({ arbre: A, empreintes: { interface: empreinteDe('interface', arbre(f)) }, verts: [], main: { commit: 'b'.repeat(40), empreintes: { interface: empreinteDe('interface', arbre()) } } }),
        { arbre: A, dossier: 'apps/web', seuil: 2, navigateur: false, cibles: [], nomme: false },
      ).couvert;
    for (const f of LUS) assert.equal(couvert(f), false, f);
    for (const f of NON_LUS) assert.equal(couvert(f), true, f);
  });
});
