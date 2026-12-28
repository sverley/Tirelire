// Harnais d'audit de #945, hors registre : niveaux 0, 2 et 4. Tests du codeur retenus et complétés.
// Ce qu'un aperçu dépose de l'archive de sa PR : `trier-apercu.sh`, joué hors ligne sur des
// archives inventées et sur le site réellement assemblé. Le dépôt lui-même se joue contre un vrai serveur
// FTP local, sauté si `lftp` ou `pyftpdlib` manquent, sauf avec `TIRELIRE_STRICT` (#59).
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { after, describe } from 'node:test';
import { fileURLToPath } from 'node:url';
import { demarrerServeurFtp } from './ftp-d-essai.mjs';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const RACINE = path.resolve(ICI, '../..');
const SERVEUR = ['.htaccess', '.ovhconfig', 'donnees/.htaccess', 'relais.config.exemple.php', 'relais.php'];
const lireDuServeur = (f) => readFileSync(path.join(ICI, 'serveur', f), 'utf8');

const lftp = spawnSync('lftp', ['--version'], { stdio: 'ignore' }).status === 0;
const pyftpdlib = spawnSync('python3', ['-c', 'import pyftpdlib'], { stdio: 'ignore' }).status === 0;
const raison = !lftp ? 'lftp absent' : !pyftpdlib ? 'pyftpdlib absent' : false;
const strict = Boolean(process.env.TIRELIRE_STRICT);

const bacs = [];
const nouveauBac = () => {
  const d = mkdtempSync(path.join(tmpdir(), 'tri-'));
  bacs.push(d);
  return d;
};
after(() => bacs.forEach((d) => rmSync(d, { recursive: true, force: true })));

function ecrire(racine, rel, contenu) {
  mkdirSync(path.dirname(path.join(racine, rel)), { recursive: true });
  writeFileSync(path.join(racine, rel), contenu);
}

/** Un site de PR ordinaire, avec les fichiers du serveur de la PR, tous modifiés par elle. */
const SITE = {
  'index.html': '<html>Tirelire</html>',
  'sw.js': '1',
  'manifest.webmanifest': '{}',
  'icon.svg': '<svg/>',
  'assets/index-neuf.js': '1',
  'assets/index-neuf.css': '',
  'assets/sql-wasm.wasm': '',
  'assets/workbox-window.prod.es5-abc.js': '1',
  ...Object.fromEntries(SERVEUR.map((f) => [f, `de la PR : ${f}`])),
};

function archiver(source) {
  const zip = path.join(nouveauBac(), 'tirelire-hebergement.zip');
  execFileSync('zip', ['-qry', zip, '.'], { cwd: source });
  return zip;
}

function trier(zip) {
  const site = path.join(nouveauBac(), 'site');
  const r = spawnSync('bash', [path.join(ICI, 'trier-apercu.sh'), zip, site], { encoding: 'utf8' });
  return { code: r.status, erreur: r.stderr, site };
}

/** Trie l'archive du site ordinaire, à laquelle s'ajoute `ajouts`. */
function trierAvec(ajouts, preparer = () => {}) {
  const source = nouveauBac();
  for (const [f, c] of Object.entries({ ...SITE, ...ajouts })) ecrire(source, f, c);
  preparer(source);
  return trier(archiver(source));
}

const fichiers = (d) => readdirSync(d, { recursive: true }).filter((f) => statSync(path.join(d, f)).isFile()).sort();

describe('[niveau 0] #945 · un aperçu ne dépose aucun fichier exécuté par le serveur venu de la PR', () => {
  test('le PHP et les réglages modifiés par la PR sont remplacés par ceux de main, le reste passe tel quel', () => {
    const { code, erreur, site } = trierAvec({});
    assert.equal(code, 0, erreur);
    assert.deepEqual(fichiers(site), Object.keys(SITE).sort());
    for (const f of fichiers(site)) assert.equal(readFileSync(path.join(site, f), 'utf8'), SERVEUR.includes(f) ? lireDuServeur(f) : SITE[f], f);
  });

  test('les fichiers du serveur que la PR retire sont là quand même', () => {
    const { code, erreur, site } = trierAvec({}, (source) => SERVEUR.forEach((f) => rmSync(path.join(source, f))));
    assert.equal(code, 0, erreur);
    assert.deepEqual(fichiers(site), Object.keys(SITE).sort());
  });

  /** Le fichier ajouté, et ce que le refus nomme s'il n'est pas le fichier lui-même. */
  const REFUSES = [
    ...['assets/porte.php', 'porte.PHP', 'porte.phtml', 'porte.phar', 'porte.cgi', 'porte.php.', 'assets/relais.php', 'relais.config.php'],
    ...['.user.ini', 'assets/.user.ini', 'assets/.htaccess', 'assets/.ovhconfig', '.cache.js'],
    ...['donnees/salon.jsonl', 'note.txt', 'LICENSE'],
    ...['x.php.js', 'x.PHP5.min.js', 'assets/x.phtml.css', 'x.cgi.html', 'Relais.php', 'donnees/relais.php', 'donnees/.user.ini'],
  ].map((f) => [f, f]);
  REFUSES.push(['porte.php/index.html', 'porte.php'], ['.cache/index.js', '.cache']);
  for (const [f, nomme] of REFUSES) {
    test(`refusé et nommé : ${f}`, () => {
      const { code, erreur } = trierAvec({ [f]: 'x' });
      assert.equal(code, 1);
      assert.ok(erreur.includes(` : ${nomme}\n`), erreur);
      assert.match(erreur, /rien n'est déposé/);
    });
  }

  test('refusés : un lien, un fichier du serveur devenu dossier, une archive sans page d’accueil ou illisible', () => {
    const lien = trierAvec({}, (source) => symlinkSync('index.html', path.join(source, 'assets/lien.js')));
    assert.equal(lien.code, 1);
    assert.match(lien.erreur, /assets\/lien\.js/);
    const dossier = trierAvec({}, (source) => {
      rmSync(path.join(source, 'relais.php'));
      ecrire(source, 'relais.php/a.js', '1');
    });
    assert.equal(dossier.code, 1);
    assert.match(dossier.erreur, / : relais\.php\n/);
    assert.equal(trierAvec({}, (source) => rmSync(path.join(source, 'index.html'))).code, 1);
    const faux = path.join(nouveauBac(), 'faux.zip');
    writeFileSync(faux, 'rien');
    assert.equal(trier(faux).code, 1);
  });

  test('trié puis déposé, l’aperçu sert le relais de main, même sur celui qu’une PR y avait posé', { skip: !strict && raison }, async () => {
    assert.equal(raison, false, `${raison}, alors que TIRELIRE_STRICT rend l'outil obligatoire`);
    const distant = nouveauBac();
    // Même taille que celui de main, et posé il y a une minute : le cas où seule la date fait remplacer.
    ecrire(distant, 'recette/pr-12/relais.php', 'x'.repeat(Buffer.byteLength(lireDuServeur('relais.php'))));
    const ilYAUneMinute = Date.now() / 1000 - 60;
    utimesSync(path.join(distant, 'recette/pr-12/relais.php'), ilYAUneMinute, ilYAUneMinute);
    const { site } = trierAvec({});
    const serveur = await demarrerServeurFtp(distant);
    try {
      const r = spawnSync('bash', [path.join(ICI, 'apercu.sh'), 'deposer'], {
        env: {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          SOURCE: site,
          NUMERO: '12',
          HOTE: `127.0.0.1:${serveur.port}`,
          UTILISATEUR: 'simon',
          MOTDEPASSE: 'secret',
          PROTOCOLE: 'ftp',
          TIRELIRE_DEV_FTP_DOSSIER: 'recette',
          TIRELIRE_DEV_SITE_URL: 'https://recette.exemple.test',
        },
        encoding: 'utf8',
        timeout: 60_000,
      });
      assert.equal(r.status, 0, r.stderr);
    } finally {
      await serveur.arreter();
    }
    const depose = path.join(distant, 'recette/pr-12');
    assert.deepEqual(fichiers(depose), fichiers(site));
    for (const f of SERVEUR) assert.equal(readFileSync(path.join(depose, f), 'utf8'), lireDuServeur(f), f);
  });

  test('le workflow ne dépose que ce que le tri a laissé passer', () => {
    const yaml = readFileSync(path.join(RACINE, '.github/workflows/depot-apercu.yml'), 'utf8').replace(/^\s*#.*$/gm, '');
    const tri = yaml.indexOf('bash apps/hebergement/trier-apercu.sh "$RUNNER_TEMP/archive/tirelire-hebergement.zip" "$site"');
    const depot = yaml.search(/SOURCE: \$\{\{ runner\.temp \}\}\/site\n[\s\S]*apercu\.sh deposer/);
    assert.ok(tri > 0 && depot > tri, 'le dépôt de l’aperçu n’est pas précédé du tri');
    assert.match(yaml, /site="\$RUNNER_TEMP\/site"/);
    assert.doesNotMatch(yaml, /\bunzip\b/, 'l’archive de la PR s’ouvre hors du tri');
  });
});

describe('[niveau 2] #945 · un aperçu ordinaire se dépose comme avant', () => {
  test('le site réellement assemblé passe', { timeout: 300_000 }, () => {
    // Une copie du dépôt : l'assemblage écrit dans `dist/`.
    const copie = nouveauBac();
    const suivis = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: RACINE, encoding: 'utf8', maxBuffer: 1 << 26 });
    for (const f of suivis.split('\0').filter((f) => f && existsSync(path.join(RACINE, f)))) {
      mkdirSync(path.dirname(path.join(copie, f)), { recursive: true });
      copyFileSync(path.join(RACINE, f), path.join(copie, f));
    }
    for (const d of ['.', 'apps/web', 'packages/core']) symlinkSync(path.join(RACINE, d, 'node_modules'), path.join(copie, d, 'node_modules'));
    const commit = 'a'.repeat(40);
    const r = spawnSync('node', ['assembler.mjs'], {
      cwd: path.join(copie, 'apps/hebergement'),
      env: { ...process.env, NODE_OPTIONS: '', TIRELIRE_BASE: '/pr-12/', TIRELIRE_COMMIT: commit },
      encoding: 'utf8',
    });
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    const { code, erreur, site } = trier(path.join(copie, 'apps/hebergement/tirelire-hebergement.zip'));
    assert.equal(code, 0, erreur);
    assert.deepEqual(fichiers(site), fichiers(path.join(copie, 'apps/hebergement/dist')));
    assert.match(readFileSync(path.join(site, 'index.html'), 'utf8'), new RegExp(`tirelire-commit" content="${commit}"`));
    for (const f of SERVEUR) assert.equal(readFileSync(path.join(site, f), 'utf8'), lireDuServeur(f), f);
  });
});

describe('[niveau 4] #945 · le journal du tri', () => {
  test('un nom qui porte un retour à la ligne n’écrit pas de ligne à lui dans le journal', () => {
    const { code, erreur } = trierAvec({ 'a\n::warning::b.php': 'x' });
    assert.equal(code, 1);
    assert.doesNotMatch(erreur, /^::/m);
  });
});
