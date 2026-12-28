/**
 * Harnais d'audit de #953 : un écart isolé ne coupe pas une série, et trois achats par carte ne font pas une
 * charge ; au cœur et par la ligne de commande. L'écran est dans `apps/web/test/series-ecart-isole-953-ecran-harnais.test.ts`.
 *
 * Composé par l'auditeur des tests du codeur, retenus et complétés ; chaque suite dit le point du « Fait quand »
 * qu'elle tranche. Niveau 1 : la commande rend ce que le cœur lit et n'écrit rien (I10, I12) ; niveau 2, les règles
 * de D95. Données inventées (D84) : des cas limites, qui n'illustrent rien dans l'exemple (D108).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { LEDGER_KEYS, LedgerStore, detectSeries, emptyLedger, euros, flowFromOperations, historyOccurrences, normalizeLabel, seriesKey, readDetectedSeries, readArbitration, readTirelireProposals, recordFlowFromOperations, type DetectedSeries, type Ledger, type Operation } from '../src/index.js';
import { isCardOperation } from '../src/contrepartie.js';
import { executer } from '../bin/commandes.js';

const LECTURE = '2026-04-10';
let n = 0;
const op = (date: string, label: string, e: number, o: Partial<Operation> = {}): Operation => ({
  id: `op${String(++n).padStart(5, '0')}`, accountId: 'acc-principal', origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount: euros(e), state: 'untreated', ...o,
});
const base = (operations: Operation[]): Ledger => {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: 0, openingDate: '2020-01-01' });
  return { ...l, operations };
};
const lire = (ops: Operation[]) => readDetectedSeries(base(ops), LECTURE);
const resume = (s: DetectedSeries) => [s.operations.length, s.flow.amount / 100, s.flow.amountTolerance?.pct ?? 0, s.deviations.map((d) => [d.operation.date, d.expectedDate, d.usualAmount === undefined ? undefined : d.usualAmount / 100])];
const lu = (ops: Operation[]) => {
  const r = lire(ops);
  return { series: r.series.map(resume), stopped: r.stopped.map(resume) };
};
/** Les nombres d'opérations des séries en cours, et des arrêtées. */
const tailles = (ops: Operation[]) => {
  const r = lire(ops);
  return [r.series, r.stopped].map((l) => l.map((s) => s.operations.length));
};
/** `nb` dates mensuelles, le `jour`, depuis le mois `m` de `y`. */
const mois = (y: number, m: number, nb: number, jour = 5) => Array.from({ length: nb }, (_, i) => `${y + Math.floor((m - 1 + i) / 12)}-${String(((m - 1 + i) % 12) + 1).padStart(2, '0')}-${String(jour).padStart(2, '0')}`);
const PRET = 'PRLV ASSURANCE PRET';
/** Treize mois de mars 2025 à mars 2026, `change` en remplaçant certains : [rang, date, montant]. */
const pret = (...change: [number, string | undefined, number][]) =>
  mois(2025, 3, 13).map((d, i) => {
    const c = change.find((x) => x[0] === i);
    return op(c?.[1] ?? d, PRET, -(c?.[2] ?? 40));
  });
const second = (nb = 13) => mois(2025, 3, nb).map((d) => op(d, PRET, -15));
const PAIE = 'VIR RECU DE: EMPLOYEUR MOTIF: PAIE';
const paies = (y: number, m: number, nb: number) => mois(y, m, nb, 25).map((d) => op(d.endsWith('-12-25') ? d.replace('-25', '-19') : d, PAIE, 2000));

const A = () => pret([4, undefined, 46.5]);
const B = () => pret([4, '2025-07-12', 46.5]);
const C = () => [...A(), ...second()];
const D = () => paies(2025, 3, 13);
const E = () => ['2025-01-10', '2025-04-20', '2025-07-10', '2025-10-10'].map((d) => op(d, PRET, -120));
const F = () => ['2024-05-10', '2025-05-18', '2026-05-10'].map((d) => op(d, PRET, -120));
const G = () => ['2026-03-03', '2026-03-10', '2026-03-17'].map((d) => op(d, 'CARTE BOULANGERIE DU PORT', -3.3));

describe('[niveau 2] #953 · 1, 2 et 3. une seule série par-dessus l’écart, au montant habituel', () => {
  it('A, B et C : une série de treize, en cours, à 40,00 € fixes ; dans C, celle de 15,00 € garde les siennes', () => {
    expect(lu(A())).toEqual({ series: [[13, -40, 0, [['2025-07-05', undefined, -40]]]], stopped: [] });
    expect(lu(B())).toEqual({ series: [[13, -40, 0, [['2025-07-12', '2025-07-05', -40]]]], stopped: [] });
    expect(lu(C())).toEqual({ series: [[13, -40, 0, [['2025-07-05', undefined, -40]]], [13, -15, 0, []]], stopped: [] });
    expect(lu([...B(), ...second()])).toEqual({ series: [[13, -40, 0, [['2025-07-12', '2025-07-05', -40]]], [13, -15, 0, []]], stopped: [] });
    expect(lire(A()).series[0]!.flow.variable).toBeUndefined();
  });
  it('D, E et F ; D arrêté au 31 décembre ; la paie avancée deux années de suite', () => {
    expect(lu(D())).toEqual({ series: [[13, 2000, 0, [['2025-12-19', '2025-12-25', undefined]]]], stopped: [] });
    expect(lu([...D().slice(0, 10), op('2025-12-31', 'CARTE LIBRAIRIE', -9)])).toEqual({ series: [[10, 2000, 0, [['2025-12-19', '2025-12-25', undefined]]]], stopped: [] });
    expect(lu(paies(2024, 2, 26))).toEqual({ series: [[26, 2000, 0, [['2024-12-19', '2024-12-25', undefined], ['2025-12-19', '2025-12-25', undefined]]]], stopped: [] });
    const [e] = detectSeries(base(E()), LECTURE);
    expect([e!.operations.length, e!.gap, e!.deviations.map((d) => d.expectedDate)]).toEqual([4, { interval: 3, unit: 'month' }, ['2025-04-10']]);
    const [f] = detectSeries(base(F()), LECTURE);
    expect([f!.operations.length, f!.gap, f!.deviations.map((d) => d.expectedDate)]).toEqual([3, { interval: 1, unit: 'year' }, ['2025-05-10']]);
  });
  it('quinze jours au plus, trois pour une semaine ; un montant proche ; seule dans ce cas', () => {
    expect(lu(pret([4, '2025-07-20', 40])).series[0]![0]).toBe(13);
    expect(tailles(pret([4, '2025-07-21', 40]))).toEqual([[8], [4]]);
    const semaines = (x: string) => ['2026-01-05', '2026-01-12', x, '2026-01-26', '2026-02-02'].map((d) => op(d, 'VIR DE: LOCATAIRE MOTIF: CHAMBRE', 50));
    expect(lu(semaines('2026-01-22')).series[0]![0]).toBe(5);
    expect(lu(semaines('2026-01-23')).series).toEqual([]);
    expect(lu(pret([4, '2025-07-12', 80])).series[0]![0]).toBe(13);
    expect(tailles(pret([4, '2025-07-12', 80.01]))).toEqual([[8], [4]]);
    expect(lu(pret([4, '2025-07-12', 20])).series[0]![0]).toBe(13);
    expect(tailles([...pret([4, '2025-07-12', 40]), op('2025-07-14', PRET, -40)])).toEqual([[8], [4]]);
  });
  it('deux opérations peuvent tenir lieu de l’occurrence : la série se lit comme sans écart, sa première opération comprise', () => {
    // Mai : 60 € à la date, et 55 € une semaine après.
    const deux = mois(2025, 1, 11, 9).map((d, i) => op(d, PRET, i === 4 ? -60 : -55));
    expect(tailles([...deux, op('2025-05-16', PRET, -55)])).toEqual([[6], [5]]);
    // Décembre : 44 € à la date, et 60 € une semaine après.
    const fin = [...mois(2025, 1, 11, 23).map((d) => op(d, PRET, -40)), op('2025-12-20', PRET, -44), op('2025-12-30', PRET, -60)];
    expect(lu(fin)).toMatchObject({ series: [[12, expect.any(Number), 10, []]], stopped: [] });
    // Une échéance trimestrielle le 15 ne tient pas lieu du 3 décembre, à 32 €.
    const trois = lire([...mois(2023, 10, 9, 3).map((d, i) => op(d, PRET, i === 2 ? -32 : -40)), ...['2023-12-15', '2024-03-15', '2024-06-15'].map((d) => op(d, PRET, -40))]);
    expect([...trois.series, ...trois.stopped].map((s) => [s.operations.length, s.deviations.length, s.operations.every((o) => o.date.endsWith('-03'))])).toEqual([[3, 0, true], [3, 0, true], [3, 0, true]]);
  });
  it('à la dernière occurrence, l’écart se joint, sauf si une opération proche vient après', () => {
    expect(lu(A().slice(0, 5))).toMatchObject({ series: [[5, -40, 0, [['2025-07-05', undefined, -40]]]] });
    expect(lu([...C().slice(0, 5), ...second(5)]).series).toContainEqual([5, -40, 0, [['2025-07-05', undefined, -40]]]);
    expect(lu(B().slice(0, 5)).series[0]![0]).toBe(5);
    const suivi = lire([...B().slice(0, 5), op('2025-08-20', PRET, -40)]);
    expect([...suivi.series, ...suivi.stopped].map((s) => s.operations.length)).toEqual([4]);
  });
  it('deux contrats que leur numéro distingue, chacun avec son écart, gardent chacun leur série', () => {
    const contrat = (num: number, tard: number) => mois(2025, 3, 13).map((d, i) => op(i === tard ? d.replace(/05$/, '12') : d, `PRELEVEMENT DE: ASSUREUR BETA MOTIF: I00001-CONTRAT00000${num}`, -40));
    expect(lu([...contrat(901, 4), ...contrat(902, 7)]).series.map((s) => s[0])).toEqual([13, 13]);
  });
});

/** Les séries en cours et arrêtées, chacune par son nombre d'opérations, son montant, et le jour et le montant de ses écarts. */
const parMontant = (ops: Operation[]) => {
  const dire = (l: DetectedSeries[]) => l.map((s) => `${s.operations.length} × ${s.flow.amount / 100}${s.flow.variable ? ' variable' : ''}${s.deviations.map((d) => ` ; ${d.operation.date} ${d.operation.amount / 100}`).join('')}`).sort();
  const r = lire(ops);
  return { series: dire(r.series), stopped: dire(r.stopped) };
};
/** Un contrat de treize mois au même libellé ; au mois `rang`, `montant` — aucune opération s'il manque —, le jour `tard`. */
const contrat = (habituel: number, montant?: number, { rang = 4, tard = 5, signe = -1 }: { rang?: number; tard?: number; signe?: number } = {}) =>
  mois(2025, 3, 13).flatMap((d, i) => (i !== rang ? [op(d, PRET, signe * habituel)] : montant === undefined ? [] : [op(`${d.slice(0, 8)}${String(tard).padStart(2, '0')}`, PRET, signe * montant)]));
const H = () => [...contrat(40, 46.5), ...contrat(45, 51.5)];
const COUPES = { series: ['8 × -40', '8 × -45'], stopped: ['4 × -40', '4 × -45'] };

describe('[niveau 2] #953 · 2 et 5. plusieurs charges majorées à la même date', () => {
  it('H : deux séries de treize, en cours, fixes, chacune avec son écart', () => {
    expect(parMontant(H())).toEqual({ series: ['13 × -40 ; 2025-07-05 -46.5', '13 × -45 ; 2025-07-05 -51.5'], stopped: [] });
  });
  it('majorées le 12, trois contrats, au dernier mois, en crédits, avec un contrat de 15 €, 40 et 75 €', () => {
    expect(parMontant([...contrat(40, 46.5, { tard: 12 }), ...contrat(45, 51.5, { tard: 12 })])).toEqual({ series: ['13 × -40 ; 2025-07-12 -46.5', '13 × -45 ; 2025-07-12 -51.5'], stopped: [] });
    expect(parMontant([...H(), ...contrat(55, 61.5)]).series).toEqual(['13 × -40 ; 2025-07-05 -46.5', '13 × -45 ; 2025-07-05 -51.5', '13 × -55 ; 2025-07-05 -61.5']);
    expect(parMontant([...contrat(40, 46.5, { rang: 12 }), ...contrat(45, 51.5, { rang: 12 })])).toEqual({ series: ['13 × -40 ; 2026-03-05 -46.5', '13 × -45 ; 2026-03-05 -51.5'], stopped: [] });
    expect(parMontant([...contrat(40, 46.5, { signe: 1 }), ...contrat(45, 51.5, { signe: 1 })])).toEqual({ series: ['13 × 40 ; 2025-07-05 46.5', '13 × 45 ; 2025-07-05 51.5'], stopped: [] });
    expect(parMontant([...H(), ...contrat(15, 15)]).series).toEqual(['13 × -15', '13 × -40 ; 2025-07-05 -46.5', '13 × -45 ; 2025-07-05 -51.5']);
    expect(parMontant([...contrat(40, 46.5), ...contrat(75, 87)])).toEqual({ series: ['13 × -40 ; 2025-07-05 -46.5', '13 × -75 ; 2025-07-05 -87'], stopped: [] });
  });
  it('en nombre inégal, ou l’une à sa date et l’autre en retard, rien ne se joint', () => {
    expect(parMontant([...H(), op('2025-07-05', PRET, -48)])).toEqual(COUPES);
    expect(parMontant([...contrat(40, 46.5), ...contrat(45)])).toEqual(COUPES);
    expect(parMontant([...contrat(40), ...contrat(45, 46.5)])).toEqual(COUPES);
    expect(parMontant([...contrat(40, 46.5), ...contrat(45, 51.5, { tard: 12 })])).toEqual(COUPES);
    // Au dernier mois, chacune des deux manque à son tour.
    for (const [a, b] of [[46.5, undefined], [undefined, 51.5]] as const) expect(parMontant([...contrat(40, a, { rang: 12 }), ...contrat(45, b, { rang: 12 }), op('2026-04-02', 'CARTE LIBRAIRIE', -9)])).toEqual({ series: [], stopped: ['12 × -40', '12 × -45'] });
  });
  it('durable, les deux nouveaux montants sont deux nouvelles séries', () => {
    const change = (a: number, b: number) => mois(2025, 3, 13).map((d, i) => op(d, PRET, i < 6 ? a : b));
    expect(parMontant([...change(-40, -46.5), ...change(-45, -51.5)])).toEqual({ series: ['7 × -46.5', '7 × -51.5'], stopped: ['6 × -40', '6 × -45'] });
  });
  it('une opération au montant habituel d’une charge est la sienne, même en retard ; une autre charge, arrêtée ou absente ce mois-là, n’y peut rien', () => {
    expect(parMontant([...contrat(40, 40, { tard: 12 }), ...contrat(45).slice(0, 4)])).toEqual({ series: ['13 × -40 ; 2025-07-12 -40'], stopped: ['4 × -45'] });
    expect(parMontant([...contrat(40, 40, { tard: 12 }), ...contrat(45)])).toEqual({ series: ['13 × -40 ; 2025-07-12 -40', '8 × -45'], stopped: ['4 × -45'] });
    // La paie avancée de l'exemple D, quand un autre versement de l'employeur a pris fin en novembre.
    expect(parMontant([...D(), ...mois(2025, 3, 9, 25).map((d) => op(d, PAIE, 1500))])).toEqual({ series: ['13 × 2000 ; 2025-12-19 2000'], stopped: ['9 × 1500'] });
    // À la date attendue d'une charge de 60 € le 12, qui manque en juillet, elle est encore à celle dont elle porte le montant.
    const soixante = mois(2025, 3, 13, 12).filter((_, i) => i !== 4).map((d) => op(d, PRET, -60));
    expect(parMontant([...contrat(40, 40, { tard: 12 }), ...soixante])).toEqual({ series: ['13 × -40 ; 2025-07-12 -40', '8 × -60'], stopped: ['4 × -60'] });
  });
  it('L : deux ou trois contrats passés ensemble en retard, chacun à son montant habituel, gardent chacun leur série', () => {
    const ecart = (e: number, le = '2025-07-12', pour = '2025-07-05') => [13, e, 0, [[le, pour, undefined]]];
    const tard = (e: number, jour = 12, rang = 4) => contrat(e, e, { tard: jour, rang });
    const enCours = (attendu: unknown[], ops: Operation[]) => {
      const r = lu(ops);
      expect(r.series).toHaveLength(attendu.length);
      expect(r).toEqual({ series: expect.arrayContaining(attendu), stopped: [] });
    };
    enCours([ecart(-40), ecart(-45)], [...tard(40), ...tard(45)]);
    enCours([ecart(-40), ecart(-45), ecart(-55)], [...tard(40), ...tard(45), ...tard(55)]);
    enCours([ecart(-40), ecart(-45, '2025-07-14')], [...tard(40), ...tard(45, 14)]);
    enCours([ecart(-40, '2026-03-12', '2026-03-05'), ecart(-45, '2026-03-12', '2026-03-05')], [...tard(40, 12, 12), ...tard(45, 12, 12)]);
  });
});

describe('[niveau 2] #953 · 4, 5 et 6. ce qui reste une exception, un changement, un trou, un intrus', () => {
  it('un écart jusqu’à douze occurrences, deux de treize à vingt-quatre ; au-delà, comme avant', () => {
    expect(lu(pret([3, '2025-06-12', 40], [8, '2025-11-12', 40])).series[0]![0]).toBe(13);
    const douze = pret([3, '2025-06-12', 40], [8, '2025-11-12', 40]).slice(0, 12);
    expect(tailles(douze)).toEqual([[3], [4, 3]]);
    const montants = pret([3, undefined, 46.5], [8, undefined, 50]);
    expect(lu(montants)).toMatchObject({ series: [[13, -40, 0, [{}, {}]]] });
    expect(lu(montants.slice(0, 12))).toMatchObject({ series: [[12, expect.any(Number), 30, []]] });
    expect(tailles(pret([3, '2025-06-12', 40], [4, '2025-07-12', 40]))).toEqual([[8], [3]]);
  });
  it('trois occurrences habituelles, deux à l’année ; quatre quand les montants diffèrent', () => {
    expect(lu(A().slice(3, 6))).toMatchObject({ stopped: [], series: [[3, expect.any(Number), expect.any(Number), []]] });
    expect(lu(B().slice(3, 6)).series).toEqual([]);
    expect(lu(B().slice(2, 6))).toEqual({ series: [], stopped: [] });
    expect(lu(B().slice(1, 6)).series).toMatchObject([[5, -40, 0, [{}]]]);
  });
  const cheques = () => ([['2024-10-10', 75], ['2025-02-03', 40], ['2025-10-09', 75], ['2026-10-09', 130]] as const).map(([d, e], i) => op(d, `CHEQUE 000010${i + 1}`, -e));
  const versements = () => ([['2025-01-05', 17.5], ['2025-02-20', 26.07], ['2025-03-06', 17.5], ['2025-04-06', 17.5]] as const).map(([d, e]) => op(d, 'VIR RECU DE: CAISSE BETA', e));
  it('J : une série annuelle de deux, arrêtée ; K : aucune', () => {
    const j = readDetectedSeries(base([...cheques(), op('2026-10-31', 'CARTE LIBRAIRIE', -9)]), '2026-10-31');
    expect([j.series, j.stopped.map((s) => [s.operations.length, s.gap.unit, s.deviations])]).toEqual([[], [[2, 'year', []]]]);
    expect(detectSeries(base(versements()), '2025-04-30')).toEqual([]);
  });
  it('K avec un versement de plus : une série mensuelle de cinq', () => {
    const [s, ...reste] = detectSeries(base([op('2024-12-05', 'VIR RECU DE: CAISSE BETA', 17.5), ...versements()]), '2025-04-30');
    expect([s!.operations.length, s!.gap, s!.deviations.map((d) => [d.operation.date, d.expectedDate, d.usualAmount]), reste]).toEqual([5, { interval: 1, unit: 'month' }, [['2025-02-20', '2025-02-05', 1750]], []]);
  });
  it('O et P : des montants tous différents et un écart de date seule ne font aucune série ; cinq occurrences habituelles et l’écart, si', () => {
    expect(lu([op('2023-10-25', 'PRLV DGFIP PONCTUEL', -116), op('2024-11-04', 'PRLV DGFIP PONCTUEL', -120), op('2025-10-26', 'PRLV DGFIP PONCTUEL', -1106)])).toEqual({ series: [], stopped: [] });
    const caisse = ([['2025-01-05', 17.5], ['2025-02-03', 26.07], ['2025-03-18', 19.2], ['2025-04-06', 30]] as const).map(([d, e]) => op(d, 'VIR RECU DE: CAISSE BETA', e));
    expect(lu(caisse)).toEqual({ series: [], stopped: [] });
    const { series, stopped } = parMontant(mois(2025, 9, 6, 25).map((d, i) => op(i === 3 ? '2025-12-19' : d, PAIE, 2000 + 13 * i)));
    expect([series, stopped]).toEqual([[expect.stringMatching(/^6 × \S+ variable ; 2025-12-19 2039$/)], []]);
  });
  it('un changement durable de montant ou de date se lit comme avant', () => {
    const change = () => mois(2025, 3, 13).map((d, i) => op(d, PRET, i < 6 ? -40 : -46.5));
    expect(lu(change())).toMatchObject({ series: [[13, expect.any(Number), 10, []]], stopped: [] });
    expect(lu([...change(), ...second()])).toMatchObject({ series: [[7, -46.5, 0, []], [13, -15, 0, []]], stopped: [[6, -40, 0, []]] });
    expect(lu(mois(2025, 3, 13).map((d, i) => op(i < 6 ? d : d.replace(/05$/, '15'), PRET, -40)))).toMatchObject({ series: [[7, -40, 0, []]], stopped: [[6, -40, 0, []]] });
    expect(lu(pret([0, undefined, 46.5]))).toMatchObject({ series: [[13, expect.any(Number), expect.any(Number), []]], stopped: [] });
  });
  it('un trou, un intrus de 300 €, une opération en plus coupent', () => {
    expect(lu(pret().filter((_, i) => i !== 4))).toMatchObject({ series: [[8, -40, 0, []]], stopped: [[4, -40, 0, []]] });
    expect(lu(pret([4, '2025-07-12', 300]))).toMatchObject({ series: [[8, -40, 0, []]], stopped: [[4, -40, 0, []]] });
    expect(lu([...pret(), op('2025-07-14', PRET, -40)])).toMatchObject({ series: [[8, -40, 0, []]], stopped: [[5, -40, 0, []]] });
  });
  it('une ponctuelle, une saisie, un virement interne sans ordre ne tiennent lieu de rien', () => {
    const avec = (o: Partial<Operation>) => B().map((x, i) => (i === 4 ? { ...x, ...o } : x));
    for (const o of [{ oneOff: true }, { origin: 'manual' as const }, { transferAccountId: 'inconnu' }]) expect(tailles(avec(o))).toEqual([[8], [4]]);
  });
});

describe('[niveau 2] #953 · 7. la carte', () => {
  it('trois achats, ou huit, ne donnent aucune série ; neuf en donnent une ; un abonnement mensuel de trois en reste une', () => {
    expect(lu([...G(), op('2026-03-20', 'PRLV DIVERS', -1)])).toEqual({ series: [], stopped: [] });
    const semaines = Array.from({ length: 9 }, (_, i) => op(new Date(Date.UTC(2026, 0, 6 + 7 * i)).toISOString().slice(0, 10), 'CARTE BOULANGERIE DU PORT', -3.3));
    expect(lu(semaines.slice(1))).toEqual({ series: [], stopped: [] });
    expect(lu(semaines).series.map((s) => s[0])).toEqual([9]);
    expect(lu(mois(2026, 1, 3).map((d) => op(d, 'CARTE ABONNEMENT DELTA', -9.99))).series.map((s) => s[0])).toEqual([3]);
    const tard = mois(2025, 3, 13).map((d, i) => op(i === 4 ? '2025-07-12' : d, 'CARTE ABONNEMENT DELTA', -9.99));
    expect(tailles(tard)).toEqual([[8], [4]]);
  });
  it('I : trois achats dont seul le libellé complet dit la carte ne font aucune série ; neuf, si', () => {
    const achats = (nb: number) => Array.from({ length: nb }, (_, i) => new Date(Date.UTC(2026, 0, 6 + 7 * i)).toISOString().slice(0, 10)).map((d) => op(d, 'BOULANGERIE DU PORT', -3.3, { details: `PAIEMENT CARTE DU ${d.slice(8)}/${d.slice(5, 7)} BOULANGERIE DU PORT` }));
    expect(lu(achats(3))).toEqual({ series: [], stopped: [] });
    expect(detectSeries(base(achats(9)), LECTURE).map((s) => s.operations.length)).toEqual([9]);
  });
  it('N : un abonnement que son libellé complet dit par carte reste une série variable quand son prix change, sans jamais porter ni tenir un écart', () => {
    const notes = { details: 'PAIEMENT CARTE DU 05/08 STREAMING DELTA' };
    const delta = (label: string, o: Partial<Operation> = {}) => mois(2025, 8, 8).map((d, i) => op(d, label, i < 6 ? -9.99 : -11.99, o));
    for (const ops of [delta('STREAMING DELTA', notes), delta('PAIEMENT PAR CARTE STREAMING DELTA')]) expect(parMontant(ops)).toEqual({ series: [expect.stringMatching(/^8 × \S+ variable$/)], stopped: [] });
    expect(parMontant(delta('CARTE STREAMING DELTA'))).toEqual({ series: [], stopped: ['6 × -9.99'] });
    const treize = (quatrieme: Partial<Operation>, o: Partial<Operation> = notes) => mois(2025, 3, 13).map((d, i) => ({ ...op(d, 'STREAMING DELTA', -9.99, i === 4 ? notes : o), ...(i === 4 ? quatrieme : {}) }));
    expect(parMontant(treize({ amount: -1199 }))).toEqual({ series: [expect.stringMatching(/^13 × \S+ variable$/)], stopped: [] });
    expect(parMontant(treize({ date: '2025-07-12' }))).toEqual({ series: ['8 × -9.99'], stopped: ['4 × -9.99'] });
    // Parmi des prélèvements, une seule opération par carte ne tient pas lieu de l'échéance.
    expect(parMontant(treize({ date: '2025-07-12' }, {}))).toEqual({ series: ['8 × -9.99'], stopped: ['4 × -9.99'] });
  });
  it('les formes d’une carte, et ce qui n’en est pas', () => {
    const carte = (label: string, details?: string) => isCardOperation(op('2026-01-05', label, -9, details ? { details } : {}));
    for (const l of ['CARTE X', 'CB X', 'PAIEMENT CARTE X', 'PAIEMENT PAR CARTE X', 'Achat CB X', 'ACHAT PAR CB X', 'FACTURE CARTE X', 'FACTURE PAR CARTE X']) expect([l, carte(l), carte('MAGASIN X', l)]).toEqual([l, true, true]);
    for (const l of ['PRLV COTISATION CARTE', 'PAIEMENT CARTEL', 'PAIEMENT X CARTE', 'CARTEL', 'CBX', 'PAIEMENT PAR CHEQUE']) expect([l, carte(l), carte('MAGASIN X', l)]).toEqual([l, false, false]);
  });
});

describe('[niveau 2] #953 · 9 et 11. garder la série, et la stabilité', () => {
  it('garder rapproche toutes les opérations, l’écart avec l’occurrence qu’il tient, et la série ne se propose plus', () => {
    const garder = (ops: Operation[]) => {
      const l = base(ops);
      const ids = lire(ops).series[0]!.operations.map((o) => o.id);
      const { flow } = flowFromOperations(l, ids, LECTURE, 'f')!;
      const vues = historyOccurrences(l, flow, ids);
      const r = recordFlowFromOperations(l, flow, ids)!;
      const ecrites = new Map(r.patch.operations.map((o) => [o.id, o]));
      const apres = { ...l, plannedFlows: [r.flow], operations: l.operations.map((o) => ecrites.get(o.id) ?? o) };
      expect(l.operations.every((o) => !o.plannedFlowId)).toBe(true);
      expect(readDetectedSeries(apres, LECTURE).series.filter((s) => s.operations.some((o) => ids.includes(o.id)))).toEqual([]);
      return { vues: new Map(vues.map((v) => [v.operation.date, v.expectedDate])), ecrites: new Map([...ecrites.values()].map((o) => [o.date, o.plannedDate])) };
    };
    const d = garder(D());
    expect([d.vues.size, d.vues.get('2025-12-19'), d.ecrites.size, d.ecrites.get('2025-12-19')]).toEqual([13, '2025-12-25', 13, '2025-12-25']);
    const c = garder(C());
    expect([c.ecrites.size, c.ecrites.get('2025-07-05')]).toEqual([13, '2025-07-05']);
    // Le 20 février est plus près du 5 mars, libre lui aussi : l'écart garde l'occurrence qu'il tient.
    const fin = garder(mois(2025, 10, 5).map((x) => op(x === '2026-02-05' ? '2026-02-20' : x, PRET, -40)));
    expect([fin.vues.get('2026-02-20'), fin.ecrites.get('2026-02-20')]).toEqual(['2026-02-05', '2026-02-05']);
  });
  it('depuis une seule opération, même l’écart, le même flux', () => {
    for (const ops of [B(), D()]) {
      const l = base(ops);
      const flux = (ids: string[]) => flowFromOperations(l, ids, LECTURE, 'f')!.flow;
      expect(new Set([ops.map((o) => o.id), [ops[4]!.id], [ops[9]!.id], [ops[1]!.id]].map((x) => JSON.stringify(flux(x)))).size).toBe(1);
    }
  });
  it('les mêmes séries et les mêmes écarts, quels que soient les identifiants et l’ordre dans la base', () => {
    const ops = [...B(), ...second(), ...D(), ...G()];
    const attendu = lu(ops);
    for (let k = 1; k <= 5; k++) {
      const melange = ops.map((o, i) => ({ ...o, id: `z${(i * 7919 * k) % 1009}` })).sort((a, b) => (a.id < b.id ? -1 : 1));
      expect(lu(melange)).toEqual(attendu);
    }
    const deux = [...H(), ...second()];
    for (const ordre of [[...deux].reverse(), deux.map((o, i) => ({ ...o, id: `z${String((i * 17) % 41).padStart(2, '0')}` }))]) expect(parMontant(ordre)).toEqual(parMontant(deux));
    const retards = [...contrat(40, 40, { tard: 12 }), ...contrat(45, 45, { tard: 12 }), ...contrat(60)];
    for (const ordre of [[...retards].reverse(), retards.map((o, i) => ({ ...o, id: `z${String((i * 17) % 41).padStart(2, '0')}` }))]) expect(parMontant(ordre)).toEqual(parMontant(retards));
  });
});

describe('[niveau 2] #953 · 8, 9 et 10. la ligne de commande, et les lectures qui suivent', () => {
  it('[niveau 1] series-reperees rend les écarts du cœur, vides sans écart, et faire-flux rapproche tout', async () => {
    const SQL = await initSqlJs();
    const s = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
    const l = base([...B(), ...second(), ...D()]);
    for (const [k, v] of Object.entries(l.settings)) s.setSetting(k as never, v as never);
    for (const key of LEDGER_KEYS) for (const row of l[key] as never[]) s.upsert(key, row);
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-953-'));
    writeFileSync(join(dossier, 'b.sqlite'), s.export());
    s.close();
    const jouer = async (...args: string[]) => {
      let sortie = '';
      let erreur = '';
      const code = await executer([args[0]!, 'b.sqlite', '--date', LECTURE, ...args.slice(1)], { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
      expect(erreur).toBe('');
      expect(code).toBe(0);
      return JSON.parse(sortie);
    };
    const { series } = await jouer('series-reperees');
    expect(series.map((x: { deviations: object[] }) => x.deviations)).toMatchObject([
      [{ operationId: series[0].operationIds[9], date: '2025-12-19', amount: 200000, expectedDate: '2025-12-25' }],
      [{ operationId: series[1].operationIds[4], date: '2025-07-12', amount: -4650, expectedDate: '2025-07-05', usualAmount: -4000 }],
      [],
    ]);
    const avant = readFileSync(join(dossier, 'b.sqlite'));
    const flux = await jouer('faire-flux', '--operations', series[0].operationIds.join(','));
    expect(flux.checkedIds).toHaveLength(13);
    expect(flux.occurrences.find((o: { date?: string; operationId?: string; expectedDate?: string }) => JSON.stringify(o).includes('2025-12-19'))).toMatchObject({ expectedDate: '2025-12-25' });
    expect(readFileSync(join(dossier, 'b.sqlite')).equals(avant)).toBe(true);
  });
  it('« Ce que vos revenus permettent » annonce une série de crédit pour D, non deux tronçons', () => {
    const l = base(D());
    l.categories.push({ id: 'courses', name: 'Courses', nature: 'expense' });
    for (const d of mois(2025, 9, 7, 10)) {
      const o = op(d, `CARTE COURSES ${d}`, -90);
      l.operations.push(o);
      l.subOperations.push({ id: `${o.id}-s`, operationId: o.id, categoryId: 'courses', share: { kind: 'variable' } });
    }
    const { proposals } = readTirelireProposals(l, LECTURE);
    expect(readArbitration(l, LECTURE, proposals)!.creditSeries).toEqual([seriesKey(readDetectedSeries(l, LECTURE).series.find((s) => s.operations.length === 13)!)]);
  });
  it('E et F sont parmi les séries à garder d’abord', () => {
    expect(readTirelireProposals(base(E()), '2025-10-20').seriesToKeep).toHaveLength(1);
    expect(readTirelireProposals(base(F()), '2026-05-20').seriesToKeep).toHaveLength(1);
  });
});
