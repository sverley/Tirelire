/**
 * Harnais d'audit de #496 — une échéance dont le montant ne se divise pas par ses périodes est
 * réunie au centime, sans manque ni lissage à 0,00 € (D29 amendée, D60, D88, D96).
 *
 * Composé des tests du codeur, complétés. Chaque suite tranche une ou plusieurs phrases du « Fait
 * quand » de l'issue, qu'elle nomme par leur numéro ; toutes au niveau 2 (D83) : une règle de la
 * dotation, du plan ou du lissage donnerait un résultat faux, l'usage restant possible. Le point 7
 * (les documents) se vérifie à la relecture.
 */
import { describe, expect, it } from 'vitest';
import {
  computePlan,
  dueDateShortfalls,
  emptyLedger,
  euros,
  exampleLedger,
  indexLedger,
  proposeSmoothing,
  readAlerts,
  smoothingAnswer,
  tirelireBalance,
  tirelireTimeline,
  budgetPeriodContaining,
  type Ledger,
  type Need,
} from '../src/index.js';

const OUVERTURE = '2026-01-01';

/** Une tirelire ouverte le 1er janvier 2026 à zéro, avec ce seul besoin, en périodes calendaires. */
function avec(need: Omit<Need, 'id' | 'tirelireId' | 'priority'>, opts: { livret?: boolean; salaire?: boolean } = {}): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: 0, openingDate: '2025-12-01' });
  if (opts.livret) l.accounts.push({ id: 'acc-livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2025-12-01' });
  l.tirelires.push({
    id: 'env',
    name: 'tf',
    placement: opts.livret ? [{ accountId: 'acc-livret', share: { kind: 'variable' } }] : [],
    openingBalances: [],
    openingDate: OUVERTURE,
  });
  l.needs.push({ id: 'need', tirelireId: 'env', priority: 10, ...need });
  if (opts.salaire)
    l.plannedFlows.push({
      id: 'flow-salaire',
      name: 'Salaire',
      kind: 'income',
      amount: euros(2000),
      accountId: 'acc-principal',
      action: {},
      periodicity: { interval: 1, unit: 'month', anchorDate: '2025-12-28' },
      dateWindowDays: 3,
      amountTolerance: { pct: 10 },
    } as never);
  return l;
}

const taxe = (opts?: { livret?: boolean; salaire?: boolean }) =>
  avec({ kind: 'dueDate', amount: euros(1000), periodicity: { interval: 1, unit: 'year', anchorDate: '2026-12-15' } }, opts);

/** Le paiement de l'échéance, sur le compte principal, porté par la tirelire. */
function payer(l: Ledger, date: string, montant: number): Ledger {
  l.operations.push({ id: `op-${date}`, accountId: 'acc-principal', origin: 'manual', date, label: 'Taxe', normalizedLabel: 'TAXE', amount: -montant, state: 'locked' });
  l.subOperations.push({ id: `so-${date}`, operationId: `op-${date}`, tirelireId: 'env', share: { kind: 'fixed', amount: -montant } });
  return l;
}

/** Les dotations de la tirelire, période par période, de janvier 2026 à la période de `jusque`. */
function dotations(l: Ledger, jusque: string): number[] {
  const idx = indexLedger(l);
  return tirelireTimeline(idx.tireliresById.get('env')!, idx, jusque).map((s) => s.dotation);
}

function solde(l: Ledger, date: string): number {
  const idx = indexLedger(l);
  return tirelireBalance(idx.tireliresById.get('env')!, idx, date);
}

describe('[niveau 2] #496 · 2. l’échéance de 1 000 € par an', () => {
  it('croisière 83,33 € ; 83,37 € en décembre ; 1 000,00 € au 14 décembre 2026', () => {
    const l = taxe();
    const d = dotations(l, '2026-12-14');
    expect(d).toEqual([...Array(11).fill(8333), 8337]);
    expect(solde(l, '2026-12-14')).toBe(euros(1000));
    const plan = computePlan(l, '2026-03-10');
    expect(plan.lines[0]!.cruise).toBe(8333);
  });

  it('aucun manque ni lissage le 10 janvier 2026, ni le 10 janvier 2027 après le paiement ; 1 000,00 € au 14 décembre 2027', () => {
    expect(dueDateShortfalls(taxe(), '2026-01-10')).toEqual([]);
    const paye = payer(taxe(), '2026-12-15', euros(1000));
    expect(dueDateShortfalls(paye, '2027-01-10')).toEqual([]);
    expect(solde(paye, '2027-12-14')).toBe(euros(1000));
    expect(dotations(paye, '2027-12-14').slice(12)).toEqual([...Array(11).fill(8333), 8337]);
  });

  it('l’alerte du manque n’est pas émise', () => {
    const paye = payer(taxe(), '2026-12-15', euros(1000));
    expect(readAlerts(taxe(), { today: '2026-01-10', count: 12 }, ['dueDateShortfall'])).toEqual([]);
    expect(readAlerts(paye, { today: '2027-01-10', count: 12 }, ['dueDateShortfall'])).toEqual([]);
  });
});

describe('[niveau 2] #496 · 1 et 3. le récurrent trimestriel, reste positif ou négatif', () => {
  const trimestre = (montant: number) =>
    avec({ kind: 'recurring', amount: euros(montant), periodicity: { interval: 3, unit: 'month', anchorDate: OUVERTURE } });

  it('100 € tous les trois mois : 33,34 € en janvier, avril, juillet, octobre ; 33,33 € les autres mois', () => {
    const d = dotations(trimestre(100), '2026-12-31');
    expect(d).toEqual([3334, 3333, 3333, 3334, 3333, 3333, 3334, 3333, 3333, 3334, 3333, 3333]);
    for (let i = 0; i < 12; i += 3) expect(d[i]! + d[i + 1]! + d[i + 2]!).toBe(euros(100));
  });

  it('200 € tous les trois mois : croisière 66,67 €, 66,66 € dans la période de chaque occurrence', () => {
    const l = trimestre(200);
    const d = dotations(l, '2026-12-31');
    expect(d).toEqual([6666, 6667, 6667, 6666, 6667, 6667, 6666, 6667, 6667, 6666, 6667, 6667]);
    for (let i = 0; i < 12; i += 3) expect(d[i]! + d[i + 1]! + d[i + 2]!).toBe(euros(200));
    expect(computePlan(l, '2026-01-10').lines[0]!.cruise).toBe(6667);
  });

  it('un versement de 1 000 € par an verse exactement son montant sur un cycle', () => {
    const l = avec({ kind: 'payout', amount: euros(1000), periodicity: { interval: 12, unit: 'month', anchorDate: '2026-12-01' } });
    l.tirelires[0]!.openingBalances = [{ accountId: 'acc-principal', amount: euros(1000) }];
    const d = dotations(l, '2026-12-31');
    expect(d).toEqual([...Array(11).fill(-8333), -8337]);
    expect(d.reduce((s, x) => s + x, 0)).toBe(euros(-1000));
  });

  it('un besoin sans périodicité, mensuel, hebdomadaire ou un objectif ne porte aucun reste', () => {
    const sans = avec({ kind: 'dueDate', amount: euros(1000) });
    expect(new Set(dotations(sans, '2026-12-31'))).toEqual(new Set([8333]));
    const mensuel = avec({ kind: 'recurring', amount: 10001, periodicity: { interval: 1, unit: 'month', anchorDate: OUVERTURE } });
    expect(new Set(dotations(mensuel, '2026-12-31'))).toEqual(new Set([10001]));
    const hebdo = avec({ kind: 'recurring', amount: euros(100), periodicity: { interval: 3, unit: 'week', anchorDate: OUVERTURE } });
    expect(new Set(dotations(hebdo, '2026-12-31')).size).toBe(1);
    const objectif = avec({ kind: 'goal', amount: euros(1000), monthlyAmount: 3333, periodicity: { interval: 1, unit: 'year', anchorDate: '2026-12-15' } });
    expect(new Set(dotations(objectif, '2026-12-31'))).toEqual(new Set([3333]));
  });
});

describe('[niveau 2] #496 · 4 et 5. l’ordre permanent ne change pas ; la marge compte le reste', () => {
  it('le plan de décembre propose le même ordre que celui de novembre', () => {
    const l = taxe({ livret: true, salaire: true });
    const nov = computePlan(l, '2026-11-10');
    const dec = computePlan(l, '2026-12-10');
    const ordre = (p: ReturnType<typeof computePlan>) => p.transfers.find((t) => t.accountId === 'acc-livret');
    expect(ordre(dec)?.permanent).toBe(8333);
    expect(ordre(dec)?.permanent).toBe(ordre(nov)?.permanent);
    expect(ordre(dec)?.proposal).toEqual(ordre(nov)?.proposal);
    expect(dec.warnings.filter((w) => w.code === 'bankOrderDrift' || w.code === 'bankOrderPartDrift')).toEqual([]);
  });

  it('la marge de décembre baisse du reste d’arrondi ; celle d’un reste négatif monte', () => {
    const l = taxe({ salaire: true });
    const nov = computePlan(l, '2026-11-10');
    const dec = computePlan(l, '2026-12-10');
    expect(nov.totals.margin - dec.totals.margin).toBe(4);
    const neg = avec({ kind: 'recurring', amount: euros(200), periodicity: { interval: 3, unit: 'month', anchorDate: OUVERTURE } }, { salaire: true });
    expect(computePlan(neg, '2026-01-10').totals.margin - computePlan(neg, '2026-02-10').totals.margin).toBe(1);
  });
});

describe('[niveau 2] #496 · 6. aucune part de lissage à 0,00 €', () => {
  const de = budgetPeriodContaining('2027-01-10', 1);

  it('8 centimes sur 12 périodes : 8 parts de 0,01 € sur les 8 premières', () => {
    const parts = proposeSmoothing(8, de, '2027-12-15', 1);
    expect(parts).toHaveLength(8);
    expect(parts.every((p) => p.amount === 1)).toBe(true);
    expect(parts.map((p) => p.date)).toEqual(['2027-01-01', '2027-02-01', '2027-03-01', '2027-04-01', '2027-05-01', '2027-06-01', '2027-07-01', '2027-08-01']);
  });

  it('un manque d’au moins un centime par période garde ses parts égales, la dernière prenant le reste', () => {
    const parts = proposeSmoothing(1213, de, '2027-12-15', 1);
    expect(parts).toHaveLength(12);
    expect(parts.slice(0, 11).every((p) => p.amount === 101)).toBe(true);
    expect(parts[11]!.amount).toBe(102);
    expect(parts.reduce((s, p) => s + p.amount, 0)).toBe(1213);
  });

  it('une proposition de moins de centimes que de périodes s’accepte telle quelle', () => {
    const l = taxe();
    const parts = proposeSmoothing(3, budgetPeriodContaining('2026-01-10', 1), '2026-12-15', 1, OUVERTURE);
    expect(parts.map((p) => p.amount)).toEqual([1, 1, 1]);
    expect(() => smoothingAnswer(l, 'need', '2026-12-15', parts)).not.toThrow();
  });
});

describe('[niveau 2] #496 · 8. l’exemple ne change pas', () => {
  it('ses dotations sont ses croisières, plus la part d’un lissage décidé', () => {
    for (const date of ['2026-09-06', '2026-10-20', '2026-12-10']) {
      for (const ligne of computePlan(exampleLedger(), date).lines)
        expect(ligne.requested, `${date} ${ligne.needId}`).toBe(ligne.kind === 'payout' ? -ligne.cruise : ligne.cruise + ligne.smoothing);
    }
  });
});
