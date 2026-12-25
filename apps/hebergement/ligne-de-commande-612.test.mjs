/**
 * Tests du codeur de #612 : l'archive de la ligne de commande, construite comme la CI la construit, ouverte hors de tout
 * clone, et comparée au clone. Ici, parce que cet ensemble de tests lit tout le dépôt : le cœur, la version de
 * l'application, les documents et les workflows. Les données sont inventées (D84).
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { commande, jouer as jouerLaCI } from '../../packages/gardes/workflow-a-blanc.mjs';

const ICI = import.meta.dirname;
const RACINE = path.resolve(ICI, '../..');
const COEUR = path.join(RACINE, 'packages/core');
const NOM = 'tirelire-ligne-de-commande';
const DATE = '2026-10-15';
const lire = (...c) => readFileSync(path.join(...c), 'utf8');
const sansReseau = ['--import', new URL('../../packages/gardes/sans-sortie.mjs', import.meta.url).href];
const requis = createRequire(path.join(COEUR, 'package.json'));

let tmp, ouverte, archive, donnees;

/** Construit l'archive dans `sortie`, pour l'environnement de CI donné. */
function assembler(sortie, env) {
  const p = spawnSync(process.execPath, ['--experimental-transform-types', '--no-warnings', 'assembler.mjs', sortie], {
    cwd: path.join(RACINE, 'apps/ligne-de-commande'),
    env: { PATH: process.env.PATH, ...env },
    encoding: 'utf8',
  });
  assert.equal(p.status, 0, p.stdout + p.stderr);
}

/** Lance l'archive comme un LLM la lance : `node`, sans aucune autre commande à portée, sans réseau. */
function lancer(args, { cwd = donnees, env = {}, programme = path.join(archive, 'tirelire.mjs') } = {}) {
  const p = spawnSync(process.execPath, [...sansReseau, programme, ...args], { cwd, env, encoding: 'utf8', maxBuffer: 1 << 28 });
  return { code: p.status, sortie: p.stdout, erreur: p.stderr };
}
/** Lance le clone comme son script `tirelire` le lance, dans le dossier `cwd` que pnpm garde. */
function duClone(args, { cwd = donnees } = {}) {
  const p = spawnSync(process.execPath, [...sansReseau, '--experimental-transform-types', '--no-warnings', '--import', './bin/resolution-ts.mjs', 'bin/tirelire.ts', ...args], {
    cwd: COEUR, env: { INIT_CWD: cwd }, encoding: 'utf8', maxBuffer: 1 << 28,
  });
  return { code: p.status, sortie: p.stdout, erreur: p.stderr };
}
/** Joue des commandes à la suite, par l'archive ou par le clone. */
function rejouer(commandes, clone) {
  const [avant, entree, options] = clone
    ? [['--experimental-transform-types', '--no-warnings', '--import', path.join(COEUR, 'bin/resolution-ts.mjs')], path.join(COEUR, 'bin/tirelire.ts'), { cwd: COEUR, env: { INIT_CWD: donnees } }]
    : [[], path.join(archive, 'tirelire.mjs'), { cwd: donnees, env: {} }];
  const p = spawnSync(process.execPath, [...sansReseau, ...avant, path.join(ICI, 'ligne-de-commande-612-rejeu.mjs'), entree], { ...options, input: JSON.stringify(commandes), encoding: 'utf8', maxBuffer: 1 << 29 });
  assert.equal(p.status, 0, p.stderr);
  return JSON.parse(p.stdout);
}
const json = (r) => (assert.equal(r.code, 0, r.erreur), JSON.parse(r.sortie));
/** Propose, puis valide ; rend ce que la validation a rendu. */
function ecrire(...args) {
  const p = json(lancer(args));
  assert.equal(p.written, false);
  const v = json(lancer([...args, '--valider', p.proposal]));
  assert.equal(v.written, true);
  return v;
}
/** Les commandes de l'aide : leur ligne d'appel. */
const commandesDe = (aide) => [...aide.matchAll(/^([a-z][a-z-]+) (.*)\n {2}Rend /gm)].map((m) => ({ nom: m[1], appel: m[2] }));

const RELEVE = 'Date;Libellé;Montant\n12/10/2026;CARTE LIBRAIRIE INVENTEE;-12,40\n13/10/2026;CARTE FLEURISTE INVENTE;-8,00\n';
const OFX = `OFXHEADER:100\nDATA:OFXSGML\nVERSION:102\n\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>EUR<BANKACCTFROM><BANKID>1<ACCTID>000123<ACCTTYPE>CHECKING</BANKACCTFROM><BANKTRANLIST><DTSTART>20261001<DTEND>20261031<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261014<TRNAMT>-5.00<FITID>A1<NAME>CARTE KIOSQUE INVENTE</STMTTRN></BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>\n`;

before(() => {
  tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'archive-612-')));
  assembler(path.join(tmp, 'construite'), { GITHUB_ACTIONS: 'true', GITHUB_REF: 'refs/heads/main', GITHUB_SHA: 'a1b2c3d4'.repeat(5) });
  ouverte = path.join(tmp, 'ouverte');
  donnees = path.join(tmp, 'donnees');
  mkdirSync(donnees);
  const z = spawnSync('unzip', ['-q', path.join(tmp, 'construite', `${NOM}.zip`), '-d', ouverte], { encoding: 'utf8' });
  assert.equal(z.status, 0, z.stderr);
  archive = path.join(ouverte, NOM);
  ecrire('remplacer-donnees', 'budget.sqlite', '--par-exemple');
  writeFileSync(path.join(donnees, 'releve.csv'), RELEVE);
  writeFileSync(path.join(donnees, 'releve.ofx'), OFX);
  const XLSX = requis('xlsx');
  const feuille = XLSX.utils.aoa_to_sheet([['Date', 'Libellé', 'Montant'], ['15/10/2026', 'CARTE MERCERIE INVENTEE', -3.5]]);
  writeFileSync(path.join(donnees, 'releve.xlsx'), XLSX.write({ SheetNames: ['a'], Sheets: { a: feuille } }, { type: 'buffer', bookType: 'xlsx' }));
});
after(() => rmSync(tmp, { recursive: true, force: true }));

describe('[niveau 4] #612 · l’archive de la ligne de commande', () => {
  test('1 · un seul dossier, qui se lance par `node` seul, sans rien d’autre ni réseau', () => {
    assert.deepEqual(readdirSync(ouverte), [NOM]);
    const r = lancer(['soldes', '--exemple', '--date', DATE], { cwd: ouverte, programme: `${NOM}/tirelire.mjs` });
    assert.equal(r.code, 0, r.erreur);
    assert.equal(r.erreur, '');
  });

  test('2 · un seul texte à lire en premier, et tout chemin qu’il donne, ou que donne l’aide, existe', () => {
    const premiers = readdirSync(archive).filter((f) => !f.endsWith('.mjs') && !f.endsWith('.wasm') && /premier/i.test(lire(archive, f).split('\n')[0]));
    assert.deepEqual(premiers, ['LISEZ-MOI.txt']);
    const texte = lire(archive, 'LISEZ-MOI.txt');
    assert.doesNotMatch(texte, /\{\{|undefined/);
    assert.match(texte, /Node 22 ou plus récent/);
    const { sortie: aide } = lancer(['aide']);
    for (const t of [texte, aide]) {
      assert.ok(t.includes('Version : Tirelire, version de développement : main, commit a1b2c3d.'));
      assert.match(t, /node tirelire-ligne-de-commande\/tirelire\.mjs aide/);
      assert.match(t, /consigne\.txt/);
      for (const [chemin] of t.matchAll(/(?<![\w<>./-])[\w/-]+\.(?:txt|md|mjs|wasm)\b/g))
        assert.ok(existsSync(path.join(chemin.startsWith(NOM) ? ouverte : archive, chemin)), `${chemin} n’est pas dans l’archive`);
    }
  });

  test('3 · la version est celle de l’application : le tag, la version forcée', async () => {
    const { texteVersion, versionConstruite } = await import('../web/src/lib/version.ts');
    for (const env of [{ GITHUB_ACTIONS: 'true', GITHUB_REF: 'refs/tags/v0.3' }, { GITHUB_ACTIONS: 'true', GITHUB_REF: 'refs/heads/main', TIRELIRE_VERSION: 'v0.3-8f3df4a' }]) {
      const sortie = path.join(tmp, 'version');
      assembler(sortie, env);
      const attendue = `Version : ${texteVersion(versionConstruite(env))}.`;
      assert.match(attendue, /v0\.3/);
      assert.ok(lire(sortie, NOM, 'LISEZ-MOI.txt').includes(attendue));
      assert.ok(lancer(['aide'], { programme: path.join(sortie, NOM, 'tirelire.mjs') }).sortie.includes(attendue));
    }
  });

  test('4 · les mêmes commandes et la même aide que le clone, au lieu près', () => {
    const [a, c] = [lancer(['aide']).sortie, duClone(['aide']).sortie];
    assert.deepEqual(commandesDe(a), commandesDe(c));
    assert.ok(commandesDe(a).length > 60);
    // Au lieu près : les deux aides ne diffèrent que par ce qui nomme le clone ou l'archive.
    const neutre = (t) => t.slice(t.indexOf('Les lectures rendent'))
      .replaceAll(/hors du clone( du dépôt)?( \(D84\))?|hors du dossier de l’archive/g, 'hors du lieu')
      .replaceAll(/dans le clone du dépôt|dans le dossier de l’archive/g, 'dans le lieu')
      .replaceAll(/que celui de ce clone|que celui de cette archive/g, 'que le sien')
      .replaceAll(/que lit le clone|que lit cette archive/g, 'lu')
      .replaceAll(/docs\/format-budget-json\.md|tirelire-ligne-de-commande\/format-budget-json\.md/g, 'le format');
    assert.equal(neutre(a), neutre(c));
  });

  test('4 · sur l’exemple et sur un même fichier, chaque lecture rend la même sortie et le même code que le clone', () => {
    const lectures = commandesDe(lancer(['aide']).sortie).filter((c) => c.appel.includes('--exemple'));
    assert.ok(lectures.length > 20);
    const commandes = lectures.flatMap(({ nom, appel }) => ['--exemple', 'budget.sqlite'].map((s) => [nom, s, ...(appel.includes('--date') ? ['--date', DATE] : [])]));
    commandes.push(['verifier-fichier', 'budget.sqlite'], ['reglages', 'budget.sqlite'], ['plan', 'absent.sqlite'], ['verifier-fichier', 'releve.csv'], ['operation', 'budget.sqlite', '--operation', 'inconnue']);
    const lieu = (rs) => rs.map((r) => ({ ...r, erreur: r.erreur.replace(/ L’aide : .*/, '') }));
    const [a, c] = [lieu(rejouer(commandes)), lieu(rejouer(commandes, true))];
    for (const [i, r] of a.entries()) assert.deepEqual(r, c[i], commandes[i].join(' '));
    assert.ok(a.filter((r) => r.code === 0).length > 40);
  });

  test('4 · une écriture se propose puis se valide ; CSV, Excel et OFX s’importent ; un paquet se fait et se reçoit', () => {
    copyFileSync(path.join(donnees, 'budget.sqlite'), path.join(donnees, 'a.sqlite'));
    ecrire('ajouter-compte', 'a.sqlite', '--nom', 'Livret inventé', '--genre', 'epargne', '--solde', '10000');
    const principal = 'acc-principal';
    ecrire('importer', 'a.sqlite', '--releve', 'releve.csv', '--compte-cible', principal);
    ecrire('importer', 'a.sqlite', '--releve', 'releve.xlsx', '--compte-cible', principal);
    ecrire('importer', 'a.sqlite', '--releve', 'releve.ofx', '--comptes', JSON.stringify({ '000123': principal }));
    const args = ['operations', 'a.sqlite', '--date', DATE, '--filtre', 'all'];
    const lues = lancer(args);
    for (const l of ['LIBRAIRIE', 'FLEURISTE', 'MERCERIE', 'KIOSQUE']) assert.ok(lues.sortie.includes(l), `${l} n’est pas importée`);
    assert.deepEqual(lues, duClone(args));

    // Le paquet : d'un fichier au même jeu, ouvert ailleurs par l'invitation du premier.
    json(lancer(['inviter', 'a.sqlite', '--sortie', 'invitation.txt']));
    copyFileSync(path.join(donnees, 'budget.sqlite'), path.join(donnees, 'b.sqlite'));
    ecrire('rejoindre', 'b.sqlite', '--invitation', 'invitation.txt');
    json(lancer(['faire-paquet', 'a.sqlite', '--sortie', 'paquet.json']));
    ecrire('recevoir-paquet', 'b.sqlite', '--paquet', 'paquet.json');
    assert.ok(lancer(['operations', 'b.sqlite', '--date', DATE, '--filtre', 'all']).sortie.includes('KIOSQUE'));
  });

  test('5 · un chemin relatif se lit depuis le dossier d’appel, même sous un pnpm ou un npm lancé ailleurs', () => {
    const r = lancer(['soldes', 'budget.sqlite', '--date', DATE], { env: { INIT_CWD: tmp } });
    assert.equal(r.code, 0, r.erreur);
  });

  test('6 · le dossier de l’archive ne reçoit ni ne donne aucune donnée ; un dossier voisin, si', () => {
    const [dedans, dejaLa] = ['x', 'LISEZ-MOI.txt'].map((f) => path.join(archive, f));
    const avant = readdirSync(archive);
    const gestes = [
      ['remplacer-donnees', dedans, '--par-rien'],
      ['sauvegarder', 'budget.sqlite', '--sortie', dedans],
      ['faire-paquet', 'a.sqlite', '--sortie', dedans],
      ['inviter', 'budget.sqlite', '--sortie', dedans],
      ['importer', 'budget.sqlite', '--releve', dejaLa],
      ['appliquer-budget', 'budget.sqlite', '--budget', dejaLa],
      ['rejoindre', dedans, '--invitation', 'invitation.txt'],
      ['rejoindre', 'budget.sqlite', '--invitation', dejaLa],
    ];
    for (const g of gestes) {
      const r = lancer(g);
      assert.equal(r.code, 2, `${g.join(' ')} : ${r.erreur}`);
      assert.match(r.erreur, /dans le dossier de l’archive : ce dossier se remplace à la mise à jour, et ce qui s’y trouve se perd\. .*hors du dossier de l’archive\.$/m);
      assert.equal(r.sortie, '');
    }
    assert.deepEqual(readdirSync(archive), avant);
    json(lancer(['sauvegarder', 'budget.sqlite', '--sortie', path.join(ouverte, 'voisin.sqlite')]));
    assert.ok(existsSync(path.join(ouverte, 'voisin.sqlite')));
  });

  test('7 · ni l’aide ni les textes ne parlent du clone ; un format d’une autre version dit quoi mettre à jour', async () => {
    const textes = { aide: lancer(['aide']).sortie, ...Object.fromEntries(readdirSync(archive).filter((f) => /\.(txt|md)$/.test(f) && f !== 'LICENCES.txt').map((f) => [f, lire(archive, f)])) };
    for (const [nom, t] of Object.entries(textes)) assert.deepEqual(t.match(/\bclones?\b|dépôt git|\bpnpm\b|\bskills?\b|docs\/|packages\/|apps\/|github|du dépôt\b(?! du relais)/gi), null, nom);
    assert.deepEqual(lire(archive, 'tirelire.mjs').match(/clone du dépôt|pnpm --silent|docs\/format/g), null);

    const recente = /prenez une archive plus récente de la ligne de commande/;
    const dit = (args) => {
      const r = lancer(args);
      assert.equal(r.code, 1, r.erreur);
      return r.erreur;
    };
    // Un fichier, l'état d'une instance, un paquet et un budget JSON d'une version à venir.
    const SQL = await requis('sql.js')();
    const base = new SQL.Database(readFileSync(path.join(donnees, 'budget.sqlite')));
    base.run("UPDATE meta SET value = '9999' WHERE key LIKE 'format_%'");
    writeFileSync(path.join(donnees, 'futur.sqlite'), base.export());
    assert.match(dit(['soldes', 'futur.sqlite']), recente);
    copyFileSync(path.join(donnees, 'budget.sqlite'), path.join(donnees, 'c.sqlite'));
    json(lancer(['appareil', 'c.sqlite', '--nom', 'essai']));
    const etat = path.join(donnees, 'c.sqlite.instance.json');
    writeFileSync(etat, JSON.stringify({ ...JSON.parse(readFileSync(etat, 'utf8')), version: 9999 }));
    assert.match(dit(['appareil', 'c.sqlite', '--nom', 'autre']), recente);
    writeFileSync(path.join(donnees, 'futur.json'), JSON.stringify({ ...JSON.parse(lire(donnees, 'paquet.json')), v: 9999, blob: 'AAAA' }));
    assert.match(dit(['recevoir-paquet', 'a.sqlite', '--paquet', 'futur.json']), recente);
    writeFileSync(path.join(donnees, 'futur-budget.json'), JSON.stringify({ format: 'tirelire-budget', version: 9999 }));
    assert.match(dit(['appliquer-budget', 'budget.sqlite', '--budget', 'futur-budget.json']), recente);
  });

  test('8, 9, 10, 11 et 14 · le format, les licences, aucune trace de la machine, une seule source de consigne', () => {
    assert.equal(lire(archive, 'format-budget-json.md'), lire(RACINE, 'docs/format-budget-json.md'));
    const licences = lire(archive, 'LICENCES.txt');
    for (const nom of ['sql.js', 'xlsx', '@noble/hashes']) assert.match(licences, new RegExp(`^${nom} [\\d.]+ — `, 'm'));
    assert.match(licences, /Apache License/);
    assert.deepEqual(readdirSync(archive).sort(), ['LICENCES.txt', 'LISEZ-MOI.txt', 'consigne.txt', 'format-budget-json.md', 'sql-wasm.wasm', 'tirelire.mjs']);
    for (const f of readdirSync(archive)) {
      const t = readFileSync(path.join(archive, f), 'latin1');
      for (const trace of [RACINE, tmp, process.env.HOME].filter((x) => x && x.length > 1)) assert.ok(!t.includes(trace), `${f} porte ${trace}`);
    }

    const [commune, seconde] = ['consigne-llm.txt', 'consigne-ligne-de-commande.txt'].map((f) => lire(COEUR, f));
    assert.equal(lire(archive, 'consigne.txt'), `${commune}\n${seconde}`);
    const skill = lire(RACINE, '.claude/skills/lire-ecrire-fichier/SKILL.md');
    const corps = skill.slice(skill.indexOf('\n# '));
    for (const f of ['consigne-llm.txt', 'consigne-ligne-de-commande.txt']) assert.ok(corps.includes(`packages/core/${f}`));
    const phrases = (t) => t.replace(/\s+/g, ' ').split(/(?<=[.:;]) /).filter((p) => p.length > 40);
    const plat = corps.replace(/\s+/g, ' ');
    assert.deepEqual(phrases(seconde).filter((p) => plat.includes(p)), []);
    // Le copilote n'embarque que la première.
    assert.ok(!lire(RACINE, 'apps/web/src/lib/copilote.ts').includes('consigne-ligne-de-commande'));
  });

  test('15 et 16 · construite à chaque push sur main sans rien publier, jointe à la release, qui l’attend', () => {
    const yaml = lire(RACINE, '.github/workflows/ci.yml');
    const evenement = (ref, inputs = {}) => ({ github: { event_name: 'push', ref, event: {} }, vars: {}, secrets: {}, inputs });
    const joués = (ref, inputs, échoue = () => false) => jouerLaCI(yaml, evenement(ref, inputs), échoue);
    const construit = (é) => commande(é).includes('@tirelire/ligne-de-commande assembler');
    const publie = (jobs) => jobs.flatMap((j) => j.joués).filter((é) => /action-gh-release/.test(é.texte));
    const main = joués('refs/heads/main');
    assert.equal(main.flatMap((j) => j.joués).filter(construit).length, 1);
    assert.equal(publie(main).length, 0);
    const job = main.find((j) => j.joués.some(construit));
    assert.ok(!job.joués.some((é) => /upload-artifact/.test(é.texte)));
    for (const [ref, inputs] of [['refs/tags/v0.3'], ['refs/heads/main', { version_forcee: true }]]) {
      const jobs = joués(ref, inputs);
      assert.equal(jobs.flatMap((j) => j.joués).filter(construit).length, 1);
      assert.ok(publie(jobs).some((é) => é.texte.includes(`${NOM}.zip`) && é.texte.includes('tirelire-hebergement.zip')));
      // Si elle ne se construit pas, la release ne sort pas.
      assert.equal(publie(joués(ref, inputs, construit)).length, 0);
    }
  });

  test('17 · depuis le clone, le même appel et les mêmes refus', () => {
    assert.ok(duClone(['aide']).sortie.includes('Appel, depuis la racine d’un clone du dépôt : pnpm --silent --dir packages/core run tirelire <commande> [arguments]\nCette aide : pnpm --silent --dir packages/core run tirelire aide\n\nLes lectures'));
    const p = path.join(RACINE, 'x.sqlite');
    assert.equal(duClone(['remplacer-donnees', p, '--par-rien']).erreur, `${p} est dans le clone du dépôt : aucun fichier de données ne s’y pose (D84). Rien n’a été écrit ; donnez un chemin hors du clone.\n`);
    const paquet = duClone(['sauvegarder', 'budget.sqlite', '--sortie', p]);
    assert.deepEqual([paquet.code, paquet.erreur], [2, `${p} est dans le clone du dépôt : une copie porte les données en clair, et ne se pose jamais dans le dépôt (D84). Rien n’a été écrit ; donnez un chemin hors du clone.\n`]);
  });
});
