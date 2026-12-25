/**
 * #802, point 1 : la saisie rapprochée, déverrouillée, passe elle aussi par les automatismes. L'opération prend ce que
 * la saisie porte après le geste, jamais ce que la règle retirée y avait mis. Relevés inventés (D84).
 */
import { describe, expect, it } from 'vitest';
import {
  alive,
  applyAutomations,
  applyPatchToLedger,
  correctPlannedOperation,
  exampleLedger,
  liveSubOperations,
  removeAutomation,
  resumeEntry,
  type Automation,
  type Id,
  type Ledger,
  type Operation,
} from '../src/index.js';

const JOUR = '2026-10-12';
const ligne = (id: Id, plus: Partial<Operation> = {}): Operation => ({
  id, accountId: 'acc-principal', origin: 'imported', date: JOUR, label: 'BOX FICTIVE', normalizedLabel: 'BOX FICTIVE', amount: -7500, state: 'untreated', ...plus,
});
const regle = (id: Id, rank: string, categoryId: Id, labelPattern: string): Automation => ({ id, rank, name: id, selection: { labelPattern }, action: { categoryId } });
const avec = (l: Ledger, ...automations: Automation[]): Ledger => applyPatchToLedger({ ...l, automations }, applyAutomations({ ...l, automations }));
const parts = (l: Ledger, id: Id) =>
  liveSubOperations(l.subOperations).filter((s) => s.operationId === id).map((s) => [s.categoryId, s.tirelireId, s.share]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
function retirer(l: Ledger, id: Id) {
  const r = removeAutomation(l, id);
  if (!r.ok) throw new Error(r.message);
  const apres = { ...applyPatchToLedger(l, r.ecriture), automations: l.automations.filter((a) => a.id !== id) };
  const p = applyAutomations(apres);
  expect([p.operations, p.subOperations, p.removedSubOperations]).toEqual([[], [], []]);
  return { apres, montre: r.changes.map((c) => c.operationId).sort() };
}

// L'ordre des lignes du fichier ne décide de rien : la saisie se lit avant ou après l'opération.
describe.each([['la saisie d’abord', false], ['l’opération d’abord', true]])('[niveau 4] #802 · point 1 — la règle classait aussi la saisie rapprochée, %s', (_nom, renverse) => {
  const ranger = (l: Ledger): Ledger => (renverse ? { ...l, operations: [...l.operations].reverse() } : l);
  const depart = (...ops: Operation[]): Ledger => {
    const ex = exampleLedger();
    return { ...ex, operations: [...ex.operations, ...ops] };
  };
  const simple = (): Ledger => {
    const l = depart(ligne('saisie', { origin: 'manual', label: 'SAISIE FICTIVE', normalizedLabel: 'SAISIE FICTIVE' }), ligne('x'));
    return ranger(applyPatchToLedger(l, resumeEntry(l, 'x', 'saisie')));
  };

  it('saisie simple : plus aucune ventilation, sur l’une ni sur l’autre, et l’aperçu montre les deux', () => {
    const { apres, montre } = retirer(avec(simple(), regle('r', 'm', 'cat-enfants', 'FICTIVE')), 'r');
    expect([parts(apres, 'saisie'), parts(apres, 'x'), montre]).toEqual([[], [], ['saisie', 'x']]);
  });

  it('une règle qui reste classe la seule saisie : l’opération prend ce que cette règle y pose', () => {
    const { apres } = retirer(avec(simple(), regle('r', 'm', 'cat-enfants', 'FICTIVE'), regle('reste', 'c', 'cat-alim', 'SAISIE')), 'r');
    expect(parts(apres, 'x').map((p) => p[0])).toEqual(['cat-alim']);
    expect(parts(apres, 'x')).toEqual(parts(apres, 'saisie'));
  });

  it('saisie qui corrige une occurrence : la ventilation du flux, et le dépassement est celui de l’opération (D98)', () => {
    const l = depart(ligne('x', { amount: -9500 }));
    const e = alive(l.tirelires)[0]!;
    const matelas: Ledger = {
      ...l,
      needs: [...l.needs, { id: 'matelas', tirelireId: e.id, name: 'Matelas', kind: 'buffer', amount: 12000, periodicity: { unit: 'month', interval: 12, anchorDate: '2026-01-01' }, priority: 9 } as never],
      plannedFlows: l.plannedFlows.map((f) => (f.id === 'flow-internet' ? { ...f, bufferTirelireId: e.id } : f)),
    };
    const corrige = applyPatchToLedger(matelas, correctPlannedOperation(matelas, 'flow-internet', JOUR, -9000, JOUR));
    const saisie = corrige.operations.at(-1)!;
    const uni = applyPatchToLedger(corrige, resumeEntry(corrige, 'x', saisie.id));
    const origine = ranger({ ...uni, operations: uni.operations.map((o) => (o.id === saisie.id ? { ...o, state: 'reconciled' as const, label: 'BOX FICTIVE', normalizedLabel: 'BOX FICTIVE' } : o)) });
    const classee = avec(origine, regle('r', 'm', 'cat-enfants', 'FICTIVE'));
    expect([parts(classee, 'x'), parts(classee, saisie.id)].map((p) => p.map((s) => s[0]))).toEqual([['cat-enfants'], ['cat-enfants']]);
    const { apres } = retirer(classee, 'r');
    expect(parts(apres, 'x')).toHaveLength(2);
    expect([parts(apres, 'x'), parts(apres, saisie.id)]).toEqual([parts(origine, 'x'), parts(origine, saisie.id)]);
  });
});
