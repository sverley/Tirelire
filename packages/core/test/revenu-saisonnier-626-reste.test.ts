/**
 * Tests du codeur de #626, tour 2 — ce qui reste à recevoir d'une saison (points 3, 6 et 7).
 * Données inventées (D84) : l'exemple de référence de l'issue.
 */
import { describe, expect, it } from 'vitest';
import { IncomeChargesSection, applyMatch, applyPatchToLedger, budgetPeriodContaining, emptyLedger, euros, flowAdvancedFields, formatCents, proposeMatches, readToAdjust, reviewSeasons, type ISODate, type Ledger } from '../src/index.js';
import { seasonForecast, seasonalIncome } from '../src/saison.js';

/** « Location d'été », 9 600,00 par an, de mai à août, déclarée le 5 janvier. */
function declare() {
  const l = emptyLedger({ periodStartDay: 1, principalCushion: 0 });
  l.accounts.push({ id: 'c', name: 'Compte courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-01-01' });
  l.plannedFlows.push({ id: 'paie', name: 'Salaire', kind: 'income', amount: euros(3000), accountId: 'c', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-02' }, dateWindowDays: 5 });
  let n = 0;
  const table = (k: keyof Ledger) => l[k] as unknown as Array<{ id: string }>;
  const s = new IncomeChargesSection({
    ledger: l,
    asOf: '2026-01-05',
    upsert: (k: keyof Ledger, row: { id: string }) => {
      const i = table(k).findIndex((x) => x.id === row.id);
      if (i < 0) table(k).push(row);
      else table(k)[i] = row;
    },
    remove: (k: keyof Ledger, id: string) => table(k).splice(table(k).findIndex((x) => x.id === id), 1),
    newId: () => `n${++n}`,
    mainAccountId: () => 'c',
    periodStart: () => budgetPeriodContaining('2026-01-05', 1).start,
  } as never);
  expect(s.ajouter('income', { name: 'Location d’été', amount: undefined, accountId: 'c', seasonal: true, annualTotal: euros(9600), months: [5, 6, 7, 8] })).toMatchObject({ ok: true });
  const flux = () => l.plannedFlows.find((f) => f.name.startsWith('Location'))!;
  expect(s.enregistrerPanneau(flux(), 'income', { ...flowAdvancedFields(flux()), labelPattern: 'location' })).toBe('');
  const operation = (date: ISODate, montant: number, label: string, origin: 'manual' | 'imported') => {
    const id = `${origin}-${date}-${montant}`;
    l.operations.push({ id, accountId: 'c', origin, date, label, normalizedLabel: label.toLowerCase(), amount: euros(montant), state: origin === 'manual' ? 'locked' : 'untreated' });
    return id;
  };
  return {
    l,
    parts: (le: ISODate) => seasonForecast(l, seasonalIncome(l, flux())!, '2026-01-01', '2026-12-31', le).map((p) => [p.date, p.amount / 100]),
    /** Un relevé importé jusqu'à cette date, sans versement. */
    releve: (le: ISODate) => void operation(le, -1, 'CB', 'imported'),
    recu: (date: ISODate, montant: number) => {
      operation(date, montant, 'VIR LOCATION', 'imported');
      for (const p of proposeMatches(l, '2026-01-01', '2026-12-31').filter((x) => x.flowId === flux().id)) {
        const { operations, subOperations } = applyPatchToLedger(l, applyMatch(l, p));
        l.operations.splice(0, Infinity, ...operations);
        l.subOperations.splice(0, Infinity, ...subOperations);
      }
    },
    /** Une saisie rangée dans la réserve. */
    saisie: (date: ISODate, montant: number) => {
      const operationId = operation(date, montant, 'Location', 'manual');
      l.subOperations.push({ id: `${operationId}-1`, operationId, tirelireId: seasonalIncome(l, flux())!.reserve.id, share: { kind: 'variable' } } as never);
    },
    reste: (le: ISODate) => readToAdjust(l, le).awaitingReserves.map((x) => x.season && x.season.remaining / 100),
    message: (le: ISODate) => readToAdjust(l, le).awaitingReserves[0]?.message,
    ligne: (le: ISODate) => reviewSeasons(l, le).map((x) => [x.payments, x.received / 100, x.declared / 100, x.expected / 100]),
  };
}

describe('[niveau 4] #626 · 6 et 7. ce qui reste à recevoir', () => {
  it('6 — sans relevé importé, une part déjà comptée à sa date n’est plus à recevoir', () => {
    const b = declare();
    expect(['2026-05-20', '2026-06-10', '2026-07-10'].map(b.reste)).toEqual([[9600], [7200], [4800]]);
  });
  it('6 et 7 — un versement saisi à l’avance n’est pas reçu : le reste le compte, et aucune date ne se dit', () => {
    const b = declare();
    b.releve('2026-06-10');
    b.saisie('2026-06-25', 5000);
    expect(b.parts('2026-06-10')).toEqual([['2026-07-31', 2200], ['2026-08-31', 2400]]);
    expect(b.message('2026-06-10')).toContain(`en attendant ${formatCents(euros(9600))} de mai à août.`);
    expect(b.ligne('2026-06-10')).toEqual([[0, 0, 9600, 9600]]);
  });
  it('6 et 7 — déjà reçu et saisi à l’avance : le point et la ligne du Bilan disent le même reste', () => {
    const b = declare();
    b.recu('2026-06-08', 1500);
    b.releve('2026-06-10');
    b.saisie('2026-06-25', 5000);
    expect(b.reste('2026-06-10')).toEqual([8100]);
    expect(b.ligne('2026-06-10')).toEqual([[1, 1500, 9600, 8100]]);
  });
  it('6 et 7 — saisi à l’avance au-delà du total : il reste le total, jamais plus', () => {
    const [suivi, sansReleve] = [declare(), declare()];
    suivi.releve('2026-06-10');
    for (const b of [suivi, sansReleve]) {
      b.saisie('2026-06-25', 12000);
      expect(b.reste('2026-06-10')).toEqual([9600]);
    }
    expect(suivi.ligne('2026-06-10')).toEqual([[0, 0, 9600, 9600]]);
  });
  it('6 — sans relevé importé, une saisie à venir reste à recevoir avec les parts qu’elle ne couvre pas', () => {
    const b = declare();
    b.saisie('2026-06-25', 1000);
    // La part de mai compte déjà pour 1 400,00 : restent la saisie et trois parts.
    expect(b.parts('2026-06-10')).toEqual([['2026-05-31', 1400], ['2026-06-30', 2400], ['2026-07-31', 2400], ['2026-08-31', 2400]]);
    expect(b.reste('2026-06-10')).toEqual([8200]);
  });
});
