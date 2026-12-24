/**
 * #578 · points 1 et 5 · reconnaître la même opération venue de deux sources n'efface pas ce que leurs relevés
 * couvrent (D12, #600). Le compte reste connu jusqu'à la dernière ligne importée, que la paire soit
 * proposée, acceptée, ou acceptée d'un côté verrouillé. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { acceptSamePair, applyPatchToLedger, emptyLedger, euros, knownUntil, missingFlows, sameOperationPairs, type Ledger, type Operation } from '../src/index.js';

function foyer(verrou?: 'tot' | 'tard'): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'p', name: 'Courant', kind: 'principal', openingBalance: 0, openingDate: '2026-01-01' });
  l.plannedFlows.push({ id: 'f', name: 'Crédit', kind: 'fixedCharge', amount: euros(-400), accountId: 'p', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-12-05' }, dateWindowDays: 3, labelPattern: 'CREDIT' });
  const op = (id: string, date: string): Operation => ({ id, accountId: 'p', origin: 'imported', date, label: id === 'tot' ? 'CARTE LIBRAIRIE' : 'Carte Librairie', normalizedLabel: 'LIBRAIRIE', amount: euros(-12), state: id === verrou ? 'locked' : 'untreated' });
  l.operations.push(op('tot', '2026-12-08'), op('tard', '2026-12-09'));
  return l;
}

describe('[niveau 4] #578 · ce que les relevés couvrent', () => {
  for (const verrou of [undefined, 'tot', 'tard'] as const)
    it(`une paire proposée, puis acceptée, garde la dernière date${verrou ? ` — « ${verrou} » verrouillée` : ''}`, () => {
      const l = foyer(verrou);
      expect(sameOperationPairs(l)).toMatchObject([{ firstId: 'tard', secondId: 'tot' }]);
      const r = acceptSamePair(l, 'tot', 'tard');
      if (!r.ok) throw new Error(r.message);
      for (const x of [l, applyPatchToLedger(l, r.patch)]) {
        expect(knownUntil(x, 'p', '2026-12-20')).toBe('2026-12-09');
        // La fenêtre du 5 se ferme le 8, avant la dernière ligne connue : le prélèvement n'est pas arrivé.
        expect(missingFlows(x, '2026-12-01', '2026-12-20')).toHaveLength(1);
      }
    });
});
