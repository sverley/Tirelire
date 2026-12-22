// Test du codeur de #563, niveau 4 : la ligne de commande liste ce que la ligne « non classé » du Bilan ouvre (I12).
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import { LEDGER_KEYS, LedgerStore, durationPeriods, exampleLedger, readDurationTotals, type Ledger } from '@tirelire/core';
import { executer } from '../bin/commandes.js';

const AU = '2026-06-15';
let dossier: string;
let fichier: string;
let ledger: Ledger;

beforeAll(async () => {
  dossier = mkdtempSync(join(tmpdir(), 'tirelire-563-'));
  fichier = join(dossier, 'f.sqlite');
  const store = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'codeur-563' });
  const l = exampleLedger();
  for (const cle of LEDGER_KEYS) for (const r of l[cle]) store.upsert(cle, r as never);
  ledger = store.load();
  writeFileSync(fichier, store.export());
  store.close();
});
afterAll(() => rmSync(dossier, { recursive: true, force: true }));

async function lancer(...args: string[]) {
  let sortie = '';
  const code = await executer(['operations', fichier, '--date', AU, ...args], { cwd: dossier, sortie: (t: string) => (sortie += t), erreur: () => {} } as never);
  return { code, document: code === 0 ? JSON.parse(sortie) : undefined };
}

describe('[niveau 4] #563 · les non classées par la ligne de commande', () => {
  it.each(['entrees', 'sorties'])('[niveau 4] --non-classees %s donne le nombre de la synthèse', async (sens) => {
    const total = readDurationTotals(ledger, durationPeriods(ledger, AU, { all: true }), AU).total;
    const { code, document } = await lancer('--non-classees', sens, '--tout');
    expect(code).toBe(0);
    expect(document.count).toBe((sens === 'entrees' ? total.unclassifiedIncome : total.unclassifiedExpense).count);
  });
  it('[niveau 4] une durée sans --non-classees est refusée', async () => {
    expect((await lancer('--tout')).code).not.toBe(0);
  });
});
