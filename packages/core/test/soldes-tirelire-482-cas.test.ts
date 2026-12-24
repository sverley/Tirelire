/**
 * Harnais d'audit de #482 — les cas de D29 (répartition d'une libération partielle) et de D04 (solde à
 * régler) que le harnais du registre, `soldes-tirelire-482-harnais.test.ts`, ne porte pas. Hors registre.
 * Données inventées (D84).
 *
 * Niveau 2 (D83) : une règle de décision, nominale ou limite, donnerait un résultat faux, l'usage restant
 * possible.
 */
import { describe, expect, it } from 'vitest';
import {
  emptyLedger, euros, indexLedger, periodSnapshot, settlementBalance, tirelireComponents,
  type Ledger, type Operation, type Rollover, type Tirelire,
} from '../src/index.js';

const P = 'acc-principal';
const L = 'acc-livret';
const J = 'acc-joint';

function base(rollover: Rollover, openingBalance: number, placement: Tirelire['placement']): Ledger {
  const l = emptyLedger();
  l.accounts.push(
    { id: P, name: 'Principal', kind: 'principal', openingBalance: euros(10000), openingDate: '2025-12-31' },
    { id: L, name: 'Livret', kind: 'savings', openingBalance: euros(1000), openingDate: '2025-12-31' } as never,
    { id: J, name: 'Joint', kind: 'savings', openingBalance: 0, openingDate: '2025-12-31', tracksSettlement: true } as never,
  );
  l.tirelires.push({ id: 't', name: 'T', placement, openingBalances: openingBalance ? [{ accountId: placement[0]?.accountId ?? P, amount: openingBalance }] : [], openingDate: '2026-01-01', rollover: [rollover] });
  l.needs.push({ id: 'n', tirelireId: 't', kind: 'recurring', amount: euros(200), periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, priority: 20 } as never);
  return l;
}

function op(l: Ledger, id: string, accountId: string, amount: number, date: string, extra: Partial<Operation> = {}): void {
  l.operations.push({ id, accountId, origin: 'manual', date, label: id, normalizedLabel: id, amount, state: 'untreated', ...extra } as Operation);
  l.subOperations.push({ id: `s-${id}`, operationId: id, tirelireId: 't', share: { kind: 'variable' } } as never);
}

const SUR_LIVRET: Tirelire['placement'] = [{ accountId: L, share: { kind: 'variable' } }];

describe('[niveau 2] #482 · D29 : la répartition d\u2019une libération partielle', () => {
  it('le reste d\u2019arrondi va à la plus grande composante positive, la somme des parts fait le montant libéré', () => {
    const l = base({ mode: 'capped', months: 1 }, 100000, SUR_LIVRET);
    const idx = indexLedger(l);
    const s = periodSnapshot(idx.tireliresById.get('t')!, idx, '2026-01-15')!;
    expect(s.release).toBe(100000);
    expect([s.releaseParts.get(L), s.releaseParts.get(P)]).toEqual([83334, 16666]);
  });

  it('une composante négative ne reçoit aucune part d\u2019une libération partielle, et reste', () => {
    const l = base({ mode: 'capped', months: 1 }, euros(600), SUR_LIVRET);
    op(l, 'dep', P, -euros(250), '2026-01-10');
    const idx = indexLedger(l);
    const t = idx.tireliresById.get('t')!;
    const s = periodSnapshot(t, idx, '2026-01-15')!;
    expect([s.release, s.releaseParts.get(L), s.releaseParts.get(P)]).toEqual([euros(350), euros(350), undefined]);
    const c = tirelireComponents(t, idx, '2026-02-01');
    expect([c.get(L), c.get(P)]).toEqual([euros(250), euros(150)]);
  });
});

describe('[niveau 2] #482 · D04 : le règlement ne choisit pas de compte d\u2019office', () => {
  const placement: Tirelire['placement'] = [{ accountId: L, share: { kind: 'fixed', amount: euros(50) } }, { accountId: J, share: { kind: 'variable' } }];

  it('une dépense de 80 € saisie sur le compte joint et ventilée sur la tirelire ne change pas le solde à régler', () => {
    const l = base({ mode: 'unlimited' }, 0, placement);
    op(l, 'dep', J, -euros(80), '2026-01-10');
    expect(settlementBalance(l.accounts[2]!, l, indexLedger(l), '2026-01-31')).toBe(0);
  });

  it('un virement de 200 € du compte principal vers le compte joint, ventilé sur la tirelire, ne change pas le solde à régler', () => {
    const l = base({ mode: 'unlimited' }, 0, placement);
    op(l, 'vir', P, -euros(200), '2026-01-10', { transferAccountId: J });
    expect(settlementBalance(l.accounts[2]!, l, indexLedger(l), '2026-01-31')).toBe(0);
  });

  it('sans placement, ou si le placement ne comprend pas le compte joint, la règle d\u2019avant : 80 € dus au compte joint', () => {
    for (const p of [[], SUR_LIVRET]) {
      const l = base({ mode: 'unlimited' }, 0, p);
      op(l, 'dep', J, -euros(80), '2026-01-10');
      expect(settlementBalance(l.accounts[2]!, l, indexLedger(l), '2026-01-31')).toBe(euros(80));
    }
  });
});
