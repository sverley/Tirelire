/**
 * Harnais d'audit de #532 — une série arrêtée ne se propose pas comme un flux en cours, au cœur
 * (`readDetectedSeries`, `stoppedSeriesEnd`), sans écran. Composé par l'auditeur à partir des tests du
 * codeur, retenus tels quels, mis au seuil d'une occurrence manquée au second tour (porteur, 20/12). Chaque titre dit le point du « Fait quand » qu'il tranche et son niveau
 * (D83) : la règle de D95 étendue, un cas faux si elle tombe, l'usage restant possible (niveau 2).
 */
import { describe, expect, it } from 'vitest';
import {
  computePlan,
  emptyLedger,
  euros,
  flowOccurrences,
  normalizeLabel,
  readDetectedSeries,
  recordFlowFromOperations,
  type Ledger,
  type Operation,
  type Patch,
  type PlannedFlow,
} from '../src/index.js';

const CC = 'acc-principal';
const LIVRET = 'livret';
const L = '2026-11-30';

let n = 0;
function op(date: string, label: string, amount: number, accountId = CC): Operation {
  return { id: `op${String(++n).padStart(4, '0')}`, accountId, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated' };
}

/** Un compte principal dont la dernière opération importée est le 30/11/2026, et un livret. */
function base(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push(
    { id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' },
    { id: LIVRET, name: 'Livret A', kind: 'epargne', openingBalance: 0, openingDate: '2020-01-01' },
  );
  l.operations.push(op(L, 'CB BOULANGERIE DU COIN', -euros(4)));
  return l;
}

function avec(dates: string[], label = 'PRLV SEPA ABONNEMENT ALPHA', accountId = CC): Ledger {
  const l = base();
  for (const d of dates) l.operations.push(op(d, label, -euros(29), accountId));
  return l;
}

/** Ce que devient la série d'un historique : arrêtée, en cours, ou absente. */
function etat(l: Ledger, lecture = '2026-12-20'): string {
  const r = readDetectedSeries(l, lecture);
  if (r.stopped.length && !r.series.length) return 'arrêtée';
  if (r.series.length && !r.stopped.length) return 'en cours';
  return `? ${r.series.length} en cours, ${r.stopped.length} arrêtée(s)`;
}

function mensuel(de: string, a: string, jour = 5): string[] {
  const out: string[] = [];
  let [y, m] = de.split('-').map(Number) as [number, number];
  for (;;) {
    const d = `${y}-${String(m).padStart(2, '0')}-${String(jour).padStart(2, '0')}`;
    if (d > a) return out;
    out.push(d);
    if (++m > 12) {
      m = 1;
      y++;
    }
  }
}

function appliquer(l: Ledger, r: { flow: PlannedFlow; patch: Patch }): Ledger {
  const parId = new Map(r.patch.operations.map((o) => [o.id, o]));
  return { ...l, plannedFlows: [...l.plannedFlows, r.flow], operations: l.operations.map((o) => parId.get(o.id) ?? o), subOperations: [...l.subOperations, ...r.patch.subOperations] };
}

describe('#532 · 1 — une série arrêtée, à la dernière opération importée de son compte', () => {
  it('[niveau 2] mensuelle ancrée le 05 : dernière le 05/10/2026 arrêtée, le 05/11/2026 en cours', () => {
    expect(etat(avec(['2026-08-05', '2026-09-05', '2026-10-05']))).toBe('arrêtée');
    expect(etat(avec(['2026-09-05', '2026-10-05', '2026-11-05']))).toBe('en cours');
  });
  it('[niveau 2] mensuelle ancrée le 25 : dernière le 25/10/2026 en cours (25/11 + 5 = 30/11, pas avant L)', () => {
    expect(etat(avec(['2026-08-25', '2026-09-25', '2026-10-25']))).toBe('en cours');
  });
  it('[niveau 2] hebdomadaire : dernière le 21/11/2026 arrêtée, le 22/11/2026 en cours', () => {
    expect(etat(avec(['2026-11-07', '2026-11-14', '2026-11-21']))).toBe('arrêtée');
    expect(etat(avec(['2026-11-08', '2026-11-15', '2026-11-22']))).toBe('en cours');
  });
  it('[niveau 2] trimestrielle ancrée le 01 : dernière le 01/08/2026 arrêtée, le 01/09/2026 en cours', () => {
    expect(etat(avec(['2026-02-01', '2026-05-01', '2026-08-01']))).toBe('arrêtée');
    expect(etat(avec(['2026-03-01', '2026-06-01', '2026-09-01']))).toBe('en cours');
  });
  it('[niveau 2] annuelle : dernière le 10/11/2025 arrêtée, le 10/12/2025 en cours', () => {
    expect(etat(avec(['2024-11-10', '2025-11-10']))).toBe('arrêtée');
    expect(etat(avec(['2024-12-10', '2025-12-10']))).toBe('en cours');
  });
  it('[niveau 2] la salle de sport du constat, mensuelle de janvier 2021 au 05/06/2022 : arrêtée, sans « prochaine » à proposer', () => {
    const l = avec(mensuel('2021-01', '2022-06-30'), 'PRLV SEPA SALLE DE SPORT');
    const r = readDetectedSeries(l, '2026-12-20');
    expect(r.series).toEqual([]);
    expect(r.stopped.map((s) => [s.flow.name, s.operations.length, s.flow.activeTo])).toEqual([[expect.any(String), 18, '2022-06-05']]);
  });
  it('[niveau 2] la date de lecture n’y entre pas : le même historique lu à toute date donne les mêmes séries arrêtées', () => {
    const l = avec(['2026-07-05', '2026-08-05', '2026-09-05']);
    for (const lecture of ['2026-09-06', '2026-11-30', '2026-12-20', '2031-01-01']) expect(etat(l, lecture)).toBe('arrêtée');
    const vive = avec(['2026-09-05', '2026-10-05', '2026-11-05']);
    for (const lecture of ['2026-10-06', '2027-06-01', '2031-01-01']) expect(etat(vive, lecture)).toBe('en cours');
  });
  it('[niveau 2] compte par compte : un livret dont l’import s’arrête plus tôt se mesure à sa propre dernière opération', () => {
    const l = avec(['2026-01-05', '2026-02-05', '2026-03-05'], 'VIR INTERETS LIVRET', LIVRET);
    l.operations.push(op('2026-03-31', 'FRAIS DIVERS LIVRET', -euros(1), LIVRET));
    expect(etat(l)).toBe('en cours');
    // Le même livret importé jusqu'au 30/11 : la série est arrêtée.
    l.operations.push(op(L, 'FRAIS DIVERS LIVRET', -euros(1), LIVRET));
    expect(etat(l)).toBe('arrêtée');
  });
  it('[niveau 2] un historique importé il y a longtemps n’arrête pas ses séries : seule la dernière opération du compte compte', () => {
    const l = emptyLedger({ periodStartDay: 1 });
    l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: 0, openingDate: '2020-01-01' });
    for (const d of mensuel('2024-01', '2024-06-30')) l.operations.push(op(d, 'PRLV SEPA ABONNEMENT ALPHA', -euros(29)));
    expect(etat(l, '2026-12-20')).toBe('en cours');
  });
  it('[niveau 2] interrompue puis reprise : le tronçon ancien est arrêté, le vivant en cours ; gardé, le vivant porte l’ancien, qui sort de la liste', () => {
    const l = avec([...mensuel('2023-01', '2023-12-31'), ...mensuel('2026-06', '2026-11-30')], 'PRLV SEPA ASSURANCE AUTO');
    const r = readDetectedSeries(l, '2026-12-20');
    expect(r.series.map((s) => s.operations[0]!.date)).toEqual(['2026-06-05']);
    expect(r.stopped.map((s) => s.operations[0]!.date)).toEqual(['2023-01-05']);
    const vivant = r.series[0]!;
    const garde = recordFlowFromOperations(l, { ...vivant.flow, id: 'flux-vivant' }, vivant.operations.map((o) => o.id))!;
    const apres = readDetectedSeries(appliquer(l, garde), '2026-12-20');
    expect(apres.series).toEqual([]);
    expect(apres.stopped).toEqual([]);
  });
});

describe('#532 · 3 — une série arrêtée gardée donne un flux clos à F', () => {
  const salle = () => avec(mensuel('2021-01', '2022-06-30'), 'PRLV SEPA SALLE DE SPORT');

  it('[niveau 2] le flux porte F, reprend toutes les opérations, ne produit rien après F, et n’entre pas au plan d’une période après F', () => {
    const l = salle();
    const s = readDetectedSeries(l, '2026-12-20').stopped[0]!;
    const r = recordFlowFromOperations(l, { ...s.flow, id: 'flux-salle' }, s.operations.map((o) => o.id))!;
    expect(r.flow.activeTo).toBe('2022-06-05');
    expect(r.patch.operations).toHaveLength(18);
    const l2 = appliquer(l, r);
    const occ = flowOccurrences(l2, r.flow, '2021-01-01', L, L);
    expect(occ.every((o) => o.date <= '2022-06-05')).toBe(true);
    expect(occ.filter((o) => o.status !== 'pointee')).toEqual([]);
    expect(computePlan(l2, '2026-11-15').fixedCharges.map((x) => x.flowId)).not.toContain('flux-salle');
    expect(computePlan(l2, '2022-03-15').fixedCharges.map((x) => x.flowId)).toContain('flux-salle');
    // Gardée, elle est portée par le budget : elle sort de la liste.
    expect(readDetectedSeries(l2, '2026-12-20').stopped).toEqual([]);
  });

  it('[niveau 2] F est la plus tardive de la date de la dernière opération et de son occurrence', () => {
    const tard = avec(['2026-06-05', '2026-07-05', '2026-08-07']);
    expect(readDetectedSeries(tard, '2026-12-20').stopped[0]!.flow.activeTo).toBe('2026-08-07');
    const tot = avec(['2026-06-05', '2026-07-05', '2026-08-02']);
    expect(readDetectedSeries(tot, '2026-12-20').stopped[0]!.flow.activeTo).toBe('2026-08-05');
    const s = readDetectedSeries(tot, '2026-12-20').stopped[0]!;
    expect(recordFlowFromOperations(tot, { ...s.flow, id: 'f' }, s.operations.map((o) => o.id))!.patch.operations).toHaveLength(3);
  });

  it('[niveau 2] une série en cours gardée donne un flux sans date de fin', () => {
    const s = readDetectedSeries(avec(['2026-09-05', '2026-10-05', '2026-11-05']), '2026-12-20').series[0]!;
    expect(s.flow.activeTo).toBeUndefined();
  });
});
