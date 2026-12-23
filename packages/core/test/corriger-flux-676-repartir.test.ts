/**
 * Tests du codeur de #676, second tour : répartir un revenu dans la correction même, « à partir de la période
 * suivante » (points 2, 3 et 9). La réserve et son versement commencent avec la version qui les alimente.
 * Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import {
  IncomeChargesSection,
  budgetPeriodContaining,
  computePlan,
  emptyLedger,
  euros,
  type FlowChange,
  type ISODate,
  type Ledger,
  type PastAnswer,
  type PlannedFlow,
} from '../src/index.js';

const P = 'acc-principal';
function banc(prime: Partial<PlannedFlow> = {}) {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: P, name: 'Compte courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-01-01' });
  l.plannedFlows.push(
    { id: 'salaire', name: 'Salaire', kind: 'income', amount: euros(3000), accountId: P, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-02' }, dateWindowDays: 3 },
    { id: 'prime', name: 'Prime', kind: 'income', amount: euros(1200), accountId: P, periodicity: { interval: 12, unit: 'month', anchorDate: '2026-03-25' }, dateWindowDays: 3, ...prime },
  );
  let k = 0;
  const cible = {
    ledger: l,
    asOf: '2026-06-10' as ISODate,
    newId: () => `id${++k}`,
    periodStart: () => budgetPeriodContaining(cible.asOf, 1).start,
    mainAccountId: () => P,
    upsert(key: keyof Ledger, row: { id: string }) {
      const t = l[key] as unknown as Array<{ id: string }>;
      const i = t.findIndex((x) => x.id === row.id);
      if (i < 0) t.push(row);
      else t[i] = row;
    },
    remove(key: keyof Ledger, id: string) {
      const t = l[key] as unknown as Array<{ id: string }>;
      t.splice(t.findIndex((x) => x.id === id), 1);
    },
  };
  const s = new IncomeChargesSection(cible as never);
  const corriger = (id: string, c: FlowChange, r?: PastAnswer) => s.corriger(l.plannedFlows.find((f) => f.id === id)!, c, r);
  const ouvrir = (c: FlowChange, id = 'prime') => {
    const r = corriger(id, c, 'suivante');
    if (!r.ok) throw new Error(r.message);
    return l.plannedFlows.find((f) => f.id === r.openedId)!;
  };
  return { l, s, cible, corriger, ouvrir };
}
const marge = (l: Ledger, mois: string) => computePlan(l, `2026-${mois}-10`).totals.margin / 100;
/** Tout ce que le Plan montre de janvier à juin. */
const passe = (l: Ledger) => structuredClone(['01', '02', '03', '04', '05', '06'].map((m) => computePlan(l, `2026-${m}-10`)));

describe('[niveau 4] #676 — répartir dans la même correction, à partir de la période suivante', () => {
  it('le montant et la case : 3 000,00 en juin, 3 200,00 à partir de juillet', () => {
    const b = banc();
    const avant = passe(b.l);
    const neuve = b.ouvrir({ amount: euros(2400), spread: true });
    expect(passe(b.l)).toEqual(avant);
    expect([marge(b.l, '06'), marge(b.l, '07'), marge(b.l, '08')]).toEqual([3000, 3200, 3200]);
    expect(b.l.tirelires).toMatchObject([{ openingDate: '2026-07-01' }]);
    expect(b.s.repartition(neuve)).toMatchObject({ status: 'spread', steps: [{ from: '2026-07-01', perPeriod: euros(200) }] });
    // Corrigée encore avant de commencer, elle garde son début.
    expect(b.corriger(neuve.id, { amount: euros(3600) })).toEqual({ ok: true });
    expect(passe(b.l)).toEqual(avant);
    expect(marge(b.l, '07')).toBe(3300);
  });

  it('un revenu mensuel passé à tous les 6 mois et réparti', () => {
    const b = banc({ periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-25' } });
    const avant = passe(b.l);
    b.ouvrir({ interval: 6, spread: true });
    expect(passe(b.l)).toEqual(avant);
    expect([marge(b.l, '06'), marge(b.l, '07')]).toEqual([4200, 3200]);
  });

  it('une réserve arrêtée dans la même période reprend à la suivante, au nouveau montant, sans toucher à juin', () => {
    for (const debut of ['2026-06-05', '2026-02-05']) {
      const b = banc();
      b.cible.asOf = debut;
      expect(b.corriger('prime', { spread: true }).ok).toBe(true);
      b.cible.asOf = '2026-06-10';
      const reserve = b.l.tirelires[0]!.id;
      // Une opération y est allée : arrêtée, la réserve reste.
      b.l.operations.push({ id: 'op', accountId: P, origin: 'imported', date: '2026-06-06', label: 'X', normalizedLabel: 'X', amount: euros(10), state: 'classified' } as never);
      b.l.subOperations.push({ id: 'sop', operationId: 'op', share: { kind: 'variable' }, tirelireId: reserve } as never);
      expect(b.corriger('prime', { spread: false }, b.s.questionDe(b.l.plannedFlows[1]!, { spread: false }) ? 'aussi-le-passe' : undefined).ok).toBe(true);
      // L'alerte « ne porte plus sa part » regarde ce que la réserve recevra : reprise, elle le reçoit de nouveau.
      const chiffres = () => passe(b.l).map(({ warnings: _alertes, ...p }) => p);
      const avant = chiffres();
      const neuve = b.ouvrir({ amount: euros(2400), spread: true });
      expect(chiffres()).toEqual(avant);
      expect(b.l.tirelires).toHaveLength(1);
      expect(b.s.repartition(neuve)).toMatchObject({ status: 'spread', tirelire: { id: reserve } });
      expect(marge(b.l, '07')).toBe(3200);
    }
  });
});
