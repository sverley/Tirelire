import { describe, expect, it } from 'vitest';
import { EditError, acceptAdjustment, emptyLedger, euros, exampleLedger, formatCents, readAlerts, type Ledger } from '../src/index.js';

const bloque = (direction: 'toThird' | 'fromThird', surTiers: number) => {
  const l = exampleLedger();
  Object.assign(l.accounts.find((a) => a.id === 'acc-marie')!, { settlementDirection: direction, settlementThreshold: 0 });
  // L'exemple porte -20 € (Marie doit) ; une opération sur son compte déplace ce solde.
  l.operations.push({ id: 'op-595', accountId: 'acc-marie', date: '2026-09-01', amount: surTiers, label: 'Essai', normalizedLabel: 'essai', origin: 'manual', state: 'untreated' });
  return readAlerts(l, { today: '2026-09-06' }, ['settlementBlocked']);
};

describe('#595 · le règlement bloqué en euros', () => {
  it('le principal doit au tiers [niveau 4]', () => {
    const [a] = bloque('fromThird', euros(-145.5));
    expect(a!.amount).toBe(12550);
    expect(a!.message).toBe(`Le compte principal doit ${formatCents(12550)} à « Compte de Marie » : ce règlement est bloqué par le sens autorisé.`);
  });

  it('le tiers doit au principal [niveau 4]', () => {
    const [a] = bloque('toThird', euros(105.5));
    expect(a!.amount).toBe(-12550);
    expect(a!.message).toBe(`« Compte de Marie » doit ${formatCents(12550)} au compte principal : ce règlement est bloqué par le sens autorisé.`);
  });

  it('une cible qui ne dépasse pas celle en vigueur est refusée en euros [niveau 4]', () => {
    const l: Ledger = emptyLedger({ periodStartDay: 1 });
    l.accounts.push({ id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: euros(10000), openingDate: '2025-12-31' });
    l.tirelires.push({ id: 'prec', name: 'Précaution', placement: [], openingBalances: [{ accountId: 'acc-principal', amount: euros(1500) }], openingDate: '2026-01-01' });
    l.needs.push({ id: 'need-prec', tirelireId: 'prec', kind: 'goal', amount: euros(1200), monthlyAmount: euros(50), priority: 30 });
    const refus = () => acceptAdjustment(l, '2026-03-10', { kind: 'goalReached', needId: 'need-prec' }, { gesture: 'raiseTarget', target: euros(1200) });
    expect(refus).toThrow(EditError);
    expect(refus).toThrow(/^La nouvelle cible doit dépasser la cible en vigueur, 1\s200,00\s€ : rien n’a été écrit\.$/);
  });
});
