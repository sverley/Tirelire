/**
 * Harnais d'audit de #503
 * Une occurrence déjà reprise ne masque pas sa voisine libre (D12, D24, D88) : tous de niveau 2, le cas
 * restant possible à la main mais la règle du rapprochement donnant un résultat faux. Fichier hors registre.
 * Données inventées (D84) : un compte principal et un flux « Argent de poche ».
 */
import { describe, expect, it } from 'vitest';
import { applyMatch, applyPatchToLedger, emptyLedger, euros, missingFlows, normalizeLabel, proposeMatches, type Ledger, type Operation, type PlannedFlow } from '../src/index.js';

const CC = 'acc-principal';

function op(id: string, date: string, extra: Partial<Operation> = {}): Operation {
  const label = 'VIREMENT ENFANT';
  return { id, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount: -euros(20), state: 'untreated', ...extra };
}

function poche(over: Partial<PlannedFlow> = {}): PlannedFlow {
  return {
    id: 'poche', name: 'Argent de poche', kind: 'fixedCharge', accountId: CC, amount: -euros(20), dateWindowDays: 5,
    periodicity: { interval: 1, unit: 'week', anchorDate: '2026-01-05' }, ...over,
  };
}

function base(flows: PlannedFlow[], ...operations: Operation[]): Ledger {
  const l = emptyLedger();
  l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(2000), openingDate: '2025-12-31' });
  l.plannedFlows.push(...flows);
  l.operations.push(...operations);
  return l;
}

const reprise12 = op('o13', '2026-01-13', { plannedFlowId: 'poche', plannedDate: '2026-01-12', state: 'reconciled' });
const propositions = (l: Ledger) => proposeMatches(l, '2026-01-01', '2026-01-31').map((p) => [p.operationId, p.flowId, p.expectedDate, Math.round(p.score * 100) / 100, p.auto]);

describe('#503 · l’occurrence libre la plus proche, non la plus proche tout court', () => {
  it('[niveau 2] le cas du versement en retard : le 9 janvier se voit proposer le 5, le 12 étant repris', () => {
    const l = base([poche()], reprise12, op('o9', '2026-01-09'));
    expect(propositions(l)).toEqual([['o9', 'poche', '2026-01-05', 0.6, false]]);
    const l2 = applyPatchToLedger(l, applyMatch(l, proposeMatches(l, '2026-01-01', '2026-01-31')[0]!));
    expect(l2.operations.find((o) => o.id === 'o9')).toMatchObject({ plannedFlowId: 'poche', plannedDate: '2026-01-05' });
    expect(missingFlows(l2, '2026-01-01', '2026-01-25').map((m) => m.expectedDate)).not.toContain('2026-01-05');
    // Tant que le 9 se propose pour le 5, celui-ci est « à confirmer », pas « attendu, non reçu » (#512, point 5) ; sans lui, il l'est.
    expect(missingFlows(l, '2026-01-01', '2026-01-25').map((m) => m.expectedDate)).not.toContain('2026-01-05');
    const avant = missingFlows(base([poche()], reprise12), '2026-01-01', '2026-01-25');
    expect(avant.map((m) => m.expectedDate)).toContain('2026-01-05');
  });

  it('[niveau 2] à égale distance de deux occurrences libres, la plus ancienne ; la reprise voisine ne se propose pas', () => {
    const f = poche({ dateWindowDays: 8, periodicity: { interval: 2, unit: 'week', anchorDate: '2026-01-05' } });
    expect(propositions(base([f], op('o12', '2026-01-12')))).toEqual([['o12', 'poche', '2026-01-05', 0.4 * 0.5 + 0.3 + 0.3 * (1 - 7 / 9), false]].map((r) => [r[0], r[1], r[2], Math.round((r[3] as number) * 100) / 100, r[4]]));
    expect(propositions(base([poche()], reprise12))).toEqual([]);
  });

  it('[niveau 2] aucune occurrence libre dans la fenêtre : rien n’est proposé', () => {
    const l = base([poche()], reprise12, op('o5', '2026-01-05', { plannedFlowId: 'poche', plannedDate: '2026-01-05', state: 'reconciled' }), op('o9', '2026-01-09'));
    expect(propositions(l)).toEqual([]);
  });

  it('[niveau 2] sens (a) : la note de la voisine libre, plus basse, ne distingue plus le flux d’un autre', () => {
    const y = poche({ id: 'autre', name: 'Autre', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-13' } });
    const l = base([poche(), y], reprise12, op('o9', '2026-01-09'));
    expect(propositions(l).sort()).toEqual([
      ['o9', 'autre', '2026-01-13', 0.6, false],
      ['o9', 'poche', '2026-01-05', 0.6, false],
    ]);
  });

  it('[niveau 2] sens (b) : une occurrence que deux opérations se disputent se note avec la note reçue de ce flux ; sans motif, aucune ne se distingue, chacune se propose (#539, point 1)', () => {
    const l = base([poche()], reprise12, op('o9', '2026-01-09'), op('o10', '2026-01-10'));
    expect(propositions(l)).toEqual([
      ['o9', 'poche', '2026-01-05', 0.6, false],
      ['o10', 'poche', '2026-01-05', 0.55, false],
    ]);
  });
});
