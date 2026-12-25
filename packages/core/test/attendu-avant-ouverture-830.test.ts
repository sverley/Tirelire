/**
 * #830 · une occurrence datée d'avant l'ouverture du compte n'est jamais « attendue, non reçue » (D12).
 * Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import {
  emptyLedger, euros, flowOccurrences, missingFlows, readAlerts, readRealProposals, readReport, readSituation,
  budgetPeriodContaining, patternRequiresScope, REPORT_OFFER, type ISODate, type Ledger, type Operation, type PlannedFlow,
} from '../src/index.js';

const op = (date: ISODate, label: string, amount: number): Operation => ({ id: `${label}-${date}`, accountId: 'p', origin: 'imported', date, label, normalizedLabel: label, amount: euros(amount), state: 'untreated' });

const JANVIER = [op('2026-01-02', 'SALAIRE', 2500), op('2026-01-05', 'LOYER', -700), op('2026-01-30', 'COURSES', -40)];
const FEVRIER = [op('2026-02-02', 'SALAIRE', 2500), op('2026-02-27', 'COURSES', -40)];

function foyer(operations: Operation[], openingDate: ISODate | null = '2026-01-01'): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'p', name: 'Courant', kind: 'principal', ...(openingDate ? { openingBalance: euros(2000), openingDate } : {}) });
  const flux = (id: string, name: string, kind: PlannedFlow['kind'], amount: number, anchorDate: ISODate): PlannedFlow => ({ id, name, kind, amount: euros(amount), accountId: 'p', periodicity: { interval: 1, unit: 'month', anchorDate }, dateWindowDays: 3, labelPattern: name.toUpperCase() });
  l.plannedFlows.push(flux('loyer', 'Loyer', 'fixedCharge', -700, '2025-12-05'), flux('salaire', 'Salaire', 'income', 2500, '2025-12-02'));
  l.operations.push(...operations);
  return l;
}

/** Ce que les écrans disent des attendus non reçus, à la date `today`. */
function dits(l: Ledger, today: ISODate) {
  const periode = budgetPeriodContaining(today, 1);
  const rapport = REPORT_OFFER.patterns.filter((p) => !patternRequiresScope(p)).flatMap((p) => readReport(l, p, today).blocks).filter((b) => JSON.stringify(b).includes('expectedDate'));
  return {
    alertes: readAlerts(l, { today, from: '2025-10-01' }, ['missingFlow']).map((a) => [a.name, a.expectedDate]),
    bilan: readSituation(l, periode, today).missing.map((m) => [m.name, m.expectedDate]),
    rapport: JSON.stringify(rapport),
  };
}

describe('[niveau 4] #830 · rien ne manque avant l’ouverture du compte', () => {
  it('Fait quand 1 et 5 : aucun attendu non reçu au 31 janvier ni au 28 février', () => {
    for (const [l, today] of [[foyer(JANVIER), '2026-01-31'], [foyer([...JANVIER, ...FEVRIER, op('2026-02-05', 'LOYER', -700)]), '2026-02-28']] as const) {
      expect(missingFlows(l, '2025-10-01', today)).toEqual([]);
      const d = dits(l, today);
      expect(d.alertes).toEqual([]);
      expect(d.bilan).toEqual([]);
      expect(d.rapport).not.toContain('2025-12');
    }
  });

  it('Fait quand 2 : aucune correction d’un flux pour une occurrence d’avant l’ouverture', () => {
    const l = foyer([op('2026-01-30', 'COURSES', -40)], '2026-01-10');
    expect(readRealProposals(l, '2026-01-31', ['flowAdjustment'])).toEqual([]);
  });

  it('Fait quand 3 et 5 : un loyer absent du relevé de février se dit non reçu ; le jour d’ouverture compte', () => {
    expect(missingFlows(foyer([...JANVIER, ...FEVRIER]), '2025-10-01', '2026-02-28').map((m) => [m.name, m.expectedDate])).toEqual([['Loyer', '2026-02-05']]);
    const jourMeme = foyer([op('2026-01-30', 'COURSES', -40)], '2026-01-05');
    expect(missingFlows(jourMeme, '2025-10-01', '2026-01-31').map((m) => m.expectedDate)).toEqual(['2026-01-05']);
  });

  it('Fait quand 4 : une opération d’après l’ouverture reprend encore l’occurrence d’avant ; sans ouverture, rien ne change', () => {
    const l = foyer([op('2026-01-02', 'LOYER', -700)], '2026-01-01');
    l.plannedFlows[0]!.periodicity.anchorDate = '2025-12-31';
    expect(flowOccurrences(l, l.plannedFlows[0]!, '2025-12-01', '2025-12-31', '2026-01-31')).toMatchObject([{ date: '2025-12-31', status: 'aConfirmer' }]);
    expect(missingFlows(foyer(JANVIER, null), '2025-10-01', '2026-01-31').length).toBeGreaterThan(0);
  });
});
