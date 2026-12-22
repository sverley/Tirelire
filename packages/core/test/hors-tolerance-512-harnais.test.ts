/**
 * Harnais d'audit de #512 — un libellé reconnu hors tolérance se propose (points 1 à 4), et une
 * occurrence pour laquelle une opération se propose est « à confirmer », pas « attendue, non reçue »
 * (points 5 et 6). Côté cœur ; les écrans Plan et Flux (point 7) se vérifient sous jsdom, dans
 * `apps/web/test/a-confirmer-512-ecran-harnais.test.ts`. Tests du codeur retenus ; niveaux de
 * l'auditeur (D83) : 1 pour « jamais d'office » et « le flux n'est pas modifié » à l'import (principe 4.4, I10),
 * 2 pour les règles de D12 amendée. Données inventées (D84, D89).
 */
import { describe, expect, it } from 'vitest';
import {
  applyMatch,
  applyPatchToLedger,
  emptyLedger,
  euros,
  flowOccurrences,
  missingFlows,
  normalizeLabel,
  proposeMatches,
  readAlerts,
  runPipeline,
  type Patch,
  withPlannedOperations,
  type Ledger,
  type MatchProposal,
  type Operation,
  type PlannedFlow,
} from '../src/index.js';

const CC = 'acc-principal';
const LIVRET = 'acc-livret';
const AUTRE = 'acc-autre';

function op(id: string, date: string, label: string, amount: number, over: Partial<Operation> = {}): Operation {
  return { id, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated', ...over };
}

function flux(over: Partial<PlannedFlow> & Pick<PlannedFlow, 'id' | 'amount'>): PlannedFlow {
  return { name: over.id, kind: over.amount > 0 ? 'income' : 'fixedCharge', accountId: CC, dateWindowDays: 5, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-05' }, ...over };
}

function base(flows: PlannedFlow[], operations: Operation[]): Ledger {
  const l = emptyLedger();
  l.accounts.push(
    { id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(2000), openingDate: '2025-12-31' },
    { id: LIVRET, name: 'Livret A', kind: 'epargne', openingBalance: 0, openingDate: '2025-12-31' },
    { id: AUTRE, name: 'Autre livret', kind: 'epargne', openingBalance: 0, openingDate: '2025-12-31' },
  );
  l.plannedFlows.push(...flows);
  l.operations.push(...operations);
  return l;
}

const props = (l: Ledger, from = '2026-01-01', to = '2026-12-31') => proposeMatches(l, from, to);
const resume = (p: MatchProposal[]) => p.map((x) => [x.operationId, x.flowId, x.expectedDate, x.auto] as const);
const statuts = (l: Ledger, flowId: string, to = '2026-01-31', asOf = '2026-02-15') =>
  flowOccurrences(l, l.plannedFlows.find((f) => f.id === flowId)!, '2026-01-01', to, asOf).map((o) => [o.date, o.status] as const);

const allocation = flux({ id: 'caf', amount: euros(140), labelPattern: 'ALLOCATION', action: { categoryId: 'cat-alloc' } });

describe('#512 · A. un libellé reconnu hors tolérance se propose', () => {
  it('[niveau 2] cas 1 — montant saisi arrondi : 140,61 face à 140,00 se propose, jamais d’office, en disant le montant du flux', () => {
    const l = base([allocation], [op('a1', '2026-01-06', 'VIR ALLOCATION FAMILIALE', 14061)]);
    const p = props(l);
    expect(resume(p)).toEqual([['a1', 'caf', '2026-01-05', false]]);
    expect(p[0]!.reasons[1]).toMatch(/^libellé reconnu, montant différent de 140,00.€$/);
    expect(p[0]!.reasons[0]).toBe('date à 1 j');
  });

  it('[niveau 2] cas 2 et 6 — ordre permanent exécuté à 510,00 pour 550,00 : le virement vers sa destination se propose pour l’ordre', () => {
    const ordre = flux({ id: 'ordre', kind: 'transfer', amount: -euros(550), counterpartAccountId: LIVRET, labelPattern: 'VIR PERMANENT LIVRET' });
    const l = base([ordre], [op('v1', '2026-01-05', 'VIR PERMANENT LIVRET A', -euros(510), { transferAccountId: LIVRET })]);
    expect(resume(props(l))).toEqual([['v1', 'ordre', '2026-01-05', false]]);
    expect(props(l)[0]!.reasons[1]).toMatch(/^libellé reconnu, montant différent de 550,00.€$/);
  });

  it('[niveau 2] cas 3 — changement durable : 78,53 chaque mois pour 140,61 au flux se propose chaque mois', () => {
    const f = flux({ id: 'caf', amount: 14061, labelPattern: 'ALLOCATION' });
    const ops = ['01', '02', '03'].map((m) => op(`a${m}`, `2026-${m}-05`, 'VIR ALLOCATION', 7853));
    expect(resume(props(base([f], ops)))).toEqual([
      ['a01', 'caf', '2026-01-05', false],
      ['a02', 'caf', '2026-02-05', false],
      ['a03', 'caf', '2026-03-05', false],
    ]);
  });

  it('[niveau 2] cas 4 — occurrence exceptionnelle : le salaire porté d’une prime se propose pour son occurrence', () => {
    const salaire = flux({ id: 'salaire', amount: euros(2000), labelPattern: 'SALAIRE', amountTolerance: { pct: 5 } });
    const l = base([salaire], [op('s1', '2026-01-04', 'VIR SALAIRE JANVIER', euros(3100))]);
    expect(resume(props(l))).toEqual([['s1', 'salaire', '2026-01-05', false]]);
  });

  it('[niveau 2] un flux sans motif ne propose rien hors de sa tolérance', () => {
    const l = base([flux({ id: 'loyer', amount: euros(650) })], [op('l1', '2026-01-05', 'VIR LOYER', euros(600))]);
    expect(props(l)).toEqual([]);
  });

  it('[niveau 2] hors de la fenêtre, hors de la validité, d’un autre compte ou d’un autre signe : rien ne se propose', () => {
    expect(props(base([allocation], [op('a1', '2026-01-15', 'VIR ALLOCATION', 14061)]))).toEqual([]);
    expect(props(base([{ ...allocation, activeFrom: '2026-02-01' }], [op('a1', '2026-01-06', 'VIR ALLOCATION', 14061)]))).toEqual([]);
    expect(props(base([allocation], [op('a1', '2026-01-06', 'VIR ALLOCATION', 14061, { accountId: LIVRET })]))).toEqual([]);
    expect(props(base([allocation], [op('a1', '2026-01-06', 'VIR ALLOCATION', -14061)]))).toEqual([]);
  });

  it('[niveau 2] un virement de destination connue que l’ordre d’un autre compte reconnaît hors tolérance : rien ne se propose', () => {
    const ordre = flux({ id: 'ordre', kind: 'transfer', amount: -euros(550), counterpartAccountId: AUTRE, labelPattern: 'VIR PERMANENT' });
    const l = base([ordre], [op('v1', '2026-01-05', 'VIR PERMANENT LIVRET A', -euros(510), { transferAccountId: LIVRET })]);
    expect(props(l)).toEqual([]);
    // Un flux qui n'est pas un ordre ne se propose pas non plus pour un virement de destination connue.
    const charge = flux({ id: 'charge', amount: -euros(550), labelPattern: 'VIR PERMANENT' });
    expect(props(base([charge], [op('v1', '2026-01-05', 'VIR PERMANENT LIVRET A', -euros(510), { transferAccountId: LIVRET })]))).toEqual([]);
  });

  it('[niveau 2] point 3 — une opération qu’un flux retient dans sa tolérance, face à un autre dont le motif la reconnaît hors tolérance : rapprochée d’office, comme aujourd’hui', () => {
    const a = flux({ id: 'a', amount: -euros(30), labelPattern: 'ABONNEMENT' });
    const b = flux({ id: 'b', amount: -euros(90), labelPattern: 'ABONNEMENT' });
    expect(resume(props(base([a, b], [op('o1', '2026-01-05', 'PRLV ABONNEMENT', -euros(30))])))).toEqual([['o1', 'a', '2026-01-05', true]]);
  });

  it('[niveau 2] point 3 — deux opérations pour une même occurrence, l’une dans la tolérance, l’autre hors : seule la première rapproche', () => {
    const l = base([allocation], [op('dans', '2026-01-05', 'VIR ALLOCATION', euros(140)), op('hors', '2026-01-05', 'VIR ALLOCATION', 14061)]);
    expect(resume(props(l))).toEqual([['dans', 'caf', '2026-01-05', true]]);
    // Et la première, seulement proposée (flux variable) : la seconde ne se propose pas davantage.
    const v = { ...allocation, variable: true, amountTolerance: { abs: 0 } };
    expect(resume(props(base([v], [op('dans', '2026-01-05', 'VIR ALLOCATION', euros(140)), op('hors', '2026-01-05', 'VIR ALLOCATION', euros(300))])))).toEqual([['dans', 'caf', '2026-01-05', false]]);
  });

  it('[niveau 2] point 3 — une occurrence qu’une opération rapproche déjà ne se propose pas hors tolérance', () => {
    const l = base([allocation], [op('deja', '2026-01-05', 'VIR ALLOCATION', euros(140), { plannedFlowId: 'caf', plannedDate: '2026-01-05', state: 'reconciled' }), op('hors', '2026-01-06', 'VIR ALLOCATION', 14061)]);
    expect(props(l)).toEqual([]);
  });

  it('[niveau 2] point 3 — entre elles, la même règle dans les deux sens, sans jamais rapprocher d’office', () => {
    // Deux flux dont les motifs reconnaissent l'opération hors tolérance, à notes égales : chacun se propose.
    const a = flux({ id: 'a', amount: euros(100), labelPattern: 'VIR' });
    const b = flux({ id: 'b', amount: euros(100), labelPattern: 'ALLOCATION' });
    expect(resume(props(base([a, b], [op('o1', '2026-01-05', 'VIR ALLOCATION', euros(150))]))).sort()).toEqual([
      ['o1', 'a', '2026-01-05', false],
      ['o1', 'b', '2026-01-05', false],
    ]);
    // L'un bien mieux noté (montant plus proche) se propose seul.
    const c = flux({ id: 'c', amount: euros(145), labelPattern: 'ALLOCATION' });
    const d = flux({ id: 'd', amount: euros(10), labelPattern: 'VIR', dateWindowDays: 1 });
    expect(resume(props(base([c, d], [op('o1', '2026-01-06', 'VIR ALLOCATION', euros(150))])))).toEqual([['o1', 'c', '2026-01-05', false]]);
    // Deux opérations hors tolérance, à notes égales, pour la même occurrence : chacune se propose.
    expect(resume(props(base([allocation], [op('h1', '2026-01-05', 'VIR ALLOCATION', 14061), op('h2', '2026-01-05', 'VIR ALLOCATION', 13939)]))).sort()).toEqual([
      ['h1', 'caf', '2026-01-05', false],
      ['h2', 'caf', '2026-01-05', false],
    ]);
    // L'une bien mieux notée : elle se propose seule.
    expect(resume(props(base([allocation], [op('h1', '2026-01-05', 'VIR ALLOCATION', 14061), op('h2', '2026-01-09', 'VIR ALLOCATION', euros(20))])))).toEqual([['h1', 'caf', '2026-01-05', false]]);
  });

  it('[niveau 2] point 4 — confirmée, la proposition rapproche : l’opération prend la ventilation du flux, garde son montant, le flux ne change pas', () => {
    const l = base([allocation], [op('a1', '2026-01-06', 'VIR ALLOCATION', 14061)]);
    const p = props(l)[0]!;
    const apres = applyPatchToLedger(l, applyMatch(l, p));
    const o = apres.operations.find((x) => x.id === 'a1')!;
    expect(o).toMatchObject({ plannedFlowId: 'caf', plannedDate: '2026-01-05', amount: 14061, state: 'reconciled' });
    expect(apres.subOperations.filter((s) => s.operationId === 'a1').map((s) => s.categoryId)).toEqual(['cat-alloc']);
    expect(apres.plannedFlows).toEqual(l.plannedFlows);
  });
});

describe('#512 · B. une occurrence proposée est « à confirmer », pas « non reçue »', () => {
  it('[niveau 2] cas 1 — fenêtre close, l’occurrence proposée hors tolérance est à confirmer, hors des manques et des alertes', () => {
    const l = base([allocation], [op('a1', '2026-01-06', 'VIR ALLOCATION', 14061)]);
    const occ = flowOccurrences(l, allocation, '2026-01-01', '2026-01-31', '2026-02-15');
    expect(occ.map((o) => o.status)).toEqual(['aConfirmer']);
    expect(occ[0]!.proposals!.map((p) => [p.operationId, p.operationDate, p.operationAmount])).toEqual([['a1', '2026-01-06', 14061]]);
    expect(missingFlows(l, '2026-01-01', '2026-02-15').filter((m) => m.expectedDate < '2026-02-01')).toEqual([]);
    expect(readAlerts(l, { today: '2026-02-15' }, ['missingFlow']).filter((m) => m.expectedDate < '2026-02-01')).toEqual([]);
  });

  it('[niveau 2] cas 5 — montant exact, flux sans motif : l’occurrence proposée est à confirmer, que sa fenêtre coure ou soit close', () => {
    const loyer = flux({ id: 'loyer', amount: euros(650) });
    const l = base([loyer], [op('l1', '2026-01-05', 'VIR M DUPONT', euros(650))]);
    expect(statuts(l, 'loyer')).toEqual([['2026-01-05', 'aConfirmer']]);
    expect(statuts(l, 'loyer', '2026-01-31', '2026-01-07')).toEqual([['2026-01-05', 'aConfirmer']]);
    expect(missingFlows(l, '2026-01-01', '2026-02-15').filter((m) => m.expectedDate < '2026-02-01')).toEqual([]);
  });

  it('[niveau 2] cas 2 — l’ordre exécuté à un autre montant n’est pas dit non reçu, mois après mois', () => {
    const ordre = flux({ id: 'ordre', kind: 'transfer', amount: -euros(550), counterpartAccountId: LIVRET, labelPattern: 'VIR PERMANENT LIVRET' });
    const ops = ['01', '02', '03'].map((m) => op(`v${m}`, `2026-${m}-05`, 'VIR PERMANENT LIVRET A', -euros(510), { transferAccountId: LIVRET }));
    const l = base([ordre], ops);
    expect(statuts(l, 'ordre', '2026-03-31', '2026-04-15').map(([, s]) => s)).toEqual(['aConfirmer', 'aConfirmer', 'aConfirmer']);
    expect(missingFlows(l, '2026-01-01', '2026-04-15').filter((m) => m.expectedDate < '2026-04-01')).toEqual([]);
  });

  it('[niveau 2] point 5 — confirmée, l’occurrence est rapprochée ; la proposition disparue, elle redevient « attendue, non reçue »', () => {
    const autre = flux({ id: 'autre', amount: euros(141), labelPattern: 'ALLOCATION', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-07' }, variable: true });
    // #600 : le relevé va au-delà des fenêtres.
    const releve = op('z', '2026-01-20', 'CB AUTRE', -100);
    const l = base([allocation, autre], [op('a1', '2026-01-06', 'VIR ALLOCATION', 14061), releve]);
    // Le flux variable la retient dans sa tolérance : elle se propose pour lui, pas pour « caf » hors tolérance.
    expect(resume(props(l))).toEqual([['a1', 'autre', '2026-01-07', false]]);
    expect(statuts(l, 'caf')).toEqual([['2026-01-05', 'nonRecue']]);
    expect(statuts(l, 'autre')).toEqual([['2026-01-07', 'aConfirmer']]);
    // Sans le flux variable, elle se propose pour « caf » ; confirmée, l'occurrence est rapprochée.
    const seul = base([allocation], [op('a1', '2026-01-06', 'VIR ALLOCATION', 14061)]);
    const confirme = applyPatchToLedger(seul, applyMatch(seul, props(seul)[0]!));
    expect(statuts(confirme, 'caf')).toEqual([['2026-01-05', 'pointee']]);
    // L'opération rapproche autre chose (une occurrence d'un autre flux) : la proposition disparaît, l'occurrence redevient non reçue.
    const ailleurs = base([allocation, autre], [op('a1', '2026-01-06', 'VIR ALLOCATION', 14061), releve]);
    const p = props(ailleurs)[0]!;
    const fait = applyPatchToLedger(ailleurs, applyMatch(ailleurs, p));
    expect(statuts(fait, 'caf')).toEqual([['2026-01-05', 'nonRecue']]);
    expect(statuts(seul, 'caf')).toEqual([['2026-01-05', 'aConfirmer']]);
    expect(missingFlows(fait, '2026-01-01', '2026-02-15').filter((m) => m.expectedDate < '2026-02-01').map((m) => m.flowId)).toEqual(['caf']);
  });

  it('[niveau 2] point 6 — une occurrence à confirmer ne compte pas au solde prévu : l’opération proposée y compte déjà', () => {
    const loyer = flux({ id: 'loyer', amount: euros(650) });
    const l = base([loyer], [op('l1', '2026-01-05', 'VIR M DUPONT', euros(650))]);
    const prevues = (x: Ledger) => withPlannedOperations(x, '2026-01-07', '2026-02-28').ledger.operations.filter((o) => !x.operations.some((y) => y.id === o.id)).map((o) => o.date);
    // Janvier, à confirmer, ne compte pas ; février, attendu, compte.
    expect(prevues(l)).toEqual(['2026-02-05']);
    // Sans l'opération, janvier, encore dans sa fenêtre, compte.
    expect(prevues(base([loyer], [op('x', '2025-12-31', 'AUTRE', -100)]))).toEqual(['2026-01-05', '2026-02-05']);
  });
});

describe('[niveau 1] #512 · principe 4.4, I10 : hors tolérance, rien ne se rapproche sans l’utilisateur', () => {
  it('à l’import, l’ordre exécuté à un autre montant et l’allocation arrondie se proposent sans s’appliquer ; le flux ne change pas', () => {
    const ordre = flux({ id: 'ordre', kind: 'transfer', amount: -euros(550), counterpartAccountId: LIVRET, labelPattern: 'VIR PERMANENT LIVRET' });
    let l = base([allocation, ordre], [op('a1', '2026-01-06', 'VIR ALLOCATION FAMILIALE', 14061), op('v1', '2026-01-05', 'VIR PERMANENT LIVRET A', -euros(510), { transferAccountId: LIVRET })]);
    const avant = structuredClone(l.plannedFlows);
    const report = runPipeline(l, '2026-01-01', '2026-01-31', (p: Patch) => (l = applyPatchToLedger(l, p)));
    expect(report.proposals.map((p) => [p.operationId, p.flowId, p.auto]).sort()).toEqual([
      ['a1', 'caf', false],
      ['v1', 'ordre', false],
    ]);
    expect(report.autoMatched).toBe(0);
    for (const id of ['a1', 'v1']) expect(l.operations.find((o) => o.id === id)!.plannedFlowId, `${id} n’est rapprochée de rien sans confirmation`).toBeUndefined();
    expect(l.plannedFlows).toEqual(avant);
  });
});
