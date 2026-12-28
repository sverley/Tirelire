/**
 * Tests du codeur de #472 (« L'historique rassemble ses écrans ») : ce que le cœur dit d'une saisie
 * pour les deux listes qui la montrent, l'écran Saisie et l'écran Opérations (points 4 et 5 ; D88,
 * D89 : le cœur calcule, l'écran affiche). Rien ne change dans les données : une correction est la
 * saisie verrouillée qui désigne un flux et la date d'une occurrence, un lissage la saisie qu'une
 * réponse à un manque désigne.
 */
import { describe, expect, it } from 'vitest';
import { applyPatchToLedger, correctPlannedOperation, entryReading, euros, smoothingAnswer, type Ledger } from '../src/index.js';
import { exempleSansReleve } from './exemple-sans-releve.js';

/** L'exemple, avec une correction, une correction masquée, un virement corrigé et un lissage de trois parts. */
export function exempleAvecCorrectionsEtLissage(): Ledger {
  let l = exempleSansReleve();
  l = applyPatchToLedger(l, correctPlannedOperation(l, 'flow-loyer', '2026-10-05', euros(650), '2026-10-07'));
  l = applyPatchToLedger(l, correctPlannedOperation(l, 'flow-internet', '2026-10-12', 0, '2026-10-12'));
  l = applyPatchToLedger(l, correctPlannedOperation(l, 'flow-vir-livret', '2026-10-28', euros(-500), '2026-10-28'));
  // Le lissage de l'exemple remplacé par un lissage de trois parts.
  l = { ...l, shortfallAnswers: [], operations: l.operations.filter((o) => o.id !== 'op-lissage-tf'), subOperations: l.subOperations.filter((s) => s.operationId !== 'op-lissage-tf') };
  const w = smoothingAnswer(l, 'need-tf', '2026-10-15', [
    { amount: euros(30), date: '2026-08-28' },
    { amount: euros(30), date: '2026-09-28' },
    { amount: euros(40), date: '2026-10-10' },
  ]);
  l = applyPatchToLedger(l, w.patch);
  return { ...l, shortfallAnswers: [...l.shortfallAnswers, w.answer] };
}

const saisie = (l: Ledger, p: (o: Ledger['operations'][number]) => boolean) => l.operations.find((o) => !o.deletedAt && p(o))!;

describe('#472 · ce qu’est une saisie, au cœur', () => {
  const l = exempleAvecCorrectionsEtLissage();

  it('[niveau 4] point 4 — une correction dit le flux et la date de l’occurrence, puis son montant et sa date', () => {
    expect(entryReading(l, saisie(l, (o) => o.plannedFlowId === 'flow-loyer'))).toEqual({
      kind: 'correction',
      flowId: 'flow-loyer',
      flowName: 'Loyer locatif',
      occurrenceDate: '2026-10-05',
      amount: euros(650),
      date: '2026-10-07',
      masked: false,
    });
  });

  it('[niveau 4] point 4 — de montant nul, l’occurrence est masquée', () => {
    expect(entryReading(l, saisie(l, (o) => o.plannedFlowId === 'flow-internet'))).toMatchObject({ kind: 'correction', flowName: 'Internet et mobiles', occurrenceDate: '2026-10-12', amount: 0, masked: true });
  });

  it('[niveau 4] point 4 — les deux côtés d’un virement corrigé sont la même correction, chacun de son montant', () => {
    const cote = saisie(l, (o) => o.plannedFlowId === 'flow-vir-livret');
    const autre = saisie(l, (o) => o.id === cote.transferOperationId);
    expect(entryReading(l, cote)).toMatchObject({ kind: 'correction', flowId: 'flow-vir-livret', occurrenceDate: '2026-10-28', amount: euros(-500) });
    expect(entryReading(l, autre)).toMatchObject({ kind: 'correction', flowId: 'flow-vir-livret', occurrenceDate: '2026-10-28', amount: euros(500) });
  });

  it('[niveau 4] point 5 — un lissage dit son libellé et ses parts, par date, et leur somme', () => {
    expect(entryReading(l, saisie(l, (o) => o.label.startsWith('Lissage — ')))).toEqual({
      kind: 'smoothing',
      label: 'Lissage — Taxe foncière',
      parts: [
        { amount: euros(30), date: '2026-08-28' },
        { amount: euros(30), date: '2026-09-28' },
        { amount: euros(40), date: '2026-10-10' },
      ],
      total: euros(100),
    });
  });

  it('[niveau 4] points 4 et 6 — une saisie qui rapproche une occurrence sans être verrouillée (le salaire de l’exemple), une saisie ordinaire, une opération importée : ni correction ni lissage', () => {
    expect(entryReading(l, saisie(l, (o) => o.id === 'op-salaire-08'))).toEqual({ kind: 'entry' });
    expect(entryReading(l, saisie(l, (o) => o.id === 'op-dentiste'))).toEqual({ kind: 'entry' });
    expect(entryReading(l, { ...saisie(l, (o) => o.plannedFlowId === 'flow-loyer'), origin: 'imported' })).toEqual({ kind: 'entry' });
  });

  it('[niveau 4] point 5 — sa réponse retirée, la saisie n’est plus un lissage désigné', () => {
    const sans = { ...l, shortfallAnswers: l.shortfallAnswers.map((a) => ({ ...a, deletedAt: '2026-09-06T00:00:00Z' })) };
    expect(entryReading(sans, saisie(sans, (o) => o.label.startsWith('Lissage — ')))).toEqual({ kind: 'entry' });
  });
});
