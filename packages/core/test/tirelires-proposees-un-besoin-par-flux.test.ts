/**
 * Test du codeur de #459, tour 3 : un besoin à échéance ne provisionne qu'un flux (point 6), sur des
 * données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { computePlan, emptyLedger, euros, keepTirelireProposal, readTirelireProposals, type DueDateProposal, type Ledger, type Need, type PlannedFlow } from '../src/index.js';

const JOUR = '2026-09-15';

function projet(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'cc', name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' });
  l.tirelires.push({ id: 'impots', name: 'Impôts', placement: [], openingBalances: [], openingDate: '2025-01-01', rollover: { mode: 'unlimited' } });
  return l;
}
function flux(l: Ledger, id: string, montant: number, date: string, kind: PlannedFlow['kind'] = 'fixedCharge'): void {
  l.plannedFlows.push({ id, name: id, kind, amount: -euros(montant), accountId: 'cc', periodicity: { interval: 1, unit: 'year', anchorDate: date }, dateWindowDays: 5, action: { tirelireId: 'impots' } });
}
function besoin(l: Ledger, id: string, montant: number, date: string, extra: Partial<Need> = {}): void {
  l.needs.push({ id, tirelireId: 'impots', kind: 'dueDate', name: id, amount: euros(montant), periodicity: { interval: 12, unit: 'month', anchorDate: date }, priority: 10, ...extra });
}
const echeances = (l: Ledger) => readTirelireProposals(l, JOUR).proposals.filter((p): p is DueDateProposal => p.kind === 'dueDate');
const lues = (l: Ledger) => echeances(l).map((p) => [p.flowId, p.existingNeed?.needId]);
function garder(l: Ledger, flowId: string): void {
  const r = keepTirelireProposal(l, JOUR, `echeance:${flowId}`, {}, () => `besoin-${flowId}`);
  if (!r.ok) throw new Error(r.message);
  expect(r.newTirelire).toBe(false);
  l.needs.push(...(r.ecriture.needs ?? []));
  for (const f of r.ecriture.plannedFlows ?? []) l.plannedFlows[l.plannedFlows.findIndex((x) => x.id === f.id)] = f;
}

describe('#459 · 6 : un besoin à échéance ne provisionne qu’un flux', () => {
  const cas = (['fixedCharge', 'dueDate'] as const).flatMap((genre) =>
    ['2025-11-15', '2026-02-10'].flatMap((date) => [['fonciere', 'habitation'], ['habitation', 'fonciere']].map((ordre) => ({ genre, date, ordre }))),
  );
  it.each(cas)('[niveau 4] deux charges de la même tirelire, $genre, la seconde au $date, gardées dans l’ordre $ordre : deux besoins, 150 € par période', ({ genre, date, ordre }) => {
    const l = projet();
    flux(l, 'fonciere', 1200, '2025-11-15', genre);
    flux(l, 'habitation', 600, date, genre);
    expect(lues(l)).toEqual([['fonciere', undefined], ['habitation', undefined]]);
    garder(l, ordre[0]!);
    expect(lues(l)).toEqual([[ordre[1], undefined]]);
    garder(l, ordre[1]!);
    expect(lues(l)).toEqual([]);
    expect(l.needs.map((n) => n.amount).sort()).toEqual([euros(1200), euros(600)]);
    const lignes = computePlan(l, JOUR).lines.filter((x) => l.needs.some((n) => n.id === x.needId));
    expect(lignes.reduce((s, x) => s + x.cruise, 0)).toBe(euros(150));
  });

  it('[niveau 4] le besoin du flux : même rythme et quinze jours au plus ; sinon un besoin nouveau dans la même tirelire', () => {
    const avec = (date: string, extra: Partial<Need> = {}) => {
      const l = projet();
      flux(l, 'fonciere', 1200, '2025-11-15');
      besoin(l, 'b', 1200, date, extra);
      return lues(l);
    };
    for (const date of ['2025-10-31', '2025-11-15', '2025-11-30']) expect(avec(date)).toEqual([['fonciere', 'b']]);
    for (const date of ['2025-10-30', '2025-12-01']) expect(avec(date)).toEqual([['fonciere', undefined]]);
    expect(avec('2025-11-15', { periodicity: { interval: 6, unit: 'month', anchorDate: '2025-11-15' } })).toEqual([['fonciere', undefined]]);
    expect(avec('2025-11-15', { activeTo: '2026-08-31' })).toEqual([['fonciere', undefined]]);
  });

  it('[niveau 4] un pour un : la date la plus proche, puis le montant ; les échéances sont servies avant les charges fixes', () => {
    const l = projet();
    flux(l, 'fonciere', 1200, '2025-11-15');
    flux(l, 'habitation', 600, '2025-11-15');
    besoin(l, 'petit', 600, '2025-11-15');
    besoin(l, 'grand', 1200, '2025-11-15');
    expect(lues(l)).toEqual([['fonciere', 'grand'], ['habitation', 'petit']]);
    l.needs[0]!.periodicity!.anchorDate = '2025-11-10';
    l.needs[1]!.activeTo = '2026-08-31';
    l.plannedFlows[1]!.periodicity.anchorDate = '2025-11-12';
    expect(lues(l)).toEqual([['fonciere', undefined], ['habitation', 'petit']]);
    // Déjà échéance, la plus éloignée passe d'abord : l'autre n'a plus le sien.
    l.plannedFlows[0]!.kind = 'dueDate';
    expect(lues(l)).toEqual([['habitation', undefined]]);
  });

  it('[niveau 4] une échéance que ne provisionnent que les besoins d’autres flux se propose, sauf s’ils suffisent à toutes ou si l’un n’est à personne', () => {
    const l = projet();
    flux(l, 'fonciere', 1200, '2025-11-15', 'dueDate');
    flux(l, 'habitation', 600, '2026-02-10', 'dueDate');
    besoin(l, 'b', 1200, '2025-11-15');
    expect(lues(l)).toEqual([['habitation', undefined]]);
    l.needs[0]!.amount = euros(1800);
    expect(lues(l)).toEqual([]);
    l.needs[0]!.amount = euros(1200);
    besoin(l, 'seul', 10, '2025-06-01');
    expect(lues(l)).toEqual([]);
  });
});
