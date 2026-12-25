/** #876, point 4 : le refus d'un fichier d'un format plus récent dit les numéros de format, et le geste. Données inventées (D84). */
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { FORMAT_VERSION, LedgerStore } from '../src/index.js';

describe('[niveau 4] #876 · point 4 — un fichier d’un format plus récent', () => {
  it('nomme son format contre celui du code, et demande de mettre à jour', async () => {
    const SQL = await initSqlJs();
    const db = new SQL.Database((await LedgerStore.create({ sqlJs: SQL })).export());
    db.run(`UPDATE meta SET value = '${FORMAT_VERSION + 1}' WHERE key IN ('format_version', 'format_min')`);
    await expect(LedgerStore.create({ sqlJs: SQL, bytes: db.export(), verifier: true })).rejects.toMatchObject({
      reason: 'recent',
      message: `Ce fichier est d’un format plus récent que le ${FORMAT_VERSION}, celui de cette version de Tirelire : mettez l’application à jour.`,
    });
  });
});
