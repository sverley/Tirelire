/**
 * Harnais d'audit de #560 : la synthèse et la lecture par catégorie du Bilan sur une durée libre, au
 * cœur et en ligne de commande, sur des données inventées (D84). Hors registre.
 *
 * Composé par l'auditeur des tests du codeur, retenus et complétés. De niveau 1 : le point 7 (I3, U5 :
 * la synthèse se lit sans budget, dès la première opération) et, au point 11, les mêmes valeurs par la
 * ligne de commande que par le cœur (I12). De niveau 2 : le reste.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS,
  LedgerStore,
  alive,
  durationPeriods,
  exampleLedger,
  lastPeriods,
  readBudgetComparison,
  readDurationTotals,
  reviewCategories,
  reviewRowShown,
  unclassifiedSpending,
  type Ledger,
  type Operation,
  type SubOperation,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';
import { bancInvente, GRAINE, type Attendu } from './banc-invente.js';
import { importer, projetDuBudget } from './banc-invente-comptes.js';

const JOUR = '2030-05-10';
const SQL = await initSqlJs();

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

describe('[niveau 2] #560 · la durée (points 1 et 2)', () => {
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
  it('chaque forme prend les périodes voulues, et chacune se dit par sa clé et son libellé', () => {
    expect(durationPeriods(l, JOUR, { all: true })).toEqual(lastPeriods(l, JOUR, 27));
    expect(durationPeriods(l, JOUR, { from: '2029-12-31', to: '2030-05-31' })).toEqual(lastPeriods(l, JOUR, 6));
    const periods = durationPeriods(l, JOUR, { periods: 13 });
    const t = readDurationTotals(l, periods, JOUR);
    expect(t.periods.map((p) => [p.key, p.label])).toEqual(periods.map((p) => [p.key, p.label]));
    expect(t.periods.map((p) => p.current)).toEqual(periods.map((_, i) => i === 12));
    expect(t.total).toMatchObject({ partialPeriods: 0, currentLast: true });
  });
});

describe('[niveau 2] #560 · la synthèse (points 3 à 7 et 9)', () => {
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
        { id: 'epargne', date: '2030-05-07', amount: -25_00, transferAccountId: 'livret' },
        { id: 'retrait', date: '2030-05-08', amount: 15_00, transferAccountId: 'livret' },
      ],
      [sub('s1', 'interne', { replenishment: 'internal', tirelireId: 't' }), sub('s2', 'cadeau', { replenishment: 'external', tirelireId: 't' })],
    );
    l.tirelires = [{ id: 't', name: 'T', placement: [], openingBalances: [], openingDate: '2030-01-01', rollover: [{ mode: 'none' }] }];
    l.needs = [{ id: 'n', tirelireId: 't', kind: 'recurring', amount: 1, priority: 1 } as Ledger['needs'][number]];
    l.shortfallAnswers = [{ id: 'r', needId: 'n', operationId: 'lissage' } as NonNullable<Ledger['shortfallAnswers']>[number]];
    const t = lire(l, 1).periods[0]!;
    expect(t).toMatchObject({ income: 2050_00, expense: 381_00, balance: 1669_00, setAside: 25_00, takenBack: 15_00 });
    expect(t.unclassifiedIncome).toEqual({ count: 1, total: 2000_00 });
    expect(t.unclassifiedExpense).toEqual({ count: 2, total: 381_00 });
    expect(lire(l, 1, '2030-05-11').periods[0]!.expense).toBe(390_00);
  });

  it('les sorties et le non classé se lisent par part, chacune à sa date', () => {
    const l = base(
      [{ id: 'mixte', date: '2030-05-02', amount: -100_00 }],
      [
        { id: 'b', operationId: 'mixte', share: { kind: 'fixed', amount: -20_00 } },
        { id: 'avant', operationId: 'mixte', share: { kind: 'fixed', amount: -30_00 }, date: '2030-04-20' },
        { id: 'a', operationId: 'mixte', share: { kind: 'fixed', amount: -40_00 } },
      ],
    );
    const [avril, mai] = lire(l).periods;
    expect([avril!.expense, mai!.expense, mai!.income]).toEqual([30_00, 70_00, 0]);
    expect(avril!.unclassifiedExpense).toEqual({ count: 1, total: 30_00 });
    expect(mai!.unclassifiedExpense.count).toBe(1);
    expect(lire(l).total).toMatchObject({ balance: -100_00, unclassifiedExpense: { count: 2 } });
  });

  it('une catégorie, à tout niveau, ou une tirelire seule classe sa part', () => {
    const l = base(
      [
        { id: 'debut', date: '2030-03-01', amount: 1_00 },
        { id: 'sous', date: '2030-04-02', amount: -10_00 },
        { id: 'poche', date: '2030-04-03', amount: -20_00 },
        { id: 'nue', date: '2030-04-04', amount: -5_00 },
      ],
      [
        { id: 's1', operationId: 'sous', categoryId: 'fille', share: { kind: 'variable' } },
        { id: 's2', operationId: 'poche', tirelireId: 't', share: { kind: 'variable' } },
      ],
    );
    l.categories = [{ id: 'mere', name: 'Mère', nature: 'expense' }, { id: 'fille', name: 'Fille', nature: 'expense', parentId: 'mere' } as Ledger['categories'][number]];
    l.tirelires = [{ id: 't', name: 'T', placement: [], openingBalances: [], openingDate: '2030-01-01', rollover: [{ mode: 'none' }] }];
    const periods = lastPeriods(l, JOUR, 3);
    const t = readDurationTotals(l, periods, JOUR);
    expect(t.total.unclassifiedExpense).toEqual({ count: 1, total: 5_00 });
    // Sur une période terminée et complète, le même compte que celui du verdict (#534).
    expect(t.periods[1]!.unclassifiedExpense).toEqual(unclassifiedSpending(l, periods, JOUR));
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

  it('mis de côté dès un seul côté, sans tirelire ; un compte courant sans solde à régler est d’accueil ; une saisie reprise ne compte pas deux fois', () => {
    const l = base([
      { id: 'seul-debit', date: '2030-04-02', amount: -100, transferAccountId: 'livret' },
      { id: 'vers-joint', date: '2030-04-03', amount: -200, transferAccountId: 'joint' },
      { id: 'saisie', date: '2030-04-04', amount: -40, origin: 'manual', transferAccountId: 'livret', transferOperationId: 'recu' },
      { id: 'banque', date: '2030-04-06', amount: -40, transferAccountId: 'livret', resumedOperationId: 'saisie' },
      { id: 'recu', accountId: 'livret', date: '2030-04-07', amount: 40, transferAccountId: 'cc', transferOperationId: 'saisie' },
      { id: 'credit-avant', accountId: 'livret', date: '2030-05-09', amount: 900, transferAccountId: 'cc', transferOperationId: 'debit-apres' },
      { id: 'debit-apres', date: '2030-05-11', amount: -900, origin: 'manual', transferAccountId: 'livret', transferOperationId: 'credit-avant' },
    ]);
    l.accounts.push({ id: 'joint', name: 'Joint', kind: 'courant' });
    const [avril, mai] = lire(l).periods;
    expect([avril!.setAside, avril!.takenBack, avril!.income, avril!.expense]).toEqual([340, 0, 0, 0]);
    // Le côté débiteur, daté d'après la date de lecture, ne compte pas encore.
    expect(mai!.setAside).toBe(0);
    expect(lire(l, 2, '2030-05-11').periods[1]!.setAside).toBe(900);
  });

  it('[niveau 1] sans rien d’autre qu’un relevé, tout est non classé ; sans opération, des zéros', () => {
    const releve = base([{ id: 'a', date: '2030-04-02', amount: -12_34 }, { id: 'b', date: '2030-05-02', amount: 56_78 }, { id: 'c', date: '2030-05-03', amount: -1_00 }]);
    expect([releve.tirelires, releve.needs, releve.plannedFlows, releve.categories]).toEqual([[], [], [], []]);
    const t = lire(releve);
    // Sur la durée, la somme des périodes, nombres d'opérations compris.
    expect(t.total).toMatchObject({ income: 56_78, expense: 13_34, balance: 43_44, unclassifiedIncome: { count: 1, total: 56_78 }, unclassifiedExpense: { count: 2, total: 13_34 } });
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
  });

  it('la moyenne de la durée : revenus comme dépenses, hors ponctuel, sur les périodes terminées et complètes à partir de la première qui a des données', () => {
    const l = base([
      { id: 'partielle', date: '2029-09-15', amount: -900_00 },
      { id: 'd1', date: '2029-11-05', amount: -100_00 },
      { id: 'd2', date: '2029-12-05', amount: -200_00 },
      { id: 'ponctuel', date: '2029-12-06', amount: -500_00, oneOff: true },
      { id: 'r1', date: '2030-03-05', amount: 1000_00 },
      { id: 'en-cours', date: '2030-05-02', amount: -700_00 },
    ]);
    l.categories = [{ id: 'k', name: 'K', nature: 'expense' }, { id: 'r', name: 'R', nature: 'income' }];
    l.subOperations = l.operations.map((o) => ({ id: `s-${o.id}`, operationId: o.id, categoryId: o.amount > 0 ? 'r' : 'k', share: { kind: 'variable' } }));
    // Treize périodes de 2029-05 à 2030-05 ; 2029-09, où commence l'historique, est partielle.
    const periods = durationPeriods(l, JOUR, { periods: 13 });
    const rows = Object.fromEntries(reviewCategories(l, periods, JOUR).map((r) => [r.categoryId, r]));
    // k : d'octobre 2029 à avril 2030, sept périodes : la partielle a des données, les vides qui suivent comptent.
    expect(rows['k']!.average).toBe(Math.round(300_00 / 7));
    // r : mars et avril 2030.
    expect(rows['r']!.average).toBe(500_00);
  });

  it('pour 3, 6 ou 12 périodes, la moyenne de la durée est celle que l’écran retient', () => {
    const l = exampleLedger();
    for (const n of [3, 6, 12] as const) {
      const lignes = readBudgetComparison(l, lastPeriods(l, '2027-01-15', n), n, '2027-01-15').lines;
      expect(lignes.length).toBeGreaterThan(0);
      for (const x of lignes) expect(x.average).toBe(x.review.average);
    }
  });

  it('ni la synthèse ni la lecture par catégorie ne comptent une saisie datée d’après ; la date passée, les deux', () => {
    const l = base([{ id: 'hier', date: '2030-05-05', amount: -10_00 }, { id: 'demain', date: '2030-05-20', amount: -9_00, origin: 'manual' }]);
    l.categories = [{ id: 'k', name: 'K', nature: 'expense' }];
    l.subOperations = l.operations.map((o) => ({ id: `s-${o.id}`, operationId: o.id, categoryId: 'k', share: { kind: 'variable' } }));
    for (const [jour, montant] of [[JOUR, 10_00], ['2030-05-20', 19_00]] as const) {
      const periods = durationPeriods(l, jour, { periods: 1 });
      expect(readDurationTotals(l, periods, jour).total.expense).toBe(montant);
      expect(reviewCategories(l, periods, jour)[0]!.periods[0]!.spent).toBe(montant);
    }
  });
});

describe('[niveau 2] #560 · le banc de #515 (point 10)', () => {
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

describe('[niveau 2] #560 · la ligne de commande (point 11)', () => {
  async function fichier(l: Ledger): Promise<Uint8Array> {
    const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
    for (const [k, v] of Object.entries(l.settings)) store.setSetting(k as never, v as never);
    for (const key of LEDGER_KEYS) for (const row of (l[key] ?? []) as never[]) store.upsert(key, row);
    const octets = store.export();
    store.close();
    return octets;
  }
  async function jouer(octets: Uint8Array, ...args: string[]) {
    const cwd = mkdtempSync(join(tmpdir(), 'tirelire-560-'));
    writeFileSync(join(cwd, 'budget.sqlite'), octets);
    let sortie = '';
    let erreur = '';
    const code = await executer(['bilan', 'budget.sqlite', ...args], { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
    return { code, sortie, erreur };
  }
  async function ledgerDe(octets: Uint8Array): Promise<Ledger> {
    const s = await LedgerStore.create({ sqlJs: SQL, bytes: octets, verifier: true });
    const l = s.load();
    s.close();
    return l;
  }
  const enJson = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
  /** L'exemple, plus des données inventées : à classer, mis de côté, une saisie d'après la date de lecture. */
  function fabrique(): Ledger {
    const l = exampleLedger();
    const op = (id: string, date: string, amount: number, plus: Partial<Operation> = {}) =>
      ({ id, accountId: 'acc-principal', origin: 'imported', date, label: id, normalizedLabel: id, amount, state: 'untreated', ...plus }) as Operation;
    l.accounts.push({ id: 'acc-560', name: 'Livret inventé', kind: 'epargne' });
    l.operations.push(
      op('a-560', '2026-02-10', -31_50),
      op('b-560', '2026-06-10', 12_00),
      op('c-560', '2026-11-10', -200_00, { transferAccountId: 'acc-560' }),
      op('d-560', '2027-01-20', -9_00, { origin: 'manual' }),
    );
    return l;
  }

  it('[niveau 1] sur l’exemple et un fichier fabriqué, sous les trois formes : ce que rend le cœur', { timeout: 60_000 }, async () => {
    const date = '2027-01-15';
    for (const source of [exampleLedger(), fabrique()]) {
      const octets = await fichier(source);
      const l = await ledgerDe(octets);
      const durees = [
        [['--periodes', '3'], { periods: 3 }],
        [['--periodes', '24'], { periods: 24 }],
        [['--tout'], { all: true }],
        [['--du', '2026-03-10', '--au', '2026-11-20'], { from: '2026-03-10', to: '2026-11-20' }],
      ] as const;
      for (const [args, duree] of durees) {
        const r = await jouer(octets, '--date', date, '--revenus', ...args);
        expect(r.code, r.erreur).toBe(0);
        const d = JSON.parse(r.sortie);
        const periods = durationPeriods(l, date, duree);
        expect(d.periods).toEqual(enJson(periods));
        expect(d.summary).toEqual(enJson(readDurationTotals(l, periods, date)));
        const lignes = readBudgetComparison(l, periods, periods.length, date).lines.filter((x) => reviewRowShown(x.review, true));
        expect(d.rows.length).toBeGreaterThan(0);
        expect(d.rows.map((x: any) => [x.name, x.periods, x.average])).toEqual(enJson(lignes.map((x) => [x.review.name, x.review.periods, x.review.average])));
      }
    }
  });

  it('sans durée, pas de synthèse ; une durée mal donnée : dite sur la sortie d’erreur, code 2', { timeout: 60_000 }, async () => {
    const octets = await fichier(exampleLedger());
    expect(JSON.parse((await jouer(octets)).sortie).summary).toBeUndefined();
    for (const args of [['--periodes', '0'], ['--periodes', '1.5'], ['--du', '2027-13-01', '--au', '2027-01-01'], ['--du', '2027-01-01'], ['--du', '2027-02-01', '--au', '2027-01-01'], ['--du', '2027-01-01', '--au', '2027-06-01'], ['--tout', '--periodes', '3']]) {
      const r = await jouer(octets, '--date', '2027-01-15', ...args);
      expect(r.code, args.join(' ')).toBe(2);
      expect(r.erreur).not.toBe('');
    }
  });
});
