/** Le projet inventé écrit par la `v0.4` (`ecrire-v0.4.mjs`), et ce que sa ligne de commande en rendait (#818). */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Database, SqlJsStatic } from 'sql.js';

const depuis = (nom: string) => resolve(import.meta.dirname, nom);
const texte = (nom: string) => readFileSync(depuis(nom), 'utf8');
const initSqlJs = createRequire(pathToFileURL(resolve(import.meta.dirname, '../../package.json')))('sql.js') as () => Promise<SqlJsStatic>;
export const sqlJs = await initSqlJs();

/** Le jour où la `v0.4` l'a lu. */
export const LU_LE = '2026-03-20';
export const RELEVE = depuis('releve-v0.4.txt');
export const LECTURES = JSON.parse(texte('lectures-v0.4.json')) as Record<'soldes' | 'plan' | 'operations', Record<string, unknown>>;

/** Le fichier de la `v0.4` ; `changer` : ce qui s'y écrit d'abord. */
export function fichierV04(changer?: (db: Database) => void): Uint8Array {
  const db = new sqlJs.Database();
  db.run(texte('projet-v0.4.sql'));
  changer?.(db);
  const octets = db.export();
  db.close();
  return octets;
}

/** Un fichier de la `v0.4` où rien n'a été saisi : son compte principal, et rien d'autre. */
export const viergeV04 = () =>
  fichierV04((db) => {
    for (const table of tablesDe(db)) if (table !== 'meta' && table !== 'accounts') db.run(`DELETE FROM ${table}`);
    db.run(`DELETE FROM accounts WHERE id <> 'acc-principal'`);
    db.run(`UPDATE accounts SET name = 'Compte principal', bank = NULL, opening_balance = NULL, opening_date = NULL, hlc = ''`);
  });

export const lignes = (db: Database, sql: string): Array<Record<string, unknown>> => {
  const [r] = db.exec(sql);
  return (r?.values ?? []).map((v) => Object.fromEntries(r!.columns.map((c, i) => [c, v[i]])));
};
export const tablesDe = (db: Database) => lignes(db, `SELECT name FROM sqlite_master WHERE type = 'table'`).map((l) => String(l['name']));
export const ouvrirSql = (octets: Uint8Array): Database => new sqlJs.Database(octets);
