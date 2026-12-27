/**
 * Écrit la référence du format d'un code (#821) : le projet inventé (D84) de `projet-invente.mjs`, écrit par ce code en
 * fichier, en paquet et en budget JSON, et ce que sa ligne de commande en rend, dans `fichier-<n>/` et `budget-<n>/` ; le même
 * fichier et le même budget chiffrés, avec de quoi les ouvrir, dans `enveloppe-<n>/` (#940).
 *
 *     node --experimental-transform-types --no-warnings --import ./bin/resolution-ts.mjs \
 *       test/formats-publies/ecrire-reference.mjs [<dossier de packages/core>]
 *
 * depuis `packages/core`. Sans dossier, le code du dépôt : à faire quand le format change. Celui d'un tag se prend dans
 * un worktree à part, installé (`git worktree add <dossier> v0.5`, puis `pnpm install`). Relancé, il rend les mêmes octets. Une
 * référence publiée ne se réécrit pas : l'outil dit alors si ce qu'il écrirait est ce qu'elle porte.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { formatDuBudget, formatDuFichier, tables } from './decrire.ts';
import { lire } from './lectures.ts';
import { chiffrerLeProjet, CLE, COMMANDES, ecrireLeProjet, LU_LE, SECRETS } from './projet-invente.mjs';
import { PUBLIES } from './publies.ts';

const ici = import.meta.dirname;
const racine = resolve(process.argv[2] ?? join(ici, '../..'));
const module = (nom) => import(pathToFileURL(join(racine, nom)).href);
const code = { coeur: await module('src/index.ts'), schema: await module('src/schema.ts'), formes: await module('src/formes.ts') };
const { executer } = await module('bin/commandes.ts');
const { coeur } = code;
const SQL = await createRequire(join(racine, 'package.json'))('sql.js')();

const json = (v) => `${JSON.stringify(v, null, 1)}\n`;
const commandes = (octets) => COMMANDES(octets, coeur, SQL);
/** Une base en texte SQL : `*.sqlite` ne se versionne pas (D84). */
function enSql(octets) {
  const db = new SQL.Database(octets);
  const litteral = (v) => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : `'${v.replaceAll("'", "''")}'`);
  const sql = tables(db).flatMap((nom) => [
    `${db.exec(`SELECT sql FROM sqlite_master WHERE name = '${nom}'`)[0].values[0][0]};`,
    ...(db.exec(`SELECT * FROM "${nom}"`)[0]?.values ?? []).map((l) => `INSERT INTO "${nom}" VALUES (${l.map(litteral).join(', ')});`),
  ]);
  db.close();
  return `-- Écrit par ecrire-reference.mjs ; projet inventé (D84). Ne pas corriger à la main.\n${sql.join('\n')}\n`;
}

const { octets, instance, paquet, budget } = await ecrireLeProjet(coeur, SQL);
const neuf = await coeur.LedgerStore.create({ sqlJs: SQL });
const importe = coeur.importerBudgetJson(budget, neuf.load());
if (!importe.ok) throw new Error(importe.message);
coeur.appliquerBudget(neuf, importe.application);

const [f, b] = [`fichier-${coeur.FORMAT_VERSION}`, `budget-${coeur.BUDGET_JSON_VERSION}`];
const lus = async (o, format) => json({ format, luLe: LU_LE, lectures: (await lire(o, executer, LU_LE, await commandes(o))).lectures });
const aEcrire = {
  [`${f}/projet.sql`]: enSql(octets),
  [`${f}/instance.json`]: json(instance),
  [`${f}/paquet.json`]: `${paquet}\n`,
  [`${f}/cle.txt`]: `${CLE}\n`,
  [`${f}/lectures.json`]: await lus(octets, coeur.FORMAT_VERSION),
  [`${f}/format.json`]: json(await formatDuFichier(code, SQL)),
  [`${b}/budget.json`]: json(budget),
  [`${b}/lectures.json`]: await lus(neuf.export(), coeur.BUDGET_JSON_VERSION),
  [`${b}/format.json`]: json(formatDuBudget(code)),
};
async function ecrire(aEcrire) {
  for (const [nom, texte] of Object.entries(aEcrire)) {
    const somme = createHash('sha256').update(texte).digest('hex');
    if (/"refus":/.test(texte)) throw new Error(`Une lecture est refusée, dans ${nom}.`);
    if (PUBLIES.empreintes[nom]) {
      const pareil = (await readFile(join(ici, nom), 'utf8').catch(() => '')) === texte;
      console.log(`${nom} : publié, ${pareil ? 'identique à ce que ce code écrit' : 'laissé tel quel, et ce code écrirait autre chose'}`);
      continue;
    }
    await mkdir(join(ici, nom, '..'), { recursive: true });
    await writeFile(join(ici, nom), texte);
    console.log(`    '${nom}': '${somme}',`);
  }
}
await ecrire(aEcrire);

// Le fichier et le budget chiffrés portent ceux que l'on vient d'écrire, ou de laisser, à côté. Un code d'avant l'enveloppe n'en écrit pas.
if (coeur.SEALED_FILE_VERSION) {
  const e = `enveloppe-${coeur.SEALED_FILE_VERSION}`;
  const base = new SQL.Database();
  base.run(await readFile(join(ici, f, 'projet.sql'), 'utf8'));
  const chiffres = await chiffrerLeProjet(coeur, base.export(), await readFile(join(ici, b, 'budget.json')));
  base.close();
  await ecrire({
    [`${e}/jeu.tirelire`]: chiffres.jeu,
    [`${e}/budget.tirelire`]: chiffres.budget,
    [`${e}/cles.json`]: json({
      code: SECRETS.code,
      passkey: Buffer.from(SECRETS.passkey).toString('base64url'),
      jeu: CLE,
      contenu: { fichier: coeur.FORMAT_VERSION, budget: coeur.BUDGET_JSON_VERSION },
    }),
  });
}
