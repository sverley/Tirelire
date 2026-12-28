/**
 * #953, second tour : les exemples H à K et leurs variantes — l'unicité qui compte la série de la première
 * opération, les charges majorées ensemble, les quatre occurrences d'un écart de montant, et la carte au libellé
 * complet. Tests du codeur ; données inventées (D84).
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
const H = () => [...contrat(40, 46.5), ...contrat(45, 51.5)];
const COUPES = { series: ['8 × -40', '8 × -45'], stopped: ['4 × -40', '4 × -45'] };

describe('[niveau 4] #953 · 1. une série ne perd pas sa première opération pour en choisir une de deux', () => {
  it('les trois exemples se lisent comme sans écart', () => {
    expect(lu([...mois(2025, 1, 11, 9).map((d, i) => op(d, i === 4 ? -60 : -55)), op('2025-05-16', -55)])).toEqual({ series: ['6 × -55'], stopped: ['5 × -56 variable'] });
    const fin = lire([...mois(2025, 1, 11, 23).map((d) => op(d, -40)), op('2025-12-20', -44), op('2025-12-30', -60)]);
    expect([fin.series.map((s) => [s.operations.length, s.flow.variable, s.deviations]), fin.stopped]).toEqual([[[12, true, []]], []]);
    const trois = [...mois(2023, 10, 9, 3).map((d, i) => op(d, i === 2 ? -32 : -40)), ...['2023-12-15', '2024-03-15', '2024-06-15'].map((d) => op(d, -40))];
    const r = lire(trois);
    expect([...r.series, ...r.stopped].map((s) => [s.operations.length, s.deviations.length, s.operations.every((o) => o.date.endsWith('-03'))])).toEqual([[3, 0, true], [3, 0, true], [3, 0, true]]);
  });
});

describe('[niveau 4] #953 · 2. plusieurs charges majorées à la même date', () => {
  it('H : deux séries de treize, en cours, fixes, chacune avec son écart', () => {
    expect(lu(H())).toEqual({ series: ['13 × -40 ; 2025-07-05 -46.5', '13 × -45 ; 2025-07-05 -51.5'], stopped: [] });
  });
  it('majorées le 12, trois contrats, au dernier mois, en crédits, avec un contrat de 15 €, 40 et 75 €', () => {
    expect(lu([...contrat(40, 46.5, { tard: 12 }), ...contrat(45, 51.5, { tard: 12 })])).toEqual({ series: ['13 × -40 ; 2025-07-12 -46.5', '13 × -45 ; 2025-07-12 -51.5'], stopped: [] });
    expect(lu([...H(), ...contrat(55, 61.5)]).series).toEqual(['13 × -40 ; 2025-07-05 -46.5', '13 × -45 ; 2025-07-05 -51.5', '13 × -55 ; 2025-07-05 -61.5']);
    expect(lu([...contrat(40, 46.5, { rang: 12 }), ...contrat(45, 51.5, { rang: 12 })])).toEqual({ series: ['13 × -40 ; 2026-03-05 -46.5', '13 × -45 ; 2026-03-05 -51.5'], stopped: [] });
    expect(lu([...contrat(40, 46.5, { signe: 1 }), ...contrat(45, 51.5, { signe: 1 })])).toEqual({ series: ['13 × 40 ; 2025-07-05 46.5', '13 × 45 ; 2025-07-05 51.5'], stopped: [] });
    expect(lu([...H(), ...contrat(15, 15)]).series).toEqual(['13 × -15', '13 × -40 ; 2025-07-05 -46.5', '13 × -45 ; 2025-07-05 -51.5']);
    expect(lu([...contrat(40, 46.5), ...contrat(75, 87)])).toEqual({ series: ['13 × -40 ; 2025-07-05 -46.5', '13 × -75 ; 2025-07-05 -87'], stopped: [] });
  });
  it('en nombre inégal, ou l’une à sa date et l’autre en retard, rien ne se joint', () => {
    expect(lu([...H(), op('2025-07-05', -48)])).toEqual(COUPES);
    expect(lu([...contrat(40, 46.5), ...contrat(45)])).toEqual(COUPES);
    expect(lu([...contrat(40), ...contrat(45, 46.5)])).toEqual(COUPES);
    expect(lu([...contrat(40, 46.5), ...contrat(45, 51.5, { tard: 12 })])).toEqual(COUPES);
    // Au dernier mois, chacune des deux manque à son tour.
    for (const [a, b] of [[46.5, undefined], [undefined, 51.5]] as const) expect(lu([...contrat(40, a, { rang: 12 }), ...contrat(45, b, { rang: 12 }), op('2026-04-02', -9, 'CARTE LIBRAIRIE')])).toEqual({ series: [], stopped: ['12 × -40', '12 × -45'] });
  });
  it('durable, les deux nouveaux montants sont deux nouvelles séries', () => {
    const change = (a: number, b: number) => mois(2025, 3, 13).map((d, i) => op(d, i < 6 ? a : b));
    expect(lu([...change(-40, -46.5), ...change(-45, -51.5)])).toEqual({ series: ['7 × -46.5', '7 × -51.5'], stopped: ['6 × -40', '6 × -45'] });
  });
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
  const cheques = () => ([['2024-10-10', 75], ['2025-02-03', 40], ['2025-10-09', 75], ['2026-10-09', 130]] as const).map(([d, e], i) => op(d, -e, `CHEQUE 000010${i + 1}`));
  const versements = () => ([['2025-01-05', 17.5], ['2025-02-20', 26.07], ['2025-03-06', 17.5], ['2025-04-06', 17.5]] as const).map(([d, e]) => op(d, e, 'VIR RECU DE: CAISSE BETA'));
  it('J : une série annuelle de deux, arrêtée ; K : aucune', () => {
    const j = readDetectedSeries(base([...cheques(), op('2026-10-31', -9, 'CARTE LIBRAIRIE')]), LECTURE);
    expect([j.series, j.stopped.map((s) => [s.operations.length, s.gap.unit, s.deviations])]).toEqual([[], [[2, 'year', []]]]);
    expect(detectSeries(base(versements()), '2025-04-30')).toEqual([]);
  });
  it('K avec un versement de plus : une série mensuelle de cinq', () => {
    const [s, ...reste] = detectSeries(base([op('2024-12-05', 17.5, 'VIR RECU DE: CAISSE BETA'), ...versements()]), '2025-04-30');
    expect([s!.operations.length, s!.gap, s!.deviations.map((d) => [d.operation.date, d.expectedDate, d.usualAmount]), reste]).toEqual([5, { interval: 1, unit: 'month' }, [['2025-02-20', '2025-02-05', 1750]], []]);
  });
  it('trois suffisent encore à un écart de date seul', () => {
    expect(lu(contrat(40, 40, { tard: 12, nb: 4, rang: 1 })).series).toEqual(['4 × -40 ; 2025-04-12 -40']);
  });
});

describe('[niveau 4] #953 · 7. la carte, au libellé ou au libellé complet', () => {
  it('I : trois achats dont seul le libellé complet dit la carte ne font aucune série ; neuf, si', () => {
    const achats = (nb: number) => Array.from({ length: nb }, (_, i) => new Date(Date.UTC(2026, 0, 6 + 7 * i)).toISOString().slice(0, 10)).map((d) => op(d, -3.3, 'BOULANGERIE DU PORT', { details: `PAIEMENT CARTE DU ${d.slice(8)}/${d.slice(5, 7)} BOULANGERIE DU PORT` }));
    expect(lu(achats(3))).toEqual({ series: [], stopped: [] });
    expect(detectSeries(base(achats(9)), LECTURE).map((s) => s.operations.length)).toEqual([9]);
  });
  it('les formes d’une carte, et ce qui n’en est pas', () => {
    const carte = (label: string, details?: string) => isCardOperation(op('2026-01-05', -9, label, details ? { details } : {}));
    for (const l of ['CARTE X', 'CB X', 'PAIEMENT CARTE X', 'PAIEMENT PAR CARTE X', 'Achat CB X', 'ACHAT PAR CB X', 'FACTURE CARTE X', 'FACTURE PAR CARTE X']) expect([l, carte(l), carte('MAGASIN X', l)]).toEqual([l, true, true]);
    for (const l of ['PRLV COTISATION CARTE', 'PAIEMENT CARTEL', 'PAIEMENT X CARTE', 'CARTEL', 'CBX', 'PAIEMENT PAR CHEQUE']) expect([l, carte(l), carte('MAGASIN X', l)]).toEqual([l, false, false]);
  });
  it('le motif répété ne se lit pas d’une opération par carte, même au libellé complet', () => {
    const MOTIF = 'MOTIF: PROVISIONS M. DUPONT REF: 900 MOTIF: PROVISIONS';
    const lue = (details?: string) => op('2026-01-05', -9, MOTIF, details ? { details } : {});
    expect(readCounterpart(lue()).counterpart).toBe('DUPONT');
    expect(readFieldPatterns(lue()).counterpart?.pattern).toBe('DUPONT');
    expect(readCounterpart(lue('PAIEMENT CARTE DU 05/01')).counterpart).not.toBe('DUPONT');
    expect(readFieldPatterns(lue('PAIEMENT CARTE DU 05/01')).counterpart?.pattern).not.toBe('DUPONT');
  });
});
