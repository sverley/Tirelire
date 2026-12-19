/**
 * Tests de #482 : une tirelire a le même solde par ses composantes et par sa chronologie, placement
 * vide compris ; la libération rend chaque composante là où elle est ; le règlement ne choisit pas de
 * compte d'office. Données inventées (D84), périodes mensuelles qui commencent le 1er.
 */
import { describe, expect, it } from 'vitest';
import {
  emptyLedger, euros, indexLedger, periodSnapshot, settlementBalance, tirelireBalance, tirelireComponents, unallocated,
  type Ledger, type Need, type Operation, type Rollover, type Tirelire,
} from '../src/index.js';

const P = 'acc-principal';
const L = 'acc-livret';
const J = 'acc-joint';

function base(rollover: Rollover, openingBalance: number, placement: Tirelire['placement'], over: Partial<Tirelire> = {}): Ledger {
  const l = emptyLedger();
  l.accounts.push(
    { id: P, name: 'Principal', kind: 'principal', openingBalance: euros(10000), openingDate: '2025-12-31' },
    { id: L, name: 'Livret', kind: 'savings', openingBalance: euros(1000), openingDate: '2025-12-31' } as never,
    { id: J, name: 'Joint', kind: 'savings', openingBalance: 0, openingDate: '2025-12-31', tracksSettlement: true } as never,
  );
  l.tirelires.push({ id: 't', name: 'T', placement, openingBalance, openingDate: '2026-01-01', rollover, ...over });
  const need: Need = { id: 'n', tirelireId: 't', kind: 'recurring', amount: euros(200), periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, priority: 20 };
  l.needs.push(need);
  return l;
}

function depense(l: Ledger, amount: number, date: string, accountId = P, id = 'o1'): void {
  const o: Operation = { id, accountId, origin: 'manual', date, label: 'Dépense', normalizedLabel: 'depense', amount: -amount, state: 'untreated' } as Operation;
  l.operations.push(o);
  l.subOperations.push({ id: `s-${id}`, operationId: id, tirelireId: 't', share: { kind: 'variable' } } as never);
}

/** Solde par la chronologie : solde de début de période, dotation, écritures de la période jusqu'au jour. */
function parChronologie(l: Ledger, day: string): number {
  const idx = indexLedger(l);
  const t = idx.tireliresById.get('t')!;
  const snap = periodSnapshot(t, idx, day)!;
  const entries = (idx.entriesByTirelire.get('t') ?? []).filter((x) => x.date >= snap.period.start && x.date <= day).reduce((s, x) => s + x.effect, 0);
  return snap.balanceBefore + snap.dotation + entries;
}

function lit(l: Ledger, day: string) {
  const idx = indexLedger(l);
  const t = idx.tireliresById.get('t')!;
  return { idx, comps: tirelireComponents(t, idx, day), solde: tirelireBalance(t, idx, day) };
}

describe('#482 · soldes de tirelire', () => {
  it('[niveau 4] placement vide, report unlimited : 300 € le 15/01 et 700 € le 10/03 par les deux lectures, tout sur le compte principal', () => {
    const l = base({ mode: 'unlimited' }, euros(100), []);
    expect(lit(l, '2026-01-15').solde).toBe(euros(300));
    expect(parChronologie(l, '2026-01-15')).toBe(euros(300));
    expect(lit(l, '2026-01-15').comps.get(P)).toBe(euros(300));
    expect(unallocated(l.accounts[0]!, l, lit(l, '2026-01-15').idx, '2026-01-15')).toBe(euros(9700));
    expect(lit(l, '2026-03-10').solde).toBe(euros(700));
    expect(parChronologie(l, '2026-03-10')).toBe(euros(700));
  });

  it('[niveau 4] placement vide, report none : 200 € le 01/02 et le 10/03, la libération s\u2019applique', () => {
    const l = base({ mode: 'none' }, euros(100), []);
    for (const day of ['2026-02-01', '2026-03-10']) {
      expect(lit(l, day).solde).toBe(euros(200));
      expect(parChronologie(l, day)).toBe(euros(200));
    }
    expect(lit(l, '2026-02-01').comps.get(P)).toBe(euros(200));
    expect(unallocated(l.accounts[0]!, l, lit(l, '2026-02-01').idx, '2026-02-01')).toBe(euros(9800));
  });

  it('[niveau 4] libération entière : chaque composante est rendue là où elle est, le livret n\u2019en garde aucune', () => {
    const l = base({ mode: 'none' }, euros(100), [{ accountId: L, share: { kind: 'variable' } }]);
    depense(l, euros(250), '2026-01-10');
    const r = lit(l, '2026-02-01');
    expect(r.comps.get(L)).toBeUndefined();
    expect(r.comps.get(P)).toBe(euros(200));
    expect(r.solde).toBe(euros(200));
    expect(parChronologie(l, '2026-02-01')).toBe(euros(200));
    expect(unallocated(l.accounts[1]!, l, r.idx, '2026-02-01')).toBe(euros(1000));
  });

  it('[niveau 4] libération partielle capped à 1 mois : au prorata des composantes positives, 450 € et 150 €', () => {
    const l = base({ mode: 'capped', months: 1 }, euros(600), [{ accountId: L, share: { kind: 'variable' } }]);
    const r = lit(l, '2026-02-01');
    expect(r.comps.get(L)).toBe(euros(150));
    expect(r.comps.get(P)).toBe(euros(250));
    expect(r.solde).toBe(euros(400));
    expect(parChronologie(l, '2026-02-01')).toBe(euros(400));
    expect(unallocated(l.accounts[1]!, l, r.idx, '2026-02-01')).toBe(euros(850));
    expect(unallocated(l.accounts[0]!, l, r.idx, '2026-02-01')).toBe(euros(9750));
  });

  it('[niveau 4] le règlement n\u2019écarte la part ventilée que si le placement comprend le compte tiers, quelle que soit sa place', () => {
    const placement: Tirelire['placement'] = [{ accountId: L, share: { kind: 'fixed', amount: euros(50) } }, { accountId: J, share: { kind: 'variable' } }];
    const l = base({ mode: 'unlimited' }, 0, placement);
    depense(l, euros(80), '2026-01-10', J);
    expect(settlementBalance(l.accounts[2]!, l, indexLedger(l), '2026-01-31')).toBe(0);
    const l2 = base({ mode: 'unlimited' }, 0, []);
    depense(l2, euros(80), '2026-01-10', J);
    expect(settlementBalance(l2.accounts[2]!, l2, indexLedger(l2), '2026-01-31')).toBe(euros(80));
  });
});
