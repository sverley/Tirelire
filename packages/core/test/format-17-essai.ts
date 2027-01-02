/** Pour les tests de #1026 : le fichier que cette instance aurait eu au format 17, celui des `v0.5` et `v0.6`. */
import type { SqlJsStatic } from 'sql.js';
import type { LedgerStore } from '../src/index.js';

/** Les mêmes lignes, sans les colonnes des formats 18 et 20. */
export function auFormat17(SQL: SqlJsStatic, s: LedgerStore): Uint8Array {
  const db = new SQL.Database(s.export());
  const colonnes = db.exec('PRAGMA table_info(operations)')[0]!.values.map((c) => String(c[1])).filter((c) => !['user_label', 'suggested_tags', 'check_number'].includes(c)).join(', ');
  db.run(`CREATE TABLE copie AS SELECT ${colonnes} FROM operations; DROP TABLE operations; ALTER TABLE copie RENAME TO operations; UPDATE meta SET value = '17' WHERE key IN ('format_version', 'format_min')`);
  const octets = db.export();
  db.close();
  return octets;
}
