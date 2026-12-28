/**
 * #953, second tour : l'appariement des charges majorées ensemble, quelle que soit celle lue d'abord ; trois
 * occurrences pour un écart de date ; le motif répété d'une opération par carte. Tests du codeur ; les exemples H à K
 * sont dans le harnais. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { detectSeries, emptyLedger, euros, normalizeLabel, readDetectedSeries, type DetectedSeries, type Ledger, type Operation } from '../src/index.js';
import { isCardOperation, readCounterpart, readFieldPatterns } from '../src/contrepartie.js';

const LECTURE = '2026-10-31';
const PRET = 'PRLV ASSURANCE PRET';
let n = 0;
const op = (date: string, e: number, label = PRET, o: Partial<Operation> = {}): Operation => ({
  id: `op${String(++n).padStart(5, '0')}`, accountId: 'acc-principal', origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount: euros(e), state: 'untreated', ...o,
});
const base = (operations: Operation[]): Ledger => {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: 0, openingDate: '2020-01-01' });
  return { ...l, operations };
};
const lire = (ops: Operation[]) => readDetectedSeries(base(ops), LECTURE);
/** Chaque série, d'un montant à l'autre : son nombre d'opérations, son montant, et ses écarts, jour et montant. */
const resume = (l: DetectedSeries[]) =>
  l.map((s) => `${s.operations.length} × ${s.flow.amount / 100}${s.flow.variable ? ' variable' : ''}${s.deviations.map((d) => ` ; ${d.operation.date} ${d.operation.amount / 100}`).join('')}`).sort();
const lu = (ops: Operation[]) => {
  const r = lire(ops);
  return { series: resume(r.series), stopped: resume(r.stopped) };
};
const mois = (y: number, m: number, nb: number, jour = 5) => Array.from({ length: nb }, (_, i) => `${y + Math.floor((m - 1 + i) / 12)}-${String(((m - 1 + i) % 12) + 1).padStart(2, '0')}-${String(jour).padStart(2, '0')}`);
/** Un contrat de treize mois, de mars 2025 à mars 2026, le `jour` ; `rang` : le mois majoré, à `montant` ou manquant, au jour `tard`. */
const contrat = (habituel: number, montant?: number, { jour = 5, rang = 4, tard = jour, signe = -1, nb = 13 }: { jour?: number; rang?: number; tard?: number; signe?: number; nb?: number } = {}) =>
  mois(2025, 3, nb, jour).flatMap((d, i) => (i !== rang ? [op(d, signe * habituel)] : montant === undefined ? [] : [op(`${d.slice(0, 8)}${String(tard).padStart(2, '0')}`, signe * montant)]));

describe('[niveau 4] #953 · 2. plusieurs charges majorées à la même date', () => {
  it('la même lecture quelle que soit la charge lue d’abord : la plus ancienne, la première du mois, la moins chère', () => {
    for (const [ja, jb] of [[5, 5], [5, 7], [7, 5], [5, 9], [9, 5]] as const) {
      for (const plus of [[], [op('2025-02-0' + ja, -40)], [op('2025-02-0' + jb, -45)]]) {
        const { series, stopped } = lire([...contrat(40, 46.5, { jour: ja }), ...contrat(45, 51.5, { jour: jb }), ...plus]);
        expect([series.flatMap((s) => s.deviations.map((d) => [d.usualAmount, d.operation.amount])).sort(), stopped]).toEqual([[[-4000, -4650], [-4500, -5150]], []]);
        const coupe = lire([...contrat(40, undefined, { jour: ja }), ...contrat(45, 48, { jour: jb }), ...plus]);
        expect([coupe.series, coupe.stopped].map((l) => l.map((s) => s.deviations.length))).toEqual([[0, 0], [0, 0]]);
      }
      // Au dernier mois, l'opération de l'autre, qui vient après, n'est pas en trop.
      expect(lire([...contrat(40, 46.5, { jour: ja, rang: 12 }), ...contrat(45, 51.5, { jour: jb, rang: 12 })]).series.map((s) => [s.operations.length, s.deviations.length])).toEqual([[13, 1], [13, 1]]);
    }
  });
  it('à des dates éloignées, chaque charge a la sienne, l’autre majorée ou seulement décalée', () => {
    for (const [a, b] of [[40, 45], [45, 40]] as const) {
      for (const rang of [4, 12]) {
        const r = lire([...contrat(a, a + 6.5, { rang }), ...contrat(b, b + 6.5, { jour: 12, rang })]);
        expect([r.series.map((s) => [s.operations.length, s.deviations.length]), r.stopped]).toEqual([[[13, 1], [13, 1]], []]);
      }
      const decalee = lire([...contrat(a, a, { tard: 12 }), ...contrat(b, b + 6.5)]);
      expect([decalee.series.map((s) => [s.operations.length, s.deviations.length]), decalee.stopped]).toEqual([[[13, 1], [13, 1]], []]);
    }
  });
});

describe('[niveau 4] #953 · 4. quatre occurrences habituelles pour un écart de montant', () => {
  it('trois suffisent encore à un écart de date seul', () => {
    expect(lu(contrat(40, 40, { tard: 12, nb: 4, rang: 1 })).series).toEqual(['4 × -40 ; 2025-04-12 -40']);
  });
});

describe('[niveau 4] #953 · 7. la carte, au libellé ou au libellé complet', () => {
  it('le motif répété ne se lit pas d’une opération par carte, même au libellé complet', () => {
    const MOTIF = 'MOTIF: PROVISIONS M. DUPONT REF: 900 MOTIF: PROVISIONS';
    const lue = (details?: string) => op('2026-01-05', -9, MOTIF, details ? { details } : {});
    expect(readCounterpart(lue()).counterpart).toBe('DUPONT');
    expect(readFieldPatterns(lue()).counterpart?.pattern).toBe('DUPONT');
    expect(readCounterpart(lue('PAIEMENT CARTE DU 05/01')).counterpart).not.toBe('DUPONT');
    expect(readFieldPatterns(lue('PAIEMENT CARTE DU 05/01')).counterpart?.pattern).not.toBe('DUPONT');
  });
});
