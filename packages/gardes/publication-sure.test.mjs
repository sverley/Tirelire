/**
 * #914, point 6, au deuxième tour : un registre qui refuse pour de bon, qui a écrit l'issue, et une
 * dépendance republiée sous un autre nom. Le reste du besoin est dans son harnais.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { AUTOMATE, MARQUE, TITRE, avisLivres, issueDesAvis, lireAudit, republieesDe, textesDeLAutomate } from './avis.mjs';
import { RACINE } from './gardes.mjs';

const dossiers = [];
after(() => dossiers.forEach((d) => rmSync(d, { recursive: true, force: true })));

const avis = (id, module_name, severity = 'high') => ({ github_advisory_id: id, module_name, severity, title: `Faille de ${module_name}`, url: `https://github.com/advisories/${id}`, vulnerable_versions: '<2', patched_versions: '>=2', findings: [{ version: '1.0.0', paths: [] }] });
const rapport = (...a) => ({ advisories: Object.fromEntries(a.map((x, i) => [i, x])) });
const erreur = (code, message) => ({ error: { code, message } });
/** Ce que rend `pnpm` 10.28 à une réponse d'erreur du registre. */
const réponse = (statut) => erreur('ERR_PNPM_AUDIT_BAD_RESPONSE', `The audit endpoint (at https://registre.invalid/-/npm/v1/security/audits) responded with ${statut}: voir 404 ou 503`);
const ABSENTE = erreur('ERR_PNPM_AUDIT_ENDPOINT_NOT_EXISTS', "The audit endpoint (at https://registre.invalid/-/npm/v1/security/audits) is doesn't exist.");

const VERROU_SANS = "lockfileVersion: '9.0'\n\npackages:\n\n  xlsx@0.18.5:\n    resolution: {integrity: sha512-AAAA}\n";
const VERROU_AVEC = "lockfileVersion: '9.0'\n\nimporters:\n\n  packages/core:\n    dependencies:\n      '@e965/xlsx':\n        specifier: 0.20.3\n        version: 0.20.3\n\npackages:\n\n  '@e965/xlsx@0.20.3':\n    resolution: {integrity: sha512-AAAA}\n\n  '@e965/xlsx-autre@1.0.0':\n    resolution: {integrity: sha512-AAAA}\n\nsnapshots:\n\n  '@e965/xlsx@0.20.3': {}\n";

const écrit = (login, plus) => ({ user: { login }, ...plus });
const issue = (login, body, number = 5) => écrit(login, { number, title: TITRE, body: `${MARQUE} ${body}` });

/**
 * Joue `avis.mjs` dans un dépôt inventé, avec un `pnpm` et une API inventés. `origine` : ce que rend
 * l'audit du projet jetable. Rend le code, ce qui est dit, ce qui est envoyé, et les projets jetables vus.
 */
async function nuit({ prod = rapport(), dev = rapport(), origine = rapport(), verrou = VERROU_SANS, issues = [], commentaires = [] }) {
  const d = mkdtempSync(join(tmpdir(), 'tirelire-914-'));
  dossiers.push(d);
  mkdirSync(join(d, 'bin'));
  mkdirSync(join(d, 'depot/packages/gardes'), { recursive: true });
  copyFileSync(join(RACINE, 'packages/gardes/avis.mjs'), join(d, 'depot/packages/gardes/avis.mjs'));
  writeFileSync(join(d, 'depot/pnpm-lock.yaml'), verrou);
  writeFileSync(join(d, 'depot/package.json'), '{"name":"depot"}');
  for (const [nom, x] of Object.entries({ '--prod': prod, '--dev': dev, origine })) writeFileSync(join(d, nom), JSON.stringify(x));
  writeFileSync(join(d, 'bin/pnpm'), `#!/bin/sh\nif grep -q '"depot"' package.json; then cat "${d}/$2"; else cat package.json >> "${d}/vus"; cat "${d}/origine"; fi\nexit 1\n`, { mode: 0o755 });
  writeFileSync(join(d, 'vus'), '');
  const envois = [];
  const api = createServer((q, r) => {
    let corps = '';
    q.on('data', (x) => (corps += x)).on('end', () => {
      if (q.method === 'POST') envois.push({ chemin: q.url, ...JSON.parse(corps) });
      r.end(JSON.stringify(q.method === 'POST' ? { number: 12 } : q.url.includes('/comments') ? commentaires : issues));
    });
  });
  await new Promise((f) => api.listen(0, '127.0.0.1', f));
  const env = { ...process.env, PATH: `${join(d, 'bin')}:${process.env.PATH}`, GH_TOKEN: 'jeton', GH_REPO: 'a/b', EXECUTION: 'adresse', GITHUB_API_URL: `http://127.0.0.1:${api.address().port}` };
  const r = await new Promise((f) => execFile('node', [join(d, 'depot/packages/gardes/avis.mjs')], { env }, (e, stdout, stderr) => f({ code: e?.code ?? 0, dit: stdout + stderr })));
  api.close();
  return { ...r, envois, vus: readFileSync(join(d, 'vus'), 'utf8') };
}

describe('[niveau 4] #914, point 6 · un registre injoignable se dit ; un registre qui refuse pour de bon rougit', () => {
  test('un registre injoignable n’est pas une panne ; un refus durable, un rapport illisible ou un verrou absent, si', () => {
    for (const passager of [erreur('ECONNREFUSED', 'request failed'), réponse(500), réponse(503), réponse(429), réponse(408)]) {
      assert.ok(lireAudit(JSON.stringify(passager)).injoignable, JSON.stringify(passager));
    }
    for (const durable of [ABSENTE, réponse(404), réponse(410), réponse(400), erreur('ERR_PNPM_AUDIT_NO_LOCKFILE', 'x')]) {
      assert.throws(() => lireAudit(JSON.stringify(durable)), /échoué/, JSON.stringify(durable));
    }
    assert.throws(() => lireAudit('pnpm: not found'), /lisible/);
  });

  test('de bout en bout : 410 et 404 font échouer le job, 503 non ; aucun n’ouvre d’issue', async () => {
    for (const [prod, rouge] of [[réponse(410), true], [ABSENTE, true], [réponse(503), false]]) {
      const n = await nuit({ prod });
      assert.deepEqual([n.code !== 0, n.envois], [rouge, []], n.dit);
      assert.match(n.dit, rouge ? /a échoué/ : /::warning::.*injoignable/);
    }
  });
});

describe('[niveau 4] #914, point 6 · un avis ne compte comme déjà nommé que par ce que l’automate a écrit', () => {
  test('l’issue d’un tiers, même titre et même marque, n’est pas la sienne', () => {
    assert.equal(issueDesAvis([issue('quelqu-un', ''), issue('github-actions', ''), { ...issue('x', ''), user: null }]), null);
    assert.equal(issueDesAvis([issue('quelqu-un', '', 3), issue(AUTOMATE, '', 8)]).number, 8);
  });

  test('le commentaire d’un tiers ne compte pas', () => {
    const commentaires = [écrit('quelqu-un', { body: 'GHSA-aaaa' }), écrit(AUTOMATE, { body: 'GHSA-cccc' })];
    assert.deepEqual(textesDeLAutomate(issue(AUTOMATE, 'GHSA-bbbb'), commentaires), [`${MARQUE} GHSA-bbbb`, 'GHSA-cccc']);
  });

  test('de bout en bout : un tiers ne fait taire un avis ni par une issue, ni par un commentaire', async () => {
    const prod = rapport(avis('GHSA-aaaa', 'livree'));
    const parIssue = await nuit({ prod, issues: [issue('quelqu-un', 'GHSA-aaaa')] });
    assert.deepEqual([parIssue.code, parIssue.envois.map((e) => e.chemin)], [0, ['/repos/a/b/issues']], parIssue.dit);
    const parCommentaire = await nuit({ prod, issues: [issue(AUTOMATE, '')], commentaires: [écrit('quelqu-un', { body: 'GHSA-aaaa' })] });
    assert.deepEqual([parCommentaire.code, parCommentaire.envois.map((e) => e.chemin)], [0, ['/repos/a/b/issues/5/comments']], parCommentaire.dit);
    const parLAutomate = await nuit({ prod, issues: [issue(AUTOMATE, '')], commentaires: [écrit(AUTOMATE, { body: 'GHSA-aaaa' })] });
    assert.deepEqual([parLAutomate.code, parLAutomate.envois], [0, []], parLAutomate.dit);
  });
});

describe('[niveau 4] #914, point 6 · une dépendance republiée se confronte aussi sous son nom d’origine', () => {
  test('elle se lit au fichier de verrouillage, à sa version, une fois ; absente, rien', () => {
    assert.deepEqual(republieesDe(VERROU_AVEC), [{ paquet: '@e965/xlsx', origine: 'xlsx', version: '0.20.3' }]);
    assert.deepEqual(republieesDe("  '@e965/xlsx@0.20.3(autre@1.0.0)':\n"), [{ paquet: '@e965/xlsx', origine: 'xlsx', version: '0.20.3' }]);
    assert.deepEqual(republieesDe(VERROU_SANS), []);
  });

  test('l’avis se rend sous le nom livré, et dit l’origine ; seul le paquet d’origine compte', () => {
    const [a, ...reste] = avisLivres(rapport(), rapport(), [{ paquet: '@e965/xlsx', rapport: rapport(avis('GHSA-xxxx', 'xlsx'), avis('GHSA-yyyy', 'cfb'), avis('GHSA-zzzz', 'xlsx', 'moderate')) }]);
    assert.deepEqual([a.id, a.module, a.origine, reste], ['GHSA-xxxx', '@e965/xlsx', 'xlsx', []]);
  });

  test('de bout en bout : republiée, l’avis de l’origine ouvre l’issue ; pas encore là, rien de plus ne se demande', async () => {
    const origine = rapport(avis('GHSA-xxxx', 'xlsx'));
    const avec = await nuit({ verrou: VERROU_AVEC, origine });
    assert.deepEqual([avec.code, avec.envois.length, JSON.parse(avec.vus).dependencies], [0, 1, { xlsx: '0.20.3' }], avec.dit);
    assert.match(avec.envois[0].body, /`@e965\/xlsx 1\.0\.0` \(republication de `xlsx`\) · gravité haute · .* · GHSA-xxxx/);
    const sans = await nuit({ verrou: VERROU_SANS, origine });
    assert.deepEqual([sans.code, sans.envois, sans.vus], [0, [], ''], sans.dit);
  });
});
