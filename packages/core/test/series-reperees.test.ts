/**
 * #458 — les séries repérées que le Bilan propose, au cœur : l'ordre (point 6), ce que la liste ne
 * propose pas (point 7), la profondeur (point 3), sans attente (point 13). Tests du codeur.
 */
import { describe, expect, it } from 'vitest';
import {
  emptyLedger,
  euros,
  normalizeLabel,
  readDetectedSeries,
  recordFlowFromOperations,
  seriesKey,
  seriesWeight,
  type Ledger,
  type Operation,
  type Patch,
  type PlannedFlow,
} from '../src/index.js';

const CC = 'cc';
const LIVRET = 'livret';
const AUTRE = 'joint';
const LECTURE = '2026-09-20';

let n = 0;
function op(date: string, label: string, amount: number, extra: Partial<Operation> = {}): Operation {
  return { id: `op${String(++n).padStart(4, '0')}`, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated', ...extra };
}

const mois = (k: number, jour: number) => `2026-${String(k).padStart(2, '0')}-${String(jour).padStart(2, '0')}`;

/** Sans budget ni tirelire : de mars à septembre 2026, un loyer, un salaire variable, un virement vers le livret ; une assurance trimestrielle. */
function historique(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push(
    { id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' },
    { id: LIVRET, name: 'Livret A', kind: 'epargne', openingBalance: 0, openingDate: '2020-01-01' },
    { id: AUTRE, name: 'Compte joint', kind: 'courant', openingBalance: 0, openingDate: '2020-01-01' },
  );
  const salaires = [2000, 2050, 1980, 2010, 2100, 1990, 2020];
  for (let k = 3; k <= 9; k++) {
    l.operations.push(op(mois(k, 5), 'PRLV SEPA LOYER IMMO', -euros(700)));
    l.operations.push(op(mois(k, 28), 'VIR SALAIRE ACME SAS', euros(salaires[k - 3]!)));
    l.operations.push(op(mois(k, 10), 'VIR EPARGNE LIVRET A', -euros(100), { transferAccountId: LIVRET }));
  }
  for (const k of [3, 6, 9]) l.operations.push(op(mois(k, 15), 'PRLV ASSURANCE HABITATION', -euros(900)));
  return l;
}

function appliquer(l: Ledger, r: { flow: PlannedFlow; patch: Patch }): Ledger {
  const parId = new Map(r.patch.operations.map((o) => [o.id, o]));
  return { ...l, plannedFlows: [...l.plannedFlows, r.flow], operations: l.operations.map((o) => parId.get(o.id) ?? o), subOperations: [...l.subOperations, ...r.patch.subOperations] };
}

const noms = (l: Ledger) => readDetectedSeries(l, LECTURE).series.map((s) => s.flow.name);

describe('#458 · 6 — l’ordre : ce qui pèse le plus par mois', () => {
  it('[niveau 4] le salaire, le loyer, l’assurance (900 € par trimestre pèsent 300 €), puis le virement', () => {
    const l = historique();
    const { series } = readDetectedSeries(l, LECTURE);
    expect(series.map((s) => s.operations[0]!.label)).toEqual(['VIR SALAIRE ACME SAS', 'PRLV SEPA LOYER IMMO', 'PRLV ASSURANCE HABITATION', 'VIR EPARGNE LIVRET A']);
    expect(series.map(seriesWeight).slice(1)).toEqual([euros(700), euros(300), euros(100)]);
    expect(series[3]!.flow.kind).toBe('transfer');
  });

  it('[niveau 4] à poids égal : le plus d’opérations, puis le nom, puis la plus ancienne date ; le même historique, dans un autre ordre, rend la même liste', () => {
    const l = historique();
    for (let k = 4; k <= 9; k++) l.operations.push(op(mois(k, 20), 'PRLV ZEN MUTUELLE', -euros(100)));
    for (let k = 5; k <= 9; k++) l.operations.push(op(mois(k, 12), 'PRLV ABO SPORT', -euros(100)));
    for (let k = 5; k <= 9; k++) l.operations.push(op(mois(k, 2), 'PRLV ABO SPORT', -euros(100), { accountId: AUTRE }));
    const attendu = readDetectedSeries(l, LECTURE).series.map((s) => `${s.operations[0]!.label}|${s.operations[0]!.accountId}`);
    expect(attendu.slice(3)).toEqual(['VIR EPARGNE LIVRET A|cc', 'PRLV ZEN MUTUELLE|cc', 'PRLV ABO SPORT|joint', 'PRLV ABO SPORT|cc']);
    const melange = { ...l, operations: [...l.operations].reverse() };
    expect(readDetectedSeries(melange, LECTURE).series.map((s) => `${s.operations[0]!.label}|${s.operations[0]!.accountId}`)).toEqual(attendu);
  });
});

describe('#458 · 7 — ce que la liste ne propose pas', () => {
  const loyer = (l: Ledger) => readDetectedSeries(l, LECTURE).series.find((s) => s.operations[0]!.label.includes('LOYER'))!;

  it('[niveau 4] un flux vivant de son compte et de son sens, dont le motif reconnaît ses opérations, l’exclut, sans reprise et quels que soient montant, dates et tolérance', () => {
    const l = historique();
    const s = loyer(l);
    const flux: PlannedFlow = { ...s.flow, id: 'f1', amount: -euros(1), periodicity: { interval: 1, unit: 'year', anchorDate: '2030-01-01' }, activeFrom: '2030-01-01' };
    delete flux.amountTolerance;
    expect(noms({ ...l, plannedFlows: [flux] })).not.toContain(s.flow.name);
    // Un autre compte, l'autre sens, un flux supprimé, un motif qui ne le reconnaît pas : proposée.
    expect(noms({ ...l, plannedFlows: [{ ...flux, accountId: AUTRE }] })).toContain(s.flow.name);
    expect(noms({ ...l, plannedFlows: [{ ...flux, kind: 'income', amount: euros(1) }] })).toContain(s.flow.name);
    expect(noms({ ...l, plannedFlows: [{ ...flux, deletedAt: '2026-09-01T00:00:00Z' }] })).toContain(s.flow.name);
    expect(noms({ ...l, plannedFlows: [{ ...flux, labelPattern: 'EDF' }] })).toContain(s.flow.name);
  });

  it('[niveau 4] garder la série en laissant de côté ses trois plus anciennes opérations ne les fait pas revenir comme une autre série', () => {
    const l = historique();
    const s = loyer(l);
    const r = recordFlowFromOperations(l, { ...s.flow, id: 'f-loyer' }, s.operations.slice(3).map((o) => o.id))!;
    expect(r.patch.operations).toHaveLength(4);
    const apres = appliquer(l, r);
    expect(readDetectedSeries(apres, LECTURE).series.some((x) => x.operations[0]!.label.includes('LOYER'))).toBe(false);
    // Sans reprise du tout : de même.
    const r0 = recordFlowFromOperations(l, { ...s.flow, id: 'f-loyer' }, [])!;
    expect(readDetectedSeries(appliquer(l, r0), LECTURE).series.some((x) => x.operations[0]!.label.includes('LOYER'))).toBe(false);
  });

  it('[niveau 4] l’ordre permanent gardé depuis la série du virement l’exclut', () => {
    const l = historique();
    const s = readDetectedSeries(l, LECTURE).series.find((x) => x.flow.kind === 'transfer')!;
    const r = recordFlowFromOperations(l, { ...s.flow, id: 'f-ordre' }, [])!;
    expect(readDetectedSeries(appliquer(l, r), LECTURE).series.some((x) => x.flow.kind === 'transfer')).toBe(false);
  });

  it('[niveau 4] la clé d’une série change quand une de ses opérations change', () => {
    const l = historique();
    const s = loyer(l);
    const k = seriesKey(s);
    expect(seriesKey(loyer(l))).toBe(k);
    const change = { ...l, operations: l.operations.map((o) => (o.id === s.operations[6]!.id ? { ...o, date: mois(9, 6) } : o)) };
    expect(seriesKey(loyer(change))).not.toBe(k);
  });
});

describe('#458 · 3 — la profondeur, sur les opérations importées', () => {
  function entre(dates: string[], saisies: string[] = []): Ledger {
    const l = emptyLedger({ periodStartDay: 1 });
    l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: 0, openingDate: '2020-01-01' });
    for (const d of dates) l.operations.push(op(d, 'CARTE BOULANGERIE', -euros(3)));
    for (const d of saisies) l.operations.push(op(d, 'Courses', -euros(30), { origin: 'manual' }));
    return l;
  }
  it('[niveau 4] du 10 mars au 20 septembre : trop court pour les annuelles seulement ; du 1er juillet : trimestrielles et annuelles ; une semaine : tous', () => {
    expect(readDetectedSeries(entre(['2026-03-10', '2026-09-20'], ['2020-01-01']), LECTURE)).toMatchObject({ first: '2026-03-10', last: '2026-09-20', tooShortFor: ['yearly'] });
    expect(readDetectedSeries(entre(['2026-07-01', '2026-09-20']), LECTURE).tooShortFor).toEqual(['quarterly', 'yearly']);
    const semaine = readDetectedSeries(entre(['2026-09-13', '2026-09-20']), LECTURE);
    expect(semaine.tooShortFor).toEqual(['weekly', 'monthly', 'quarterly', 'yearly']);
    expect(semaine.series).toEqual([]);
    expect(readDetectedSeries(entre(['2025-03-10', '2026-09-20']), LECTURE).tooShortFor).toEqual([]);
  });
  it('[niveau 4] sans opération importée, ni liste ni profondeur', () => {
    expect(readDetectedSeries(entre([], ['2026-01-01', '2026-02-01']), LECTURE)).toEqual({ series: [], tooShortFor: [] });
  });
});

describe('#458 · 13 — sans attente', () => {
  it('[niveau 4] avec 5 000 opérations importées et 200 flux enregistrés, la liste entière se calcule en moins d’une seconde', () => {
    const l = historique();
    for (let i = 0; l.operations.length < 5000; i++) {
      const m = (i % 18) + 1;
      const d = `${2025 + Math.floor((m - 1) / 12)}-${String(((m - 1) % 12) + 1).padStart(2, '0')}-${String(1 + (i % 27)).padStart(2, '0')}`;
      l.operations.push(op(d, i % 3 ? `CARTE COMMERCE${i % 157}` : `PRLV FOURNISSEUR${i % 40} CONTRAT`, -(500 + (i % 9000))));
    }
    for (let i = 0; i < 200; i++) {
      l.plannedFlows.push({ id: `f${i}`, name: `Flux ${i}`, kind: 'fixedCharge', amount: -euros(10), accountId: CC, periodicity: { interval: 1, unit: 'month', anchorDate: '2025-01-01' }, dateWindowDays: 5, labelPattern: `FOURNISSEUR${i}\\b` });
    }
    const t = performance.now();
    const lu = readDetectedSeries(l, LECTURE);
    expect(performance.now() - t).toBeLessThan(1000);
    expect(lu.series.length).toBeGreaterThan(0);
  });
});
