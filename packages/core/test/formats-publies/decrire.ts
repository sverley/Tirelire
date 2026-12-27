/**
 * Ce qu'est un format, tiré du code qui l'écrit et jamais recopié (D78, #821) : chaque table, chaque colonne, chaque valeur
 * énumérée, chaque champ des colonnes JSON, chaque réglage. L'outil d'écriture garde cette description dans la référence ;
 * le test la compare à celle du code du moment, et à ce que porte le fichier. Une description publiée ne se réécrit pas :
 * changer ici la manière de dire ferait rougir toutes celles qui sont gardées.
 */
import type { Database, SqlJsStatic } from 'sql.js';
import type { Description, Feuille } from '../../src/formes.js';
import type { ColumnDef } from '../../src/schema.js';

/** Le cœur d'une version, chargé module par module : celui du dépôt, une version simulée, ou celui d'un tag. */
export interface CodeDuFormat {
  coeur: typeof import('../../src/index.js');
  schema: typeof import('../../src/schema.js');
  formes: typeof import('../../src/formes.js');
}

/** Un format, à plat : le chemin de chaque chose, et ce qu'elle admet. */
export type Format = Record<string, string>;

/** Des valeurs qui distinguent les formes simples : celles qu'une feuille admet disent la sienne, sans dépendre de ses mots. */
const ESSAIS: readonly unknown[] = ['', 'mot', 'all', '2026-01-02', -1, 0, 1, 12, 31, 1000, 0.5, true, null];

/** Les valeurs d'une énumération : les mots de ce qu'elle attend qu'elle admet, si elle n'admet pas n'importe quel mot. */
export function enumeration(f: Feuille): string[] {
  return f.test('mot') ? [] : [...new Set(f.attendu.match(/[\p{L}\d_-]+/gu) ?? [])].filter((m) => f.test(m));
}

const feuille = (f: Feuille): string => {
  const mots = enumeration(f);
  if (mots.length) return mots.join(' | ');
  return `admet ${ESSAIS.filter((v) => f.test(v)).map((v) => JSON.stringify(v)).join(' ')}${f.ref ? ` ; désigne ${f.ref}` : ''}`;
};

/** Chaque champ d'une forme JSON, par son chemin : `[]` un élément, `{}` une valeur de table, `<cas>` la forme choisie. */
function champs(nom: string, d: Description): Array<[string, string]> {
  const objet = (n: string, liste: Record<string, { desc: Description; requis?: boolean }>) =>
    Object.entries(liste).flatMap(([k, c]) => champs(`${n}.${k}`, c.desc).map(([ou, v], i): [string, string] => [ou, i === 0 && c.requis ? `${v} ; obligatoire` : v]));
  switch (d.genre) {
    case 'valeur':
      return [[nom, feuille(d)]];
    case 'objet':
      return [[nom, d.ouvert ? 'objet ouvert' : 'objet'], ...objet(nom, d.champs)];
    case 'choix':
      return [[nom, `selon ${d.cle}`], ...Object.entries(d.cas).flatMap(([cas, liste]): Array<[string, string]> => [[`${nom}<${cas}>`, 'forme'], ...objet(`${nom}<${cas}>`, liste)])];
    case 'table':
      return [[nom, 'table'], ...champs(`${nom}{}`, d.de)];
    case 'liste':
      return [[nom, 'liste'], ...champs(`${nom}[]`, d.de)];
  }
}

const colonne = (table: string, c: ColumnDef): Array<[string, string]> => {
  const nom = `${table}.${c.col}`;
  const dit = [c.type, c.form && `forme ${c.form}`, c.ref && `désigne ${c.ref}`, c.values && `parmi ${c.values.map((v) => JSON.stringify(v)).join(' | ')}`, c.required && 'obligatoire'].filter(Boolean).join(' ; ');
  return [[nom, dit], ...(c.shape ? champs(nom, c.shape).slice(1).map(([ou, v]): [string, string] => [ou, v]) : [])];
};

const reglages = ({ formes }: CodeDuFormat): Array<[string, string]> => formes.CLES_REGLAGES.map((k) => [`settings « ${k} »`, feuille(formes.REGLAGES[k]!)]);

/** Le format du fichier : ce que ses tables SQL portent, tel que ce code les crée, et ce que chaque colonne admet. */
export async function formatDuFichier(code: CodeDuFormat, sqlJs: SqlJsStatic): Promise<Format> {
  const store = await code.coeur.LedgerStore.create({ sqlJs });
  const db = new sqlJs.Database(store.export());
  store.close();
  const connues = Object.fromEntries(Object.values(code.schema.TABLES).flatMap((t) => t.columns.flatMap((c) => colonne(t.name, c))));
  const format: Format = {};
  for (const table of tables(db)) {
    format[table] = 'table';
    for (const [, col, type, requise] of db.exec(`PRAGMA table_info("${table}")`)[0]!.values) {
      const nom = `${table}.${String(col)}`;
      if (!connues[nom]) format[nom] = [String(type).toLowerCase(), requise ? 'obligatoire' : ''].filter(Boolean).join(' ; ');
    }
  }
  db.close();
  Object.assign(format, connues, Object.fromEntries(reglages(code)));
  for (const k of code.schema.META_KEYS) format[`meta « ${k} »`] = 'clé';
  return trie(format);
}

/** Le format du budget JSON : ses tables, leurs colonnes et ses réglages. */
export function formatDuBudget(code: CodeDuFormat): Format {
  const { settings: _s, ...listes } = code.coeur.COLONNES_BUDGET_JSON;
  const format: Format = {};
  for (const [table, colonnes] of Object.entries(listes)) {
    format[table] = 'liste';
    const t = Object.values(code.schema.TABLES).find((x) => x.name === table)!;
    for (const c of t.columns) if (colonnes.includes(c.col)) Object.assign(format, Object.fromEntries(colonne(table, c)));
  }
  return trie(Object.assign(format, Object.fromEntries(reglages(code))));
}

const trie = (f: Format): Format => Object.fromEntries(Object.entries(f).sort(([a], [b]) => (a < b ? -1 : 1)));

export const tables = (db: Database): string[] => (db.exec(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`)[0]?.values ?? []).map((v) => String(v[0]));
export const lignes = (db: Database, sql: string): Array<Record<string, string | number | null>> => {
  const [r] = db.exec(sql);
  return (r?.values ?? []).map((v) => Object.fromEntries(r!.columns.map((c, i) => [c, v[i] as string | number | null])));
};

/** Les chemins qu'une valeur JSON emprunte dans sa forme, et chaque valeur énumérée qu'elle y porte. */
function empruntes(nom: string, v: unknown, d: Description): string[] {
  const objet = (n: string, liste: Record<string, { desc: Description }>) =>
    Object.entries(liste).flatMap(([k, c]) => ((v as Record<string, unknown>)[k] === undefined ? [] : empruntes(`${n}.${k}`, (v as Record<string, unknown>)[k], c.desc)));
  switch (d.genre) {
    case 'valeur':
      return [nom, `${nom} = ${JSON.stringify(v)}`];
    case 'objet':
      return [nom, ...objet(nom, d.champs)];
    case 'choix': {
      const cas = String((v as Record<string, unknown>)[d.cle]);
      return [nom, `${nom}<${cas}>`, ...objet(`${nom}<${cas}>`, d.cas[cas] ?? {})];
    }
    case 'table':
      return [nom, ...Object.values(v as object).flatMap((x) => empruntes(`${nom}{}`, x, d.de))];
    case 'liste':
      return [nom, ...(v as unknown[]).flatMap((x) => empruntes(`${nom}[]`, x, d.de))];
  }
}

/** Ce qu'un fichier doit porter pour que rien de son format n'échappe à la relecture. */
function aPorter(nom: string, d: Description): string[] {
  const objet = (n: string, liste: Record<string, { desc: Description }>) => Object.entries(liste).flatMap(([k, c]) => aPorter(`${n}.${k}`, c.desc));
  switch (d.genre) {
    case 'valeur': {
      const valeurs = enumeration(d).map((x) => JSON.stringify(x));
      if (d.test(true)) valeurs.push('true', 'false');
      return valeurs.length ? valeurs.map((x) => `${nom} = ${x}`) : [nom];
    }
    case 'objet':
      return [nom, ...objet(nom, d.champs)];
    case 'choix':
      return Object.entries(d.cas).flatMap(([cas, liste]) => [`${nom}<${cas}>`, ...objet(`${nom}<${cas}>`, liste)]);
    case 'table':
      return aPorter(`${nom}{}`, d.de);
    case 'liste':
      return aPorter(`${nom}[]`, d.de);
  }
}

/** Ce que le format a et que le fichier ne porte nulle part : une table, une colonne, une valeur énumérée, un champ, un réglage. */
export async function nonPortes(db: Database, code: CodeDuFormat): Promise<string[]> {
  const { schema, formes } = code;
  const voulus: string[] = [];
  const portes = new Set<string>();
  for (const t of Object.values(schema.TABLES)) {
    const rangees = lignes(db, `SELECT * FROM "${t.name}"`);
    if (rangees.some((l) => l['deleted_at'] === null)) portes.add(`${t.name} : une ligne vivante`);
    voulus.push(`${t.name} : une ligne vivante`);
    for (const c of [...t.columns, { col: schema.EXTRA_COLUMN, type: 'text' } as ColumnDef, { col: schema.HLC_COLUMN, type: 'text' } as ColumnDef]) {
      const nom = `${t.name}.${c.col}`;
      const valeurs: readonly unknown[] | undefined = c.type === 'boolean' ? [0, 1] : c.values;
      voulus.push(...(valeurs ? valeurs.map((v) => `${nom} = ${JSON.stringify(v)}`) : c.shape ? aPorter(nom, c.shape) : [nom]));
      for (const l of rangees) {
        const v = l[c.col];
        if (v === null || v === undefined || v === '') continue;
        portes.add(nom).add(`${nom} = ${JSON.stringify(v)}`);
        if (c.shape) for (const p of empruntes(nom, JSON.parse(String(v)), c.shape)) portes.add(p);
      }
    }
  }
  const poses = new Map(lignes(db, 'SELECT * FROM settings').map((l) => [l['key'], l]));
  for (const k of formes.CLES_REGLAGES) {
    voulus.push(`settings « ${k} » autre que son défaut`);
    const v = poses.get(k)?.['value'];
    if (v != null && JSON.parse(String(v)) !== code.coeur.DEFAULT_SETTINGS[k as 'periodStartDay']) portes.add(`settings « ${k} » autre que son défaut`);
  }
  voulus.push(`settings.${schema.EXTRA_COLUMN}`);
  if ([...poses.values()].some((l) => l[schema.EXTRA_COLUMN])) portes.add(`settings.${schema.EXTRA_COLUMN}`);
  const gardees = lignes(db, `SELECT "table" AS t FROM ${schema.EXTRA_ROWS_TABLE}`).map((l) => String(l['t']));
  for (const [quoi, est] of [['un réglage', (t: string) => t === 'settings'], ['une clé de meta', (t: string) => t === 'meta'], ['une ligne d’une table', (t: string) => t !== 'settings' && t !== 'meta']] as const) {
    voulus.push(`${schema.EXTRA_ROWS_TABLE} : ${quoi}`);
    if (gardees.some(est)) portes.add(`${schema.EXTRA_ROWS_TABLE} : ${quoi}`);
  }
  for (const k of schema.META_KEYS) voulus.push(`meta « ${k} »`);
  for (const l of lignes(db, 'SELECT key, value FROM meta')) if (l['value']) portes.add(`meta « ${String(l['key'])} »`);
  return voulus.filter((v) => !portes.has(v));
}
