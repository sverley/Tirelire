/**
 * #817, point 15 — la répartition d'un virement vers un compte au solde de départ inconnu : le retard se compte
 * sur les ordres non reçus. Données inventées (D84).
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import { LEDGER_KEYS, LedgerStore, acceptTransferSplit, applyPatchToLedger, computePlan, readAlerts, transferSplits, type Ledger, type Operation, type TransferSplit } from '../src/index.js';
import { livre, op, ordre } from './virement-cumule-817.js';

const PRINCIPAL = { id: 'acc-principal', name: 'Compte courant', kind: 'principal' as const, openingBalance: 300000, openingDate: '2026-08-01' };
const SANS_SOLDE: Partial<Ledger> = { accounts: [PRINCIPAL, { id: 'livret', name: 'Livret', kind: 'epargne' }] };
const releve = (...plus: Operation[]) => [op('aout', '2026-08-03', -25000), op('temoin', '2026-09-28', -1000, 'acc-principal', 'CARTE BOULANGERIE'), ...plus];
const inconnu = (...plus: Operation[]) => livre(releve(...plus), [ordre()], SANS_SOLDE);
const lu = (s: TransferSplit) => Object.fromEntries(s.parts.map((p) => [p.tirelireId, [p.amount, p.advance, p.missing]]));
function valider(l: Ledger, id: string, today: string, choix = {}): Ledger {
  const r = acceptTransferSplit(l, id, today, choix);
  if (!r.ok) throw new Error(r.message);
  return applyPatchToLedger(l, r.patch);
}
const DIT = 'Le solde de départ de « Livret » n’est pas connu : seuls les virements prévus et non reçus comptent comme un retard.';

describe.each(['2026-10-05', '2026-11-10'])('[niveau 4] #817 · 15. solde inconnu, lu le %s', (today) => {
  it.each([
    [50000, { vacances: [10000, 0, 0], epargne: [40000, 0, 0] }, 2],
    [40000, { vacances: [10000, 0, 0], epargne: [30000, 0, 10000] }, 1],
    [60000, { vacances: [12000, 2000, 0], epargne: [48000, 8000, 0] }, 2],
  ])('%i centimes le 3 octobre', (montant, attendu, couvertes) => {
    const [s] = transferSplits(inconnu(op('oct', '2026-10-03', -montant)), today);
    expect(lu(s!)).toEqual(attendu);
    expect(s!.occurrences).toHaveLength(couvertes);
    expect(s!.unknownBalanceNote!.startsWith(DIT)).toBe(true);
    expect(s!.unknownBalanceNote!.includes('en plus')).toBe(montant === 60000);
  });

  it('un virement validé sans toucher l’occurrence non reçue réduit le retard', () => {
    let l = inconnu(op('sept', '2026-09-03', -10000), op('oct', '2026-10-03', -50000));
    const [s] = transferSplits(l, today);
    expect(s!.operationId).toBe('sept');
    l = valider(l, 'sept', today, { parts: [{ tirelireId: 'vacances', amount: 5000 }, { tirelireId: 'epargne', amount: 5000 }], declined: s!.occurrences.map((o) => o.key) });
    expect(lu(transferSplits(l, today)[0]!)).toEqual({ vacances: [7000, 2000, 0], epargne: [43000, 8000, 0] });
  });
});

describe('[niveau 4] #817 · 15. le reste de la règle', () => {
  it('les 300 € du 20 octobre viennent en plus, que les 500 € soient validés ou attendent', () => {
    const l = inconnu(op('oct', '2026-10-03', -50000), op('ponctuel', '2026-10-20', -30000));
    const attendu = { vacances: [6000, 6000, 0], epargne: [24000, 24000, 0] };
    expect(lu(transferSplits(l, '2026-10-31')[1]!)).toEqual(attendu);
    const s = transferSplits(valider(l, 'oct', '2026-10-31'), '2026-10-31')[0]!;
    expect(lu(s)).toEqual(attendu);
    expect(s.occurrences).toEqual([]);
  });

  it('un ordre dont une part est « le reste » compte de même', () => {
    const o = { ...ordre(), action: { allocation: [{ tirelireId: 'vacances', share: { kind: 'fixed' as const, amount: -5000 } }, { tirelireId: 'epargne', share: { kind: 'variable' as const } }] } };
    const [s] = transferSplits(livre(releve(op('oct', '2026-10-03', -40000)), [o], SANS_SOLDE), '2026-10-05');
    expect(s && lu(s)).toEqual({ vacances: [10000, 0, 0], epargne: [30000, 0, 10000] });
  });

  it('sans ordre, seule la part permanente du mois manque : le reste vient en plus', () => {
    const l = livre([op('oct', '2026-10-03', -50000, 'acc-principal', 'VIR LIVRET EXEMPLE', { transferAccountId: 'livret', state: 'reconciled' })], [], SANS_SOLDE);
    expect(lu(transferSplits(l, '2026-10-05')[0]!)).toEqual({ vacances: [10000, 5000, 0], epargne: [40000, 20000, 0] });
  });

  it('un solde saisi, 0 compris, ne dit rien de tel ; le suivi d’un solde inconnu ne change pas', () => {
    expect(transferSplits(livre(releve(op('oct', '2026-10-03', -50000))), '2026-10-05')[0]).not.toHaveProperty('unknownBalanceNote');
    const l = inconnu(op('oct', '2026-10-03', -50000));
    const avant = JSON.stringify([l, computePlan(l, '2026-10-05')]);
    transferSplits(l, '2026-10-05');
    expect(JSON.stringify([l, computePlan(l, '2026-10-05')])).toBe(avant);
  });

  it('la ligne de commande et l’alerte disent la même chose', async () => {
    const l = inconnu(op('oct', '2026-10-03', -60000));
    const store = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'fabrique' });
    for (const k of LEDGER_KEYS) for (const r of l[k] as never[]) store.upsert(k, r);
    const cwd = mkdtempSync(join(tmpdir(), 'tirelire-817-'));
    writeFileSync(join(cwd, 'budget.sqlite'), store.export());
    store.close();
    let sortie = '';
    expect(await executer(['operation', 'budget.sqlite', '--date', '2026-10-05', '--operation', 'oct'], { cwd, sortie: (t) => (sortie += t), erreur: () => {} })).toBe(0);
    const [s] = transferSplits(l, '2026-10-05');
    const rendue = JSON.parse(sortie)['transferSplit'];
    expect(rendue).toMatchObject(JSON.parse(JSON.stringify(s)));
    expect(rendue.message).toContain(DIT);
    expect(readAlerts(l, { today: '2026-10-05', codes: ['transferSplit'] } as never).filter((a) => a.code === 'transferSplit')[0]!.message).toBe(rendue.message);
  });
});
