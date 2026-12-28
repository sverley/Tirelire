/**
 * Harnais d'audit de #793
 * La marque « dépense ponctuelle » part avec la règle qui l'a posée. Relevés inventés (D84).
 */
import { describe, expect, it } from 'vitest';
import {
  alive,
  applyAutomations,
  applyPatchToLedger,
  exampleLedger,
  lastPeriods,
  previewAutomations,
  undoOccurrence,
  reviewCategories,
  type Automation,
  type Id,
  type Ledger,
  type Operation,
} from '../src/index.js';
import { resumeCopy } from '../src/copies.js';

const P = 'acc-principal';
const JOUR = '2026-10-05';

const ligne = (id: Id, plus: Partial<Operation> = {}): Operation => ({
  id, accountId: P, origin: 'imported', date: JOUR, label: 'GARAGE FICTIF', normalizedLabel: 'GARAGE FICTIF', amount: -4500, state: 'untreated', ...plus,
});
const regle = (oneOff: boolean | undefined, plus: Partial<Automation> = {}): Automation => ({
  id: 'r', rank: 'm', selection: { labelPattern: 'GARAGE' }, action: { categoryId: 'cat-enfants', ...(oneOff === undefined ? {} : { oneOff }) }, ...plus,
});
const depart = (ops: Operation[], automations: Automation[]): Ledger => {
  // L'exemple sans ses automatismes : ce qu'ils classaient est revenu « non traitée ».
  const ex = passer({ ...exampleLedger(), automations: [] });
  return { ...ex, automations, operations: [...ex.operations, ...ops] };
};
const passer = (l: Ledger) => applyPatchToLedger(l, applyAutomations(l));
const lire = (l: Ledger, id: Id) => alive(l.operations).find((o) => o.id === id)!;
const marque = (l: Ledger, id: Id) => !!lire(l, id).oneOff;
const reste = (l: Ledger, id: Id) => [lire(l, id).state, alive(l.subOperations).filter((s) => s.operationId === id).map((s) => [s.categoryId, s.tirelireId, s.share])];
const sansRegle = (l: Ledger): Ledger => ({ ...l, automations: [] });

const cas: [string, Partial<Operation>][] = [
  ['que rien d’autre n’a classée', {}],
  ['qui rapproche un flux', { plannedFlowId: 'flow-internet', plannedDate: JOUR, state: 'reconciled' }],
  ['qui rapproche une saisie', { resumedOperationId: 'saisie', state: 'reconciled' }],
  ['virement interne non apparié', { transferAccountId: 'acc-livret', state: 'reconciled' }],
  ['virement interne apparié', { transferAccountId: 'acc-livret', transferOperationId: 'autre', state: 'reconciled' }],
];

describe.each(cas)('[niveau 2] #793 · points 1, 2 et 5. opération %s', (_nom, plus) => {
  it.each<[string, Automation[]]>([
    ['retirée', []],
    ['sans la marque', [regle(undefined)]],
    ['ne la retient plus', [regle(true, { selection: { labelPattern: 'AILLEURS' } })]],
  ])('la règle %s : la marque part', (_cas, apres) => {
    const marquee = passer(depart([ligne('x', plus)], [regle(true)]));
    expect(marque(marquee, 'x')).toBe(true);
    const l = passer({ ...marquee, automations: apres });
    expect(marque(l, 'x')).toBe(false);
    // Point 5 : l'état et la ventilation sont ceux d'un passage où aucune règle n'a jamais dit la marque.
    const temoin = passer({ ...passer(depart([ligne('x', plus)], [regle(undefined)])), automations: apres.map((r) => ({ ...r, action: { categoryId: 'cat-enfants' } })) });
    expect(reste(l, 'x')).toEqual(reste(temoin, 'x'));
    expect(applyAutomations(l).operations).toEqual([]);
  });

  it('la plus prioritaire qui se prononce l’emporte, dans les deux sens', () => {
    const l = (haut: boolean | undefined, bas: boolean) => passer(depart([ligne('x', plus)], [regle(haut, { id: 'h', rank: 'y' }), regle(bas, { id: 'b', rank: 'b' })]));
    expect(marque(l(true, false), 'x')).toBe(true);
    expect(marque(l(false, true), 'x')).toBe(false);
    expect(marque(l(undefined, true), 'x')).toBe(true);
  });
});

describe('[niveau 2] #793 · point 3. la marque d’une copie', () => {
  const copie = (oneOff: boolean, rules: Automation[]) => {
    const l = depart([ligne('un', { state: 'reconciled', ...(oneOff ? { oneOff: true } : {}) }), ligne('deux')], rules);
    return applyPatchToLedger(l, resumeCopy(l, lire(l, 'deux'), lire(l, 'un')));
  };

  it('copie ponctuelle : reste, et revient quand on retire la règle qui disait non', () => {
    const seule = passer(copie(true, []));
    expect(marque(seule, 'deux')).toBe(true);
    const non = passer({ ...seule, automations: [regle(false)] });
    expect(marque(non, 'deux')).toBe(false);
    const l = passer(sansRegle(non));
    expect(marque(l, 'deux')).toBe(true);
    expect(applyAutomations(l).operations).toEqual([]);
  });

  it('copie non ponctuelle : la marque de la règle part avec elle', () => {
    const marquee = passer(copie(false, [regle(true)]));
    expect(marque(marquee, 'deux')).toBe(true);
    expect(marque(passer(sansRegle(marquee)), 'deux')).toBe(false);
  });

  it('copie marquée dont rien n’est pris : l’opération suit les règles', () => {
    const l = depart([ligne('un', { oneOff: true }), ligne('deux')], []);
    const rapprochee = applyPatchToLedger(l, resumeCopy(l, lire(l, 'deux'), lire(l, 'un')));
    expect(marque(passer(rapprochee), 'deux')).toBe(false);
  });

  it('virement : le rapprochement d’une occurrence se défait, la marque de la copie reste', () => {
    const virement = { transferAccountId: 'acc-livret', plannedFlowId: 'flow-internet', plannedDate: JOUR, state: 'reconciled' as const, oneOff: true };
    const l = depart([ligne('un', virement), ligne('deux')], []);
    const rapprochee = passer(applyPatchToLedger(l, resumeCopy(l, lire(l, 'deux'), lire(l, 'un'))));
    const defait = applyPatchToLedger(rapprochee, undoOccurrence(rapprochee, 'deux'));
    expect(marque(defait, 'deux')).toBe(true);
    expect(applyAutomations(defait).operations).toEqual([]);
  });
});

describe('[niveau 0] #793 · point 4. une opération verrouillée', () => {
  it.each<[string, Automation[]]>([
    ['règle retirée', []],
    ['règle contraire', [regle(false)]],
  ])('%s : rien ne change, marquée ou non', (_cas, rules) => {
    const l = depart([ligne('x', { state: 'locked', oneOff: true }), ligne('y', { state: 'locked' })], rules);
    const patch = applyAutomations(l);
    expect([patch.operations, patch.subOperations, patch.removedSubOperations ?? []]).toEqual([[], [], []]);
  });
});

describe('[niveau 2] #793 · points 6 et 7', () => {

  it('l’aperçu dit la marque avant et après, seule à changer, et le passage l’écrit', () => {
    const marquee = passer(depart([ligne('x')], [regle(true)]));
    const l = { ...marquee, automations: [regle(undefined)] };
    const d = previewAutomations(l).find((x) => x.operation.id === 'x')!;
    expect([d.before.oneOff, d.after.oneOff, d.changed]).toEqual([true, false, true]);
    const avant = reste(l, 'x');
    const annoncees = previewAutomations(l).filter((x) => x.changed).map((x) => x.operation.id);
    expect(applyAutomations(l).operations.map((o) => o.id)).toEqual(annoncees);
    const apres = passer(l);
    expect(applyAutomations(apres).operations).toEqual([]);
    expect(reste(apres, 'x')).toEqual(avant);
    expect(marque(apres, 'x')).toBe(false);
  });

  it('le Bilan recompte la dépense dans la moyenne, comme si elle n’avait jamais été ponctuelle', () => {
    const lu = (l: Ledger) => reviewCategories(l, lastPeriods(l, '2026-12-20', 6), '2026-12-20').find((c) => JSON.stringify(c).includes('cat-enfants'))!.average;
    const temoin = passer(depart([ligne('x')], [regle(undefined)]));
    const marquee = passer(depart([ligne('x')], [regle(true)]));
    expect(lu(marquee)).not.toBe(lu(temoin));
    expect(lu(passer({ ...marquee, automations: [regle(undefined)] }))).toBe(lu(temoin));
  });
});
