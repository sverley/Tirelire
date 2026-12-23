/**
 * Harnais d'audit de #701 — ce qu'il reste à virer pour une tirelire placée sur un compte tiers se dit,
 * par le même partage que le solde à régler (D04, D20, D52). Composé des tests du codeur, complétés.
 * Les numéros sont ceux du « Fait quand » ; données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import {
  computePlan,
  defaultMainAccount,
  emptyLedger,
  euros,
  exampleLedger,
  principalNetOut,
  readToAdjust,
  type Account,
  type Ledger,
  type Operation,
  type Tirelire,
} from '../src/index.js';

const CC = 'acc-principal';
const PREMIER = '2027-01-01';
const LE_5 = '2027-01-05';
const LE_10 = '2027-01-10';
const FEVRIER = '2027-02-01';

type Placement = Tirelire['placement'];
const reste = (accountId: string): Placement[number] => ({ accountId, share: { kind: 'variable' } });

function cas(placement: Placement = [reste('carte')], carte: Partial<Account> = {}): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.settings.transferThreshold = 0;
  l.accounts.push(
    { ...defaultMainAccount(), openingBalance: euros(5000), openingDate: PREMIER },
    { id: 'carte', name: 'Carte', kind: 'courant', openingBalance: 0, openingDate: PREMIER, tracksSettlement: true, settlementThreshold: 0, ...carte },
    { id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: PREMIER },
  );
  l.tirelires.push({ id: 'enfants', name: 'Enfants', placement, openingBalances: [], openingDate: PREMIER });
  l.needs.push({ id: 'n', tirelireId: 'enfants', kind: 'recurring', amount: euros(200), periodicity: { interval: 1, unit: 'month', anchorDate: PREMIER }, rollover: 'keep', priority: 20 } as Ledger['needs'][number]);
  return l;
}
function operation(l: Ledger, montant: number, accountId: string, part: boolean, transferAccountId?: string): Ledger {
  const id = `op-${l.operations.length}`;
  const op: Operation = { id, accountId, origin: 'manual', date: LE_5, label: id, normalizedLabel: id, amount: euros(montant), state: 'locked', ...(transferAccountId ? { transferAccountId } : {}) };
  l.operations.push(op);
  if (part) l.subOperations.push({ id: `${id}:p`, operationId: id, tirelireId: 'enfants', share: { kind: 'fixed', amount: euros(montant) } });
  return l;
}
const virer = (l: Ledger, montant: number, part = true) => operation(l, -montant, CC, part, 'carte');
const depenser = (l: Ledger, montant: number, accountId = 'carte', part = true) => operation(l, -montant, accountId, part);

function lu(l: Ledger, date = LE_10, today = LE_10) {
  const plan = computePlan(l, date, today);
  const vers = (id: string) => {
    const t = plan.transfers.find((x) => x.accountId === id);
    return { aVirer: ((t?.standing ?? 0) + (t?.exceptional ?? 0)) / 100, reglement: (t?.settlement ?? 0) / 100 };
  };
  // Point 11 : un compte tiers qui suit son solde n'a ni non affecté à rapatrier, ni manque au solde (#589).
  if (l.accounts.find((a) => a.id === 'carte')!.tracksSettlement) expect(plan.transfers.find((x) => x.accountId === 'carte')?.surplus ?? 0).toBe(0);
  return { plan, carte: vers('carte'), livret: vers('livret'), net: principalNetOut(plan) / 100 };
}
const carte = (aVirer: number, reglement = 0) => ({ aVirer, reglement });

describe('[niveau 2] #701 — à virer vers un compte tiers', () => {
  it('1 · ce qui reste à virer se dit, l’ordre restant à 200,00', () => {
    const l = cas();
    for (const [date, aVirer, exceptionnel, today] of [
      [LE_10, 200, 0, LE_10],
      ['2027-02-10', 400, 200, '2027-02-10'],
      [FEVRIER, 200, 0, LE_10],
    ] as const) {
      const r = lu(l, date, today);
      const t = r.plan.transfers.find((x) => x.accountId === 'carte')!;
      expect([r.carte, r.net, t.exceptional / 100, t.permanent / 100, t.proposal!.amount / 100]).toEqual([carte(aVirer), aVirer, exceptionnel, 200, 200]);
    }
  });
  it('2 · un virement fait ne se redemande pas', () => {
    expect(lu(virer(cas(), 200)).carte).toEqual(carte(0));
    expect(lu(virer(cas(), 120)).carte).toEqual(carte(80));
    expect(lu(depenser(virer(cas(), 120), 80)).carte).toEqual(carte(80));
  });
  it('3 · rien ne se vire deux fois', () => {
    expect(lu(depenser(cas(), 80)).carte).toEqual(carte(200));
    const sans = lu(depenser(cas(), 80, 'carte', false));
    expect([sans.carte, sans.net]).toEqual([carte(200, 80), 280]);
    for (const placement of [[reste(CC)], []]) expect(lu(depenser(cas(placement), 80)).carte).toEqual(carte(0, 80));
    const livret = lu(depenser(cas([reste('livret')]), 80));
    expect([livret.carte, livret.livret]).toEqual([carte(0, 80), carte(120)]);
  });
  it('4 · un virement sans tirelire reste un règlement', () => {
    const r = lu(virer(cas(), 200, false));
    expect([r.carte, r.net]).toEqual([carte(200, -200), 0]);
  });
  it('5 · dans l’autre sens aussi, et le Bilan le dit', () => {
    const l = depenser(virer(cas(), 200), 50, CC);
    const r = lu(l);
    expect([r.carte, r.net]).toEqual([carte(-50), -50]);
    const auBilan = (x: Ledger) => {
      const t = readToAdjust(x, LE_10).transfers.accounts.find((a) => a.accountId === 'carte')!;
      return { net: t.net, standing: t.standing, exceptional: t.exceptional, orders: t.orders };
    };
    expect(auBilan(l).net).toBe(euros(-50));
    // « comme pour un compte d’accueil ordinaire » : le même compte sans solde à régler se lit pareil.
    const ordinaire = depenser(virer(cas(undefined, { tracksSettlement: false }), 200), 50, CC);
    expect(auBilan(l)).toEqual(auBilan(ordinaire));
  });
  it('6 · plusieurs comptes', () => {
    const r = lu(depenser(cas([{ accountId: 'carte', share: { kind: 'fixed', amount: euros(50) } }, reste('livret')]), 80));
    expect([r.carte, r.livret]).toEqual([carte(130), carte(70)]);
  });
  it('7 · les réglages du règlement ne valent que pour lui', () => {
    expect(lu(cas(undefined, { settlementThreshold: euros(1000), settlementDirection: 'fromThird' })).carte).toEqual(carte(200));
    // Dans l’autre sens aussi, un sens autorisé contraire ne retient rien.
    expect(lu(depenser(virer(cas(undefined, { settlementThreshold: euros(1000), settlementDirection: 'toThird' }), 200), 50, CC)).carte).toEqual(carte(-50));
    const petit = cas();
    petit.settings.transferThreshold = euros(500);
    expect(lu(petit).plan.transfers.find((t) => t.accountId === 'carte')!.orders[0]!.status).toBe('watch');
    const inconnu = cas();
    delete inconnu.accounts.find((a) => a.id === 'carte')!.openingBalance;
    expect(lu(inconnu, '2027-02-10', '2027-02-10').carte).toEqual(carte(200));
  });
  it('8 · dans une période à venir, ce qui est à virer vaut ce que demandent les tirelires placées là', () => {
    const lectures: Array<[Ledger, string]> = [
      [cas(), LE_10],
      [depenser(cas(), 80, 'carte', false), LE_10],
      [exampleLedger(), '2026-09-06'],
    ];
    for (const [l, today] of lectures) {
      const tiers = l.accounts.filter((a) => a.tracksSettlement).map((a) => a.id);
      const date = today === LE_10 ? FEVRIER : '2026-10-06';
      const plan = computePlan(l, date, today);
      for (const id of tiers) {
        const demande = plan.lines.filter((x) => x.accountId === id).reduce((s, x) => s + x.requested, 0);
        const t = plan.transfers.find((x) => x.accountId === id);
        if (l.tirelires.every((e) => e.placement.every((p) => p.accountId !== id))) continue;
        expect((t?.standing ?? 0) + (t?.exceptional ?? 0)).toBe(demande);
        expect(demande).toBeGreaterThan(0);
      }
    }
  });
  it('9 · l’exemple embarqué : rien en septembre, 200,00 en octobre', () => {
    const vers = (date: string) => computePlan(exampleLedger(), date, '2026-09-06').transfers.find((t) => t.accountId === 'acc-enfants')!.net;
    expect([vers('2026-09-06'), vers('2026-10-06')]).toEqual([0, euros(200)]);
  });
});
