import { describe, expect, it } from 'vitest';
import { emptyLedger, orderAllocation, relireReleve, type Account, type ImportProfile, type Ledger } from '../src/index.js';

const compte = (id: string, name: string, extra: Partial<Account> = {}) => ({ id, name, ...extra }) as Account;

function proposer(accounts: Account[], valeur: string) {
  const ledger: Ledger = { ...emptyLedger(), accounts };
  const profile = { columns: { date: 'Date', label: 'Libellé', amount: 'Montant', account: 'Nom du compte' }, headerRow: 0, dateFormat: 'DMY', accountMap: {} } as unknown as ImportProfile;
  const r = relireReleve(ledger, [['Date', 'Libellé', 'Montant', 'Nom du compte'], ['01/09/2026', 'X', '-1,00', valeur]], profile);
  return { compte: r.profile.accountMap[valeur], memoriser: r.remember[valeur] };
}

describe('[niveau 4] #837', () => {
  it('le seul compte de ce nom, sans majuscules ni accents, sans case cochée (points 4 et 7)', () => {
    expect(proposer([compte('a', 'Compte épargne')], 'COMPTE EPARGNE')).toEqual({ compte: 'a', memoriser: false });
  });
  it('deux comptes de ce nom, ou aucun : ignorer ; un numéro l’emporte (point 5)', () => {
    expect(proposer([compte('a', 'Joint'), compte('b', 'joint')], 'Joint').compte).toBe('');
    expect(proposer([compte('a', 'Joint')], 'Autre')).toEqual({ compte: '', memoriser: true });
    expect(proposer([compte('a', '12345678'), compte('b', 'B', { accountNumber: '12345678' })], '12345678')).toEqual({ compte: 'b', memoriser: true });
  });
  it('la tirelire d’un ordre sans parts se lit ; sans tirelire, rien (points 1 et 3)', () => {
    const ordre = { kind: 'transfer', amount: 5000 } as const;
    expect(orderAllocation({ ...ordre, action: { tirelireId: 'v' } }, [])).toEqual([{ tirelireId: 'v', share: { kind: 'variable' } }]);
    expect(orderAllocation({ ...ordre, action: { categoryId: 'c' } }, [])).toBeUndefined();
    expect(orderAllocation(ordre, [])).toBeUndefined();
  });
});
