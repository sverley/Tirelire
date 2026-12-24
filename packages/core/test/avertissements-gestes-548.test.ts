/** Tests du codeur de #548, au cœur : l'ordre et les montants des avertissements que le Plan et l'assistant montrent (points 2 et 8). */
import { describe, expect, it } from 'vitest';
import { computePlan, exampleLedger, periodReadingDate, periodsAround, planDuResume, readPlanScreenWarnings, type Ledger } from '../src/index.js';

const LECTURE = '2026-09-06';
function quiNeTientPas(): Ledger {
  const l = exampleLedger();
  for (const f of l.plannedFlows) if (f.id.startsWith('flow-salaire')) f.amount = 150000;
  return l;
}

describe('[niveau 4] #548 · 2 et 8 — les avertissements, dans l’ordre de l’écran', () => {
  it('[niveau 4] la marge négative vient juste avant les besoins non couverts, qui gardent l’ordre du plan ; rien ne s’ajoute ni ne se perd', () => {
    const l = quiNeTientPas();
    for (const p of periodsAround(l, LECTURE, 2, 3)) {
      const plan = computePlan(l, periodReadingDate(p, LECTURE), LECTURE);
      const lus = readPlanScreenWarnings(l, LECTURE, p.start);
      const duPlan = plan.warnings.filter((w) => !['principalOverdrawn', 'payoutShort', 'settlementBlocked'].includes(w.code));
      expect(lus.map((a) => a.message).sort()).toEqual(duPlan.map((w) => w.message).sort());
      const besoins = lus.filter((a) => a.code === 'unfunded' || a.code === 'reduced');
      expect(besoins.map((a) => a.message)).toEqual(duPlan.filter((w) => w.code === 'unfunded' || w.code === 'reduced').map((w) => w.message));
      const marge = lus.findIndex((a) => a.code === 'negativeMargin');
      if (marge >= 0) {
        expect(lus.slice(marge + 1, marge + 1 + besoins.length)).toEqual(besoins);
        const m = lus[marge]!;
        expect(m.code === 'negativeMargin' && m.missing).toBe(besoins.reduce((s, a) => s + ('uncovered' in a ? a.uncovered : 0), 0));
      }
    }
    expect(readPlanScreenWarnings(l, LECTURE).some((a) => a.code === 'negativeMargin')).toBe(true);
  });
  it('[niveau 4] le résumé de l’assistant rend les mêmes, sans changer ses annonces ; sans budget, aucun', () => {
    const l = quiNeTientPas();
    const r = planDuResume(l, LECTURE);
    expect(r.signales).toEqual(readPlanScreenWarnings(l, LECTURE));
    expect(r.annonces).toBe(r.signales.length + r.manques.length);
    const sans: Ledger = { ...l, needs: [], tirelires: [], plannedFlows: [], shortfallAnswers: [] };
    expect(readPlanScreenWarnings(sans, LECTURE)).toEqual([]);
  });
});
