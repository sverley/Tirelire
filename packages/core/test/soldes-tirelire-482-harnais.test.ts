/**
 * Harnais d'audit de #482 — « Une tirelire a le même solde par ses composantes et par sa
 * chronologie, placement vide compris ; la libération rend chaque composante là où elle est » (I2,
 * D19, D29, D38). Données inventées (D84) : périodes mensuelles qui commencent le 1er, un compte
 * principal à 10 000 € et un livret à 1 000 €, une tirelire ouverte le 01/01/2026 avec un seul besoin
 * récurrent de 200 € par mois.
 *
 * Composé après le codage (auditeur.md, étape 2). Sont repris du codeur (`soldes-tirelire-482.test.ts`,
 * où ils ne restent plus) les cas des points 2 et 3 du « Fait quand » ; est de moi le balayage du point 1,
 * qui compare les deux lectures pour chaque report, avec et sans placement, avant et après une libération,
 * avec et sans écriture, et pour chaque jour de quatre mois. Le solde par la chronologie y est lu comme
 * le dit l'issue : le solde de début de période, plus la dotation, plus l'effet des écritures du début de
 * la période au jour. Les cas du règlement (point 4) et les arrondis de la libération sont dans
 * `soldes-tirelire-482-cas.test.ts`.
 *
 * Niveau 1 (D83) : I2 — « le solde d'une tirelire est la somme de ses composantes, au centime près » — ne
 * serait plus tenu.
 */
import { describe, expect, it } from 'vitest';
import {
  emptyLedger, euros, indexLedger, periodSnapshot, tirelireBalance, tirelireComponents, unallocated,
  type Ledger, type Need, type Operation, type Rollover, type Tirelire,
} from '../src/index.js';

const P = 'acc-principal';
const L = 'acc-livret';

function base(rollover: Rollover, openingBalance: number, placement: Tirelire['placement']): Ledger {
  const l = emptyLedger();
  l.accounts.push(
    { id: P, name: 'Principal', kind: 'principal', openingBalance: euros(10000), openingDate: '2025-12-31' },
    { id: L, name: 'Livret', kind: 'savings', openingBalance: euros(1000), openingDate: '2025-12-31' } as never,
  );
  l.tirelires.push({ id: 't', name: 'T', placement, openingBalances: openingBalance ? [{ accountId: placement[0]?.accountId ?? P, amount: openingBalance }] : [], openingDate: '2026-01-01', rollover: [rollover] });
  const need: Need = { id: 'n', tirelireId: 't', kind: 'recurring', amount: euros(200), periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, priority: 20 };
  l.needs.push(need);
  return l;
}

function depense(l: Ledger, amount: number, date: string, id = 'o1'): void {
  const o: Operation = { id, accountId: P, origin: 'manual', date, label: 'Dépense', normalizedLabel: 'depense', amount: -amount, state: 'untreated' } as Operation;
  l.operations.push(o);
  l.subOperations.push({ id: `s-${id}`, operationId: id, tirelireId: 't', share: { kind: 'variable' } } as never);
}

/** Solde par la chronologie : solde de début de période, dotation, écritures de la période jusqu'au jour. */
function parChronologie(l: Ledger, day: string): number {
  const idx = indexLedger(l);
  const t = idx.tireliresById.get('t')!;
  const snap = periodSnapshot(t, idx, day)!;
  const entries = (idx.entriesByTirelire.get('t') ?? []).filter((x) => x.date >= snap.period.start && x.date <= day).reduce((s, x) => s + x.effect, 0);
  return snap.balanceBefore + snap.dotation + entries;
}

function lit(l: Ledger, day: string) {
  const idx = indexLedger(l);
  const t = idx.tireliresById.get('t')!;
  return { idx, comps: tirelireComponents(t, idx, day), solde: tirelireBalance(t, idx, day) };
}

function somme(c: Map<string, number>): number {
  return [...c.values()].reduce((s, v) => s + v, 0);
}

describe('[niveau 1] #482 · I2 : une tirelire a le même solde par ses composantes et par sa chronologie', () => {
  const reports: Array<[string, Rollover]> = [
    ['unlimited', { mode: 'unlimited' }], ['none', { mode: 'none' }], ['capped à 1 mois', { mode: 'capped', months: 1 }],
  ];
  const placements: Array<[string, Tirelire['placement']]> = [
    ['placement vide', []], ['placement sur le livret', [{ accountId: L, share: { kind: 'variable' } }]],
  ];

  for (const [rn, rollover] of reports) for (const [pn, placement] of placements) for (const ecriture of [false, true]) {
    it(`report ${rn}, ${pn}, ${ecriture ? 'avec' : 'sans'} écriture : les deux lectures s'accordent chaque jour, au centime`, () => {
      const l = base(rollover, euros(600), placement);
      if (ecriture) depense(l, euros(250), '2026-01-10');
      const days: string[] = [];
      for (let d = new Date('2026-01-01T00:00:00Z'); d < new Date('2026-05-01T00:00:00Z'); d = new Date(d.getTime() + 86400000)) days.push(d.toISOString().slice(0, 10));
      for (const day of days) {
        const r = lit(l, day);
        expect(somme(r.comps), `${day} : somme des composantes`).toBe(r.solde);
        expect(parChronologie(l, day), `${day} : chronologie`).toBe(r.solde);
      }
    });
  }

  it('placement vide, report unlimited : 300 € le 15/01 et 700 € le 10/03, tout sur le compte principal, non affecté 9 700 €', () => {
    const l = base({ mode: 'unlimited' }, euros(100), []);
    const r = lit(l, '2026-01-15');
    expect([r.solde, parChronologie(l, '2026-01-15'), r.comps.get(P)]).toEqual([euros(300), euros(300), euros(300)]);
    expect(unallocated(l.accounts[0]!, l, r.idx, '2026-01-15')).toBe(euros(9700));
    expect([lit(l, '2026-03-10').solde, parChronologie(l, '2026-03-10')]).toEqual([euros(700), euros(700)]);
  });

  it('placement vide, report none : la libération de janvier rend 300 €, 200 € le 01/02 et le 10/03, non affecté 9 800 €', () => {
    const l = base({ mode: 'none' }, euros(100), []);
    for (const day of ['2026-02-01', '2026-03-10']) {
      expect([lit(l, day).solde, parChronologie(l, day)]).toEqual([euros(200), euros(200)]);
    }
    const r = lit(l, '2026-02-01');
    expect(r.comps.get(P)).toBe(euros(200));
    expect(unallocated(l.accounts[0]!, l, r.idx, '2026-02-01')).toBe(euros(9800));
  });

  it('libération entière : chaque composante est rendue là où elle est, le livret n\u2019en garde aucune, son non affecté revient à 1 000 €', () => {
    const l = base({ mode: 'none' }, euros(100), [{ accountId: L, share: { kind: 'variable' } }]);
    depense(l, euros(250), '2026-01-10');
    const avant = lit(l, '2026-01-31');
    expect([avant.comps.get(L), avant.comps.get(P)]).toEqual([euros(100), -euros(50)]);
    const r = lit(l, '2026-02-01');
    expect(r.comps.get(L)).toBeUndefined();
    expect([r.comps.get(P), r.solde, parChronologie(l, '2026-02-01')]).toEqual([euros(200), euros(200), euros(200)]);
    expect(unallocated(l.accounts[1]!, l, r.idx, '2026-02-01')).toBe(euros(1000));
  });

  it('libération partielle, report capped à 1 mois : 450 € rendus par le livret et 150 € par le principal', () => {
    const l = base({ mode: 'capped', months: 1 }, euros(600), [{ accountId: L, share: { kind: 'variable' } }]);
    const avant = lit(l, '2026-01-31');
    expect([avant.comps.get(L), avant.comps.get(P)]).toEqual([euros(600), euros(200)]);
    const r = lit(l, '2026-02-01');
    expect([r.comps.get(L), r.comps.get(P), r.solde, parChronologie(l, '2026-02-01')]).toEqual([euros(150), euros(250), euros(400), euros(400)]);
    expect(unallocated(l.accounts[1]!, l, r.idx, '2026-02-01')).toBe(euros(850));
    expect(unallocated(l.accounts[0]!, l, r.idx, '2026-02-01')).toBe(euros(9750));
  });
});
