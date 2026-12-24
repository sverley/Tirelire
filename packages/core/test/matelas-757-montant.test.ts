/** Tests du codeur de #757 : le montant proposé, 5 % des seules charges que le matelas couvrira — une hypothèse, sans réponse du porteur (D98). Foyer inventé (D84). */
import { describe, expect, it } from 'vitest';
import { emptyLedger, proposedBufferAmount, readBufferProposal } from '../src/index.js';

const JOUR = '2026-04-10';
const M = (interval: number, anchorDate: string) => ({ interval, unit: 'month' as const, anchorDate });

/** L'eau, 600 € par an, dans « Charges » ; la taxe, 300 €, dans « Impôt » ; l'assurance, 480 €, et l'énergie, 1 440 €, en charges fixes. */
function foyer() {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'p', name: 'Compte', kind: 'principal', openingBalance: 300000, openingDate: '2026-01-01' });
  for (const [id, name, amount] of [['ch', 'Charges', 60000], ['im', 'Impôt', 30000]] as const) {
    l.tirelires.push({ id, name, placement: [], openingBalances: [], openingDate: '2026-01-01' });
    l.needs.push({ id: `n-${id}`, tirelireId: id, kind: 'dueDate', amount, periodicity: M(12, '2026-09-10'), priority: 10 });
  }
  for (const [id, amount] of [['ass', -4000], ['ene', -12000]] as const) l.plannedFlows.push({ id, name: id, kind: 'fixedCharge', amount, accountId: 'p', periodicity: M(1, '2026-01-08'), dateWindowDays: 5 });
  return l;
}

describe('[niveau 4] #757 · 5 — le montant proposé ne compte que ce que le matelas couvrira', () => {
  it('la taxe d’une autre tirelire reste au total listé, et ne compte pas : 5 % de 2 520 €, et non de 2 820 €', () => {
    expect(readBufferProposal(foyer(), JOUR)).toMatchObject({ annualTotal: 282000, coveredTotal: 252000, amount: 13000, tirelireId: 'ch' });
  });

  it('il suit la tirelire choisie et les charges retenues ; au moins 10 €, et 0 quand rien n’est couvert', () => {
    const { charges } = readBufferProposal(foyer(), JOUR)!;
    expect(proposedBufferAmount(charges, 'im')).toEqual({ coveredTotal: 222000, amount: 11000 });
    expect(proposedBufferAmount(charges, 'ch', ['ass'])).toEqual({ coveredTotal: 108000, amount: 5000 });
    expect(proposedBufferAmount(charges, undefined)).toEqual({ coveredTotal: 192000, amount: 10000 });
    expect(proposedBufferAmount([{ ...charges[0]!, annualTotal: 5000 }], 'ch').amount).toBe(1000);
    expect(proposedBufferAmount(charges, undefined, [])).toEqual({ coveredTotal: 0, amount: 0 });
  });
});
