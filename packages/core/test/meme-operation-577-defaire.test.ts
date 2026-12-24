/**
 * Tests du codeur pour #577, point 5 e : défaire l'occurrence ou la saisie d'une ligne qui a une copie d'une
 * autre source rend son classement comme sans copie (D33),
 * que le geste parte de la ligne ou de sa copie. Relevés inventés (D84).
 */
import { describe, expect, it } from 'vitest';
import {
  accountBalance,
  alive,
  applyAutomations,
  applyMatch,
  applyPatchToLedger,
  countedOperations,
  exampleLedger,
  resumeEntry,
  proposeMatches,
  removeOperations,
  resetOperation,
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

  const chaine = () => copier(copier(origine(), 'deux', 'un'), 'trois', 'deux');
  const comptent = (l: Ledger) => countedOperations(l.operations).filter((o) => ['un', 'deux', 'trois'].includes(o.id)).map((o) => o.id);

  it.each([
    ['undoOccurrence', undoOccurrence],
    ['undoResumption', undoResumption],
  ] as const)('%s demandé sur la copie : comme sur la ligne qui compte', (_g, geste) => {
    const base = copier(origine(), 'deux', 'un');
    for (const b of [base, etat(base, 'un', 'locked'), etat(base, 'deux', 'locked')]) {
      expect(applyPatchToLedger(b, geste(b, 'un'))).toEqual(defaire(b, 'deux'));
    }
    const l = automatiser(applyPatchToLedger(base, geste(base, 'un')));
    for (const id of ['un', 'deux']) expect(classement(l, id), id).toEqual(['untreated']);
  });

  it('undoOccurrence sur la copie du milieu : la chaîne tient, le mouvement compte une fois', () => {
    const l = defaire(chaine(), 'deux');
    expect(l).toEqual(defaire(chaine(), 'trois'));
    expect(comptent(l)).toEqual(['trois']);
  });

  it('undoResumption sur la copie du milieu : la première garde ce qu’elle avait, les deux autres repartent ensemble', () => {
    const base = chaine();
    const l = applyPatchToLedger(base, undoResumption(base, 'deux'));
    for (const x of [l, automatiser(l)]) {
      expect(classement(x, 'un')).toEqual(classement(base, 'un'));
      for (const id of ['deux', 'trois']) expect(classement(x, id), id).toEqual(['untreated']);
      expect(comptent(x)).toEqual(['un', 'trois']);
    }
    const v = etat(base, 'trois', 'locked');
    const verrou = applyPatchToLedger(v, undoResumption(v, 'deux'));
    expect(classement(verrou, 'trois')).toEqual(classement(v, 'trois'));
    expect([lire(verrou, 'trois').resumedOperationId, lire(verrou, 'deux').resumedOperationId]).toEqual(['deux', undefined]);
    // La copie du milieu, verrouillée, garde son classement ; celle qui la rapproche le prend, comme à l'import.
    const m = etat(base, 'deux', 'locked');
    const milieu = applyPatchToLedger(m, undoResumption(m, 'deux'));
    for (const id of ['deux', 'trois']) expect(classement(milieu, id), id).toEqual(classement(m, 'deux'));
  });

  it('« Tout remettre à zéro » sur la copie : la ligne qui compte ne garde pas le classement de ce qui est défait', () => {
    const base = copier(origine(), 'deux', 'un');
    const l = applyPatchToLedger(base, resetOperation(base, 'un'));
    for (const id of ['un', 'deux']) expect(classement(l, id), id).toEqual(['untreated']);
    expect(comptent(l)).toEqual(['deux']);
  });
});

describe('[niveau 4] #577 · 5 c. supprimer la saisie que la copie rapproche', () => {
  it.each([1, 2])('la ligne qui compte repart comme sans copie (copies : %i)', (n) => {
    const seul = ajouter(depart(), 'un');
    let l = applyPatchToLedger(seul, resumeEntry(seul, 'un', 'saisie'));
    l = copier(l, 'deux', 'un');
    if (n === 2) l = copier(l, 'trois', 'deux');
    const ids = ['un', 'deux', 'trois'].slice(0, n + 1);
    const { ecriture } = removeOperations(l, ['saisie'], true);
    expect(ecriture!.removedOperations).toEqual(['saisie']);
    const apres = applyPatchToLedger(l, ecriture!);
    for (const id of ids) expect(classement(automatiser(apres), id), id).toEqual(['untreated']);
    expect(countedOperations(apres.operations).filter((o) => ids.includes(o.id)).map((o) => o.id)).toEqual([ids[n]]);
  });
});

describe('[niveau 4] #577 · 5 b, 8. défaire la copie du milieu d’un virement apparié', () => {
  it('la première retrouve l’autre côté, qui la désigne ; les autres n’en désignent plus', () => {
    const d = ajouter(depart(), 'un');
    const autre: Operation = { ...ligne('autre'), accountId: 'acc-autre', amount: 4500, state: 'locked', transferAccountId: P, transferOperationId: 'un' };
    const paire: Ledger = { ...d, operations: [...d.operations.map((o) => (o.id === 'un' ? { ...o, state: 'locked' as const, transferAccountId: 'acc-autre', transferOperationId: 'autre' } : o)), autre] };
    const base = copier(copier(paire, 'deux', 'un'), 'trois', 'deux');
    expect(lire(base, 'autre').transferOperationId).toBe('trois');
    const l = applyPatchToLedger(base, undoResumption(base, 'deux'));
    expect(['un', 'deux', 'trois', 'autre'].map((id) => lire(l, id).transferOperationId)).toEqual(['autre', undefined, undefined, 'un']);
  });
});

describe('[niveau 4] #577 · 5, 6. supprimer une copie d’une chaîne de trois', () => {
  const TROIS = ['un', 'deux', 'trois'];
  const comptent = (l: Ledger) => countedOperations(l.operations).filter((o) => TROIS.includes(o.id)).map((o) => o.id);
  const supprimer = (l: Ledger, ids: Id[]): Ledger => {
    const { ecriture } = removeOperations(l, ids, true);
    expect(ecriture!.removedOperations).toEqual(ids);
    const x = applyPatchToLedger(l, ecriture!);
    return { ...x, operations: x.operations.filter((o) => !ids.includes(o.id)) };
  };
  const parts = (l: Ledger, id: Id) => alive(l.subOperations).filter((s) => s.operationId === id);
  const solde = (l: Ledger) => accountBalance(l.accounts.find((a) => a.id === P)!, l, '2026-10-31');
  const base = () => ajouter(depart(), 'un');
  const paire = (): Ledger => {
    const autre: Operation = { ...ligne('autre'), accountId: 'acc-autre', amount: 4500, state: 'locked', transferAccountId: P, transferOperationId: 'un' };
    const d = base();
    return { ...d, operations: [...d.operations.map((o) => (o.id === 'un' ? { ...o, state: 'locked' as const, transferAccountId: 'acc-autre', transferOperationId: 'autre' } : o)), autre] };
  };
  const chaine = (l: Ledger) => copier(copier(l, 'deux', 'un'), 'trois', 'deux');
  const occurrence = () => applyPatchToLedger(base(), applyMatch(base(), proposeMatches(base(), '2026-10-01', '2026-10-31').find((m) => m.operationId === 'un')!));
  const cas = [
    ['une occurrence', () => chaine(occurrence())],
    ['une saisie', () => chaine(applyPatchToLedger(base(), resumeEntry(base(), 'un', 'saisie')))],
    ['un virement apparié', () => chaine(paire())],
    ['une occurrence, la troisième verrouillée et exceptionnelle', () => {
      const l = etat(chaine(occurrence()), 'trois', 'locked');
      return { ...l, operations: l.operations.map((o) => (o.id === 'trois' ? { ...o, oneOff: true } : o)) };
    }],
  ] as const;

  it.each(cas)('celle du milieu, %s : la troisième rapproche la première et compte seule, tout le reste est intact', (_n, faire) => {
    const l = faire();
    // Rien ne se défait : la suppression n'est pas retenue, et ne demande aucun accord de plus.
    expect(removeOperations(l, ['deux'], false)).toMatchObject({ blockers: [], ecriture: { removedOperations: ['deux'] } });
    const fin = supprimer(l, ['deux']);
    expect(comptent(fin)).toEqual(['trois']);
    expect(solde(fin)).toBe(solde(l));
    expect(lire(fin, 'trois')).toEqual({ ...lire(l, 'trois'), resumedOperationId: 'un' });
    for (const o of alive(l.operations).filter((x) => !['deux', 'trois'].includes(x.id))) expect(lire(fin, o.id), o.id).toEqual(o);
    for (const id of ['un', 'trois']) expect(parts(fin, id), id).toEqual(parts(l, id));
    expect(parts(fin, 'deux')).toEqual([]);
  });

  it.each(cas)('les deux premières ensemble, %s : la troisième ne rapproche plus rien, et compte seule', (_n, faire) => {
    const l = faire();
    expect(removeOperations(l, ['un', 'deux'], false)).toEqual({ blockers: [lire(l, 'trois')] });
    const fin = supprimer(l, ['un', 'deux']);
    expect(comptent(fin)).toEqual(['trois']);
    // La saisie que la première rapprochait compte de nouveau, comme quand on supprime une opération sans copie.
    expect(solde(fin)).toBe(solde(l) - (lire(l, 'un').resumedOperationId ? 4500 : 0));
    expect(lire(fin, 'trois').resumedOperationId).toBeUndefined();
  });

  it('quatre sources, les deux du milieu ensemble : la dernière rapproche la première', () => {
    const l = copier(chaine(occurrence()), 'quatre', 'trois');
    const fin = supprimer(l, ['deux', 'trois']);
    expect(lire(fin, 'quatre')).toEqual({ ...lire(l, 'quatre'), resumedOperationId: 'un' });
    expect(lire(fin, 'un')).toEqual(lire(l, 'un'));
    expect(solde(fin)).toBe(solde(l));
  });
});
