/**
 * Harnais d'audit de #756, composé des tests du codeur et complété : le matelas au cœur, sur l'exemple chiffré de #633, au centime. Le format et
 * la ligne de commande : `matelas-756-formats-harnais.test.ts` ; l'écran : `apps/web/test/matelas-756-ecran-harnais.test.ts`. Foyer inventé (D84).
 *
 * Niveau 2 (D83) : des règles de décision — D98, D29, D06, D96.
 */
import { describe, expect, it } from 'vitest';
import {
  acceptAdjustments, applyMatch, applyPatchToLedger, attachCharge, computePlan, correctPlannedOperation, dateProposals, emptyLedger, euros, indexLedger, needRoundingIn, newNeedPanel, readAlerts, readBuffers,
  readRealProposals, refuseAdjustment, resumeEntry, saveNeedPanel, simulateAdjustments, tirelireBalance, tirelireTimeline, writeAdjustment, countedLines, proposalKey, cushionProposal, withPlannedOperations,
  type Ledger, type Need, type Operation, type PlannedFlow,
} from '../src/index.js';

const M = (interval: number, anchorDate: string) => ({ interval, unit: 'month' as const, anchorDate });
const MATELAS: Need = { id: 'mat', tirelireId: 'ch', kind: 'buffer', amount: euros(180), periodicity: M(12, '2026-01-01'), priority: 15 };

/** Le foyer de #633 : `ouverture`, ce que « Charges » porte au 1er janvier 2026 ; `sans`, sans matelas ni rattachement. */
function foyer(ouverture = 300, sans = false): Ledger {
  const l = emptyLedger({ periodStartDay: 1, orderRounding: euros(1) });
  l.accounts.push({ id: 'acc-principal', name: 'Courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-01-01' });
  l.accounts.push({ id: 'liv', name: 'Livret', kind: 'epargne', openingBalance: euros(2000), openingDate: '2026-01-01' });
  l.categories.push({ id: 'assur', name: 'Assurances', nature: 'expense' });
  l.tirelires.push({ id: 'ch', name: 'Charges', placement: [{ accountId: 'liv', share: { kind: 'variable' } }], openingBalances: [{ accountId: 'liv', amount: euros(ouverture) }], openingDate: '2026-01-01' });
  l.needs.push({ id: 'elec', tirelireId: 'ch', kind: 'dueDate', name: 'Électricité', amount: euros(240), periodicity: M(2, '2026-02-05'), priority: 10 });
  l.needs.push({ id: 'eau', tirelireId: 'ch', kind: 'dueDate', name: 'Eau', amount: euros(600), periodicity: M(12, '2026-09-10'), priority: 10 });
  if (!sans) l.needs.push({ ...MATELAS });
  const flux = (f: Partial<PlannedFlow> & Pick<PlannedFlow, 'id' | 'name' | 'kind' | 'amount' | 'periodicity'>) => l.plannedFlows.push({ accountId: 'acc-principal', dateWindowDays: 5, ...f });
  flux({ id: 'f-rev', name: 'Salaire', kind: 'income', amount: euros(3000), periodicity: M(1, '2026-01-01') });
  flux({ id: 'f-elec', name: 'Électricité', kind: 'dueDate', amount: euros(-240), periodicity: M(2, '2026-02-05'), action: { tirelireId: 'ch' } });
  flux({ id: 'f-eau', name: 'Eau', kind: 'dueDate', amount: euros(-600), periodicity: M(12, '2026-09-10'), action: { tirelireId: 'ch' } });
  flux({ id: 'f-ass', name: 'Assurance', kind: 'fixedCharge', amount: euros(-40), periodicity: M(1, '2026-01-08'), action: { categoryId: 'assur' }, ...(sans ? {} : { bufferTirelireId: 'ch' }) });
  return l;
}
/** Une opération importée qui rapproche l'occurrence de ce flux. */
function payer(l: Ledger, flowId: string, date: string, montant: number, extra: Partial<Operation> = {}): Ledger {
  const id = `op-${flowId}-${date}`;
  l.operations.push({ id, accountId: 'acc-principal', origin: 'imported', date, label: flowId, normalizedLabel: flowId, amount: euros(-montant), state: 'untreated', ...extra });
  return applyPatchToLedger(l, applyMatch(l, { operationId: id, flowId, expectedDate: date, expectedAmount: 0, score: 1, auto: true, reasons: [] }));
}
const lignes = (l: Ledger, id: string) => {
  const op = l.operations.find((o) => o.id === id)!;
  return countedLines(op, l.subOperations.filter((s) => s.operationId === id && !s.deletedAt)).map((x) => [x.amount / 100, x.tirelireId, x.categoryId]);
};
const deuxDepassements = () => payer(payer(foyer(), 'f-elec', '2026-02-05', 310), 'f-ass', '2026-03-08', 46);
const manques = (l: Ledger, today: string) => {
  const plan = readAlerts(l, { today, count: 12 }, ['dueDateShortfall']);
  return plan.map((a) => [a.needId, a.dueDate, a.amount / 100]);
};
type AdjustmentTarget = Parameters<typeof writeAdjustment>[0];
const ecrire = (l: Ledger, faire: (d: AdjustmentTarget) => void): Ledger => {
  const next = structuredClone(l) as unknown as Record<string, Array<{ id: string }>>;
  faire({
    upsert: (k: string, row: { id: string }) => {
      const t = next[k]!;
      const i = t.findIndex((x) => x.id === row.id);
      if (i < 0) t.push(row);
      else t[i] = row;
    },
    remove: (k: string, id: string) => {
      next[k] = next[k]!.filter((x) => x.id !== id);
    },
  } as unknown as AdjustmentTarget);
  return next as unknown as Ledger;
};

describe('[niveau 2] #633 · 1 — déclarer un matelas', () => {
  it('se déclare par son montant pour l’année ; un second en vigueur le même jour est refusé en le disant', () => {
    const ici = { ledger: foyer(), asOf: '2026-03-10' };
    const form = { ...newNeedPanel('2026-01-01'), kind: 'buffer' as const, amount: euros(180) };
    const vide = foyer(300, true);
    const r = saveNeedPanel({ id: 'mat', tirelireId: 'ch' }, { ...form, priority: 0 }, { ledger: vide, asOf: '2026-03-10' });
    expect(r).toEqual({ ok: true, row: MATELAS });
    const second = saveNeedPanel({ id: 'autre', tirelireId: 'ch' }, form, ici);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.message).toMatch(/« Charges » porte déjà un matelas/);
    // Après la fin du premier, un autre se déclare.
    ici.ledger.needs.find((n) => n.id === 'mat')!.activeTo = '2026-06-30';
    expect(saveNeedPanel({ id: 'autre', tirelireId: 'ch' }, { ...form, activeFrom: '2026-07-01' }, ici).ok).toBe(true);
    for (const amount of [0, undefined]) expect(saveNeedPanel({ id: 'x', tirelireId: 'ch' }, { ...form, amount }).ok).toBe(false);
  });
});

describe('[niveau 2] #633 · 2 — le budget', () => {
  it('compte 40 € de charge fixe, 120 € et 50 € d’échéances et 15 € de matelas sur sa ligne : marge de 2 775 €', () => {
    const plan = computePlan(foyer(), '2026-03-01');
    expect(plan.totals.fixedCharges).toBe(euros(40));
    expect(plan.lines.map((x) => [x.name, x.kind, x.requested])).toEqual([['Eau', 'dueDate', euros(50)], ['Électricité', 'dueDate', euros(120)], ['Matelas', 'buffer', euros(15)]]);
    expect(plan.totals.margin).toBe(euros(2775));
    expect(plan.transfers.find((t) => t.accountId === 'liv')!.permanent).toBe(euros(185));
  });
  it('le total de l’année : 2 520 € de charges, 180 € de matelas, 2 700 € en tout', () => {
    expect(readBuffers(foyer(), '2026-03-01').year).toEqual({ charges: euros(2520), buffer: euros(180), total: euros(2700) });
  });
});

describe('[niveau 2] #633 · 3 et #756 · 2, 3 — la charge fixe rattachée et son dépassement', () => {
  it('46 € pour 40 prévus : 6 € à la tirelire, la catégorie du flux partout ; 38 € : rien', () => {
    expect(lignes(payer(foyer(), 'f-ass', '2026-03-08', 46), 'op-f-ass-2026-03-08')).toEqual([[-40, undefined, 'assur'], [-6, 'ch', 'assur']]);
    expect(lignes(payer(foyer(), 'f-ass', '2026-03-08', 38), 'op-f-ass-2026-03-08')).toEqual([[-38, undefined, 'assur']]);
  });
  it('sans matelas en vigueur à la date de l’occurrence, l’opération compte entière sur le compte ; part arrêtée, le dépassement se prend', () => {
    const l = foyer();
    l.needs.find((n) => n.id === 'mat')!.activeFrom = '2026-04-01';
    expect(lignes(payer(l, 'f-ass', '2026-03-08', 46), 'op-f-ass-2026-03-08')).toEqual([[-46, undefined, 'assur']]);
    const arrete = foyer();
    arrete.needs.find((n) => n.id === 'mat')!.monthlyAmount = 0;
    expect(lignes(payer(arrete, 'f-ass', '2026-03-08', 46), 'op-f-ass-2026-03-08')).toEqual([[-40, undefined, 'assur'], [-6, 'ch', 'assur']]);
  });
  it('une opération verrouillée ne se reventile pas', () => {
    expect(lignes(payer(foyer(), 'f-ass', '2026-03-08', 46, { state: 'locked' }), 'op-f-ass-2026-03-08')).toEqual([[-46, undefined, 'assur']]);
  });
  it('un flux divisé garde sa division sous le montant prévu', () => {
    const l = foyer();
    l.categories.push({ id: 'frais', name: 'Frais', nature: 'expense' });
    l.plannedFlows.find((f) => f.id === 'f-ass')!.action = { allocation: [{ categoryId: 'frais', share: { kind: 'fixed', amount: euros(-10) } }, { categoryId: 'assur', share: { kind: 'variable' } }] };
    expect(lignes(payer(l, 'f-ass', '2026-03-08', 46), 'op-f-ass-2026-03-08')).toEqual([[-10, undefined, 'frais'], [-30, undefined, 'assur'], [-6, 'ch', 'assur']]);
  });
  it.each([[46, 47, 7], [38, 46, 6], [46, 38, 0]])('une saisie de %d € qui corrige l’occurrence, puis l’opération de %d € qui la reprend : %d € à la tirelire', (saisie, banque, pris) => {
    let l = foyer();
    l = applyPatchToLedger(l, correctPlannedOperation(l, 'f-ass', '2026-03-08', euros(-saisie), '2026-03-08'));
    const entree = l.operations.at(-1)!;
    l.operations.push({ id: 'b', accountId: 'acc-principal', origin: 'imported', date: '2026-03-09', label: 'B', normalizedLabel: 'B', amount: euros(-banque), state: 'untreated' });
    l = applyPatchToLedger(l, resumeEntry(l, 'b', entree.id));
    const pris_ = lignes(l, 'b').filter((x) => x[1] === 'ch').reduce((s, x) => s - (x[0] as number), 0);
    expect(pris_).toBe(pris);
    expect(lignes(l, 'b').reduce((s, x) => s + (x[0] as number), 0)).toBe(-banque);
  });
  it('rattacher ou détacher laisse les opérations déjà rapprochées telles quelles', () => {
    const l = payer(foyer(), 'f-ass', '2026-03-08', 46);
    const avant = structuredClone(l.subOperations);
    const r = attachCharge(l, 'f-ass', undefined);
    expect(r.ok && 'bufferTirelireId' in r.row).toBe(false);
    expect(r.ok).toBe(true);
    expect(l.subOperations).toEqual(avant);
  });
  it('seule une charge fixe qui compte directement au budget se rattache', () => {
    const l = foyer(300, true);
    expect(attachCharge(l, 'f-ass', 'ch')).toMatchObject({ ok: true, row: { bufferTirelireId: 'ch' } });
    expect(attachCharge(l, 'f-elec', 'ch')).toMatchObject({ ok: false, message: expect.stringMatching(/pas une charge fixe/) });
    l.categories[0]!.tirelireId = 'ch';
    expect(attachCharge(l, 'f-ass', 'ch')).toMatchObject({ ok: false, message: expect.stringMatching(/déjà payée par une tirelire/) });
    const m = foyer(300, true);
    m.plannedFlows.find((f) => f.id === 'f-ass')!.action = { tirelireId: 'ch' };
    expect(attachCharge(m, 'f-ass', 'ch')).toMatchObject({ ok: false, message: expect.stringMatching(/déjà payée par une tirelire/) });
  });
});

describe('[niveau 2] #633 · 4 et 8 — ce que le matelas retient', () => {
  it('180 €, puis 110 € après l’électricité à 310 €, puis 119 € le 8 mars ; 76 € absorbés, les deux dépassements nommés', () => {
    expect(readBuffers(foyer(), '2026-02-04').buffers[0]!.held).toBe(euros(180));
    const l = deuxDepassements();
    expect(readBuffers(l, '2026-02-05').buffers[0]!.held).toBe(euros(110));
    const lu = readBuffers(l, '2026-03-08');
    expect(lu.buffers[0]).toMatchObject({ held: euros(119), cap: euros(180), part: euros(15), stopped: false });
    expect(lu.buffers[0]!.absorbed.total).toBe(euros(76));
    expect(lu.buffers[0]!.absorbed.overruns.map((o) => [o.name, o.date, o.amount])).toEqual([['Électricité', '2026-02-05', euros(70)], ['Assurance', '2026-03-08', euros(6)]]);
    expect(lu.held).toBe(euros(119));
  });
  it('le total de tous les matelas se lit à part des objectifs', () => {
    const l = deuxDepassements();
    l.tirelires.push({ id: 'aut', name: 'Autre', placement: [], openingBalances: [{ accountId: 'liv', amount: euros(500) }], openingDate: '2026-01-01' });
    l.needs.push({ id: 'obj', tirelireId: 'aut', kind: 'goal', name: 'Projet', monthlyAmount: euros(20), amount: euros(400), priority: 30 }, { ...MATELAS, id: 'mat2', tirelireId: 'aut', amount: euros(60) });
    expect(readBuffers(l, '2026-03-08').held).toBe(euros(119 + 60));
  });
  it('la somme de ce que retiennent les besoins est le solde de la tirelire, et le matelas ne dépasse jamais 180 €', () => {
    const l = deuxDepassements();
    const idx = indexLedger(l);
    for (const s of tirelireTimeline(l.tirelires[0]!, idx, '2027-12-01')) {
      const mat = s.needs.find((x) => x.needId === 'mat')!;
      expect(mat.held).toBeLessThanOrEqual(euros(180));
      expect(mat.held).toBeGreaterThanOrEqual(0);
    }
    const mars = tirelireTimeline(l.tirelires[0]!, idx, '2026-03-01').find((s) => s.period.start === '2026-03-01')!;
    expect(mars.needs.reduce((s, x) => s + x.held, 0)).toBe(mars.balanceBefore);
    expect(tirelireBalance(l.tirelires[0]!, idx, '2026-03-08')).toBe(euros(539));
  });
});

describe('[niveau 2] #633 · 5 — le manque', () => {
  it('après les deux dépassements, aucun manque, quelle que soit la date de lecture', () => {
    const l = deuxDepassements();
    for (const today of ['2026-03-08', '2026-04-02', '2026-06-15', '2026-08-15', '2026-10-01']) expect(manques(l, today), today).toEqual([]);
  });
  it('la même sans matelas, ouverte avec 150 € : 26 € manquent le 5 octobre', () => {
    // Sans matelas, les 6 € de l'assurance ne sont à la tirelire que si l'utilisateur les y met.
    let l = payer(payer(foyer(150, true), 'f-elec', '2026-02-05', 310), 'f-ass', '2026-03-08', 46);
    l = { ...l, subOperations: l.subOperations.map((s) => (s.operationId === 'op-f-ass-2026-03-08' ? { ...s, share: { kind: 'fixed' as const, amount: euros(-40) } } : s)) };
    l.subOperations.push({ id: 'six', operationId: 'op-f-ass-2026-03-08', share: { kind: 'variable' }, tirelireId: 'ch', categoryId: 'assur' });
    expect(manques(l, '2026-08-15')).toEqual([['elec', '2026-10-05', 26]]);
  });
  it('sans matelas ni geste sur les 6 €, ils restent au compte : 20 € manquent (ajouté par l’auditeur)', () => {
    expect(manques(payer(payer(foyer(150, true), 'f-elec', '2026-02-05', 310), 'f-ass', '2026-03-08', 46), '2026-08-15')).toEqual([['elec', '2026-10-05', 20]]);
  });
  it('électricité d’avril à 480 € : matelas vide, aucun manque ; à 560 € : 46 € manquent le 5 octobre', () => {
    const a480 = payer(deuxDepassements(), 'f-elec', '2026-04-05', 480);
    expect(readBuffers(a480, '2026-04-05').buffers[0]!.held).toBe(0);
    expect(manques(a480, '2026-04-05')).toEqual([]);
    expect(manques(a480, '2026-08-15')).toEqual([]);
    expect(manques(payer(deuxDepassements(), 'f-elec', '2026-04-05', 560), '2026-08-15')).toEqual([['elec', '2026-10-05', 46]]);
  });
  it('aucune provision ne se dit « à sa cible » à cause de l’argent du matelas', () => {
    const l = foyer(330);
    for (const today of ['2026-02-10', '2026-05-10', '2026-08-15', '2026-10-10', '2027-02-10']) expect(dateProposals(l, today).provisionAtTarget, today).toEqual([]);
  });
  it('un report qui libère laisse à la tirelire la cible de ses échéances et le plafond du matelas (ajouté par l’auditeur)', () => {
    const l = foyer(2000);
    l.tirelires[0]!.rollover = [{ mode: 'none' }];
    const fevrier = tirelireTimeline(l.tirelires[0]!, indexLedger(l), '2026-02-01').find((s) => s.period.start === '2026-02-01')!;
    expect(fevrier.balanceBefore).toBe(euros(240 + 600 + 180));
  });
});

describe('[niveau 2] #633 · 6 et #756 · 6 — plein, puis entamé', () => {
  const lire = (l: Ledger, today: string) => readRealProposals(l, today, ['bufferFull', 'bufferSpent']);
  const sansDepassement = () => payer(foyer(330), 'f-elec', '2026-02-05', 240);
  const accepter = (l: Ledger, today: string) => {
    const [p] = lire(l, today);
    const a = acceptAdjustments(l, today, [proposalKey(p!.subject)]);
    return ecrire(l, (d) => a.writes.forEach((w) => writeAdjustment(d, w)));
  };
  it('ouvert avec 330 € : lu en février, propose d’arrêter la part à partir de mars ; acceptée, 0 € au budget et 15 € de moins à l’ordre', () => {
    const l = foyer(330);
    expect(lire(l, '2026-01-15')).toEqual([]);
    const [p] = lire(l, '2026-02-10');
    // Aucune autre proposition ne lit l'argent du matelas (ajouté par l'auditeur).
    expect(readRealProposals(l, '2026-02-10').map((x) => x.code)).toEqual(['bufferFull']);
    expect(p).toMatchObject({ code: 'bufferFull', from: '2026-03-01', cruise: euros(15), held: euros(180), target: euros(180) });
    expect(p!.options.map((o) => o.label)).toEqual(['Arrêter la part', 'Refuser']);
    const essai = simulateAdjustments(l, '2026-02-10', [proposalKey(p!.subject)]);
    expect(essai.orders[0]!.periods.map((x) => x.before - x.after)).toEqual([euros(15), euros(15), euros(15)]);
    const apres = accepter(l, '2026-02-10');
    const mars = computePlan(apres, '2026-03-01');
    expect(mars.lines.find((x) => x.kind === 'buffer')?.requested ?? 0).toBe(0);
    expect(mars.transfers.find((t) => t.accountId === 'liv')!.permanent).toBe(euros(170));
    expect(apres.needs.filter((n) => n.kind === 'buffer').map((n) => [n.amount, n.monthlyAmount, n.activeTo])).toEqual([[euros(180), undefined, '2026-02-28'], [euros(180), 0, undefined]]);
    // Répondue, elle se lit encore jusqu'à la fin de la période, puis plus.
    expect(lire(apres, '2026-02-20').map((x) => x.answer?.response)).toEqual(['accepted']);
    expect(lire(apres, '2026-03-10')).toEqual([]);
  });
  it('part arrêtée, électricité d’avril à 310 € : 140 € retenus ; lu en juin, propose de reprendre 15 € à partir de juillet', () => {
    const l = payer(accepter(sansDepassement(), '2026-02-10'), 'f-elec', '2026-04-05', 310);
    expect(readBuffers(l, '2026-04-05').buffers[0]).toMatchObject({ held: euros(140), stopped: true, part: 0 });
    expect(lire(l, '2026-05-10')).toEqual([]);
    const [p] = lire(l, '2026-06-10');
    expect(p).toMatchObject({ code: 'bufferSpent', part: euros(15), held: euros(140), missing: euros(40), from: '2026-07-01' });
    const apres = accepter(l, '2026-06-10');
    expect(computePlan(apres, '2026-07-01').lines.find((x) => x.kind === 'buffer')!.requested).toBe(euros(15));
    expect('monthlyAmount' in apres.needs.at(-1)!).toBe(false);
  });
  it('entamé de moins que le pas d’arrondi des ordres : rien', () => {
    const l = payer(accepter(sansDepassement(), '2026-02-10'), 'f-elec', '2026-04-05', 310);
    l.settings.orderRounding = euros(50);
    expect(lire(l, '2026-06-10')).toEqual([]);
  });
  it('refusée, elle porte sa réponse et ne propose plus que d’y revenir', () => {
    const l = foyer(330);
    const w = refuseAdjustment(l, '2026-02-10', { kind: 'bufferFull', needId: 'mat' });
    expect(w.answer).toMatchObject({ id: 'ajustement:bufferFull:mat', response: 'refused', magnitude: euros(15) });
    l.adjustmentAnswers.push(w.answer);
    expect(lire(l, '2026-04-10').map((p) => [p.answer?.response, p.options.map((o) => o.label)])).toEqual([['refused', ['Revenir sur le refus']]]);
  });
});

describe('[niveau 2] #756 · 4 — le reste d’arrondi', () => {
  it('100,00 € par an : douze parts de 8,33 € et 0,04 € dans la période de l’occurrence, hors de l’ordre', () => {
    const l = foyer();
    const n = l.needs.find((x) => x.id === 'mat')!;
    n.amount = euros(100);
    const annee = Array.from({ length: 12 }, (_, i) => computePlan(l, `2026-${String(i + 1).padStart(2, '0')}-01`));
    const parts = annee.map((p) => p.lines.find((x) => x.kind === 'buffer')!.requested);
    expect(parts).toEqual([837, ...Array<number>(11).fill(833)]);
    expect(parts.reduce((s, x) => s + x, 0)).toBe(euros(100));
    expect(new Set(annee.map((p) => p.transfers.find((t) => t.accountId === 'liv')!.permanent)).size).toBe(1);
    expect(needRoundingIn({ ...n, monthlyAmount: 0 }, annee[0]!.period)).toBe(0);
  });
});

describe('[niveau 2] #756 · 5 — quand l’argent manque', () => {
  /** Une marge de `marge` € sous un coussin nul, avec un objectif et un budget à côté. */
  const serre = (salaire: number) => {
    const l = foyer();
    l.plannedFlows.find((f) => f.id === 'f-rev')!.amount = euros(salaire);
    l.tirelires.push({ id: 'viv', name: 'Vivre', placement: [], openingBalances: [], openingDate: '2026-01-01' });
    l.needs.push({ id: 'cou', tirelireId: 'viv', kind: 'recurring', name: 'Courses', amount: euros(100), periodicity: M(1, '2026-01-01'), priority: 20 }, { id: 'obj', tirelireId: 'viv', kind: 'goal', name: 'Projet', monthlyAmount: euros(50), priority: 30 });
    return l;
  };
  const coupes = (l: Ledger) => cushionProposal(computePlan(l, '2026-03-01'))!.cuts.map((c) => [c.needName, c.proposedCruise / 100]);
  it('la marge sous le coussin baisse l’objectif, le budget, puis le matelas ; jamais les échéances', () => {
    expect(coupes(serre(300))).toEqual([['Projet', 0], ['Courses', 75]]);
    expect(coupes(serre(220))).toEqual([['Projet', 0], ['Courses', 0], ['Matelas', 10]]);
  });
  it.each([[220, euros(120), undefined], [210, euros(180), 0]])('salaire de %d € : le montant pour l’année devient %d, la part %s', (salaire, amount, monthly) => {
    const l = serre(salaire);
    const p = readRealProposals(l, '2026-02-10', ['cushionCut']).find((x) => x.code === 'cushionCut')!;
    const a = acceptAdjustments(l, '2026-02-10', [proposalKey(p.subject)]);
    const mat = a.ledger.needs.filter((n) => n.kind === 'buffer').at(-1)!;
    expect([mat.amount, mat.monthlyAmount]).toEqual([amount, monthly]);
  });
});

// Les retours du premier tour d'audit : une tirelire nue, un matelas et les charges qu'on lui donne.
function nu(ouverture: number, matelas = 180): Ledger {
  const l = emptyLedger({ periodStartDay: 1, orderRounding: euros(1) });
  l.accounts.push({ id: 'acc-principal', name: 'Courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-01-01' });
  l.tirelires.push({ id: 'ch', name: 'Charges', placement: [], openingBalances: [{ accountId: 'acc-principal', amount: euros(ouverture) }], openingDate: '2026-01-01' });
  l.needs.push({ ...MATELAS, amount: euros(matelas) });
  return l;
}
function charge(l: Ledger, id: string, montant: number, mois: number, date: string, kind: PlannedFlow['kind'] = 'dueDate'): void {
  if (kind === 'dueDate') l.needs.push({ id, tirelireId: 'ch', kind: 'dueDate', name: id, amount: euros(montant), periodicity: M(mois, date), priority: 10 });
  l.plannedFlows.push({ id: `f-${id}`, name: id, kind, accountId: 'acc-principal', amount: euros(-montant), periodicity: M(mois, date), dateWindowDays: 5, ...(kind === 'dueDate' ? { action: { tirelireId: 'ch' } } : { bufferTirelireId: 'ch' }) });
}
/** Une dépense de la tirelire que rien ne rapproche. */
function depense(l: Ledger, date: string, montant: number): string {
  const id = `op-${date}-${montant}`;
  l.operations.push({ id, accountId: 'acc-principal', origin: 'imported', date, label: id, normalizedLabel: id, amount: euros(-montant), state: 'untreated' });
  l.subOperations.push({ id: `s-${id}`, operationId: id, share: { kind: 'variable' }, tirelireId: 'ch' });
  return id;
}
const retenu = (l: Ledger, today: string) => readBuffers(l, today).buffers[0]!.held;
/** Ce que les échéances devraient avoir se lit par ce que le matelas retient : assez grand, il prend tout le reste du solde prévu. */
const reserve = (l: Ledger, today: string) => tirelireBalance(l.tirelires[0]!, indexLedger(withPlannedOperations(l, today, today).ledger), today) - retenu(l, today);

describe('[niveau 2] #633 · 4 et 8 — le matelas retient entre zéro et son plafond', () => {
  it('seul besoin, deux parts de 15 € et 60 € de dépassement : 0 € retenu, 30 € absorbés, le déficit au solde', () => {
    let l = nu(0);
    charge(l, 'ass', 40, 1, '2026-01-08', 'fixedCharge');
    l.operations.push({ id: 'o', accountId: 'acc-principal', origin: 'imported', date: '2026-02-08', label: 'o', normalizedLabel: 'o', amount: euros(-100), state: 'untreated' });
    l = applyPatchToLedger(l, applyMatch(l, { operationId: 'o', flowId: 'f-ass', expectedDate: '2026-02-08', expectedAmount: 0, score: 1, auto: true, reasons: [] }));
    const lu = readBuffers(l, '2026-02-08');
    expect([lu.buffers[0]!.held, lu.held, lu.buffers[0]!.absorbed.total]).toEqual([0, 0, euros(30)]);
    const idx = indexLedger(l);
    expect(tirelireBalance(l.tirelires[0]!, idx, '2026-02-08')).toBe(euros(-30));
    for (const s of tirelireTimeline(l.tirelires[0]!, idx, '2026-12-01')) for (const x of s.needs) expect(x.held).toBeGreaterThanOrEqual(0);
  });
});

describe('[niveau 2] #633 · 4 — une dépense ne paie qu’une échéance, la plus proche', () => {
  const deux = () => {
    const l = nu(2000, 9000);
    charge(l, 'elec', 240, 2, '2026-02-05');
    charge(l, 'eau', 600, 12, '2026-02-10');
    return l;
  };
  it('600 € le 13 février paient l’eau du 10, pas l’électricité du 5, qui reste réservée ; 240 € de plus la paient', () => {
    const l = deux();
    depense(l, '2026-02-13', 600);
    // L'eau suivante, dans un an : 600 € moins les dotations de 50 € qui restent, douze en février, onze en mars.
    expect(reserve(l, '2026-02-13')).toBe(euros(240));
    expect(reserve(l, '2026-03-02')).toBe(euros(240 + 50));
    depense(l, '2026-02-14', 240);
    expect(reserve(l, '2026-02-14')).toBe(euros(240 - 2 * 120));
  });
  it('une dépense rapprochée paie la sienne, et ne laisse que l’autre à celle que rien ne rapproche', () => {
    let l = deux();
    l.operations.push({ id: 'e', accountId: 'acc-principal', origin: 'imported', date: '2026-02-09', label: 'e', normalizedLabel: 'e', amount: euros(-240), state: 'untreated' });
    l = applyPatchToLedger(l, applyMatch(l, { operationId: 'e', flowId: 'f-elec', expectedDate: '2026-02-05', expectedAmount: 0, score: 1, auto: true, reasons: [] }));
    depense(l, '2026-02-06', 600);
    expect(reserve(l, '2026-02-13')).toBe(0);
  });
  it('échéance mensuelle du 5 : une dépense du 20 février n’en paie qu’une, celle du 5 mars, la plus proche ; payée le 6 mars, elle lui laisse celle de février', () => {
    const l = nu(2000, 9000);
    charge(l, 'men', 120, 1, '2026-02-05');
    depense(l, '2026-02-20', 120);
    expect(reserve(l, '2026-02-20')).toBe(euros(120));
    expect(reserve(l, '2026-03-05')).toBe(0);
    depense(l, '2026-03-06', 120);
    expect(reserve(l, '2026-02-20')).toBe(0);
    expect(reserve(l, '2026-03-05')).toBe(euros(120));
    expect(reserve(l, '2026-03-06')).toBe(0);
  });
});
