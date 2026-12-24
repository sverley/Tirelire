/**
 * #578 · hypothèse en attendant la réponse du porteur : deux lignes au libellé écrit exactement pareil, à deux dates
 * différentes, se proposent mais comptent pour deux ; à l'import, la case « même opération » ne
 * change pas (#622). Écrit autrement, ou le même jour, la règle ne change pas. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { acceptSamePair, applyPatchToLedger, countedOperations, emptyLedger, lectureDesCalculs, normalizeLabel, prepareImport, sameOperationPairs, type Ledger, type Operation } from '../src/index.js';

const op = (id: string, date: string, label: string): Operation => ({ id, accountId: 'p', origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount: -1200, state: 'untreated' });
function foyer(...operations: Operation[]): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'p', name: 'Courant', kind: 'principal', openingBalance: 0, openingDate: '2026-01-01' });
  l.operations.push(...operations);
  return l;
}
const comptent = (l: Ledger) => countedOperations(lectureDesCalculs(l).operations).length;
const PAIN = 'CB BOULANGERIE EXEMPLE';

describe('[niveau 4] #578 · le libellé exactement pareil à deux dates', () => {
  it('se propose et compte pour deux ; écrit autrement, compte une fois ; acceptée, compte une fois', () => {
    const pareil = foyer(op('a', '2026-12-08', PAIN), op('b', '2026-12-09', PAIN));
    expect(sameOperationPairs(pareil)).toMatchObject([{ retained: false }]);
    expect(comptent(pareil)).toBe(2);
    const autrement = foyer(op('a', '2026-12-08', PAIN), op('b', '2026-12-09', 'Boulangerie Exemple'));
    expect(sameOperationPairs(autrement)).toMatchObject([{ retained: true }]);
    expect(comptent(autrement)).toBe(1);
    const r = acceptSamePair(pareil, 'a', 'b');
    if (!r.ok) throw new Error(r.message);
    expect(comptent(applyPatchToLedger(pareil, r.patch))).toBe(1);
  });
  it('lu à travers les copies : la même source sous une autre', () => {
    const l = foyer({ ...op('c', '2026-12-08', 'Boulangerie Exemple'), resumedOperationId: 'a' }, op('a', '2026-12-08', PAIN), op('b', '2026-12-09', PAIN));
    expect(sameOperationPairs(l)).toMatchObject([{ retained: false }]);
    expect(comptent(l)).toBe(2);
  });
  it('à l’import, la case reste cochée d’avance', () => {
    const l = foyer(op('a', '2026-12-08', PAIN));
    const lue = (label: string) => prepareImport(l, [{ line: 1, date: '2026-12-09', label, amount: -1200 }] as never, { accountMap: {}, accountId: 'p', columns: {} } as never).candidates[0]!;
    expect(lue(PAIN)).toMatchObject({ probable: { id: 'a' }, recognized: true });
  });
});
