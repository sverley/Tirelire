/**
 * #953, troisième tour : une opération au montant habituel d'une charge d'un autre jour du mois, et les deux lectures
 * de la carte. Tests du codeur, hors ceux que l'auditeur a retenus dans `series-ecart-isole-953-harnais.test.ts` ;
 * données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, normalizeLabel, readDetectedSeries, type DetectedSeries, type Ledger, type Operation } from '../src/index.js';
import { isCardLabel, isCardOperation } from '../src/contrepartie.js';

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
/** Une série : son nombre d'opérations, son montant, et chacun de ses écarts, jour, montant, date attendue et montant habituel. */
const dite = (s: DetectedSeries) =>
  `${s.operations.length} × ${s.flow.amount / 100}${s.flow.variable ? ' variable' : ''}${s.deviations.map((d) => ` ; ${d.operation.date} ${d.operation.amount / 100}${d.expectedDate ? ` pour le ${d.expectedDate}` : ''}${d.usualAmount !== undefined ? ` au lieu de ${d.usualAmount / 100}` : ''}`).join('')}`;
/** La même lecture dans l'autre ordre de la base, avec d'autres identifiants (point 11). */
const lu = (ops: Operation[]) => {
  const lire = (x: Operation[]) => {
    const r = readDetectedSeries(base(x), '2026-10-31');
    return { series: r.series.map(dite).sort(), stopped: r.stopped.map(dite).sort() };
  };
  const r = lire(ops);
  expect(lire([...ops].reverse().map((o, i) => ({ ...o, id: `z${String((i * 17) % 1009).padStart(4, '0')}` })))).toEqual(r);
  return r;
};
const mois = (y: number, m: number, nb: number, jour = 5) => Array.from({ length: nb }, (_, i) => `${y + Math.floor((m - 1 + i) / 12)}-${String(((m - 1 + i) % 12) + 1).padStart(2, '0')}-${String(jour).padStart(2, '0')}`);
/** Un contrat de treize mois au plus, dès mars 2025, le `jour` ; au `rang`, l'opération passe au jour `tard`, ou manque (`null`). */
const contrat = (e: number, tard: number | null, { jour = 5, rang = 4, nb = 13, label = PRET } = {}) =>
  mois(2025, 3, nb, jour).flatMap((d, i) => (i !== rang ? [op(d, e, label)] : tard === null ? [] : [op(`${d.slice(0, 8)}${String(tard).padStart(2, '0')}`, e, label)]));

describe('[niveau 4] #953 · 1. une opération au montant habituel d’une charge est la sienne', () => {
  it('deux contrats en retard ensemble, qui n’ont pas le même jour habituel', () => {
    for (const jour of [9, 20])
      expect(lu([...contrat(-40, 14), ...contrat(-45, 13, { jour, rang: 4 })]).series[0]).toBe('13 × -40 ; 2025-07-14 -40 pour le 2025-07-05');
  });
});

describe('[niveau 4] #953 · 7. les deux lectures de la carte', () => {
  const NOTES = { details: 'PAIEMENT CARTE DU 05/08 STREAMING DELTA' };
  it('à la semaine, neuf achats par carte, ou trois opérations qui ne le sont pas', () => {
    const semaines = (nb: number, o: (i: number) => Partial<Operation>) => Array.from({ length: nb }, (_, i) => op(new Date(Date.UTC(2026, 0, 6 + 7 * i)).toISOString().slice(0, 10), -3.3, 'BOULANGERIE DU PORT', o(i)));
    const nombre = (ops: Operation[]) => { const r = lu(ops); return [...r.series, ...r.stopped]; };
    expect(nombre(semaines(8, () => NOTES))).toEqual([]);
    expect(nombre(semaines(9, () => NOTES))).toEqual(['9 × -3.3']);
    expect(nombre(semaines(4, (i) => (i === 3 ? NOTES : {})))).toEqual(['4 × -3.3']);
  });
  it('la règle du même montant ne lit que le libellé', () => {
    expect([isCardLabel, isCardOperation].map((f) => ['CARTE X', 'CB X', 'PAIEMENT PAR CARTE X', 'PRLV COTISATION CARTE', 'CARTEL X'].map((l) => f(op('2026-01-05', -9, l))))).toEqual([[true, true, false, false, false], [true, true, true, false, false]]);
    expect([isCardLabel, isCardOperation].map((f) => f(op('2026-01-05', -9, 'STREAMING DELTA', NOTES)))).toEqual([false, true]);
  });
});
