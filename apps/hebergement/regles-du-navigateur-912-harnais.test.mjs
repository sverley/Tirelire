/**
 * Harnais d'audit de #912 · point 3 : ce que `serveur/.htaccess` fait dire à Apache, à la racine et dans un aperçu `pr-<numéro>` posé dessous ;
 * et, sans `mod_headers`, le site servi comme avant. Vérifié sur un vrai Apache ; absent, sauté, sauf si
 * `TIRELIRE_STRICT` est posé, comme en CI : il échoue alors (#59).
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { get } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ici = path.dirname(new URL(import.meta.url).pathname);
const APACHE = ['/usr/sbin/apache2', '/usr/sbin/httpd'].find((c) => existsSync(c));
const MODULES = ['/usr/lib/apache2/modules', '/usr/lib64/httpd/modules', '/usr/libexec/apache2'].find((c) => existsSync(c));
const FICHIERS = { 'index.html': /^text\/html/, 'a.js': /^text\/javascript/, 'a.css': /^text\/css/, 'icon.svg': /^image\/svg\+xml/, 'a.wasm': /^application\/wasm/, 'manifest.webmanifest': /^application\/manifest\+json/ };
const strict = Boolean(process.env.TIRELIRE_STRICT);
const REGLES = ['content-security-policy', 'x-frame-options', 'x-content-type-options', 'referrer-policy', 'strict-transport-security', 'permissions-policy'];

const portLibre = () => new Promise((fin) => {
  const s = createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => fin(port));
  });
});
const lire = (port, chemin, https = true) => new Promise((fin, non) => {
  get({ host: '127.0.0.1', port, path: chemin, headers: https ? { 'x-forwarded-proto': 'https' } : {} }, (r) => {
    r.resume();
    r.on('end', () => fin({ statut: r.statusCode, entetes: r.headers, bruts: r.rawHeaders.filter((_, i) => i % 2 === 0).map((n) => n.toLowerCase()) }));
  }).on('error', non);
});

/** Un Apache sur le site d'essai, avec ou sans `mod_headers`. */
async function lancer(dossier, avecEntetes) {
  const port = await portLibre();
  const conf = path.join(dossier, `${port}.conf`);
  const charger = ['mpm_event', 'authz_core', 'mime', 'dir', 'rewrite', ...(avecEntetes ? ['headers'] : [])]
    .filter((m) => existsSync(path.join(MODULES, `mod_${m}.so`)))
    .map((m) => `LoadModule ${m}_module ${MODULES}/mod_${m}.so`);
  writeFileSync(path.join(dossier, 'mime.types'), 'text/html html\ntext/css css\n');
  writeFileSync(conf, [
    `ServerRoot ${dossier}`, `ServerName localhost`, `Listen 127.0.0.1:${port}`, `PidFile ${dossier}/${port}.pid`, `ErrorLog ${dossier}/${port}.log`,
    ...charger, 'TypesConfig mime.types', `DocumentRoot ${dossier}/site`, 'DirectoryIndex index.html',
    `<Directory ${dossier}/site>`, 'AllowOverride All', 'Require all granted', '</Directory>',
  ].join('\n'));
  const p = spawn(APACHE, ['-f', conf, '-X'], { stdio: 'ignore' });
  for (let i = 0; i < 200; i++) {
    if (await lire(port, '/').then(() => true, () => false)) return { port, arreter: () => p.kill('SIGKILL') };
    await new Promise((f) => setTimeout(f, 50));
  }
  p.kill('SIGKILL');
  throw new Error(`Apache ne répond pas : ${existsSync(`${dossier}/${port}.log`) ? readFileSync(`${dossier}/${port}.log`, 'utf8') : 'aucun journal'}`);
}

describe('[niveau 2] #912 · les en-têtes du serveur', { skip: !(APACHE && MODULES) && !strict && 'Apache absent' }, () => {
  let dossier, avec, sans;
  before(async () => {
    assert.ok(APACHE && MODULES, 'Apache absent, alors que TIRELIRE_STRICT le rend obligatoire');
    dossier = mkdtempSync(path.join(tmpdir(), 'tirelire-apache-'));
    for (const d of ['site', 'site/pr-12']) {
      mkdirSync(path.join(dossier, d), { recursive: true });
      cpSync(path.join(ici, 'serveur'), path.join(dossier, d), { recursive: true });
      for (const f of Object.keys(FICHIERS)) writeFileSync(path.join(dossier, d, f), '');
    }
    [avec, sans] = [await lancer(dossier, true), await lancer(dossier, false)];
  });
  after(() => {
    avec?.arreter();
    sans?.arreter();
    if (dossier) rmSync(dossier, { recursive: true, force: true, maxRetries: 5 });
  });

  for (const racine of ['/', '/pr-12/']) {
    test(`3 · chaque fichier, une fois chaque règle, et son type : ${racine}`, async () => {
      for (const [f, type] of [['', FICHIERS['index.html']], ...Object.entries(FICHIERS)]) {
        const { statut, entetes: e, bruts } = await lire(avec.port, racine + f);
        assert.equal(statut, 200, f);
        assert.match(e['content-type'], type, f);
        for (const r of REGLES) assert.equal(bruts.filter((n) => n === r).length, 1, `${f} : ${r}`);
        assert.equal(e['content-security-policy'], "frame-ancestors 'none'");
        assert.equal(e['x-frame-options'], 'DENY');
        assert.equal(e['x-content-type-options'], 'nosniff');
        assert.equal(e['referrer-policy'], 'no-referrer');
        assert.match(e['strict-transport-security'], /^max-age=\d{8,}$/, 'ni sous-domaines, ni préchargement');
        assert.match(e['permissions-policy'], /camera=\(self\)/);
        for (const c of ['microphone', 'geolocation', 'payment', 'usb']) assert.ok(e['permissions-policy'].includes(`${c}=()`), c);
        assert.doesNotMatch(e['permissions-policy'], /publickey|clipboard-write/);
      }
    });
  }

  test('3 · un refus et la redirection vers HTTPS les disent aussi', async () => {
    const refus = await lire(avec.port, '/donnees/x.jsonl');
    assert.equal(refus.statut, 403);
    const redirection = await lire(avec.port, '/', false);
    assert.equal(redirection.statut, 301);
    for (const { entetes } of [refus, redirection]) for (const r of REGLES) assert.ok(entetes[r], r);
  });

  test('3 · sans mod_headers, le site est servi comme avant', async () => {
    for (const racine of ['/', '/pr-12/'])
      for (const [f, type] of Object.entries(FICHIERS)) {
        const { statut, entetes } = await lire(sans.port, racine + f);
        assert.equal(statut, 200, f);
        assert.match(entetes['content-type'], type);
        for (const r of REGLES) assert.equal(entetes[r], undefined);
      }
  });
});
