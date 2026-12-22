/**
 * Harnais d'audit de #539 — le doute sur un rapprochement ne se lève que par l'utilisateur, côté cœur.
 * Tests du codeur retenus et complétés ; niveaux de l'auditeur (D83) : 1 pour « aucun d'office » quand un
 * flux à motif perd la dispute contre un flux sans motif (principe 4.4, I10 : rien ne se rapproche sans
 * l'utilisateur), 2 pour les règles de D12 amendée (points 1 à 6). Sans libellé reconnu, aucun candidat
 * d'une dispute ne se distingue (points 1 à 3) ; en attendant, les calculs retiennent une option par doute
 * (points 4 et 5) ; le cœur rend chaque option, la plus probable d'abord (point 6). Le banc (point 8) est
 * dans `banc-invente-539-harnais.test.ts`, qui fait les comptes du banc à son chargement ; l'écran
 * Opérations, sous jsdom, dans `apps/web/test/doute-sans-libelle-539-ecran-harnais.test.ts`. Données
 * inventées (D84, D89).
 */
import { describe, expect, it } from 'vitest';
import {
  applyMatch,
  applyPatchToLedger,
  emptyLedger,
  euros,
  exampleLedger,
  flowOccurrences,
  missingFlows,
  normalizeLabel,
  operationsToProcess,
  proposeMatches,
  readAlerts,
  runPipeline,
  withPlannedOperations,
  type Ledger,
  type Patch,
  type MatchProposal,
  type Operation,
  type PlannedFlow,
} from '../src/index.js';

const CC = 'acc-principal';

function op(id: string, date: string, label: string, amount: number): Operation {
  return { id, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated' };
}

/** Le flux « Électricité » de l'exemple : −150,00 le 15 de chaque mois, fenêtre de 4 jours, tolérance de 30 %, variable, sans motif. */
const electricite = (): PlannedFlow => exampleLedger().plannedFlows.find((f) => f.id === 'flow-electricite')!;

/** Un flux sans motif, variable, tolérance de 30 %, fenêtre de 4 jours, sur le même compte, d'ancre `ancre`. */
function sansMotif(id: string, amount: number, ancre: string): PlannedFlow {
  return { id, name: id, kind: 'fixedCharge', amount, accountId: CC, periodicity: { interval: 1, unit: 'month', anchorDate: ancre }, dateWindowDays: 4, amountTolerance: { pct: 30 }, variable: true };
}

function base(flows: PlannedFlow[], operations: Operation[]): Ledger {
  const l = emptyLedger();
  l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(2000), openingDate: '2026-12-31' });
  l.plannedFlows.push(...flows);
  l.operations.push(...operations);
  return l;
}

const props = (l: Ledger) => proposeMatches(l, '2027-01-01', '2027-12-31');
const resume = (p: MatchProposal[]) => p.map((x) => [x.operationId, x.flowId, x.expectedDate, x.auto] as const).sort();
const occurrence = (l: Ledger, flowId: string, date: string, asOf: string) =>
  flowOccurrences(l, l.plannedFlows.find((f) => f.id === flowId)!, date, date, asOf)[0]!;
const prevues = (l: Ledger, today: string, until: string) =>
  withPlannedOperations(l, today, until)
    .ledger.operations.filter((o) => o.id.startsWith('planned') || (o.origin === 'manual' && o.plannedFlowId))
    .map((o) => [o.plannedFlowId, o.plannedDate] as const);

const confirmer = (l: Ledger, m: MatchProposal) => applyPatchToLedger(l, applyMatch(l, m));

// Le constat (point 2) : un virement à un proche le 15/01, le prélèvement du fournisseur le 16/01.
const virement = op('vir', '2027-01-15', 'VIR SEPA MARIE DUPONT', -11082);
const prelevement = op('prlv', '2027-01-16', 'PRLV SEPA FOURNISSEUR ELECTRICITE', -12782);

describe('#539 · A. sans libellé reconnu, aucun candidat ne se distingue', () => {
  it('[niveau 2] point 2 — le constat : les deux opérations se proposent pour l’occurrence du 15/01, aucune d’office ; confirmer le prélèvement le rapproche, la proposition du virement disparaît, l’occurrence n’est ni à confirmer ni non reçue', () => {
    const l = base([electricite()], [virement, prelevement]);
    const p = props(l);
    expect(resume(p)).toEqual([
      ['prlv', 'flow-electricite', '2027-01-15', false],
      ['vir', 'flow-electricite', '2027-01-15', false],
    ]);
    // Les notes du constat : 0,72 pour le virement, 0,696 pour le prélèvement.
    expect(p.find((x) => x.operationId === 'vir')!.score).toBeCloseTo(0.7216, 3);
    expect(p.find((x) => x.operationId === 'prlv')!.score).toBeCloseTo(0.6956, 3);
    // Rien n'est rapproché avant d'être confirmé (I10).
    expect(l.operations.every((o) => !o.plannedFlowId)).toBe(true);
    // Avant confirmation (points 4 à 6, ajouté par l'auditeur) : l'occurrence est à confirmer, ses deux
    // options rendues la mieux notée d'abord, le virement retenu par les calculs.
    const avant = occurrence(l, 'flow-electricite', '2027-01-15', '2027-01-25');
    expect(avant.status).toBe('aConfirmer');
    expect(avant.proposals!.map((x) => [x.operationId, x.retained])).toEqual([
      ['vir', true],
      ['prlv', false],
    ]);

    const apres = confirmer(l, p.find((x) => x.operationId === 'prlv')!);
    expect(apres.operations.find((o) => o.id === 'prlv')).toMatchObject({ plannedFlowId: 'flow-electricite', plannedDate: '2027-01-15' });
    expect(props(apres).filter((x) => x.expectedDate === '2027-01-15')).toEqual([]);
    expect(occurrence(apres, 'flow-electricite', '2027-01-15', '2027-02-15').status).toBe('pointee');
    expect(missingFlows(apres, '2027-01-01', '2027-02-15').map((m) => m.expectedDate)).not.toContain('2027-01-15');
  });

  it('[niveau 2] une opération que retiennent deux flux sans motif, de notes 0,72 et 0,60 : chacun se propose', () => {
    const l = base([electricite(), sansMotif('flux-b', euros(-150), '2027-01-17')], [virement]);
    const p = props(l);
    expect(resume(p)).toEqual([
      ['vir', 'flow-electricite', '2027-01-15', false],
      ['vir', 'flux-b', '2027-01-17', false],
    ]);
    expect(p.find((x) => x.flowId === 'flow-electricite')!.score).toBeCloseTo(0.72, 2);
    expect(p.find((x) => x.flowId === 'flux-b')!.score).toBeCloseTo(0.6, 2);
  });

  it('[niveau 2] une opération que retiennent un flux sans motif mieux noté et un flux à motif moins bien noté, de plus de 0,1 : chacun se propose', () => {
    const aMotif: PlannedFlow = { ...sansMotif('flux-motif', euros(-100), '2027-01-19'), labelPattern: 'ABC', amountTolerance: { pct: 60 } };
    const l = base([electricite(), aMotif], [op('o', '2027-01-15', 'PRLV ABC', euros(-150))]);
    const p = props(l);
    expect(resume(p)).toEqual([
      ['o', 'flow-electricite', '2027-01-15', false],
      ['o', 'flux-motif', '2027-01-19', false],
    ]);
    const [sans, avec] = [p.find((x) => x.flowId === 'flow-electricite')!.score, p.find((x) => x.flowId === 'flux-motif')!.score];
    expect(sans - avec).toBeGreaterThan(0.1);
  });

  it('[niveau 2] point 3 — une occurrence d’un flux à motif que se disputent deux opérations de notes 0,95 et 0,75 : seule la première la prend, comme aujourd’hui', () => {
    const f: PlannedFlow = { id: 'flux-f', name: 'Fournisseur', kind: 'fixedCharge', amount: euros(-150), accountId: CC, periodicity: { interval: 1, unit: 'month', anchorDate: '2027-01-15' }, dateWindowDays: 5, amountTolerance: { pct: 40 }, labelPattern: 'FOURNISSEUR' };
    const l = base([f], [op('o1', '2027-01-16', 'PRLV FOURNISSEUR', euros(-150)), op('o2', '2027-01-18', 'PRLV FOURNISSEUR', euros(-100))]);
    const p = props(l);
    expect(resume(p)).toEqual([['o1', 'flux-f', '2027-01-15', true]]);
    expect(p[0]!.score).toBeCloseTo(0.95, 2);
    // La note de la seconde, seule face à l'occurrence : 0,75.
    expect(props(base([f], [l.operations[1]!]))[0]!.score).toBeCloseTo(0.75, 2);
  });
});

describe('#539 · B. en attendant, les calculs retiennent l’option la plus probable', () => {
  // Point 5 : −140,00 que retiennent « Électricité » (−150,00) et un second flux de −135,00, sans motif.
  const exemple = () => base([electricite(), sansMotif('flux-135', euros(-135), '2027-01-15')], [op('o140', '2027-01-15', 'PRLV SEPA QUELQUE CHOSE', euros(-140)), op('releve', '2027-01-22', 'CB AUTRE', -100)]);

  it('[niveau 2] point 5 — l’opération se propose pour les deux occurrences ; seule celle où sa note est la plus haute est à confirmer, l’autre compte au solde prévu puis est attendue, non reçue, sa proposition toujours rendue', () => {
    const l = exemple();
    const p = props(l);
    expect(resume(p)).toEqual([
      ['o140', 'flow-electricite', '2027-01-15', false],
      ['o140', 'flux-135', '2027-01-15', false],
    ]);
    expect(p.find((x) => x.flowId === 'flux-135')!.score).toBeGreaterThan(p.find((x) => x.flowId === 'flow-electricite')!.score);

    // Fenêtre ouverte : l'occurrence retenue est à confirmer, l'autre attendue, avec sa proposition.
    const retenue = occurrence(l, 'flux-135', '2027-01-15', '2027-01-17');
    const autre = occurrence(l, 'flow-electricite', '2027-01-15', '2027-01-17');
    expect(retenue.status).toBe('aConfirmer');
    expect(retenue.proposals!.map((x) => [x.operationId, x.retained])).toEqual([['o140', true]]);
    expect(autre.status).toBe('attendue');
    expect(autre.proposals!.map((x) => [x.operationId, x.retained])).toEqual([['o140', false]]);
    // L'autre compte au solde prévu ; la retenue n'y compte pas, l'opération y compte déjà.
    const solde = prevues(l, '2027-01-17', '2027-01-31');
    expect(solde).toContainEqual(['flow-electricite', '2027-01-15']);
    expect(solde).not.toContainEqual(['flux-135', '2027-01-15']);

    // Fenêtre passée : l'autre est attendue, non reçue ; la retenue, toujours à confirmer.
    expect(occurrence(l, 'flow-electricite', '2027-01-15', '2027-01-25').status).toBe('nonRecue');
    expect(occurrence(l, 'flux-135', '2027-01-15', '2027-01-25').status).toBe('aConfirmer');
    expect(missingFlows(l, '2027-01-01', '2027-01-25').map((m) => [m.flowId, m.expectedDate])).toEqual([['flow-electricite', '2027-01-15']]);
    // Sa proposition reste lisible et confirmable avec l'opération.
    const alertes = readAlerts(l, { today: '2027-01-25' }, ['matchProposal']);
    expect(alertes.map((a) => [a.operationId, a.flowId])).toEqual([
      ['o140', 'flux-135'],
      ['o140', 'flow-electricite'],
    ]);
  });

  it('[niveau 2] point 5 — l’opération confirmée pour l’occurrence non retenue : celle-ci est pointée, l’autre redevient sans proposition', () => {
    const l = exemple();
    const apres = confirmer(l, props(l).find((x) => x.flowId === 'flow-electricite')!);
    expect(occurrence(apres, 'flow-electricite', '2027-01-15', '2027-01-25').status).toBe('pointee');
    const autre = occurrence(apres, 'flux-135', '2027-01-15', '2027-01-25');
    expect(autre.status).toBe('nonRecue');
    expect(autre.proposals).toBeUndefined();
    expect(occurrence(apres, 'flux-135', '2027-01-15', '2027-01-17').status).toBe('attendue');
    expect(prevues(apres, '2027-01-17', '2027-01-31')).toContainEqual(['flux-135', '2027-01-15']);
  });

  it('[niveau 2] point 4 — à note égale, l’opération la plus ancienne est retenue pour l’occurrence ; l’autre reste proposée', () => {
    const l = base([electricite()], [op('apres', '2027-01-16', 'CB UN', euros(-150)), op('avant', '2027-01-14', 'CB DEUX', euros(-150))]);
    const p = props(l);
    expect(p).toHaveLength(2);
    expect(p[0]!.score).toBeCloseTo(p[1]!.score, 9);
    const o = occurrence(l, 'flow-electricite', '2027-01-15', '2027-01-17');
    expect(o.status).toBe('aConfirmer');
    // Rendues par note, à note égale par date ; la plus ancienne retenue.
    expect(o.proposals!.map((x) => [x.operationId, x.retained])).toEqual([
      ['avant', true],
      ['apres', false],
    ]);
  });

  it('[niveau 2] point 4 — à note égale, pour une opération, l’occurrence la plus ancienne est retenue', () => {
    const l = base([sansMotif('flux-14', euros(-150), '2027-01-14'), sansMotif('flux-16', euros(-150), '2027-01-16')], [op('o', '2027-01-15', 'CB UN', euros(-150))]);
    expect(props(l)).toHaveLength(2);
    expect(occurrence(l, 'flux-14', '2027-01-14', '2027-01-15').status).toBe('aConfirmer');
    expect(occurrence(l, 'flux-16', '2027-01-16', '2027-01-15').status).toBe('attendue');
    expect(prevues(l, '2027-01-15', '2027-01-31')).toEqual([['flux-16', '2027-01-16']]);
  });
});

describe('#539 · C. le cœur rend chaque option, la plus probable d’abord', () => {
  it('[niveau 2] point 6 — readAlerts rend chaque proposition avec sa note ; celles d’une même opération, de la mieux notée à la moins bien notée, à note égale par date', () => {
    const l = base(
      [sansMotif('flux-16', euros(-150), '2027-01-16'), sansMotif('flux-14', euros(-150), '2027-01-14'), sansMotif('flux-loin', euros(-150), '2027-01-18')],
      [op('o', '2027-01-15', 'CB UN', euros(-150))],
    );
    const a = readAlerts(l, { today: '2027-01-20' }, ['matchProposal']);
    expect(a.map((x) => x.flowId)).toEqual(['flux-14', 'flux-16', 'flux-loin']);
    expect(a.every((x) => typeof x.score === 'number')).toBe(true);
    expect(a[0]!.score).toBeCloseTo(a[1]!.score, 9);
    expect(a[1]!.score).toBeGreaterThan(a[2]!.score);
    // La liste à traiter, que rend la ligne de commande (`operations`), garde cet ordre et la note (ajouté par l'auditeur).
    const [ligne] = operationsToProcess(l, a);
    expect(ligne!.matchProposals.map((x) => [x.flowId, x.score])).toEqual(a.map((x) => [x.flowId, x.score]));
  });

  it('[niveau 2] point 6 — le constat dans readAlerts : le virement puis le prélèvement, chacun sur sa ligne, aucun caché', () => {
    const l = base([electricite()], [virement, prelevement]);
    const a = readAlerts(l, { today: '2027-01-20' }, ['matchProposal']);
    expect(a.map((x) => [x.operationId, x.flowId, x.auto])).toEqual(
      expect.arrayContaining([
        ['vir', 'flow-electricite', false],
        ['prlv', 'flow-electricite', false],
      ]),
    );
    expect(a).toHaveLength(2);
  });
});

describe('[niveau 1] #539 · principe 4.4, I10 : sans libellé reconnu, le doute ne se tranche pas sans l’utilisateur', () => {
  it('à l’import, une opération qu’un flux sans motif retient mieux qu’un flux à motif, fixe, se propose pour les deux sans s’appliquer ; le constat de même ; les flux ne changent pas', () => {
    // Ajouté par l'auditeur. Le flux à motif, non variable, prendrait l'opération d'office s'il se distinguait.
    const abonnement: PlannedFlow = {
      id: 'flux-abc', name: 'Abonnement', kind: 'fixedCharge', amount: euros(-120), accountId: CC,
      periodicity: { interval: 1, unit: 'month', anchorDate: '2027-01-19' }, dateWindowDays: 4, amountTolerance: { pct: 30 }, labelPattern: 'ABC',
    };
    for (const [flows, ops, attendu] of [
      [[electricite(), abonnement], [op('o', '2027-01-15', 'PRLV ABC', euros(-150))], [['o', 'flow-electricite', false], ['o', 'flux-abc', false]]],
      [[electricite()], [virement, prelevement], [['prlv', 'flow-electricite', false], ['vir', 'flow-electricite', false]]],
    ] as const) {
      let l = base([...flows], [...ops]);
      const avant = structuredClone(l.plannedFlows);
      const report = runPipeline(l, '2027-01-01', '2027-01-31', (p: Patch) => (l = applyPatchToLedger(l, p)));
      expect(report.proposals.map((p) => [p.operationId, p.flowId, p.auto]).sort()).toEqual(attendu);
      expect(report.autoMatched).toBe(0);
      for (const o of ops) expect(l.operations.find((x) => x.id === o.id)!.plannedFlowId, `${o.id} n’est rapprochée de rien sans confirmation`).toBeUndefined();
      expect(l.plannedFlows).toEqual(avant);
    }
  });
});
