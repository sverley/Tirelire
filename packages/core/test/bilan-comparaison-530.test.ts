/**
 * Test du codeur de #530, point 1, après #534 : la lecture du Bilan rend aussi ce que l'écran conclut
 * de la comparaison au budget — le verdict de chaque ligne, la suggestion et l'écart qu'il montre, et ce qui reste
 * à classer —, tel que `readBudgetComparison`, que l'écran appelle, le rend.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { LEDGER_KEYS, LedgerStore, exampleLedger, lastPeriods, readBudgetComparison, reviewRowShown, type Operation } from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const DATE = '2026-10-15';

async function fichier(plus: Operation[]): Promise<Uint8Array> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
  const ex = exampleLedger();
  for (const [k, v] of Object.entries(ex.settings)) store.setSetting(k as never, v as never);
  for (const key of LEDGER_KEYS) for (const row of ex[key] as never[]) store.upsert(key, row);
  for (const o of plus) store.upsert('operations', o);
  const octets = store.export();
  store.close();
  return octets;
}

async function bilan(octets: Uint8Array, horizon: number, revenus: boolean) {
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-530c-'));
  writeFileSync(join(dossier, 'budget.sqlite'), octets);
  let sortie = '';
  const code = await executer(['bilan', 'budget.sqlite', '--date', DATE, '--periodes', String(horizon), ...(revenus ? ['--revenus'] : [])], { cwd: dossier, sortie: (t) => (sortie += t), erreur: () => {} });
  expect(code).toBe(0);
  return JSON.parse(sortie) as { rows: Array<Record<string, unknown>>; toClassify: unknown };
}

const aClasser: Operation[] = ['2026-08-05', '2026-09-05'].map((date, i) => ({ id: `op-ac-${i}`, accountId: 'acc-principal', origin: 'imported', date, label: `ACHAT ${i}`, normalizedLabel: `ACHAT ${i}`, amount: -4000, state: 'untreated' }));

describe('[niveau 4] #530 · 1. La lecture du Bilan rend la comparaison au budget de l’écran (#534)', () => {
  for (const [nom, ops] of [['l’exemple', []], ['avec des opérations à classer', aClasser]] as const)
    it(`${nom} : verdict, écart, suggestion montrée et reste à classer, comme readBudgetComparison`, async () => {
      const octets = await fichier([...ops]);
      const s = await LedgerStore.create({ sqlJs: SQL, bytes: octets });
      const l = s.load();
      s.close();
      for (const horizon of [3, 6, 12])
        for (const revenus of [false, true]) {
          const d = await bilan(octets, horizon, revenus);
          const c = readBudgetComparison(l, lastPeriods(l, DATE, horizon), horizon, DATE);
          const lignes = c.lines.filter((x) => reviewRowShown(x.review, revenus));
          expect(d.rows.map((r) => [r['name'], r['verdict'], r['gap'], r['suggestion'] ?? null, 'suggestionShown' in r])).toEqual(lignes.map((x) => [x.review.name, x.verdict ?? null, x.gap ?? null, x.suggestion ?? null, false]));
          expect(d.toClassify).toEqual(c.toClassify ?? null);
        }
      if (ops.length) expect((await bilan(octets, 12, false)).toClassify).not.toBeNull();
    });
});
