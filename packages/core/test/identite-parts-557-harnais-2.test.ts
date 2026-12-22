// Harnais d'audit de #557 : niveau 2, hors registre. Les niveaux 0 et 1 sont dans
// identite-parts-557-harnais.test.ts, que le registre cite (I8, docs/gardes.md).
// Tests du codeur retenus et complétés par l'auditeur ; données inventées (D84).
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { applyBulkAction, editDivision, exampleLedger, partKey, smoothingAnswer, type AutomationAction, type Ledger } from '../src/index.js';

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const VENTILE: AutomationAction = { state: 'reconcile', allocation: [{ categoryId: 'cat-enfants', share: { kind: 'fixed', amount: -1000 } }, { categoryId: 'cat-alim', share: { kind: 'variable' } }] };

const sansPart = (): Ledger => {
  const l = exampleLedger();
  l.operations.push({ id: 'op_librairie', accountId: 'acc-principal', origin: 'imported', date: '2026-11-15', label: 'CARTE LIBRAIRIE', normalizedLabel: 'LIBRAIRIE', amount: -2490, state: 'untreated' });
  return l;
};

describe('[niveau 2] #557 · 5. ce que l\'utilisateur saisit garde son identité', () => {
  it('une action groupée qui ventile une opération sans part : des UUID v7', () => {
    const p = applyBulkAction(sansPart(), ['op_librairie'], VENTILE);
    expect(p.subOperations).toHaveLength(2);
    for (const s of p.subOperations) expect(s.id).toMatch(UUID_V7);
  });
  it('une ventilation saisie à l\'éditeur : des UUID v7', () => {
    const p = editDivision(sansPart(), 'op_librairie', VENTILE.allocation!);
    expect(p.subOperations).toHaveLength(2);
    for (const s of p.subOperations) expect(s.id).toMatch(UUID_V7);
  });
  it('un lissage accepté : des UUID v7', () => {
    const w = smoothingAnswer(exampleLedger(), 'need-auto', '2027-03-05', [{ amount: 30000, date: '2027-01-05' }, { amount: 30000, date: '2027-02-05' }]);
    expect(w.patch.subOperations).toHaveLength(2);
    for (const s of w.patch.subOperations) expect(s.id).toMatch(UUID_V7);
  });
});

describe('[niveau 2] #557 · 7. l\'identité établie se refait depuis le format', () => {
  it('la recette de docs/format-depot-sqlite.md, « L\'identité d\'une part établie », refaite à la main, donne la clé de l\'application', () => {
    const recette = (op: string, place: string) => 'part_' + createHash('sha256').update(Buffer.from(`${op}\u001f${place}`, 'utf8')).digest('hex').slice(0, 16);
    expect(partKey('op_80faca5193193b26', 0)).toBe(recette('op_80faca5193193b26', '0'));
    expect(partKey('op_80faca5193193b26', 12)).toBe(recette('op_80faca5193193b26', '12'));
    expect(partKey('op_80faca5193193b26', 'sub-caf')).toBe(recette('op_80faca5193193b26', 'sub-caf'));
    expect(partKey('op_80faca5193193b26', 0)).not.toBe(partKey('op_80faca5193193b27', 0));
  });
});
