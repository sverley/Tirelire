/**
 * Harnais d'audit de #845 : au Bilan, au rapport et en ligne de commande, une répartition qui attend se lit comme
 * validée, et ce qui a été viré en avance est à surveiller. Composé des tests du codeur, complétés ; les numéros sont
 * ceux du « Fait quand ». L'écran et le navigateur, deux autres environnements, ont chacun leur fichier. Données inventées (D84).
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  acceptTransferSplit,
  applyPatchToLedger,
  computePlan,
  indexLedger,
  LEDGER_KEYS,
  LedgerStore,
  leaveTransferUnallocated,
  readRealProposals,
  readReport,
  REPORT_PATTERNS,
  readSituation,
  readToAdjust,
  remainingToTransfer,
  bilanPeriods,
  tirelireComponents,
  transferSplits,
  type Id,
  type ISODate,
  type Ledger,
  type Operation,
  type PlannedFlow,
  type Tirelire,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';
import { livre, op, ordre } from './virement-cumule-817.js';

const aout = op('aout', '2026-08-03', -25000);
const temoin = op('temoin', '2026-09-28', -1000, 'acc-principal', 'CARTE BOULANGERIE');
const oct = op('oct', '2026-10-03', -50000);
const ponctuel = op('ponctuel', '2026-10-20', -30000);

function valider(l: Ledger, id: Id, today: ISODate): Ledger {
  const r = acceptTransferSplit(l, id, today);
  if (!r.ok) throw new Error(r.message);
  return applyPatchToLedger(l, r.patch);
}
const toutValider = (l: Ledger, today: ISODate): Ledger => {
  for (let s = transferSplits(l, today)[0]; s; s = transferSplits(l, today)[0]) l = valider(l, s.operationId, today);
  return l;
};
/** Une dépense de cette tirelire. */
function depense(l: Ledger, id: Id, date: ISODate, amount: number, tirelireId: Id, accountId = 'acc-principal'): Ledger {
  return {
    ...l,
    operations: [...l.operations, { ...op(id, date, amount, accountId, `CARTE ${id}`), state: 'locked' as const }],
    subOperations: [...l.subOperations, { id: `p-${id}`, operationId: id, tirelireId, share: { kind: 'fixed' as const, amount } }],
  };
}
/** Un virement du compte principal vers le Livret, réparti par l'utilisateur. */
function vire(id: Id, date: ISODate, parts: Record<Id, number>): (l: Ledger) => Ledger {
  const amount = -Object.values(parts).reduce((s, x) => s + x, 0);
  return (l) => ({
    ...l,
    operations: [...l.operations, { ...op(id, date, amount, 'acc-principal', `VIREMENT ${id}`), state: 'locked' as const, transferAccountId: 'livret' }],
    subOperations: [...l.subOperations, ...Object.entries(parts).map(([tirelireId, x]) => ({ id: `p-${id}-${tirelireId}`, operationId: id, tirelireId, share: { kind: 'fixed' as const, amount: -x } }))],
  });
}

/** Ce qu'« À ajuster » dit du Livret. */
function lire(l: Ledger, today: ISODate) {
  const a = readToAdjust(l, today);
  const t = a.transfers;
  const livret = t.accounts.find((x) => x.accountId === 'livret');
  const surplus = t.surplusReadings['livret'];
  return {
    aVirer: Object.fromEntries((livret?.breakdown ?? []).flatMap((b) => (remainingToTransfer(livret!, b.tirelireId) ? [[b.tirelireId, remainingToTransfer(livret!, b.tirelireId)!.amount]] : []))),
    aRapatrier: surplus ? [surplus.kind, livret!.surplus] : undefined,
    aRamener: Object.fromEntries(t.back.map((g) => [g.tirelireId, g.amount])),
    avance: Object.fromEntries(t.advances.map((x) => [x.tirelireId, x.amount])),
    attend: t.waiting.flatMap((w) => w.splits.map((s) => [w.accountId, s.amount, s.date, s.operationLabel])),
    net: t.netOut,
    points: new Set([...t.accounts, ...t.waiting].map((x) => x.accountId)).size,
  };
}
const rien = { aVirer: {}, aRapatrier: undefined, aRamener: {}, avance: {}, attend: [], net: 0, points: 0 };
const cumule = () => livre([aout, temoin, oct, ponctuel]);
const LIBELLE = 'VIR LIVRET EXEMPLE';

describe('[niveau 2] #845 · une répartition attend', () => {
  it('11. le 5 octobre, les 500 € attendent', () => {
    expect(lire(livre([aout, temoin, oct]), '2026-10-05')).toEqual({ ...rien, attend: [['livret', 50000, '2026-10-03', LIBELLE]], points: 1 });
  });

  it('11. le 22 octobre, les deux attendent', () => {
    expect(lire(cumule(), '2026-10-22')).toEqual({ ...rien, avance: { epargne: 24000, vacances: 6000 }, attend: [['livret', 50000, '2026-10-03', LIBELLE], ['livret', 30000, '2026-10-20', LIBELLE]], points: 1 });
  });

  it('1. le compte se lit exactement comme une fois tout validé', () => {
    const l = cumule();
    expect({ ...lire(l, '2026-10-22'), attend: [], points: 0 }).toEqual(lire(toutValider(l, '2026-10-22'), '2026-10-22'));
  });

  it('2. le nombre de points compte le compte une fois', () => {
    const l = cumule();
    // Hors la proposition de corriger l'ordre, qui ne change pas (point 4) et que valider fait taire (#817).
    const points = (x: Ledger) => { const a = readToAdjust(x, '2026-10-22'); return a.count - a.proposals.length; };
    expect([points(l), points(toutValider(l, '2026-10-22'))]).toEqual([1, 0]);
  });

  it('3. ce que la proposition laisse sans part reste à rapatrier, sauf ce que gardent les charges du compte', () => {
    const l = livre([aout, temoin, oct]);
    const finis = { ...l, needs: l.needs.map((n) => ({ ...n, activeTo: '2026-09-30' })) };
    const attend = [['livret', 50000, '2026-10-03', LIBELLE]];
    expect(lire(finis, '2026-10-05')).toEqual({ ...rien, aRapatrier: ['toReturn', 25000], attend, net: -25000, points: 1 });
    const charge: PlannedFlow = { id: 'gaz', name: 'Gaz', kind: 'fixedCharge', amount: -3000, accountId: 'livret', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-10-25' }, dateWindowDays: 5, amountTolerance: { pct: 5 } };
    const avecCharge = { ...finis, plannedFlows: [...finis.plannedFlows, charge] };
    expect(lire(avecCharge, '2026-10-05').aRapatrier).toEqual(['toReturn', 22000]);
  });

  it('2. sur un compte clos depuis, le compte dit encore ce qui attend, sans rien à virer', () => {
    const l = cumule();
    const clos = { ...l, accounts: l.accounts.map((a) => (a.id === 'livret' ? { ...a, activeTo: '2026-10-22' } : a)) };
    expect(lire(clos, '2026-10-23')).toMatchObject({ aVirer: {}, aRapatrier: undefined, aRamener: {}, avance: {}, net: 0, points: 1 });
    expect(lire(clos, '2026-10-23').attend).toHaveLength(2);
  });

  it('[niveau 1] 4. I10 — lire « À ajuster » ou le rapport n’écrit rien', () => {
    const l = cumule();
    const avant = structuredClone(l);
    readToAdjust(l, '2026-10-22');
    readReport(l, REPORT_PATTERNS[0]!, '2026-10-22');
    expect(l).toEqual(avant);
  });

  it('4. ni les soldes, ni la situation, ni les attendus ne changent', () => {
    const l = livre([aout, temoin, oct]);
    const s = readSituation(l, bilanPeriods(l, '2026-10-05')[0]!, '2026-10-05');
    expect(s.missing.map((m) => m.expectedDate)).toContain('2026-09-01');
    expect(s.forecast.accounts.find((a) => a.id === 'livret')!.start).toBe(75000);
    expect(tirelireComponents(l.tirelires[0]!, indexLedger(l), '2026-10-05').get('livret')).toBe(20000);
  });

  it('4. « Laisser non affecté » : rien n’attend plus, les 500 € sont à rapatrier et tout reste à virer', () => {
    const l = livre([aout, temoin, oct]);
    const r = leaveTransferUnallocated(l, 'oct', '2026-10-05');
    if (!r.ok) throw new Error(r.message);
    expect(lire(applyPatchToLedger(l, r.patch), '2026-10-05')).toEqual({ ...rien, aVirer: { epargne: 40000, vacances: 10000 }, aRapatrier: ['toReturn', 50000], net: 0, points: 1 });
  });

  it('1. un retour qui attend n’est plus à ramener', () => {
    const l = toutValider(cumule(), '2026-10-22');
    const depensee = depense(l, 'billets', '2026-10-22', -6000, 'vacances');
    const retour = { ...depensee, operations: [...depensee.operations, op('retour', '2026-10-24', 6000, 'acc-principal', 'VIR RETOUR', { transferAccountId: 'livret' })] };
    expect(lire(depensee, '2026-10-24').aRamener).toEqual({ vacances: 6000 });
    expect(lire(retour, '2026-10-24')).toEqual({ ...rien, avance: { epargne: 24000, vacances: 6000 }, attend: [['livret', 6000, '2026-10-24', 'VIR RETOUR']], points: 1 });
  });

  it('5. sur un compte au solde inconnu, ce qui reste à virer de l’ordre baisse', () => {
    const l = livre([aout, temoin, oct]);
    const inconnu: Ledger = { ...l, accounts: l.accounts.map((a) => (a.id === 'livret' ? { id: a.id, name: a.name, kind: a.kind } : a)) };
    const lu = lire(inconnu, '2026-10-05');
    expect(transferSplits(inconnu, '2026-10-05')).toHaveLength(1);
    expect(lu).toMatchObject({ aVirer: {}, aRapatrier: undefined, avance: {}, net: 0 });
    expect(lire({ ...inconnu, operations: inconnu.operations.filter((o) => o.id !== 'oct') }, '2026-10-05').aVirer).toEqual({ epargne: 20000, vacances: 5000 });
  });
});

describe('[niveau 2] #845 · une avance', () => {
  it('11. tout validé, le 22 octobre, le 10 novembre, puis le 10 décembre', () => {
    const l = toutValider(cumule(), '2026-10-22');
    expect(lire(l, '2026-10-22')).toEqual({ ...rien, avance: { epargne: 24000, vacances: 6000 } });
    expect(lire(l, '2026-11-10')).toEqual({ ...rien, avance: { epargne: 4000, vacances: 1000 } });
    expect(lire(l, '2026-12-10')).toEqual({ ...rien, aVirer: { epargne: 16000, vacances: 4000 }, net: 20000, points: 1 });
  });

  it('12. une dépense payée du compte principal reste à ramener, avec l’avance', () => {
    const l = depense(toutValider(cumule(), '2026-10-22'), 'billets', '2026-10-22', -6000, 'vacances');
    expect(lire(l, '2026-10-22')).toEqual({ ...rien, aRamener: { vacances: 6000 }, avance: { epargne: 24000, vacances: 6000 }, net: -6000, points: 1 });
    // La dotation de novembre réduit l'avance d'abord.
    expect(lire(l, '2026-11-10')).toMatchObject({ aRamener: { vacances: 6000 }, avance: { epargne: 4000, vacances: 1000 } });
    // Un retour reprend d'abord ce qui n'est pas une avance.
    const repris = vire('repris', '2026-10-23', { vacances: -6000 })(l);
    expect(lire(repris, '2026-10-24')).toMatchObject({ aRamener: {}, avance: { epargne: 24000, vacances: 6000 } });
  });

  it('13. sans virement de trop, la même dépense se lit comme avant', () => {
    const l = depense(toutValider(livre([aout, temoin, oct]), '2026-10-22'), 'billets', '2026-10-22', -6000, 'vacances');
    expect(computePlan(l, '2026-10-22').advances).toBeUndefined();
    expect(lire(l, '2026-10-22')).toEqual({ ...rien, aRamener: { vacances: 6000 }, net: -6000, points: 1 });
  });

  it('13. la dépense du jour même d’un virement attendu n’en fait pas une avance', () => {
    const l = depense(toutValider(livre([aout, temoin, oct]), '2026-10-22'), 'billets', '2026-10-03', -6000, 'vacances');
    expect(lire(l, '2026-10-22')).toEqual({ ...rien, aRamener: { vacances: 6000 }, net: -6000, points: 1 });
  });

  it('6. un placement changé pour le compte principal est à ramener', () => {
    const l = toutValider(livre([aout, temoin, oct]), '2026-10-22');
    const deplace = { ...l, tirelires: l.tirelires.map((t): Tirelire => (t.id === 'vacances' ? { ...t, placement: [{ accountId: 'acc-principal', share: { kind: 'variable' } }] } : t)) };
    expect(lire(deplace, '2026-10-22')).toMatchObject({ aRamener: { vacances: 15000 }, avance: {} });
  });

  it('6. une tirelire qui n’est plus dotée n’a plus d’avance', () => {
    const l = toutValider(cumule(), '2026-10-22');
    const finie = { ...l, needs: l.needs.map((n) => (n.id === 'b-vacances' ? { ...n, activeTo: '2026-10-31' } : n)) };
    expect(lire(finie, '2026-10-22')).toMatchObject({ aRamener: { vacances: 6000 }, avance: { epargne: 24000 } });
  });

  it('8. un retour qui a une date limite reste entièrement à ramener', () => {
    const billets: PlannedFlow = { id: 'billets', name: 'Billets', kind: 'fixedCharge', amount: -12000, accountId: 'acc-principal', periodicity: { interval: 1, unit: 'year', anchorDate: '2026-10-28' }, dateWindowDays: 5, amountTolerance: { pct: 5 }, action: { allocation: [{ tirelireId: 'vacances', share: { kind: 'variable' } }] } };
    const l = toutValider(livre([aout, temoin, oct, ponctuel], [ordre(), billets]), '2026-10-22');
    const t = readToAdjust(l, '2026-10-22').transfers;
    // 130 € au Livret, dont 80 € de plus que ce qu'elle avait à y mettre ; il doit lui en rester 30, les 120 € du 28 payés.
    expect(t.back).toMatchObject([{ tirelireId: 'vacances', before: '2026-10-28' }]);
    expect(t.advances.map((x) => x.tirelireId)).toEqual(['epargne']);
    expect(t.back[0]!.amount).toBe(10000);
  });

  it('9. une avance de plusieurs mois ne propose pas de corriger le placement, même avec une dépense à ramener', () => {
    // Moitié au Livret, le reste au compte courant, 1 000 € déjà de côté : la position reste positive partout, et l'écart se proposerait.
    const l = livre([op('t8', '2026-08-28', -100, 'acc-principal', 'CARTE 0'), op('t9', '2026-09-28', -100, 'acc-principal', 'CARTE A'), op('t10', '2026-10-28', -100, 'acc-principal', 'CARTE B')], []);
    const moitie: Ledger = { ...l, tirelires: l.tirelires.map((t): Tirelire => (t.id === 'epargne' ? { ...t, openingBalances: [{ accountId: 'acc-principal', amount: 100000 }], placement: [{ accountId: 'livret', share: { kind: 'percent', pct: 50 } }, { accountId: 'acc-principal', share: { kind: 'variable' } }] } : t)) };
    const lus = (x: Ledger) => readRealProposals(x, '2026-10-30', ['placementAdjustment']).filter((p) => 'tirelireId' in p && p.tirelireId === 'epargne');
    const grand = vire('grand', '2026-08-04', { epargne: 110000 })(moitie);
    expect(lire(grand, '2026-10-30')).toMatchObject({ aRamener: {}, avance: { epargne: 30000 } });
    expect(lus(grand)).toEqual([]);
    const avecDepense = depense(grand, 'imprevu', '2026-10-15', -10000, 'epargne');
    expect(lire(avecDepense, '2026-10-30')).toMatchObject({ aRamener: { epargne: 5000 }, avance: { epargne: 30000 } });
    expect(lus(avecDepense)).toEqual([]);
  });

  it('10. un ordre plus grand que le budget fait une avance, et son écart se signale toujours', () => {
    const grand: PlannedFlow = { ...ordre(-29000), action: { allocation: [{ tirelireId: 'epargne', share: { kind: 'fixed', amount: -24000 } }, { tirelireId: 'vacances', share: { kind: 'fixed', amount: -5000 } }] } };
    const l = livre([op('a', '2026-08-03', -29000), op('s', '2026-09-03', -29000), op('o', '2026-10-03', -29000)], [grand]);
    expect(lire(l, '2026-10-10')).toEqual({ ...rien, avance: { epargne: 12000 } });
    expect(computePlan(l, '2026-10-10').warnings.map((w) => w.code)).toContain('bankOrderDrift');
  });
});

describe('[niveau 2] #845 · le rapport', () => {
  const bloc = (l: Ledger, today: ISODate) => {
    const b = readReport(l, REPORT_PATTERNS[0]!, today).blocks.find((x) => x.block === 'oneOffTransfers') as unknown as { status: string; actions: number; values: { transfers: Array<Record<string, unknown>> } } | undefined;
    return b && { actions: b.actions, dits: b.values.transfers.map((t) => [t.kind, t.fromAccountId, t.toAccountId, t.tirelireId, t.amount, t.date]) };
  };
  it('14. une répartition qui attend et une avance y ont leurs mots, sans compter', () => {
    expect(bloc(cumule(), '2026-10-22')).toEqual({
      actions: 0,
      dits: [
        ['waitingSplit', 'acc-principal', 'livret', undefined, 50000, '2026-10-03'],
        ['waitingSplit', 'acc-principal', 'livret', undefined, 30000, '2026-10-20'],
        ['advance', 'acc-principal', 'livret', 'epargne', 24000, undefined],
        ['advance', 'acc-principal', 'livret', 'vacances', 6000, undefined],
      ],
    });
  });
});

it('[niveau 1] #845 · 15. la ligne de commande rend les répartitions qui attendent, l’avance et le même total', async () => {
  const l = cumule();
  const store = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'fabrique' });
  for (const k of LEDGER_KEYS) for (const r of l[k] as never[]) store.upsert(k, r);
  const cwd = mkdtempSync(join(tmpdir(), 'tirelire-845-'));
  writeFileSync(join(cwd, 'budget.sqlite'), store.export());
  store.close();
  let sortie = '';
  expect(await executer(['a-ajuster', 'budget.sqlite', '--date', '2026-10-22'], { cwd, sortie: (t) => (sortie += t), erreur: () => undefined })).toBe(0);
  const { count, transfers } = JSON.parse(sortie) as { count: number; transfers: Record<string, any> };
  const lu = readToAdjust(l, '2026-10-22');
  expect(count).toBe(lu.count);
  expect(transfers.netOut).toBe(0);
  expect(transfers.advances).toEqual(lu.transfers.advances);
  expect(transfers.advances.map((x: { amount: number }) => x.amount)).toEqual([24000, 6000]);
  expect(transfers.waitingSplits[0].splits.map((s: { operationId: string; amount: number }) => [s.operationId, s.amount])).toEqual([['oct', 50000], ['ponctuel', 30000]]);
});
