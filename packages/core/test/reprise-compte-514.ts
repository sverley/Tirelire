/** Le grand livre de l'exemple de #514, pour ses tests : données inventées (D84). Lu le 20 octobre 2026. */
import { applyPatchToLedger, emptyLedger, normalizeLabel, runPipeline, type Account, type Id, type ISODate, type Ledger, type Need, type Operation, type PlacementPart, type Tirelire } from '../src/index.js';

export const PRINCIPAL = 'acc-principal';
export const CHARGES = 'charges';
export const LIVRET = 'livret';
export const JOUR: ISODate = '2026-10-20';

export const op = (id: Id, date: ISODate, amount: number, label: string, plus: Partial<Operation> = {}): Operation => ({ id, accountId: PRINCIPAL, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated', ...plus });
/** Un retour de « Charges », confirmé. */
export const retour = (id: Id, date: ISODate, amount: number, motif: string, plus: Partial<Operation> = {}): Operation => op(id, date, amount, `VIR RECU DE: M. DUPONT MOTIF: ${motif}`, { state: 'locked', transferAccountId: CHARGES, ...plus });
export const reste = (accountId: Id): PlacementPart[] => [{ accountId, share: { kind: 'variable' } }];
export const tirelire = (id: Id, name: string, placement: PlacementPart[], openingDate: ISODate, plus: Partial<Tirelire> = {}): Tirelire => ({ id, name, placement, openingDate, openingBalances: [], rollover: [{ mode: 'unlimited' }], ...plus });
export const besoin = (id: Id, tirelireId: Id, amount: number, mois: number, anchorDate: ISODate, priority: number): Need => ({ id, tirelireId, name: id, kind: 'recurring', amount, periodicity: { interval: mois, unit: 'month', anchorDate }, priority });

export interface Variante {
  /** Le premier jour de tout ; le 1er août par défaut. */
  ouvre?: ISODate;
  /** « Charges » a un solde de départ ; vrai par défaut. */
  soldeConnu?: boolean;
  /** Les placements de « Eau » et « Assurance » ; « le reste sur Charges » par défaut. */
  placement?: PlacementPart[];
  /** L'ordre « Virement Charges » et ses virements ; vrais par défaut. */
  ordre?: boolean;
  operations?: Operation[];
}

/** L'exemple de l'issue. */
export function livre({ ouvre = '2026-08-01', soldeConnu = true, placement = reste(CHARGES), ordre = true, operations = [] }: Variante = {}): Ledger {
  const depart = (balance: number): Partial<Account> => ({ openingBalance: balance, openingDate: ouvre });
  let l: Ledger = {
    ...emptyLedger({ periodStartDay: 1 }),
    accounts: [
      { id: PRINCIPAL, name: 'Compte courant', kind: 'principal', ...depart(200000) },
      { id: CHARGES, name: 'Charges', kind: 'courant', ...(soldeConnu ? depart(0) : {}) },
      { id: LIVRET, name: 'Livret', kind: 'epargne', ...depart(0) },
    ],
    tirelires: [tirelire('eau', 'Eau', placement, ouvre), tirelire('assurance', 'Assurance', placement, ouvre), tirelire('epargne', 'Épargne', reste(LIVRET), ouvre)],
    needs: [besoin('b-eau', 'eau', 18000, 3, '2026-10-12', 10), besoin('b-assurance', 'assurance', 48000, 12, '2027-03-01', 20)],
    plannedFlows: ordre
      ? [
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
            action: { allocation: [{ tirelireId: 'eau', share: { kind: 'fixed', amount: -6000 } }, { tirelireId: 'assurance', share: { kind: 'fixed', amount: -4000 } }] },
          },
        ]
      : [],
    operations: [
      ...(ordre ? ['08', '09', '10'].filter((m) => `2026-${m}-01` >= ouvre).map((m) => op(`ordre-${m}`, `2026-${m}-01`, -10000, 'VIR PERM POUR: M. DUPONT MOTIF: PROVISIONS CHARGES')) : []),
      op('facture', '2026-10-12', -18000, 'PRELEVEMENT DE: EAU DU SUD'),
      ...(ordre ? [retour('retour', '2026-10-14', 18000, 'EAU')] : []),
      ...operations,
    ],
  };
  runPipeline(l, '2026-01-01', '2027-12-31', (p) => (l = applyPatchToLedger(l, p)));
  return l;
}
