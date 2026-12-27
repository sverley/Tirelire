/**
 * Harnais d'audit de #873 — le motif de libellé de l'ordre permanent fait d'un virement importé le
 * reconnaît, lui et ses mois suivants, et non les autres virements à la même personne (D60, D95).
 * Composé des tests du codeur, complétés. Les numéros sont ceux du « Fait quand » ; données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import {
  emptyLedger,
  euros,
  flowFromOperations,
  labelMatcher,
  matchTirelireTransfers,
  normalizeLabel,
  orderFromTransfer,
  proposeMatches,
  recordOrderFromTransfer,
  applyPatchToLedger,
  suggestPattern,
  type Ledger,
  type Operation,
} from '../src/index.js';

const CC = 'acc-principal';
const RESERVE = 'reserve';
const LECTURE = '2026-01-10';

const L1 = 'VIR PERM POUR: MME LEA MARTIN REF: 111 MOTIF: RESERVE VELO';
const L2 = 'VIR PERM POUR: MME LEA MARTIN REF: 222 MOTIF: ARGENT DE POCHE';

function budget(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push(
    { id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(5000), openingDate: '2025-12-31' },
    { id: RESERVE, name: 'Réserve', kind: 'epargne', openingBalance: 0, openingDate: '2025-12-31' },
  );
  l.tirelires.push({ id: 'velo', name: 'Vélo', placement: [{ accountId: RESERVE, share: { kind: 'variable' } }], openingBalances: [], openingDate: '2026-01-01' });
  l.needs.push({ id: 'n', tirelireId: 'velo', kind: 'goal', amount: euros(2000), monthlyAmount: euros(100), priority: 10 });
  return l;
}

function op(id: string, label: string, montant: number, date = '2026-01-02', o: Partial<Operation> = {}): Operation {
  return { id, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount: -euros(montant), state: 'toProcess' as Operation['state'], ...o };
}

const virement = (label: string, o: Partial<Operation> = {}) => op('v', label, 100, '2026-01-02', { state: 'reconciled', transferAccountId: RESERVE, ...o });
const avec = (...ops: Operation[]): Ledger => ({ ...budget(), operations: ops });
const motif = (l: Ledger) => orderFromTransfer(l, 'v', LECTURE, 'o')?.labelPattern;

describe('[niveau 2] le motif proposé pour un ordre fait d’un virement (#873)', () => {
  it.each([
    [L1, 'RESERVE VELO'],
    [L2, 'ARGENT DE POCHE'],
    ['VIR PERM POUR: M. DUPONT MOTIF: TIRELIRE LIVRET A', 'TIRELIRE LIVRET A'],
    ['VIR PERM POUR: LEA MARTIN MOTIF: EPARGNE DE MARS 2026', 'EPARGNE'],
    ['VT VERS : 900 VIR PERM MOTIF: RESERVE VELO MME LEA MARTIN REF: 9 MOTIF: RESERVE VELO', 'RESERVE VELO'],
    ['Vir perm pour: Mme Léa Martin ref: 1 motif: Réserve vélo', 'Réserve vélo'],
    ['VIR PERM POUR: LEA MARTIN MOTIF: LOYER JANVIER APPART', 'LOYER.*APPART'],
    ['VIR PERM POUR: MME LEA MARTIN REF: 111', 'MME LEA MARTIN'],
    ['VIR SEPA EPARGNE LIVRET A M DUPONT', 'EPARGNE.*LIVRET'],
  ])('points 1 et 3 : %s', (label, attendu) => {
    const l = avec(virement(label));
    expect(motif(l)).toBe(attendu);
    expect(labelMatcher(motif(l)!)(virement(label))).toBe(true);
  });

  it('point 6 : le chemin des flux propose le même motif, et plusieurs virements ensemble aussi', () => {
    const autre = op('w', L1.replace('111', '333'), 100, '2026-02-02', { state: 'reconciled', transferAccountId: RESERVE });
    const l = avec(virement(L1), autre);
    expect(flowFromOperations(avec(virement(L1)), ['v'], LECTURE, 'o')!.flow.labelPattern).toBe('RESERVE VELO');
    expect(flowFromOperations(l, ['v', 'w'], LECTURE, 'o')!.flow.labelPattern).toBe('RESERVE VELO');
    // Deux motifs de paiement différents vers la même personne : sa contrepartie, jamais « POUR ».
    const divers = avec(virement(L1), { ...autre, label: L2, normalizedLabel: normalizeLabel(L2) });
    expect(flowFromOperations(divers, ['v', 'w'], LECTURE, 'o')!.flow.labelPattern).toBe('MME LEA MARTIN');
  });

  it('point 1 : les mots sont ceux que la banque écrit', () => {
    expect(motif(avec(virement('VIR PERM POUR: LEA MARTIN MOTIF: CADEAU SŒUR')))).toBe('CADEAU SŒUR');
  });

  it('point 1, à plusieurs : un motif de paiement qui les reconnaît tous passe avant la personne', () => {
    const deux = (second: string) => {
      const l = avec(virement(L1), op('w', second, 100, '2026-02-02', { state: 'reconciled', transferAccountId: RESERVE }));
      return flowFromOperations(l, ['v', 'w'], LECTURE, 'o')!.flow.labelPattern;
    };
    expect(deux('VIR PERM POUR: MME LEA MARTIN MOTIF: RESERVE VELO ETE')).toBe('RESERVE VELO');
    expect(deux('VT VERS : 900 VIR PERM MOTIF: RESERVE VELO MME LEA MARTIN')).toBe('RESERVE VELO');
  });

  it('point 7 : le motif d’un automatisme ne change pas', () => {
    expect(suggestPattern(virement(L1))).toBe('POUR.*MME');
  });
});

describe('[niveau 0] les autres virements à la même personne ne sont pas pris (#873)', () => {
  it('point 2 : le même motif de paiement vers quelqu’un d’autre porte la contrepartie', () => {
    const paul = op('p', 'VIR PERM POUR: PAUL DURAND REF: 5 MOTIF: RESERVE VELO', 40, '2025-12-02');
    const l = avec(paul, virement(L1));
    expect(motif(l)).toBe('MME LEA MARTIN.*RESERVE VELO');
    expect(labelMatcher(motif(l)!)(paul)).toBe(false);
    // Vers la même personne, rien ne s'ajoute.
    expect(motif(avec(op('m', L1.replace('111', '000'), 100, '2025-12-02'), virement(L1)))).toBe('RESERVE VELO');
  });

  it('point 2 : sans marqueur, la contrepartie est celle que lit D95, sans vocabulaire bancaire', () => {
    const paul = op('p', 'VIR SEPA PAUL DURAND MOTIF: RESERVE VELO', 40, '2025-12-02');
    expect(motif(avec(paul, virement('VIR SEPA LEA MARTIN MOTIF: RESERVE VELO')))).toBe('LEA MARTIN.*RESERVE VELO');
  });

  it('point 5 : l’exemple du ticket, de bout en bout', () => {
    const janvier = avec(virement(L1), op('x', L2, 300, '2026-01-03'));
    const fait = recordOrderFromTransfer(janvier, 'v', LECTURE, 'o')!;
    let l = applyPatchToLedger({ ...janvier, plannedFlows: [...janvier.plannedFlows, fait.flow] }, fait.patch);
    const vacances = op('y', 'VIR EMIS POUR: MME LEA MARTIN REF: 333 MOTIF: VACANCES', 1500, '2026-02-05');
    const fevrier = op('f', 'VT VERS : 900 VIR PERM MOTIF: RESERVE VELO MME LEA MARTIN', 100, '2026-02-02');
    l = { ...l, operations: [...l.operations, fevrier, vacances] };
    expect(matchTirelireTransfers(l).operations.map((o) => o.id)).toEqual(['f']);
    const reprises = proposeMatches(l, '2026-01-01', '2026-02-28');
    expect(reprises.map((p) => [p.operationId, p.auto, p.expectedDate])).toEqual([['f', true, '2026-02-02']]);
    expect(matchTirelireTransfers(l).operations[0]!.transferAccountId).toBe(RESERVE);
    // Comme avec le libellé de janvier.
    const comme = { ...l, operations: l.operations.map((o) => (o.id === 'f' ? { ...o, label: L1, normalizedLabel: normalizeLabel(L1) } : o)) };
    expect(matchTirelireTransfers(comme).operations.map((o) => o.id)).toEqual(['f']);
    expect(proposeMatches(comme, '2026-01-01', '2026-02-28').map((p) => [p.operationId, p.auto, p.expectedDate])).toEqual([['f', true, '2026-02-02']]);
  });
});
