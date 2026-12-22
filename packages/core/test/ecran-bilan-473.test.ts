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

  it('la période en cours : son solde prévu se calcule comme celui d’une période à venir (D88)', () => {
    const p = periodes[0]!;
    const s = readSituation(l, p, LECTURE);
    expect(s.plan.simulated).toBe(false);
    expect(s.forecast).toEqual(computeForecast(l, p, LECTURE));
    expect(s.forecast.period).toEqual(p);
    expect(s.forecast.today).toBe(LECTURE);
    expect(s.forecast.accounts.length).toBeGreaterThan(0);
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

  it('ii. les manques des soldes prévus : pour les périodes à venir, exactement les `forecastShortfall` ; pour la période en cours, ceux de son solde prévu', () => {
    const l = exampleLedger();
    const a = readToAdjust(l, LECTURE);
    const [enCours, ...aVenir] = bilanPeriods(l, LECTURE);
    const alertes = readAlerts(l, { today: LECTURE, count: 4 }, ['forecastShortfall']);
    expect(alertes.length, 'l’exemple n’a aucun manque prévu : ce test ne vérifie rien').toBeGreaterThan(0);
    const lus = a.shortfalls.filter((s) => s.period.key !== enCours!.key).map((s) => [s.period.key, s.id, s.amount, s.date]);
    expect(lus).toEqual(alertes.map((x) => [x.period.key, 'accountId' in x ? x.accountId : x.tirelireId, x.amount, x.date]));
    expect(aVenir.length).toBe(3);
    const f = computeForecast(l, enCours!, LECTURE);
    const courants = a.shortfalls.filter((s) => s.period.key === enCours!.key).map((s) => [s.id, s.amount, s.date]);
    expect(courants).toEqual([...f.accounts, ...f.tirelires].filter((x) => x.shortfall).map((x) => [x.id, x.shortfall!.amount, x.shortfall!.date]));
  });

  it('iii. les propositions du réel, telles que `readAlerts` les rend', () => {
    const l = exampleLedger();
    const a = readToAdjust(l, LECTURE);
    expect(a.proposals).toEqual(readAlerts(l, { today: LECTURE, count: 4 }, ['provisionAtTarget', 'goalReached', 'payoutAdjustment', 'deficitCatchUp', 'cushionCut']));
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

  it('le nombre : un point par échéance sans réponse, par manque, par proposition sans réponse, par compte à virement tiré du réel, par écart, par avertissement', () => {
    for (const l of [exampleLedger(), sansReponse()]) {
      const a = readToAdjust(l, LECTURE);
      const attendu =
        a.dueDates.filter((d) => !d.answer).length + a.shortfalls.length + a.proposals.filter((p) => !p.answer).length + a.transfers.accounts.length + a.transfers.otherGaps.length + a.warnings.length;
      expect(a.count).toBe(attendu);
    }
    // Le lissage décidé de l'exemple n'est pas un point ; sans lui, l'échéance de la taxe foncière en est un.
    expect(readToAdjust(exampleLedger(), LECTURE).dueDates.find((d) => d.needId === 'need-tf')?.answer).toBeTruthy();
    expect(readToAdjust(sansReponse(), LECTURE).dueDates.find((d) => d.needId === 'need-tf')?.answer).toBeUndefined();
  });
});
