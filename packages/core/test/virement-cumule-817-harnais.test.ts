/**
 * Harnais d'audit de #817 — un virement cumulé se répartit entre les tirelires de son compte, au cœur, sur
 * l'exemple de l'issue. Composé des tests du codeur, complétés. Les numéros sont ceux du « Fait quand ».
 * Un fichier par environnement : la ligne de commande dans `virement-cumule-817-cli-harnais.test.ts`,
 * l'écran et le navigateur dans `apps/web/test/`. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import {
  acceptTransferSplit,
  accountBalance,
  applyPatchToLedger,
  checkTransferSplit,
  computePlan,
  countedLines,
  indexLedger,
  leaveTransferUnallocated,
  missingFlows,
  operationsToProcess,
  PROCESS_ALERT_CODES,
  readAlerts,
  remainingToTransfer,
  removeOperations,
  resetOperation,
  runPipeline,
  tirelireBalance,
  transferSplits,
  unallocated,
  type Id,
  type ISODate,
  type Ledger,
  type Operation,
  type PlannedFlow,
  type TransferSplit,
} from '../src/index.js';
import { flowAdjustments } from '../src/flux-contredits.js';
import { livre, op, ordre } from './virement-cumule-817.js';

const aout = op('aout', '2026-08-03', -25000);
const temoin = op('temoin', '2026-09-28', -1000, 'acc-principal', 'CARTE BOULANGERIE');
const oct = (amount = -50000, date: ISODate = '2026-10-03') => op('oct', date, amount);
const ponctuel = op('ponctuel', '2026-10-20', -30000);

const parts = (s: TransferSplit | undefined) => Object.fromEntries((s?.parts ?? []).filter((p) => p.amount > 0).map((p) => [p.tirelireId, p.amount]));
const occ = (s: TransferSplit | undefined) => (s?.occurrences ?? []).map((o) => `${o.gesture} ${o.date}`);
const de = (l: Ledger, id: Id, today: ISODate) => transferSplits(l, today).find((s) => s.operationId === id);
function valider(l: Ledger, id: Id, today: ISODate, choix = {}): Ledger {
  const r = acceptTransferSplit(l, id, today, choix);
  if (!r.ok) throw new Error(r.message);
  return applyPatchToLedger(l, r.patch);
}
/** Le grand livre après un nouvel import : les règles repassent sur tout. */
function repasser(l: Ledger): Ledger {
  runPipeline(l, '2026-01-01', '2027-12-31', (p) => (l = applyPatchToLedger(l, p)));
  return l;
}
const nonAffecte = (l: Ledger, date: ISODate) => unallocated(l.accounts.find((a) => a.id === 'livret')!, l, indexLedger(l), date);
const portees = (l: Ledger, id: Id) => Object.fromEntries(countedLines(l.operations.find((o) => o.id === id)!, l.subOperations).filter((x) => x.tirelireId).map((x) => [x.tirelireId!, -x.amount]));

describe('[niveau 2] #817 · la répartition proposée', () => {
  it('1. le virement prévu : 200 et 50 € d’office, rien ne se propose', () => {
    const l = livre([aout]);
    expect(portees(l, 'aout')).toEqual({ epargne: 20000, vacances: 5000 });
    expect(transferSplits(l, '2026-08-05')).toEqual([]);
  });

  it.each(['2026-10-05', '2026-10-31', '2026-11-10'])('2. deux mois d’un coup, lu le %s', (today) => {
    const l = livre([aout, temoin, oct(), op('temoin2', '2026-10-12', -900, 'acc-principal', 'CARTE LIBRAIRIE')]);
    const s = de(l, 'oct', today)!;
    expect(s.parts.map((p) => [p.tirelireId, p.filled, p.advance, p.missing])).toEqual([['vacances', 10000, 0, 0], ['epargne', 40000, 0, 0]]);
    expect(s.unallocated).toBe(0);
    expect(occ(s)).toEqual(['resumed 2026-10-01', 'hidden 2026-09-01']);
    expect(s.oneOff).toBe(true);

    expect(missingFlows(l, '2026-08-01', today).map((m) => m.expectedDate)).toContain('2026-09-01');
    const v = valider(l, 'oct', today);
    expect(portees(v, 'oct')).toEqual({ vacances: 10000, epargne: 40000 });
    expect(nonAffecte(v, '2026-10-05')).toBe(0);
    expect(computePlan(v, '2026-10-05').transfers.find((t) => t.accountId === 'livret')!.orders).toEqual([]);
    expect(missingFlows(v, '2026-08-01', today).map((m) => m.expectedDate)).not.toContain('2026-09-01');
    expect(flowAdjustments(v, today)).toEqual([]);
    expect(v.plannedFlows).toEqual(l.plannedFlows);
    expect(v.operations.find((o) => o.id === 'oct')).toMatchObject({ state: 'locked', oneOff: true, plannedDate: '2026-10-01' });
    expect(transferSplits(v, today)).toEqual([]);
  });

  it('2. le relevé d’octobre fini, l’application proposait 500 € et n’en dit plus rien', () => {
    const l = livre([aout, temoin, oct()]);
    expect(flowAdjustments(l, '2026-10-05')).toMatchObject([{ proposedAmount: -50000 }]);
    expect(flowAdjustments(valider(l, 'oct', '2026-10-05'), '2026-10-05')).toEqual([]);
  });

  it('3. un virement ponctuel est une avance, que les 500 € attendent ou soient validés', () => {
    const l = livre([aout, temoin, oct(), ponctuel]);
    const attendu = [['vacances', 0, 6000], ['epargne', 0, 24000]];
    const lue = (x: Ledger) => de(x, 'ponctuel', '2026-10-31')!;
    expect(lue(l).parts.map((p) => [p.tirelireId, p.filled, p.advance])).toEqual(attendu);
    const v = valider(l, 'oct', '2026-10-31');
    expect(lue(v)).toEqual(lue(l));
    expect(occ(lue(v))).toEqual([]);
    const w = valider(v, 'ponctuel', '2026-10-31');
    expect(nonAffecte(w, '2026-10-31')).toBe(0);
    // Le mois suivant demande d'autant moins ; les tirelires contiennent autant.
    const aVirer = (date: ISODate) => computePlan(w, date).transfers.find((t) => t.accountId === 'livret')!;
    expect(['epargne', 'vacances'].map((id) => remainingToTransfer(aVirer('2026-11-02'), id))).toEqual([undefined, undefined]);
    expect(aVirer('2026-12-02').orders.reduce((s, o) => s + o.amount, 0)).toBe(20000);
    for (const e of w.tirelires) expect(tirelireBalance(e, indexLedger(w), '2026-10-31')).toBe(tirelireBalance(e, indexLedger(l), '2026-10-31'));
  });

  it('3. le surplus s’arrondit au centime inférieur ; le reste va à la plus grande part, à égalité à la première', () => {
    const s = de(livre([aout, op('ponctuel', '2026-08-20', -30003)]), 'ponctuel', '2026-08-25')!;
    expect(s.parts.map((p) => [p.tirelireId, p.advance])).toEqual([['vacances', 6000], ['epargne', 24003]]);
    const l = livre([aout, op('ponctuel', '2026-08-20', -10001)]);
    const egales = { ...l, needs: l.needs.map((n) => (n.id === 'b-epargne' ? { ...n, monthlyAmount: 5000 } : n)) } as Ledger;
    expect(de(egales, 'ponctuel', '2026-08-25')!.parts.map((p) => [p.tirelireId, p.amount])).toEqual([['vacances', 5001], ['epargne', 5000]]);
  });

  it('4. les occurrences que le virement couvre', () => {
    const t = '2026-10-31';
    const fin = op('fin', '2026-10-30', -500, 'acc-principal', 'CARTE KIOSQUE');
    expect(occ(de(livre([aout, temoin, oct(-50000, '2026-10-15'), fin]), 'oct', t))).toEqual(['resumed 2026-10-01', 'hidden 2026-09-01']);
    expect(occ(de(livre([aout, temoin, oct(-40000), fin]), 'oct', t))).toEqual(['resumed 2026-10-01']);
    const l = livre([aout, temoin, oct(), fin]);
    const [reprise, cachee] = de(l, 'oct', t)!.occurrences;
    const sans = valider(l, 'oct', t, { declined: [cachee!.key] });
    expect(missingFlows(sans, '2026-08-01', t).map((m) => m.expectedDate)).toEqual(['2026-09-01']);
    const sansReprise = valider(l, 'oct', t, { declined: [reprise!.key] }).operations.find((o) => o.id === 'oct')!;
    expect(sansReprise.plannedFlowId).toBeUndefined();
    expect(sansReprise.oneOff).toBeUndefined();
  });

  it('5. un montant plus petit que ce qui manque', () => {
    const s = de(livre([aout, temoin, oct(-40000)]), 'oct', '2026-10-05')!;
    expect(parts(s)).toEqual({ vacances: 10000, epargne: 30000 });
    expect(s.parts.find((p) => p.tirelireId === 'epargne')!.missing).toBe(10000);
    const petit = de(livre([op('aout', '2026-08-03', -10000)]), 'aout', '2026-08-05')!;
    expect(petit.parts.map((p) => [p.amount, p.missing])).toEqual([[5000, 0], [5000, 15000]]);
    // #835 remplace le point 4 de #817 : un virement plus petit que son ordre reprend la seule occurrence proposée.
    expect(occ(petit)).toEqual(['resumed 2026-08-01']);
  });

  it('6. un virement déjà rapproché d’office à un autre montant', () => {
    const plus = livre([op('aout', '2026-08-03', -30000)]);
    expect(plus.operations[0]!.plannedDate).toBe('2026-08-01');
    expect(parts(de(plus, 'aout', '2026-08-05'))).toEqual({ vacances: 6000, epargne: 24000 });
    expect(portees(valider(plus, 'aout', '2026-08-05'), 'aout')).toEqual({ vacances: 6000, epargne: 24000 });
    const moins = de(livre([op('aout', '2026-08-03', -24000)]), 'aout', '2026-08-05')!;
    expect(moins.parts.map((p) => [p.tirelireId, p.amount, p.missing])).toEqual([['vacances', 5000, 0], ['epargne', 19000, 1000]]);
    expect(moins.oneOff).toBe(false);
  });

  it('8. les charges du compte passent d’abord, sans part', () => {
    const charge: PlannedFlow = { id: 'assurance', name: 'Assurance', kind: 'fixedCharge', amount: -3000, accountId: 'livret', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-08-20' }, dateWindowDays: 5 };
    const l = livre([op('aout', '2026-08-03', -33000)], [ordre(-28000), charge]);
    const s = de(l, 'aout', '2026-08-05')!;
    expect(parts(s)).toEqual({ vacances: 6000, epargne: 24000 });
    expect([s.unallocated, s.forCharges]).toEqual([3000, 3000]);
    // Le montant de l'ordre, ou un reste qui revient aux charges : rien ne se propose.
    for (const montant of [-28000, -27000]) expect(transferSplits(livre([op('aout', '2026-08-03', montant)], [ordre(-28000), charge]), '2026-08-05')).toEqual([]);
    // Deux mois d'un coup : les charges du mois couvert comptent aussi.
    const deux = de(livre([op('aout', '2026-08-03', -28000), temoin, oct(-56000)], [ordre(-28000), charge]), 'oct', '2026-10-05')!;
    expect([parts(deux), deux.forCharges]).toEqual([{ vacances: 10000, epargne: 40000 }, 6000]);
  });

  it('ne se proposent pas : une part « le reste », une opération verrouillée, un compte tiers, avant l’ouverture', () => {
    const reste: PlannedFlow = { ...ordre(), action: { allocation: [{ tirelireId: 'vacances', share: { kind: 'fixed', amount: -5000 } }, { tirelireId: 'epargne', share: { kind: 'variable' } }] } };
    expect(transferSplits(livre([op('aout', '2026-08-03', -30000)], [reste]), '2026-08-05')).toEqual([]);
    expect(transferSplits(livre([op('aout', '2026-08-03', -40000, 'acc-principal', 'VIR LIVRET EXEMPLE', { state: 'locked', transferAccountId: 'livret' })]), '2026-08-05')).toEqual([]);
    const l = livre([op('aout', '2026-08-03', -40000)]);
    expect(transferSplits({ ...l, accounts: l.accounts.map((a) => (a.id === 'livret' ? { ...a, tracksSettlement: true } : a)) }, '2026-08-05')).toEqual([]);
    expect(transferSplits({ ...l, tirelires: l.tirelires.map((t) => ({ ...t, openingDate: '2026-09-01' })) }, '2026-09-05')).toEqual([]);
    expect(transferSplits({ ...l, tirelires: [], needs: [] }, '2026-08-05')).toEqual([]);
  });

  it('ne se propose pas tant que le compte n’est que supposé par le libellé (#533)', () => {
    const l = livre([op('x', '2026-08-03', -40000, 'acc-principal', 'VIR SEPA DUPONT 12345678901')], []);
    const nomme: Ledger = { ...l, accounts: l.accounts.map((a) => (a.id === 'livret' ? { ...a, accountNumber: '12345678901' } : a)) };
    expect(readAlerts(nomme, { today: '2026-08-05' }, ['transferAccountProposal'])).toHaveLength(1);
    expect(transferSplits(nomme, '2026-08-05')).toEqual([]);
  });

  it('les deux côtés importés : une seule proposition, et les deux côtés tiennent ensemble', () => {
    const l = livre([aout, op('aout-l', '2026-08-03', 25000, 'livret', 'VIR DE COURANT'), temoin, oct(), op('oct-l', '2026-10-04', 50000, 'livret', 'VIR DE COURANT')]);
    expect(l.operations.find((o) => o.id === 'oct')!.transferOperationId).toBe('oct-l');
    expect(transferSplits(l, '2026-10-05').map((s) => s.operationId)).toEqual(['oct']);
    const v = valider(l, 'oct', '2026-10-05');
    expect(accountBalance(v.accounts[1]!, v, '2026-10-05')).toBe(75000);
    expect(nonAffecte(v, '2026-10-05')).toBe(0);
  });

  it('un ordre décrit sur le compte d’accueil : le côté qui le reprend n’a plus de part, le compte est juste', () => {
    const surLivret: PlannedFlow = { ...ordre(25000), accountId: 'livret', counterpartAccountId: 'acc-principal', labelPattern: 'VIR DE COURANT' };
    const l = livre([op('aout', '2026-08-03', -30000, 'acc-principal', 'VIR LIVRET EXEMPLE', { transferAccountId: 'livret' }), op('aout-l', '2026-08-03', 30000, 'livret', 'VIR DE COURANT')], [surLivret]);
    expect(l.operations.find((o) => o.id === 'aout-l')!.plannedDate).toBe('2026-08-01');
    expect(parts(de(l, 'aout', '2026-08-05'))).toEqual({ vacances: 6000, epargne: 24000 });
    const v = valider(l, 'aout', '2026-08-05');
    expect(portees(v, 'aout')).toEqual({ vacances: 6000, epargne: 24000 });
    expect(portees(v, 'aout-l')).toEqual({});
    expect(nonAffecte(v, '2026-08-05')).toBe(0);
  });
});

describe('[niveau 2] #817 · la décision de l’utilisateur', () => {
  const t = '2026-10-05';
  const l = livre([aout, temoin, oct()]);

  it('9. les parts corrigées, leurs refus, et rien d’écrit', () => {
    const s = de(l, 'oct', t)!;
    const lire = (epargne: number | undefined, vacances: number | undefined) => checkTransferSplit(s, [{ tirelireId: 'epargne', amount: epargne }, { tirelireId: 'vacances', amount: vacances }]);
    expect(lire(30000, 5000)).toEqual({ ok: true, unallocated: 15000, forCharges: 0 });
    for (const [e, v, dit] of [[-1, 0, /négative/], [undefined, 0, /ne se lit pas/], [50000, 1, /plus que/]] as const) {
      const r = lire(e, v);
      expect(r).toMatchObject({ ok: false, message: expect.stringMatching(dit) });
      expect(acceptTransferSplit(l, 'oct', t, { parts: [{ tirelireId: 'epargne', amount: e }, { tirelireId: 'vacances', amount: v }] })).toEqual(r);
    }
    const w = valider(l, 'oct', t, { parts: [{ tirelireId: 'epargne', amount: 30000 }] });
    expect(portees(w, 'oct')).toEqual({ epargne: 30000 });
    expect(nonAffecte(w, t)).toBe(20000);
  });

  it('9. « Laisser non affecté » garde les parts, ne touche aucune occurrence, et ne se propose plus', () => {
    const plus = livre([op('aout', '2026-08-03', -30000)]);
    const r = leaveTransferUnallocated(plus, 'aout', '2026-08-05');
    if (!r.ok) throw new Error(r.message);
    const w = applyPatchToLedger(plus, r.patch);
    expect(r.patch.operations).toHaveLength(1);
    expect(portees(w, 'aout')).toEqual({ epargne: 20000, vacances: 5000 });
    expect(transferSplits(w, '2026-08-05')).toEqual([]);
  });

  it('10. un virement en attente est dans « Non traitées », avec sa proposition ; sans ordre, les deux se proposent', () => {
    const lire = (x: Ledger) => operationsToProcess(x, readAlerts(x, { today: t }, PROCESS_ALERT_CODES)).find((o) => o.operation.id === 'oct')!;
    expect(l.operations.find((o) => o.id === 'oct')!.state).toBe('reconciled');
    expect(parts(lire(l).transferSplit)).toEqual({ epargne: 40000, vacances: 10000 });
    const sansOrdre = lire(livre([op('oct', '2026-10-03', -50000, 'acc-principal', 'TIRELIRE LIVRET')], []));
    expect(sansOrdre.transferToOrder).toBeDefined();
    expect(sansOrdre.transferSplit).toBeDefined();
  });

  it('[niveau 1] 11. I10 — sans réponse, rien ne s’écrit : ni à la lecture, ni à l’import suivant', () => {
    const avant = JSON.stringify(l);
    readAlerts(l, { today: t });
    expect(JSON.stringify(l)).toBe(avant);
    const suivant = repasser({ ...l, operations: [...l.operations, op('fin', '2026-10-30', -500, 'acc-principal', 'CARTE KIOSQUE')] });
    expect([portees(suivant, 'oct'), nonAffecte(suivant, t)]).toEqual([{}, 50000]);
    expect(suivant.operations.filter((o) => o.origin === 'manual')).toEqual([]);
  });

  it('[niveau 0] 11. les parts validées ne se recalculent ni au changement du budget, de l’ordre ou des règles, ni à l’import suivant', () => {
    const s = de(l, 'oct', t)!;
    const v = valider(l, 'oct', t, { parts: [{ tirelireId: 'epargne', amount: 30000 }], declined: [s.occurrences[0]!.key] });
    const change = repasser({
      ...v,
      needs: v.needs.map((n) => (n.id === 'b-vacances' ? { ...n, amount: 9000 } : n)),
      plannedFlows: [ordre(-50000)],
      automations: [{ id: 'regle', selection: { labelPattern: 'VIR LIVRET EXEMPLE' }, action: { allocation: [{ tirelireId: 'vacances', share: { kind: 'variable' } }] }, rank: 'a' }],
      operations: [...v.operations, op('fin', '2026-10-30', -500, 'acc-principal', 'CARTE KIOSQUE')],
    });
    expect(portees(change, 'oct')).toEqual({ epargne: 30000 });
    expect(transferSplits(change, t)).toEqual([]);
  });

  it('11. le geste se défait, et l’opération se propose de nouveau', () => {
    const v = valider(l, 'oct', t);
    const zero = applyPatchToLedger(v, resetOperation(v, 'oct'));
    expect(parts(de(zero, 'oct', t))).toEqual({ epargne: 40000, vacances: 10000 });
    expect(portees(valider(zero, 'oct', t), 'oct')).toEqual({ epargne: 40000, vacances: 10000 });
    const masque = v.operations.find((o) => o.origin === 'manual')!;
    const retiree = removeOperations(v, [masque.id], false).ecriture!.removedOperations!;
    const rendu = { ...v, operations: v.operations.filter((o) => !retiree.includes(o.id)) };
    expect(missingFlows(rendu, '2026-08-01', t).map((m) => m.expectedDate)).toEqual(['2026-09-01']);
  });
});

describe('[niveau 2] #817 · 15. un compte d’accueil au solde inconnu', () => {
  const accounts: Ledger['accounts'] = [
    { id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: 300000, openingDate: '2026-08-01' },
    { id: 'livret', name: 'Livret', kind: 'epargne' },
  ];
  const inconnu = (operations: Operation[], flux = [ordre()], plus: Partial<Ledger> = {}) => livre([aout, temoin, ...operations], flux, { accounts, ...plus });
  const lu = (s: TransferSplit | undefined) => Object.fromEntries((s?.parts ?? []).map((p) => [p.tirelireId, [p.amount, p.advance, p.missing]]));
  const DIT = 'Le solde de départ de « Livret » n’est pas connu : seuls les virements prévus et non reçus comptent comme un retard.';
  const lectures = ['2026-10-05', '2026-11-10'];

  it.each([
    [-50000, { vacances: [10000, 0, 0], epargne: [40000, 0, 0] }, ['resumed 2026-10-01', 'hidden 2026-09-01']],
    [-40000, { vacances: [10000, 0, 0], epargne: [30000, 0, 10000] }, ['resumed 2026-10-01']],
    [-60000, { vacances: [12000, 2000, 0], epargne: [48000, 8000, 0] }, ['resumed 2026-10-01', 'hidden 2026-09-01']],
  ])('%i centimes le 3 octobre : parts, « en plus », « au moins », occurrences et phrase', (montant, attendu, couvertes) => {
    for (const today of lectures) {
      const s = de(inconnu([oct(montant)]), 'oct', today)!;
      expect(lu(s)).toEqual(attendu);
      expect(occ(s)).toEqual(couvertes);
      expect(s.unknownBalanceNote!.startsWith(DIT)).toBe(true);
      expect(/retard plus ancien ou une avance/.test(s.unknownBalanceNote!)).toBe(montant === -60000);
    }
  });

  it('un virement validé sans toucher l’occurrence non reçue réduit le retard', () => {
    for (const today of lectures) {
      const l = inconnu([op('sept', '2026-09-03', -10000), oct()]);
      const declined = de(l, 'sept', today)!.occurrences.map((o) => o.key);
      const v = valider(l, 'sept', today, { parts: [{ tirelireId: 'vacances', amount: 5000 }, { tirelireId: 'epargne', amount: 5000 }], declined });
      expect(lu(de(v, 'oct', today))).toEqual({ vacances: [7000, 2000, 0], epargne: [43000, 8000, 0] });
    }
  });

  it('les 300 € du 20 octobre viennent en plus, que les 500 € attendent ou soient validés', () => {
    const l = inconnu([oct(), ponctuel]);
    const attendu = { vacances: [6000, 6000, 0], epargne: [24000, 24000, 0] };
    expect(lu(de(l, 'ponctuel', '2026-10-31'))).toEqual(attendu);
    const s = de(valider(l, 'oct', '2026-10-31'), 'ponctuel', '2026-10-31')!;
    expect(lu(s)).toEqual(attendu);
    expect(occ(s)).toEqual([]);
  });

  it('un ordre dont une part est « le reste » compte de même ; sans ordre, seul le mois du virement manque', () => {
    const reste: PlannedFlow = { ...ordre(), action: { allocation: [{ tirelireId: 'vacances', share: { kind: 'fixed', amount: -5000 } }, { tirelireId: 'epargne', share: { kind: 'variable' } }] } };
    expect(lu(de(inconnu([oct(-40000)], [reste]), 'oct', '2026-10-05'))).toEqual({ vacances: [10000, 0, 0], epargne: [30000, 0, 10000] });
    const seul = livre([op('oct', '2026-10-03', -50000, 'acc-principal', 'VIR LIVRET EXEMPLE', { transferAccountId: 'livret', state: 'reconciled' })], [], { accounts });
    expect(lu(de(seul, 'oct', '2026-10-05'))).toEqual({ vacances: [10000, 5000, 0], epargne: [40000, 20000, 0] });
  });

  it('une tirelire placée sur deux comptes : seul ce qui manque sur ce compte se comble', () => {
    // « Épargne » garde 300 € au plus ailleurs, puis tout sur « Livret ».
    const deux = inconnu([oct(-40000)], [ordre()], {
      accounts: [...accounts, { id: 'autre', name: 'Autre livret', kind: 'epargne' }],
      tirelires: livre([]).tirelires.map((e) => (e.id === 'epargne' ? { ...e, placement: [{ accountId: 'autre', share: { kind: 'fixed', amount: 30000 } }, { accountId: 'livret', share: { kind: 'variable' } }] } : e)),
    });
    // Sur 600 €, « Livret » doit en porter 300 et en a reçu 200 : il en manque 100, moins que ce que comptent les ordres. Le surplus suit 200 et 50 €.
    expect(lu(de(deux, 'oct', '2026-10-05'))).toEqual({ vacances: [14000, 4000, 0], epargne: [26000, 16000, 0] });
  });

  it('un solde saisi, 0 compris, ne dit rien de tel ; le suivi du solde inconnu ne change pas', () => {
    expect(de(livre([aout, temoin, oct()]), 'oct', '2026-10-05')).not.toHaveProperty('unknownBalanceNote');
    const l = inconnu([oct()]);
    const avant = JSON.stringify([l, computePlan(l, '2026-10-05')]);
    transferSplits(l, '2026-10-05');
    expect(JSON.stringify([l, computePlan(l, '2026-10-05')])).toBe(avant);
  });
});

describe('[niveau 2] #817 · 15 et 17. le sens des parts de l’ordre, la part permanente, le compte clos', () => {
  const inconnu = (l: Ledger): Ledger => ({ ...l, accounts: l.accounts.map(({ openingBalance, openingDate, ...a }) => (a.id === 'livret' ? a : { ...a, openingBalance, openingDate })) }) as Ledger;
  const clos = (l: Ledger): Ledger => ({ ...l, accounts: l.accounts.map((a) => (a.id === 'livret' ? { ...a, activeTo: '2026-10-31' } : a)) });
  const lire = (l: Ledger, today: ISODate) => de(l, 'oct', today);
  const parts = (s: TransferSplit | undefined) => Object.fromEntries((s?.parts ?? []).map((p) => [p.tirelireId, [p.amount, p.advance, p.missing]]));
  const positif: PlannedFlow = {
    ...ordre(),
    action: { allocation: [{ tirelireId: 'vacances', share: { kind: 'fixed', amount: 5000 } }, { tirelireId: 'epargne', share: { kind: 'variable' } }] },
  };

  it('15. les parts fixes d’un ordre valent leur montant dans son sens, quel que soit le signe écrit (D60)', () => {
    const l = inconnu(livre([aout, temoin, oct(-40000)], [positif]));
    expect(parts(lire(l, '2026-10-05'))).toEqual({ vacances: [10000, 0, 0], epargne: [30000, 0, 10000] });
    const sansAout = inconnu(livre([temoin, oct(-50000)], [positif]));
    expect(parts(lire(sansAout, '2026-10-05'))).toEqual({ vacances: [15000, 0, 0], epargne: [35000, 0, 25000] });
    expect(() => readAlerts(sansAout, { today: '2026-10-05' })).not.toThrow();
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
});
