/**
 * Tests de #501 : un montant exact ne rapproche plus d'office ; il y faut aussi le libellé reconnu par le
 * motif du flux, exactement ou souplement (D12 amendée). Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { applyPatchToLedger, emptyLedger, euros, normalizeLabel, runPipeline, proposeMatches, type Ledger, type Operation, type PlannedFlow } from '../src/index.js';

const CC = 'acc-principal';

function op(id: string, date: string, label: string, amount = -euros(20)): Operation {
  return { id, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated' };
}

function abonnement(over: Partial<PlannedFlow> = {}): PlannedFlow {
  return {
    id: 'abo', name: 'Abonnement', kind: 'fixedCharge', accountId: CC, amount: -euros(20), dateWindowDays: 5,
    periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-05' }, ...over,
  };
}

function base(flow: PlannedFlow, ...operations: Operation[]): Ledger {
  const l = emptyLedger();
  l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(2000), openingDate: '2025-12-31' });
  l.plannedFlows.push(flow);
  l.operations.push(...operations);
  return l;
}

const props = (l: Ledger) => proposeMatches(l, '2026-01-01', '2026-01-31');
const motif = { labelPattern: 'ABONNEMENT' } as Partial<PlannedFlow>;

describe('#501 · le rapprochement d’office demande le libellé reconnu', () => {
  it('[niveau 4] sans motif, le montant exact et la date ne rapprochent rien d’office : la reprise se propose (note 0,65)', () => {
    const l = base(abonnement(), op('o8', '2026-01-08', 'CB RESTAURANT CHEZ PAUL'));
    const p = props(l);
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ flowId: 'abo', expectedDate: '2026-01-05', auto: false, reasons: ['date à 3 j', 'montant exact'] });
    expect(Math.round(p[0]!.score * 100) / 100).toBe(0.65);
  });

  it('[niveau 4] rejoué à l’import : l’opération n’est rapprochée de rien, le rapport ne la compte pas, l’occurrence reste attendue', () => {
    const l = base(abonnement(), op('o8', '2026-01-08', 'CB RESTAURANT CHEZ PAUL'));
    let cur = l;
    const r = runPipeline(l, '2026-01-01', '2026-01-31', (patch) => (cur = applyPatchToLedger(cur, patch)));
    expect(r.autoMatched).toBe(0);
    expect(r.proposals.map((p) => [p.flowId, p.auto])).toEqual([['abo', false]]);
    expect(cur.operations.find((o) => o.id === 'o8')!.plannedFlowId).toBeUndefined();
  });

  it('[niveau 4] avec le motif, le libellé reconnu exactement ou souplement rapproche d’office ; un autre libellé ni ne rapproche ni ne propose', () => {
    const f = abonnement(motif);
    for (const label of ['PRLV ABONNEMENT MUSIQUE', 'PRLV ABONNEM']) {
      const p = props(base(f, op('o8', '2026-01-08', label)));
      expect(p.map((x) => [x.flowId, x.auto])).toEqual([['abo', true]]);
    }
    expect(props(base(f, op('o8', '2026-01-08', 'CB RESTAURANT CHEZ PAUL')))).toEqual([]);
  });

  it('[niveau 4] dans la tolérance avec le libellé reconnu, d’office ; un flux variable, jamais', () => {
    const tol = abonnement({ ...motif, amountTolerance: { abs: euros(2) } } as Partial<PlannedFlow>);
    expect(props(base(tol, op('o8', '2026-01-08', 'PRLV ABONNEMENT', -euros(21))))[0]).toMatchObject({ auto: true });
    const variable = abonnement({ ...motif, variable: true });
    expect(props(base(variable, op('o8', '2026-01-08', 'PRLV ABONNEMENT')))[0]).toMatchObject({ auto: false });
  });
});
