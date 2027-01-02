/**
 * Tests du codeur de #1090 : en attendant la clé du porteur, sans aucun secret, l'APK se publie signé par la
 * clé de test ; un réglage raté n'y retombe jamais ; la signature attendue se constate sur l'APK.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

function clé(donnés) {
  const d = temporaire();
  const env = { ...sansSecrets(), ...donnés, GITHUB_OUTPUT: join(d, 'sortie'), GITHUB_STEP_SUMMARY: join(d, 'resume') };
  const r = spawnSync('bash', [SIGNATURE, 'cle', join(d, 'cle')], { encoding: 'utf8', env });
  const lu = (f) => (existsSync(join(d, f)) ? readFileSync(join(d, f), 'utf8') : '');
  return { code: r.status, sortie: lu('sortie').trim(), résumé: lu('resume'), écrite: existsSync(join(d, 'cle')) };
}

describe('[niveau 4] #1090 · la clé de test, sans aucun secret et dans ce cas seulement', { skip: sansOutils }, () => {
  test('point 1 : quatre secrets vides, comme GitHub les passe : publiable par la clé de test, et le résumé le dit', () => {
    const r = clé(Object.fromEntries(NOMS.map((n) => [n, ''])));
    assert.deepEqual([r.code, r.sortie, r.écrite], [0, 'publiable=oui\nsignature=test', false]);
    assert.match(r.résumé, /signé par la clé de test[\s\S]*publique[\s\S]*en attendant celle du porteur[\s\S]*keystore\/README\.md/);
  });

  test('point 3 : un seul secret renseigné, quel qu’il soit, ne retombe pas sur la clé de test', () => {
    for (const nom of NOMS) {
      const r = clé({ [nom]: 'valeur-inventee' });
      assert.deepEqual([r.code, r.sortie, r.écrite], [0, 'publiable=non', false], nom);
      assert.match(r.résumé, /sans APK/);
    }
  });

  test('point 4 : l’APK est refusé quand sa clé n’est pas celle que le cas attend', () => {
    const d = temporaire();
    const pem = execFileSync('keytool', ['-exportcert', '-rfc', '-keystore', CLE_DE_TEST, '-storepass', 'tirelire-test', '-alias', 'tirelire'], { stdio: 'pipe' });
    const spki = execFileSync('openssl', ['pkey', '-pubin', '-outform', 'DER'], { input: execFileSync('openssl', ['x509', '-noout', '-pubkey'], { input: pem }) });
    const deTest = execFileSync('openssl', ['dgst', '-sha256', '-r'], { input: spki, encoding: 'utf8' }).split(' ')[0];
    const ligne = (e) => `Signer #1 public key SHA-256 digest: ${e}`;
    const autre = 'b'.repeat(64);
    const vérifie = (attendue, lignes, code = 0) => {
      writeFileSync(join(d, 'apksigner'), `#!/bin/sh\nprintf '%s\\n' ${lignes.map((l) => `'${l}'`).join(' ')}\nexit ${code}\n`, { mode: 0o755 });
      const args = [SIGNATURE, 'apk', 'x.apk', ...(attendue === undefined ? [] : [attendue])];
      return spawnSync('bash', args, { encoding: 'utf8', env: { ...process.env, PATH: `${d}:${process.env.PATH}` } }).status;
    };
    assert.equal(vérifie('test', [ligne(deTest)]), 0);
    assert.equal(vérifie('publication', [ligne(autre)]), 0);
    assert.notEqual(vérifie('test', [ligne(autre)]), 0);
    assert.notEqual(vérifie('test', [ligne(deTest), ligne(autre)]), 0);
    assert.notEqual(vérifie('test', ['DOES NOT VERIFY'], 1), 0);
    assert.notEqual(vérifie('test', ['']), 0);
    assert.notEqual(vérifie('publication', [ligne(autre), ligne(deTest)]), 0);
    for (const attendue of [undefined, '', 'autre']) assert.notEqual(vérifie(attendue, [ligne(autre)]), 0, String(attendue));
  });

  test('l’étape de construction ne donne à Gradle la clé des secrets qu’avec une clé de publication', () => {
    const ctx = { github: { event_name: 'push', ref: 'refs/tags/v0.9', event: {} }, inputs: {}, vars: {}, secrets: {}, needs: { 'cle-de-signature': { outputs: { publiable: 'oui' } } } };
    const étape = jouer(CI, ctx).find((j) => j.nom === 'android').joués.find((é) => /assembleRelease/.test(é.texte));
    const lignes = étape.texte.split('\n');
    const script = lignes.slice(lignes.findIndex((l) => /^ {8}run: \|$/.test(l)) + 1).filter((l) => !l.trim() || l.startsWith(' '.repeat(10))).map((l) => l.slice(10)).join('\n');
    assert.doesNotMatch(étape.texte, /^\s*TIRELIRE_KEYSTORE_FILE:/m);
    for (const signature of ['test', 'publication']) {
      const d = temporaire();
      mkdirSync(join(d, 'keystore'));
      mkdirSync(join(d, 'app/build/outputs/apk/release'), { recursive: true });
      writeFileSync(join(d, 'app/build/outputs/apk/release/app-release.apk'), '');
      writeFileSync(join(d, 'gradlew'), '#!/bin/sh\nprintf "%s" "${TIRELIRE_KEYSTORE_FILE-absent}" > vu\n', { mode: 0o755 });
      writeFileSync(join(d, 'keystore/signature.sh'), 'echo "$1 $3" > constat\n');
      const env = { ...process.env, RUNNER_TEMP: d, GITHUB_ENV: join(d, 'env'), TIRELIRE_VERSION_NAME: '0.9', SIGNATURE: signature };
      delete env.TIRELIRE_KEYSTORE_FILE;
      const r = spawnSync('bash', ['-e', '-c', script], { cwd: d, encoding: 'utf8', env });
      assert.equal(r.status, 0, r.stderr);
      assert.equal(readFileSync(join(d, 'vu'), 'utf8'), signature === 'test' ? 'absent' : `${d}/publication.p12`);
      assert.equal(readFileSync(join(d, 'constat'), 'utf8'), `apk ${signature}\n`);
    }
  });
});
