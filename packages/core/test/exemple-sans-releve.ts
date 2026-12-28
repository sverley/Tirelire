/**
 * L'exemple avant tout relevé : le même foyer, le même budget, au début de sa période en cours, sans
 * aucune opération importée (#898). C'est l'exemple d'un budget tenu sans banque (U1), ou celui d'un
 * projet dont un test importe le premier relevé : les soldes sont ceux que l'exemple a à cette date
 * (`exampleBalancesAtPeriodStart`), et les opérations saisies restent. Le salaire d'août, que le relevé
 * apporte dans l'exemple, y est une saisie qui rapproche son occurrence.
 *
 * Un test qui lit le mois en cours ou le passé part de `exampleLedger()` (D108).
 */
import { exampleBalancesAtPeriodStart, exampleLedger, type Ledger } from '../src/index.js';

export function exempleSansReleve(): Ledger {
  const l = exampleLedger();
  const soldes = exampleBalancesAtPeriodStart(l);
  for (const a of l.accounts) Object.assign(a, { openingBalance: soldes.accounts.get(a.id)!, openingDate: soldes.date });
  for (const t of l.tirelires) Object.assign(t, { openingBalances: soldes.tirelires.get(t.id)!, openingDate: soldes.date });
  const salaire = l.operations.find((o) => o.label === 'VIR SALAIRE AOUT')!;
  salaire.origin = 'manual';
  l.operations = l.operations.filter((o) => o.origin === 'manual');
  const gardees = new Set(l.operations.map((o) => o.id));
  l.subOperations = l.subOperations.filter((s) => gardees.has(s.operationId));
  return l;
}

/**
 * L'exemple, le « Livret A » au solde inconnu : ni solde initial saisi, ni relevé importé. Le relevé du livret est
 * dans l'exemple depuis #899 ; les virements du compte courant y restent, sans la ligne qui leur répond.
 */
export function exempleLivretAuSoldeInconnu(): Ledger {
  const l = exampleLedger();
  const livret = l.accounts.find((a) => a.id === 'acc-livret')!;
  delete livret.openingBalance;
  delete livret.openingDate;
  const duLivret = new Set(l.operations.filter((o) => o.accountId === livret.id).map((o) => o.id));
  l.operations = l.operations.filter((o) => !duLivret.has(o.id));
  for (const o of l.operations) if (o.transferOperationId && duLivret.has(o.transferOperationId)) delete o.transferOperationId;
  l.subOperations = l.subOperations.filter((s) => !duLivret.has(s.operationId));
  return l;
}
