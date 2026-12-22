/**
 * Harnais d'audit de #539 — point 8, test du codeur retenu au niveau 2 (D83, comme le banc de #515).
 * Le cas du constat sur le banc de #515, écart déclaré (`OCCURRENCE_DISPUTEE`) : deux
 * opérations du mois conviennent à « Électricité », charge sans motif. Le scénario du point 2, joué
 * comme l'écran Import le joue (`faireLesComptes`) : après l'import du mois, les deux se proposent pour
 * l'occurrence, aucune d'office ; l'utilisateur confirme le prélèvement, qui la reprend ; le virement
 * n'a plus de proposition, et l'occurrence n'est ni à confirmer ni attendue, non reçue.
 */
import { describe, expect, it } from 'vitest';
import { alive, flowOccurrences, missingFlows, proposeMatches, type Id } from '../src/index.js';
import { bancInvente, DEBUT, FIN, GRAINE, OCCURRENCE_DISPUTEE } from './banc-invente.js';
import { faireLesComptes } from './banc-invente-comptes.js';

const banc = bancInvente(GRAINE);
const comptes = await faireLesComptes(banc);
const final = comptes.ledger;
const idDe = (label: string): Id => [...comptes.attenduDe].find(([, a]) => a.cas?.includes('charge-sans-motif-disputee') && a.label.startsWith(label))![0];

describe('#539 · point 8. le cas du constat sur le banc', () => {
  it('[niveau 2] l’écart est déclaré, nommé avec la difficulté qu’il sert', () => {
    expect(banc.ecarts.find((e) => e.id === 'charge-sans-motif-disputee')?.difficulte).toMatch(/deux opérations du mois conviennent à une charge sans motif/);
  });

  it('[niveau 2] après l’import du mois, le virement et le prélèvement se proposent pour l’occurrence, aucun d’office ; le prélèvement confirmé la reprend, le virement n’a plus de proposition, l’occurrence n’est ni à confirmer ni non reçue', () => {
    const vir = idDe('VIR SEPA MARIE DUPONT');
    const prlv = idDe('PRLV SEPA ENERGIES DU SUD');
    const mois = comptes.mois.find((m) => m.mois === OCCURRENCE_DISPUTEE.slice(0, 7))!;
    const pour = mois.propositions.filter((p) => p.flowId === 'flow-electricite' && p.expectedDate === OCCURRENCE_DISPUTEE);
    expect(pour.map((p) => [p.operationId, p.auto]).sort()).toEqual([
      [prlv, false],
      [vir, false],
    ].sort());
    expect(pour.find((p) => p.operationId === vir)!.score).toBeGreaterThan(pour.find((p) => p.operationId === prlv)!.score);

    const ops = new Map(alive(final.operations).map((o) => [o.id, o]));
    expect([ops.get(prlv)!.plannedFlowId, ops.get(prlv)!.plannedDate]).toEqual(['flow-electricite', OCCURRENCE_DISPUTEE]);
    expect(ops.get(vir)!.plannedFlowId).toBeUndefined();
    expect(proposeMatches(final, DEBUT, FIN).filter((p) => p.operationId === vir && p.flowId === 'flow-electricite')).toEqual([]);
    const f = final.plannedFlows.find((x) => x.id === 'flow-electricite')!;
    expect(flowOccurrences(final, f, OCCURRENCE_DISPUTEE, OCCURRENCE_DISPUTEE, FIN)[0]!.status).toBe('pointee');
    expect(missingFlows(final, DEBUT, FIN).filter((m) => m.flowId === 'flow-electricite')).toEqual([]);
  });
});
