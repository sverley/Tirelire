/** #845, point 15 (I12) : `a-ajuster` rend ce que lit le Bilan. Données inventées (D84). */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import { LEDGER_KEYS, LedgerStore, readToAdjust } from '../src/index.js';
import { livre, op } from './virement-cumule-817.js';

it('[niveau 4] #845 · 15. la ligne de commande rend les répartitions qui attendent, l’avance et le même total', async () => {
  const l = livre([op('aout', '2026-08-03', -25000), op('temoin', '2026-09-28', -1000, 'acc-principal', 'CARTE BOULANGERIE'), op('oct', '2026-10-03', -50000), op('ponctuel', '2026-10-20', -30000)]);
  const store = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'fabrique' });
  for (const k of LEDGER_KEYS) for (const r of l[k] as never[]) store.upsert(k, r);
  const cwd = mkdtempSync(join(tmpdir(), 'tirelire-845-'));
  writeFileSync(join(cwd, 'budget.sqlite'), store.export());
  store.close();
  let sortie = '';
  expect(await executer(['a-ajuster', 'budget.sqlite', '--date', '2026-10-22'], { cwd, sortie: (t) => (sortie += t), erreur: () => undefined })).toBe(0);
  const { count, transfers } = JSON.parse(sortie) as { count: number; transfers: Record<string, any> };
  const lu = readToAdjust(l, '2026-10-22');
  expect(count).toBe(lu.count);
  expect(transfers.netOut).toBe(0);
  expect(transfers.advances).toEqual(lu.transfers.advances);
  expect(transfers.advances.map((x: { amount: number }) => x.amount)).toEqual([24000, 6000]);
  expect(transfers.waitingSplits[0].splits.map((s: { operationId: string; amount: number }) => [s.operationId, s.amount])).toEqual([['oct', 50000], ['ponctuel', 30000]]);
});
