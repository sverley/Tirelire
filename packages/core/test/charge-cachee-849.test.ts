/** #849 — tests du codeur : garder une charge ne fait pas disparaître une autre charge du même créancier. */
import { describe, expect, it } from 'vitest';
import {
  computePlan,
  emptyLedger,
  euros,
  normalizeLabel,
  readDetectedSeries,
  recordFlowFromOperations,
  type DetectedSeries,
  type Ledger,
  type Operation,
} from '../src/index.js';

const CC = 'acc-principal';
const L35 = 'PRELEVEMENT EUROPEEN 55201 DE: ASSUREUR ALPHA ID: FR99ZZZ1 MOTIF: ASSURANCE DE PRET (CONTRAT N ALPHA 35)';
const L36 = L35.replace('ALPHA 35', 'ALPHA 36');
const LOYER = 'PRLV SEPA LOYER BETA';
const LECTURE = '2026-09-30';
let n = 0;
const op = (date: string, label: string, amount: number): Operation => ({ id: `op${String(++n).padStart(4, '0')}`, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount: euros(amount), state: 'untreated' });
const mois = (de: number, a: number, label: string, amount: number, jour = 10) =>
  Array.from({ length: a - de + 1 }, (_, i) => op(`2026-${String(de + i).padStart(2, '0')}-${jour}`, label, amount));

function ledger(ops: Operation[], dernier = [op('2026-09-25', 'CB BOULANGERIE DU COIN', -4)]): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' });
  l.operations.push(...ops, ...dernier);
  return l;
}

/** Garde la série lue dans le même historique, avec ses reprises (`cochees`) ou sans aucune. */
function garder(l: Ledger, s: DetectedSeries, cochees = true): Ledger {
  const r = recordFlowFromOperations(l, s.flow, cochees ? s.operations.map((o) => o.id) : [])!;
  const parId = new Map(r.patch.operations.map((o) => [o.id, o]));
  return { ...l, plannedFlows: [...l.plannedFlows, r.flow], operations: l.operations.map((o) => parId.get(o.id) ?? o), subOperations: [...l.subOperations, ...r.patch.subOperations] };
}
const lues = (l: Ledger) => readDetectedSeries(l, LECTURE);
const montants = (ss: DetectedSeries[]) => ss.map((s) => s.flow.amount).sort((a, b) => a - b);
const de = (l: Ledger, amount: number) => lues(l).series.find((s) => s.flow.amount === euros(amount))!;

describe('#849 — une autre charge du même créancier', () => {
  const constat = () => ledger([...mois(1, 9, L35, -40), ...mois(1, 9, L36, -50)]);

  for (const cochees of [true, false]) {
    for (const [premier, second] of [[-50, -40], [-40, -50]] as const) {
      it(`[niveau 4] garder ${premier} (${cochees ? 'reprises cochées' : 'sans reprise'}) laisse proposée ${second} ; les deux gardées, 90 € et rien ne revient`, () => {
        const avant = constat();
        let l = garder(avant, de(avant, premier), cochees);
        expect(montants(lues(l).series)).toEqual([euros(second)]);
        l = garder(l, de(l, second), cochees);
        expect([...lues(l).series, ...lues(l).stopped]).toEqual([]);
        expect(computePlan(l, LECTURE).totals.fixedCharges).toBe(euros(90));
      });
    }
  }

  it('[niveau 4] un loyer gardé à 800 € puis payé 820 € ne revient pas, avec ou sans reprise', () => {
    for (const cochees of [true, false]) {
      const avant = ledger(mois(1, 4, LOYER, -800), []);
      const s = readDetectedSeries(avant, '2026-04-30').series[0]!;
      const l = garder(avant, s, cochees);
      l.operations.push(...mois(5, 8, LOYER, -820));
      expect([...lues(l).series, ...lues(l).stopped]).toEqual([]);
    }
  });

  it('[niveau 4] une autre charge arrêtée reste dans les arrêtées ; le tronçon ancien d’une série gardée en sort', () => {
    const l = ledger([...mois(1, 5, L35, -40), ...mois(1, 9, L36, -50)]);
    expect(montants(lues(l).stopped)).toEqual([euros(-40)]);
    const garde = garder(l, de(l, -50));
    expect(montants(lues(garde).stopped)).toEqual([euros(-40)]);
    // Tronçon ancien (janvier à mars), un trou, puis le tronçon vivant gardé.
    const t = ledger([...mois(1, 3, LOYER, -700), ...mois(6, 9, LOYER, -800)]);
    const vivant = lues(t).series[0]!;
    expect(lues(t).stopped).toHaveLength(1);
    expect(lues(garder(t, vivant)).stopped).toEqual([]);
  });
});
