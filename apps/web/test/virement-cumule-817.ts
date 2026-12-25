/** Le grand livre de l'exemple de #817, tel que l'import le laisse : données inventées (D84). `premierMois` : 8 pour août, comme l'issue. */
import { applyPatchToLedger, emptyLedger, normalizeLabel, runPipeline, type Ledger, type Operation } from '@tirelire/core';

export function livreCumule(premierMois = 8): Ledger {
  const jour = (mois: number, j: number) => `2026-${String(premierMois + mois).padStart(2, '0')}-${String(j).padStart(2, '0')}`;
  const op = (id: string, date: string, amount: number, label = 'VIR LIVRET EXEMPLE'): Operation => ({ id, accountId: 'acc-principal', origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated' });
  const mensuel = { interval: 1, unit: 'month', anchorDate: jour(0, 1) } as const;
  let l: Ledger = {
    ...emptyLedger(),
    accounts: [
      { id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: 300000, openingDate: jour(0, 1) },
      { id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: jour(0, 1) },
    ],
    tirelires: (['Épargne', 'Vacances'] as const).map((name, i) => ({ id: ['epargne', 'vacances'][i]!, name, placement: [{ accountId: 'livret', share: { kind: 'variable' } }], openingDate: jour(0, 1), openingBalances: [], rollover: [{ mode: 'unlimited' }] })),
    needs: [
      { id: 'b-epargne', tirelireId: 'epargne', kind: 'goal', amount: 1000000, monthlyAmount: 20000, priority: 30 },
      { id: 'b-vacances', tirelireId: 'vacances', kind: 'recurring', amount: 5000, periodicity: mensuel, priority: 20 },
    ],
    plannedFlows: [
      {
        id: 'ordre',
        name: 'Virement Livret',
        kind: 'transfer',
        amount: -25000,
        accountId: 'acc-principal',
        counterpartAccountId: 'livret',
        periodicity: mensuel,
        dateWindowDays: 5,
        amountTolerance: { pct: 20 },
        labelPattern: 'VIR LIVRET EXEMPLE',
        action: { allocation: [{ tirelireId: 'epargne', share: { kind: 'fixed', amount: -20000 } }, { tirelireId: 'vacances', share: { kind: 'fixed', amount: -5000 } }] },
      },
    ],
    operations: [op('aout', jour(0, 3), -25000), op('temoin', jour(1, 28), -1000, 'CARTE BOULANGERIE'), op('oct', jour(2, 3), -50000), op('ponctuel', jour(2, 20), -30000)],
  };
  runPipeline(l, '2026-01-01', '2027-12-31', (p) => (l = applyPatchToLedger(l, p)));
  return l;
}
