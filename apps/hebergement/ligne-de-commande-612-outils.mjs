// Pour les deux harnais de #612 (`ligne-de-commande-612-harnais.test.mjs`, `ligne-de-commande-612-textes-harnais.test.mjs`) :
// construit l'archive de la ligne de commande comme la CI la construit, l'ouvre hors de tout clone, et la lance à côté
// du clone. Ici, parce que cet ensemble de tests lit tout le dépôt. Les données sont inventées (D84).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before } from 'node:test';

const ICI = import.meta.dirname;
export const RACINE = path.resolve(ICI, '../..');
export const COEUR = path.join(RACINE, 'packages/core');
export const NOM = 'tirelire-ligne-de-commande';
export const DATE = '2026-10-15';
export const lire = (...c) => readFileSync(path.join(...c), 'utf8');
const sansReseau = ['--import', new URL('../../packages/gardes/sans-sortie.mjs', import.meta.url).href];
export const requis = createRequire(path.join(COEUR, 'package.json'));

/** Où l'archive est ouverte, ce qu'elle porte, et le dossier des données, à côté. */
export let tmp, ouverte, archive, donnees;

/** Construit l'archive dans `sortie`, pour l'environnement de CI donné. */
export function assembler(sortie, env) {
  const p = spawnSync(process.execPath, ['--experimental-transform-types', '--no-warnings', 'assembler.mjs', sortie], {
    cwd: path.join(RACINE, 'apps/ligne-de-commande'),
    env: { PATH: process.env.PATH, ...env },
    encoding: 'utf8',
  });
  assert.equal(p.status, 0, p.stdout + p.stderr);
}

/** Lance l'archive comme un LLM la lance : `node`, sans aucune autre commande à portée, sans réseau. */
export function lancer(args, { cwd = donnees, env = {}, programme = path.join(archive, 'tirelire.mjs') } = {}) {
  const p = spawnSync(process.execPath, [...sansReseau, programme, ...args], { cwd, env, encoding: 'utf8', maxBuffer: 1 << 28 });
  return { code: p.status, sortie: p.stdout, erreur: p.stderr };
}
/** Lance le clone comme son script `tirelire` le lance, dans le dossier `cwd` que pnpm garde. */
export function duClone(args, { cwd = donnees } = {}) {
  const p = spawnSync(process.execPath, [...sansReseau, '--experimental-transform-types', '--no-warnings', '--import', './bin/resolution-ts.mjs', 'bin/tirelire.ts', ...args], {
    cwd: COEUR, env: { INIT_CWD: cwd }, encoding: 'utf8', maxBuffer: 1 << 28,
  });
  return { code: p.status, sortie: p.stdout, erreur: p.stderr };
}
/** Joue des commandes à la suite, par l'archive ou par le clone. */
export function rejouer(commandes, clone) {
  const [avant, entree, options] = clone
    ? [['--experimental-transform-types', '--no-warnings', '--import', path.join(COEUR, 'bin/resolution-ts.mjs')], path.join(COEUR, 'bin/tirelire.ts'), { cwd: COEUR, env: { INIT_CWD: donnees } }]
    : [[], path.join(archive, 'tirelire.mjs'), { cwd: donnees, env: {} }];
  const p = spawnSync(process.execPath, [...sansReseau, ...avant, path.join(ICI, 'ligne-de-commande-612-outils-rejeu.mjs'), entree], { ...options, input: JSON.stringify(commandes), encoding: 'utf8', maxBuffer: 1 << 29 });
  assert.equal(p.status, 0, p.stderr);
  return JSON.parse(p.stdout);
}
export const json = (r) => (assert.equal(r.code, 0, r.erreur), JSON.parse(r.sortie));
/** Propose, puis valide ; rend ce que la validation a rendu. */
export function ecrire(...args) {
  const p = json(lancer(args));
  assert.equal(p.written, false);
  const v = json(lancer([...args, '--valider', p.proposal]));
  assert.equal(v.written, true);
  return v;
}
/** Les commandes de l'aide : leur ligne d'appel. */
export const commandesDe = (aide) => [...aide.matchAll(/^([a-z][a-z-]+) (.*)\n {2}Rend /gm)].map((m) => ({ nom: m[1], appel: m[2] }));

const RELEVE = 'Date;Libellé;Montant\n12/10/2026;CARTE LIBRAIRIE INVENTEE;-12,40\n13/10/2026;CARTE FLEURISTE INVENTE;-8,00\n';
const OFX = `OFXHEADER:100\nDATA:OFXSGML\nVERSION:102\n\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>EUR<BANKACCTFROM><BANKID>1<ACCTID>000123<ACCTTYPE>CHECKING</BANKACCTFROM><BANKTRANLIST><DTSTART>20261001<DTEND>20261031<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261014<TRNAMT>-5.00<FITID>A1<NAME>CARTE KIOSQUE INVENTE</STMTTRN></BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>\n`;

/** Construit l'archive et ses fichiers d'essai avant les tests du fichier qui l'appelle, et les retire après. */
export function preparer() {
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
    const XLSX = requis('@e965/xlsx');
    const feuille = XLSX.utils.aoa_to_sheet([['Date', 'Libellé', 'Montant'], ['', 'CARTE MERCERIE INVENTEE', -3.5]]);
    // Une date de type date, comme Excel l'écrit : le numéro de série du 15/10/2026 (#826).
    feuille.A2 = { t: 'n', v: 46310, z: 'm/d/yy' };
    writeFileSync(path.join(donnees, 'releve.xlsx'), XLSX.write({ SheetNames: ['a'], Sheets: { a: feuille } }, { type: 'buffer', bookType: 'xlsx' }));
  });
  after(() => rmSync(tmp, { recursive: true, force: true }));
}
