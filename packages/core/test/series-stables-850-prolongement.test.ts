/**
 * #850, tour 3 : une série réunie qui prolonge une série plus longue l'emporte ; sinon, la plus longue
 * l'emporte ; un contrat ne se prolonge pas par un autre. Données inventées (D17).
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, normalizeLabel, readDetectedSeries, type Operation } from '../src/index.js';

let n = 0;
const op = (date: string, label: string, e: number): Operation => ({
  id: `p${++n}`, accountId: 'cc', origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount: euros(e), state: 'untreated',
});
const lire = (ops: Operation[]) => {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'cc', name: 'Compte courant', kind: 'principal', openingBalance: 0, openingDate: '2020-01-01' });
  const r = readDetectedSeries({ ...l, operations: [...ops, op('2026-09-29', 'CARTE 29/09 LIBRAIRIE GAMMA', -12.3)] }, '2026-09-30');
  return { series: r.series.map((s) => [s.operations.length, s.gap.unit, s.flow.amount]), stopped: r.stopped.map((s) => [s.operations.length, s.gap.unit, s.flow.amount]) };
};
/** `nb` dates mensuelles, le 5, dont la dernière est au mois `fin` de 2026. */
const mensuel = (nb: number, fin: number) => Array.from({ length: nb }, (_, i) => new Date(Date.UTC(2026, fin - nb + i, 5)).toISOString().slice(0, 10));
const recu = (d: string, motif: string, e: number) => op(d, `VIR RECU 1S DE: MME MARTIN MOTIF: ${motif}`, e);

describe('[niveau 4] #850 · la série qui prolonge une plus longue', () => {
  it('loyer augmenté puis au motif changé : en cours, quelle que soit la durée de l’ancien ; l’ancien est arrêté', () => {
    for (const avant of [4, 5, 8, 12, 24]) {
      const r = lire([...mensuel(avant, 3).map((d) => recu(d, 'LOYER', 580)), ...mensuel(6, 9).map((d, i) => recu(d, i < 2 ? 'LOYER' : 'APPART', 600))]);
      expect(r, String(avant)).toEqual({ series: [[6, 'month', euros(600)]], stopped: [[avant, 'month', euros(580)]] });
    }
  });
  it('loyer au motif changé puis augmenté : en cours', () => {
    const r = lire(mensuel(12, 9).map((d, i) => recu(d, i < 6 ? 'LOYER' : 'APPART', i < 11 ? 580 : 600)));
    expect([r.series.map((s) => s[0]), r.stopped.map((s) => s[0])]).toEqual([[6], [6]]);
  });
  it('un contrat arrêté ne se poursuit pas par le prélèvement d’un autre', () => {
    const contrat = (d: string, num: number, e: number) => op(d, `PRLV DE: ASSUREUR BETA MOTIF: I1-CONTRAT00${num}`, -e);
    const r = lire([...mensuel(8, 8).map((d) => contrat(d, 901, 20)), contrat('2026-04-12', 902, 90), contrat('2026-09-05', 903, 300)]);
    expect(r).toEqual({ series: [], stopped: [[8, 'month', euros(-20)]] });
  });
  it('une paire annuelle ne prolonge pas une série mensuelle arrêtée', () => {
    const cours = mensuel(18, 4).map((d, i) => recu(d, 'COURS', 40 + i));
    // Le montant du 5 juin 2025, un an plus tard ; puis celui de la dernière opération, un trimestre et deux après.
    const jadis = cours.find((o) => o.date === '2025-06-05')!.amount / 100;
    expect(lire([...cours, recu('2026-06-06', 'CADEAU', jadis)]).series).toEqual([]);
    expect(lire([...cours, recu('2026-07-05', 'CADEAU', 57)]).series).toEqual([]);
  });
});
