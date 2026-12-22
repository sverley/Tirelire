/**
 * Harnais d'audit de #502 — une opération datée du jour d'ouverture d'un compte et d'une tirelire
 * compte dans les deux soldes, et le non affecté n'en bouge pas (I2, D19 ; points 1 et 5 du
 * « Fait quand »). Niveau 1 : le livre de compte tiendrait mal. Le registre cite ce fichier en entier ;
 * les points 2 et 3, au niveau 2, sont dans `jour-ouverture.test.ts`. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { accountBalance, emptyLedger, euros, indexLedger, tirelireBalance, unallocated, type Ledger } from '../src/index.js';

const LECTURE = '2026-01-10';

/** Compte à 10 000 € et tirelire à 100 € (200 € par période), ouverts le 31/12/2025 ; dépense de 50 € du même jour, ventilée. */
function cas(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'cc', name: 'Compte courant', kind: 'principal', openingBalance: euros(10000), openingDate: '2025-12-31' });
  l.tirelires.push({ id: 'tir', name: 'Courses', placement: [{ accountId: 'cc', share: { kind: 'variable' } }], openingBalances: [{ accountId: 'cc', amount: euros(100) }], openingDate: '2025-12-31' });
  l.needs.push({ id: 'n', tirelireId: 'tir', kind: 'recurring', amount: euros(200), periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, priority: 10 });
  l.operations.push({ id: 'courses', accountId: 'cc', date: '2025-12-31', amount: -euros(50), origin: 'manual', label: 'courses', normalizedLabel: 'COURSES', state: 'locked' });
  l.subOperations.push({ id: 'courses-v', operationId: 'courses', tirelireId: 'tir', share: { kind: 'variable' } });
  return l;
}

describe('[niveau 1] harnais du registre · I2 · jour d’ouverture (#502)', () => {
  it('une opération du jour d’ouverture compte dans le compte et dans la tirelire, le non affecté n’en bouge pas', () => {
    const l = cas();
    const idx = indexLedger(l);
    const a = l.accounts[0]!;
    expect(accountBalance(a, l, LECTURE)).toBe(euros(9950));
    expect(tirelireBalance(l.tirelires[0]!, idx, LECTURE)).toBe(euros(250));
    expect(unallocated(a, l, idx, LECTURE)).toBe(euros(9700));
  });

  it.fails('témoin rouge · un jour d’ouverture dont les opérations ne comptent pas', () => {
    const l = cas();
    // Version cassée : le solde initial se lit à la fin du jour d'ouverture, l'opération de ce jour est perdue.
    const a = l.accounts[0]!;
    const comptées = l.operations.filter((o) => o.accountId === a.id && o.date > a.openingDate!);
    expect(a.openingBalance! + comptées.reduce((s, o) => s + o.amount, 0)).toBe(euros(9950));
  });
});
