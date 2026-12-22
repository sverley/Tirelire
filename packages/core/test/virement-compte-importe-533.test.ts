/**
 * #533, hypothèse tranchée (21/12) : le solde d'un compte dont le relevé est importé ne bouge que par
 * ses propres lignes ; l'opposé d'un virement sans ligne d'en face (D88) ne compte que sur un compte
 * dont le relevé n'est pas importé. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { accountBalance, computeForecast, emptyLedger, euros, type Ledger, type Operation } from '../src/index.js';

const A = 'a';
const B = 'b';

/** A importé, avec un virement de 100 € désigné vers B le 10/01 ; B importé si `bImporte`. */
function foyer(bImporte: boolean, creditsB: string[] = []): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: A, name: 'Compte A', kind: 'principal', openingBalance: euros(1000), openingDate: '2026-01-01' });
  l.accounts.push({ id: B, name: 'Compte B', kind: 'principal', openingBalance: 0, openingDate: '2026-01-01' });
  const op = (id: string, accountId: string, date: string, amount: number, extra: Partial<Operation> = {}): Operation => ({
    id, accountId, date, amount: euros(amount), origin: 'imported', label: id, normalizedLabel: id.toUpperCase(), state: 'locked', ...extra,
  });
  l.operations.push(op('vir', A, '2026-01-10', -100, { transferAccountId: B }));
  if (bImporte) l.operations.push(op('frais', B, '2026-01-02', -5));
  creditsB.forEach((d, i) => l.operations.push(op(`credit${i}`, B, d, 100)));
  return l;
}

const solde = (l: Ledger, id: string, date = '2026-01-31') => accountBalance(l.accounts.find((a) => a.id === id)!, l, date);

describe('[niveau 4] #533 · le virement sans ligne d’en face ne compte que sur un compte non importé', () => {
  it('l’exemple de l’auditeur : B importé avec le crédit trois jours plus tard, non relié — B vaut ce que dit la banque', () => {
    const l = foyer(true, ['2026-01-13']);
    expect(solde(l, B)).toBe(euros(95));
    expect(solde(l, A)).toBe(euros(900));
  });

  it('deux crédits candidats sur B importé : chacun compte une fois, le virement d’en face aucune', () => {
    expect(solde(foyer(true, ['2026-01-11', '2026-01-12']), B)).toBe(euros(195));
  });

  it('B importé dont la ligne n’est pas encore arrivée : son solde reste celui de ses lignes', () => {
    expect(solde(foyer(true), B)).toBe(euros(-5));
  });

  it('B non importé : il compte l’opposé du virement, à sa date, au solde et au prévu', () => {
    const l = foyer(false);
    expect([solde(l, B, '2026-01-09'), solde(l, B, '2026-01-10')]).toEqual([0, euros(100)]);
    const f = computeForecast(l, { start: '2026-01-01', end: '2026-01-31', key: 'p', label: 'janvier' }, '2026-01-01');
    expect(f.accounts.find((a) => a.id === B)!.movements.map((m) => m.amount)).toEqual([euros(100)]);
  });

  it('B importé : le prévu ne lui donne pas le mouvement du virement d’en face', () => {
    const l = foyer(true);
    const f = computeForecast(l, { start: '2026-01-01', end: '2026-01-31', key: 'p', label: 'janvier' }, '2026-01-01');
    expect(f.accounts.find((a) => a.id === B)!.movements.map((m) => m.amount)).toEqual([-euros(5)]);
  });
});
