/**
 * Harnais d'audit de #586 — la position voulue d'une tirelire a toujours pour somme son solde, et un
 * déficit ne fausse ni les virements, ni ce que le budget demande (D38). Les numéros sont ceux du
 * « Fait quand » ; données inventées (D84).
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS,
  LedgerStore,
  acceptAdjustment,
  computePlan,
  defaultMainAccount,
  emptyLedger,
  euros,
  indexLedger,
  placementGaps,
  readToAdjust,
  tirelireBalance,
  tirelireComponents,
  wantedComponents,
  type Account,
  type Ledger,
  type Need,
  type Tirelire,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const CC = 'acc-principal';
const L = 'livret';
const A = 'autre';
const OUVERTURE = '2026-01-01';
const LE_12 = '2026-01-12';
const FEVRIER = '2026-02-01';

type Part = Tirelire['placement'][number];
const fixe = (accountId: string, montant: number): Part => ({ accountId, share: { kind: 'fixed', amount: euros(montant) } });
const pct = (accountId: string, p: number): Part => ({ accountId, share: { kind: 'percent', pct: p } });
const reste = (accountId: string): Part => ({ accountId, share: { kind: 'variable' } });

function cas(placement: Part[], { dotation = 0, versement = 0, initial = {}, autre }: { dotation?: number; versement?: number; initial?: Record<string, number>; autre?: Partial<Account> } = {}): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.settings.transferThreshold = 0;
  l.accounts.push(
    { ...defaultMainAccount(), openingBalance: euros(5000), openingDate: OUVERTURE },
    { id: L, name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: OUVERTURE },
  );
  if (autre) l.accounts.push({ id: A, name: 'Autre', kind: 'epargne', openingBalance: 0, openingDate: OUVERTURE, ...autre });
  l.plannedFlows.push({ id: 'salaire', name: 'Salaire', kind: 'income', accountId: CC, amount: euros(3000), periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-02' }, dateWindowDays: 5 });
  l.tirelires.push({ id: 't', name: 'Réserve', placement, openingBalances: Object.entries(initial).map(([accountId, m]) => ({ accountId, amount: euros(m) })), openingDate: OUVERTURE });
  const besoin = (id: string, kind: Need['kind'], montant: number, anchorDate: string, interval: number) =>
    l.needs.push({ id, tirelireId: 't', kind, amount: euros(montant), periodicity: { interval, unit: 'month', anchorDate }, rollover: 'keep', priority: 20 } as Need);
  if (dotation) besoin('n', 'recurring', dotation, OUVERTURE, 1);
  if (versement) besoin('v', 'payout', versement, '2026-06-15', 12);
  return l;
}
function depense(l: Ledger, montant: number, accountId = CC): Ledger {
  const id = `d${l.operations.length}`;
  l.operations.push({ id, accountId, origin: 'manual', date: '2026-01-10', label: id, normalizedLabel: id, amount: euros(-montant), state: 'locked' });
  l.subOperations.push({ id: `${id}:p`, operationId: id, tirelireId: 't', share: { kind: 'fixed', amount: euros(-montant) } });
  return l;
}
/** Les écarts du plan, « de>vers montant », et la carte du compte. */
function lu(l: Ledger, date = LE_12, today = date) {
  const plan = computePlan(l, date, today);
  const t = plan.transfers.find((x) => x.accountId === L);
  return {
    plan,
    ecarts: plan.gaps.map((g) => `${g.fromAccountId}>${g.toAccountId} ${g.amount / 100}`).sort(),
    aVirer: ((t?.standing ?? 0) + (t?.exceptional ?? 0)) / 100,
    ordre: (t?.permanent ?? 0) / 100,
    propose: t?.proposal?.amount,
  };
}
const voulu = (l: Ledger, date = LE_12) => {
  const w = wantedComponents(l.tirelires[0]!, indexLedger(l), date);
  return Object.fromEntries([...w].map(([k, v]) => [k, v / 100]));
};
const DEFICIT: Array<[string, Part[]]> = [
  ['le reste sur Livret', [reste(L)]],
  ['1 200 sur Livret', [fixe(L, 1200)]],
  ['1 200 sur Livret, le reste sur le principal', [fixe(L, 1200), reste(CC)]],
  ['50 % sur Livret', [pct(L, 50)]],
];

describe('[niveau 2] #586 — placement sans « le reste », tirelire en déficit', () => {
  it('1 · le virement continue ; 6 · l’ordre demandé garde le plafond de position', () => {
    const l = cas([fixe(L, 1200)], { dotation: 300 });
    for (const [date, principal, ordre] of [['2026-04-05', undefined, 300], ['2026-05-05', 300, 0], ['2026-06-05', 600, 0]] as const) {
      const r = lu(l, date);
      expect([r.ecarts, r.aVirer, r.ordre]).toEqual([[`${CC}>${L} 1200`], 1200, ordre]);
      expect(voulu(l, date)).toEqual({ [L]: 1200, ...(principal ? { [CC]: principal } : {}) });
    }
  });

  it('2, 4 et 5 · la somme est le solde ; aucun écart ne prend plus que ce qui est porté ; avec « le reste », les parts sont entières', () => {
    let graine = 586;
    const alea = (n: number) => (graine = (graine * 48271) % 2147483647) % n;
    const comptes = [CC, L, A];
    for (let i = 0; i < 1000; i++) {
      const placement: Part[] = [];
      const libres = [...comptes].sort(() => alea(3) - 1).slice(0, 1 + alea(3));
      for (const c of libres) placement.push(alea(2) ? fixe(c, alea(900)) : pct(c, alea(101)));
      const avecReste = alea(2) === 1;
      if (avecReste) placement[placement.length - 1] = reste(libres[libres.length - 1]!);
      const date = ['2026-01-12', '2026-05-05', '2026-08-20'][alea(3)]!;
      const l = cas(placement, { dotation: alea(2) * alea(200), autre: alea(2) ? {} : { tracksSettlement: true }, initial: Object.fromEntries(comptes.map((c) => [c, alea(3) ? (alea(200000) - 80000) / 100 : 0])) });
      const idx = indexLedger(l);
      const t = l.tirelires[0]!;
      const reel = tirelireComponents(t, idx, date);
      const solde = tirelireBalance(t, idx, date);
      const w = wantedComponents(t, idx, date);
      expect([...w.values()].reduce((s, v) => s + v, 0)).toBe(solde);
      if (solde < 0) for (const g of placementGaps(t, idx, date)) if (g.amount > 0) expect(g.amount).toBeLessThanOrEqual(reel.get(g.accountId) ?? 0);
      if (solde < 0) for (const [c, v] of w) expect(v).toBeGreaterThanOrEqual(Math.min(0, reel.get(c) ?? 0));
      if (solde >= 0 && avecReste) {
        let place = 0;
        for (const p of placement) {
          const demande = p.share.kind === 'fixed' ? p.share.amount : p.share.kind === 'percent' ? Math.round((solde * p.share.pct) / 100) : Infinity;
          const part = Math.min(demande, solde - place);
          expect(w.get(p.accountId) ?? 0).toBe(part);
          place += part;
        }
      }
    }
    expect(lu(cas([], { initial: { [CC]: 100, [L]: 50 } })).ecarts).toEqual([]);
  });

  it('3 · les autres placements sans « le reste »', () => {
    expect(lu(cas([pct(L, 50)], { initial: { [CC]: 1000 } })).ecarts).toEqual([`${CC}>${L} 500`]);
    const deux = cas([fixe(CC, 200), fixe(L, 300)], { initial: { [CC]: 1000 } });
    expect([lu(deux).ecarts, voulu(deux)]).toEqual([[`${CC}>${L} 300`], { [CC]: 700, [L]: 300 }]);
    const livret = cas([fixe(L, 1200)], { initial: { [L]: 1500, [CC]: 100 } });
    expect([lu(livret).ecarts, voulu(livret)]).toEqual([[], { [L]: 1500, [CC]: 100 }]);
    const initial = { [CC]: 500, [A]: 700 };
    expect(lu(cas([fixe(L, 900)], { initial, autre: {} })).ecarts).toEqual([`${CC}>${L} 200`, `${A}>${L} 700`].sort());
    expect(lu(cas([fixe(L, 600)], { initial, autre: {} })).ecarts).toEqual([`${A}>${L} 600`]);
    // Un compte tiers hors du placement, ou au solde inconnu : en dernier, et rien ne se propose depuis lui.
    for (const autre of [{ tracksSettlement: true }, { openingBalance: undefined, openingDate: undefined } as unknown as Partial<Account>]) {
      expect(lu(cas([fixe(L, 600)], { initial, autre })).ecarts).toEqual([`${CC}>${L} 500`]);
    }
    // Où combler, de même : le compte dont le plan ne propose rien passe après, malgré un plus grand manque.
    for (const autre of [{ tracksSettlement: true }, { openingBalance: undefined, openingDate: undefined } as unknown as Partial<Account>]) {
      const l = cas([reste(L)], { initial: { [L]: 100, [CC]: -150, [A]: -250 }, autre });
      expect([lu(l).ecarts, voulu(l)]).toEqual([[`${L}>${CC} 100`], { [CC]: -50, [A]: -250 }]);
    }
    // Un compte tiers du placement se traite comme un autre (#701).
    expect(lu(cas([fixe(L, 600), fixe(A, 100)], { initial, autre: { tracksSettlement: true } })).ecarts).toEqual([`${A}>${L} 600`]);
    // À égalité, l'identifiant qui vient le premier.
    expect(lu(cas([fixe(L, 100)], { initial: { [A]: 500, [CC]: 500 }, autre: {} })).ecarts).toEqual([`${CC}>${L} 100`]);
  });

  it('5, 6 et 7 · en déficit, aucun écart ne remplit une part ; février et l’ordre se demandent, la carte reste', () => {
    for (const [nom, placement] of DEFICIT) {
      const l = depense(cas(placement, { dotation: 100 }), 300);
      const r = lu(l);
      const demande = nom.startsWith('50') ? 50 : 100;
      expect([r.ecarts, r.aVirer, r.ordre, r.propose! >= euros(demande)], nom).toEqual([[], 0, demande, true]);
      expect(r.plan.transfers.map((t) => t.accountId), nom).toEqual([L]);
      const fevrier = lu(l, FEVRIER, LE_12);
      expect([fevrier.aVirer, fevrier.ordre], nom).toEqual([demande, demande]);
    }
  });

  it('6 · un lissage décidé se demande en entier, à côté de l’ordre, malgré le déficit', () => {
    const l = depense(cas([fixe(L, 1200)], { dotation: 100 }), 400);
    const w = acceptAdjustment(l, '2026-02-05', { kind: 'deficitCatchUp', tirelireId: 't' });
    l.operations.push(...w.patch.operations);
    l.subOperations.push(...w.patch.subOperations);
    l.adjustmentAnswers.push(w.answer);
    const mars = lu(l, '2026-03-01', '2026-02-05');
    expect(mars.plan.lines[0]!.smoothing).toBe(euros(300));
    expect([mars.aVirer, mars.ordre]).toEqual([400, 100]);
  });

  it('5 et 8 · ce qu’elle porte encore revient combler, au Plan, au Bilan et à la ligne de commande', async () => {
    const l = depense(cas([reste(L)], { dotation: 100, initial: { [L]: 100 } }), 400);
    expect(lu(l).ecarts).toEqual([`${L}>${CC} 100`]);
    const bilan = readToAdjust(l, LE_12).transfers.accounts.find((t) => t.accountId === L)!;
    expect(bilan.exceptional + bilan.standing).toBe(euros(-100));

    const store = await LedgerStore.create({ sqlJs: await initSqlJs() });
    for (const k of LEDGER_KEYS) for (const r of l[k] as Array<{ id: string }>) store.upsert(k, r as never);
    store.setSetting('periodStartDay', 1);
    store.setSetting('transferThreshold', 0);
    const f = join(mkdtempSync(join(tmpdir(), 'tirelire-586-')), 'projet.sqlite');
    writeFileSync(f, store.export());
    store.close();
    const lire = async (commande: string) => {
      let sortie = '';
      expect(await executer([commande, f, '--date', LE_12], { cwd: tmpdir(), sortie: (x) => (sortie += x), erreur: () => {} })).toBe(0);
      return JSON.parse(sortie);
    };
    const { plan } = await lire('plan');
    expect(plan.gaps).toMatchObject([{ fromAccountId: L, toAccountId: CC, amount: euros(100) }]);
    expect(plan.transfers).toMatchObject([{ accountId: L, standing: 0, exceptional: euros(-100), permanent: euros(100) }]);
    expect((await lire('a-ajuster')).transfers.accounts).toMatchObject([{ accountId: L, exceptional: euros(-100) }]);
  });

  it('6 · un versement ne reprend que ce que la réserve contient', () => {
    const vide = cas([reste(L)], { versement: 1200 });
    expect([lu(vide).ecarts, lu(vide, FEVRIER, LE_12).ecarts]).toEqual([[], []]);
    expect(lu(cas([reste(L)], { versement: 1200, initial: { [L]: 150 } }), FEVRIER, LE_12).ecarts).toEqual([`${L}>${CC} 50`]);
  });
});
