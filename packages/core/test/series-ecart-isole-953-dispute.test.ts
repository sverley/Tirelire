/**
 * #953, troisième tour : à qui va une opération que plusieurs charges peuvent prendre (L, M), quatre occurrences
 * habituelles dès que les montants diffèrent (O, P), et les deux lectures de la carte (N). Tests du codeur ; données
 * inventées (D84).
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
  it('L : deux contrats passés ensemble au 12 juillet font deux séries de 13, chacune son écart de date', () => {
    const attendu = (e: number, le = '2025-07-12', pour = '2025-07-05') => `13 × ${e} ; ${le} ${e} pour le ${pour}`;
    expect(lu([...contrat(-40, 12), ...contrat(-45, 12)])).toEqual({ series: [attendu(-40), attendu(-45)], stopped: [] });
    expect(lu([...contrat(-40, 12), ...contrat(-45, 12), ...contrat(-55, 12)])).toEqual({ series: [attendu(-40), attendu(-45), attendu(-55)], stopped: [] });
    for (const [a, b] of [[12, 14], [14, 12]] as const)
      expect(lu([...contrat(-40, a), ...contrat(-45, b)])).toEqual({ series: [attendu(-40, `2025-07-${a}`), attendu(-45, `2025-07-${b}`)], stopped: [] });
    for (const [a, b] of [[12, 12], [12, 14], [14, 12]] as const)
      expect(lu([...contrat(-40, a, { rang: 12 }), ...contrat(-45, b, { rang: 12 })])).toEqual({ series: [attendu(-40, `2026-03-${a}`, '2026-03-05'), attendu(-45, `2026-03-${b}`, '2026-03-05')], stopped: [] });
  });
  it('de même quand les deux contrats n’ont pas le même jour habituel', () => {
    for (const jour of [9, 20])
      expect(lu([...contrat(-40, 14), ...contrat(-45, 13, { jour, rang: 4 })]).series[0]).toBe('13 × -40 ; 2025-07-14 -40 pour le 2025-07-05');
  });
  it('M : le contrat en retard garde son opération, l’autre est arrêté, ou coupé s’il ne manque qu’en juillet', () => {
    const quarante = '13 × -40 ; 2025-07-12 -40 pour le 2025-07-05';
    expect(lu([...contrat(-40, 12), ...contrat(-45, null, { nb: 4 })])).toEqual({ series: [quarante], stopped: ['4 × -45'] });
    expect(lu([...contrat(-40, 12), ...contrat(-45, null)])).toEqual({ series: [quarante, '8 × -45'], stopped: ['4 × -45'] });
    // À la date attendue d'une charge d'un autre montant, elle est encore à celle dont elle porte le montant.
    expect(lu([...contrat(-40, 12), ...contrat(-60, null, { jour: 12 })])).toEqual({ series: [quarante, '8 × -60'], stopped: ['4 × -60'] });
  });
  it('D, avec 1 500 € du même employeur jusqu’à novembre : la paie avancée reste celle de 2 000 €', () => {
    const PAIE = 'VIR RECU DE: EMPLOYEUR MOTIF: PAIE';
    expect(lu([...contrat(2000, 19, { jour: 25, rang: 9, label: PAIE }), ...contrat(1500, null, { jour: 25, nb: 9, rang: 99, label: PAIE })])).toEqual({
      series: ['13 × 2000 ; 2025-12-19 2000 pour le 2025-12-25'],
      stopped: ['9 × 1500'],
    });
  });
});

describe('[niveau 4] #953 · 4. quatre occurrences habituelles dès que les montants diffèrent', () => {
  it('O et P ne donnent aucune série', () => {
    const DGFIP = 'PRLV DGFIP PONCTUEL';
    const CAISSE = 'VIR RECU DE: CAISSE BETA';
    expect(lu([op('2023-10-25', -116, DGFIP), op('2024-11-04', -120, DGFIP), op('2025-10-26', -1106, DGFIP)])).toEqual({ series: [], stopped: [] });
    expect(lu([op('2025-01-05', 17.5, CAISSE), op('2025-02-03', 26.07, CAISSE), op('2025-03-18', 19.2, CAISSE), op('2025-04-06', 30, CAISSE)])).toEqual({ series: [], stopped: [] });
  });
  it('cinq occurrences habituelles et un écart de date, tous les montants différents : une série variable en cours', () => {
    const paies = mois(2025, 9, 6, 25).map((d, i) => op(i === 3 ? '2025-12-19' : d, 2000 + 13 * i, 'VIR RECU DE: EMPLOYEUR MOTIF: PAIE'));
    const { series, stopped } = lu(paies);
    expect([series, stopped]).toEqual([[expect.stringMatching(/^6 × \S+ variable ; 2025-12-19 2039 pour le 2025-12-25$/)], []]);
  });
});

describe('[niveau 4] #953 · 7. les deux lectures de la carte', () => {
  const NOTES = { details: 'PAIEMENT CARTE DU 05/08 STREAMING DELTA' };
  const delta = (label: string, o: Partial<Operation> = {}) => mois(2025, 8, 8).map((d, i) => op(d, i < 6 ? -9.99 : -11.99, label, o));
  it('N : un abonnement par carte dont le prix change reste une série de 8, en cours, variable, sans écart', () => {
    for (const ops of [delta('STREAMING DELTA', NOTES), delta('PAIEMENT PAR CARTE STREAMING DELTA')])
      expect(lu(ops)).toEqual({ series: [expect.stringMatching(/^8 × \S+ variable$/)], stopped: [] });
    expect(lu(delta('CARTE STREAMING DELTA'))).toEqual({ series: [], stopped: ['6 × -9.99'] });
  });
  it('aucune ne porte ni ne tient un écart, de montant ou de date', () => {
    const treize = (tard: (d: string) => string, e: number) => mois(2025, 3, 13).map((d, i) => op(i === 4 ? tard(d) : d, i === 4 ? e : -9.99, 'STREAMING DELTA', NOTES));
    expect(lu(treize((d) => d, -11.99))).toEqual({ series: [expect.stringMatching(/^13 × \S+ variable$/)], stopped: [] });
    expect(lu(treize(() => '2025-07-12', -9.99))).toEqual({ series: ['8 × -9.99'], stopped: ['4 × -9.99'] });
    // Une seule opération par carte, au libellé complet, parmi des prélèvements : elle n'y tient pas lieu de l'échéance.
    const mele = mois(2025, 3, 13).map((d, i) => op(i === 4 ? '2025-07-12' : d, -9.99, 'STREAMING DELTA', i === 4 ? NOTES : {}));
    expect(lu(mele)).toEqual({ series: ['8 × -9.99'], stopped: ['4 × -9.99'] });
  });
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
