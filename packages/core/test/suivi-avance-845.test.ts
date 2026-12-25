/**
 * #845 : au Bilan, une répartition qui attend se lit comme validée, et ce qui a été viré en avance est à surveiller.
 * Les numéros sont ceux du « Fait quand ». Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import {
  acceptTransferSplit,
  applyPatchToLedger,
  computePlan,
  indexLedger,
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

describe('[niveau 4] #845 · une répartition attend', () => {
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

  it('4. ni les soldes, ni la situation, ni les attendus ne changent, et rien ne s’écrit', () => {
    const l = livre([aout, temoin, oct]);
    const avant = structuredClone(l);
    const s = readSituation(l, bilanPeriods(l, '2026-10-05')[0]!, '2026-10-05');
    readToAdjust(l, '2026-10-05');
    expect(l).toEqual(avant);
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

describe('[niveau 4] #845 · une avance', () => {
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
    const l = vire('grand', '2026-08-04', { epargne: 300000 })(livre([aout]));
    const connu = { ...l, operations: [...l.operations, op('t9', '2026-09-28', -100, 'acc-principal', 'CARTE A'), op('t10', '2026-10-28', -100, 'acc-principal', 'CARTE B')] };
    const lus = (x: Ledger) => readRealProposals(x, '2026-10-30', ['placementAdjustment']);
    expect(readToAdjust(connu, '2026-10-30').transfers.advances).toMatchObject([{ tirelireId: 'epargne', amount: 260000 }]);
    expect(lus(connu)).toEqual([]);
    expect(lus(depense(connu, 'imprevu', '2026-10-15', -20000, 'epargne'))).toEqual([]);
  });

  it('10. un ordre plus grand que le budget fait une avance, et son écart se signale toujours', () => {
    const grand: PlannedFlow = { ...ordre(-29000), action: { allocation: [{ tirelireId: 'epargne', share: { kind: 'fixed', amount: -24000 } }, { tirelireId: 'vacances', share: { kind: 'fixed', amount: -5000 } }] } };
    const l = livre([op('a', '2026-08-03', -29000), op('s', '2026-09-03', -29000), op('o', '2026-10-03', -29000)], [grand]);
    expect(lire(l, '2026-10-10')).toEqual({ ...rien, avance: { epargne: 12000 } });
    expect(computePlan(l, '2026-10-10').warnings.map((w) => w.code)).toContain('bankOrderDrift');
  });
});

describe('[niveau 4] #845 · le rapport', () => {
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
