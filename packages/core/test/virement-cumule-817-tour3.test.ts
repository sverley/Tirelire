/**
 * Tests du codeur, tour 3 de #817 : le signe des parts d'un ordre, la part permanente au solde inconnu, le
 * compte clos, et des ordres tirés au hasard. Données inventées (D84).
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import { LEDGER_KEYS, LedgerStore, acceptTransferSplit, readAlerts, transferSplits, type AllocationLine, type Id, type Ledger, type PlannedFlow } from '../src/index.js';
import { livre, op, ordre } from './virement-cumule-817.js';

const aout = op('aout', '2026-08-03', -25000);
const temoin = op('temoin', '2026-09-28', -1000, 'acc-principal', 'CARTE BOULANGERIE');
const oct = (amount: number) => op('oct', '2026-10-03', amount);
const inconnu = (l: Ledger): Ledger => ({ ...l, accounts: l.accounts.map(({ openingBalance, openingDate, ...a }) => (a.id === 'livret' ? a : { ...a, openingBalance, openingDate })) }) as Ledger;
const clos = (l: Ledger): Ledger => ({ ...l, accounts: l.accounts.map((a) => (a.id === 'livret' ? { ...a, activeTo: '2026-10-31' } : a)) });
const lire = (l: Ledger, today: string, id: Id = 'oct') => transferSplits(l, today).find((s) => s.operationId === id);
const parts = (s: ReturnType<typeof lire>) => Object.fromEntries((s?.parts ?? []).map((p) => [p.tirelireId, [p.amount, p.advance, p.missing]]));

const positif: PlannedFlow = {
  ...ordre(),
  action: { allocation: [{ tirelireId: 'vacances', share: { kind: 'fixed', amount: 5000 } }, { tirelireId: 'epargne', share: { kind: 'variable' } }] },
};

describe('[niveau 4] #817 · tour 3', () => {
  it('15. les parts fixes d’un ordre valent leur montant dans son sens, quel que soit le signe écrit (D60)', () => {
    const l = inconnu(livre([aout, temoin, oct(-40000)], [positif]));
    expect(parts(lire(l, '2026-10-05'))).toEqual({ vacances: [10000, 0, 0], epargne: [30000, 0, 10000] });
    const sansAout = inconnu(livre([temoin, oct(-50000)], [positif]));
    expect(parts(lire(sansAout, '2026-10-05'))).toEqual({ vacances: [15000, 0, 0], epargne: [35000, 0, 25000] });
    expect(() => readAlerts(sansAout, { today: '2026-10-05' } as never)).not.toThrow();
  });

  it('15. la part permanente est celle du plan au solde inconnu, une dépense étant payée depuis le compte', () => {
    const base = livre([aout, temoin, oct(-40000)]);
    const depense: PlannedFlow = { id: 'sejour', name: 'Séjour', kind: 'fixedCharge', amount: -10000, accountId: 'livret', periodicity: { interval: 12, unit: 'month', anchorDate: '2026-10-20' }, dateWindowDays: 5, action: { tirelireId: 'vacances' } };
    const l = inconnu({
      ...base,
      tirelires: base.tirelires.map((t) => (t.id === 'vacances' ? { ...t, placement: [{ accountId: 'livret', share: { kind: 'fixed', amount: 5000 } }, { accountId: 'acc-principal', share: { kind: 'variable' } }] } : t)),
      plannedFlows: [...base.plannedFlows, depense],
    });
    expect(parts(lire(l, '2026-10-05'))).toEqual({ vacances: [5000, 0, 0], epargne: [35000, 0, 5000] });
  });

  it('17. un compte clos après le virement : les parts d’avant, sans avance, ni « en plus », ni manque', () => {
    for (const solde of [(l: Ledger) => l, inconnu])
      for (const montant of [-50000, -40000, -60000]) {
        const l = solde(livre([aout, temoin, oct(montant)]));
        const avant = lire(l, '2026-10-31')!;
        const apres = lire(clos(l), '2026-11-10')!;
        expect(apres.parts.map((p) => p.amount)).toEqual(avant.parts.map((p) => p.amount));
        expect(apres.occurrences).toEqual(avant.occurrences);
        expect(apres.parts.every((p) => p.advance === 0 && p.missing === 0)).toBe(true);
        expect(apres.closedAccount).toBe(true);
        expect(apres.unknownBalanceNote ?? '').not.toMatch(/en plus|avance/);
        expect(lire(clos(l), '2026-10-31')!.closedAccount, 'encore ouvert ce jour-là').toBeUndefined();
      }
  });

  it('17. la ligne de commande dit de même', async () => {
    const l = clos(livre([aout, temoin, oct(-50000)]));
    const store = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'fabrique' });
    for (const k of LEDGER_KEYS) for (const r of l[k] as never[]) store.upsert(k, r);
    const cwd = mkdtempSync(join(tmpdir(), 'tirelire-817-'));
    writeFileSync(join(cwd, 'budget.sqlite'), store.export());
    store.close();
    let sortie = '';
    expect(await executer(['operation', 'budget.sqlite', '--date', '2026-11-10', '--operation', 'oct'], { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (sortie += t + '\n') }), sortie).toBe(0);
    const { transferSplit } = JSON.parse(sortie);
    expect(transferSplit).toMatchObject({ closedAccount: true, parts: [{ tirelireId: 'vacances', amount: 10000, advance: 0, missing: 0 }, { tirelireId: 'epargne', amount: 40000, advance: 0, missing: 0 }] });
    expect(transferSplit.message).not.toMatch(/avance|en plus/);
  });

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
  });
});
