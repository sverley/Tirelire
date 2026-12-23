/**
 * Harnais d'audit de #726 : en session, les crochets ne jouent que le typecheck, les fichiers de test de
 * la branche et le harnais du besoin ; la suite entière se joue une fois, au Ready, au seuil 2.
 *
 * Les livraisons tournent dans un petit dépôt inventé qui porte les crochets et la garde de celui-ci ;
 * ses tests « navigateur » n'ouvrent aucun navigateur. La CI est lue et jouée à blanc.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { ENSEMBLES, SEUILS_DU_READY, lireLAttestation } from './attestation.mjs';
import { RACINE } from './gardes.mjs';
import { FICHIERS_MAX, lignesDuReadyRouge } from './ready-rouge.mjs';
import { STATUT, besoins, commande, jobs, jouer, scalaire, étapes } from './workflow-a-blanc.mjs';

const temporaire = mkdtempSync(join(tmpdir(), 'ready-726-'));
after(() => rmSync(temporaire, { recursive: true, force: true }));

const BRANCHE = 'codage/997-ready';
const PAQUETS = ['packages/gardes', 'packages/core', 'apps/web'];
const NAV = 'apps/web/test/navigateur';

function lancer(cmd, args, options) {
  return new Promise((fini) => {
    const p = spawn(cmd, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
    let sortie = '';
    p.stdout.on('data', (d) => (sortie += d));
    p.stderr.on('data', (d) => (sortie += d));
    p.on('close', (code) => fini({ code, sortie }));
  });
}

/** Un dépôt inventé sur sa branche ; `main` y porte un test rouge par paquet, que rien ne doit jouer en session. */
function depotInvente(nom) {
  const depot = join(temporaire, nom);
  const distant = `${depot}.git`;
  const temoin = `${depot}.temoin`;
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k === 'NODE_TEST_CONTEXT' || /^(VITEST|GIT_|TIRELIRE_)/.test(k)) delete env[k];
  Object.assign(env, { TEMOIN_726: temoin, GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@exemple.invalid', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@exemple.invalid' });
  const ecrire = (f, texte) => {
    mkdirSync(dirname(join(depot, f)), { recursive: true });
    writeFileSync(join(depot, f), texte);
  };
  const git = (...a) => execFileSync('git', ['-c', 'commit.gpgsign=false', ...a], { cwd: depot, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const ecrireTest = (f, etat = 'vert', { harnais = false, niveau = 2 } = {}) =>
    ecrire(f, [
      harnais ? "// Harnais d'audit de #997 : un besoin inventé." : '// Un test inventé.',
      "import { appendFileSync } from 'node:fs';",
      `import { test } from '${f.startsWith('apps/web/') ? 'vitest' : 'node:test'}';`,
      `test('t [niveau ${niveau}]', () => { appendFileSync(process.env.TEMOIN_726, ${JSON.stringify(`${f}\n`)}); ${etat === 'rouge' ? "throw new Error('rouge');" : ''} });`,
      '',
    ].join('\n'));
  for (const f of readdirSync(join(RACINE, '.githooks'))) cpSync(join(RACINE, '.githooks', f), join(depot, '.githooks', f));
  for (const f of readdirSync(join(RACINE, 'packages/gardes'))) if (/\.mjs$/.test(f) && !/\.test\.mjs$/.test(f)) cpSync(join(RACINE, 'packages/gardes', f), join(depot, 'packages/gardes', f));
  ecrire('typecheck.mjs', `import { appendFileSync, existsSync } from 'node:fs';\nappendFileSync(process.env.TEMOIN_726, 'typecheck\\n');\nif (existsSync('faux.ts')) process.exit(1);\n`);
  for (const d of PAQUETS) {
    const lanceur = d === 'packages/gardes' ? './lanceur.mjs' : '../../packages/gardes/lanceur.mjs';
    ecrire(`${d}/package.json`, JSON.stringify({ name: d.replace('/', '-'), private: true, type: 'module', scripts: { test: `node ${lanceur} ${d === 'apps/web' ? 'vitest run' : 'node --test'}`, typecheck: 'node ../../typecheck.mjs' } }));
    ecrireTest(`${d}/ailleurs.test.mjs`, 'rouge');
  }
  ecrireTest(`${NAV}/ailleurs.test.mjs`, 'vert');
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
  const suivre = async (cmd, args) => {
    writeFileSync(temoin, '');
    const r = await lancer(cmd, args, { cwd: depot, env });
    const notes = readFileSync(temoin, 'utf8').split('\n').filter(Boolean);
    return { ...r, typechecks: notes.filter((n) => n === 'typecheck').length, joues: [...new Set(notes.filter((n) => n !== 'typecheck'))].sort() };
  };
  const livrer = (...args) => suivre('sh', ['.githooks/livraison.sh', ...args]);
  return {
    git, ecrire, ecrireTest, commettre, suivre, livrer,
    pousser: (branche = BRANCHE) => livrer('push', `refs/heads/${BRANCHE}`, git('rev-parse', 'HEAD'), `refs/heads/${branche}`, '0'.repeat(40), 'origin'),
    verts: () => (git('for-each-ref', `refs/attestations/${BRANCHE}`) ? lireLAttestation(git('log', '-1', '--format=%B', `refs/attestations/${BRANCHE}`)).attestation.verts : []),
  };
}

const RESTE = /le reste de la suite se joue au Ready/;

describe('[niveau 2] #726 · en session', { concurrency: true }, () => {
  test('points 1, 2 et 4 · au push : le typecheck de tout le dépôt, puis les seuls fichiers de la branche ; un second push ne rejoue rien', async () => {
    const f = depotInvente('push');
    f.ecrire('packages/core/code.mjs', 'export {};\n');
    f.ecrireTest('packages/core/neuf.test.mjs');
    f.ecrireTest('apps/web/test/neuf.test.mjs');
    f.ecrireTest('packages/core/diagnostic.test.mjs', 'rouge', { niveau: 4 });
    f.ecrireTest('packages/core/besoin.test.mjs', 'vert', { harnais: true, niveau: 4 });
    f.ecrireTest(`${NAV}/neuf.test.mjs`, 'vert', { niveau: 4 });
    f.commettre('besoin #997');
    const r = await f.pousser();
    assert.equal(r.code, 0, r.sortie);
    assert.equal(r.typechecks, PAQUETS.length, r.sortie);
    assert.deepEqual(r.joues, [`${NAV}/neuf.test.mjs`, 'apps/web/test/neuf.test.mjs', 'packages/core/besoin.test.mjs', 'packages/core/neuf.test.mjs'].sort(), r.sortie);
    assert.match(r.sortie, RESTE);
    const encore = await f.pousser();
    assert.equal(encore.code, 0, encore.sortie);
    assert.deepEqual(encore.joues, [], encore.sortie);
  });

  test('[niveau 1] points 3 et 7, principe 10.1 · la livraison verte ne dit rien de l’ensemble : au Ready, au seuil 2, un test de niveau 2 rouge que la branche n’a pas touché rougit', async () => {
    const f = depotInvente('jamais-l-ensemble');
    f.ecrire('packages/core/code.mjs', 'export {};\n');
    f.ecrireTest('packages/core/neuf.test.mjs');
    f.ecrireTest('packages/core/besoin.test.mjs', 'vert', { harnais: true });
    f.commettre('besoin #997');
    const r = await f.pousser();
    assert.equal(r.code, 0, r.sortie);
    assert.deepEqual(f.verts().map((v) => v.fichier ?? v.ensemble).filter((v) => v !== 'packages/core/besoin.test.mjs').sort(), ['harnais', 'packages/core/neuf.test.mjs'], r.sortie);
    const couverture = join(temporaire, 'jamais-l-ensemble.json');
    const pret = await f.suivre('node', ['.githooks/attestation.mjs', 'ready', f.git('rev-parse', 'HEAD'), BRANCHE, 'origin/main', couverture]);
    assert.equal(pret.code, 0, pret.sortie);
    const ready = await f.suivre('pnpm', ['--dir', 'packages/core', 'run', 'test', '2', '--attestation', couverture]);
    assert.notEqual(ready.code, 0, ready.sortie);
    assert.deepEqual(ready.joues, ['packages/core/ailleurs.test.mjs'], ready.sortie);
  });

  test('point 1 · ce que main apporte par une fusion n’est pas un fichier de la branche', async () => {
    const f = depotInvente('fusion');
    f.ecrireTest('packages/core/neuf.test.mjs');
    f.commettre('besoin #997');
    f.git('checkout', '-q', 'main');
    f.ecrireTest('packages/core/de-main.test.mjs', 'rouge');
    f.commettre('main avance');
    f.git('push', '-q', '--no-verify', 'origin', 'main');
    f.git('fetch', '-q', 'origin');
    f.git('checkout', '-q', BRANCHE);
    f.git('merge', '-q', '--no-ff', '--no-commit', 'origin/main');
    const r = await f.livrer('fusion');
    assert.equal(r.code, 0, r.sortie);
    assert.deepEqual(r.joues, ['packages/core/neuf.test.mjs'], r.sortie);
    assert.match(r.sortie, RESTE);
  });

  test('points 1 et 2 · docs seules : ni typecheck ni test ; sans fichier de test : le typecheck seul, et c’est dit ; typecheck rouge : rien d’autre', async () => {
    const f = depotInvente('sans-test');
    f.ecrire('docs/a.md', 'a\n');
    f.ecrire('LISEZ.md', 'a\n');
    f.commettre('docs');
    const docs = await f.pousser();
    assert.equal(docs.code, 0, docs.sortie);
    assert.deepEqual([docs.typechecks, docs.joues], [0, []], docs.sortie);

    f.ecrire('packages/core/code.mjs', 'export {};\n');
    f.commettre('code');
    const code = await f.pousser();
    assert.equal(code.code, 0, code.sortie);
    assert.deepEqual([code.typechecks, code.joues], [PAQUETS.length, []], code.sortie);
    assert.match(code.sortie, /n'ajoute ni ne modifie aucun fichier de test/);

    f.ecrire('packages/core/faux.ts', '');
    f.ecrireTest('packages/core/neuf.test.mjs');
    f.commettre('typecheck rouge');
    const rouge = await f.pousser();
    assert.notEqual(rouge.code, 0, rouge.sortie);
    assert.deepEqual(rouge.joues, [], rouge.sortie);
  });

  test('point 2 · un fichier de la branche rouge bloque et retient le navigateur ; une sous-branche ne distingue pas le harnais et n’atteste rien', async () => {
    const f = depotInvente('rouge');
    f.ecrireTest('packages/core/neuf.test.mjs', 'rouge');
    f.ecrireTest(`${NAV}/neuf.test.mjs`);
    f.commettre('rouge');
    const rouge = await f.pousser();
    assert.notEqual(rouge.code, 0, rouge.sortie);
    assert.deepEqual(rouge.joues, ['packages/core/neuf.test.mjs'], rouge.sortie);

    f.ecrireTest('packages/core/neuf.test.mjs');
    f.ecrireTest('packages/core/besoin.test.mjs', 'rouge', { harnais: true });
    f.commettre('harnais rouge');
    f.git('update-ref', '-d', `refs/attestations/${BRANCHE}`);
    const sous = await f.pousser(`${BRANCHE}--codeur`);
    assert.notEqual(sous.code, 0, 'le harnais, sans distinction, bloque comme tout fichier de la branche');
    assert.ok(sous.joues.includes('packages/core/besoin.test.mjs'), sous.sortie);
    assert.deepEqual(f.verts(), [], sous.sortie);
  });

  test('point 5 · la demande joue comme le push ; avec --navigateur, elle ajoute la non-régression, si le reste est vert', async () => {
    const f = depotInvente('demande');
    f.ecrire('apps/web/src/code.mjs', 'export {};\n');
    f.ecrireTest(`${NAV}/neuf.test.mjs`);
    f.commettre('besoin');
    const simple = await f.livrer('demande');
    assert.equal(simple.code, 0, simple.sortie);
    assert.deepEqual(simple.joues, [`${NAV}/neuf.test.mjs`], simple.sortie);
    const nav = await f.livrer('demande', '--navigateur');
    assert.equal(nav.code, 0, nav.sortie);
    assert.deepEqual(nav.joues, [`${NAV}/ailleurs.test.mjs`], nav.sortie);
  });
});

describe('[niveau 1] #726, principe 10.1 · au Ready', () => {
  const yaml = readFileSync(join(RACINE, '.github/workflows/ci.yml'), 'utf8');
  const blocs = jobs(yaml);
  const lignes = (nom) => blocs.get(nom).lignes;
  const texte = (nom) => lignes(nom).join('\n');
  const contexte = (event_name, ref, inputs = {}) => ({ github: { event_name, ref, repository: 'sverley/Tirelire', event: event_name === 'pull_request' ? { pull_request: { draft: false, number: 1, head: { sha: 'a'.repeat(40) } } } : {} }, vars: {}, secrets: {}, inputs, matrix: { id: 'coeur', nom: 'cœur' }, job: {}, runner: {} });
  const MOMENTS = [
    ['au Ready', contexte('pull_request', 'refs/pull/1/merge'), 2],
    ['sur main', contexte('push', 'refs/heads/main'), 1],
    ['au tag', contexte('push', 'refs/tags/v1.0.0'), 3],
    ['version forcée', contexte('workflow_dispatch', 'refs/heads/main', { version_forcee: true }), 3],
  ];

  test('point 7 · chaque paquet qui a des tests a son job, au seuil 2 ; une tête verte couvre ces ensembles au seuil 2', () => {
    const dossiers = [...texte('ensembles').matchAll(/dossier: ([\w/]+) \}/g)].map((m) => m[1]).sort();
    const paquets = ['apps', 'packages'].flatMap((d) => readdirSync(join(RACINE, d)).map((p) => `${d}/${p}`)).filter((p) => {
      try {
        return JSON.parse(readFileSync(join(RACINE, p, 'package.json'), 'utf8')).scripts?.test;
      } catch {
        return false;
      }
    });
    assert.deepEqual(dossiers, paquets.sort());
    const ids = [...texte('ensembles').matchAll(/\{ id: (\w+),/g)].map((m) => m[1]);
    for (const evenement of texte('ensembles').matchAll(/'(\[[^\]]*\])'/g)) assert.deepEqual(JSON.parse(evenement[1]).filter((i) => i !== 'harnais'), ids);
    const seuil2 = étapes(lignes('ensembles')).map(commande).find((c) => /pnpm test 2 /.test(c));
    assert.match(seuil2, /github\.event_name == 'pull_request'/);
    for (const id of ids) {
      assert.ok(ENSEMBLES.some((e) => e.id === id), id);
      assert.equal(SEUILS_DU_READY[id], 2, id);
    }
  });

  test('points 8 à 10 · aucun ensemble n’annule un autre ; ce qui se construit, se dépose ou se publie attend chacun d’eux', () => {
    assert.match(texte('ensembles'), /^ {6}fail-fast: false$/m);
    assert.doesNotMatch(texte('ensembles'), /continue-on-error/);
    assert.deepEqual(besoins(lignes('ensembles')), ['prealables']);
    assert.deepEqual(besoins(lignes('test')).sort(), ['ensembles', 'prealables']);
    for (const nom of ['ensembles', 'test']) assert.equal(scalaire(lignes(nom), /^ {4}if:/), '', `sans condition, \`${nom}\` ne part que si ce qu'il attend est vert`);
    for (const nom of blocs.keys()) {
      assert.doesNotMatch(texte(nom).replace(/ {6}- [\s\S]*/, ''), /continue-on-error/, nom);
      assert.ok(!STATUT.test(scalaire(lignes(nom), /^ {4}if:/)), `${nom} : une condition de statut le ferait partir après un rouge`);
    }
    for (const [moment, ctx, seuil] of MOMENTS) {
      const suite = new RegExp(`\\bpnpm test ${seuil}\\b`);
      const tournent = (échoue) => jouer(yaml, ctx, échoue).filter((j) => j.tourne).map((j) => j.nom);
      assert.ok(jouer(yaml, ctx).find((j) => j.nom === 'ensembles').joués.some((é) => suite.test(commande(é))), `${moment} : le seuil ${seuil}`);
      assert.ok(tournent().includes('test'), moment);
      assert.deepEqual(tournent((é) => suite.test(commande(é))), ['prealables', 'ensembles'], `${moment} : un ensemble rouge`);
      assert.deepEqual(tournent((é) => /pnpm typecheck/.test(commande(é))), ['prealables'], `${moment} : typecheck rouge`);
    }
    const attend = (nom, vus = new Set()) => {
      if (vus.has(nom)) return vus;
      vus.add(nom);
      for (const n of besoins(lignes(nom))) attend(n, vus);
      return vus;
    };
    for (const nom of blocs.keys()) {
      if (['prealables', 'ensembles'].includes(nom)) continue;
      assert.ok(attend(nom).has('ensembles'), `${nom} n'attend pas les ensembles`);
    }
  });

  test('[niveau 2] point 11 · le commentaire nomme l’étape et chaque fichier rouge ; ce que la PR y glisserait n’en sort pas', () => {
    const jobsRouges = [
      { name: 'Tests : cœur', conclusion: 'failure', steps: [{ name: 'Tests au seuil 2', conclusion: 'failure' }, { name: 'x', conclusion: 'success' }] },
      { name: 'Tests : relais', conclusion: 'success', steps: [] },
      { name: '@quelqu`un\n![x](http://x)', conclusion: 'cancelled', steps: [] },
    ];
    const bilans = [
      { fichiers: [{ fichier: 'packages/core/test/a.test.ts', etat: 'rouge' }, { fichier: 'packages/core/test/b.test.ts', etat: 'vert' }] },
      { fichiers: [{ fichier: 'packages/../a.test.ts', etat: 'rouge' }, { fichier: 'packages/a`\n@moi.test.ts', etat: 'rouge' }, null] },
      null,
      'texte',
    ];
    const lignesDites = lignesDuReadyRouge({ jobs: jobsRouges, bilans });
    const dit = lignesDites.join('\n');
    assert.match(dit, /job « Tests : cœur » : rouge à l'étape « Tests au seuil 2 »/);
    assert.match(dit, /^- `packages\/core\/test\/a\.test\.ts`$/m);
    assert.doesNotMatch(dit, /b\.test\.ts|relais|\.\.|@|!\[|http:\/\//);
    assert.ok(lignesDites.every((l) => !l.includes('\n')));
    const beaucoup = lignesDuReadyRouge({ bilans: [{ fichiers: Array.from({ length: FICHIERS_MAX + 3 }, (_, i) => ({ fichier: `apps/web/test/f${i}.test.ts`, etat: 'rouge' })) }] });
    assert.match(beaucoup.at(-1), /et 3 autre\(s\)/);
    assert.deepEqual(lignesDuReadyRouge({}), []);
  });

  test('[niveau 2] point 11 · l’attente, jouée avec un `gh` inventé, attend toute la CI et passe au commentaire l’exécution, l’étape et le fichier rouges', async () => {
    const apercu = jobs(readFileSync(join(RACINE, '.github/workflows/apercu.yml'), 'utf8')).get('attente').lignes;
    const étape = étapes(apercu).find((é) => /ready-rouge\.mjs "/.test(é.texte));
    const début = étape.lignes.findIndex((l) => /^ {8}run: \|/.test(l));
    const script = étape.lignes.slice(début + 1).map((l) => l.slice(10)).join('\n');
    const d = join(temporaire, 'attente');
    mkdirSync(join(d, 'bin'), { recursive: true });
    // `sleep` fait finir la CI : au premier passage, seule la garde a fini.
    writeFileSync(join(d, 'bin/sleep'), '#!/bin/sh\ntouch "$RUNNER_TEMP/finie"\n');
    writeFileSync(join(d, 'bin/gh'), `#!/bin/sh
case "$*" in
  *actions/runs/22/jobs*) echo '{"jobs":[{"name":"Tests : cœur","conclusion":"failure","steps":[{"name":"Tests au seuil 2","conclusion":"failure"}]}]}' ;;
  *'run download 22'*) mkdir -p "$RUNNER_TEMP/rouges/bilans/bilan-coeur"; echo '{"fichiers":[{"fichier":"packages/core/test/a.test.ts","etat":"rouge"}]}' > "$RUNNER_TEMP/rouges/bilans/bilan-coeur/coeur.bilan" ;;
  *actions/runs/99*) echo 2026-01-01T00:00:00Z ;;
  *validation.yml*) echo '11 completed success Validation|https://exemple.invalid/11' ;;
  *ci.yml*) [ -f "$RUNNER_TEMP/finie" ] && echo '22 completed failure CI et livraison|https://exemple.invalid/22' || echo '22 in_progress - CI et livraison|https://exemple.invalid/22' ;;
  *) exit 1 ;;
esac
`);
    for (const x of ['sleep', 'gh']) chmodSync(join(d, 'bin', x), 0o755);
    const env = { ...process.env, PATH: `${join(d, 'bin')}:${process.env.PATH}`, RUNNER_TEMP: d, GITHUB_OUTPUT: join(d, 'sortie'), GITHUB_STEP_SUMMARY: join(d, 'resume'), GITHUB_RUN_ID: '99', GH_REPO: 'a/b', NUMERO: '1', SHA: 'a'.repeat(40) };
    const r = await lancer('bash', ['-c', script], { cwd: RACINE, env });
    assert.notEqual(r.code, 0, r.sortie);
    assert.ok(existsSync(join(d, 'finie')), 'elle a attendu la fin de la CI');
    const dit = readFileSync(join(d, 'sortie'), 'utf8');
    assert.match(dit, /« CI et livraison » : failure — https:\/\/exemple\.invalid\/22/, dit + r.sortie);
    assert.match(dit, /job « Tests : cœur » : rouge à l'étape « Tests au seuil 2 »/);
    assert.match(dit, /^- `packages\/core\/test\/a\.test\.ts`$/m);
  });
});
