/**
 * Harnais d'audit de #497 — les moyennes du Bilan et la cible suggérée ne lisent que des périodes
 * terminées et complètes (D25). Côté cœur ; l'écart à l'écran : `apps/web/test/bilan-ecart-moyenne-ecran-harnais.test.ts`.
 * Chaque test reprend un point du « Fait quand » sous son numéro (1, 2, 3), au niveau 2 (D83) : une
 * règle métier fausse, l'usage restant possible. Composé parmi les tests du codeur, déplacés ici ;
 * aucun niveau 0 ou 1, donc pas de ligne `Harnais` au registre.
 */
import { describe, expect, it } from 'vitest';
import { euros, exampleLedger, lastPeriods, reviewCategories, type Ledger, type Operation } from '../src/index.js';

/** « Courses » : besoin récurrent de 600 € par période, 650 € dépensés le 20 de janvier à mai 2026, 10 € le 1er juin. */
function courses(): Ledger {
  const l = exampleLedger();
  l.operations = [];
  l.subOperations = [];
  l.settings.periodStartDay = 1;
  l.needs = l.needs.filter((n) => n.id !== 'need-alim-apres');
  const need = l.needs.find((n) => n.id === 'need-alim')!;
  need.amount = euros(600);
  delete need.activeTo;
  need.periodicity = { interval: 1, unit: 'month', anchorDate: '2026-01-01' };
  const depenses: [string, number][] = [['2026-01-20', 650], ['2026-02-20', 650], ['2026-03-20', 650], ['2026-04-20', 650], ['2026-05-20', 650], ['2026-06-01', 10]];
  depenses.forEach(([date, montant], i) => {
    const op: Operation = { id: `op-c-${i}`, accountId: 'acc-principal', origin: 'imported', date, label: 'COURSES', normalizedLabel: 'COURSES', amount: euros(-montant), state: 'reconciled' };
    l.operations.push(op);
    l.subOperations.push({ id: `al-c-${i}`, operationId: op.id, categoryId: 'cat-alim', tirelireId: 'env-alim', share: { kind: 'fixed', amount: op.amount } });
  });
  return l;
}
const lire = (l: Ledger, jour: string) => reviewCategories(l, lastPeriods(l, jour, 12), jour).find((r) => r.categoryId === 'cat-alim')!;

describe('[niveau 2] les moyennes et la cible suggérée ne lisent que des périodes terminées et complètes', () => {
  it('[niveau 2] point 1 : lu le 31 mai puis le 2 juin 2026, mêmes moyennes et même cible', () => {
    const l = courses();
    const mai = lire(l, '2026-05-31');
    expect(mai.avg3).toBe(euros(650));
    expect(mai.avg6).toBe(euros(650));
    expect(mai.suggestion).toBe(euros(680));
    const juin = lire(l, '2026-06-02');
    expect(juin.avg3).toBe(euros(650));
    expect(juin.avg6).toBe(euros(650));
    expect(juin.avg12).toBe(euros(650));
    expect(juin.suggestion).toBe(euros(680));
  });

  it('[niveau 2] point 3 : la période en cours reste affichée, min, max, last et total inchangés', () => {
    const juin = lire(courses(), '2026-06-02');
    expect(juin.periods.at(-1)!.spent).toBe(euros(10));
    expect(juin.last).toBe(euros(10));
    expect(juin.min).toBe(euros(10));
    expect(juin.max).toBe(euros(650));
    expect(juin.totalSpent).toBe(euros(3260));
  });

  it('[niveau 2] point 2 : la période partielle n’entre pas ; sans période terminée et complète, moyenne 0 et pas de cible', () => {
    const l = courses();
    // Janvier commence avant la première opération (20 janvier) : partielle.
    const fevrier = lire(l, '2026-02-10');
    expect(fevrier.periods[fevrier.periods.length - 2]!.partial).toBe(true);
    expect(fevrier.avg3).toBe(0);
    expect(fevrier.suggestion).toBeUndefined();
    // Mars : seule février est terminée et complète, une période ne fait pas une cible.
    const mars = lire(l, '2026-03-10');
    expect(mars.avg3).toBe(euros(650));
    expect(mars.suggestion).toBeUndefined();
  });
});
