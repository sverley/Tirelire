/**
 * Harnais d'audit de #588 — le cœur et la ligne de commande : l'ordre permanent vers un compte compte aussi
 * les charges fixes qu'on y a déclarées (D60, D52). Les numéros sont ceux du « Fait quand ». Exemples inventés (D84).
 * L'écran : `apps/web/test/charges-du-compte-588-ecran-harnais.test.ts`.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS,
  LedgerStore,
  applyMatch,
  applyPatchToLedger,
  computePlan,
  defaultMainAccount,
  emptyLedger,
  euros,
  exampleLedger,
  flowFromOperations,
  ordresAPoserDuResume,
  orderFromTransfer,
  planCardGestures,
  principalNetOut,
  proposedOrderAllocation,
  readAlerts,
  readOrderAllocation,
  readToAdjust,
  recordProposedOrder,
  type Account,
  type Ledger,
  type Operation,
  type PlannedFlow,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const CC = 'acc-principal';
const JOINT = 'joint';
const PREMIER = '2027-01-01';
const LE_10 = '2027-01-10';
const mensuel = (anchorDate: string) => ({ interval: 1, unit: 'month' as const, anchorDate });

function flux(id: string, amount: number, extra: Partial<PlannedFlow> = {}): PlannedFlow {
  return { id, name: id, kind: amount > 0 ? 'income' : 'fixedCharge', amount: euros(amount), accountId: JOINT, periodicity: mensuel('2027-01-05'), dateWindowDays: 3, ...extra };
}

/** L'exemple de référence de l'issue. */
function cas({ joint = {}, courses = true, plus = [] }: { joint?: Partial<Account>; courses?: boolean; plus?: PlannedFlow[] } = {}): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ ...defaultMainAccount(), openingBalance: euros(5000), openingDate: PREMIER }, { id: JOINT, name: 'Joint', kind: 'courant', openingBalance: 0, openingDate: PREMIER, ...joint });
  if (courses) tirelire(l, 'Courses', 500);
  l.plannedFlows.push(flux('Salaire', 3000, { accountId: CC, periodicity: mensuel(PREMIER) }), flux('Loyer', -900), ...plus);
  return l;
}
function tirelire(l: Ledger, name: string, montant: number) {
  l.tirelires.push({ id: name, name, placement: [{ accountId: JOINT, share: { kind: 'variable' } }], openingBalances: [], openingDate: PREMIER });
  l.needs.push({ id: `need-${name}`, tirelireId: name, kind: 'recurring', amount: euros(montant), periodicity: mensuel(PREMIER), rollover: 'keep', priority: 20 } as Ledger['needs'][number]);
}
const versJoint = (l: Ledger, date = PREMIER, today = date) => computePlan(l, date, today).transfers.find((t) => t.accountId === JOINT);
const demande = (l: Ledger, date = PREMIER) => (versJoint(l, date)?.permanent ?? 0) / 100;

/** Un virement du principal vers « Joint », `part` à « Courses ». */
function virer(l: Ledger, montant: number, part: number, date = '2027-01-02', extra: Partial<Operation> = {}): Ledger {
  const id = `vir-${l.operations.length}`;
  l.operations.push({ id, accountId: CC, origin: 'imported', date, label: 'VIR JOINT', normalizedLabel: 'VIR JOINT', amount: euros(-montant), state: 'reconciled', transferAccountId: JOINT, ...extra });
  if (part) l.subOperations.push({ id: `${id}:p`, operationId: id, tirelireId: 'Courses', share: { kind: 'fixed', amount: euros(-part) } });
  return l;
}
function payer(l: Ledger): Ledger {
  l.operations.push({ id: 'loyer-paye', accountId: JOINT, origin: 'manual', date: '2027-01-05', label: 'LOYER', normalizedLabel: 'LOYER', amount: euros(-900), state: 'locked' });
  return l;
}
/** Un ordre enregistré vers « Joint ». */
const ordre = (montant: number, courses: number): PlannedFlow => ({
  ...flux('ordre', -montant, { kind: 'transfer', accountId: CC, counterpartAccountId: JOINT, periodicity: mensuel(PREMIER), labelPattern: 'JOINT' }),
  ...(courses ? { action: { allocation: [{ tirelireId: 'Courses', share: { kind: 'fixed' as const, amount: euros(-courses) } }] } } : {}),
});

describe('[niveau 2] #588 · l’ordre demandé (points 1 à 6)', () => {
  it('1, 3 et 5 · compte le loyer, le détaille, et ne change pas la marge', () => {
    const plan = computePlan(cas(), PREMIER);
    const t = plan.transfers.find((x) => x.accountId === JOINT)!;
    expect([t.permanent, t.proposal!.amount]).toEqual([euros(1400), euros(1400)]);
    expect(t.charges!.lines).toEqual([{ flowId: 'Loyer', name: 'Loyer', amount: euros(900) }]);
    expect(t.breakdown.map((b) => [b.tirelireName, b.cruise])).toEqual([['Courses', euros(500)]]);
    expect(plan.totals).toMatchObject({ incomes: euros(3000), fixedCharges: euros(900), funded: euros(500), margin: euros(1600) });
    expect(demande(cas({ courses: false }))).toBe(900);
  });
  it('1 · l’arrondi se prend sur le total, et ne va pas aux tirelires', () => {
    const l = cas({ plus: [flux('Eau', -5)] });
    const t = versJoint(l)!;
    expect(t.proposal!.amount).toBe(euros(1410));
    expect(t.proposal!.allocation).toEqual([{ tirelireId: 'Courses', share: { kind: 'fixed', amount: euros(-500) } }]);
    expect(readOrderAllocation(t.proposal!.amount, t.proposal!.allocation, { tirelires: l.tirelires, categories: [] }, t.charges!.amount)).toMatchObject({ unallocated: euros(910), forCharges: euros(905) });
  });
  it('2 · les rythmes comptent pour leur équivalent mensuel, le même chaque mois', () => {
    const trimestre = cas({ plus: [flux('Eau', -240, { periodicity: { interval: 3, unit: 'month', anchorDate: '2027-02-10' } })] });
    const saison = cas({ plus: [flux('Cantine', -120, { periodicity: { ...mensuel('2027-01-08'), months: [1, 2, 3, 4, 5, 6, 7, 10, 11, 12] } })] });
    for (const d of [PREMIER, '2027-02-01', '2027-08-01']) expect([demande(trimestre, d), demande(saison, d)]).toEqual([1480, 1500]);
  });
  it('2 · en vigueur au premier jour de la période, et jamais une seule fois', () => {
    const l = cas({ plus: [flux('Travaux', -400, { periodicity: mensuel('2027-01-20'), activeTo: '2027-01-20' }), flux('Box', -30, { activeFrom: '2027-01-15' }), flux('Ancien', -50, { activeTo: '2027-01-31' })] });
    expect([demande(l), demande(l, '2027-02-01')]).toEqual([1450, 1430]);
  });
  it('2 · la part ventilée sur une tirelire passe par elle', () => {
    const l = cas();
    tirelire(l, 'Logement', 300);
    l.plannedFlows.find((f) => f.id === 'Loyer')!.action = { allocation: [{ tirelireId: 'Logement', share: { kind: 'fixed', amount: euros(-300) } }] };
    expect(versJoint(l)!.charges!.amount).toBe(euros(600));
    expect(demande(l)).toBe(1400);
  });
  it('2 et 3 · les revenus du compte ne réduisent que ses charges', () => {
    const t = versJoint(cas({ plus: [flux('Aide', 300)] }))!;
    expect(t.permanent).toBe(euros(1100));
    expect(t.charges!.lines.map((x) => x.amount)).toEqual([euros(900), euros(-300)]);
    const grand = cas({ plus: [flux('Aide', 1000)] });
    expect(versJoint(grand)).toMatchObject({ permanent: euros(500), net: euros(500) });
    expect(versJoint(grand)!.charges).toBeUndefined();
  });
  it('6 · un compte tiers garde le règlement pour ses charges ; la dotation d’une tirelire placée là reste à virer (#701)', () => {
    const l = payer(cas({ joint: { tracksSettlement: true } }));
    expect(versJoint(l, '2027-01-04')).toMatchObject({ permanent: euros(500), proposal: { amount: euros(500) }, settlement: 0, net: euros(500) });
    expect(versJoint(l, LE_10)).toMatchObject({ permanent: euros(500), settlement: euros(900) });
    expect(versJoint(l, LE_10)!.charges).toBeUndefined();
  });
  it('14 · dans l’exemple embarqué, aucun compte n’a de part des charges', () => {
    const l = exampleLedger();
    for (const d of ['2026-09-06', '2026-10-28', '2027-01-28']) {
      const { transfers } = computePlan(l, d, '2026-09-06');
      expect(transfers.length).toBeGreaterThan(0);
      for (const t of transfers) expect([t.charges, t.permanent]).toEqual([undefined, t.breakdown.reduce((s, b) => s + b.cruise, 0)]);
    }
  });
});

describe('[niveau 2] #588 · la ventilation, l’ordre enregistré et sa demande (points 4, 7 à 9, 12)', () => {
  it('4 · les charges passent avant les tirelires', () => {
    const plan = computePlan(cas(), PREMIER);
    const t = plan.transfers.find((x) => x.accountId === JOINT)!;
    const part = (m: number) => proposedOrderAllocation(plan, t, euros(m)).map((a) => a.share);
    expect([part(1400), part(1000), part(800)]).toEqual([[{ kind: 'fixed', amount: euros(-500) }], [{ kind: 'fixed', amount: euros(-100) }], []]);
  });
  it('4 · la même par le Plan, un virement importé et des opérations importées, un ordre trimestriel compris', () => {
    const l = virer(cas(), 1400, 0);
    const attendu = [{ tirelireId: 'Courses', share: { kind: 'fixed', amount: euros(-500) } }];
    expect(recordProposedOrder(l, computePlan(l, LE_10), versJoint(l, LE_10)!, 'x')!.action!.allocation).toEqual(attendu);
    expect(orderFromTransfer(l, 'vir-0', LE_10, 'x')!.action!.allocation).toEqual(attendu);
    const p = flowFromOperations(l, ['vir-0'], LE_10, 'x')!;
    expect([p.flow.action!.allocation, p.charges!.amount]).toEqual([attendu, euros(900)]);
    const q = cas();
    for (const d of ['2026-04-02', '2026-07-02', '2026-10-02', '2027-01-02']) virer(q, 4200, 0, d);
    const trimestre = flowFromOperations(q, ['vir-3'], LE_10, 'x')!;
    expect(trimestre.gap).toBeDefined();
    expect([trimestre.flow.action!.allocation, trimestre.charges!.amount]).toEqual([[{ tirelireId: 'Courses', share: { kind: 'fixed', amount: euros(-1500) } }], euros(2700)]);
  });
  it('7 · l’ordre enregistré, le solde prévu tient', () => {
    const prevu = (l: Ledger) => computePlan(l, '2027-03-01', PREMIER).forecast!.accounts.find((a) => a.id === JOINT)!;
    expect(prevu(cas()).end).toBe(euros(-2700));
    const tenu = prevu(cas({ plus: [ordre(1400, 500)] }));
    expect(tenu.end).toBe(euros(1500));
    expect(tenu.shortfall).toBeUndefined();
  });
  it('8 · un ordre d’avant se signale, gardé ou non ; sa part de tirelire, non', () => {
    const l = cas({ plus: [ordre(500, 500)] });
    expect(readAlerts(l, { today: PREMIER }, ['bankOrderDrift', 'bankOrderPartDrift']).map((a) => [a.code, (a as any).recorded, (a as any).requested])).toEqual([['bankOrderDrift', euros(500), euros(1400)]]);
    l.plannedFlows.at(-1)!.kept = { amount: euros(500), parts: [{ tirelireId: 'Courses', amount: euros(500) }] };
    expect(versJoint(l)!.bankOrder!.kept).toBeUndefined();
  });
  it('8 · sans tirelire, l’ordre ne se compare que vers un compte qui a une part des charges', () => {
    const l = cas({ courses: false, plus: [ordre(900, 0)] });
    expect(versJoint(l)!.bankOrder).toMatchObject({ amount: euros(900), drift: 0, signaled: false });
    expect(computePlan(l, PREMIER).warnings.map((w) => w.code)).not.toContain('bankOrderDrift');
    l.plannedFlows = l.plannedFlows.filter((f) => f.id !== 'Loyer');
    expect(versJoint(l)).toBeUndefined();
  });
  it('8 · vers un compte sans tirelire, dans un budget qui en a ailleurs, l’ordre n’est pas dit plus demandé', () => {
    const l = cas({ plus: [ordre(900, 0)] });
    l.tirelires[0]!.placement = [{ accountId: CC, share: { kind: 'variable' } }];
    expect(versJoint(l)).toMatchObject({ permanent: euros(900), breakdown: [], bankOrder: { drift: 0, signaled: false } });
    expect(readAlerts(l, { today: PREMIER }, ['bankOrderDrift', 'bankOrderPartDrift'])).toEqual([]);
  });
  it('9 · la demande et la proposition restent quand plus rien ne reste à virer', () => {
    for (const l of [virer(cas(), 1400, 500), virer(cas({ courses: false }), 900, 0)]) {
      const t = versJoint(l, LE_10)!;
      expect(t.net).toBe(0);
      expect(t.proposal!.amount).toBe(t.permanent);
      expect(planCardGestures(l, t)).toContain('record');
      expect(readToAdjust(l, LE_10).transfers.accounts).toEqual([]);
    }
  });
  it('12 · l’assistant pose le même ordre', () => {
    const l = cas();
    expect(ordresAPoserDuResume(computePlan(l, PREMIER), [], CC).map((o) => [o.proposal.amount, o.t.charges!.lines.length])).toEqual([[euros(1400), 1]]);
  });
});

describe('[niveau 2] #588 · ce qui reste à virer, et ce qui se rapatrie (points 10 et 11)', () => {
  const reste = (l: Ledger, date = LE_10) => {
    const t = versJoint(l, date)!;
    return [t.charges!.remaining / 100, t.standing / 100, principalNetOut(computePlan(l, date)) / 100];
  };
  it('10 · dans la période lue et dans une période à venir', () => {
    expect(reste(cas())).toEqual([900, 500, 1400]);
    expect(reste(virer(cas(), 1400, 500))).toEqual([0, 0, 0]);
    expect(reste(virer(cas(), 500, 500))).toEqual([900, 0, 900]);
    expect(versJoint(virer(cas(), 1400, 500), '2027-02-01', LE_10)).toMatchObject({ net: euros(1400), charges: { remaining: euros(900) } });
  });
  it('10 · le virement compte dans la période de l’occurrence qu’il rapproche', () => {
    const l = cas({ plus: [ordre(1400, 500)] });
    virer(l, 1400, 500, '2027-01-31');
    const rapproche = applyPatchToLedger(l, applyMatch(l, { operationId: 'vir-0', flowId: 'ordre', expectedDate: '2027-02-01', expectedAmount: euros(-1400), score: 1, auto: false, reasons: [] }));
    expect(versJoint(rapproche, '2027-01-31')!.charges!.remaining).toBe(euros(900));
    expect(versJoint(rapproche, '2027-02-03')!.charges!.remaining).toBe(0);
  });
  it('10 · importé des deux côtés, il compte une fois, la part portée par l’un ou l’autre', () => {
    const credit = { accountId: JOINT, transferAccountId: CC, amount: euros(1400) };
    for (const relie of [true, false]) {
      const l = virer(cas(), 1400, 0, '2027-01-02', relie ? { transferOperationId: 'vir-1' } : {});
      virer(l, 1400, 0, relie ? '2027-01-02' : '2027-01-06', { ...credit, ...(relie ? { transferOperationId: 'vir-0' } : {}) });
      l.subOperations.push({ id: 'p', operationId: 'vir-1', tirelireId: 'Courses', share: { kind: 'fixed', amount: euros(600) } });
      expect(versJoint(l, LE_10)!.charges!.remaining).toBe(euros(100));
    }
  });
  it('10 · sur un solde inconnu de même, et un petit reste se surveille', () => {
    const l = cas();
    const joint = l.accounts.find((a) => a.id === JOINT)!;
    delete joint.openingBalance;
    delete joint.openingDate;
    expect(reste(l)).toEqual([900, 500, 1400]);
    const petit = virer(cas(), 1395, 500);
    petit.settings.transferThreshold = euros(10);
    expect(versJoint(petit, LE_10)!.charges).toMatchObject({ remaining: euros(5), status: 'watch' });
  });
  it('11 · l’argent du loyer ne se rapatrie pas ; ce qui le dépasse, si', () => {
    const epargne = () => cas({ joint: { kind: 'epargne' } });
    const surplus = (l: Ledger, date = '2027-01-03') => versJoint(l, date)!.surplus / 100;
    expect(surplus(virer(epargne(), 1400, 500))).toBe(0);
    expect(surplus(virer(epargne(), 1450, 500))).toBe(50);
    const l = payer(epargne());
    expect(surplus(l, LE_10)).toBe(0);
    expect(principalNetOut(computePlan(l, LE_10))).toBe(euros(1400));
  });
  it('11 · le loyer reste gardé quand un revenu du compte le couvre', () => {
    const l = cas({ courses: false, joint: { kind: 'epargne' }, plus: [flux('Aide', 1000, { periodicity: mensuel('2027-01-03') })] });
    l.operations.push({ id: 'aide', accountId: JOINT, origin: 'manual', date: '2027-01-03', label: 'AIDE', normalizedLabel: 'AIDE', amount: euros(1000), state: 'locked' });
    expect(versJoint(l, '2027-01-03')).toMatchObject({ permanent: 0, surplus: euros(100) });
  });
  it('11 · une charge non mensuelle garde sa somme, celle de certains mois douze équivalents', () => {
    const l = cas({ courses: false, joint: { kind: 'epargne', openingBalance: euros(5000) }, plus: [flux('Taxe', -1200, { periodicity: { interval: 1, unit: 'year', anchorDate: '2027-10-15' } }), flux('Cantine', -120, { periodicity: { ...mensuel('2027-01-08'), months: [1, 2, 3, 4, 5, 6, 7, 10, 11, 12] } })] });
    expect(versJoint(l)!.surplus).toBe(euros(5000 - 900 - 1200 - 1200));
  });
});

describe('[niveau 2] #588 · la ligne de commande (point 12)', () => {
  it('rend la demande, son détail, la ventilation et ce qui reste à virer', async () => {
    const l = cas();
    const store = await LedgerStore.create({ sqlJs: SQL });
    for (const k of LEDGER_KEYS) for (const r of l[k] as Array<{ id: string }>) store.upsert(k, r as never);
    store.setSetting('periodStartDay', 1);
    const f = join(mkdtempSync(join(tmpdir(), 'tirelire-588-')), 'projet.sqlite');
    writeFileSync(f, store.export());
    store.close();
    const lire = async (commande: string) => {
      let sortie = '';
      expect(await executer([commande, f, '--date', LE_10], { cwd: tmpdir(), sortie: (x) => (sortie += x), erreur: () => {} })).toBe(0);
      return JSON.parse(sortie);
    };
    const plan = await lire('plan');
    const charges = { amount: euros(900), lines: [{ flowId: 'Loyer', name: 'Loyer', amount: euros(900) }], remaining: { amount: euros(900), status: 'todo' } };
    expect(plan.principalNetOut).toBe(euros(1400));
    expect(plan.cards[0]).toMatchObject({ requested: euros(1400), charges, proposal: { amount: euros(1400), allocation: { unallocated: euros(900), forCharges: euros(900) } } });
    const ajuster = await lire('a-ajuster');
    expect(ajuster.transfers).toMatchObject({ netOut: euros(1400), accounts: [{ charges }] });
  });
});
