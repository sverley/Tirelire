/**
 * Tests du codeur de #473, côté cœur : ce que le Bilan lit dans « Où j’en suis » et « À ajuster » vient des fonctions
 * que le Plan appelait (point 7, D89), sans autre calcul. Données inventées (D84) : l'exemple, lu au 6 septembre 2026
 * et au 25 septembre (D84), et ses variantes écrites ici.
 */
import { describe, expect, it } from 'vitest';
import {
  BALANCE_WARNING_CODES,
  bilanPeriods,
  computeForecast,
  computePlan,
  exampleLedger,
  forecastFromReading,
  gapsBetweenOtherAccounts,
  hasRealTransfer,
  periodReadingDate,
  principalNetOut,
  readAlerts,
  readSituation,
  readToAdjust,
  type Ledger,
} from '../src/index.js';

const LECTURE = '2026-09-06';

/** L'exemple sans le lissage décidé de la taxe foncière : son échéance est en manque, sans réponse. */
function sansReponse(): Ledger {
  const l = exampleLedger();
  l.shortfallAnswers = [];
  l.operations = l.operations.filter((o) => o.id !== 'op-lissage-tf');
  l.subOperations = l.subOperations.filter((s) => s.operationId !== 'op-lissage-tf');
  return l;
}

describe('[niveau 4] #473 · les périodes du Bilan', () => {
  it('la période en cours et les trois suivantes', () => {
    const p = bilanPeriods(exampleLedger(), LECTURE);
    expect(p).toHaveLength(4);
    expect(p[0]!.start <= LECTURE && LECTURE <= p[0]!.end).toBe(true);
    for (let i = 1; i < 4; i++) expect(p[i]!.start > p[i - 1]!.end).toBe(true);
  });
});

describe('[niveau 4] #473 · point 2 — Où j’en suis', () => {
  const l = exampleLedger();
  const periodes = bilanPeriods(l, LECTURE);

  it('une période à venir : le plan et le solde prévu que le Plan montrait pour elle', () => {
    for (const p of periodes.slice(1)) {
      const s = readSituation(l, p, LECTURE);
      const plan = computePlan(l, periodReadingDate(p, LECTURE), LECTURE);
      expect(s.plan).toEqual(plan);
      expect(s.forecast).toEqual(plan.forecast);
    }
  });

  it('la période en cours : son solde prévu se calcule comme celui d’une période à venir (D88), depuis la date de lecture', () => {
    const p = periodes[0]!;
    const s = readSituation(l, p, LECTURE);
    expect(s.plan.simulated).toBe(false);
    expect(s.forecast).toEqual({ ...computeForecast(l, { ...p, start: LECTURE }, LECTURE), period: p });
    expect(s.forecast).toEqual(forecastFromReading(l, p, LECTURE));
    expect(s.forecast.period).toEqual(p);
    // Mêmes soldes que `computeForecast` sur la période entière : seul le point le plus bas se lit depuis la lecture.
    const entiere = computeForecast(l, p, LECTURE);
    const soldes = (f: typeof entiere) => [...f.accounts, ...f.tirelires].map((x) => [x.id, x.start, x.end, x.movements]);
    expect(soldes(s.forecast)).toEqual(soldes(entiere));
    expect(s.forecast.today).toBe(LECTURE);
    expect(s.forecast.accounts.length).toBeGreaterThan(0);
  });

  it('R1 : dans la période en cours, aucun manque n’est daté avant la date de lecture', () => {
    const p = periodes[0]!;
    expect(p.start < LECTURE, 'la lecture tombe le premier jour de la période : ce test ne vérifie rien').toBe(true);
    const f = readSituation(l, p, LECTURE).forecast;
    const manques = [...f.accounts, ...f.tirelires].filter((x) => x.shortfall);
    expect(manques.length, 'l’exemple n’a aucun manque dans la période en cours : ce test ne vérifie rien').toBeGreaterThan(0);
    for (const x of manques) expect(x.shortfall!.date >= LECTURE, `${x.name} : ${x.shortfall!.date}`).toBe(true);
    // Sur la période entière, le même calcul le datait du premier jour de la période.
    const entiere = computeForecast(l, p, LECTURE);
    expect([...entiere.accounts, ...entiere.tirelires].some((x) => x.shortfall && x.shortfall.date < LECTURE)).toBe(true);
  });

  it('le non affecté du compte principal à la date de lecture, quelle que soit la période choisie', () => {
    const attendu = computePlan(l, LECTURE, LECTURE).totals.principalUnallocated;
    for (const p of periodes) expect(readSituation(l, p, LECTURE).principalUnallocated).toBe(attendu);
  });

  it('les attendus non reçus, comme le Plan les lisait pour la période', () => {
    for (const p of periodes) expect(readSituation(l, p, LECTURE).missing).toEqual(readAlerts(l, { today: LECTURE, from: p.start }, ['missingFlow']));
  });
});

describe('[niveau 4] #473 · point 3 — À ajuster', () => {
  it('i. chaque échéance en manque, ou répondue, que le plan signale dans l’une des quatre périodes, une fois', () => {
    for (const l of [exampleLedger(), sansReponse()]) {
      const a = readToAdjust(l, LECTURE);
      const attendu = readAlerts(l, { today: LECTURE, count: 4 }, ['dueDateShortfall']).filter((x) => x.signaledIn.length > 0);
      expect(a.dueDates).toEqual(attendu);
      expect(a.dueDates.length).toBeGreaterThan(0);
      expect(new Set(a.dueDates.map((d) => d.needId + d.dueDate)).size).toBe(a.dueDates.length);
    }
  });

  it('ii. les manques des soldes prévus : un par compte ou tirelire, à sa première période, avec le nombre des autres ; pour les périodes à venir, les `forecastShortfall` ; pour la période en cours, ceux de « Où j’en suis »', () => {
    const l = exampleLedger();
    const a = readToAdjust(l, LECTURE);
    const [enCours, ...aVenir] = bilanPeriods(l, LECTURE);
    expect(aVenir.length).toBe(3);
    const alertes = readAlerts(l, { today: LECTURE, count: 4 }, ['forecastShortfall']);
    expect(alertes.length, 'l’exemple n’a aucun manque prévu : ce test ne vérifie rien').toBeGreaterThan(0);
    const f = readSituation(l, enCours!, LECTURE).forecast;
    // Tous les manques, période par période, comptes puis tirelires.
    const tous = [
      ...[...f.accounts.map((x) => ['account', x] as const), ...f.tirelires.map((x) => ['tirelire', x] as const)]
        .filter(([, x]) => x.shortfall)
        .map(([kind, x]) => ({ period: enCours!.key, key: `${kind}|${x.id}`, id: x.id, amount: x.shortfall!.amount, date: x.shortfall!.date })),
      ...alertes.map((x) => ({
        period: x.period.key,
        key: 'accountId' in x ? `account|${x.accountId}` : `tirelire|${x.tirelireId}`,
        id: 'accountId' in x ? x.accountId : x.tirelireId,
        amount: x.amount,
        date: x.date,
      })),
    ];
    const premiers = tous.filter((x, i) => tous.findIndex((y) => y.key === x.key) === i);
    expect(a.shortfalls.map((s) => [s.period.key, s.id, s.amount, s.date, s.recurs])).toEqual(
      premiers.map((x) => [x.period, x.id, x.amount, x.date, tous.filter((y) => y.key === x.key).length - 1]),
    );
    expect(a.shortfalls.some((s) => s.recurs > 0), 'aucun manque ne revient : la déduplication n’est pas vérifiée').toBe(true);
    expect(new Set(a.shortfalls.map((s) => `${s.kind}|${s.id}`)).size).toBe(a.shortfalls.length);
  });

  it('iii. les propositions du réel, telles que `readAlerts` les rend', () => {
    const l = exampleLedger();
    const a = readToAdjust(l, LECTURE);
    expect(a.proposals).toEqual(readAlerts(l, { today: LECTURE, count: 4 }, ['provisionAtTarget', 'goalReached', 'payoutAdjustment', 'deficitCatchUp', 'flowAdjustment', 'cushionCut']));
  });

  it('iv. les virements tirés du réel de la période en cours, le total net et les écarts entre deux comptes', () => {
    const l = exampleLedger();
    const a = readToAdjust(l, LECTURE);
    const plan = computePlan(l, LECTURE, LECTURE);
    expect(a.transfers.plan).toEqual(plan);
    expect(a.transfers.accounts.map((t) => t.accountId)).toEqual(plan.transfers.filter(hasRealTransfer).map((t) => t.accountId));
    expect(a.transfers.netOut).toBe(principalNetOut(plan));
    expect(a.transfers.otherGaps).toEqual(gapsBetweenOtherAccounts(l, plan));
  });

  it('v. les trois avertissements qui se lisent sur un solde, sur les quatre périodes', () => {
    const l = exampleLedger();
    l.accounts = l.accounts.map((x) => (x.kind === 'principal' ? { ...x, openingBalance: 0 } : x));
    const a = readToAdjust(l, LECTURE);
    expect(a.warnings).toEqual(readAlerts(l, { today: LECTURE, count: 4 }, BALANCE_WARNING_CODES));
    expect(a.warnings.every((w) => (BALANCE_WARNING_CODES as readonly string[]).includes(w.code))).toBe(true);
  });

  it('le nombre : un point par échéance sans réponse, par manque, par train de vie, par proposition sans réponse, par compte à virement tiré du réel, par écart, par avertissement', () => {
    for (const l of [exampleLedger(), sansReponse()]) {
      const a = readToAdjust(l, LECTURE);
      const attendu =
        a.dueDates.filter((d) => !d.answer).length + a.shortfalls.length + a.lifestyle.length + a.proposals.filter((p) => !p.answer).length + a.transfers.accounts.length + a.transfers.otherGaps.length + a.warnings.length;
      expect(a.count).toBe(attendu);
    }
    // Le lissage décidé de l'exemple n'est pas un point ; sans lui, l'échéance de la taxe foncière en est un.
    expect(readToAdjust(exampleLedger(), LECTURE).dueDates.find((d) => d.needId === 'need-tf')?.answer).toBeTruthy();
    expect(readToAdjust(sansReponse(), LECTURE).dueDates.find((d) => d.needId === 'need-tf')?.answer).toBeUndefined();
  });
});
