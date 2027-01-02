// Construit l'archive de la ligne de commande (D105) : le moteur en un seul programme, sa consigne de travail,
// le format du budget JSON et les licences, dans un seul dossier qui ne demande que Node.
//   pnpm --filter @tirelire/ligne-de-commande assembler [dossier de sortie, `dist` par défaut]
//   TIRELIRE_VERSION=<nom> : le nom d'une version que la référence construite ne porte pas, comme pour l'application
//   (`apps/web/src/lib/version.ts`).
// Tout échec, archive comprise, fait échouer la construction : c'est une cible active (I9).
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { consigneAvecLesMots } from '../../packages/core/mots-de-l-ecran.ts';
import { texteVersion, versionConstruite } from '../web/src/lib/version.ts';

const ici = import.meta.dirname;
const racine = path.resolve(ici, '../..');
const coeur = path.join(racine, 'packages/core');
const NOM = 'tirelire-ligne-de-commande';
const NODE = 22;

const sortie = path.resolve(process.argv[2] ?? path.join(ici, 'dist'));
const dossier = path.join(sortie, NOM);
const zip = path.join(process.argv[2] ? sortie : ici, `${NOM}.zip`);

const lire = (...chemin) => readFileSync(path.join(...chemin), 'utf8');
const ecrire = (nom, texte) => writeFileSync(path.join(dossier, nom), texte);

function commitLocal() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: racine, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return undefined;
  }
}
const version = texteVersion(versionConstruite(process.env, commitLocal));

rmSync(dossier, { recursive: true, force: true });
rmSync(zip, { force: true });
mkdirSync(dossier, { recursive: true });

// La condition `tirelire-archive` prend, dans le cœur, les mots et la machine de l'archive (`#lieu`, `#machine`).
const { metafile } = await build({
  absWorkingDir: racine,
  entryPoints: ['packages/core/bin/tirelire.ts'],
  outfile: path.join(dossier, 'tirelire.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: `node${NODE}`,
  conditions: ['tirelire-archive'],
  define: { __TIRELIRE_VERSION__: JSON.stringify(version) },
  // Sans espaces ni commentaires, donc sans le chemin d'aucune source ; les noms restent lisibles dans une erreur.
  minifyWhitespace: true,
  legalComments: 'none',
  charset: 'utf8',
  // sql.js se dit en CommonJS : `require`, et le dossier où sql.js cherche son module.
  banner: {
    js: "import{createRequire as __creer}from'node:module';const require=__creer(import.meta.url),__dirname=import.meta.dirname,__filename=import.meta.filename;",
  },
  metafile: true,
  logLevel: 'warning',
});

const requis = createRequire(path.join(coeur, 'package.json'));
copyFileSync(requis.resolve('sql.js/dist/sql-wasm.wasm'), path.join(dossier, 'sql-wasm.wasm'));

// Les mots de l'écran viennent du glossaire (D111), comme pour le copilote.
ecrire('consigne.txt', `${consigneAvecLesMots(lire(coeur, 'consigne-llm.txt'), lire(racine, 'docs/glossaire.md'))}\n${lire(coeur, 'consigne-ligne-de-commande.txt')}`);
copyFileSync(path.join(racine, 'docs/format-budget-json.md'), path.join(dossier, 'format-budget-json.md'));
const valeurs = { VERSION: version, NODE: String(NODE), DOSSIER: NOM, APPEL: `node ${NOM}/tirelire.mjs` };
ecrire('LISEZ-MOI.txt', lire(ici, 'LISEZ-MOI.txt').replace(/\{\{(\w+)\}\}/g, (_, v) => {
  if (!(v in valeurs)) throw new Error(`LISEZ-MOI.txt : « ${v} » n'a pas de valeur.`);
  return valeurs[v];
}));

// Les licences : celle de chaque paquet dont le programme embarque une source. Un paquet sans licence arrête tout.
const paquets = new Map();
for (const source of Object.keys(metafile.inputs)) {
  const m = /^(.*node_modules\/((?:@[^/]+\/)?[^/]+))\//.exec(source);
  if (m) paquets.set(m[2], path.resolve(racine, m[1]));
}
const mentions = [...paquets].sort(([a], [b]) => (a < b ? -1 : 1)).map(([nom, dans]) => {
  const { version: v, license } = JSON.parse(lire(dans, 'package.json'));
  const fichier = readdirSync(dans).find((f) => /^licen[cs]e/i.test(f));
  if (!fichier) throw new Error(`${nom} est embarqué, mais ne porte pas de licence.`);
  return `${'='.repeat(80)}\n${nom} ${v} — ${license}\n${'='.repeat(80)}\n\n${lire(dans, fichier).trim()}\n`;
});
ecrire('LICENCES.txt', `Les bibliothèques que tirelire.mjs et sql-wasm.wasm embarquent, et leurs licences.\nsql.js embarque SQLite, qui est dans le domaine public.\n\n${mentions.join('\n')}`);

// `-X` : ni le compte ni le groupe de la machine qui construit.
execFileSync('zip', ['-qrX', zip, NOM], { cwd: sortie, stdio: 'inherit' });
console.log(`${version}\nArchive : ${zip}`);
