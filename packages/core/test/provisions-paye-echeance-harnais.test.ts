/**
 * Harnais d'audit de #499 — « Au Bilan, le payé d'une échéance est ce qui l'a payée, pas tous les
 * débits de sa tirelire » (D29, D88, principe 13). Hors registre : niveau 2 (un cas est faux).
 *
 * Composé après le codage (auditeur.md, étape 2) : les tests du codeur qui tranchent les points 2,
 * 3 et 4 du « Fait quand » (repris de `provisions-paye-echeance.test.ts`), plus le mien pour le
 * point 1 : un débit de la tirelire que le prélèvement du besoin ne réalise pas ne compte pas.
 * Le point 5 (le Bilan) est tranché par la relecture : `Review.svelte` affiche les valeurs du cœur.
 */
import { describe, expect, it } from 'vitest';
import { euros, exampleLedger, reviewProvisions, type Ledger } from '../src/index.js';

/** Une tirelire à 2 000 €, deux échéances annuelles, payées chacune par le prélèvement de son besoin (#499). */
function deuxEcheances(): Ledger {
  const l = exampleLedger();
  l.operations = [];
  l.subOperations = [];
  l.plannedFlows = [];
  l.needs = [];
  l.shortfallAnswers = [];
  const e = l.tirelires.find((x) => x.id === 'env-tf')!;
  e.openingDate = '2026-01-01';
  e.openingBalances = [{ accountId: 'acc-livret', amount: euros(2000) }];
  const per = (anchorDate: string) => ({ interval: 12, unit: 'month' as const, anchorDate });
  l.needs.push(
    { id: 'need-a', tirelireId: e.id, kind: 'dueDate', name: 'Taxe A', amount: euros(1200), periodicity: per('2026-10-15'), priority: 1 },
    { id: 'need-b', tirelireId: e.id, kind: 'dueDate', name: 'Assurance B', amount: euros(600), periodicity: per('2026-10-20'), priority: 2 },
  );
  const flux = (id: string, anchorDate: string, montant: number) => ({
    id, name: id, kind: 'dueDate' as const, amount: euros(-montant), accountId: 'acc-principal', action: { tirelireId: e.id },
    periodicity: per(anchorDate), dateWindowDays: 5, labelPattern: id.toUpperCase(),
  });
  l.plannedFlows.push(flux('flow-a', '2026-10-15', 1200));
  l.plannedFlows.push(flux('flow-b', '2026-10-20', 600));
  const paie = (id: string, date: string, montant: number, flow: string) => {
    l.operations.push({ id, accountId: 'acc-principal', origin: 'imported', date, label: id, normalizedLabel: id, amount: euros(-montant), state: 'reconciled', plannedFlowId: flow, plannedDate: date });
    l.subOperations.push({ id: `s-${id}`, operationId: id, tirelireId: e.id, share: { kind: 'fixed', amount: euros(-montant) } });
  };
  paie('op-a', '2026-10-15', 1200, 'flow-a');
  paie('op-b', '2026-10-20', 600, 'flow-b');
  return l;
}

describe('[niveau 2] bilan des provisions : le payé d’une échéance est ce que son prélèvement a payé (#499)', () => {
  it('deux échéances payées à leur montant : payé exact, écart nul, provisionné borné à la cible', () => {
    const rows = reviewProvisions(deuxEcheances(), '2026-01-01', '2026-11-30');
    const a = rows.find((r) => r.needId === 'need-a')!;
    const b = rows.find((r) => r.needId === 'need-b')!;
    expect([a.paid, a.variance, a.provisioned]).toEqual([euros(1200), 0, euros(1200)]);
    expect([b.paid, b.variance, b.provisioned]).toEqual([euros(600), 0, euros(600)]);
  });

  it('une échéance sans prélèvement rattaché n’a ni payé lu ni écart', () => {
    const l = deuxEcheances();
    l.plannedFlows = [];
    const rows = reviewProvisions(l, '2026-01-01', '2026-11-30');
    for (const r of rows) expect([r.paid, r.variance]).toEqual([0, 0]);
  });

  it('un débit de la même tirelire que le prélèvement ne réalise pas ne compte pas dans le payé', () => {
    const l = deuxEcheances();
    l.operations.push({ id: 'op-autre', accountId: 'acc-principal', origin: 'imported', date: '2026-10-18', label: 'AUTRE', normalizedLabel: 'AUTRE', amount: euros(-300), state: 'reconciled' });
    l.subOperations.push({ id: 's-op-autre', operationId: 'op-autre', tirelireId: 'env-tf', share: { kind: 'fixed', amount: euros(-300) } });
    const rows = reviewProvisions(l, '2026-01-01', '2026-11-30');
    const a = rows.find((r) => r.needId === 'need-a')!;
    const b = rows.find((r) => r.needId === 'need-b')!;
    expect([a.paid, a.variance, b.paid, b.variance]).toEqual([euros(1200), 0, euros(600), 0]);
  });
});
