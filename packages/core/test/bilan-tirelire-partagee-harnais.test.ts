// Harnais d'audit de #498
// Harnais d'audit de #498 : au Bilan, une catégorie qui partage sa tirelire n'a ni cible ni suggestion.
// Harnais d'audit de #498 (niveau 2 : un cas faux, l'usage restant possible).
import { describe, expect, it } from 'vitest';
import { euros, exampleLedger, lastPeriods, reviewCategories, type Ledger, type Operation, type SubOperation } from '../src/index.js';

function ledgerPartage(): Ledger {
  const l = exampleLedger();
  // « Alimentation » (tirelire env-alim, besoin récurrent) reçoit une seconde catégorie liée : Hygiène.
  l.categories.push({ id: 'cat-hyg', name: 'Hygiène', nature: 'expense', tirelireId: 'env-alim' });
  const months = ['2026-03-05', '2026-04-05', '2026-05-05', '2026-06-05', '2026-07-05', '2026-08-05'];
  months.forEach((d, i) => {
    for (const [cat, montant] of [['cat-alim', 500], ['cat-hyg', 150]] as const) {
      const op: Operation = { id: `op-${cat}-${i}`, accountId: 'acc-principal', origin: 'imported', date: d, label: cat, normalizedLabel: cat, amount: euros(-montant), state: 'reconciled' };
      const al: SubOperation = { id: `al-${cat}-${i}`, operationId: op.id, categoryId: cat, tirelireId: 'env-alim', share: { kind: 'fixed', amount: op.amount } };
      l.operations.push(op);
      l.subOperations.push(al);
    }
  });
  return l;
}

describe('bilan : catégories qui partagent leur tirelire', () => {
  it('[niveau 2] sans cible ni suggestion pour les catégories qui partagent, ligne Budget inchangée', () => {
    const l = ledgerPartage();
    const rows = reviewCategories(l, lastPeriods(l, '2026-09-06', 12));
    for (const id of ['cat-alim', 'cat-hyg']) {
      const r = rows.find((x) => x.categoryId === id)!;
      expect(r.target).toBeUndefined();
      expect(r.suggestion).toBeUndefined();
      expect(r.avg6).toBeGreaterThan(0);
    }
    const budget = rows.find((x) => x.categoryId === undefined && x.tirelireId === 'env-alim')!;
    expect(budget.target).toBe(euros(900));
    expect(budget.suggestion).toBeDefined();
  });

  it('[niveau 2] une catégorie seule garde cible et suggestion ; elles reviennent à la suppression de l’autre', () => {
    const l = ledgerPartage();
    l.categories.find((c) => c.id === 'cat-hyg')!.deletedAt = '2026-09-01T00:00:00Z';
    const r = reviewCategories(l, lastPeriods(l, '2026-09-06', 12)).find((x) => x.categoryId === 'cat-alim')!;
    expect(r.target).toBe(euros(900));
    expect(r.suggestion).toBeDefined();
  });
});
