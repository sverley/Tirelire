/** Test du codeur de #578 : « supprimer » nomme ce qu'elle retient, comme l'écran — une opération importée, ou une saisie. Données inventées (D84). */
import { expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { LEDGER_KEYS, LedgerStore, exampleLedger, normalizeLabel, type Operation } from '../src/index.js';
import { executer } from '../bin/commandes.js';

it('[niveau 4] #578 · 9. une opération importée rapprochée ne se dit pas « saisie »', async () => {
  const store = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'fabrique' });
  const ex = exampleLedger();
  for (const [k, v] of Object.entries(ex.settings)) store.setSetting(k as never, v as never);
  for (const key of LEDGER_KEYS) for (const row of ex[key] as never[]) store.upsert(key, row);
  const op = (id: string, label: string, o: Partial<Operation> = {}) => store.upsert('operations', { id, accountId: 'acc-principal', origin: 'imported', date: '2026-10-02', label, normalizedLabel: normalizeLabel(label), amount: -5420, state: 'locked', ...o });
  op('un', 'EPICERIE EXEMPLE');
  op('deux', 'CB EPICERIE EXEMPLE', { resumedOperationId: 'un' });
  op('saisie', 'Pressing', { origin: 'manual' });
  op('banque', 'CB PRESSING', { resumedOperationId: 'saisie' });
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-578-'));
  writeFileSync(join(dossier, 'b.sqlite'), store.export());
  for (const [id, dit] of [['un', 'Cette opération importée est rapprochée de « CB EPICERIE EXEMPLE »'], ['saisie', 'Cette saisie est rapprochée de « CB PRESSING »']] as const) {
    let erreur = '';
    expect(await executer(['supprimer', 'b.sqlite', '--operations', id], { cwd: dossier, sortie: () => {}, erreur: (t) => (erreur += t) })).toBe(1);
    expect(erreur).toContain(dit);
  }
});
