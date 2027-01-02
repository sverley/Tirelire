/**
 * Harnais d'audit de #1090 : en attendant la clé du porteur, sans aucun secret, l'APK se publie signé par la
 * clé de test ; un réglage raté n'y retombe jamais ; la signature attendue se constate sur l'APK.
 * Composé des tests du codeur, complétés. Niveau 2 (D83), celui des mêmes règles dans le harnais de #914
 * (`publication-sure-914-harnais.test.mjs`), qui garde les cas de la clé de publication et, au niveau 0,
 * celui des secrets qui ne paraissent pas.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { RACINE } from './gardes.mjs';
import { jouer } from './workflow-a-blanc.mjs';

const CI = readFileSync(join(RACINE, '.github/workflows/ci.yml'), 'utf8').replace(/\r\n?/g, '\n');
const SIGNATURE = join(RACINE, 'apps/web/android/keystore/signature.sh');
const CLE_DE_TEST = join(RACINE, 'apps/web/android/keystore/tirelire-test.jks');
const NOMS = ['ANDROID_KEYSTORE_BASE64', 'ANDROID_KEYSTORE_PASSWORD', 'ANDROID_KEY_ALIAS', 'ANDROID_KEY_PASSWORD'];
const outils = ['keytool', 'openssl', 'bash'].filter((o) => spawnSync('sh', ['-c', `command -v ${o}`]).status !== 0);
const sansOutils = outils.length && !process.env.TIRELIRE_STRICT ? `outils absents : ${outils.join(', ')}` : false;

const dossiers = [];
const temporaire = () => {
  const d = mkdtempSync(join(tmpdir(), 'tirelire-1090-'));
  dossiers.push(d);
  return d;
};
after(() => dossiers.forEach((d) => rmSync(d, { recursive: true, force: true })));

const sansSecrets = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !NOMS.includes(k)));

/** Ce que donne `signature.sh cle` avec ces secrets : ce qu'il dit, ce qu'il rend, et s'il écrit une clé. */
function clé(donnés) {
  const d = temporaire();
  const env = { ...sansSecrets(), ...donnés, GITHUB_OUTPUT: join(d, 'sortie'), GITHUB_STEP_SUMMARY: join(d, 'resume') };
  const r = spawnSync('bash', [SIGNATURE, 'cle', join(d, 'cle')], { encoding: 'utf8', env });
  const lu = (f) => (existsSync(join(d, f)) ? readFileSync(join(d, f), 'utf8') : '');
  return { code: r.status, dit: r.stdout + r.stderr, sortie: lu('sortie').trim(), résumé: lu('resume'), écrite: existsSync(join(d, 'cle')) };
}

const autre = 'b'.repeat(64);
/** L'empreinte de la clé de test, calculée à part de `signature.sh`. */
function empreinteDeTest() {
  const pem = execFileSync('keytool', ['-exportcert', '-rfc', '-keystore', CLE_DE_TEST, '-storepass', 'tirelire-test', '-alias', 'tirelire'], { stdio: 'pipe' });
  const spki = execFileSync('openssl', ['pkey', '-pubin', '-outform', 'DER'], { input: execFileSync('openssl', ['x509', '-noout', '-pubkey'], { input: pem }) });
  return execFileSync('openssl', ['dgst', '-sha256', '-r'], { input: spki, encoding: 'utf8' }).split(' ')[0];
}
/** Un `apksigner` inventé, dans `d`, qui lit ces signataires sur l'APK. */
function apksigner(d, signataires, code = 0) {
  const lignes = signataires.map((e, i) => `echo 'Signer #${i + 1} public key SHA-256 digest: ${e}'\n`).join('');
  writeFileSync(join(d, 'apksigner'), `#!/bin/sh\n${lignes}exit ${code}\n`, { mode: 0o755 });
}

describe('[niveau 2] #1090 · la clé de test, sans aucun secret et dans ce cas seulement', { skip: sansOutils }, () => {
  test('point 1 : quatre secrets vides, comme GitHub les passe : publiable par la clé de test, et le résumé le dit', () => {
    const r = clé(Object.fromEntries(NOMS.map((n) => [n, ''])));
    assert.deepEqual([r.code, r.sortie, r.écrite], [0, 'publiable=oui\nsignature=test', false]);
    assert.match(r.résumé, /signé par la clé de test[\s\S]*publique[\s\S]*en attendant celle du porteur[\s\S]*keystore\/README\.md/);
  });

  test('point 3 : un, deux ou trois secrets sur quatre, quels qu’ils soient, ne retombent pas sur la clé de test', () => {
    for (let parmi = 1; parmi < 15; parmi++) {
      const donnés = Object.fromEntries(NOMS.map((n, i) => [n, parmi & (1 << i) ? `valeur-inventee-${i}` : '']));
      const r = clé(donnés);
      const cas = JSON.stringify(donnés);
      assert.deepEqual([r.code, r.sortie, r.écrite], [0, 'publiable=non', false], cas);
      assert.match(r.résumé, /sans APK/, cas);
      assert.deepEqual(NOMS.filter((n) => r.résumé.includes(`\`${n}\``)), NOMS.filter((n) => !donnés[n]), cas);
      assert.doesNotMatch(r.dit + r.résumé, /valeur-inventee/, cas);
    }
  });

  test('point 4 : l’APK est refusé quand sa clé n’est pas celle que le cas attend, seule', () => {
    const d = temporaire();
    const deTest = empreinteDeTest();
    const accepté = (attendue, signataires, code) => {
      apksigner(d, signataires, code);
      const args = [SIGNATURE, 'apk', 'x.apk', ...(attendue === undefined ? [] : [attendue])];
      return spawnSync('bash', args, { encoding: 'utf8', env: { ...process.env, PATH: `${d}:${process.env.PATH}` } }).status === 0;
    };
    assert.ok(accepté('test', [deTest]));
    assert.ok(accepté('publication', [autre]));
    assert.ok(!accepté('test', [autre]));
    assert.ok(!accepté('publication', [deTest]));
    for (const attendue of ['test', 'publication']) {
      assert.ok(!accepté(attendue, [deTest, autre]) && !accepté(attendue, [autre, deTest]), `deux clés, ${attendue}`);
      assert.ok(!accepté(attendue, []) && !accepté(attendue, [], 1), `sans signature, ${attendue}`);
    }
    for (const attendue of [undefined, '', 'autre']) assert.ok(!accepté(attendue, [autre]) && !accepté(attendue, [deTest]), String(attendue));
  });

  test('points 2 à 4, l’étape de construction jouée : Gradle ne reçoit la clé des secrets que pour une publication, et l’APK ne se transmet que signé par la clé attendue', () => {
    const ctx = { github: { event_name: 'push', ref: 'refs/tags/v0.9', event: {} }, inputs: {}, vars: {}, secrets: {}, needs: { 'cle-de-signature': { outputs: { publiable: 'oui' } } } };
    const étape = jouer(CI, ctx).find((j) => j.nom === 'android').joués.find((é) => /assembleRelease/.test(é.texte));
    const lignes = étape.texte.split('\n');
    const script = lignes.slice(lignes.findIndex((l) => /^ {8}run: \|$/.test(l)) + 1).filter((l) => !l.trim() || l.startsWith(' '.repeat(10))).map((l) => l.slice(10)).join('\n');
    assert.doesNotMatch(étape.texte, /^\s*TIRELIRE_KEYSTORE_FILE:/m);
    const deTest = empreinteDeTest();
    // Ce qu'a rendu l'étape « Clé de signature », la clé qui signe l'APK, et s'il se transmet. Vide : elle a
    // rendu `publiable=non` là où le job `cle-de-signature` avait dit oui.
    for (const [signature, signataire, transmis] of [
      ['test', deTest, true],
      ['publication', autre, true],
      ['test', autre, false],
      ['publication', deTest, false],
      ['', deTest, false],
      ['', autre, false],
    ]) {
      const d = temporaire();
      mkdirSync(join(d, 'keystore'));
      mkdirSync(join(d, 'app/build/outputs/apk/release'), { recursive: true });
      writeFileSync(join(d, 'app/build/outputs/apk/release/app-release.apk'), '');
      writeFileSync(join(d, 'gradlew'), '#!/bin/sh\nprintf "%s" "${TIRELIRE_KEYSTORE_FILE-absent}" > vu\n', { mode: 0o755 });
      copyFileSync(SIGNATURE, join(d, 'keystore/signature.sh'));
      copyFileSync(CLE_DE_TEST, join(d, 'keystore/tirelire-test.jks'));
      apksigner(d, [signataire]);
      const env = { ...process.env, PATH: `${d}:${process.env.PATH}`, RUNNER_TEMP: d, GITHUB_ENV: join(d, 'env'), TIRELIRE_VERSION_NAME: '0.9', SIGNATURE: signature };
      delete env.TIRELIRE_KEYSTORE_FILE;
      const r = spawnSync('bash', ['-e', '-c', script], { cwd: d, encoding: 'utf8', env });
      const cas = `« ${signature} », ${signataire === deTest ? 'clé de test' : 'autre clé'} : ${r.stderr}`;
      assert.equal(readFileSync(join(d, 'vu'), 'utf8'), signature === 'publication' ? `${d}/publication.p12` : 'absent', cas);
      assert.deepEqual([r.status === 0, existsSync(join(d, 'env')), existsSync(join(d, 'tirelire-0.9.apk'))], [transmis, transmis, transmis], cas);
    }
  });
});
