// @vitest-environment jsdom
/**
 * Tests du codeur de #585, point 6 : le Plan dit la part mise en réserve ou payée par une tirelire.
 * Sans navigateur, l'application montée sous jsdom (`ecran.ts`). Montants inventés (D84, D89).
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros } from '@tirelire/core';
import { allerA, app, fixerLeJour, ouvrirLApplication, rendu, t, tous } from './ecran';

const CC = 'acc-principal';

describe('[niveau 4] #585 · 6. le Plan le montre', () => {
  it('lignes et totaux : part directe, part en réserve et tirelire', async () => {
    fixerLeJour('2026-06-01');
    const l = emptyLedger({ periodStartDay: 1 });
    l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: 0, openingDate: '2026-01-01' });
    for (const [id, name] of [['prime', 'Prime'], ['credit', 'Crédit']] as const) l.tirelires.push({ id, name, placement: [], openingBalances: [], openingDate: '2026-01-01' });
    const periodicity = { interval: 1, unit: 'month' as const, anchorDate: '2026-01-15' };
    l.plannedFlows.push(
      { id: 'p', name: 'Treizième', kind: 'income', amount: euros(2400), accountId: CC, periodicity, dateWindowDays: 5, action: { allocation: [{ tirelireId: 'prime', share: { kind: 'fixed', amount: euros(1500) } }] } },
      { id: 'c', name: 'Emprunt', kind: 'fixedCharge', amount: euros(-800), accountId: CC, periodicity, dateWindowDays: 5, action: { tirelireId: 'credit' } },
    );
    await ouvrirLApplication();
    await app.replaceWith(l);
    await rendu();
    await allerA('Plan');
    const carte = (titre: string) => t(tous<HTMLElement>('h2').find((h) => t(h) === titre)!.nextElementSibling);
    const revenus = carte('Revenus de la période');
    expect(revenus).toContain('Mis en réserve : 1 500,00 € « Prime »');
    expect(revenus).toContain('900,00 €');
    expect(revenus).toContain('Total900,00 €');
    const charges = carte('Charges fixes de la période');
    expect(charges).toContain('Payé par tirelire : 800,00 € « Crédit »');
    expect(charges).toContain('Total0,00 €');
  });
});
