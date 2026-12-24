/** Tests du codeur de #757 : le matelas prévu ne couvre que les charges retenues, à l'écran et par la ligne de commande. Foyer inventé (D84). */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import { bufferCharges, LedgerStore } from '../src/index.js';

const M = (interval: number, anchorDate: string) => ({ interval, unit: 'month' as const, anchorDate });
const JOUR = '2026-06-10';

/** Le matelas de « Charges » a pris fin en avril ; l'énergie et l'assurance y sont encore rattachées, l'alarme ne l'est qu'à « Autre », qui a le sien, et le bail n'est plus en vigueur. */
async function fichier() {
  const d = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'a' });
  d.upsert('accounts', { id: 'acc-principal', name: 'Compte', kind: 'principal', openingBalance: 300000, openingDate: '2026-01-01' });
  for (const id of ['ch', 'au']) d.upsert('tirelires', { id, name: id, placement: [], openingBalances: [], openingDate: '2026-01-01' });
  d.upsert('needs', { id: 'eau', tirelireId: 'ch', kind: 'dueDate', name: 'Eau', amount: 60000, periodicity: M(12, '2026-09-10'), priority: 10 });
  d.upsert('needs', { id: 'vieux', tirelireId: 'ch', kind: 'buffer', amount: 12000, periodicity: M(12, '2026-01-01'), priority: 15, activeTo: '2026-04-30' });
  d.upsert('needs', { id: 'autre', tirelireId: 'au', kind: 'buffer', amount: 12000, periodicity: M(12, '2026-01-01'), priority: 15 });
  for (const [id, ou] of [['ass', 'ch'], ['ene', 'ch'], ['ala', 'au'], ['bail', 'ch']] as const)
    d.upsert('plannedFlows', { id, name: id, kind: 'fixedCharge', amount: -4000, accountId: 'acc-principal', periodicity: M(1, '2026-01-08'), dateWindowDays: 5, bufferTirelireId: ou, ...(id === 'bail' ? { activeTo: '2026-03-31' } : {}) });
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-757-'));
  const chemin = join(dossier, 'b.sqlite');
  writeFileSync(chemin, d.export());
  const jouer = async (...args: string[]) => {
    let s = '';
    expect(await executer(['prevoir-matelas', chemin, '--date', JOUR, ...args], { cwd: dossier, sortie: (t) => (s += t), erreur: (t) => (s += t) }), s).toBe(0);
    return JSON.parse(s) as Record<string, any>;
  };
  const etat = async () => (await LedgerStore.create({ sqlJs: await initSqlJs(), bytes: new Uint8Array(readFileSync(chemin)), siteId: 'b' })).load();
  return { jouer, etat };
}

it.each([
  { args: ['--charges', 'ass'], detached: ['ene'], couvert: ['Eau', 'ass'] },
  { args: ['--charges', 'aucune'], detached: ['ass', 'ene'], couvert: ['Eau'] },
  { args: [], detached: [], couvert: ['Eau', 'ass', 'ene'] },
  { args: ['--tirelire', 'ch', '--charges', 'ass,ene'], detached: [], couvert: ['Eau', 'ass', 'ene'] },
  { args: ['--nouvelle', 'Neuve', '--charges', 'ass'], detached: [], couvert: ['ass'] },
])('[niveau 4] #757 · 5 : prevoir-matelas $args ne couvre que ce qui est retenu', async ({ args, detached, couvert }) => {
  const { jouer, etat } = await fichier();
  const avant = await etat();
  const p = await jouer(...args, '--montant', '5000');
  await jouer(...args, '--montant', '5000', '--valider', p['proposal']);
  const l = await etat();
  const n = l.needs.find((x) => x.kind === 'buffer' && !avant.needs.some((y) => y.id === x.id))!;
  expect(bufferCharges(l, n, JOUR).map((c) => c.name).sort()).toEqual([...couvert].sort());
  expect(p["detached"].map((x: { flowId: string }) => x.flowId)).toEqual(detached);
  const rattachee = (id: string) => l.plannedFlows.find((f) => f.id === id)!.bufferTirelireId;
  expect([rattachee('ala'), rattachee('bail')]).toEqual(['au', 'ch']);
});
