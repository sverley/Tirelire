// Harnais d'audit de #534 — ce qui reste à classer au cœur, niveau 2 (D83 : une règle du Bilan donnerait un résultat faux).
// Harnais d'audit de #534 — (suite) la phrase, la ligne et la cible, sans navigateur.
// Elle ne rend pas au registre : un harnais de niveau 2, joué au seuil 2.
import { describe, expect, it } from 'vitest';
import { euros, exampleLedger, lastPeriods, readBudgetComparison, unclassifiedSpending, type Ledger, type Operation } from '../src/index.js';

const JOUR = '2026-06-02';

/** « Courses », besoin récurrent de 600 € par période, lu le 2 juin 2026 ; des achats classés, puis des achats à classer. */
function courses(classes: boolean, aClasser: [string, number][] = []): Ledger {
  const l = exampleLedger();
  l.operations = [];
  l.subOperations = [];
  l.shortfallAnswers = [];
  l.settings.periodStartDay = 1;
  l.needs = l.needs.filter((n) => n.id !== 'need-alim-apres');
  const need = l.needs.find((n) => n.id === 'need-alim')!;
  need.amount = euros(600);
  delete need.activeTo;
  need.periodicity = { interval: 1, unit: 'month', anchorDate: '2025-09-01' };
  const add = (id: string, date: string, montant: number, classe: boolean) => {
    const op: Operation = { id, accountId: 'acc-principal', origin: 'imported', date, label: 'ACHAT', normalizedLabel: 'ACHAT', amount: euros(-montant), state: 'reconciled' };
    l.operations.push(op);
    if (classe) l.subOperations.push({ id: `al-${id}`, operationId: id, categoryId: 'cat-alim', tirelireId: 'env-alim', share: { kind: 'fixed', amount: op.amount } });
  };
  if (classes) for (const [i, d] of ['2026-02-20', '2026-03-20', '2026-04-20', '2026-05-20'].entries()) add(`c${i}`, d, 300, true);
  else add('c-ancre', '2026-01-10', 10, false);
  aClasser.forEach(([d, m], i) => add(`x${i}`, d, m, false));
  return l;
}

const ligneBudget = (l: Ledger, horizon = 6) => readBudgetComparison(l, lastPeriods(l, JOUR, horizon), horizon, JOUR).lines.find((x) => x.review.name === 'Budget « Alimentation »')!;

describe('[niveau 2] #534 · ce qui reste à classer', () => {
  it('[niveau 2] le nombre et la somme des dépenses à classer sur les périodes lues, hors virement interne, hors période en cours', () => {
    const l = courses(true, [['2026-03-03', 100], ['2026-04-03', 50], ['2026-06-01', 999]]);
    l.operations.push({ id: 'vir', accountId: 'acc-principal', origin: 'imported', date: '2026-04-04', label: 'VIR', normalizedLabel: 'VIR', amount: euros(-700), state: 'reconciled', transferAccountId: 'acc-livret' });
    expect(unclassifiedSpending(l, lastPeriods(l, JOUR, 6), JOUR)).toEqual({ count: 2, total: euros(150) });
    // À 3 périodes, mars n'est plus lu.
    expect(unclassifiedSpending(l, lastPeriods(l, JOUR, 3), JOUR)).toEqual({ count: 1, total: euros(50) });
  });

  it('[niveau 2] tant qu’une dépense reste à classer, aucune ligne ne conclut « sous le budget » ni ne suggère de cible ; « au-dessus » reste dit', () => {
    const l = courses(true, [['2026-05-03', 20]]);
    const r = readBudgetComparison(l, lastPeriods(l, JOUR, 6), 6, JOUR);
    expect(r.toClassify).toEqual({ count: 1, total: euros(20) });
    const alim = ligneBudget(l);
    expect(alim.gap).toBeLessThan(0);
    expect(alim.verdict).toBeUndefined();
    expect(alim.suggestion).toBeUndefined();
    // Dépassement déjà acquis : « au-dessus » reste dit.
    const gros = courses(true, [['2026-05-03', 20]]);
    gros.operations.filter((o) => o.id.startsWith('c')).forEach((o) => (o.amount = euros(-900)));
    gros.subOperations.forEach((s) => (s.share = { kind: 'fixed', amount: euros(-900) }));
    expect(ligneBudget(gros).verdict).toBe('over');
    expect(ligneBudget(gros).suggestion).toBeUndefined();
  });

  it('[niveau 2] sans dépense à classer, la ligne se lit comme avant : « sous le budget » et cible suggérée', () => {
    const l = courses(true);
    const r = readBudgetComparison(l, lastPeriods(l, JOUR, 6), 6, JOUR);
    expect(r.toClassify).toBeUndefined();
    const alim = ligneBudget(l);
    expect(alim.verdict).toBe('under');
    expect(alim.suggestion).toBeDefined();
  });

  it('[niveau 2] une ligne à cible sans aucune dépense classée dit « aucune dépense classée », qu’il reste ou non des dépenses à classer', () => {
    for (const reste of [[], [['2026-03-03', 100]] as [string, number][]]) {
      const l = courses(false, reste);
      expect(ligneBudget(l).verdict).toBe('none-classified');
    }
  });
  it('[niveau 2] les deux conclusions se disent selon l’écart : « au-dessus » pour des achats bien supérieurs à la cible, « sous le budget » pour des achats bien inférieurs', () => {
    const alim = (m: number) => {
      const x = courses(true);
      x.operations.filter((o) => o.id.startsWith('c')).forEach((o) => (o.amount = euros(-m)));
      x.subOperations.forEach((s) => (s.share = { kind: 'fixed', amount: euros(-m) }));
      return ligneBudget(x).verdict;
    };
    expect(alim(900)).toBe('over');
    expect(alim(1)).toBe('under');
  });
});
