/**
 * Test du codeur de #459, tour 2 : garder une échéance ne classe rien que l'utilisateur n'ait classé
 * (points 11 et 12), sur des données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, flowVentilation, keepTirelireProposal, readTirelireProposals, type AllocationLine, type PlannedFlow } from '../src/index.js';

const JOUR = '2026-09-15';

function garder(share: AllocationLine['share']) {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'cc', name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' });
  l.categories.push({ id: 'Impôts', name: 'Impôts', nature: 'expense' });
  const f: PlannedFlow = { id: 'taxe', name: 'Taxe', kind: 'fixedCharge', amount: -euros(1200), accountId: 'cc', periodicity: { interval: 1, unit: 'year', anchorDate: '2025-11-15' }, dateWindowDays: 5, action: { allocation: [{ categoryId: 'Impôts', share }] } };
  l.plannedFlows.push(f);
  const p = readTirelireProposals(l, JOUR).proposals[0]!;
  let n = 0;
  const r = keepTirelireProposal(l, JOUR, p.key, {}, () => `n${++n}`);
  if (!r.ok) throw new Error(r.message);
  l.tirelires.push(r.tirelire);
  return { tirelireId: r.tirelire.id, lignes: flowVentilation(l, r.ecriture.plannedFlows![0]!, 'op').map(({ share, categoryId, tirelireId }) => ({ share, categoryId, tirelireId })) };
}

describe('#459 · 11, 12 : une seule catégorie, sur une partie du montant', () => {
  it.each<AllocationLine['share']>([
    { kind: 'fixed', amount: -euros(500) },
    { kind: 'percent', pct: 40 },
  ])('[niveau 4] la part $kind garde sa catégorie, le reste va dans la tirelire sans catégorie', (share) => {
    const { tirelireId, lignes } = garder(share);
    expect(lignes).toEqual([
      { share, categoryId: 'Impôts', tirelireId },
      { share: { kind: 'variable' }, categoryId: undefined, tirelireId },
    ]);
  });
});
