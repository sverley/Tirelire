/**
 * Harnais d'audit de #1050 (1/3) — au registre sous I2 : le solde « au *date de lecture* » d'une tirelire est celui de son
 * livre, quel que soit son report, et la liste du détail mène de ce solde au solde prévu (points 1 et 2). Données
 * inventées (D84), et l'exemple. Le reste : `…-traces-harnais.test.ts`, et l'écran, dans `apps/web/test`.
 */
import { describe, expect, it } from 'vitest';
import { addDays, bilanPeriods, computePlan, exampleLedger, euros, indexLedger, readSituation, tirelireBalance, type ForecastBalance, type Ledger } from '../src/index.js';
import { AVRIL, JOUR, attendue, cas, saison } from './solde-au-livre-1050-donnees.js';
import { operation, foyer } from './rapport-628-foyer.js';

/** Au centime : le départ est le solde du livre, les mouvements en font le solde prévu, une ligne au plus par période finie. */
function confronter(l: Ledger, lues: readonly ForecastBalance[], jour: string): void {
  const idx = indexLedger(l);
  expect(lues.length).toBeGreaterThan(0);
  for (const b of lues) {
    expect(b.start, `${b.name}, au ${jour}`).toBe(tirelireBalance(l.tirelires.find((t) => t.id === b.id)!, idx, jour));
    expect(b.start + b.movements.reduce((s, m) => s + m.amount, 0), `${b.name}, la liste`).toBe(b.end);
    const lignes = b.movements.filter((m) => m.origin === 'recalcul');
    expect(new Set(lignes.map((m) => m.date)).size, `${b.name}, une ligne par période`).toBe(lignes.length);
    for (const m of lignes) expect(m.date < jour && m.amount !== 0).toBe(true);
  }
}
/** Aux quatre périodes d'« Où j'en suis », et dans le solde prévu du plan de chacune. */
function partout(l: Ledger, jour = JOUR): void {
  for (const p of bilanPeriods(l, jour)) {
    const lues = readSituation(l, p, jour).forecast.tirelires;
    confronter(l, lues, jour);
    const plan = computePlan(l, p.start > jour ? p.start : jour, jour).forecast;
    if (p.start > jour) expect(plan!.tirelires).toEqual(lues);
  }
}
const ligneDe = (l: Ledger, jour = JOUR) => readSituation(l, bilanPeriods(l, jour)[0]!, jour).forecast.tirelires[0]!;
const recalculs = (l: Ledger, jour = JOUR) => ligneDe(l, jour).movements.filter((m) => m.origin === 'recalcul').map((m) => [m.date, m.amount]);

describe('[niveau 1] I2 · #1050 · à la date de lecture, la ligne d’une tirelire dit le solde de son livre, et la liste mène au solde prévu', () => {
  // Le tableau de l'issue : le livre au 1er mai, et ce que l'attendu change à la libération d'avril.
  it.each([
    ['sans report', cas({ mode: 'none' }), 300, 40],
    ['sans report, avril fini à +20 €', cas({ mode: 'none' }, { depense: -280 }), 300, 40],
    ['sans report, avec une réserve', cas({ mode: 'none' }, { reserve: true }), undefined, 40],
    ['sans report, un revenu', cas({ mode: 'none' }, { attendu: 40 }), 300, -40],
    ['plafonné à 1 mois', cas({ mode: 'capped', months: 1 }), 600, 40],
    ['plafonné à 3 mois, plafond atteint', cas({ mode: 'capped', months: 3 }), 1200, 40],
    ['plafonné à 6 mois, plafond non atteint', cas({ mode: 'capped', months: 6 }), 1490, 0],
    ['illimité', cas({ mode: 'unlimited' }), 1490, 0],
  ] as const)('%s', (_, l, livre, ligne) => {
    partout(l);
    if (livre !== undefined) expect(ligneDe(l).start).toBe(euros(livre));
    expect(recalculs(l)).toEqual(ligne ? [[AVRIL, euros(ligne)]] : []);
  });

  it('plusieurs périodes finies, deux attendus dans l’une, un report qui change ; compte suivi ou non, tirelire sur deux comptes', () => {
    const l = cas({ mode: 'none' });
    attendue(l, '2031-03-28', -15);
    attendue(l, '2031-04-29', -5);
    l.accounts.push({ id: 'e', name: 'Épargne', kind: 'epargne', openingBalance: euros(100), openingDate: '2031-01-01' });
    l.tirelires[0]!.placement = [{ accountId: 'e', share: { kind: 'fixed', amount: euros(50) } }, { accountId: 'acc-principal', share: { kind: 'variable' } }];
    l.tirelires[0]!.openingBalances = [{ accountId: 'e', amount: euros(100) }];
    partout(l);
    expect(recalculs(l)).toEqual([['2031-03-31', euros(15)], [AVRIL, euros(45)]]);
    l.operations.push(operation('i', '2031-04-02', euros(-1), { accountId: 'acc-principal' }));
    expect(readSituation(l, bilanPeriods(l, JOUR)[0]!, JOUR).forecast.accounts[0]!.tracked).toBe(true);
    partout(l);
    expect(recalculs(l)).toHaveLength(2);
    l.tirelires[0]!.rollover = [{ mode: 'unlimited' }, { mode: 'none', from: '2031-04-01' }];
    partout(l);
    expect(recalculs(l)).toEqual([[AVRIL, expect.any(Number)]]);
  });

  it('un versement de saison à confirmer, dans une période finie', () => {
    const l = saison();
    partout(l);
    expect(ligneDe(l).movements.some((m) => m.origin === 'releve' && m.date === '2031-04-10'), 'le cas est là').toBe(true);
    expect(recalculs(l)).toHaveLength(1);
  });

  it('l’exemple et un foyer, d’un jour à l’autre sur deux mois, premiers et derniers jours de période compris', () => {
    for (let i = 0; i < 62; i += 1) partout(exampleLedger(), addDays('2026-08-26', i));
    for (let i = 0; i < 62; i += 4) partout(foyer(), addDays('2031-04-28', i));
  }, 60_000);

  it('témoin rouge · une ligne dont le départ se retrouve sans ce que l’attendu change à la libération', () => {
    const l = cas({ mode: 'none' });
    const b = ligneDe(l);
    confronter(l, [b], JOUR);
    const movements = b.movements.filter((m) => m.origin !== 'recalcul');
    const start = b.end - movements.reduce((s, m) => s + m.amount, 0);
    expect(start).toBe(euros(340));
    expect(() => confronter(l, [{ ...b, start, movements }], JOUR)).toThrow('Dotée, au 2031-05-01');
    expect(() => confronter(l, [{ ...b, movements }], JOUR)).toThrow('Dotée, la liste');
  });
});
