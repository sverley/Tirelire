/** Tests du codeur de #560 : la synthèse et la lecture par catégorie sur une durée libre, au cœur et en ligne de commande. */
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  alive,
  durationPeriods,
  exampleLedger,
  lastPeriods,
  readBudgetComparison,
  readDurationTotals,
  reviewCategories,
  type Ledger,
  type Operation,
  type SubOperation,
} from '../src/index.js';
import { bancInvente, GRAINE, type Attendu } from './banc-invente.js';
import { importer, projetDuBudget } from './banc-invente-comptes.js';

const JOUR = '2030-05-10';
const RACINE = resolve(import.meta.dirname, '../../..');

/** Une base sans budget : un compte principal, un livret, un compte tiers, périodes civiles. */
function base(operations: Array<Partial<Operation> & { id: string; date: string; amount: number }>, subs: SubOperation[] = []): Ledger {
  const l = exampleLedger();
  for (const k of Object.keys(l) as Array<keyof Ledger>) if (Array.isArray(l[k])) (l[k] as unknown[]).length = 0;
  l.settings = { ...l.settings, periodStartDay: 1 };
  l.accounts = [
    { id: 'cc', name: 'Courant', kind: 'principal' },
    { id: 'livret', name: 'Livret', kind: 'epargne' },
    { id: 'livret2', name: 'Livret 2', kind: 'epargne' },
    { id: 'tiers', name: 'Proche', kind: 'courant', tracksSettlement: true },
  ];
  l.operations = operations.map((o) => ({ accountId: 'cc', origin: 'imported', label: o.id, normalizedLabel: o.id, state: 'untreated', ...o })) as Operation[];
  l.subOperations = subs;
  return l;
}
const lire = (l: Ledger, n = 2, jour = JOUR) => readDurationTotals(l, durationPeriods(l, jour, { periods: n }), jour);

describe('[niveau 4] #560 · la durée (points 1 et 2)', () => {
  const l = base([{ id: 'a', date: '2028-03-15', amount: -100 }]);
  it('trois formes, et les refus', () => {
    for (const n of [1, 3, 13, 24, 84]) expect(durationPeriods(l, JOUR, { periods: n })).toHaveLength(n);
    expect(durationPeriods(l, JOUR, { all: true })).toHaveLength(27);
    expect(durationPeriods(base([]), JOUR, { all: true }).map((p) => p.key)).toEqual(['2030-05']);
    expect(durationPeriods(l, JOUR, { from: '2029-12-31', to: '2030-05-31' })).toHaveLength(6);
    expect(() => durationPeriods(l, JOUR, { periods: 0 })).toThrow(RangeError);
    expect(() => durationPeriods(l, JOUR, { from: '2030-02-02', to: '2030-02-01' })).toThrow(RangeError);
    expect(() => durationPeriods(l, JOUR, { from: '2030-01-01', to: '2030-06-01' })).toThrow(RangeError);
  });
  it('partielle avant la première opération, en cours à la date de lecture', () => {
    const t = readDurationTotals(l, durationPeriods(l, JOUR, { from: '2028-02-01', to: '2028-04-30' }), JOUR);
    expect(t.periods.map((p) => [p.partial, p.current])).toEqual([[true, false], [true, false], [false, false]]);
    expect(t.total).toMatchObject({ partialPeriods: 2, currentLast: false });
  });
});

describe('[niveau 4] #560 · la synthèse (points 3 à 7 et 9)', () => {
  it('entrées, sorties, solde : virements, lissage et renflouement interne écartés, renflouement externe compté', () => {
    const sub = (id: string, operationId: string, extra: Partial<SubOperation>): SubOperation => ({ id, operationId, share: { kind: 'variable' }, ...extra });
    const l = base(
      [
        { id: 'salaire', date: '2030-05-01', amount: 2000_00 },
        { id: 'courses', date: '2030-05-02', amount: -300_00 },
        { id: 'interne', date: '2030-05-03', amount: 40_00 },
        { id: 'cadeau', date: '2030-05-03', amount: 50_00 },
        { id: 'vir', date: '2030-05-04', amount: -10_00, transferAccountId: 'tiers' },
        { id: 'lissage', date: '2030-05-05', amount: -70_00 },
        { id: 'saisie', date: '2030-05-05', amount: -80_00, origin: 'manual' },
        { id: 'reprise', date: '2030-05-06', amount: -81_00, resumedOperationId: 'saisie' },
        { id: 'demain', date: '2030-05-11', amount: -9_00, origin: 'manual' },
      ],
      [sub('s1', 'interne', { replenishment: 'internal', tirelireId: 't' }), sub('s2', 'cadeau', { replenishment: 'external', tirelireId: 't' })],
    );
    l.tirelires = [{ id: 't', name: 'T', placement: [], openingBalances: [], openingDate: '2030-01-01', rollover: { mode: 'none' } }];
    l.needs = [{ id: 'n', tirelireId: 't', kind: 'recurring', amount: 1, priority: 1 } as Ledger['needs'][number]];
    l.shortfallAnswers = [{ id: 'r', needId: 'n', operationId: 'lissage' } as NonNullable<Ledger['shortfallAnswers']>[number]];
    const t = lire(l, 1).periods[0]!;
    expect(t).toMatchObject({ income: 2050_00, expense: 381_00, balance: 1669_00, setAside: 0, takenBack: 0 });
    expect(t.unclassifiedIncome).toEqual({ count: 1, total: 2000_00 });
    expect(t.unclassifiedExpense).toEqual({ count: 2, total: 381_00 });
    expect(lire(l, 1, '2030-05-11').periods[0]!.expense).toBe(390_00);
  });

  it('mis de côté et repris : un virement compte une fois, à la date de son côté débiteur', () => {
    const l = base([
      { id: 'd', date: '2030-04-30', amount: -100, transferAccountId: 'livret', transferOperationId: 'c' },
      { id: 'c', accountId: 'livret', date: '2030-05-02', amount: 100, transferAccountId: 'cc', transferOperationId: 'd' },
      { id: 'seul-credit', accountId: 'livret', date: '2030-05-03', amount: 7, transferAccountId: 'cc' },
      { id: 'retour', date: '2030-05-04', amount: 30, transferAccountId: 'livret' },
      { id: 'entre-accueils', date: '2030-05-05', accountId: 'livret', amount: -40, transferAccountId: 'livret2' },
      { id: 'vers-tiers', date: '2030-05-06', accountId: 'livret', amount: -50, transferAccountId: 'tiers' },
    ]);
    const [avril, mai] = lire(l).periods;
    expect([avril!.setAside, avril!.takenBack]).toEqual([100, 0]);
    expect([mai!.setAside, mai!.takenBack, mai!.income, mai!.expense]).toEqual([7, 30, 0, 0]);
  });

  it('sans rien d’autre qu’un relevé, tout est non classé ; sans opération, des zéros', () => {
    const t = lire(base([{ id: 'a', date: '2030-04-02', amount: -12_34 }, { id: 'b', date: '2030-05-02', amount: 56_78 }]));
    expect(t.total).toMatchObject({ income: 56_78, expense: 12_34, balance: 44_44, unclassifiedIncome: { count: 1, total: 56_78 }, unclassifiedExpense: { count: 1, total: 12_34 } });
    expect(lire(base([])).total).toMatchObject({ income: 0, expense: 0, unclassifiedExpense: { count: 0, total: 0 } });
  });

  it('la lecture par catégorie : moyenne de la durée, retenue au-delà de 12 périodes, et les mêmes opérations', () => {
    const mois = Array.from({ length: 20 }, (_, i) => new Date(Date.UTC(2028, 8 + i, 5)).toISOString().slice(0, 10));
    const l = base(mois.map((date, i) => ({ id: `o${i}`, date, amount: i < 6 ? -240_00 : -100_00 })));
    l.categories = [{ id: 'k', name: 'K', nature: 'expense' }];
    l.subOperations = l.operations.map((o) => ({ id: `s-${o.id}`, operationId: o.id, categoryId: 'k', share: { kind: 'variable' } }));
    const periods = lastPeriods(l, JOUR, 20);
    const r = reviewCategories(l, periods, JOUR)[0]!;
    // Dix-neuf périodes terminées et complètes, la vingtième en cours.
    expect(r.average).toBe(Math.round((5 * 240_00 + 14 * 100_00) / 19));
    expect(r.avg12).toBe(100_00);
    expect(readBudgetComparison(l, periods, 20, JOUR).lines[0]!.average).toBe(r.average);
    expect(reviewCategories(l, periods, '2030-05-04')[0]!.periods.at(-1)!.spent).toBe(0);
  });
});

describe('[niveau 4] #560 · le banc de #515 (point 10)', () => {
  it('la synthèse de chaque période et de tout l’historique égale le tableau D', async () => {
    const banc = bancInvente(GRAINE);
    let ledger = await projetDuBudget(banc.budget);
    const nouvelles: Operation[] = [];
    for (const f of banc.fichiers) {
      const lu = importer(ledger, f.csv);
      ledger = lu.ledger;
      nouvelles.push(...lu.nouvelles);
    }
    const attendus = new Map<string, Attendu[]>();
    for (const a of banc.attendus) attendus.set(`${a.date}|${a.amount}|${a.label}`, [...(attendus.get(`${a.date}|${a.amount}|${a.label}`) ?? []), a]);
    const compte = new Map(alive(ledger.accounts).map((a) => [a.name, a.id]));
    ledger.categories.push({ id: 'cat-banc', name: 'Classé', nature: 'expense' });
    for (const op of nouvelles) {
      const a = attendus.get(`${op.date}|${op.amount}|${op.label}`)!.shift()!;
      if (a.mouvementInterne) op.transferAccountId = compte.get(a.compte!)!;
      else if (a.fluxAttendu || a.categorie) ledger.subOperations.push({ id: `s-${op.id}`, operationId: op.id, categoryId: 'cat-banc', share: { kind: 'variable' } });
    }
    const jour = banc.attendus.at(-1)!.date;
    const t = readDurationTotals(ledger, durationPeriods(ledger, jour, { all: true }), jour);
    const enBanc = (x: (typeof t)['total'] | (typeof t)['periods'][number]) => ({
      entre: x.income,
      sorti: x.expense,
      solde: x.balance,
      misDeCote: x.setAside,
      repris: x.takenBack,
      nonClasseEntrees: { nombre: x.unclassifiedIncome.count, somme: x.unclassifiedIncome.total },
      nonClasseSorties: { nombre: x.unclassifiedExpense.count, somme: x.unclassifiedExpense.total },
    });
    expect(t.periods.map((p) => ({ periode: p.key, ...enBanc(p) }))).toEqual(banc.syntheses.periodes);
    expect(enBanc(t.total)).toEqual(banc.syntheses.total);
  });
});

describe('[niveau 4] #560 · la ligne de commande (point 11)', () => {
  const jouer = (...args: string[]) =>
    spawnSync(process.execPath, ['--experimental-transform-types', '--no-warnings', '--import', './bin/resolution-ts.mjs', 'bin/tirelire.ts', ...args], { cwd: join(RACINE, 'packages/core'), encoding: 'utf8' });

  it('sur l’exemple, pour 3 périodes, 24 et tout l’historique : ce que rend le cœur', { timeout: 60_000 }, () => {
    const l = exampleLedger();
    for (const [args, duree] of [[['--periodes', '3'], { periods: 3 }], [['--periodes', '24'], { periods: 24 }], [['--tout'], { all: true }]] as const) {
      const r = jouer('bilan', '--exemple', '--date', '2027-01-15', '--revenus', ...args);
      expect(r.status, r.stderr).toBe(0);
      const d = JSON.parse(r.stdout);
      const periods = durationPeriods(l, '2027-01-15', duree);
      expect(d.periods).toEqual(periods);
      expect(d.summary).toEqual(readDurationTotals(l, periods, '2027-01-15'));
      expect(d.rows.map((x: any) => x.average)).toEqual(readBudgetComparison(l, periods, periods.length, '2027-01-15').lines.map((x) => x.review.average));
    }
  });

  it('sans durée, pas de synthèse ; une durée mal donnée : code 2', { timeout: 60_000 }, () => {
    expect(JSON.parse(jouer('bilan', '--exemple').stdout).summary).toBeUndefined();
    for (const args of [['--periodes', '0'], ['--periodes', '1.5'], ['--du', '2027-13-01', '--au', '2027-01-01'], ['--du', '2027-01-01'], ['--du', '2027-02-01', '--au', '2027-01-01'], ['--du', '2027-01-01', '--au', '2027-06-01'], ['--tout', '--periodes', '3']]) {
      const r = jouer('bilan', '--exemple', '--date', '2027-01-15', ...args);
      expect(r.status, args.join(' ')).toBe(2);
      expect(r.stderr).not.toBe('');
    }
  });
});
