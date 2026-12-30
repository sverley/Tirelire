/**
 * #1050 : la ligne d'une tirelire dit le solde de son livre « au » jour de lecture, la liste mène de là au solde
 * prévu, et une libération compte dans un solde jour par jour à partir du lendemain de sa période. Fichier inventé.
 */
import { describe, expect, it } from 'vitest';
import { addDays, balancePoints, bilanPeriods, computeForecast, emptyLedger, euros, exampleLedger, indexLedger, readSituation, tirelireBalance, type Ledger, type Need, type Tirelire } from '../src/index.js';
import { operation } from './rapport-628-foyer.js';

const JOUR = '2031-05-01';
const AVRIL = '2031-04-30';
const LIGNE = 'Libération recalculée avec ce qui est attendu (avril 2031)';

/** Dotée de 300 € par mois depuis mars, 10 € dépensés en avril ; une opération de `attendu` attendue depuis le 28 avril. */
function cas(rollover: NonNullable<Tirelire['rollover']>[number], attendu: number, depense = -10, reserve = false, ...autres: Array<[string, number]>): Ledger {
  const l = emptyLedger({ periodStartDay: 1, principalCushion: 0 });
  l.accounts.push({ id: 'p', name: 'Compte principal', kind: 'principal', openingBalance: euros(2000), openingDate: '2031-03-01' });
  l.tirelires.push({ id: 't', name: 'T', placement: [{ accountId: 'p', share: { kind: 'variable' } }], openingBalances: [], openingDate: '2031-03-01', rollover: [rollover] });
  const besoin: Need = { id: 'b', tirelireId: 't', kind: 'recurring', amount: euros(300), periodicity: { interval: 1, unit: 'month', anchorDate: '2031-03-01' }, priority: 10 };
  l.needs.push(besoin);
  if (reserve) l.needs.push({ id: 'r', tirelireId: 't', kind: 'dueDate', amount: euros(120), periodicity: { interval: 12, unit: 'month', anchorDate: '2032-01-15' }, priority: 5 });
  l.operations.push(operation('x', '2031-04-05', euros(depense), { accountId: 'p', origin: 'manual' }));
  l.subOperations.push({ id: 'x/0', operationId: 'x', tirelireId: 't', share: { kind: 'variable' } });
  for (const [date, montant] of [['2031-04-28', attendu] as [string, number], ...autres])
    l.plannedFlows.push({ id: `f-${date}`, name: 'Attendue', kind: montant < 0 ? 'fixedCharge' : 'income', accountId: 'p', action: { tirelireId: 't' }, amount: euros(montant), periodicity: { interval: 1, unit: 'year', anchorDate: date }, dateWindowDays: 5 });
  return l;
}

const lire = (l: Ledger, i = 0, jour = JOUR) => readSituation(l, bilanPeriods(l, jour)[i]!, jour);
const livre = (l: Ledger, id = 't', jour = JOUR) => tirelireBalance(l.tirelires.find((t) => t.id === id)!, indexLedger(l), jour);

function mene(l: Ledger, jour = JOUR) {
  for (const i of [0, 1, 2, 3])
    for (const b of lire(l, i, jour).forecast.tirelires) {
      expect(b.start, `${b.id} au ${jour}`).toBe(livre(l, b.id, jour));
      expect(b.start + b.movements.reduce((s, m) => s + m.amount, 0)).toBe(b.end);
    }
}

describe('[niveau 4] #1050 · points 1 à 3 — le solde au livre, et la liste qui mène au solde prévu', () => {
  it.each([
    ['sans report', cas({ mode: 'none' }, -40), 40],
    ['sans report, avril fini à +20 €', cas({ mode: 'none' }, -40, -280), 40],
    ['sans report, avec une réserve', cas({ mode: 'none' }, -40, -10, true), 40],
    ['sans report, revenu', cas({ mode: 'none' }, 40), -40],
    ['plafonné à 1 mois', cas({ mode: 'capped', months: 1 }, -40, -10), 40],
    ['illimité', cas({ mode: 'unlimited' }, -40), 0],
  ])('%s', (_, l, ligne) => {
    mene(l);
    const lignes = lire(l).forecast.tirelires[0]!.movements.filter((m) => m.origin === 'recalcul');
    expect(lignes).toEqual(ligne ? [{ date: AVRIL, label: LIGNE, amount: euros(ligne), origin: 'recalcul' }] : []);
  });
  it('plusieurs périodes finies : une ligne chacune ; sur un compte suivi aussi', () => {
    const l = cas({ mode: 'none' }, -40, -10, false, ['2031-03-28', -15]);
    mene(l);
    expect(lire(l).forecast.tirelires[0]!.movements.filter((m) => m.origin === 'recalcul').map((m) => m.date)).toEqual(['2031-03-31', AVRIL]);
    l.operations.push(operation('i', '2031-03-02', euros(-1), { accountId: 'p', origin: 'imported' }));
    mene(l);
    expect(lire(l).forecast.accounts[0]!.tracked).toBe(true);
    expect(lire(l).forecast.tirelires[0]!.movements.filter((m) => m.origin === 'recalcul')).toHaveLength(2);
  });
  it('tirelire répartie sur deux comptes, et l’exemple sur ses deux mois suivants', () => {
    const l = cas({ mode: 'none' }, -40);
    l.accounts.push({ id: 'e', name: 'Épargne', kind: 'epargne', openingBalance: euros(100), openingDate: '2031-03-01' });
    l.tirelires[0]!.openingBalances = [{ accountId: 'e', amount: euros(100) }];
    mene(l);
    for (let j = '2026-09-06'; j <= '2026-11-06'; j = addDays(j, 3)) mene(exampleLedger(), j);
  });
  it('le manque ne bouge pas, même lu d’une période qui commence avant la date de lecture', () => {
    const l = cas({ mode: 'none' }, -40);
    const b = computeForecast(l, { ...bilanPeriods(l, JOUR)[0]!, start: '2031-04-10' }, JOUR).tirelires[0]!;
    // La ligne recalculée, datée du 30, ne creuse pas le solde du 28 au 30 : il part du solde d’avant.
    expect(balancePoints(b.start, b.movements, '2031-04-10')[0]!.amount).toBe(b.start + euros(40));
  });
});

describe('[niveau 4] #1050 · points 4 et 5 — les tracés', () => {
  it('le réel finit à la ligne et aucune marche ne se trace à la date de lecture', () => {
    const l = cas({ mode: 'none' }, -40);
    const c = lire(l).curves.find((x) => x.id === 't')!;
    expect(c.real.at(-1)!.amount).toBe(livre(l));
    expect(c.planned[0]!.amount).toBe(livre(l));
  });
  it('le solde du dernier jour d’une période ne compte pas sa libération, quelle que soit la période choisie', () => {
    const l = exampleLedger();
    const jour = '2026-09-06';
    const [en, suivante] = bilanPeriods(l, jour);
    const id = l.tirelires.find((t) => t.name === 'Alimentation')!.id;
    const au = (i: number, d: string) => lire(l, i, jour).curves.find((c) => c.id === id)!.planned.filter((p) => p.date <= d).at(-1)!.amount;
    const fin = lire(l, 0, jour).forecast.tirelires.find((b) => b.id === id)!.end;
    expect(au(0, en!.end)).toBe(fin);
    expect(au(1, en!.end)).toBe(fin);
    expect(au(1, suivante!.start)).not.toBe(fin);
    const dernier = lire(l, 0, en!.end).curves.find((c) => c.id === id);
    if (dernier) expect(dernier.planned[0]!.amount).toBe(dernier.real.at(-1)!.amount);
  });
});
