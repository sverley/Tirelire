/**
 * Harnais d'audit de #648 : un fichier joué à part — harnais du besoin, test navigateur de l'issue —
 * n'est dit vert que par son propre lancement, jamais par son ensemble (D83, « Les empreintes »).
 *
 * Dans un petit dépôt inventé qui porte les crochets et la garde de celui-ci : une livraison ou une
 * demande, puis `pnpm test 2` ou les étapes de la CI au Ready. Les tests « navigateur » y sont des
 * fichiers vitest qui n'ouvrent aucun navigateur. Tests du codeur, repris, sauf celui du bilan. Niveau
 * 2 (D83) : une règle de la garde donnerait un résultat faux ; la CI joue encore le harnais en entier.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { lireLAttestation } from './attestation.mjs';
import { RACINE } from './gardes.mjs';

const racineTemporaire = mkdtempSync(join(tmpdir(), 'a-part-648-'));
after(() => rmSync(racineTemporaire, { recursive: true, force: true }));

function lancer(cmd, args, options) {
  return new Promise((fini) => {
    const p = spawn(cmd, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
    let sortie = '';
    p.stdout.on('data', (d) => (sortie += d));
    p.stderr.on('data', (d) => (sortie += d));
    p.on('close', (code) => fini({ code, sortie }));
  });
}

const PAQUETS = { 'packages/gardes': 'node', 'apps/hebergement': 'node', 'apps/web': 'vitest' };
const BRANCHE = 'codage/998-a-part';
const NAV = 'apps/web/test/navigateur';

/** Un dépôt inventé, sur sa branche : la garde et l'hébergement sous `node --test`, l'interface sous vitest. */
function depotInvente(nom) {
  const depot = join(racineTemporaire, nom);
  const distant = `${depot}.git`;
  const temoin = `${depot}.temoin`;
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k === 'NODE_TEST_CONTEXT' || /^(VITEST|GIT_|TIRELIRE_)/.test(k)) delete env[k];
  Object.assign(env, { TEMOIN_648: temoin, GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@exemple.invalid', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@exemple.invalid' });
  const ecrire = (f, texte) => {
    mkdirSync(dirname(join(depot, f)), { recursive: true });
    writeFileSync(join(depot, f), texte);
  };
  const git = (...a) => execFileSync('git', ['-c', 'commit.gpgsign=false', ...a], { cwd: depot, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  /** Un fichier de test qui note son passage : `etat` vaut `vert`, `rouge` ou `sauté` ; `harnais` : il est celui du besoin. */
  const ecrireTest = (f, etat, { harnais = false } = {}) =>
    ecrire(f, [
      harnais ? "// Harnais d'audit de #998 : un besoin inventé." : '// Un test inventé.',
      "import { appendFileSync } from 'node:fs';",
      `import { test } from '${f.startsWith('apps/web/') ? 'vitest' : 'node:test'}';`,
      `test${etat === 'sauté' ? '.skip' : ''}('t [niveau 1]', () => { appendFileSync(process.env.TEMOIN_648, ${JSON.stringify(`${f}\n`)}); ${etat === 'rouge' ? "throw new Error('rouge');" : ''} });`,
      '',
    ].join('\n'));
  for (const f of readdirSync(join(RACINE, '.githooks'))) cpSync(join(RACINE, '.githooks', f), join(depot, '.githooks', f));
  for (const f of readdirSync(join(RACINE, 'packages/gardes'))) if (/\.mjs$/.test(f) && !/\.test\.mjs$/.test(f)) cpSync(join(RACINE, 'packages/gardes', f), join(depot, 'packages/gardes', f));
  ecrire('typecheck.mjs', '');
  for (const [d, sorte] of Object.entries(PAQUETS)) {
    const lanceur = d === 'packages/gardes' ? './lanceur.mjs' : '../../packages/gardes/lanceur.mjs';
    ecrire(`${d}/package.json`, JSON.stringify({ name: d.replace('/', '-'), private: true, type: 'module', scripts: { test: `node ${lanceur} ${sorte === 'vitest' ? 'vitest run' : 'node --test'}`, typecheck: 'node ../../typecheck.mjs' } }));
    ecrireTest(`${d}/reste.test.mjs`, 'vert');
  }
  ecrireTest(`${NAV}/reste.test.mjs`, 'vert');
  ecrire('.gitignore', 'node_modules\n');
  git('init', '-q', '-b', 'main');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', distant], { env });
  const commettre = (message) => {
    git('add', '-A');
    git('commit', '-q', '--no-verify', '-m', message);
  };
  commettre('base');
  git('remote', 'add', 'origin', distant);
  git('push', '-q', 'origin', 'main');
  git('fetch', '-q', 'origin');
  execFileSync('node', [join(RACINE, '.githooks/extraire.mjs'), RACINE, depot], { env });
  git('checkout', '-q', '-b', BRANCHE);
  /** Lance, et rend la sortie, le code et les fichiers de test joués. */
  const suivre = async (cmd, args, cwd = depot) => {
    writeFileSync(temoin, '');
    const r = await lancer(cmd, args, { cwd, env });
    return { ...r, joues: [...new Set(readFileSync(temoin, 'utf8').split('\n').filter(Boolean))].sort() };
  };
  return {
    depot, distant, env, git, ecrire, ecrireTest, commettre, suivre,
    /** La branche apporte du code : l'empreinte de chaque ensemble change, et le harnais bloque. */
    code: () => {
      ecrire('packages/gardes/code.mjs', 'export {};\n');
      ecrire('apps/web/src/code.mjs', 'export {};\n');
    },
    livrer: (...args) => suivre('sh', ['.githooks/livraison.sh', ...args]),
    pousser: () => suivre('sh', ['.githooks/livraison.sh', 'push', `refs/heads/${BRANCHE}`, git('rev-parse', 'HEAD'), `refs/heads/${BRANCHE}`, '0'.repeat(40), 'origin']),
    tester: (d, ...args) => suivre('pnpm', ['--dir', d, 'run', 'test', ...args]),
    verts: () => (git('for-each-ref', `refs/attestations/${BRANCHE}`) ? lireLAttestation(git('log', '-1', '--format=%B', `refs/attestations/${BRANCHE}`)).attestation.verts : []),
    /** Réécrit l'attestation locale comme l'écrivait l'outillage d'avant : version 3, sans les fichiers joués à part. */
    vieillir: () => {
      const message = git('log', '-1', '--format=%B', `refs/attestations/${BRANCHE}`);
      const a = JSON.parse(message.slice(message.indexOf('{')));
      const avant = `${message.slice(0, message.indexOf('{'))}${JSON.stringify({ ...a, version: 3, verts: a.verts.map(({ sauf, ...v }) => v) })}`;
      git('update-ref', `refs/attestations/${BRANCHE}`, git('commit-tree', `refs/attestations/${BRANCHE}^{tree}`, '-m', avant));
    },
  };
}

/** Les deux étapes de la CI au Ready, sur un clone du distant : le seuil 2 de chaque paquet (#726), et le harnais du besoin. */
async function ciAuReady(f, nom) {
  f.git('push', '-q', '--no-verify', '-f', 'origin', `HEAD:refs/heads/${BRANCHE}`);
  const ci = join(racineTemporaire, nom);
  execFileSync('git', ['clone', '-q', '--branch', BRANCHE, f.distant, ci], { env: f.env });
  execFileSync('git', ['checkout', '-q', '--detach'], { cwd: ci, env: f.env });
  execFileSync('node', [join(RACINE, '.githooks/extraire.mjs'), RACINE, ci], { env: f.env });
  const couverture = `${ci}.json`;
  const pret = await f.suivre('node', ['.githooks/attestation.mjs', 'ready', f.git('rev-parse', 'HEAD'), BRANCHE, 'origin/main', couverture], ci);
  assert.equal(pret.code, 0, pret.sortie);
  const seuil2 = {};
  for (const d of Object.keys(PAQUETS)) seuil2[d] = await f.suivre('pnpm', ['--dir', d, 'run', 'test', '2', '--attestation', couverture], ci);
  const harnais = await f.suivre('sh', ['.githooks/harnais-du-besoin.sh', '--jouer', '--attestation', couverture, '--branche', BRANCHE], ci);
  return { pret, seuil2, harnais };
}

const HARNAIS = Object.keys(PAQUETS).map((d) => `${d}/h.test.mjs`);

describe('[niveau 2] #648 · après une livraison ou une demande', { concurrency: true }, () => {
  test('points 1, 4, 5 et 6 · le harnais rouge, qui bloque, se rejoue seul, sous node comme sous vitest ; en CI aussi ; corrigé, il ne se rejoue plus', async () => {
    const f = depotInvente('bloque');
    f.code();
    for (const h of HARNAIS) f.ecrireTest(h, 'rouge', { harnais: true });
    f.commettre('besoin #998');
    const push = await f.pousser();
    assert.notEqual(push.code, 0, push.sortie);
    assert.deepEqual(f.verts(), [], `la livraison ne joue que le harnais, rouge (#726) : rien n'est dit vert\n${push.sortie}`);

    const ci = await ciAuReady(f, 'bloque-ci');
    for (const d of Object.keys(PAQUETS)) {
      assert.notEqual(ci.seuil2[d].code, 0, ci.seuil2[d].sortie);
      assert.deepEqual(ci.seuil2[d].joues, [`${d}/h.test.mjs`, `${d}/reste.test.mjs`], ci.seuil2[d].sortie);
    }
    assert.notEqual(ci.harnais.code, 0);
    assert.deepEqual(ci.harnais.joues, [...HARNAIS].sort(), ci.harnais.sortie);

    for (const d of Object.keys(PAQUETS)) {
      // Le premier lancement atteste le reste, vert ; le harnais rouge se rejoue seul.
      await f.tester(d, '2');
      const r = await f.tester(d, '2');
      assert.notEqual(r.code, 0, r.sortie);
      assert.deepEqual(r.joues, [`${d}/h.test.mjs`], r.sortie);
    }

    f.vieillir();
    for (const d of Object.keys(PAQUETS)) {
      const r = await f.tester(d, '2');
      assert.notEqual(r.code, 0, r.sortie);
      assert.ok(r.joues.includes(`${d}/h.test.mjs`), r.sortie);
    }

    for (const h of HARNAIS) f.ecrireTest(h, 'vert', { harnais: true });
    f.commettre('correction');
    const livre = await f.pousser();
    assert.equal(livre.code, 0, livre.sortie);
    for (const d of Object.keys(PAQUETS)) {
      const r = await f.tester(d, '2');
      assert.equal(r.code, 0, r.sortie);
      assert.ok(!r.joues.includes(`${d}/h.test.mjs`), r.sortie);
      assert.match(r.sortie, /harnais vert sur son empreinte/, r.sortie);
    }
    const verte = await ciAuReady(f, 'bloque-ci-verte');
    for (const r of [...Object.values(verte.seuil2), verte.harnais]) {
      assert.equal(r.code, 0, r.sortie);
      assert.deepEqual(r.joues.filter((x) => HARNAIS.includes(x)), [], r.sortie);
    }
  });

  test('point 1 · le harnais rouge que la livraison n’a fait qu’afficher se rejoue ; à la pré-fusion et à la demande aussi', async () => {
    const f = depotInvente('affiche');
    f.ecrireTest(HARNAIS[0], 'rouge', { harnais: true });
    // Un fichier de test de la branche, vert : l'attestation existe, et ne dit que lui.
    f.ecrireTest('packages/gardes/vert.test.mjs', 'vert');
    f.commettre('harnais seul');
    const rejoue = async (quoi, r) => {
      assert.deepEqual(f.verts().map((v) => v.fichier), ['packages/gardes/vert.test.mjs'], `${quoi} : ${r.sortie}`);
      const t = await f.tester('packages/gardes', '2');
      assert.notEqual(t.code, 0, `${quoi} : ${t.sortie}`);
      assert.deepEqual(t.joues, [HARNAIS[0], 'packages/gardes/reste.test.mjs'], `${quoi} : ${t.sortie}`);
      f.git('update-ref', '-d', `refs/attestations/${BRANCHE}`);
    };
    const push = await f.pousser();
    assert.equal(push.code, 0, push.sortie);
    await rejoue('pré-push', push);
    f.git('push', '-q', '--no-verify', 'origin', `:refs/heads/${BRANCHE}--attestation`);
    await rejoue('demande', await f.livrer('demande'));
    f.git('push', '-q', '--no-verify', 'origin', '--delete', `${BRANCHE}--attestation`);
    f.git('checkout', '-q', '-b', 'autre', 'main');
    f.ecrire('packages/gardes/autre.mjs', 'export {};\n');
    f.commettre('ce qui arrive');
    f.git('checkout', '-q', BRANCHE);
    f.git('merge', '-q', '--no-ff', '--no-commit', 'autre');
    await rejoue('pré-fusion', await f.livrer('fusion'));
  });

  test('point 3 · un harnais dont un test s’est sauté se rejoue, comme celui dont le lancement n’a pas eu lieu', async () => {
    const f = depotInvente('saute');
    f.code();
    for (const h of [HARNAIS[0], HARNAIS[2]]) f.ecrireTest(h, 'sauté', { harnais: true });
    f.ecrireTest(`${NAV}/h.test.mjs`, 'rouge', { harnais: true });
    // La garde rougit : le harnais dans le navigateur ne se lance pas.
    f.ecrireTest('packages/gardes/rouge.test.mjs', 'rouge');
    f.commettre('besoin #998');
    await f.livrer('demande', '--navigateur');
    const verts = f.verts();
    assert.ok(!verts.some((v) => v.ensemble === 'harnais' || /\/h\.test\.mjs$/.test(v.fichier ?? '')), JSON.stringify(verts));
    const web = await f.tester('apps/web', '2', '--navigateur');
    assert.notEqual(web.code, 0, web.sortie);
    assert.ok(web.joues.includes(`${NAV}/h.test.mjs`), web.sortie);
    assert.match(web.sortie, /interface sans navigateur, seuil 2 : [^\n]* — 2 joué\(s\), 0 sauté\(s\)/, web.sortie);
  });

  test('point 3 · un harnais dont le rapport ne se lit pas, ou dont un lancement n’a rien rendu, n’est pas dit vert : il se joue', async () => {
    const f = depotInvente('illisible');
    f.code();
    const h = HARNAIS[2];
    f.ecrireTest(h, 'vert', { harnais: true });
    f.commettre('besoin #998');
    const arbre = f.git('rev-parse', 'HEAD^{tree}');
    const lireVert = JSON.stringify({ testResults: [] });
    // Ce que la livraison laisse au bilan : l'interface verte sans son harnais, et le harnais, joué à part.
    const cas = {
      'rapport illisible': { lances: ['harnais-web'], 'harnais-web.code': '0\n' },
      'lancement sans rien': { lances: ['harnais-web', 'harnais-autre'], 'harnais-web.code': '0\n', 'harnais-web.rapport': lireVert },
    };
    for (const [quoi, { lances, ...fichiers }] of Object.entries(cas)) {
      const j = join(racineTemporaire, `journaux ${quoi}`.replaceAll(' ', '-'));
      mkdirSync(j);
      const contenu = { ...fichiers, verts: '[]', 'harnais.txt': `${h}\n`, 'interface.sauf': `${h}\n`, 'interface.code': '0\n', 'interface.rapport': lireVert, lances: `${['interface\tinterface\tvitest', ...lances.map((n) => `harnais\t${n}\tvitest`)].join('\n')}\n` };
      for (const [n, texte] of Object.entries(contenu)) writeFileSync(join(j, n), texte);
      const plan = await f.suivre('node', ['.githooks/attestation.mjs', 'plan', arbre, '2', join(j, 'verts'), join(j, 'harnais.txt'), '-', 'non', join(j, 'plan'), 'demande']);
      assert.equal(plan.code, 0, plan.sortie);
      const bilan = await f.suivre('node', ['.githooks/attestation.mjs', 'bilan', join(j, 'plan'), j, 'demande', arbre, '-', BRANCHE, join(j, 'verts'), '--enregistrer']);
      assert.deepEqual(f.verts().map((v) => [v.ensemble, v.sauf]), [['interface', [h]]], `${quoi} : ${bilan.sortie}`);
      const r = await f.tester('apps/web', '2');
      assert.deepEqual(r.joues, [h], `${quoi} : ${r.sortie}`);
      f.git('update-ref', '-d', `refs/attestations/${BRANCHE}`);
    }
  });

  test('points 2, 3 et 5 · un test navigateur de l’issue rouge retient la non-régression demandée (#726) ; sauté, il se rejoue seul après la demande ; vert, il se saute', async () => {
    const f = depotInvente('navigateur');
    f.code();
    const [i, s] = [`${NAV}/i.test.mjs`, `${NAV}/s.test.mjs`];
    f.ecrireTest(i, 'rouge');
    f.ecrireTest(s, 'sauté');
    f.commettre('besoin #998');
    const rouge = await f.livrer('demande', '--navigateur');
    assert.notEqual(rouge.code, 0, rouge.sortie);
    assert.deepEqual(rouge.joues, [i], rouge.sortie);
    assert.match(rouge.sortie, /interface dans le navigateur : non joué — un test navigateur de l'issue a rougi/, rouge.sortie);
    assert.deepEqual(f.verts(), [], rouge.sortie);

    f.ecrireTest(i, 'vert');
    f.commettre('un test sauté');
    const saute = await f.livrer('demande', '--navigateur');
    assert.equal(saute.code, 0, saute.sortie);
    assert.deepEqual(f.verts().find((v) => v.ensemble === 'navigateur' && !v.fichier)?.sauf, [i, s], saute.sortie);
    const r = await f.tester('apps/web', '2', '--navigateur');
    assert.match(r.sortie, /interface dans le navigateur, seuil 2 : [^\n]* — 1 joué\(s\), 2 sauté\(s\)/, r.sortie);

    f.ecrireTest(s, 'vert');
    f.commettre('correction');
    const verte = await f.livrer('demande', '--navigateur');
    assert.equal(verte.code, 0, verte.sortie);
    const encore = await f.tester('apps/web', '2', '--navigateur');
    assert.equal(encore.code, 0, encore.sortie);
    assert.deepEqual(encore.joues, [], encore.sortie);
    const redemande = await f.livrer('demande', '--navigateur');
    assert.equal(redemande.code, 0, redemande.sortie);
    assert.deepEqual(redemande.joues, [], redemande.sortie);
  });
});
