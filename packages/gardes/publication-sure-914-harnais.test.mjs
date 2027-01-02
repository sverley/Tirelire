/**
 * Harnais d'audit de #914 : ce qui se publie vient de nous, et ne laisse rien sortir du téléphone.
 * Composé des tests du codeur, complétés. La signature d'un APK publié, la sauvegarde d'Android, les
 * actions figées, les droits de la CI, les avis publics sur les dépendances livrées — ce dernier point
 * aussi dans `apps/web/test/dependances-livrees-914-harnais.test.ts`.
 *
 * Niveaux (D83) : 0 pour ce qui ne se rattrape pas, un secret qui paraît (point 1) ou une donnée qui sort
 * du téléphone (point 3) ; 2 pour les règles que l'issue pose (points 1, 4, 5 et 6). Rien n'y sort de la machine : `pnpm` et l'API de GitHub y sont joués en local.
 */
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { AUTOMATE, MARQUE, TITRE, avisLivres, issueDesAvis, lireAudit, republieesDe, suiteDesAvis, textesDeLAutomate } from './avis.mjs';
import { RACINE } from './gardes.mjs';
import { commande, jobs, jouer } from './workflow-a-blanc.mjs';

const lire = (chemin) => readFileSync(join(RACINE, chemin), 'utf8').replace(/\r\n?/g, '\n');
const CI = lire('.github/workflows/ci.yml');

const dossiers = [];
const temporaire = () => {
  const d = mkdtempSync(join(tmpdir(), 'tirelire-914-'));
  dossiers.push(d);
  return d;
};
after(() => dossiers.forEach((d) => rmSync(d, { recursive: true, force: true })));

// ─── Point 4 : les actions ───────────────────────────────────────────────────────────────────────

/** Les actions d'un workflow désignées autrement que par l'empreinte d'un commit et sa version en commentaire. */
function actionsNonFigées(yaml) {
  return yaml
    .split('\n')
    .filter((l) => !/^\s*#/.test(l))
    .map((l) => l.match(/(?:^|[\s{,])["']?uses["']?\s*:\s*(.*)$/)?.[1].trim())
    .filter((v) => v !== undefined)
    .filter((v) => !/^["']?\.\//.test(v) && !/^[\w.-]+(?:\/[\w.-]+)+@[0-9a-f]{40} # v\d+(?:\.\d+)*\b/.test(v));
}

describe('[niveau 2] #914, point 4 · chaque action est désignée par l’empreinte complète d’un commit', () => {
  test('aucun workflow du dépôt n’emploie une action désignée autrement', () => {
    const fichiers = readdirSync(join(RACINE, '.github'), { recursive: true }).map(String).filter((f) => /\.ya?ml$/.test(f) && !f.startsWith('ISSUE_TEMPLATE'));
    assert.ok(fichiers.length >= 11, 'les workflows ne se trouvent plus');
    assert.deepEqual(fichiers.flatMap((f) => actionsNonFigées(lire(join('.github', f))).map((v) => `${f} : ${v}`)), []);
  });

  test('témoins rouges : étiquette, branche, empreinte courte, sans version, image ; une action du dépôt passe', () => {
    const e = 'a'.repeat(40);
    for (const v of ['actions/checkout@v4', 'actions/checkout@main # v4.4.0', `actions/checkout@${e.slice(0, 7)} # v4.4.0`, `actions/checkout@${e}`, 'docker://alpine:3']) {
      assert.deepEqual(actionsNonFigées(`    steps:\n      - uses: ${v}`), [v]);
    }
    assert.equal(actionsNonFigées('      - { name: x, uses: actions/checkout@v4 }').length, 1);
    assert.deepEqual(actionsNonFigées(`      - uses: gradle/actions/setup-gradle@${e} # v4.4.3\n    uses: ./.github/workflows/ci.yml\n      # uses: a/b@v1`), []);
  });
});

// ─── Point 5 : les droits ────────────────────────────────────────────────────────────────────────

describe('[niveau 2] #914, point 5 · par défaut, un job de `ci.yml` ne fait que lire', () => {
  test('n’écrivent que les jobs qui posent un tag ou publient une release, et tous ceux-là', () => {
    assert.match(CI, /^permissions:\n {2}contents: read\n\n/m);
    const écrit = (lignes) => lignes.filter((l) => /^ {6}[a-z-]+: write\b/.test(l)).map((l) => l.trim().split(' #')[0]);
    const publie = /\/git\/refs\b|action-gh-release@/;
    for (const [nom, { lignes }] of jobs(CI)) {
      const attendu = lignes.some((l) => !/^\s*#/.test(l) && publie.test(l)) ? ['contents: write'] : [];
      assert.deepEqual(écrit(lignes), attendu, nom);
      assert.doesNotMatch(lignes.join('\n'), /write-all|permissions: *\{[^}]*write/, nom);
    }
  });
});

// ─── Point 3 : la sauvegarde d'Android ───────────────────────────────────────────────────────────

describe('[niveau 0] #914, point 3 · Android ne sauvegarde ni ne transfère rien de l’application', () => {
  test('la sauvegarde est refusée ; les règles d’extraction excluent chaque domaine, au nuage comme au transfert', () => {
    const main = 'apps/web/android/app/src/main';
    const manifeste = lire(`${main}/AndroidManifest.xml`);
    assert.match(manifeste, /android:allowBackup="false"/);
    assert.match(manifeste, /android:fullBackupContent="false"/);
    const nom = manifeste.match(/android:dataExtractionRules="@xml\/(\w+)"/)?.[1];
    const règles = lire(`${main}/res/xml/${nom}.xml`);
    assert.doesNotMatch(règles, /<include/);
    for (const voie of ['cloud-backup', 'device-transfer']) {
      const exclus = [...règles.match(new RegExp(`<${voie}>([\\s\\S]*?)</${voie}>`))[1].matchAll(/<exclude domain="(\w+)" path="\." \/>/g)].map((m) => m[1]);
      assert.deepEqual(exclus.sort(), ['database', 'device_database', 'device_file', 'device_root', 'device_sharedpref', 'external', 'file', 'root', 'sharedpref'], voie);
    }
  });
});

// ─── Point 1 : la signature ──────────────────────────────────────────────────────────────────────

const SIGNATURE = join(RACINE, 'apps/web/android/keystore/signature.sh');
const outils = ['keytool', 'openssl', 'bash'].filter((o) => spawnSync('sh', ['-c', `command -v ${o}`]).status !== 0);
const sansOutils = outils.length && !process.env.TIRELIRE_STRICT ? `outils absents : ${outils.join(', ')}` : false;

describe('[niveau 2] #914, point 1 · la clé des secrets ne signe l’APK que si elle n’est pas celle du dépôt', { skip: sansOutils }, () => {
  const MDP = 'motdepasse-invente-914';
  let secrets;
  const keytool = (...a) => execFileSync('keytool', a, { stdio: 'pipe' });
  const b64 = (f) => readFileSync(f).toString('base64');
  const CLE_DE_TEST = join(RACINE, 'apps/web/android/keystore/tirelire-test.jks');

  before(() => {
    const f = join(temporaire(), 'publication.p12');
    keytool('-genkeypair', '-keystore', f, '-storetype', 'PKCS12', '-storepass', MDP, '-keypass', MDP, '-alias', 'cle-inventee', '-keyalg', 'RSA', '-dname', 'CN=Essai', '-validity', '10');
    secrets = { ANDROID_KEYSTORE_BASE64: b64(f), ANDROID_KEYSTORE_PASSWORD: MDP, ANDROID_KEY_ALIAS: 'cle-inventee', ANDROID_KEY_PASSWORD: MDP };
  });

  /** Ce que donne `signature.sh cle` avec ces secrets : ce qu'il dit, et ce qu'il écrit. */
  function clé(donnés) {
    const d = temporaire();
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('ANDROID_KEY')));
    const r = spawnSync('bash', [SIGNATURE, 'cle', join(d, 'cle')], { encoding: 'utf8', env: { ...env, ...donnés, GITHUB_OUTPUT: join(d, 'sortie'), GITHUB_STEP_SUMMARY: join(d, 'resume') } });
    const lu = (f) => (existsSync(join(d, f)) ? readFileSync(join(d, f), 'utf8') : '');
    const dit = r.stdout + r.stderr + lu('resume') + lu('sortie');
    return { code: r.status, dit, publiable: lu('sortie').trim(), résumé: lu('resume'), écrite: existsSync(join(d, 'cle')) };
  }
  const refusée = (donnés, raison) => {
    const r = clé(donnés);
    assert.deepEqual([r.code, r.publiable, r.écrite], [0, 'publiable=non', false]);
    assert.match(r.résumé, raison);
    assert.match(r.résumé, /sans APK[\s\S]*apps\/web\/android\/keystore\/README\.md/);
  };

  test('une clé à nous : publiable', () => {
    const r = clé(secrets);
    assert.deepEqual([r.code, r.publiable, r.écrite, r.résumé], [0, 'publiable=oui\nsignature=publication', true, '']);
  });

  test('sans secret : la clé de test, dite au résumé ; si l’un des quatre manque : non, et le résumé nomme ceux qui manquent', () => {
    const r = clé({});
    assert.deepEqual([r.code, r.publiable, r.écrite], [0, 'publiable=oui\nsignature=test', false]);
    assert.match(r.résumé, /clé de test du dépôt, qui est publique[\s\S]*apps\/web\/android\/keystore\/README\.md/);
    for (const nom of Object.keys(secrets)) refusée({ ...secrets, [nom]: '' }, new RegExp(`non renseigné : \`${nom}\`\\.`));
  });

  test('la clé de test : non, même rangée dans un autre fichier, sous un autre nom', () => {
    refusée({ ANDROID_KEYSTORE_BASE64: b64(CLE_DE_TEST), ANDROID_KEYSTORE_PASSWORD: 'tirelire-test', ANDROID_KEY_ALIAS: 'tirelire', ANDROID_KEY_PASSWORD: 'tirelire-test' }, /clé de test du dépôt\./);
    const f = join(temporaire(), 'deguisee.p12');
    keytool('-importkeystore', '-noprompt', '-srckeystore', CLE_DE_TEST, '-srcstorepass', 'tirelire-test', '-srcalias', 'tirelire', '-destkeystore', f, '-deststoretype', 'PKCS12', '-deststorepass', MDP, '-destkeypass', MDP, '-destalias', 'cle-inventee');
    refusée({ ...secrets, ANDROID_KEYSTORE_BASE64: b64(f) }, /clé de test du dépôt\./);
  });

  test('[niveau 0] aucun secret ne paraît dans ce que le job écrit, clé acceptée, refusée ou qui ne s’ouvre pas', () => {
    const cas = [
      [secrets, /portent une clé de publication/],
      [{ ...secrets, ANDROID_KEY_PASSWORD: '' }, /non renseigné/],
      [{ ...secrets, ANDROID_KEYSTORE_PASSWORD: 'autre-invente' }, /ne s'ouvre pas/],
      [{ ...secrets, ANDROID_KEY_ALIAS: 'nom-absent' }, /ne s'ouvre pas/],
    ];
    for (const [donnés, attendu] of cas) {
      const { dit } = clé(donnés);
      assert.match(dit, attendu);
      for (const [nom, v] of Object.entries(donnés)) if (v) assert.ok(!dit.includes(v), `la valeur de ${nom} paraît`);
    }
  });

  test('une clé qui ne s’ouvre pas : non', () => {
    refusée({ ...secrets, ANDROID_KEYSTORE_BASE64: '%%%' }, /ne s'ouvre pas/);
    refusée({ ...secrets, ANDROID_KEYSTORE_PASSWORD: 'autre-invente' }, /ne s'ouvre pas/);
    refusée({ ...secrets, ANDROID_KEY_ALIAS: 'nom-absent' }, /ne s'ouvre pas/);
  });

  test('l’APK construit est refusé s’il n’est pas signé, ou l’est par la clé de test quand une autre est attendue', () => {
    const d = temporaire();
    const pem = keytool('-exportcert', '-rfc', '-keystore', CLE_DE_TEST, '-storepass', 'tirelire-test', '-alias', 'tirelire');
    const spki = execFileSync('openssl', ['pkey', '-pubin', '-outform', 'DER'], { input: execFileSync('openssl', ['x509', '-noout', '-pubkey'], { input: pem }) });
    const test = execFileSync('openssl', ['dgst', '-sha256', '-r'], { input: spki, encoding: 'utf8' }).split(' ')[0];
    const vérifie = (sortie, code = 0) => {
      writeFileSync(join(d, 'apksigner'), `#!/bin/sh\nprintf '%s\\n' '${sortie}'\nexit ${code}\n`, { mode: 0o755 });
      return spawnSync('bash', [SIGNATURE, 'apk', 'x.apk', 'publication'], { encoding: 'utf8', env: { ...process.env, PATH: `${d}:${process.env.PATH}` } }).status;
    };
    assert.equal(vérifie(`Signer #1 public key SHA-256 digest: ${'b'.repeat(64)}`), 0);
    assert.notEqual(vérifie(`Signer #1 public key SHA-256 digest: ${test}`), 0);
    assert.notEqual(vérifie('DOES NOT VERIFY', 1), 0);
    assert.notEqual(vérifie(''), 0);
  });
});

describe('[niveau 2] #914, point 1 · sans clé qui puisse le signer, la release sort sans APK', () => {
  const ctx = (publiable, forcée) => ({
    github: { event_name: forcée ? 'workflow_dispatch' : 'push', ref: forcée ? 'refs/heads/main' : 'refs/tags/v0.9', event: {} },
    inputs: forcée ? { version_forcee: true } : {},
    vars: {},
    secrets: {},
    needs: { 'cle-de-signature': { outputs: { publiable } } },
  });
  for (const forcée of [false, true]) {
    test(forcée ? 'à une version forcée' : 'à un tag', () => {
      const tournent = (publiable) => jouer(CI, ctx(publiable, forcée)).filter((j) => j.tourne).map((j) => j.nom);
      for (const publiable of ['non', '']) {
        const j = tournent(publiable);
        assert.ok(j.includes('publication') && j.includes('cle-de-signature'));
        assert.ok(!j.includes('android') && !j.includes('apk-de-la-release'));
      }
      assert.ok(['publication', 'android', 'apk-de-la-release'].every((n) => tournent('oui').includes(n)));
    });
  }

  test('l’APK ne se transmet qu’une fois sa signature constatée', () => {
    const étapes = jouer(CI, ctx('oui', false)).find((j) => j.nom === 'android').joués.map(commande);
    const construit = étapes.find((é) => /assembleRelease/.test(é));
    assert.ok(construit.indexOf('assembleRelease') < construit.indexOf('signature.sh apk') && construit.indexOf('signature.sh apk') < construit.indexOf('APK=$RUNNER_TEMP'));
  });

  test('[niveau 0] le journal d’une construction ratée ne sort, en commentaire, qu’expurgé des secrets', () => {
    // L'étape du commentaire, jouée : `gh` garde ce qu'on lui donne.
    const lignes = CI.split('\n');
    const début = lignes.findIndex((l) => l.includes('publier la fin du journal Gradle'));
    const run = lignes.findIndex((l, i) => i > début && /^ {8}run: \|$/.test(l));
    const script = [];
    for (const l of lignes.slice(run + 1)) {
      if (l.trim() && !l.startsWith(' '.repeat(10))) break;
      script.push(l.slice(10));
    }
    const d = temporaire();
    writeFileSync(join(d, 'gh'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    writeFileSync(join(d, 'gradle.log'), 'Failed to read key nom-invente from store\n    at a.b.C\nmot de passe : mdp-invente\n');
    const r = spawnSync('bash', ['-e', '-c', script.join('\n')], { encoding: 'utf8', env: { ...process.env, PATH: `${d}:${process.env.PATH}`, RUNNER_TEMP: d, SECRET_1: 'mdp-invente', SECRET_2: '', SECRET_3: 'nom-invente' } });
    assert.equal(r.status, 0, r.stderr);
    const commentaire = readFileSync(join(d, 'comment.md'), 'utf8');
    assert.match(commentaire, /Failed to read key «secret» from store\nmot de passe : «secret»/);
    assert.doesNotMatch(commentaire, /invente|a\.b\.C/);
  });
});

// ─── Point 6 : les avis publics ──────────────────────────────────────────────────────────────────

const avis = (id, module_name, severity = 'high', plus = {}) => ({ github_advisory_id: id, module_name, severity, title: `Faille de ${module_name}`, url: `https://github.com/advisories/${id}`, vulnerable_versions: '<2', patched_versions: '>=2', findings: [{ version: '1.0.0', paths: [] }], ...plus });
const rapport = (...a) => ({ advisories: Object.fromEntries(a.map((x, i) => [i, x])) });
const PROD = rapport(avis('GHSA-aaaa', 'livree', 'high', { patched_versions: '<0.0.0', title: 'Faille `x` de @quelqu-un' }), avis('GHSA-bbbb', 'livree', 'moderate'));
const DEV = rapport(avis('GHSA-cccc', 'svelte', 'critical'), avis('GHSA-dddd', 'vitest', 'critical'), avis('GHSA-eeee', 'workbox-build', 'high'), avis('GHSA-ffff', 'workbox-core', 'high'));

const erreur = (code, message) => ({ error: { code, message } });
/** Ce que rend `pnpm` 10.28 à une réponse d'erreur du registre. */
const réponse = (statut) => erreur('ERR_PNPM_AUDIT_BAD_RESPONSE', `The audit endpoint (at https://registre.invalid/-/npm/v1/security/audits) responded with ${statut}: voir 404 ou 503`);
const ABSENTE = erreur('ERR_PNPM_AUDIT_ENDPOINT_NOT_EXISTS', "The audit endpoint (at https://registre.invalid/-/npm/v1/security/audits) is doesn't exist.");

const VERROU_SANS = "lockfileVersion: '9.0'\n\npackages:\n\n  xlsx@0.18.5:\n    resolution: {integrity: sha512-AAAA}\n";
const VERROU_AVEC = "lockfileVersion: '9.0'\n\nimporters:\n\n  packages/core:\n    dependencies:\n      '@e965/xlsx':\n        specifier: 0.20.3\n        version: 0.20.3\n\npackages:\n\n  '@e965/xlsx@0.20.3':\n    resolution: {integrity: sha512-AAAA}\n\n  '@e965/xlsx-autre@1.0.0':\n    resolution: {integrity: sha512-AAAA}\n\nsnapshots:\n\n  '@e965/xlsx@0.20.3': {}\n";

const écrit = (login, plus) => ({ user: { login }, ...plus });
const issueDe = (login, body, number = 5) => écrit(login, { number, title: TITRE, body: `${MARQUE} ${body}` });

/**
 * Joue `avis.mjs` dans un dépôt inventé, avec un `pnpm` et une API inventés. `origine` : ce que rend
 * l'audit du projet jetable. Rend le code, ce qui est dit, ce qui est envoyé, et les projets jetables vus.
 */
async function nuit({ prod = rapport(), dev = rapport(), origine = rapport(), verrou = VERROU_SANS, issues = [], commentaires = [] }) {
  const d = temporaire();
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

describe('[niveau 2] #914, point 6 · une faille publiée dans une dépendance livrée ouvre une issue', () => {
  test('graves et livrées seulement : ni une gravité modérée, ni un outil du poste', () => {
    assert.deepEqual(avisLivres(PROD, DEV).map((a) => a.id), ['GHSA-aaaa', 'GHSA-cccc', 'GHSA-ffff']);
  });

  test('l’issue nomme l’avis ; ouverte, elle se complète de ce qu’elle ne nomme pas encore, et ne se redit pas', () => {
    const tous = avisLivres(PROD, DEV);
    const s = suiteDesAvis({ avis: tous, execution: 'adresse' });
    assert.deepEqual([s.action, s.titre], ['creer', TITRE]);
    assert.ok(s.corps.startsWith(MARQUE));
    assert.match(s.corps, /`livree 1\.0\.0` · gravité haute · `Faille x de @quelqu-un` · aucune version corrigée au registre npm · GHSA-aaaa/);
    const issue = { number: 4 };
    assert.deepEqual(suiteDesAvis({ avis: tous, issue, textes: [s.corps], execution: '' }), { action: 'rien' });
    const suite = suiteDesAvis({ avis: tous, issue, textes: ['GHSA-aaaa', 'GHSA-ffff'], execution: '' });
    assert.equal(suite.action, 'commenter');
    assert.ok(suite.corps.includes('GHSA-cccc') && !suite.corps.includes('GHSA-aaaa'));
  });

  test('l’issue d’une nuit rouge n’est pas la sienne', () => {
    const i = (number, title, body, plus) => écrit(AUTOMATE, { number, title, body, ...plus });
    const issues = [i(1, 'Suite rouge la nuit, sur main', '<!-- nuit : tests navigateur -->'), i(2, TITRE, 'sans marque'), i(3, TITRE, MARQUE, { pull_request: {} })];
    assert.equal(issueDesAvis(issues), null);
    assert.equal(issueDesAvis([...issues, i(9, TITRE, MARQUE), i(7, TITRE, MARQUE)]).number, 7);
  });

  test('de bout en bout : ouvre, complète, se tait ; et reste verte', async () => {
    const ouverte = await nuit({ prod: PROD, dev: DEV });
    assert.deepEqual([ouverte.code, ouverte.envois.length, ouverte.envois[0]?.chemin, ouverte.envois[0]?.title], [0, 1, '/repos/a/b/issues', TITRE], ouverte.dit);
    const complétée = await nuit({ prod: PROD, dev: DEV, issues: [issueDe(AUTOMATE, 'GHSA-aaaa')] });
    assert.deepEqual([complétée.code, complétée.envois.map((e) => e.chemin)], [0, ['/repos/a/b/issues/5/comments']], complétée.dit);
    const saine = await nuit({ prod: rapport(), dev: rapport(avis('GHSA-dddd', 'vitest', 'critical')) });
    assert.deepEqual([saine.code, saine.envois], [0, []], saine.dit);
    const panne = await nuit({ prod: { error: { code: 'ECONNREFUSED', message: 'refusé' } }, dev: {} });
    assert.deepEqual([panne.code, panne.envois], [0, []]);
    assert.match(panne.dit, /injoignable/);
  });

  test('le job de la nuit le joue, à part de la suite, sans rien d’autre à écrire que des issues', () => {
    const job = jobs(lire('.github/workflows/nuit.yml')).get('avis').lignes.join('\n');
    assert.match(job, /node packages\/gardes\/avis\.mjs/);
    assert.doesNotMatch(job, /needs:/);
    assert.deepEqual([...job.matchAll(/([a-z-]+): write/g)].map((m) => m[1]), ['issues']);
  });
});

describe('[niveau 2] #914, point 6 · un registre injoignable se dit ; un registre qui refuse pour de bon rougit', () => {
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

describe('[niveau 2] #914, point 6 · un avis ne compte comme déjà nommé que par ce que l’automate a écrit', () => {
  test('l’issue d’un tiers, même titre et même marque, n’est pas la sienne', () => {
    assert.equal(issueDesAvis([issueDe('quelqu-un', ''), issueDe('github-actions', ''), { ...issueDe('x', ''), user: null }]), null);
    assert.equal(issueDesAvis([issueDe('quelqu-un', '', 3), issueDe(AUTOMATE, '', 8)]).number, 8);
  });

  test('le commentaire d’un tiers ne compte pas', () => {
    const commentaires = [écrit('quelqu-un', { body: 'GHSA-aaaa' }), écrit(AUTOMATE, { body: 'GHSA-cccc' })];
    assert.deepEqual(textesDeLAutomate(issueDe(AUTOMATE, 'GHSA-bbbb'), commentaires), [`${MARQUE} GHSA-bbbb`, 'GHSA-cccc']);
  });

  test('de bout en bout : un tiers ne fait taire un avis ni par une issue, ni par un commentaire', async () => {
    const prod = rapport(avis('GHSA-aaaa', 'livree'));
    const parIssue = await nuit({ prod, issues: [issueDe('quelqu-un', 'GHSA-aaaa')] });
    assert.deepEqual([parIssue.code, parIssue.envois.map((e) => e.chemin)], [0, ['/repos/a/b/issues']], parIssue.dit);
    const parCommentaire = await nuit({ prod, issues: [issueDe(AUTOMATE, '')], commentaires: [écrit('quelqu-un', { body: 'GHSA-aaaa' })] });
    assert.deepEqual([parCommentaire.code, parCommentaire.envois.map((e) => e.chemin)], [0, ['/repos/a/b/issues/5/comments']], parCommentaire.dit);
    const parLAutomate = await nuit({ prod, issues: [issueDe(AUTOMATE, '')], commentaires: [écrit(AUTOMATE, { body: 'GHSA-aaaa' })] });
    assert.deepEqual([parLAutomate.code, parLAutomate.envois], [0, []], parLAutomate.dit);
  });
});

describe('[niveau 2] #914, point 6 · une dépendance republiée se confronte aussi sous son nom d’origine', () => {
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
