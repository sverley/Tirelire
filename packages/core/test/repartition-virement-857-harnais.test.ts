/**
 * Harnais d'audit de #857 : un virement importé des deux côtés n'a qu'une répartition entre les tirelires (D19, D88).
 * Composé des tests du codeur, complétés ; les numéros sont ceux du « Fait quand ». La ligne de commande et l'écran,
 * deux autres environnements, ont chacun leur fichier. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import {
  LEDGER_KEYS,
  LedgerStore,
  REPORT_BLOCKS,
  acceptTransferSplits,
  applyAutomations,
  applyBulkAction,
  applyPatchToLedger,
  bulkPreview,
  computePlan,
  correctPlannedOperation,
  divisionLevel,
  durationPeriods,
  editDivision,
  emptyPatch,
  exportBundleFor,
  findReportPattern,
  importBundle,
  indexLedger,
  keepTransferRepartition,
  leaveTransferUnallocated,
  linesAsRead,
  listedOperations,
  pairInternalTransfers,
  previewAutomations,
  readDurationTotals,
  readReport,
  readTirelireYears,
  reviewReplenishments,
  runPipeline,
  saveEntry,
  settlementBalance,
  tirelireBalance,
  tirelireComponents,
  transferRepartitionDoubts,
  transferRepartitions,
  transferSplits,
  unallocated,
  unlock,
  type Automation,
  type Id,
  type Ledger,
  type Operation,
  type SubOperation,
  type SubOperationDraft,
} from '../src/index.js';
import { resumeCopy } from '../src/copies.js';
import { livre, op, ordre } from './virement-cumule-817.js';
import { relie } from './jeu-d-essai.js';

const SQL = await initSqlJs();
const LU = '2026-10-31';
const recu = (id: Id, date: string, amount: number, plus: Partial<Operation> = {}) => op(id, date, amount, 'livret', 'VIREMENT RECU EXEMPLE', plus);
const regle = (action: Automation['action'], libelle = 'VIREMENT RECU', id = 'r1'): Automation => ({ id, rank: id, selection: { labelPattern: libelle }, action });
const part = (operationId: Id, tirelireId: Id | undefined, amount: number, plus: Partial<SubOperation> = {}): SubOperation => ({ id: `${operationId}-${tirelireId ?? 'x'}-${amount}`, operationId, share: { kind: 'fixed', amount }, ...(tirelireId ? { tirelireId } : {}), ...plus });
const fixe = (tirelireId: Id, amount: number): SubOperationDraft => ({ tirelireId, share: { kind: 'fixed', amount } });

/** Ce que portent les deux tirelires de plus que sans aucune opération, et le non affecté du livret. */
function lu(l: Ledger, date = LU) {
  const idx = indexLedger(l);
  const nu = { ...l, operations: [], subOperations: [] };
  const sans = indexLedger(nu);
  const t = (id: Id) => l.tirelires.find((x) => x.id === id)!;
  const livret = l.accounts.find((a) => a.id === 'livret')!;
  return {
    changement: ['epargne', 'vacances'].map((id) => tirelireBalance(t(id), idx, date) - tirelireBalance(t(id), sans, date)),
    surLivret: ['epargne', 'vacances'].map((id) => tirelireComponents(t(id), idx, date).get('livret') ?? 0),
    nonAffecte: unallocated(livret, l, idx, date),
  };
}
const porteuses = (l: Ledger) => [...new Set(l.subOperations.filter((s) => s.tirelireId && !s.deletedAt).map((s) => s.operationId))];
const passer = (l: Ledger) => applyPatchToLedger(l, applyAutomations(l));
const importer = (l: Ledger, ops: Operation[]) => {
  let x: Ledger = { ...l, operations: [...l.operations, ...ops] };
  runPipeline(x, '2026-01-01', '2027-12-31', (p) => (x = applyPatchToLedger(x, p)));
  return x;
};

/** Un virement de 500 € apparié : le débit le 3 octobre, le crédit le 5. */
function paire(subs: SubOperation[] = [], debit: Partial<Operation> = {}, credit: Partial<Operation> = {}, plus: Partial<Ledger> = {}): Ledger {
  const l = livre([], [], plus);
  return {
    ...l,
    operations: [
      op('debit', '2026-10-03', -50000, 'acc-principal', 'VIR EXEMPLE', { state: 'reconciled', transferAccountId: 'livret', transferOperationId: 'credit', ...debit }),
      recu('credit', '2026-10-05', 50000, { state: 'reconciled', transferAccountId: 'acc-principal', transferOperationId: 'debit', ...credit }),
    ],
    subOperations: subs,
  };
}
const verrou = { state: 'locked' as const };
const AU_DEBIT = [part('debit', 'epargne', -40000), part('debit', 'vacances', -10000)];

describe('[niveau 2] #857 A · une seule répartition se lit', () => {
  const debits = [op('aout', '2026-08-03', -25000)];
  const credits = [recu('raout', '2026-08-04', 25000)];
  const E = regle({ tirelireId: 'epargne', state: 'reconcile' });
  it.each([
    ['courant puis livret', [debits, credits], true],
    ['livret puis courant', [credits, debits], true],
    ['courant puis livret, automatisme ensuite', [debits, credits], false],
    ['livret puis courant, automatisme ensuite', [credits, debits], false],
  ] as const)('4. l’automatisme du livret : %s', (_n, lots, avant) => {
    let l = livre([], [ordre()], avant ? { automations: [E] } : {});
    for (const lot of lots) l = importer(l, [...lot]);
    if (!avant) l = passer({ ...l, automations: [E] });
    expect(l.operations.find((o) => o.id === 'aout')!.transferOperationId).toBe('raout');
    expect(lu(l)).toMatchObject({ changement: [0, 0], surLivret: [20000, 5000], nonAffecte: 0 });
    // Un second passage n'y change rien.
    expect(applyAutomations(l).operations).toEqual([]);
  });

  it.each([
    ['500 au crédit', [part('credit', 'epargne', 50000)]],
    ['300 et 200 au crédit', [part('credit', 'epargne', 30000), part('credit', 'vacances', 20000)]],
  ])('4. un fichier d’avant, verrouillé des deux côtés : %s', (_n, auCredit) => {
    const l = paire([...AU_DEBIT, ...auCredit], verrou, verrou);
    expect(lu(l)).toEqual({ changement: [0, 0], surLivret: [40000, 10000], nonAffecte: 0 });
  });

  it('4. une tirelire différente de chaque côté : celle du débit, une fois', () => {
    expect(lu(paire([part('debit', 'epargne', -50000), part('credit', 'vacances', 50000)]))).toEqual({ changement: [0, 0], surLivret: [50000, 0], nonAffecte: 0 });
  });

  it('2. la ligne verrouillée, puis celle qui rapproche une occurrence, puis le débit', () => {
    const subs = [part('debit', 'epargne', -50000), part('credit', 'vacances', 50000)];
    const cas: Array<[Partial<Operation>, Partial<Operation>, number[]]> = [
      [{}, {}, [50000, 0]],
      [{}, verrou, [0, 50000]],
      [{ plannedFlowId: 'ordre', plannedDate: '2026-10-01' }, verrou, [0, 50000]],
      [{}, { resumedOperationId: 'saisie' }, [0, 50000]],
      [{ plannedFlowId: 'ordre', plannedDate: '2026-10-01' }, { resumedOperationId: 'saisie' }, [50000, 0]],
      [verrou, verrou, [50000, 0]],
    ];
    for (const [d, c, attendu] of cas) {
      const l = paire(subs, d, c);
      for (const ops of [l.operations, [...l.operations].reverse()]) expect(lu({ ...l, operations: ops }).surLivret).toEqual(attendu);
    }
  });

  it('[niveau 1] 3. à toute date, le virement ne change aucune tirelire, et le lien d’un seul côté suffit', () => {
    const { transferOperationId: _a, ...sansLien } = op('debit', '2026-10-03', -50000, 'acc-principal', 'VIR EXEMPLE', { transferAccountId: 'livret' });
    for (const subs of [[part('credit', 'epargne', 50000)], AU_DEBIT, [...AU_DEBIT, part('credit', 'vacances', 50000)]]) {
      const l = paire(subs);
      const { transferAccountId: _b, transferOperationId: _c, ...seule } = l.operations[1]!;
      for (const x of [l, { ...l, operations: [sansLien, l.operations[1]!] }, { ...l, operations: [l.operations[0]!, seule] }])
        for (const d of ['2026-10-02', '2026-10-03', '2026-10-04', '2026-10-05', '2026-11-30']) {
          const r = lu(x, d);
          expect(r.changement).toEqual([0, 0]);
          expect(Math.abs(r.surLivret[0]! + r.surLivret[1]!)).toBeLessThanOrEqual(50000);
        }
    }
  });

  it('[niveau 1] 3. une ligne rapprochée d’une copie d’une autre source', () => {
    const l = paire([...AU_DEBIT, part('credit', 'vacances', 50000)], verrou);
    const venue = recu('credit2', '2026-10-05', 50000, { label: 'VIR RECU AUTRE SOURCE' });
    const l2 = { ...l, operations: [...l.operations, venue] };
    const apres = applyPatchToLedger(l2, resumeCopy(l2, venue, l.operations[1]!));
    expect(lu(apres)).toEqual({ changement: [0, 0], surLivret: [40000, 10000], nonAffecte: 0 });
    expect(transferRepartitions(apres).get('credit2')!.parts.map((p) => p.amount)).toEqual([40000, 10000]);
    const corrige = applyPatchToLedger(apres, editDivision(apres, 'credit2', [fixe('epargne', 30000), fixe('vacances', 20000)]));
    expect(lu(corrige)).toEqual({ changement: [0, 0], surLivret: [30000, 20000], nonAffecte: 0 });
  });

  it('5. les catégories de chaque ligne restent les siennes, à côté de la répartition de l’autre', () => {
    const cat = { categories: [{ id: 'c1', name: 'Virements', nature: 'expense' as const }, { id: 'c2', name: 'Autres', nature: 'expense' as const }] };
    const l = paire([part('credit', 'epargne', 40000), part('credit', 'vacances', 10000), part('debit', undefined, -30000, { categoryId: 'c1' }), part('debit', undefined, -20000, { categoryId: 'c2' })], {}, {}, cat);
    const lignes = [['c1', 'epargne', -30000], ['c2', 'epargne', -10000], ['c2', 'vacances', -10000]];
    expect(linesAsRead(l).get('debit')!.map((x) => [x.categoryId, x.tirelireId, x.amount])).toEqual(lignes);
    // L'éditeur ouvert sur le débit les montre de même ; enregistrées, le crédit n'a plus de part.
    const apres = applyPatchToLedger(l, editDivision(l, 'debit', divisionLevel(l, 'debit')!.parts));
    expect(porteuses(apres)).toEqual(['debit']);
    expect(linesAsRead(apres).get('debit')!.map((x) => [x.categoryId, x.tirelireId, x.amount])).toEqual(lignes);
  });

  it('5. le plan, le suivi, le Bilan sur une durée et l’année lisent la même chose, quelle que soit la ligne qui la porte', () => {
    const lire = (subs: SubOperation[]) => {
      const l = paire(subs, {}, { date: '2026-10-03' });
      const plan = computePlan(l, LU);
      const periodes = durationPeriods(l, LU, { periods: 4 });
      return JSON.stringify([lu(l), plan.transfers, plan.lines, readDurationTotals(l, periodes, LU), readTirelireYears(l, periodes, LU)]);
    };
    expect(lire([part('credit', 'epargne', 40000), part('credit', 'vacances', 10000)])).toBe(lire(AU_DEBIT));
  });

  it('5. le rapport lit la même chose, quelle que soit la ligne qui la porte', () => {
    const lire = (subs: SubOperation[]) => {
      const l = paire(subs, {}, { date: '2026-10-03' });
      return JSON.stringify(readReport(l, { ...findReportPattern(l, 'general')!, blocks: REPORT_BLOCKS.map((b) => ({ block: b.id })) }, LU).blocks);
    };
    expect(lire([part('credit', 'epargne', 40000), part('credit', 'vacances', 10000)])).toBe(lire(AU_DEBIT));
  });

  it('1 et 5. un renflouement porté par le débit se lit comme quand un seul relevé est importé', () => {
    const l = paire([part('debit', 'epargne', -50000, { replenishment: 'internal' })]);
    const seul = { ...l, operations: [l.operations[0]!] };
    const octobre = durationPeriods(l, LU, { periods: 1 });
    expect(reviewReplenishments(l, octobre)).toEqual(reviewReplenishments(seul, octobre));
  });

  it('5. un compte tiers : la part d’une tirelire placée chez lui ne se règle pas, portée par l’une ou l’autre ligne', () => {
    for (const subs of [[part('debit', 'epargne', -20000)], [part('credit', 'epargne', 20000)]]) {
      const l = paire(subs);
      const tiers = l.accounts.find((a) => a.id === 'livret')!;
      expect(settlementBalance(tiers, l, indexLedger(l), LU)).toBe(-30000);
    }
  });
});

describe('[niveau 2] #857 B · les gestes', () => {
  it('6 et 7. chaque ligne montre la répartition dans son signe ; corriger depuis l’autre la corrige, une seule ligne la porte', () => {
    const l = paire(AU_DEBIT, verrou);
    const r = transferRepartitions(l);
    expect(r.get('debit')!.parts.map((p) => p.amount)).toEqual([-40000, -10000]);
    expect(r.get('credit')!.parts.map((p) => p.amount)).toEqual([40000, 10000]);
    expect(r.get('credit')!.note).toContain('ses deux lignes');
    // Rouvrir l'autre ligne la montre, sans identifiant ; l'enregistrer telle quelle ne déplace rien.
    const vues = divisionLevel(l, 'credit')!.parts;
    expect(vues).toEqual([fixe('epargne', 40000), fixe('vacances', 10000)]);
    expect(lu(applyPatchToLedger(l, editDivision(l, 'credit', vues))).surLivret).toEqual([40000, 10000]);
    const apres = applyPatchToLedger(l, editDivision(l, 'credit', [fixe('epargne', 30000), fixe('vacances', 20000)]));
    expect(porteuses(apres)).toEqual(['credit']);
    expect(lu(apres)).toEqual({ changement: [0, 0], surLivret: [30000, 20000], nonAffecte: 0 });
    expect(divisionLevel(apres, 'debit')!.parts).toEqual([fixe('epargne', -30000), fixe('vacances', -20000)]);
  });

  it('7. un pourcentage vu de l’autre côté ne déplace pas un centime', () => {
    const l = paire([{ id: 'p', operationId: 'debit', share: { kind: 'percent', pct: 50 }, tirelireId: 'epargne' }, { id: 'v', operationId: 'debit', share: { kind: 'variable' }, tirelireId: 'vacances' }], { amount: -50001 }, { amount: 50001 });
    const avant = lu(l).surLivret;
    expect(lu(applyPatchToLedger(l, editDivision(l, 'credit', divisionLevel(l, 'credit')!.parts))).surLivret).toEqual(avant);
  });

  it('7 et 9. retirer toute tirelire laisse le virement non affecté, et aucun automatisme n’y revient ; la catégorie de l’autre ligne reste', () => {
    const cat = { categories: [{ id: 'c1', name: 'Virements', nature: 'expense' as const }] };
    const l = paire([...AU_DEBIT, part('credit', undefined, 50000, { categoryId: 'c1' })], {}, {}, { ...cat, automations: [regle({ tirelireId: 'epargne' }), regle({ tirelireId: 'vacances', state: 'lock' }, 'VIR EXEMPLE', 'r2')] });
    const vide = applyPatchToLedger(l, editDivision(l, 'debit', []));
    expect(vide.operations.map((o) => o.state)).toEqual(['locked', 'locked']);
    expect(vide.subOperations.map((s) => s.categoryId)).toEqual(['c1']);
    expect(lu(passer(vide))).toEqual({ changement: [0, 0], surLivret: [0, 0], nonAffecte: 50000 });
    // Déverrouiller la rend aux automatismes.
    expect(lu(passer({ ...vide, operations: vide.operations.map((o) => (o.id === 'debit' ? unlock(o) : o)) })).surLivret).toEqual([0, 50000]);
  });

  it('9 et 10. après une correction, l’automatisme classe l’autre ligne sans toucher aux tirelires, même s’il verrouille', () => {
    const cat = { categories: [{ id: 'c1', name: 'Virements', nature: 'expense' as const, tirelireId: 'vacances' }] };
    for (const [ligne, autre, libelle, signe] of [['credit', 'debit', 'VIR EXEMPLE', 1], ['debit', 'credit', 'VIREMENT RECU', -1]] as const) {
      const l0 = paire([], {}, {}, { ...cat, automations: [regle({ categoryId: 'c1', state: 'lock', oneOff: true }, libelle)] });
      const l = applyPatchToLedger(l0, editDivision(l0, ligne, [fixe('epargne', signe * 50000)]));
      const d = previewAutomations(l).find((x) => x.operation.id === autre)!;
      expect(d.after).toMatchObject({ allocation: [{ categoryId: 'c1', share: { kind: 'variable' } }], uncountedTirelires: ['vacances'], state: 'locked', oneOff: true });
      expect(transferRepartitions(l).get(autre)!.uncountedTirelireIds).toEqual(['vacances']);
      const apres = passer(l);
      expect(porteuses(apres)).toEqual([ligne]);
      expect(lu(apres).surLivret).toEqual([50000, 0]);
      expect(transferRepartitionDoubts(apres)).toEqual([]);
    }
  });

  it('10. sans répartition sur l’autre ligne, la tirelire de l’automatisme compte', () => {
    expect(lu(passer(paire([], {}, {}, { automations: [regle({ tirelireId: 'epargne' })] }))).surLivret).toEqual([50000, 0]);
  });

  it('8. l’action groupée, sur une ligne ou les deux, laisse une seule répartition, et l’aperçu la montre', () => {
    for (const cibles of [['debit'], ['credit'], ['debit', 'credit']])
      for (const subs of [[], AU_DEBIT, [part('credit', 'vacances', 50000)]]) {
        const l = paire(subs);
        const apres = applyPatchToLedger(l, applyBulkAction(l, cibles, { tirelireId: 'epargne' }));
        expect(porteuses(apres)).toEqual([cibles[0]]);
        expect(lu(apres)).toEqual({ changement: [0, 0], surLivret: [50000, 0], nonAffecte: 0 });
        for (const p of bulkPreview(l, cibles, { tirelireId: 'epargne' })) expect(p.repartition!.parts.map((x) => [x.tirelireId, Math.abs(x.amount)])).toEqual([['epargne', 50000]]);
      }
  });

  it('8 et 9. une action groupée sans tirelire, depuis l’autre ligne, garde la répartition et la met à l’abri des automatismes', () => {
    const l = paire([part('debit', 'epargne', -50000)], {}, {}, { automations: [regle({ tirelireId: 'vacances' }, 'VIR EXEMPLE')] });
    const apres = passer(applyPatchToLedger(l, applyBulkAction(l, ['credit'], { oneOff: true })));
    expect(lu(apres).surLivret).toEqual([50000, 0]);
  });

  it('8 et 9. valider une répartition, ou la laisser non affectée : une seule à la fin, sans automatisme qui y revienne', () => {
    const octobre = (a: Automation): Automation => ({ ...a, selection: { ...a.selection, dateFrom: '2026-10-01' } });
    const E = octobre(regle({ tirelireId: 'epargne', state: 'reconcile' }));
    const V = octobre(regle({ tirelireId: 'vacances', state: 'reconcile' }, 'VIR LIVRET', 'r2'));
    const l0 = livre([op('aout', '2026-08-03', -25000), op('temoin', '2026-10-20', -1000, 'acc-principal', 'CARTE BOULANGERIE'), op('oct', '2026-10-03', -50000)]);
    const l1 = importer(l0, [recu('roct', '2026-10-05', 50000)]);
    const s = transferSplits(l1, LU).find((x) => x.operationId === 'oct')!;
    expect(s).toBeDefined();
    const v = acceptTransferSplits(l1, ['oct'], LU);
    if (!v.ok) throw new Error(v.message);
    const valide = applyPatchToLedger(l1, v.patch);
    const avant = lu(valide);
    expect(lu(passer({ ...valide, automations: [E, V] }))).toEqual(avant);
    const n = leaveTransferUnallocated(l1, 'oct', LU);
    if (!n.ok) throw new Error(n.message);
    const laisse = applyPatchToLedger(l1, n.patch);
    expect(lu(passer({ ...laisse, automations: [E, V] }))).toEqual(lu(laisse));
  });

  it('[niveau 0] 11. une ventilation d’une version plus récente sur l’autre ligne : chaque geste refuse, et rien n’est écrit', () => {
    const neuve = { fromNewer: { x: 1 } };
    const l = paire([{ ...part('debit', 'epargne', -50000), ...neuve }]);
    expect(() => editDivision(l, 'credit', [fixe('vacances', 50000)])).toThrow(/version plus récente/);
    const p = applyBulkAction(l, ['credit'], { tirelireId: 'vacances' });
    expect([p.operations, p.subOperations, p.removedSubOperations, p.protegees]).toEqual([[], [], [], ['debit']]);
    const deux = paire([{ ...part('debit', 'epargne', -50000), ...neuve }, part('credit', 'vacances', 50000)], verrou, verrou);
    expect(transferRepartitionDoubts(deux)).toHaveLength(1);
    expect(keepTransferRepartition(deux, 'credit')).toMatchObject({ ok: false, message: expect.stringMatching(/version plus récente/) });
    // « Valider » et « Laisser non affecté », sur un virement dont l'autre ligne porte cette ventilation.
    const l0 = livre([op('aout', '2026-08-03', -25000), op('temoin', '2026-10-20', -1000, 'acc-principal', 'CARTE BOULANGERIE'), op('oct', '2026-10-03', -50000)]);
    const l1 = importer(l0, [recu('roct', '2026-10-05', 50000)]);
    const l2: Ledger = { ...l1, subOperations: [...l1.subOperations, { ...part('roct', 'epargne', 10000), ...neuve }, ...(l1.subOperations.some((s) => s.operationId === 'oct') ? [] : [part('oct', 'vacances', -10000)])], operations: l1.operations.map((o) => (o.id === 'oct' ? { ...o, plannedFlowId: 'ordre', plannedDate: '2026-10-01', state: 'reconciled' as const } : o)) };
    expect(transferRepartitions(l2).get('oct')!.carrierId).toBe('oct');
    const sans: Ledger = { ...l2, subOperations: l2.subOperations.map(({ fromNewer: _n, ...s }) => s) };
    expect([acceptTransferSplits(sans, ['oct'], LU).ok, leaveTransferUnallocated(sans, 'oct', LU).ok]).toEqual([true, true]);
    expect(acceptTransferSplits(l2, ['oct'], LU)).toMatchObject({ ok: false, message: expect.stringMatching(/version plus récente/) });
    expect(leaveTransferUnallocated(l2, 'oct', LU).ok).toBe(false);
  });

  it('7. ouvrir l’autre ligne montre aussi ce que la répartition laisse sans tirelire : l’enregistrer telle quelle ne déplace rien', () => {
    const cat = { categories: [{ id: 'c1', name: 'Frais', nature: 'expense' as const }] };
    const l = paire([part('debit', undefined, -10000, { categoryId: 'c1' }), { id: 'v', operationId: 'debit', share: { kind: 'variable' }, tirelireId: 'epargne' }], verrou, {}, cat);
    expect(lu(l).surLivret).toEqual([40000, 0]);
    expect(lu(applyPatchToLedger(l, editDivision(l, 'credit', divisionLevel(l, 'credit')!.parts))).surLivret).toEqual([40000, 0]);
  });

  it('7. de même par la Saisie, sur la seconde ligne d’un virement prévu corrigé', () => {
    const l0 = livre([]);
    const l = applyPatchToLedger(l0, correctPlannedOperation(l0, 'ordre', '2026-10-01', -25000, '2026-10-02'));
    const arrivee = l.operations.find((o) => o.accountId === 'livret')!;
    expect(lu(l).surLivret).toEqual([20000, 5000]);
    const r = saveEntry(l, { accountId: 'livret', date: arrivee.date, label: arrivee.label, nature: 'transfer', amount: 25000, tirelireId: 'vacances', transferAccountId: 'acc-principal' }, arrivee.id);
    if (!r.ok) throw new Error(r.message);
    const apres = applyPatchToLedger(l, { ...emptyPatch(), ...r.ecriture });
    expect(lu(apres)).toEqual({ changement: [0, 0], surLivret: [0, 25000], nonAffecte: 0 });
    expect(porteuses(apres)).toEqual([arrivee.id]);
  });

  it('7. la Saisie qui fait de l’une des deux lignes une dépense, ou un virement vers un autre compte, défait le virement', () => {
    const l = paire([part('debit', 'epargne', -50000)], { ...verrou, origin: 'manual' });
    const saisie = (plus: Partial<Parameters<typeof saveEntry>[1]>) => {
      const r = saveEntry(l, { accountId: 'acc-principal', date: '2026-10-03', label: 'VIR EXEMPLE', nature: 'expense', amount: 50000, tirelireId: 'vacances', ...plus }, 'debit');
      if (!r.ok) throw new Error(r.message);
      return applyPatchToLedger(l, { ...emptyPatch(), ...r.ecriture });
    };
    // Une dépense de 500 € sort de sa tirelire, que l'autre ligne ait été importée ou non.
    expect(lu(saisie({})).changement).toEqual([0, -50000]);
    // Dirigé vers un autre compte, il ne dit plus rien des 500 € reçus sur le livret : ils y sont non affectés.
    expect(transferRepartitions(saisie({ nature: 'transfer', transferAccountId: 'joint' })).get('credit')).toBeUndefined();
  });

  it('9. le lien posé d’un seul côté : l’automatisme n’y revient pas davantage', () => {
    const l0 = paire([], { state: 'untreated' }, {}, { automations: [regle({ tirelireId: 'vacances', state: 'lock' }, 'VIR EXEMPLE')] });
    const l = { ...l0, operations: l0.operations.map((o) => { if (o.id !== 'debit') return o; const { transferAccountId: _a, transferOperationId: _b, ...nue } = o; return nue; }) };
    const apres = applyPatchToLedger(l, editDivision(l, 'credit', [fixe('epargne', 50000)]));
    expect(lu(passer(apres)).surLivret).toEqual([50000, 0]);
  });

  it('8 et 10. ni un automatisme qui verrouille, ni « ponctuelle » sur l’autre ligne, ne changent la répartition retenue', () => {
    const subs = [...AU_DEBIT, part('credit', 'epargne', 50000)];
    const reprise = { plannedFlowId: 'ordre', plannedDate: '2026-10-01' };
    const l = paire(subs, reprise, verrou, { automations: [regle({ state: 'lock' }, 'VIR EXEMPLE')] });
    expect(lu(l).surLivret).toEqual([50000, 0]);
    expect(lu(passer(l)).surLivret).toEqual([50000, 0]);
    expect(lu(applyPatchToLedger(l, applyBulkAction(l, ['debit'], { oneOff: true }))).surLivret).toEqual([50000, 0]);
  });
});

describe('[niveau 2] #857 C · deux répartitions décidées', () => {
  const doute = () => paire([...AU_DEBIT, part('credit', 'epargne', 50000)], verrou, verrou);
  it('12. le doute se montre dans « Non traitées » ; garder l’une retire l’autre et le lève', () => {
    const l = doute();
    const [d] = transferRepartitionDoubts(l);
    expect(d).toMatchObject({ keptId: 'debit', sides: [{ operationId: 'debit' }, { operationId: 'credit' }] });
    expect(listedOperations(l, { filter: 'untreated', today: LU }).map((o) => o.id).sort()).toEqual(['credit', 'debit']);
    for (const [id, attendu] of [['debit', [40000, 10000]], ['credit', [50000, 0]]] as const) {
      const r = keepTransferRepartition(l, id);
      if (!r.ok) throw new Error(r.message);
      const apres = applyPatchToLedger(l, r.patch);
      expect(porteuses(apres)).toEqual([id]);
      expect(lu(apres).surLivret).toEqual(attendu);
      expect(transferRepartitionDoubts(apres)).toEqual([]);
      expect(keepTransferRepartition(apres, id).ok).toBe(false);
    }
  });

  it('12. ni les mêmes montants, ni un simple automatisme ne font un doute ; un rapprochement, si', () => {
    const memes = [part('credit', 'epargne', 40000), part('credit', 'vacances', 10000)];
    expect(transferRepartitionDoubts(paire([...AU_DEBIT, ...memes], verrou, verrou))).toEqual([]);
    const autre = [...AU_DEBIT, part('credit', 'epargne', 50000)];
    expect(transferRepartitionDoubts(paire(autre, verrou))).toEqual([]);
    const reprise = { plannedFlowId: 'ordre', plannedDate: '2026-10-01' };
    expect(transferRepartitionDoubts(paire(autre, reprise, verrou))).toHaveLength(1);
    expect(transferRepartitionDoubts(paire(autre, reprise, verrou, { automations: [regle({ tirelireId: 'epargne' }, 'VIR EXEMPLE')] }))).toEqual([]);
  });

  it('[niveau 1] 13. deux appareils répartissent chacun leur ligne : les mêmes soldes des deux côtés, et l’écart se voit', async () => {
    let temps = Date.UTC(2026, 11, 1);
    const now = () => (temps += 1000);
    for (const subs of [[], AU_DEBIT])
      for (const premier of ['a', 'b']) {
        const base = paire(subs);
        const s = await relie({ sqlJs: SQL, siteId: 'fabrique', now });
        for (const k of LEDGER_KEYS) for (const r of base[k] as never[]) s.upsert(k, r);
        const bytes = s.export();
        const [a, b] = await Promise.all(['a', 'b'].map((x) => relie({ sqlJs: SQL, bytes, siteId: `appareil-${x}`, verifier: true, now })));
        const poser = (st: LedgerStore, id: Id, drafts: SubOperationDraft[]) => {
          const p = editDivision(st.load(), id, drafts);
          for (const o of p.operations) st.upsert('operations', o);
          for (const x of p.subOperations) st.upsert('subOperations', x);
          for (const x of p.removedSubOperations ?? []) st.remove('subOperations', x);
        };
        const gestes = [() => poser(a!, 'debit', [fixe('epargne', -30000), fixe('vacances', -20000)]), () => poser(b!, 'credit', [fixe('vacances', 50000)])];
        for (const g of premier === 'a' ? gestes : [...gestes].reverse()) g();
        const [deA, deB] = [exportBundleFor(a!, undefined, 'A'), exportBundleFor(b!, undefined, 'B')].map((x) => JSON.parse(JSON.stringify(x)));
        const conflits = [...importBundle(b!, deA).conflicts, ...importBundle(a!, deB).conflicts];
        const [la, lb] = [a!.load(), b!.load()];
        expect(lu(la)).toEqual(lu(lb));
        expect(lu(la).changement).toEqual([0, 0]);
        expect(lu(la).nonAffecte).toBe(0);
        expect(transferRepartitions(la).get('debit')!.parts).toEqual(transferRepartitions(lb).get('debit')!.parts);
        expect(conflits.length + transferRepartitionDoubts(la).length).toBeGreaterThan(0);
      }
  });

  it('[niveau 1] 13. appariées après coup : les deux appareils lisent la même répartition, et le doute se voit', async () => {
    let temps = Date.UTC(2026, 11, 1);
    const now = () => (temps += 1000);
    for (const premier of ['a', 'b']) {
      // Chaque ligne désigne le compte de l'autre, sans être encore appariée.
      const base: Ledger = { ...livre([], []), operations: [op('debit', '2026-10-03', -50000, 'acc-principal', 'VIR EXEMPLE', { transferAccountId: 'livret' }), recu('credit', '2026-10-04', 50000, { transferAccountId: 'acc-principal' })] };
      const s = await relie({ sqlJs: SQL, siteId: 'fabrique', now });
      for (const k of LEDGER_KEYS) for (const r of base[k] as never[]) s.upsert(k, r);
      const bytes = s.export();
      const [a, b] = await Promise.all(['a', 'b'].map((x) => relie({ sqlJs: SQL, bytes, siteId: `appareil-${x}`, verifier: true, now })));
      const ecrire = (st: LedgerStore, p: ReturnType<typeof editDivision>) => {
        for (const o of p.operations) st.upsert('operations', o);
        for (const x of p.subOperations) st.upsert('subOperations', x);
        for (const x of p.removedSubOperations ?? []) st.remove('subOperations', x);
      };
      const echanger = () => {
        const [deA, deB] = [exportBundleFor(a!, undefined, 'A'), exportBundleFor(b!, undefined, 'B')].map((x) => JSON.parse(JSON.stringify(x)));
        importBundle(b!, deA);
        importBundle(a!, deB);
      };
      const gestes = [() => ecrire(a!, editDivision(a!.load(), 'debit', [fixe('epargne', -30000), fixe('vacances', -20000)])), () => ecrire(b!, editDivision(b!.load(), 'credit', [fixe('vacances', 50000)]))];
      for (const g of premier === 'a' ? gestes : [...gestes].reverse()) g();
      echanger();
      ecrire(a!, pairInternalTransfers(a!.load()));
      echanger();
      const [la, lb] = [a!.load(), b!.load()];
      for (const l of [la, lb]) {
        expect(lu(l)).toEqual({ changement: [0, 0], surLivret: [30000, 20000], nonAffecte: 0 });
        expect(transferRepartitionDoubts(l)).toMatchObject([{ keptId: 'debit' }]);
      }
    }
  });
});
