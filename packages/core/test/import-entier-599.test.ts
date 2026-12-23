/**
 * Tests du codeur pour #599 : dans un geste « tout ou rien », une écriture refusée puis rattrapée ne
 * défait qu'elle (hors du « Fait quand ») ; et la raison dite d'un échec que SQLite a déjà défait
 * (point 5). Le reste est au harnais, `import-entier-599-harnais.test.ts`.
 */
import initSqlJs from 'sql.js';
import { describe, expect, it, vi } from 'vitest';
import { LEDGER_KEYS, LedgerStore, exampleLedger, messageEchecImport } from '../src/index.js';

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

  it('[niveau 4] point 5 : quand SQLite a déjà défait la transaction, la raison dite est celle de l’échec', async () => {
    const s = await LedgerStore.create({ sqlJs: SQL });
    for (const key of LEDGER_KEYS) for (const row of exampleLedger()[key] as never[]) s.upsert(key, row);
    const db = (s as unknown as { db: { run(q: string): void; exec(q: string): { values: number[][] }[] } }).db;
    const avant = s.load();
    db.run(`PRAGMA max_page_count = ${db.exec('PRAGMA page_count')[0]!.values[0]![0]! + 1}`);
    let message = '';
    try {
      s.toutOuRien(() => {
        for (let i = 0; i < 500; i++) s.upsert('operations', { ...avant.operations[0]!, id: `x${i}`, label: 'y'.repeat(300) });
      });
    } catch (err) {
      message = messageEchecImport(err);
    }
    expect(message).toBe('L’import a échoué : database or disk is full. Rien n’a été écrit.');
    expect(s.load()).toEqual(avant);
  });
});
