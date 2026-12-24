/**
 * Harnais d'audit de #267 : l'outil de test ne lance pas un fichier dont tous les tests, lus sans
 * l'exécuter, sont au-dessus du seuil ; au moindre doute, il le lance (D83). Tests du codeur, tous retenus
 * par l'auditeur au niveau 2 : jouer moins que ce qu'une règle dit de jouer est un cas faux. La
 * lecture se vérifie sur des textes inventés, le lancement dans un petit dépôt inventé, sous node comme
 * sous vitest. Hors registre.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, test } from 'node:test';
import { lireLAttestation } from './attestation.mjs';
import { RACINE } from './gardes.mjs';
import { lireAuSeuil } from './tests-au-seuil.mjs';

let dossierTemporaire;
const temporaire = () => (dossierTemporaire ??= mkdtempSync(join(tmpdir(), 'au-seuil-267-')));
after(() => {
  if (dossierTemporaire) rmSync(dossierTemporaire, { recursive: true, force: true });
});

let compteur = 0;
/** Écrit ce fichier de test, et ses modules, dans un dossier à lui ; rend ce que sa lecture en dit. */
function lu(corps, seuil, { entete = "import { describe, it, test } from 'vitest';\n", modules = {} } = {}) {
  const d = join(temporaire(), `lu-${++compteur}`);
  mkdirSync(d);
  for (const [f, t] of Object.entries(modules)) writeFileSync(join(d, f), t);
  writeFileSync(join(d, 'x.test.ts'), entete + corps);
  return lireAuSeuil(join(d, 'x.test.ts'), seuil);
}

describe('[niveau 2] #267 point 1 · un fichier dont tous les tests sont au-dessus du seuil se reconnaît', () => {
  test('la marque du test, ou celle de la suite la plus proche, à chaque seuil ; ses tests comptés tels qu’écrits', () => {
    const corps = "test('a [niveau 3]', () => {});\ndescribe('[niveau 2] s', () => {\n  it('b', () => {});\n  describe('t', () => { it.skip('c', () => {}); });\n});\nfor (const n of [1, 2]) test(`${n} [niveau 4]`, () => {});\n";
    assert.deepEqual([0, 1].map((s) => lu(corps, s)), [{ tests: 4, doute: null }, { tests: 4, doute: null }]);
    assert.notEqual(lu(corps, 2).doute, null);
    assert.notEqual(lu(corps, 3).doute, null);
  });

  test('un test au seuil, ou une marque au seuil écrite n’importe où, fait lancer le fichier', () => {
    assert.notEqual(lu("test('[niveau 3] a', () => {});\ntest('[niveau 1] b', () => {});", 1).doute, null);
    assert.notEqual(lu("describe('[niveau 1] s', () => { it('b', () => {}); });", 1).doute, null);
    assert.notEqual(lu("const cas = '[niveau 0] caché';\ntest('[niveau 3] a', () => {});", 0).doute, null);
  });

  test('au moindre doute de lecture, il se lance', () => {
    const doutes = {
      'sans marque': "test('a', () => {});",
      'titre calculé': "describe('[niveau 3] s', () => { for (const n of noms) test(n, () => {}); });",
      'titre en partie calculé après la marque': 'test(`[niveau 3] ${n}`, () => {});',
      'titre répété, formaté après la marque': "test.each(cas)('[niveau 3] %s', () => {});",
      'titre assemblé': "test('[niveau 3] a' + suite, () => {});",
      'marque calculée': 'test(`a [niveau ${n}]`, () => {});',
      'marque échappée': "describe('[niveau 3]', () => { test('\\u005bniveau 0]', () => {}); });",
      'exécuteur passé en valeur': "test('[niveau 3] a', () => {});\ncas(it);",
      'exécuteur étendu': "test('[niveau 3] a', () => {});\nconst t = test.extend({});",
      'aucun test écrit': 'console.log(1);',
      'un texte qui ne se découpe pas': "test('[niveau 3] a', () => {});\n}",
      'module introuvable': "import './absent.js';\ntest('[niveau 3] a', () => {});",
    };
    for (const [quoi, corps] of Object.entries(doutes)) assert.notEqual(lu(corps, 0).doute, null, quoi);
    const a = "test('[niveau 3] a', () => {});";
    for (const entete of ["import { test as cas, test } from 'vitest';\n", "import * as v from 'vitest';\nimport { test } from 'vitest';\n", "const { test } = await import('vitest');\n", '']) assert.notEqual(lu(a, 0, { entete }).doute, null, entete);
  });

  test('un module importé, même de proche en proche, qui peut inscrire un test fait lancer le fichier ; un module qui n’en tire que des outils, non', () => {
    const a = "import './un.js';\ntest('[niveau 3] a', () => {});";
    const un = "import './deux.js';\n";
    assert.notEqual(lu(a, 0, { modules: { 'un.ts': un, 'deux.ts': "import { it } from 'vitest';\nit('caché', () => {});\n" } }).doute, null);
    assert.deepEqual(lu(a, 0, { modules: { 'un.ts': un, 'deux.ts': "import { expect, vi } from 'vitest';\n// un commentaire sur « test » de 'node:test'\n" } }), { tests: 1, doute: null });
  });
});

// ─── Le lanceur, dans un dépôt inventé ──────────────────────────────────────────────────────────

const NOTE = (quoi) => `import { appendFileSync } from 'node:fs';\nappendFileSync(process.env.TEMOIN_267, 'chargé ${quoi}\\n');\nconst note = (t) => () => appendFileSync(process.env.TEMOIN_267, '${quoi}:' + t + '\\n');\n`;
/** `bas` a un test de niveau 0, `mixte` de 1 et 3, `haut` de 3 seulement, dont un écrit dans une boucle. */
const FICHIERS = {
  bas: "test('[niveau 0] b0', note('b0'));\n",
  mixte: "test('[niveau 1] m1', note('m1'));\ntest('[niveau 3] m3', note('m3'));\n",
  haut: "describe('[niveau 3] haut', () => {\n  test('h3', note('h3'));\n  for (const n of [1, 2]) test(`${n} [niveau 4]`, note('h4' + n));\n});\n",
};
const JOUES = { 0: ['bas:b0'], 1: ['bas:b0', 'mixte:m1'], 2: ['bas:b0', 'mixte:m1'], 3: ['bas:b0', 'haut:h3', 'mixte:m1', 'mixte:m3'], 4: ['bas:b0', 'haut:h3', 'haut:h41', 'haut:h42', 'mixte:m1', 'mixte:m3'] };
const PAQUETS = { node: { dossier: 'packages/core', executeur: 'node --test', module: 'node:test' }, vitest: { dossier: 'apps/web', executeur: 'vitest run', module: 'vitest' } };

function depotInvente() {
  const depot = join(temporaire(), `depot-${++compteur}`);
  const temoin = `${depot}.temoin`;
  const env = { ...process.env, TEMOIN_267: temoin, GIT_AUTHOR_NAME: 'Tests 267', GIT_AUTHOR_EMAIL: 'tests@exemple.invalid', GIT_COMMITTER_NAME: 'Tests 267', GIT_COMMITTER_EMAIL: 'tests@exemple.invalid' };
  for (const k of Object.keys(env)) if (k === 'NODE_TEST_CONTEXT' || k.startsWith('VITEST') || k.startsWith('TIRELIRE_') || /^GIT_(DIR|WORK_TREE|INDEX_FILE)$/.test(k)) delete env[k];
  const ecrire = (f, t) => {
    mkdirSync(dirname(join(depot, f)), { recursive: true });
    writeFileSync(join(depot, f), t);
  };
  cpSync(join(RACINE, '.githooks'), join(depot, '.githooks'), { recursive: true });
  for (const f of readdirSync(join(RACINE, 'packages/gardes'))) if (/\.mjs$/.test(f) && !/\.test\.mjs$/.test(f)) cpSync(join(RACINE, 'packages/gardes', f), join(depot, 'packages/gardes', f));
  for (const { dossier, executeur, module } of Object.values(PAQUETS)) {
    ecrire(`${dossier}/package.json`, JSON.stringify({ name: `f-${dossier.split('/')[1]}`, private: true, type: 'module', scripts: { test: `node ../../packages/gardes/lanceur.mjs ${executeur}` } }));
    for (const [f, corps] of Object.entries(FICHIERS)) ecrire(`${dossier}/test/${f}.test.mjs`, `${NOTE(f)}import { describe, test } from '${module}';\n${corps}`);
  }
  ecrire('pnpm-workspace.yaml', 'packages: []\n');
  ecrire('.gitignore', 'node_modules\n');
  const git = (...a) => execFileSync('git', ['-c', 'commit.gpgsign=false', ...a], { cwd: depot, env, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  git('checkout', '-q', '-b', 'codage/998-invente');
  execFileSync('node', [join(RACINE, '.githooks/extraire.mjs'), RACINE, depot], { env });
  /** Lance l'outil de test d'un paquet ; rend la sortie, le détail, les tests joués et les fichiers chargés. */
  const tester = (sorte, ...args) =>
    new Promise((fini) => {
      writeFileSync(temoin, '');
      const p = spawn('pnpm', ['--dir', join(depot, PAQUETS[sorte].dossier), 'run', 'test', ...args], { cwd: depot, env, stdio: ['ignore', 'pipe', 'pipe'] });
      let sortie = '';
      p.stdout.on('data', (d) => (sortie += d));
      p.stderr.on('data', (d) => (sortie += d));
      p.on('close', (code) => {
        const notes = readFileSync(temoin, 'utf8').split('\n').filter(Boolean);
        const detail = sortie.match(/attestation : détail : (.+)$/m)?.[1].trim();
        fini({
          code,
          sortie,
          detail: detail && existsSync(detail) ? readFileSync(detail, 'utf8') : '',
          joues: notes.filter((n) => !n.startsWith('chargé ')).sort(),
          charges: notes.filter((n) => n.startsWith('chargé ')).map((n) => n.slice(7)).sort(),
        });
      });
    });
  const attestes = () => {
    try {
      const { attestation } = lireLAttestation(git('log', '-1', '--format=%B', 'refs/attestations/codage/998-invente'));
      return attestation.verts.map((v) => v.fichier.split('/').at(-1).split('.')[0]).sort();
    } catch {
      return [];
    }
  };
  return { depot, git, ecrire, tester, attestes, oublier: () => git('update-ref', '-d', 'refs/attestations/codage/998-invente') };
}

describe('[niveau 2] #267 points 1 à 3 · le lancement', { concurrency: true }, () => {
  for (const sorte of Object.keys(PAQUETS)) {
    test(`${sorte} : à chaque seuil, les mêmes tests se jouent, et un fichier sans test au seuil ne se charge pas ; il se dit, ses tests se comptent, il ne s’atteste pas`, async () => {
      const d = depotInvente();
      for (const seuil of [0, 1, 2, 3, 4]) {
        d.oublier();
        const r = await d.tester(sorte, String(seuil));
        assert.equal(r.code, 0, r.sortie);
        assert.deepEqual(r.joues, JOUES[seuil], `seuil ${seuil}\n${r.sortie}`);
        const charges = [...new Set(JOUES[seuil].map((j) => j.split(':')[0]))];
        assert.deepEqual(r.charges, charges, `seuil ${seuil}, fichiers chargés`);
        assert.deepEqual(d.attestes(), charges, `seuil ${seuil}, fichiers attestés`);
        const non = 3 - charges.length;
        assert.match(r.sortie, new RegExp(`, seuil ${seuil} : vert — ${charges.length} joué\\(s\\), 0 sauté\\(s\\)${non ? `, ${non} non lancé\\(s\\) sans test au seuil` : ''}\\.`), r.sortie);
        // `haut` compte pour deux, tel qu'écrit, quand il ne se lance pas ; pour les tests de sa boucle sinon.
        const attendu = { 0: ['4', '4 dans 2'], 1: ['3', '2 dans 1'], 2: ['3', '2 dans 1'], 3: ['2', null], 4: ['0', null] }[seuil];
        assert.match(r.sortie, new RegExp(`seuil ${seuil} : ${attendu[0]} test\\(s\\) écarté\\(s\\)`), r.sortie);
        if (attendu[1]) assert.match(r.sortie, new RegExp(`dont ${attendu[1]} fichier\\(s\\) non lancé\\(s\\) faute de test au seuil, comptés tels qu'écrits`), r.sortie);
        else assert.doesNotMatch(r.sortie, /non lancé/);
        if (non) assert.match(r.detail, /non lancé\(s\), sans test à jouer au seuil \d : .*haut\.test\.mjs/);
      }
    });

    test(`${sorte} : un appel nommé lance tout fichier ; un ensemble sans test au seuil finit vert, rapport compris ; un fichier vert sur son empreinte et un autre sans test au seuil, de même`, async () => {
      const d = depotInvente();
      const { dossier } = PAQUETS[sorte];
      const nomme = await d.tester(sorte, '0', sorte === 'node' ? '--test-name-pattern=h3' : '-t=h3');
      assert.deepEqual(nomme.joues, ['haut:h3'], nomme.sortie);
      const premier = await d.tester(sorte, '0');
      assert.equal(premier.code, 0, premier.sortie);
      const second = await d.tester(sorte, '0');
      assert.deepEqual([second.code, second.charges], [0, []], second.sortie);
      assert.match(second.sortie, /vert — 0 joué\(s\), 1 sauté\(s\) \(1 attesté\(s\) vert\(s\)\), 2 non lancé\(s\) sans test au seuil\./, second.sortie);
      const rapport = join(temporaire(), `rapport-${++compteur}`);
      const bilan = `${rapport}.bilan`;
      const vide = await d.tester(sorte, '0', ...(sorte === 'node' ? ['--test-reporter=tap', `--test-reporter-destination=${rapport}`] : ['--reporter=json', `--outputFile.json=${rapport}`]), '--bilan', bilan, 'test/haut.test.mjs');
      assert.deepEqual([vide.code, vide.charges], [0, []], vide.sortie);
      assert.match(vide.sortie, /vert — 0 joué\(s\), 0 sauté\(s\), 1 non lancé\(s\) sans test au seuil\./, vide.sortie);
      assert.match(vide.sortie, /seuil 0 : 2 test\(s\) écarté\(s\)/);
      assert.ok(existsSync(rapport), 'le rapport demandé est écrit');
      assert.deepEqual(JSON.parse(readFileSync(bilan, 'utf8')).fichiers, [], dossier);
    });

    test(`${sorte} : un rouge reste rouge ; le fichier non lancé n’est ni rouge ni au bilan, avec ou sans attestation`, async () => {
      const d = depotInvente();
      d.ecrire(`${PAQUETS[sorte].dossier}/test/bas.test.mjs`, `import { test } from '${PAQUETS[sorte].module}';\ntest('[niveau 0] rouge', () => { throw new Error('non'); });\n`);
      for (const options of [[], ['--attestation', '/dev/null'], ['--attestation', '/dev/null', '--complet']]) {
        const bilan = join(temporaire(), `bilan-${++compteur}`);
        const r = await d.tester(sorte, '0', '--bilan', bilan, ...options);
        assert.equal(r.code, 1, r.sortie);
        assert.deepEqual(r.charges, [], r.sortie);
        assert.deepEqual(JSON.parse(readFileSync(bilan, 'utf8')).fichiers.map((f) => `${f.fichier.split('/').at(-1)} ${f.etat}`), ['bas.test.mjs rouge']);
        assert.match(r.sortie, /dont 4 dans 2 fichier\(s\) non lancé\(s\)/);
      }
    });
  }

  test('le bilan d’un crochet additionne les fichiers non lancés, et un ensemble où rien n’est à jouer y est vert', () => {
    const j = mkdtempSync(join(temporaire(), 'journaux-'));
    writeFileSync(join(j, 'plan'), 'coeur\t1\t0\t-\t\ngarde\t1\t0\t-\t\n');
    writeFileSync(join(j, 'lances'), 'coeur\tun\tnode\ncoeur\tdeux\tnode\ngarde\tg\tnode\n');
    const log = { un: '3 joué(s), 1 sauté(s) (1 base commune avec main), 2 non lancé(s) sans test au seuil', deux: '1 joué(s), 0 sauté(s), 4 non lancé(s) sans test au seuil', g: '0 joué(s), 0 sauté(s), 5 non lancé(s) sans test au seuil' };
    for (const [n, l] of Object.entries(log)) {
      writeFileSync(join(j, `${n}.log`), `attestation : ${n}, seuil 0 : vert — ${l}.\n`);
      writeFileSync(join(j, `${n}.code`), '0\n');
    }
    const sortie = execFileSync('node', [join(RACINE, '.githooks/attestation.mjs'), 'bilan', join(j, 'plan'), j, 'pré-commit', '-', '-', 'b', join(j, 'verts')], { cwd: RACINE, encoding: 'utf8' });
    assert.match(sortie, /cœur : joué au seuil 0 : vert — 4 joué\(s\), 1 sauté\(s\) \(1 base commune avec main\), 6 non lancé\(s\) sans test au seuil\./);
    assert.match(sortie, /garde : rien à jouer au seuil 0 : vert — 0 joué\(s\), 0 sauté\(s\), 5 non lancé\(s\) sans test au seuil\./);
  });
});
