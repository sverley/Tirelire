/** #748, point 3 : corriger à la main le montant d'une échéance refusée fait tomber son refus (D96). Foyer inventé (D84). */
import { describe, expect, it } from 'vitest';
import { answerAdjustment, emptyLedger, euros, proposalKey, readRealProposals, type Ledger, type Operation } from '../src/index.js';

const mensuel = { interval: 1, unit: 'month' as const, anchorDate: '2026-01-15' };
const payer = (l: Ledger, mois: string, montant: number, extra: Partial<Operation> = {}) => {
  const id = `op-${mois}`;
  l.operations.push({ id, accountId: 'p', origin: 'imported', date: `${mois}-15`, label: 'Abo', normalizedLabel: 'ABO', amount: euros(-montant), state: 'locked', plannedFlowId: 'f', plannedDate: `${mois}-15`, ...extra });
  l.subOperations.push({ id: `s-${id}`, operationId: id, share: { kind: 'variable' }, tirelireId: 'Abo' });
};
/** 100 € par mois ; payée 100 € en mai, 130 € en juin, refusée le 10 juillet. */
function refusee(): Ledger {
  const l = emptyLedger({ periodStartDay: 1, orderRounding: euros(10), transferThreshold: euros(20) });
  l.accounts.push({ id: 'p', name: 'Courant', kind: 'principal', openingBalance: euros(20000), openingDate: '2025-01-01' });
  l.tirelires.push({ id: 'Abo', name: 'Abo', placement: [], openingBalances: [{ accountId: 'p', amount: euros(500) }], openingDate: '2026-01-01' });
  l.needs.push({ id: 'n', tirelireId: 'Abo', kind: 'dueDate', amount: euros(100), periodicity: mensuel, priority: 10 });
  l.plannedFlows.push({ id: 'f', name: 'Abo', kind: 'dueDate', amount: euros(-100), accountId: 'p', periodicity: mensuel, dateWindowDays: 5, action: { tirelireId: 'Abo' } });
  payer(l, '2026-05', 100);
  payer(l, '2026-06', 130);
  const w = answerAdjustment(l, '2026-07-10', proposalKey(lire(l, '2026-07-10')!.subject), 'refuse').write!;
  if (!('answer' in w)) throw new Error('un refus enregistre une réponse');
  l.adjustmentAnswers.push(w.answer);
  return l;
}
const lire = (l: Ledger, today: string) => readRealProposals(l, today, ['dueDateAdjustment'])[0];
const corriger = (l: Ledger, montant: number) => {
  l.needs[0]!.amount = euros(montant);
  l.plannedFlows[0]!.amount = euros(-montant);
};

describe('[niveau 4] #748 · point 3. une échéance refusée, puis corrigée à la main', () => {
  it.each([[130, 160], [150, 180]])('corrigée à %d €, puis payée %d € : elle attend de nouveau une réponse', (corrige, paye) => {
    const l = refusee();
    corriger(l, corrige);
    if (corrige === 130) expect(lire(l, '2026-07-12')).toBeUndefined();
    payer(l, '2026-07', paye);
    expect(lire(l, '2026-07-28')).toBeDefined();
    expect(lire(l, '2026-07-28')!.answer).toBeUndefined();
  });
  it('seulement marquée ponctuelle, elle ne prouve rien, ni celle de mai payée au montant déclaré', () => {
    const l = refusee();
    l.operations.find((o) => o.id === 'op-2026-06')!.oneOff = true;
    expect(lire(l, '2026-07-12')).toBeUndefined();
    payer(l, '2026-07', 130);
    expect(lire(l, '2026-07-28')!.answer?.response).toBe('refused');
  });
  it('sans correction, le refus tient', () => {
    const l = refusee();
    payer(l, '2026-07', 130);
    expect(lire(l, '2026-07-28')!.answer?.response).toBe('refused');
  });
});
