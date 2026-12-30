/** Ce qui se dit d'une ligne telle qu'elle voyage (`RowState`), pour la fusion (`store.ts`) et le retour en arrière (`retour.ts`). */
import { estUnReglage, settingProblem } from './formes.js';
import { parseTimestamp } from './hlc.js';
import { ranger } from './rangement.js';
import { EXTRA_COLUMN, EXTRA_ROWS_TABLE, HLC_COLUMN, rowProblem, tableByName, TABLES } from './schema.js';
import { FormatRefused, siteOf, type Knowledge, type LineKey, type RowState, type SqlValue } from './store.js';

export const SETTINGS_TABLE = 'settings';
export const PARTS_TABLE = TABLES.subOperations!.name;

/**
 * Une ligne reçue s'écrit-elle ici ? Sinon le paquet est refusé en entier. Une table, une colonne, un réglage ou un champ
 * JSON inconnu ne la refuse pas : il se garde (D100). Une valeur invalide d'une colonne connue la refuse, et de même ce
 * qui ne voyage pas : `meta`, et le rangement de ce qui se garde.
 */
export function checkRow(row: RowState): void {
  const bad = (why: string) => new FormatRefused('etranger', `Ligne reçue illisible (${why}) : ce paquet n’est pas au format de Tirelire. Rien n’a été écrit.`);
  if (!row || typeof row !== 'object' || typeof row.t !== 'string' || !row.t || typeof row.id !== 'string' || !row.id || typeof row.hlc !== 'string' || !row.v || typeof row.v !== 'object')
    throw bad('forme');
  try {
    parseTimestamp(row.hlc);
  } catch {
    throw bad(`horloge ${String(row.hlc)}`);
  }
  if (row.t === 'meta' || row.t === EXTRA_ROWS_TABLE) throw bad(`table ${row.t}`);
  for (const [k, val] of Object.entries(row.v)) {
    if (k === 'id' || k === HLC_COLUMN || k === EXTRA_COLUMN || (row.t === SETTINGS_TABLE && k === 'key')) throw bad(`colonne ${row.t}.${k}`);
    if (val !== null && typeof val !== 'string' && typeof val !== 'number') throw bad(`valeur ${row.t}.${k}`);
  }
  const t = tableByName(row.t);
  let problem: string | undefined;
  if (t) problem = rowProblem(t, row.id, ranger(t, row.v).cols);
  else if (row.t === SETTINGS_TABLE && (row.id === 'siteId' || estUnReglage(row.id))) problem = settingProblem(row.id, row.v['value'] ?? null);
  if (problem) throw new FormatRefused('etranger', `Ligne reçue refusée${problem.includes(row.id) ? '' : ` (${row.t} « ${row.id} »)`} : ${problem} Rien n’a été écrit.`);
}

/** La ligne que vaut cette ligne du fichier : une part vaut la ventilation de son niveau. */
export function lineOf({ t, id, v }: Pick<RowState, 't' | 'id' | 'v'>): LineKey {
  return t === PARTS_TABLE ? { t, id: String(v['operation_id']), level: (v['parent_id'] ?? null) as string | null } : { t, id, level: null };
}

export function sameValues(a: Record<string, SqlValue>, b: Record<string, SqlValue>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if ((a[k] ?? null) !== (b[k] ?? null)) return false;
  return true;
}

/** `known` a-t-il vu cette horloge ? Une horloge vide n'est celle d'aucune écriture. */
export function covers(known: Knowledge, hlc: string): boolean {
  return !hlc || (known[siteOf(hlc)] ?? '') >= hlc;
}

export function isDeleted(row: Pick<RowState, 'v'>): boolean {
  return (row.v['deleted_at'] ?? null) !== null;
}

/** L'horloge de la dernière écriture d'une ventilation, retraits compris ; vide sans aucune part. */
export function lastHlcOf(rows: Iterable<RowState>): string {
  let last = '';
  for (const row of rows) if (row.hlc > last) last = row.hlc;
  return last;
}
