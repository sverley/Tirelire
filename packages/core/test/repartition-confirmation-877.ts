/** Le grand livre de l'exemple de #877, pour ses tests : données inventées (D84). Lu le 20 octobre 2026. */
import { applyPatchToLedger, emptyLedger, normalizeLabel, runPipeline, type Id, type ISODate, type Ledger, type Operation } from '../src/index.js';

export const PRINCIPAL = 'acc-principal';
export const CHARGES = 'charges';
export const JOUR: ISODate = '2026-10-20';

export const op = (id: Id, date: ISODate, amount: number, label: string, accountId: Id = PRINCIPAL, plus: Partial<Operation> = {}): Operation => ({ id, accountId, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated', ...plus });

export const retour = op('retour', '2026-10-14', 18000, 'VIR RECU DE: M. DUPONT MOTIF: EAU');
export const divers = op('divers', '2026-10-16', 5000, 'VIR RECU DE: M. DUPONT MOTIF: DIVERS');
export const complement = op('complement', '2026-10-18', -15000, 'VIR INST COMPLEMENT');
export const recu = op('recu', '2026-10-19', 15000, 'VIR RECU COMPLEMENT', CHARGES);

export interface Variante {
  /** La facture d'eau est classée sur « Eau » ; vrai par défaut. */
  facture?: boolean;
  /** « Charges » a un solde de départ ; vrai par défaut. */
  soldeConnu?: boolean;
  /** « Charges » héberge « Eau » et « Assurance » ; vrai par défaut. */
  tirelires?: boolean;
}

/** L'exemple de l'issue, ces opérations en plus, passées à l'import. */
export function livre(operations: Operation[] = [retour], { facture = true, soldeConnu = true, tirelires = true }: Variante = {}): Ledger {
  const ouvre = '2026-08-01';
  let l: Ledger = {
    ...emptyLedger({ periodStartDay: 1 }),
    accounts: [
      { id: PRINCIPAL, name: 'Compte courant', kind: 'principal', openingBalance: 200000, openingDate: ouvre },
      { id: CHARGES, name: 'Charges', kind: 'courant', ...(soldeConnu ? { openingBalance: 0, openingDate: ouvre } : {}) },
    ],
    tirelires: tirelires ? [['eau', 'Eau'], ['assurance', 'Assurance']].map(([id, name]) => ({ id: id!, name: name!, placement: [{ accountId: CHARGES, share: { kind: 'variable' as const } }], openingDate: ouvre, openingBalances: [], rollover: [{ mode: 'unlimited' as const }] })) : [],
    needs: tirelires
      ? [
          { id: 'b-eau', tirelireId: 'eau', name: 'Eau', kind: 'recurring', amount: 18000, periodicity: { interval: 3, unit: 'month', anchorDate: '2026-10-12' }, priority: 10 },
          { id: 'b-assurance', tirelireId: 'assurance', name: 'Assurance', kind: 'recurring', amount: 48000, periodicity: { interval: 1, unit: 'year', anchorDate: '2027-03-01' }, priority: 20 },
        ]
      : [],
    plannedFlows: [
      {
        id: 'ordre',
        name: 'Virement Charges',
        kind: 'transfer',
        amount: -10000,
        accountId: PRINCIPAL,
        counterpartAccountId: CHARGES,
        periodicity: { interval: 1, unit: 'month', anchorDate: ouvre },
        dateWindowDays: 5,
        labelPattern: 'PROVISIONS CHARGES',
        ...(tirelires ? { action: { allocation: [{ tirelireId: 'eau', share: { kind: 'fixed', amount: -6000 } }, { tirelireId: 'assurance', share: { kind: 'fixed', amount: -4000 } }] } } : {}),
      },
    ],
    operations: [
      ...['08', '09', '10'].map((m) => op(`ordre-${m}`, `2026-${m}-01`, -10000, 'VIR PERM POUR: M. DUPONT MOTIF: PROVISIONS CHARGES')),
      op('facture', '2026-10-12', -18000, 'PRELEVEMENT DE: EAU DU SUD', PRINCIPAL, facture ? { state: 'locked' } : {}),
      ...operations,
    ],
    subOperations: facture && tirelires ? [{ id: 's-facture', operationId: 'facture', tirelireId: 'eau', share: { kind: 'variable' } }] : [],
  };
  runPipeline(l, '2026-01-01', '2027-12-31', (p) => (l = applyPatchToLedger(l, p)));
  return l;
}
