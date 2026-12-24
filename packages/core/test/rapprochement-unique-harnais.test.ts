/**
 * Harnais d'audit de #481 — « Une occurrence ou une saisie n'est rapprochée qu'une fois » (D12, D88).
 * Côté cœur ; l'écran Opérations : `apps/web/test/rapprochement-unique-ecran-harnais.test.ts`.
 *
 * Composé après le codage (auditeur.md, étape 2) : les tests du codeur, retenus tels quels, un par
 * phrase du « Fait quand » (points 1 à 4 ; le point 5 les nomme : deux opérations pour la même occurrence
 * importées dans l'un et l'autre ordre, deux instances fusionnées puis le choix et la convergence). Tous au
 * niveau 2 (D83) : une règle métier, D12 et D88, qui donnerait un résultat faux, l'usage restant possible.
 * Besoin sans entrée du registre : pas de témoin rouge exigé. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import {
  LedgerStore,
  accountBalance,
  applyBulkOccurrence,
  applyMatch,
  applyPatchToLedger,
  bulkOccurrencePlan,
  correctPlannedOperation,
  doublesRapprochements,
  emptyLedger,
  euros,
  flowOccurrences,
  freeOccurrence,
  memoryTransportPair,
  occurrenceIndex,
  proposeMatches,
  resumeEntry,
  resumeOccurrence,
  runPipeline,
  runSync,
  trancherDoubleRapprochement,
  undoResumption,
  type Ledger,
  type Operation,
  type Patch,
  type PlannedFlow,
} from '../src/index.js';
import { relie } from './jeu-d-essai.js';

const CC = 'cc';

function loyer(): PlannedFlow {
  return { id: 'f-loyer', name: 'Loyer', kind: 'fixedCharge', accountId: CC, amount: -euros(700), periodicity: { interval: 1, unit: 'month', anchorDate: '2026-10-05' }, dateWindowDays: 3, labelPattern: 'LOYER' };
}
function op(o: Partial<Operation> & Pick<Operation, 'id' | 'date' | 'amount'>): Operation {
  const label = o.label ?? 'LOYER';
  return { accountId: CC, origin: 'imported', label, normalizedLabel: label, state: 'untreated', ...o };
}
function budget(...ops: Operation[]): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: CC, name: 'Compte courant', kind: 'principal', openingBalance: euros(2000), openingDate: '2026-09-30' });
  l.plannedFlows.push(loyer());
  l.operations.push(...ops);
  return l;
}
const lire = (l: Ledger, id: string) => l.operations.find((o) => o.id === id)!;
const prises = (l: Ledger) => l.operations.filter((o) => o.plannedFlowId).map((o) => o.id).sort();
const jouer = (l: Ledger, p: Patch) => applyPatchToLedger(l, p);
const pipeline = (l: Ledger, from = '2026-10-01', to = '2026-10-31') => {
  let cur = l;
  runPipeline(l, from, to, (p) => (cur = jouer(cur, p)));
  return cur;
};

describe('[niveau 2] #481 · 1. le geste qui rapprocherait ce qui l\'est déjà est refusé, en le disant', () => {
  // X rapproche l'occurrence du 5 octobre ; Y la rapprocherait.
  const x = op({ id: 'x', date: '2026-10-05', amount: -euros(700), state: 'reconciled', plannedFlowId: 'f-loyer', plannedDate: '2026-10-05' });
  const y = op({ id: 'y', date: '2026-10-06', amount: -euros(700) });
  const proposition = { operationId: 'y', flowId: 'f-loyer', expectedDate: '2026-10-05', expectedAmount: -euros(700), score: 1, auto: false, reasons: [] as string[] };

  it('accepter une proposition affichée avant : rien ne change, et la raison nomme celle qui rapproche', () => {
    const l = budget(x, y);
    const avant = JSON.stringify(l);
    const p = applyMatch(l, proposition);
    expect(p.operations).toEqual([]);
    expect(p.subOperations).toEqual([]);
    expect(p.refus).toHaveLength(1);
    expect(p.refus![0]!.operationId).toBe('y');
    expect(p.refus![0]!.rapprocheuse).toMatchObject({ id: 'x', date: '2026-10-05', label: 'LOYER', amount: -euros(700) });
    expect(p.refus![0]!.message).toMatch(/5 oct\. 2026.*LOYER.*700/);
    expect(JSON.stringify(jouer(l, p))).toBe(avant);
  });

  it('choisir à la main l\'occurrence pour une opération', () => {
    const l = budget(x, y);
    const p = resumeOccurrence(l, 'y', 'f-loyer', '2026-10-05');
    expect(p.operations).toEqual([]);
    expect(p.refus![0]!.rapprocheuse.id).toBe('x');
  });

  it('pour plusieurs à la fois : seules celles dont l\'occurrence est déjà rapprochée sont refusées', () => {
    const z = op({ id: 'z', date: '2026-11-05', amount: -euros(700) });
    const l = budget(y, z);
    const apercu = bulkOccurrencePlan(l, ['y', 'z'], 'f-loyer');
    expect(apercu.every((o) => o.occurrence)).toBe(true);
    // Entre l'aperçu et « Appliquer », x rapproche l'occurrence d'octobre.
    const apres = jouer(l, { operations: [x], subOperations: [] });
    const p = applyBulkOccurrence(apres, ['y', 'z'], 'f-loyer', apercu);
    expect(p.operations.map((o) => o.id)).toEqual(['z']);
    expect(p.refus!.map((r) => r.operationId)).toEqual(['y']);
    expect(p.refus![0]!.rapprocheuse.id).toBe('x');
  });

  it('rapprocher une saisie déjà rapprochée', () => {
    const saisie = op({ id: 's', origin: 'manual', label: 'Loyer saisi', date: '2026-10-05', amount: -euros(700), state: 'locked' });
    const a = op({ id: 'a', date: '2026-10-05', amount: -euros(700), resumedOperationId: 's', state: 'reconciled', label: 'VIREMENT PROPRIETAIRE' });
    const b = op({ id: 'b', date: '2026-10-06', amount: -euros(700), label: 'AUTRE' });
    const l = budget(saisie, a, b);
    const p = resumeEntry(l, 'b', 's');
    expect(p.operations).toEqual([]);
    expect(p.refus![0]!.rapprocheuse).toMatchObject({ id: 'a', label: 'VIREMENT PROPRIETAIRE' });
  });

  it('corriger ou masquer une opération prévue déjà rapprochée', () => {
    const l = budget(x);
    for (const montant of [-euros(650), 0]) {
      const p = correctPlannedOperation(l, 'f-loyer', '2026-10-05', montant, '2026-10-05');
      expect(p.operations).toEqual([]);
      expect(p.refus![0]!.rapprocheuse.id).toBe('x');
    }
    expect(correctPlannedOperation(l, 'f-loyer', '2026-11-05', -euros(650), '2026-11-05').operations).toHaveLength(1);
  });
});

describe('[niveau 2] #481 · 2. à l\'import, l\'ordre ne fait rien remplacer', () => {
  const premiere = op({ id: 'x', date: '2026-10-05', amount: -euros(700) });
  const seconde = op({ id: 'y', date: '2026-10-08', amount: -euros(700) });

  it('même relevé, dans l\'un et l\'autre ordre : une seule rapproche l\'occurrence, la mieux notée', () => {
    for (const ops of [[premiere, seconde], [seconde, premiere]]) {
      const apres = pipeline(budget(...ops));
      expect(prises(apres)).toEqual(['x']);
      expect(lire(apres, 'y').plannedFlowId).toBeUndefined();
    }
  });

  it('même relevé, notes proches : rien n\'est rapproché d\'office, chacune se propose ; dès que l\'une rapproche, l\'autre disparaît', () => {
    const y2 = op({ id: 'y', date: '2026-10-06', amount: -euros(700) });
    for (const ops of [[premiere, y2], [y2, premiere]]) {
      const l = pipeline(budget(...ops));
      expect(prises(l)).toEqual([]);
      const propositions = proposeMatches(l, '2026-10-01', '2026-10-31');
      expect(propositions.map((p) => p.operationId).sort()).toEqual(['x', 'y']);
      const suivante = jouer(l, applyMatch(l, propositions.find((p) => p.operationId === 'y')!));
      expect(prises(suivante)).toEqual(['y']);
      expect(proposeMatches(suivante, '2026-10-01', '2026-10-31')).toEqual([]);
      // Accepter ensuite celle de x, affichée avant : refusé.
      const refus = applyMatch(suivante, propositions.find((p) => p.operationId === 'x')!);
      expect(refus.operations).toEqual([]);
      expect(refus.refus![0]!.rapprocheuse.id).toBe('y');
    }
  });

  it('deux imports successifs : la première importée garde l\'occurrence', () => {
    const apres1 = pipeline(budget(premiere));
    expect(prises(apres1)).toEqual(['x']);
    const apres2 = pipeline({ ...apres1, operations: [...apres1.operations, seconde] });
    expect(prises(apres2)).toEqual(['x']);
    // Même ordre inverse : la seconde datée, importée la première, la garde.
    const b1 = pipeline(budget(seconde));
    const b2 = pipeline({ ...b1, operations: [...b1.operations, premiere] });
    expect(prises(b2)).toEqual(['y']);
  });

  it('deux opérations bancaires pour une même saisie : l\'une la rapproche, l\'autre est refusée', () => {
    const saisie = op({ id: 's', origin: 'manual', label: 'Loyer saisi', date: '2026-10-05', amount: -euros(700), state: 'locked', plannedFlowId: 'f-loyer', plannedDate: '2026-10-05' });
    const l = budget(saisie, premiere, seconde);
    const propositions = proposeMatches(l, '2026-10-01', '2026-10-31');
    expect(propositions.every((p) => p.resumedOperationId === 's')).toBe(true);
    const un = jouer(l, applyMatch(l, propositions[0]!));
    const autre = propositions.find((p) => p.operationId !== propositions[0]!.operationId);
    if (autre) expect(applyMatch(un, autre).refus).toHaveLength(1);
    expect(un.operations.filter((o) => o.resumedOperationId === 's')).toHaveLength(1);
  });
});

describe('[niveau 2] #481 · 3 et 4. le double rapprochement se lit sur l\'état, rien ne dépend de l\'ordre', () => {
  const x = op({ id: 'x', date: '2026-10-05', amount: -euros(700), state: 'reconciled', plannedFlowId: 'f-loyer', plannedDate: '2026-10-05' });
  const y = op({ id: 'y', date: '2026-10-06', amount: -euros(690), state: 'reconciled', plannedFlowId: 'f-loyer', plannedDate: '2026-10-05' });

  it('il se lit, quel que soit l\'ordre des lignes ; chaque opération compte pour son montant, l\'occurrence ne compte pas', () => {
    const l = budget(x, y);
    const r = { ...l, operations: [...l.operations].reverse() };
    for (const g of [l, r]) {
      const d = doublesRapprochements(g);
      expect(d).toHaveLength(1);
      expect(d[0]!.occurrence).toMatchObject({ flowId: 'f-loyer', date: '2026-10-05' });
      expect(d[0]!.operations.map((o) => o.id)).toEqual(['x', 'y']);
      expect(freeOccurrence(occurrenceIndex(g), 'f-loyer', '2026-10-05')).toBeUndefined();
    }
    const vue = (g: Ledger) => ({
      occ: flowOccurrences(g, g.plannedFlows[0]!, '2026-10-01', '2026-11-30', '2026-11-30'),
      solde: accountBalance(g.accounts[0]!, g, '2026-12-31'),
      props: proposeMatches(g, '2026-10-01', '2026-11-30'),
    });
    expect(vue(r)).toEqual(vue(l));
    expect(vue(l).solde).toBe(euros(2000) - euros(700) - euros(690));
    expect(vue(l).occ[0]).toMatchObject({ status: 'pointee', operationId: 'x' });
  });

  it('deux instances qui ont rapproché chacune la leur, fusionnées : le signal paraît ; le choix converge', async () => {
    const SQL = await initSqlJs();
    const a = await relie({ sqlJs: SQL, siteId: 'A' });
    const b = await relie({ sqlJs: SQL, siteId: 'B' });
    // Le compte principal existe déjà dans un dépôt neuf : « acc-principal ».
    a.upsert('plannedFlows', { ...loyer(), accountId: 'acc-principal' });
    a.upsert('operations', op({ id: 'x', accountId: 'acc-principal', date: '2026-10-05', amount: -euros(700) }));
    a.upsert('operations', op({ id: 'y', accountId: 'acc-principal', date: '2026-10-06', amount: -euros(700) }));
    const sync = async () => {
      const [ta, tb] = memoryTransportPair();
      await Promise.all([runSync(a, ta), runSync(b, tb)]);
    };
    await sync();
    const prop = (id: string) => ({ operationId: id, flowId: 'f-loyer', expectedDate: '2026-10-05', expectedAmount: -euros(700), score: 1, auto: false, reasons: [] as string[] });
    for (const o of applyMatch(a.load(), prop('x')).operations) a.upsert('operations', o);
    for (const o of applyMatch(b.load(), prop('y')).operations) b.upsert('operations', o);
    expect(doublesRapprochements(a.load())).toEqual([]);
    expect(doublesRapprochements(b.load())).toEqual([]);
    await sync();
    for (const s of [a, b]) {
      const d = doublesRapprochements(s.load());
      expect(d).toHaveLength(1);
      expect(d[0]!.operations.map((o) => o.id)).toEqual(['x', 'y']);
    }
    // L'utilisateur garde x sur A : le rapprochement de y se défait ; synchronisées, les deux convergent.
    for (const o of trancherDoubleRapprochement(a.load(), 'x').operations) a.upsert('operations', o);
    await sync();
    for (const s of [a, b]) {
      const l = s.load();
      expect(doublesRapprochements(l)).toEqual([]);
      expect(prises(l)).toEqual(['x']);
    }
    expect(b.load().operations.map((o) => o.id + ':' + o.plannedFlowId)).toEqual(a.load().operations.map((o) => o.id + ':' + o.plannedFlowId));
  });

  it('trancher : verrouillée, l\'autre garde ce qui a été décidé sur elle ; défaire un des deux fait disparaître le signal', () => {
    const verrou = { ...y, state: 'locked' as const };
    const l = budget(x, verrou);
    const p = trancherDoubleRapprochement(l, 'x');
    expect(p.operations.map((o) => o.id)).toEqual(['y']);
    expect(p.operations[0]!.state).toBe('locked');
    expect(p.operations[0]!.plannedFlowId).toBeUndefined();
    expect(doublesRapprochements(jouer(l, p))).toEqual([]);
    expect(doublesRapprochements(jouer(l, undoResumption(l, 'y')))).toEqual([]);
    expect(trancherDoubleRapprochement(budget(x), 'x').operations).toEqual([]);
  });

  it('deux opérations qui reprennent la même saisie sont un double rapprochement', () => {
    const s = op({ id: 's', origin: 'manual', label: 'saisie', date: '2026-10-05', amount: -euros(700), state: 'locked' });
    const a = op({ id: 'a', date: '2026-10-05', amount: -euros(700), resumedOperationId: 's' });
    const b = op({ id: 'b', date: '2026-10-06', amount: -euros(700), resumedOperationId: 's' });
    const d = doublesRapprochements(budget(a, s, b));
    expect(d).toHaveLength(1);
    expect(d[0]!.entry!.id).toBe('s');
    expect(d[0]!.operations.map((o) => o.id)).toEqual(['a', 'b']);
  });
});
