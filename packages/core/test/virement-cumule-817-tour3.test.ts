/**
 * Tests du codeur, tour 3 de #817 : des ordres tirés au hasard. Le reste est passé dans le harnais. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { acceptTransferSplit, readAlerts, transferSplits, type AllocationLine, type Ledger, type PlannedFlow } from '../src/index.js';
import { livre, op, ordre } from './virement-cumule-817.js';

const aout = op('aout', '2026-08-03', -25000);
const temoin = op('temoin', '2026-09-28', -1000, 'acc-principal', 'CARTE BOULANGERIE');
const oct = (amount: number) => op('oct', '2026-10-03', amount);
const inconnu = (l: Ledger): Ledger => ({ ...l, accounts: l.accounts.map(({ openingBalance, openingDate, ...a }) => (a.id === 'livret' ? a : { ...a, openingBalance, openingDate })) }) as Ledger;
const clos = (l: Ledger): Ledger => ({ ...l, accounts: l.accounts.map((a) => (a.id === 'livret' ? { ...a, activeTo: '2026-10-31' } : a)) });

describe('[niveau 4] #817 · tour 3', () => {
  // Délai (#946) : 300 tirages, chacun rejouant l’import, les alertes et les parts ; près de 4 s au
  // codage, et plus de 5 s dans la suite entière à l’audit du 27/12. 60 s couvrent une machine quatre fois plus lente.
  it('aucun ordre enregistré ne fait lever d’erreur, et les parts tiennent dans le virement', () => {
    let graine = 819;
    const h = (n: number) => (graine = (graine * 48271) % 2147483647) % n;
    const choix = <T>(xs: readonly T[]): T => xs[h(xs.length)]!;
    let vues = 0;
    for (let i = 0; i < Number(process.env.TIRAGES ?? 300); i++) {
      const ligne = (): AllocationLine => ({
        ...(h(6) ? { tirelireId: choix(['epargne', 'vacances', 'inconnue']) } : {}),
        share: choix([{ kind: 'variable' }, { kind: 'percent', pct: choix([0, 30, 100, 150, -20, 33.3]) }, { kind: 'fixed', amount: choix([-1, 1]) * h(40000) }, { kind: 'fixed', amount: choix([-1, 1]) * h(40000) }] as const),
      });
      const flux = (id: string): PlannedFlow => {
        const cote = h(5) === 0;
        const { action: _a, ...nu } = ordre();
        return {
          ...nu,
          id,
          amount: choix([-1, -1, -1, 1]) * choix([0, 25000, 25000, h(60000)]),
          ...(cote ? { accountId: 'livret', counterpartAccountId: 'acc-principal' } : {}),
          ...(h(8) ? { action: h(5) ? { allocation: Array.from({ length: h(4) }, ligne) } : { tirelireId: choix(['epargne', 'vacances']) } } : {}),
        };
      };
      const ops = [
        ...(h(2) ? [aout] : []),
        temoin,
        ...['2026-09-03', '2026-10-03', '2026-10-20'].flatMap((d, k) => (h(3) ? [op(`v${k}`, d, -(h(80000) + 1))] : [])),
        ...(h(4) === 0 ? [op('credit', '2026-10-04', h(80000) + 1, 'livret')] : []),
      ];
      const flows = Array.from({ length: 1 + h(2) }, (_, k) => flux(`o${k}`));
      if (h(3) === 0) flows.push({ id: 'dep', name: 'Dépense', kind: 'fixedCharge', amount: -h(20000), accountId: 'livret', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-08-20' }, dateWindowDays: 5, ...(h(2) ? { action: { tirelireId: choix(['epargne', 'vacances']) } } : {}) });
      const placer = (l: Ledger): Ledger => (h(3) ? l : { ...l, tirelires: l.tirelires.map((t) => (t.id === 'vacances' ? { ...t, placement: [{ accountId: 'livret', share: { kind: 'fixed', amount: 5000 } }, { accountId: 'acc-principal', share: { kind: 'variable' } }] } : t)) });
      let l: Ledger;
      try {
        l = livre(ops, flows);
      } catch (e) {
        throw new Error(`l’import lève : ${(e as Error).message} ${JSON.stringify(flows)}`);
      }
      l = choix([(x: Ledger) => x, inconnu])(choix([(x: Ledger) => x, (x: Ledger) => x, clos])(placer(l)));
      const today = choix(['2026-10-05', '2026-10-31', '2026-11-10']);
      const cas = JSON.stringify({ i, today, flows, ops });
      expect(() => readAlerts(l, { today } as never), cas).not.toThrow();
      for (const s of transferSplits(l, today)) {
        vues++;
        const somme = s.parts.reduce((t, p) => t + p.amount, 0);
        expect(s.parts.every((p) => p.amount >= 0 && p.filled >= 0 && p.advance >= 0 && p.missing >= 0), cas).toBe(true);
        expect(somme + s.unallocated, cas).toBe(s.amount);
        expect(s.unallocated, cas).toBeGreaterThanOrEqual(0);
        expect(() => acceptTransferSplit(l, s.operationId, today), cas).not.toThrow();
      }
    }
    expect(vues).toBeGreaterThan(50);
  }, 60_000);
});
