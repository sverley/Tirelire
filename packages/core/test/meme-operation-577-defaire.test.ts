/**
 * Tests du codeur pour #577, point 5 e : défaire l'occurrence ou la saisie d'une ligne qui a une copie d'une
 * autre source rend son classement comme sans copie (D33). Relevés inventés (D84).
 */
import { describe, expect, it } from 'vitest';
import {
  alive,
  applyAutomations,
  applyMatch,
  applyPatchToLedger,
  exampleLedger,
  resumeEntry,
  proposeMatches,
  undoOccurrence,
  undoResumption,
  type Id,
  type Ledger,
  type Operation,
} from '../src/index.js';
import { resumeCopy } from '../src/copies.js';

const P = 'acc-principal';
const JOUR = '2026-10-05';

function depart(): Ledger {
  const ex = exampleLedger();
  const charge = ex.plannedFlows.find((f) => f.id === 'flow-internet')!;
  return {
    ...ex,
    plannedFlows: [...ex.plannedFlows, { ...charge, id: 'flow-eau', name: 'Eau', amount: -4500, action: { ...charge.action, state: 'reconcile' }, periodicity: { ...charge.periodicity, anchorDate: JOUR } as never, labelPattern: 'LIGNE' }],
    operations: [...ex.operations, { id: 'saisie', accountId: P, origin: 'manual', date: JOUR, label: 'Cadeau', normalizedLabel: 'CADEAU', amount: -4500, state: 'locked' }],
    subOperations: [...ex.subOperations, { id: 'saisie-1', operationId: 'saisie', categoryId: 'cat-enfants', share: { kind: 'variable' } }],
  };
}
const ligne = (id: Id): Operation => ({ id, accountId: P, origin: 'imported', date: JOUR, label: `Ligne ${id}`, normalizedLabel: `LIGNE ${id.toUpperCase()}`, amount: -4500, state: 'untreated' });
const ajouter = (l: Ledger, id: Id): Ledger => ({ ...l, operations: [...l.operations, ligne(id)] });
const lire = (l: Ledger, id: Id) => alive(l.operations).find((o) => o.id === id)!;
const classement = (l: Ledger, id: Id) => [lire(l, id).state, ...alive(l.subOperations).filter((s) => s.operationId === id).map((s) => s.categoryId)];
const etat = (l: Ledger, id: Id, state: Operation['state']): Ledger => ({ ...l, operations: l.operations.map((o) => (o.id === id ? { ...o, state } : o)) });
const automatiser = (l: Ledger) => applyPatchToLedger(l, applyAutomations(l));
const defaire = (l: Ledger, id: Id) => applyPatchToLedger(l, undoOccurrence(l, id));
const copier = (l: Ledger, id: Id, de: Id): Ledger => {
  const x = ajouter(l, id);
  return applyPatchToLedger(x, resumeCopy(x, lire(x, id), lire(x, de)));
};

describe.each([
  ['une occurrence', (l: Ledger, id: Id) => applyPatchToLedger(l, applyMatch(l, proposeMatches(l, '2026-10-01', '2026-10-31').find((m) => m.operationId === id)!))],
  ['une saisie', (l: Ledger, id: Id) => applyPatchToLedger(l, resumeEntry(l, id, 'saisie'))],
] as const)('[niveau 4] #577 · 5 e. défaire %s', (_nom, rapprocher) => {
  const origine = () => rapprocher(ajouter(depart(), 'un'), 'un');

  it('le geste précède la copie, ou la suit : l’état et la ventilation sont ceux de la base sans copie, avant et après les automatismes', () => {
    const classee = classement(origine(), 'un');
    expect([classee[0], classee.length]).toEqual(['reconciled', 2]);
    const temoin = defaire(origine(), 'un');
    expect(classement(temoin, 'un')).toEqual(['untreated']);
    const apres = classement(automatiser(temoin), 'un');
    const bases = [copier(origine(), 'deux', 'un'), rapprocher(copier(ajouter(depart(), 'un'), 'deux', 'un'), 'deux')];
    for (const base of bases) {
      expect(classement(base, 'deux')).toEqual(classee);
      const l = defaire(base, 'deux');
      for (const id of ['un', 'deux']) {
        expect(classement(l, id), id).toEqual(classement(temoin, 'un'));
        expect(classement(automatiser(l), id), id).toEqual(apres);
      }
      expect(lire(l, 'deux').resumedOperationId).toBe('un');
      expect([lire(l, 'un').plannedFlowId, lire(l, 'un').resumedOperationId]).toEqual([undefined, undefined]);
    }
  });

  it('trois sources : toute la chaîne repart, et reste rapprochée', () => {
    const l = automatiser(defaire(copier(copier(origine(), 'deux', 'un'), 'trois', 'deux'), 'trois'));
    for (const id of ['un', 'deux', 'trois']) expect(classement(l, id), id).toEqual(['untreated']);
    expect([lire(l, 'trois').resumedOperationId, lire(l, 'deux').resumedOperationId]).toEqual(['deux', 'un']);
  });

  it('verrouillée, l’opération ou sa copie garde son classement ; l’autre repart', () => {
    const base = copier(origine(), 'deux', 'un');
    const garde = ['locked', ...classement(base, 'un').slice(1)];
    for (const [verrou, autre] of [['un', 'deux'], ['deux', 'un']] as const) {
      const l = defaire(etat(base, verrou, 'locked'), 'deux');
      for (const x of [l, automatiser(l)]) {
        expect(classement(x, verrou), verrou).toEqual(garde);
        expect(classement(x, autre), autre).toEqual(['untreated']);
      }
    }
  });

  it('un automatisme qui reconnaît la ligne la classe, comme sans copie', () => {
    const regle = (l: Ledger): Ledger => ({ ...l, automations: [...l.automations, { id: 'r', name: 'r', rank: 'z', selection: { labelPattern: 'LIGNE' }, action: { categoryId: 'cat-sante', state: 'reconcile' } } as never] });
    expect(classement(defaire(regle(origine()), 'un'), 'un')).toEqual(['reconciled', 'cat-sante']);
    const l = defaire(regle(copier(origine(), 'deux', 'un')), 'deux');
    for (const x of [l, automatiser(l)]) expect(classement(x, 'deux')).toEqual(['reconciled', 'cat-sante']);
    // La copie défaite ensuite, les deux comptent, et l'automatisme classe aussi celle d'origine.
    const deux = automatiser(applyPatchToLedger(l, undoResumption(l, 'deux')));
    for (const id of ['un', 'deux']) expect(classement(deux, id), id).toEqual(['reconciled', 'cat-sante']);
  });
});
