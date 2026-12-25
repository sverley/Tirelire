/** #836 : un manque se dit une fois, et une proposition non acceptée ne le cache pas. */
import { describe, expect, it } from 'vitest';
import {
  acceptAdjustment, answerAdjustment, applyMatch, applyPatchToLedger, emptyLedger, euros, flowOccurrences, missingFlowAlerts, readAlerts, readSituation,
  budgetPeriodContaining, type Ledger, type MatchProposalAlert, type Operation,
} from '../src/index.js';

const LU = '2026-01-31';

function base(flux: Partial<Ledger['plannedFlows'][number]>, ops: Array<[string, number, string]>): Ledger {
  const l = emptyLedger();
  l.settings.periodStartDay = 1;
  l.accounts.push({ id: 'cc', name: 'Compte courant', kind: 'principal' } as never);
  l.plannedFlows.push({ id: 'f', name: 'Cantine', kind: 'fixedCharge', accountId: 'cc', amount: -euros(60), amountTolerance: { pct: 10 }, dateWindowDays: 5, labelPattern: 'CANTINE', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-05' }, ...flux } as never);
  ops.forEach(([date, amount, label], i) => l.operations.push({ id: `o${i}`, accountId: 'cc', date, amount: euros(amount), label, normalizedLabel: label, origin: 'imported', state: 'untreated' } as Operation));
  return l;
}
const cantine = () => base({}, [['2026-01-15', -60, 'PRLV CANTINE JANVIER']]);
const garage = () => base({ name: 'Location du garage', kind: 'income', amount: euros(700), labelPattern: '', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-10' } }, [['2026-01-11', 720, 'VIREMENT AMIE PARTAGE DE FRAIS'], ['2026-01-31', -1, 'ACHAT']]);
const codes = (l: Ledger) => readAlerts(l, { today: LU }, ['missingFlow', 'flowAdjustment']).map((a) => a.code);

describe('#836', () => {
  it('[niveau 4] A.1 : un seul message pour le paiement en retard, et les gestes sur l’occurrence restent', () => {
    const l = cantine();
    expect(codes(l)).toEqual(['flowAdjustment']);
    expect(readSituation(l, budgetPeriodContaining(LU, 1), LU).missing).toEqual([]);
    expect(missingFlowAlerts(l, LU, '2026-01-01').map((m) => m.expectedDate)).toEqual(['2026-01-05']);
  });

  it('[niveau 4] A.2 : reprendre cette fois seulement rapproche, marque ponctuelle, garde le flux ; plus aucun message', () => {
    const l = cantine();
    const r = answerAdjustment(l, LU, 'flowAdjustment:f', 'once');
    const w = r.write as { operations: Operation[]; flows: unknown[] };
    expect(w.flows).toEqual([]);
    expect(w.operations).toMatchObject([{ id: 'o0', plannedFlowId: 'f', plannedDate: '2026-01-05', oneOff: true }]);
    const apres = { ...l, operations: w.operations };
    expect(codes(apres)).toEqual([]);
  });

  it('[niveau 4] A.2 : après la correction de la date, plus aucun message', () => {
    const l = cantine();
    const w = acceptAdjustment(l, LU, { kind: 'flowAdjustment', flowId: 'f' }) as { operations: Operation[]; flows: Ledger['plannedFlows'] };
    const flows = [...l.plannedFlows.map((f) => w.flows.find((x) => x.id === f.id) ?? f), ...w.flows.filter((x) => !l.plannedFlows.some((f) => f.id === x.id))];
    expect(codes({ ...l, operations: w.operations, plannedFlows: flows })).toEqual([]);
  });

  it('[niveau 4] A.3 : deux opérations possibles, ou un flux à arrêter : « non reçu » se dit', () => {
    expect(codes(base({}, [['2026-01-15', -60, 'PRLV CANTINE'], ['2026-01-20', -60, 'PRLV CANTINE BIS']]))).toContain('missingFlow');
    expect(codes(base({}, [['2026-01-20', -12, 'ACHAT']])).sort()).toEqual(['flowAdjustment', 'missingFlow']);
  });

  it('[niveau 4] B.4 à B.6, 7 : la proposition dit le manque, le Bilan la montre à confirmer ; confirmée, plus rien', () => {
    const l = garage();
    const [p] = readAlerts(l, { today: LU }, ['matchProposal']) as MatchProposalAlert[];
    expect(p!.message).toContain('Si cette opération n’est pas la bonne, « Location du garage » du 10 janv. 2026 n’est pas reçu : sa fenêtre s’est close le 15 janv. 2026.');
    const s = readSituation(l, budgetPeriodContaining(LU, 1), LU);
    expect(s.missing).toEqual([]);
    expect(s.toConfirm).toMatchObject([{ flowId: 'f', expectedDate: '2026-01-10', proposals: [{ operationId: 'o0', operationLabel: 'VIREMENT AMIE PARTAGE DE FRAIS' }] }]);
    expect(flowOccurrences(l, l.plannedFlows[0]!, '2026-01-01', LU, LU)[0]!.status).toBe('aConfirmer');
    const confirme = applyPatchToLedger(l, applyMatch(l, s.toConfirm[0]!.proposals[0]!));
    expect(readSituation(confirme, budgetPeriodContaining(LU, 1), LU).toConfirm).toEqual([]);
  });

  it('[niveau 4] 8 : rien avant l’ouverture du compte', () => {
    const l = garage();
    l.accounts[0]!.openingDate = '2026-01-11';
    expect(readSituation(l, budgetPeriodContaining(LU, 1), LU).toConfirm).toEqual([]);
    expect((readAlerts(l, { today: LU }, ['matchProposal']) as MatchProposalAlert[])[0]!.message).not.toContain('n’est pas reçu');
  });
});
