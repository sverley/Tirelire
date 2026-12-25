/** Tests du codeur de #877 : la répartition dans le geste qui écrit un virement, au cœur. Données inventées (D84). */
import { describe, expect, it } from 'vitest';
import {
  acceptInternalTransfer,
  acceptTransferGesture,
  acceptTransferSplit,
  applyPatchToLedger,
  bulkTransferPlan,
  computePlan,
  confirmTransferAccount,
  countedLines,
  designateTransfer,
  indexLedger,
  leaveTransferUnallocated,
  resetOperation,
  transferDoubts,
  transferGestureSplit,
  transferRepartitions,
  transferSplits,
  unallocated,
  unlockedTransferSplit,
  type Id,
  type Ledger,
  type Patch,
  type SubOperation,
  type TransferSplit,
  type TransferSplitChoice,
} from '../src/index.js';
import { CHARGES, JOUR, PRINCIPAL, complement, divers, livre, op, recu, retour } from './repartition-confirmation-877.js';

const parts = (s: TransferSplit | undefined) => s && Object.fromEntries(s.parts.map((p) => [p.tirelireId, p.amount]));
const portees = (l: Ledger, id: Id) => Object.fromEntries(countedLines(l.operations.find((o) => o.id === id)!, l.subOperations).filter((x) => x.tirelireId).map((x) => [x.tirelireId!, x.amount]));
const lire = (l: Ledger, id: Id) => l.operations.find((o) => o.id === id)!;
const nonAffecte = (l: Ledger) => unallocated(l.accounts.find((a) => a.id === CHARGES)!, l, indexLedger(l), JOUR);
const aRamener = (l: Ledger) => (computePlan(l, JOUR).transfers.find((t) => t.accountId === CHARGES)?.orders ?? []).reduce((s, o) => s + (o.back ?? 0), 0);
const sansIds = (l: Ledger) => [l.operations.map((o) => (o.origin === 'manual' ? { ...o, id: '' } : o)), l.subOperations.map((s) => ({ ...s, id: '' }))];
const ecrire = (l: Ledger, g: Patch, id: Id, choix?: TransferSplitChoice): Ledger => {
  const r = acceptTransferGesture(l, g, id, JOUR, choix);
  if (!r.ok) throw new Error(r.message);
  return applyPatchToLedger(l, r.patch);
};
/** L'opération écrite comme ce virement sans être verrouillée, puis répartie (point 6). */
const commeSansVerrou = (l: Ledger, id: Id): Ledger => {
  const w = { ...l, operations: l.operations.map((o) => (o.id === id ? { ...o, state: 'reconciled' as const, transferAccountId: CHARGES } : o)) };
  const r = acceptTransferSplit(w, id, JOUR);
  if (!r.ok) throw new Error(r.message);
  return applyPatchToLedger(w, r.patch);
};

describe('[niveau 4] #877 · un geste', () => {
  const l = livre();
  const confirmer = confirmTransferAccount(l, 'retour', CHARGES);

  it('8 et 11. rien avant le geste ; le confirmer montre « Eau » 180 €, « Assurance » 0 €', () => {
    expect(transferSplits(l, JOUR)).toEqual([]);
    const s = transferGestureSplit(l, confirmer, 'retour', JOUR)!;
    expect(parts(s)).toEqual({ eau: 18000, assurance: 0 });
    expect([s.parts[0]!.toReturn, s.unallocated, s.takenBack]).toEqual([18000, 0, { fromUnallocated: 0, uncovered: 0 }]);
  });

  it('6 et 11. validé : verrouillée, 180 € pour « Eau », plus rien de non affecté ni à ramener', () => {
    const w = ecrire(l, confirmer, 'retour');
    expect(lire(w, 'retour')).toMatchObject({ state: 'locked', transferAccountId: CHARGES });
    expect([portees(w, 'retour'), nonAffecte(w), aRamener(w)]).toEqual([{ eau: 18000 }, 0, 0]);
    expect(sansIds(w)).toEqual(sansIds(commeSansVerrou(l, 'retour')));
    expect(transferSplits(w, JOUR)).toEqual([]);
  });

  it('5, 11 et 18. laissé non affecté : −180 € et 180 € à ramener ; rien ne se repropose avant une remise à zéro', () => {
    const w = applyPatchToLedger(l, confirmer);
    expect([nonAffecte(w), aRamener(w), transferSplits(w, JOUR)]).toEqual([-18000, 18000, []]);
    const w2 = { ...w, operations: w.operations.map((o) => (o.id === 'retour' ? { ...o, state: 'reconciled' as const } : o)) };
    const laisse = leaveTransferUnallocated(w2, 'retour', JOUR);
    expect(laisse.ok && sansIds(applyPatchToLedger(w2, laisse.patch))).toEqual(sansIds(w));
    // Le même compte, désigné de nouveau, ne change rien et n'interroge pas.
    expect(transferGestureSplit(w, designateTransfer(w, 'retour', CHARGES), 'retour', JOUR)).toBeUndefined();
    const zero = applyPatchToLedger(w, resetOperation(w, 'retour'));
    expect(transferDoubts(zero).map((d) => d.operationId)).toContain('retour');
  });

  it('5. corrigée ; une part refusée n’écrit rien', () => {
    expect(portees(ecrire(l, confirmer, 'retour', { parts: [{ tirelireId: 'eau', amount: 10000 }] }), 'retour')).toEqual({ eau: 10000 });
    const r = acceptTransferGesture(l, confirmer, 'retour', JOUR, { parts: [{ tirelireId: 'eau', amount: 19000 }] });
    expect(r).toMatchObject({ ok: false, message: expect.stringContaining('dépass') });
  });

  it('12 et 13. facture non classée, solde inconnu : mêmes phrases que #823', () => {
    const geste = (x: Ledger) => transferGestureSplit(x, confirmTransferAccount(x, 'retour', CHARGES), 'retour', JOUR)!;
    const sansFacture = geste(livre([retour], { facture: false }));
    expect(parts(sansFacture)).toEqual({ eau: 6000, assurance: 12000 });
    expect(sansFacture.beyondReturnNote).toMatch(/se lira de nouveau comme à virer/);
    const inconnu = geste(livre([retour], { soldeConnu: false }));
    expect(parts(inconnu)).toEqual({ eau: 18000, assurance: 0 });
    expect(inconnu.unknownBalanceNote).toMatch(/n’est pas connu/);
  });

  it('14. un débit désigné à la main, ou apparié depuis l’une ou l’autre ligne', () => {
    const d = livre([complement]);
    const s = transferGestureSplit(d, designateTransfer(d, 'complement', CHARGES), 'complement', JOUR)!;
    expect([parts(s), s.parts.map((p) => p.advance)]).toEqual([{ eau: 9000, assurance: 6000 }, [9000, 6000]]);
    const p = livre([complement, recu]);
    const paire = acceptInternalTransfer(p, { debitId: 'complement', creditId: 'recu' });
    for (const ligne of ['complement', 'recu']) {
      expect(parts(transferGestureSplit(p, paire, ligne, JOUR))).toEqual({ eau: 9000, assurance: 6000 });
      const w = ecrire(p, paire, ligne);
      expect([lire(w, 'complement'), lire(w, 'recu')]).toMatchObject([{ state: 'locked', transferOperationId: 'recu' }, { state: 'locked', transferOperationId: 'complement' }]);
      const lues = transferRepartitions(w);
      expect([lues.get('complement')!.parts, lues.get('recu')!.parts].map((x) => x.map((y) => Math.abs(y.amount)))).toEqual([[9000, 6000], [9000, 6000]]);
    }
  });

  it('3. verrouillée avec une part : pas interrogée ; sans part, corriger son compte l’interroge', () => {
    const part: SubOperation = { id: 's', operationId: 'complement', tirelireId: 'eau', share: { kind: 'variable' } };
    const avec = livre([{ ...complement, state: 'locked' }]);
    const l1 = { ...avec, subOperations: [...avec.subOperations, part] };
    expect(transferGestureSplit(l1, designateTransfer(l1, 'complement', CHARGES), 'complement', JOUR)).toBeUndefined();
    const autre: Ledger = { ...avec, accounts: [...avec.accounts, { id: 'autre', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2026-08-01' }] };
    const mal = applyPatchToLedger(autre, designateTransfer(autre, 'complement', 'autre'));
    expect(parts(transferGestureSplit(mal, designateTransfer(mal, 'complement', CHARGES), 'complement', JOUR))).toEqual({ eau: 9000, assurance: 6000 });
  });

  it('16. sans tirelire, ou vers un compte qui n’en héberge pas, rien ne se propose', () => {
    const u5 = livre([retour, complement, recu], { tirelires: false });
    expect(transferGestureSplit(u5, confirmTransferAccount(u5, 'retour', CHARGES), 'retour', JOUR)).toBeUndefined();
    expect(transferGestureSplit(u5, acceptInternalTransfer(u5, { debitId: 'complement', creditId: 'recu' }), 'recu', JOUR)).toBeUndefined();
    expect(bulkTransferPlan(u5, ['retour'], CHARGES, new Set(), JOUR).distributed).toBeUndefined();
  });

  it('#514. un retour confirmé se lit comme non verrouillé, de la même fonction', () => {
    const w = applyPatchToLedger(l, confirmer);
    expect(unlockedTransferSplit(w, 'retour', JOUR)).toEqual(transferGestureSplit(l, confirmer, 'retour', JOUR));
    expect(unlockedTransferSplit(ecrire(l, confirmer, 'retour'), 'retour', JOUR)).toBeUndefined();
  });
});

describe('[niveau 4] #877 · plusieurs', () => {
  const l = livre([retour, divers]);
  const unAUn = (x: Ledger, ids: Id[]) => ids.reduce((w, id) => {
    const g = confirmTransferAccount(w, id, CHARGES);
    return transferGestureSplit(w, g, id, JOUR) ? ecrire(w, g, id) : applyPatchToLedger(w, g);
  }, x);
  const splits = (p: ReturnType<typeof bulkTransferPlan>) => Object.fromEntries(p.lines.map((x) => [x.operationId, parts(x.split)]));

  it('9, 10 et 15. le premier « Eau », le second « Assurance » ; le premier décoché, le second « Eau »', () => {
    const p = bulkTransferPlan(l, ['retour', 'divers'], CHARGES, new Set(), JOUR);
    expect(splits(p)).toEqual({ retour: { eau: 18000, assurance: 0 }, divers: { eau: 0, assurance: 5000 } });
    if (!p.distributed?.ok) throw new Error('refusé');
    expect(sansIds(applyPatchToLedger(l, p.distributed.patch))).toEqual(sansIds(unAUn(l, ['retour', 'divers'])));
    expect(splits(bulkTransferPlan(l, ['retour', 'divers'], CHARGES, new Set(['retour']), JOUR))).toEqual({ retour: undefined, divers: { eau: 5000, assurance: 0 } });
    expect(p.patch).toEqual(bulkTransferPlan(l, ['retour', 'divers'], CHARGES).patch);
  });

  it('10. allégé pour la durée, l’aperçu reste celui des gestes un à un, des répartitions attendant et l’autre côté importé', () => {
    const attente = op('attente', '2026-10-05', -3000, 'VIR INST PETIT', PRINCIPAL, { state: 'reconciled', transferAccountId: CHARGES });
    const autres = Array.from({ length: 12 }, (_, i) => op(`x${i}`, `2026-09-${10 + i}`, -1000 - i, `CARTE MAGASIN ${i}`));
    const enFace = op('en-face', '2026-10-15', -18000, 'VIR EMIS', CHARGES);
    const m = livre([retour, divers, attente, ...autres, enFace]);
    const p = bulkTransferPlan(m, ['divers', 'retour'], CHARGES, new Set(), JOUR);
    if (!p.distributed?.ok) throw new Error('refusé');
    const w = applyPatchToLedger(m, p.distributed.patch);
    expect(sansIds(w)).toEqual(sansIds(unAUn(m, ['retour', 'divers'])));
    expect(lire(w, 'retour').transferOperationId).toBe('en-face');
    expect(lire(w, 'attente')).toBe(lire(m, 'attente'));
  });
});
