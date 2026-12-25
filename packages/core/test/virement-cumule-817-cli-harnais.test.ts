/**
 * Harnais d'audit de #817 — la répartition d'un virement par la ligne de commande (point 12, I12) : la même proposition, les mêmes
 * lignes et les mêmes refus que le cœur. Données inventées (D84).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import { LEDGER_KEYS, LedgerStore, acceptTransferSplit, applyPatchToLedger, countedLines, readAlerts, transferSplits, type Ledger } from '../src/index.js';
import { livre, op } from './virement-cumule-817.js';

const SQL = await initSqlJs();
const DATE = '2026-10-05';
const L = livre([op('aout', '2026-08-03', -25000), op('temoin', '2026-09-28', -1000, 'acc-principal', 'CARTE BOULANGERIE'), op('oct', '2026-10-03', -50000)]);

async function poser(l = L): Promise<string> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
  for (const k of LEDGER_KEYS) for (const r of l[k] as never[]) store.upsert(k, r);
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-817-'));
  writeFileSync(join(dossier, 'budget.sqlite'), store.export());
  store.close();
  return dossier;
}
async function jouer(cwd: string, ...args: string[]) {
  let sortie = '';
  let erreur = '';
  const code = await executer([args[0]!, ...(args[0] === 'aide' ? [] : ['budget.sqlite', ...(args.includes('--date') ? [] : ['--date', DATE])]), ...args.slice(1)], { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
  return { code, sortie, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
}
async function relire(cwd: string): Promise<Ledger> {
  const s = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(join(cwd, 'budget.sqlite'))) });
  const l = s.load();
  s.close();
  return l;
}
async function ecrire(cwd: string, ...args: string[]) {
  const p = await jouer(cwd, ...args);
  expect(p.code, p.erreur).toBe(0);
  const v = await jouer(cwd, ...args, '--valider', p.json()['proposal']);
  expect(v.code, v.erreur).toBe(0);
  return relire(cwd);
}
/** Ce que le geste laisse, sans les identifiants neufs. */
const etat = (l: Ledger) => ({
  parts: l.operations.flatMap((o) => countedLines(o, l.subOperations).flatMap((x) => (x.tirelireId ? [`${o.label} ${o.date} ${x.tirelireId} ${x.amount}`] : []))).sort(),
  operations: l.operations.map((o) => [o.date, o.amount, o.origin, o.state, !!o.oneOff, o.plannedFlowId, o.plannedDate].join(' ')).sort(),
});

describe('[niveau 1] #817 · 12. la ligne de commande', () => {
  it('rend la proposition du cœur, dans la liste et sur l’opération', async () => {
    const d = await poser();
    const s = transferSplits(L, DATE)[0]!;
    expect((await jouer(d, 'operation', '--operation', 'oct')).json()['transferSplit']).toMatchObject(JSON.parse(JSON.stringify(s)));
    const liste = (await jouer(d, 'operations')).json()['operations'] as Array<Record<string, any>>;
    expect(liste.find((o) => o['operationId'] === 'oct')!['transferSplit']['parts']).toHaveLength(2);
  });

  it('15. sur un compte au solde inconnu, dit ce que la proposition ne sait pas, comme l’alerte', async () => {
    const l: Ledger = { ...L, accounts: L.accounts.map(({ openingBalance, openingDate, ...a }) => (a.id === 'livret' ? a : { ...a, openingBalance, openingDate })) as Ledger['accounts'], operations: L.operations.map((o) => (o.id === 'oct' ? { ...o, amount: -60000 } : o)) };
    const rendue = (await jouer(await poser(l), 'operation', '--operation', 'oct')).json()['transferSplit'];
    expect(rendue).toMatchObject(JSON.parse(JSON.stringify(transferSplits(l, DATE)[0])));
    expect(rendue['unknownBalanceNote']).toMatch(/^Le solde de départ de « Livret » n’est pas connu : .* en plus, l’application ne sait pas dire/);
    expect(rendue['message']).toContain(rendue['unknownBalanceNote']);
    expect(readAlerts(l, { today: DATE }).find((a) => a.code === 'transferSplit')!.message).toBe(rendue['message']);
  });

  it('17. sur un compte clos après le virement, donne les parts seules, comme l’alerte', async () => {
    const apres = '2026-11-10';
    const l: Ledger = { ...L, accounts: L.accounts.map((a) => (a.id === 'livret' ? { ...a, activeTo: '2026-10-31' } : a)) };
    const rendue = (await jouer(await poser(l), 'operation', '--operation', 'oct', '--date', apres)).json()['transferSplit'];
    expect(rendue).toMatchObject({ closedAccount: true, parts: [{ tirelireId: 'vacances', amount: 10000, advance: 0, missing: 0 }, { tirelireId: 'epargne', amount: 40000, advance: 0, missing: 0 }] });
    expect(rendue['occurrences']).toHaveLength(2);
    expect(rendue['message']).not.toMatch(/avance|en plus|manque/);
    expect(readAlerts(l, { today: apres }).find((a) => a.code === 'transferSplit')!.message).toBe(rendue['message']);
  });

  it('écrit ce que le cœur écrit, telle quelle ou corrigée, une occurrence écartée comprise', async () => {
    const cle = transferSplits(L, DATE)[0]!.occurrences[1]!.key;
    const attendu = (choix = {}) => {
      const r = acceptTransferSplit(L, 'oct', DATE, choix);
      if (!r.ok) throw new Error(r.message);
      return etat(applyPatchToLedger(L, r.patch));
    };
    expect(etat(await ecrire(await poser(), 'repartir-virement', '--operation', 'oct'))).toEqual(attendu());
    const parts = [{ tirelireId: 'epargne', amount: 30000 }];
    expect(etat(await ecrire(await poser(), 'repartir-virement', '--operation', 'oct', '--parts', JSON.stringify(parts), '--ecarter', cle))).toEqual(attendu({ parts, declined: [cle] }));
    const laisse = await ecrire(await poser(), 'laisser-non-affecte', '--operation', 'oct');
    expect(laisse.operations.find((o) => o.id === 'oct')!.state).toBe('locked');
    expect(laisse.operations).toHaveLength(3);
  });

  it('refuse ce que le cœur refuse, sans rien écrire', async () => {
    const d = await poser();
    for (const [parts, dit] of [['[{"tirelireId":"epargne","amount":50001}]', 'plus que'], ['[{"tirelireId":"epargne","amount":-1}]', 'négative'], ['[{"tirelireId":"epargne","amount":"x"}]', 'ne se lit pas'], ['[{"tirelireId":"autre","amount":1}]', 'aucune tirelire vivante']] as const) {
      const r = await jouer(d, 'repartir-virement', '--operation', 'oct', '--parts', parts);
      expect([r.code, r.erreur]).toEqual([1, expect.stringContaining(dit)]);
    }
    expect((await jouer(d, 'repartir-virement', '--operation', 'aout')).code).toBe(1);
    expect(etat(await relire(d))).toEqual(etat(L));
    expect((await jouer(d, 'aide', 'repartir-virement')).sortie).toContain('--ecarter');
  });
});
