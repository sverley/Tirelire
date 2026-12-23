/**
 * Test du codeur pour #599, hors du « Fait quand » : dans un geste « tout ou rien », une écriture
 * refusée puis rattrapée ne défait qu'elle. Le reste est au harnais, `import-entier-599-harnais.test.ts`.
 */
import initSqlJs from 'sql.js';
import { describe, expect, it, vi } from 'vitest';
import { LEDGER_KEYS, LedgerStore, exampleLedger } from '../src/index.js';

const SQL = await initSqlJs();

describe('[niveau 4] un geste « tout ou rien » (#599)', () => {
  it('une ligne refusée au milieu, rattrapée par le geste, ne défait que la sienne', async () => {
    const s = await LedgerStore.create({ sqlJs: SQL });
    for (const key of LEDGER_KEYS) for (const row of exampleLedger()[key] as never[]) s.upsert(key, row);
    const compte = s.load().accounts[0]!;
    s.toutOuRien(() => {
      s.upsert('accounts', { ...compte, name: 'Renommé' });
      const interne = s as unknown as { writeRow(r: unknown): void };
      const vrai = interne.writeRow.bind(s);
      vi.spyOn(interne, 'writeRow').mockImplementationOnce((r) => {
        vrai(r);
        throw new Error('refus');
      });
      expect(() => s.upsert('accounts', { ...compte, name: 'Défait' })).toThrow('refus');
    });
    expect(s.load().accounts[0]!.name).toBe('Renommé');
  });
});
