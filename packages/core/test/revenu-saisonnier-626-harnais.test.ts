/**
 * Harnais d'audit de #626 — le revenu saisonnier : le cœur et la ligne de commande (D48, D12, D88, D96). Composé
 * des tests du codeur, complétés (« ajouté par l'auditeur »). Chaque titre reprend le « Fait quand » sous son
 * numéro. Données inventées (D84) : l'exemple de référence de l'issue.
 * L'écran : `apps/web/test/revenu-saisonnier-626-ecran-harnais.test.ts`.
 *
 * Niveaux (D83), par le besoin couvert :
 * - 0 · l'irréparable : changer les mois ne réécrit aucune opération, et corriger ou ramener le total ne change
 *   aucun solde passé (points 5, 7 et 9 ; D24, D50) ;
 * - 1 · une promesse tombe : la ligne de commande fait ce que fait l'écran (I12, point 11) ;
 * - 2 · un cas est faux : ce que le budget, le solde prévu, le rapprochement et le suivi font d'une saison.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  distinctPair,
  IncomeChargesSection,
  LEDGER_KEYS,
  LedgerStore,
  TirelireSection,
  acceptAdjustment,
  addMonths,
  appliquerBudget,
  applyBulkOccurrence,
  applyMatch,
  applyPatchToLedger,
  budgetPeriodContaining,
  bulkOccurrencePlan,
  computePlan,
  doublesRapprochements,
  ecrireBudgetJson,
  emptyLedger,
  euros,
  flowAdvancedFields,
  formatCents,
  importerBudgetJson,
  indexLedger,
  missingFlows,
  offeredFlows,
  proposeMatches,
  readAlerts,
  readSituation,
  readToAdjust,
  refuseAdjustment,
  resumeOccurrence,
  resumptionOf,
  reviewSeasons,
  tirelireBalance,
  type AdjustmentWrite,
  type ISODate,
  type IncomeChargeEntry,
  type Ledger,
  type Operation,
  type Patch,
} from '../src/index.js';
import { tirelirePath, withPlannedOperations } from '../src/forecast.js';
import { seasonForecast, seasonMonths, seasonMonthsLabel, seasonalIncome } from '../src/saison.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const LE_5 = '2026-01-05';
const MOIS = (anchorDate: ISODate) => ({ interval: 1, unit: 'month' as const, anchorDate });
const SAISON: IncomeChargeEntry = { name: 'Location d’été', amount: undefined, accountId: 'c', seasonal: true, annualTotal: euros(9600), months: [5, 6, 7, 8] };

function banc(asOf: ISODate = LE_5, startDay = 1) {
  const l = emptyLedger({ periodStartDay: startDay, principalCushion: 0 });
  l.accounts.push(
    { id: 'c', name: 'Compte courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-01-01' },
    { id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01' },
  );
  const flux = (id: string, name: string, montant: number, anchorDate: ISODate, plus = {}) =>
    l.plannedFlows.push({ id, name, kind: 'income', amount: euros(montant), accountId: 'c', periodicity: MOIS(anchorDate), dateWindowDays: 5, ...plus });
  flux('paie', 'Salaire', 3000, '2026-01-02');
  flux('loyer', 'Loyer', 700, '2026-01-05', { activeTo: '2026-04-30' });
  flux('loyer2', 'Nouveau loyer', 750, '2026-09-05', { activeFrom: '2026-09-01' });
  let n = 0;
  const cible = {
    ledger: l,
    asOf,
    upsert: (k: keyof Ledger, row: { id: string }) => {
      const t = l[k] as unknown as Array<{ id: string }>;
      const i = t.findIndex((x) => x.id === row.id);
      if (i < 0) t.push(row);
      else t[i] = row;
    },
    remove: (k: keyof Ledger, id: string) => {
      const t = l[k] as unknown as Array<{ id: string }>;
      t.splice(t.findIndex((x) => x.id === id), 1);
    },
    newId: () => `n${++n}`,
    mainAccountId: () => 'c',
    periodStart: () => budgetPeriodContaining(cible.asOf, startDay).start,
  };
  const s = new IncomeChargesSection(cible as never);
  const ete = () => l.plannedFlows.find((f) => f.name.startsWith('Location'))!;
  const saison = () => seasonalIncome(l, ete())!;
  const versements = () => l.needs.filter((x) => x.kind === 'payout').sort((a, b) => (a.activeFrom ?? '').localeCompare(b.activeFrom ?? ''));
  const appliquer = (p: Patch) => {
    const { operations, subOperations } = applyPatchToLedger(l, p);
    l.operations.splice(0, Infinity, ...operations);
    l.subOperations.splice(0, Infinity, ...subOperations);
  };
  return {
    l, cible, s, ete, saison, versements, appliquer,
    tirelires: new TirelireSection(cible as never),
    marges: (k = 12, de = LE_5) => Array.from({ length: k }, (_, i) => computePlan(l, addMonths(de, i)).totals.margin / 100),
    parts: (le: ISODate, au: ISODate = '2026-12-31') => seasonForecast(l, saison(), '2026-01-01', au, le).map((p) => [p.date, p.amount / 100]),
    /** Le solde prévu de la réserve, le jour dit. */
    prevu: (jours: ISODate[], le = LE_5) => {
      const chemin = tirelirePath(saison().reserve, indexLedger(withPlannedOperations(l, le, '2026-12-31').ledger), le, '2026-12-31');
      return jours.map((j) => chemin.filter((x) => x.date <= j).at(-1)!.amount / 100);
    },
    ecrire: (w: AdjustmentWrite) => {
      for (const x of w.needs) cible.upsert('needs', x);
      for (const x of w.flows ?? []) cible.upsert('plannedFlows', x);
      cible.upsert('adjustmentAnswers', w.answer);
    },
  };
}
type Banc = ReturnType<typeof banc>;

function declare(asOf?: ISODate, saisie: Partial<IncomeChargeEntry> = {}, startDay?: number, motif = 'location'): Banc {
  const b = banc(asOf, startDay);
  expect(b.s.ajouter('income', { ...SAISON, ...saisie })).toEqual({ ok: true, shortcut: false });
  if (motif) expect(b.s.enregistrerPanneau(b.ete(), 'income', { ...flowAdvancedFields(b.ete()), labelPattern: motif })).toBe('');
  return b;
}
function importer(b: Banc, date: ISODate, montant: number, label = 'VIR LOCATION', plus: Partial<Operation> = {}): string {
  const id = `imp-${date}-${montant}-${b.l.operations.length}`;
  b.l.operations.push({ id, accountId: 'c', origin: 'imported', date, label, normalizedLabel: label.toLowerCase(), amount: euros(montant), state: 'untreated', ...plus });
  return id;
}
const QUATRE: Array<[ISODate, number]> = [['2026-06-12', 1500], ['2026-06-28', 2600], ['2026-07-20', 3100], ['2026-08-14', 2400]];
const proposees = (b: Banc) => proposeMatches(b.l, '2026-01-01', '2027-12-31').filter((p) => p.flowId === b.ete().id);
/** Les premiers versements reçus et confirmés, et le relevé importé jusqu'à `releve`. */
function recus(b: Banc, combien: number, releve: ISODate, versements = QUATRE): Banc {
  for (const [d, m] of versements.slice(0, combien)) importer(b, d, m);
  for (const p of proposees(b)) b.appliquer(applyMatch(b.l, p));
  importer(b, releve, -1, 'CB');
  return b;
}
const propositions = (b: Banc, le: ISODate) => readAlerts(b.l, { today: le }, ['payoutAdjustment', 'deficitCatchUp']);

describe('[niveau 2] #626 · 1. déclarer', () => {
  it('le formulaire dit la part par période, et le total qui résulte des mois', () => {
    const { s } = banc();
    expect(s.saisonSaisie({ annualTotal: euros(9600), months: [5, 6, 7, 8] })).toEqual({ perPeriod: euros(800), annualTotal: euros(9600) });
    expect(s.saisonSaisie({ annualTotal: euros(10000), months: [1, 2, 3] })!.annualTotal).toBe(999999);
    expect(s.saisonSaisie({ annualTotal: euros(9600), months: [] })).toBeUndefined();
    expect(s.repartitionSaisie('income', SAISON)).toBeUndefined();
  });
  it('total absent, nul ou négatif, aucun mois, douze mois, nom vide : refusés en le disant, rien ne s’écrit', () => {
    const b = banc();
    const avant = structuredClone(b.l);
    for (const [x, message] of [
      [{ annualTotal: undefined }, 'total de l’année'],
      [{ annualTotal: 0 }, 'total de l’année'],
      [{ annualTotal: -100 }, 'total de l’année'],
      [{ months: [] }, 'Cochez au moins un mois'],
      [{ months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] }, 'Décochez au moins un mois : un revenu de toute l’année n’est pas saisonnier'],
      [{ name: ' ' }, 'nom'],
    ] as Array<[Partial<IncomeChargeEntry>, string]>)
      expect(b.s.ajouter('income', { ...SAISON, ...x })).toMatchObject({ ok: false, message: expect.stringContaining(message) });
    expect(b.s.ajouter('fixedCharge', SAISON).ok).toBe(false);
    expect(b.l).toEqual(avant);
  });
  it('une saisie cochée ne vaut jamais recopie de la ligne d’aide', () => {
    const b = banc();
    const a = b.s.aide('income')!;
    expect(b.s.ajouter('income', { ...SAISON, name: a.name, amount: a.amount })).toEqual({ ok: true, shortcut: false });
    expect(b.l.plannedFlows.filter((f) => f.name === a.name)).toHaveLength(1);
  });
});

describe('[niveau 2] #626 · 2 à 4. ce que le budget compte, ce que la saison laisse attendre', () => {
  it('2 — un douzième dès la déclaration, chaque revenu une fois', () => {
    const b = declare();
    expect(b.marges()).toEqual([4500, 4500, 4500, 4500, 3800, 3800, 3800, 3800, 4550, 4550, 4550, 4550]);
    expect(b.marges().reduce((t, m) => t + m, 0)).toBe(51400);
  });
  it('2 — deux revenus saisonniers aux mêmes mois s’additionnent (ajouté par l’auditeur)', () => {
    const b = declare();
    expect(b.s.ajouter('income', { ...SAISON, name: 'Gîte', annualTotal: euros(2400), months: [7, 8] }).ok).toBe(true);
    expect(b.marges()).toEqual([4700, 4700, 4700, 4700, 4000, 4000, 4000, 4000, 4750, 4750, 4750, 4750]);
  });
  it('3 — sans versement, la réserve prévue : −4 000, 0, 3 200, 0', () => {
    const b = declare();
    expect(b.prevu(['2026-05-01', '2026-06-30', '2026-08-31', '2026-12-01'])).toEqual([-4000, 0, 3200, 0]);
    // Sans relevé importé, chaque part compte à sa date, même passée (U1).
    expect(b.parts('2026-07-10')).toEqual([['2026-05-31', 2400], ['2026-06-30', 2400], ['2026-07-31', 2400], ['2026-08-31', 2400]]);
  });
  it('3 — sur un compte suivi, le reçu couvre les parts les plus anciennes, et le reste d’un mois passé se reporte', () => {
    expect(recus(declare(), 0, '2026-06-10').parts('2026-06-10')).toEqual([['2026-06-30', 4800], ['2026-07-31', 2400], ['2026-08-31', 2400]]);
    expect(recus(declare(), 2, '2026-07-01').parts('2026-07-01')).toEqual([['2026-07-31', 3100], ['2026-08-31', 2400]]);
    expect(recus(declare(), 4, '2026-08-25').parts('2026-08-25')).toEqual([]);
    expect(recus(declare(), 4, '2026-08-25', [...QUATRE.slice(0, 3), ['2026-08-14', 5000]]).parts('2026-08-25')).toEqual([]);
  });
  it('4 — déclarée en cours de saison : ses mois à partir de la période, puis la saison entière', () => {
    const b = declare('2026-07-10');
    expect(b.parts('2026-07-10', '2027-12-31')).toEqual([['2026-07-31', 2400], ['2026-08-31', 2400], ['2027-05-31', 2400], ['2027-06-30', 2400], ['2027-07-31', 2400], ['2027-08-31', 2400]]);
    expect(b.marges(1, '2026-07-10')).toEqual([3800]);
    expect(b.versements()).toMatchObject([{ amount: euros(9600), activeFrom: '2026-07-01' }]);
  });
  it('les mots — une saison d’une année sur l’autre, avec un trou, ou d’un seul mois', () => {
    expect([seasonMonths([1, 2, 3, 11, 12]), seasonMonthsLabel([1, 2, 3, 11, 12])]).toEqual([[11, 12, 1, 2, 3], 'de novembre à mars']);
    expect([seasonMonths([1, 2, 7, 8]), seasonMonthsLabel([1, 2, 7, 8])]).toEqual([[1, 2, 7, 8], 'en janvier, février, juillet et août']);
    expect([seasonMonthsLabel([4, 5]), seasonMonthsLabel([6])]).toEqual(['d’avril à mai', 'en juin']);
    const b = declare(LE_5, { months: [11, 12, 1, 2, 3] });
    // De la saison commencée en novembre 2025, seuls comptent les mois depuis janvier.
    expect(b.parts(LE_5, '2027-03-31').map(([d]) => d)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-11-30', '2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31']);
  });
});

describe('[niveau 2] #626 · 5. les versements', () => {
  it('chacun se propose, à confirmer, quel que soit son montant ; ni le salaire, ni un loyer, ni rien sans motif', () => {
    const b = declare();
    for (const [d, m] of QUATRE) importer(b, d, m);
    importer(b, '2026-07-02', 3000, 'SALAIRE');
    importer(b, '2026-10-20', 500);
    importer(b, '2026-09-04', 90);
    expect(proposees(b).map((p) => [p.expectedAmount !== undefined, p.auto, b.l.operations.find((o) => o.id === p.operationId)!.date])).toEqual(
      expect.arrayContaining([...QUATRE.map(([d]) => [true, false, d]), [true, false, '2026-09-04']]),
    );
    expect(proposees(b)).toHaveLength(5);
    const sans = declare(LE_5, {}, 1, '');
    for (const [d, m] of QUATRE) importer(sans, d, m);
    expect(proposees(sans)).toEqual([]);
  });
  it('ni un débit, ni un autre compte, ni ce qu’un autre flux retient, ni avant l’ouverture de la réserve (ajouté par l’auditeur)', () => {
    const b = declare('2026-07-10');
    b.l.plannedFlows.find((f) => f.id === 'loyer2')!.labelPattern = 'location';
    importer(b, '2026-06-25', 500);
    importer(b, '2026-07-12', -50);
    importer(b, '2026-07-12', 60, 'VIR LOCATION', { accountId: 'livret' });
    const loyer = importer(b, '2026-09-05', 750);
    expect(proposees(b)).toEqual([]);
    expect(proposeMatches(b.l, '2026-01-01', '2026-12-31')).toMatchObject([{ operationId: loyer, flowId: 'loyer2' }]);
  });
  it('en masse, chaque cible rejoint la saison (ajouté par l’auditeur)', () => {
    const b = declare();
    const ids = (['2026-06-12', '2026-07-12', '2026-07-13'] as ISODate[]).map((d) => importer(b, d, 1500, 'CHEQUE'));
    b.l.distinctPairs.push(distinctPair(ids[1]!, ids[2]!)); // deux chèques d'un même relevé : l'import les dit distincts (#578)
    const plan = bulkOccurrencePlan(b.l, ids, b.ete().id);
    expect(plan.map((x) => x.occurrence?.season?.label)).toEqual(Array(3).fill('mai à août 2026'));
    b.appliquer(applyBulkOccurrence(b.l, ids, b.ete().id, plan));
    expect(b.parts('2026-07-15')).toEqual([['2026-07-31', 2700], ['2026-08-31', 2400]]);
    expect(tirelireBalance(b.saison().reserve, indexLedger(b.l), '2026-07-15')).toBe(euros(4500 - 5600));
    expect(doublesRapprochements(b.l)).toEqual([]);
  });
  it('confirmés, ils rejoignent la réserve, sans double rapprochement ; les soldes réels ne changent pas avant', () => {
    const b = declare();
    for (const [d, m] of QUATRE.slice(0, 2)) importer(b, d, m);
    importer(b, '2026-07-01', -1, 'CB');
    const reserve = () => tirelireBalance(b.saison().reserve, indexLedger(b.l), '2026-07-01') / 100;
    // Janvier à juillet : sept parts versées au budget.
    expect(reserve()).toBe(-5600);
    // À confirmer, les calculs du solde prévu les retiennent déjà, une fois : 4 100 reçus, 3 100 attendus en juillet.
    expect(b.parts('2026-07-01')).toEqual([['2026-07-31', 3100], ['2026-08-31', 2400]]);
    const compte = () => readSituation(b.l, budgetPeriodContaining('2026-07-01', 1), '2026-07-01').forecast;
    const avant = { compte: compte().accounts.find((a) => a.id === 'c')!.end, reserve: compte().tirelires[0]!.end };
    for (const p of proposees(b)) b.appliquer(applyMatch(b.l, p));
    expect(reserve()).toBe(-1500);
    expect({ compte: compte().accounts.find((a) => a.id === 'c')!.end, reserve: compte().tirelires[0]!.end }).toEqual(avant);
    expect(doublesRapprochements(b.l)).toEqual([]);
    expect(b.l.operations.filter((o) => o.plannedFlowId === b.ete().id)).toHaveLength(2);
  });
  it('à la main, la saison s’offre une fois avec ses mois, même après d’autres versements ; hors des dates, la plus proche', () => {
    const b = recus(declare(), 2, '2026-07-01');
    const offerte = (id: string) => offeredFlows(b.l, id).find((o) => o.flow.id === b.ete().id)!.occurrences;
    const juillet = importer(b, '2026-07-20', 3100, 'CHEQUE');
    const novembre = importer(b, '2026-11-15', 200, 'CHEQUE');
    const fevrier = importer(b, '2027-03-15', 200, 'CHEQUE');
    expect(offerte(juillet)).toMatchObject([{ season: { label: 'mai à août 2026', start: '2026-05-01', end: '2026-08-31' } }]);
    expect(offerte(novembre)).toMatchObject([{ season: { label: 'mai à août 2026' } }]);
    expect(offerte(fevrier)).toMatchObject([{ season: { label: 'mai à août 2027' } }]);
    b.appliquer(resumeOccurrence(b.l, juillet, b.ete().id, offerte(juillet)[0]!.date));
    expect(resumptionOf(b.l, b.l.operations.find((o) => o.id === juillet)!)).toMatchObject({ season: { label: 'mai à août 2026' }, gap: 0 });
    expect(b.parts('2026-07-25')).toEqual([['2026-08-31', 2400]]);
    expect(doublesRapprochements(b.l)).toEqual([]);
  });
  it('un crédit rangé par l’utilisateur dans la réserve compte pour la part qui y va', () => {
    const b = recus(declare(), 0, '2026-06-20');
    const id = importer(b, '2026-06-15', 1000, 'CHEQUE');
    b.l.subOperations.push({ id: 's1', operationId: id, tirelireId: b.saison().reserve.id, share: { kind: 'fixed', amount: euros(600) } } as never, { id: 's2', operationId: id, share: { kind: 'variable' } } as never);
    expect(b.parts('2026-06-20')).toEqual([['2026-06-30', 4200], ['2026-07-31', 2400], ['2026-08-31', 2400]]);
    expect(reviewSeasons(b.l, '2026-06-20')).toMatchObject([{ payments: 1, received: euros(600) }]);
  });
  it('[niveau 0] changer les mois ne réécrit aucune opération déjà reprise ; elle compte pour la saison la plus proche', () => {
    const b = recus(declare(), 2, '2026-07-01');
    const ops = structuredClone(b.l.operations);
    expect(b.s.corrigerSaison(b.ete(), { months: [7, 8] })).toBe('');
    expect(b.l.operations).toEqual(ops);
    expect(b.parts('2026-07-01')).toEqual([['2026-07-31', 700], ['2026-08-31', 4800]]);
  });
});

describe('[niveau 2] #626 · 6 et 7. les alertes, le Bilan, la fin de la saison', () => {
  it('6 — jamais « attendue, non reçue » ; portée, ni baisse ni rattrapage ; nommée par son reste et ses mois', () => {
    for (const [combien, le] of [[0, '2026-05-20'], [0, '2026-07-15'], [2, '2026-07-01'], [3, '2026-09-20'], [4, '2026-09-20']] as Array<[number, ISODate]>)
      expect(missingFlows(recus(declare(), combien, le).l, '2026-01-01', le).filter((m) => m.name === 'Location d’été'), le).toEqual([]);
    const b = recus(declare(), 0, '2026-04-10');
    expect(propositions(b, '2026-04-10')).toEqual([]);
    const [attente] = readToAdjust(b.l, '2026-04-10').awaitingReserves;
    expect(attente).toMatchObject({ season: { months: 'de mai à août', remaining: euros(9600) } });
    expect(attente!.message).toContain(`en attendant ${formatCents(euros(9600))} de mai à août. Votre budget ne change pas.`);
    expect(attente!.message).not.toMatch(/2026/);
  });
  it('6 — à chaque date avant la fin de la fenêtre, ni baisse, ni rattrapage, ni manque, ni « ne porte plus » (ajouté par l’auditeur)', () => {
    for (const recu of [0, 2, 4])
      for (const le of ['2026-01-28', '2026-05-15', '2026-06-30', '2026-07-15', '2026-08-28', '2026-09-02', '2026-09-05'] as ISODate[]) {
        const b = recus(declare(), recu, le, QUATRE.filter(([d]) => d <= le));
        expect(readAlerts(b.l, { today: le }, ['payoutAdjustment', 'deficitCatchUp', 'payoutShort', 'forecastShortfall']), `${recu} reçus, le ${le}`).toEqual([]);
      }
  });
  it('7 — la ligne du Bilan, du premier jour de la saison jusqu’à la suivante', () => {
    expect(reviewSeasons(recus(declare(), 0, '2026-04-30').l, '2026-04-30')).toEqual([]);
    expect(reviewSeasons(recus(declare(), 2, '2026-07-01').l, '2026-07-01')).toMatchObject([{ payments: 2, received: euros(4100), declared: euros(9600), expected: euros(5500), finished: false }]);
    const b = recus(declare(), 4, '2026-09-20');
    expect(reviewSeasons(b.l, '2026-09-20')).toMatchObject([{ payments: 4, received: euros(9600), declared: euros(9600), expected: 0, finished: true }]);
    expect(reviewSeasons(b.l, '2027-04-30')).toMatchObject([{ payments: 4 }]);
    expect(reviewSeasons(b.l, '2027-05-01')).toMatchObject([{ payments: 0, season: { label: 'mai à août 2027' } }]);
    expect(reviewSeasons(declare().l, '2026-07-01'), 'sans relevé importé').toEqual([]);
    expect(reviewSeasons(recus(declare('2026-07-10'), 0, '2026-07-20').l, '2026-07-20')).toMatchObject([{ declared: euros(4800), expected: euros(4800) }]);
    // Close, elle se tait un an après.
    b.s.enregistrerPanneau(b.ete(), 'income', { ...flowAdvancedFields(b.ete()), activeTo: '2026-10-31' });
    expect(reviewSeasons(b.l, '2027-04-30')).toHaveLength(1);
    expect(reviewSeasons(b.l, '2027-05-01')).toEqual([]);
  });
  it('7 — sans le versement d’août : une seule proposition, de 800 à 600 par période à partir d’octobre', () => {
    const b = recus(declare(), 3, '2026-09-20');
    const p = propositions(b, '2026-09-20');
    expect(p).toMatchObject([
      { code: 'payoutAdjustment', declaredPart: euros(800), proposedPart: euros(600), from: '2026-10-01', season: { received: euros(7200), declared: euros(9600), missing: euros(2400), proposedAnnualTotal: euros(7200) } },
    ]);
    expect(p[0]!.message).toContain(`a donné ${formatCents(euros(7200))} sur les ${formatCents(euros(9600))} déclarés`);
    expect(readToAdjust(b.l, '2026-09-20').awaitingReserves, 'la proposition parle seule').toEqual([]);
    // Reçue en entier : rien ; avant la fin de sa fenêtre et un relevé qui la dépasse : rien non plus.
    expect(propositions(recus(declare(), 4, '2026-09-20'), '2026-09-20')).toEqual([]);
    expect(propositions(recus(declare(), 3, '2026-09-03'), '2026-09-20')).toEqual([]);
    // Elle cesse au premier jour de la saison suivante, et si le total a changé depuis.
    importer(b, '2027-04-30', -1, 'CB');
    expect(propositions(b, '2027-04-30').some((x) => x.code === 'payoutAdjustment' && x.season)).toBe(true);
    importer(b, '2027-05-01', -1, 'CB');
    expect(propositions(b, '2027-05-01').some((x) => x.code === 'payoutAdjustment' && x.season)).toBe(false);
    b.cible.asOf = '2026-09-20';
    expect(b.s.corrigerSaison(b.ete(), { annualTotal: euros(8000) })).toBe('');
    expect(propositions(b, '2026-10-20').filter((x) => x.code === 'payoutAdjustment' && x.season)).toEqual([]);
  });
  it('6 et 7 — tant qu’elle attend une réponse, la proposition parle seule ; refusée ou acceptée, la réserve en attente se dit de nouveau (ajouté par l’auditeur)', () => {
    const attente = (b: Banc, le: ISODate) => readToAdjust(b.l, le).awaitingReserves.map((x) => x.season);
    for (const [geste, reste] of [[refuseAdjustment, 9600], [acceptAdjustment, 7200]] as const) {
      const b = recus(declare(), 3, '2026-09-20');
      expect(attente(b, '2026-09-20')).toEqual([]);
      // Le relevé ne porte ni le salaire ni le loyer : chacun se propose à arrêter (#575).
      const autres = readToAdjust(b.l, '2026-09-20').proposals.flatMap((x) => (x.code === 'flowAdjustment' ? [x.stopsOn] : []));
      expect(autres).toEqual(['2026-09-30', '2026-09-30']);
      expect(readToAdjust(b.l, '2026-09-20').count - autres.length).toBe(1);
      b.ecrire(geste(b.l, '2026-09-20', propositions(b, '2026-09-20')[0]!.subject));
      expect(attente(b, '2026-09-20')).toMatchObject([{ remaining: euros(reste), months: 'de mai à août', label: 'mai à août 2027' }]);
    }
  });
  it('7 — un refus ne vaut que pour sa saison ; assez « Déjà de côté », rien ne se propose (ajouté par l’auditeur)', () => {
    const b = recus(declare(), 3, '2026-09-20');
    b.ecrire(refuseAdjustment(b.l, '2026-09-20', propositions(b, '2026-09-20')[0]!.subject));
    const id = importer(b, '2027-06-10', 7200);
    b.appliquer(applyMatch(b.l, proposees(b).find((p) => p.operationId === id)!));
    importer(b, '2027-09-20', -1, 'CB');
    const [p] = propositions(b, '2027-09-20');
    expect(p).toMatchObject({ season: { label: 'mai à août 2027', missing: euros(2400) } });
    expect(p).not.toHaveProperty('answer');
    const riche = recus(declare(), 3, '2026-09-20');
    riche.saison().reserve.openingBalances = [{ accountId: 'c', amount: euros(7000) }];
    expect(propositions(riche, '2026-09-20')).toEqual([]);
  });
  it('7 — première saison partielle : le total de l’année entière, moins ce qui a manqué aux mois comptés (ajouté par l’auditeur)', () => {
    const b = recus(declare('2026-07-10'), 1, '2026-09-20', [['2026-07-20', 2000]]);
    expect(reviewSeasons(b.l, '2026-09-20')).toMatchObject([{ received: euros(2000), declared: euros(4800) }]);
    expect(propositions(b, '2026-09-20')).toMatchObject([{ season: { missing: euros(2800), annualTotal: euros(9600), proposedAnnualTotal: euros(6800) } }]);
  });
  it('7 — le seuil : un manque dont la baisse ne dépasse pas le pas d’arrondi des ordres ne propose rien', () => {
    const b = recus(declare(), 4, '2026-09-20', [...QUATRE.slice(0, 3), ['2026-08-14', 2390]]);
    b.l.settings.orderRounding = euros(1);
    expect(propositions(b, '2026-09-20')).toEqual([]);
    b.l.settings.orderRounding = 0;
    expect(propositions(b, '2026-09-20')).toMatchObject([{ season: { missing: euros(10) } }]);
  });
  it('[niveau 0] 7 — acceptée, aucun solde passé ne change, aucune opération ne se réécrit (ajouté par l’auditeur)', () => {
    const b = recus(declare(), 3, '2026-09-20');
    const passes = () => (['2026-01-31', '2026-06-30', '2026-09-20', '2026-09-30'] as ISODate[]).map((j) => tirelireBalance(b.saison().reserve, indexLedger(b.l), j) / 100);
    const ops = structuredClone(b.l.operations);
    expect(passes()).toEqual([-800, -700, 0, 0]);
    b.ecrire(acceptAdjustment(b.l, '2026-09-20', propositions(b, '2026-09-20')[0]!.subject));
    expect(passes()).toEqual([-800, -700, 0, 0]);
    expect(b.l.operations).toEqual(ops);
  });
  it('7 — acceptée : le total, le versement à la période suivante, et elle ne renaît pas ; refusée : elle attend', () => {
    const b = recus(declare(), 3, '2026-09-20');
    const [p] = propositions(b, '2026-09-20');
    const refuse = recus(declare(), 3, '2026-09-20');
    const [q] = propositions(refuse, '2026-09-20');
    b.ecrire(acceptAdjustment(b.l, '2026-09-20', p!.subject));
    expect(b.s.saison(b.ete())).toMatchObject({ annualTotal: euros(7200) });
    expect(b.versements()).toMatchObject([{ amount: euros(9600), activeTo: '2026-09-30' }, { amount: euros(7200), activeFrom: '2026-10-01' }]);
    expect(b.marges(2, '2026-09-20')).toEqual([4550, 4350]);
    for (const le of ['2026-09-20', '2026-10-20', '2027-02-20']) expect(propositions(b, le), le).toEqual([]);
    expect(reviewSeasons(b.l, '2026-10-20')).toMatchObject([{ declared: euros(9600), received: euros(7200) }]);
    expect(b.parts('2026-10-20', '2027-12-31').map(([, m]) => m)).toEqual([1800, 1800, 1800, 1800]);
    refuse.ecrire(refuseAdjustment(refuse.l, '2026-09-20', q!.subject));
    expect(propositions(refuse, '2026-09-20')).toMatchObject([{ answer: { response: 'refused' } }]);
    expect(refuse.s.saison(refuse.ete())).toMatchObject({ annualTotal: euros(9600) });
  });
  it('7 — rien de reçu : l’accepter arrête le revenu et son versement à la fin de la période en cours', () => {
    const b = recus(declare(), 0, '2026-09-20');
    const [p] = propositions(b, '2026-09-20');
    expect(p).toMatchObject({ season: { received: 0, stopsOn: '2026-09-30' }, options: [{ gesture: 'accept', label: 'Arrêter ce revenu' }, { gesture: 'refuse' }] });
    b.ecrire(acceptAdjustment(b.l, '2026-09-20', p!.subject));
    expect(b.ete().activeTo).toBe('2026-09-30');
    expect(b.versements()).toMatchObject([{ activeTo: '2026-09-30' }]);
    expect(b.marges(2, '2026-09-20')).toEqual([4550, 3750]);
    expect(b.parts('2026-10-20', '2027-12-31')).toEqual([]);
  });
});

describe('[niveau 2] #626 · 3, 6 et 7. ce qui reste à recevoir', () => {
  /** Une saisie rangée dans la réserve. */
  const saisir = (b: Banc, date: ISODate, montant: number) => {
    const id = importer(b, date, montant, 'Location', { origin: 'manual', state: 'locked' });
    b.l.subOperations.push({ id: `${id}-1`, operationId: id, tirelireId: b.saison().reserve.id, share: { kind: 'variable' } } as never);
    return b;
  };
  const reste = (b: Banc, le: ISODate) => readToAdjust(b.l, le).awaitingReserves.map((x) => x.season && x.season.remaining / 100);
  const ligne = (b: Banc, le: ISODate) => reviewSeasons(b.l, le).map((x) => [x.payments, x.received / 100, x.declared / 100, x.expected / 100]);

  it('3 et 6 — sans relevé importé, une part déjà comptée à sa date n’est plus à recevoir ; une saisie à venir l’est', () => {
    expect((['2026-05-20', '2026-06-10', '2026-07-10'] as const).map((le) => reste(declare(), le))).toEqual([[9600], [7200], [4800]]);
    // La saisie du 25 juin couvre 1 000,00 de la part de mai : restent elle et trois parts.
    const b = saisir(declare(), '2026-06-25', 1000);
    expect(b.parts('2026-06-10')).toEqual([['2026-05-31', 1400], ['2026-06-30', 2400], ['2026-07-31', 2400], ['2026-08-31', 2400]]);
    expect(reste(b, '2026-06-10')).toEqual([8200]);
  });
  it('6 et 7 — un versement saisi à l’avance n’est pas reçu : le reste le compte, et aucune date ne se dit', () => {
    const b = saisir(recus(declare(), 0, '2026-06-10'), '2026-06-25', 5000);
    expect(b.parts('2026-06-10')).toEqual([['2026-07-31', 2200], ['2026-08-31', 2400]]);
    expect(readToAdjust(b.l, '2026-06-10').awaitingReserves[0]!.message).toContain(`en attendant ${formatCents(euros(9600))} de mai à août.`);
    expect(ligne(b, '2026-06-10')).toEqual([[0, 0, 9600, 9600]]);
  });
  it('6 et 7 — déjà reçu, ou saisi au-delà du total : le point et la ligne du Bilan disent le même reste, jamais plus que le total', () => {
    const recu = saisir(recus(declare(), 1, '2026-06-14'), '2026-06-25', 5000);
    expect(reste(recu, '2026-06-14')).toEqual([8100]);
    expect(ligne(recu, '2026-06-14')).toEqual([[1, 1500, 9600, 8100]]);
    const trop = saisir(recus(declare(), 0, '2026-06-10'), '2026-06-25', 12000);
    expect(reste(trop, '2026-06-10')).toEqual([9600]);
    expect(ligne(trop, '2026-06-10')).toEqual([[0, 0, 9600, 9600]]);
    expect(reste(saisir(declare(), '2026-06-25', 12000), '2026-06-10')).toEqual([9600]);
  });
});

describe('[niveau 2] #626 · 8 à 10, 13. où l’argent attend, corriger, ce qui s’enregistre', () => {
  it('8 — sur « Livret » : le 15 août virer 3 200, puis le 2 septembre en ramener 800', () => {
    const b = recus(declare(LE_5, { waitAccountId: 'livret' }), 4, '2026-08-15');
    const suivi = (le: ISODate) => readToAdjust(b.l, le).transfers.accounts.find((t) => t.accountId === 'livret')!;
    expect(b.l.tirelires[0]!.placement).toEqual([{ accountId: 'livret', share: { kind: 'variable' } }]);
    expect(suivi('2026-08-15')).toMatchObject({ net: euros(3200) });
    const vir = { origin: 'manual' as const, date: '2026-08-16', label: 'Virement', normalizedLabel: 'virement', state: 'locked' as const };
    b.l.operations.push({ id: 'v1', accountId: 'c', amount: euros(-3200), transferAccountId: 'livret', ...vir });
    b.l.subOperations.push({ id: 'v1s', operationId: 'v1', tirelireId: b.l.tirelires[0]!.id, share: { kind: 'variable' } } as never);
    expect(suivi('2026-09-02')).toMatchObject({ net: euros(-800) });
  });
  it('9 — ce que dit la ligne ; changer les mois garde le total, et la réserve suit ; mêmes refus', () => {
    const b = declare();
    expect(b.s.saison(b.ete())).toEqual({ annualTotal: euros(9600), months: [5, 6, 7, 8], monthsLabel: 'de mai à août' });
    expect(b.s.repartition(b.ete())).toMatchObject({ status: 'spread', steps: [{ perPeriod: euros(800) }] });
    expect(b.s.corrigerSaison(b.ete(), { months: [2, 7, 8] })).toBe('');
    expect(b.s.saison(b.ete())).toMatchObject({ annualTotal: euros(9600), monthsLabel: 'en février, juillet et août' });
    expect(b.parts(LE_5).map(([d]) => d)).toEqual(['2026-02-28', '2026-07-31', '2026-08-31']);
    expect(b.versements()).toMatchObject([{ amount: euros(9600) }]);
    expect(b.s.corrigerSaison(b.ete(), { annualTotal: euros(4800) })).toBe('');
    expect(b.versements()).toMatchObject([{ amount: euros(4800) }]);
    const avant = structuredClone(b.l);
    expect(b.s.corrigerSaison(b.ete(), { months: [] })).toContain('Cochez');
    expect(b.s.corrigerSaison(b.ete(), { months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] })).toContain('Décochez');
    expect(b.s.corrigerSaison(b.ete(), { annualTotal: undefined })).toContain('total');
    // La case ne se décoche pas : ni la répartition, ni le montant variable, ni le genre.
    expect(b.s.repartir(b.ete(), false)).toContain('retirez-le');
    expect(b.s.enregistrerPanneau(b.ete(), 'fixedCharge', flowAdvancedFields(b.ete()))).toContain('retirez-le');
    expect(b.s.enregistrerPanneau(b.ete(), 'income', { ...flowAdvancedFields(b.ete()), variable: false })).toContain('retirez-le');
    expect(b.l).toEqual(avant);
  });
  it('[niveau 0] 9 — corrigée après une période versée, le passé ne se réécrit pas (D50) ; close en cours de saison, les mois suivants s’en vont', () => {
    const b = declare();
    b.cible.asOf = '2026-03-10';
    const passes = () => ['2026-01-31', '2026-02-28', '2026-03-31'].map((j) => tirelireBalance(b.saison().reserve, indexLedger(b.l), j as ISODate) / 100);
    expect(passes()).toEqual([-800, -1600, -2400]);
    b.s.corrigerSaison(b.ete(), { annualTotal: euros(12000) });
    expect(passes()).toEqual([-800, -1600, -2400]);
    expect(b.versements()).toMatchObject([{ amount: euros(9600), activeTo: '2026-03-31' }, { amount: euros(12000), activeFrom: '2026-04-01' }]);
    b.cible.asOf = '2026-06-10';
    expect(b.s.enregistrerPanneau(b.ete(), 'income', { ...flowAdvancedFields(b.ete()), activeTo: '2026-06-30' })).toBe('');
    expect(b.parts('2026-06-10', '2027-12-31').map(([d]) => d)).toEqual(['2026-05-31', '2026-06-30']);
    expect(b.versements().at(-1)).toMatchObject({ activeTo: '2026-06-30' });
    expect(b.marges(2, '2026-06-10')).toEqual([4000, 3000]);
  });
  it('9 — retirée sans avoir servi, sa réserve part avec elle', () => {
    const b = declare();
    b.s.retirer(b.ete());
    expect([b.l.tirelires, b.l.needs]).toEqual([[], []]);
  });
  it('10 — variable, mensuel sur ses mois, réparti ; 10 000 sur trois mois donnent 9 999,99', () => {
    const b = declare(LE_5, { annualTotal: euros(10000), months: [6, 7, 8] });
    expect(b.ete()).toMatchObject({ variable: true, amount: 333333, periodicity: { interval: 1, unit: 'month', months: [6, 7, 8] } });
    expect(b.s.saison(b.ete())!.annualTotal).toBe(999999);
    expect(b.versements()).toMatchObject([{ amount: 999999, periodicity: { interval: 12 } }]);
  });
  it('10 — le budget JSON l’emporte et le reprend', async () => {
    const b = declare(LE_5, { waitAccountId: 'livret' });
    const r = importerBudgetJson(JSON.stringify(ecrireBudgetJson(b.l)), emptyLedger());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const store = await LedgerStore.create({ sqlJs: SQL });
    appliquerBudget(store, r.application);
    const repris = store.load();
    store.close();
    const s = new IncomeChargesSection({ ...b.cible, ledger: repris } as never);
    const f = repris.plannedFlows.find((x) => x.name === 'Location d’été')!;
    expect(s.saison(f)).toEqual(b.s.saison(b.ete()));
    expect(s.repartition(f)).toMatchObject({ status: 'spread', steps: [{ perPeriod: euros(800) }], tirelire: { placement: [{ accountId: 'livret' }] } });
  });
  it('13 — un revenu variable non réparti, ou réparti sans être variable, n’est pas une saison', () => {
    const b = banc();
    const mois = { ...b.s.valeursAvancees('income'), months: [6, 11] };
    b.s.ajouter('income', { name: 'Prime', amount: euros(1200), day: 15, accountId: 'c', spread: true }, mois);
    b.s.ajouter('income', { name: 'Pige', amount: euros(100), day: 15, accountId: 'c' }, { ...mois, variable: true });
    for (const nom of ['Prime', 'Pige']) expect(b.s.saison(b.l.plannedFlows.find((f) => f.name === nom)!), nom).toBeUndefined();
    importer(b, '2026-07-30', -1, 'CB');
    expect(missingFlows(b.l, '2026-06-01', '2026-07-30').map((m) => m.name)).toEqual(expect.arrayContaining(['Prime', 'Pige']));
  });
});

describe('[niveau 1] #626 · 11. la ligne de commande (I12)', () => {
  const jouer = async (...a: string[]): Promise<{ code: number; erreur: string; json: () => any }> => {
    if (a.at(-1) === '--valider') return ((p) => (p.code === 0 ? jouer(...a, p.json().proposal) : p))(await jouer(...a.slice(0, -1)));
    let sortie = '';
    let erreur = '';
    const code = await executer(a, { cwd: tmpdir(), sortie: (x) => (sortie += x), erreur: (x) => (erreur += x) });
    return { code, erreur, json: () => JSON.parse(sortie) };
  };
  async function fichier(operations: Array<[ISODate, number, string]> = []) {
    const { l } = banc();
    const store = await LedgerStore.create({ sqlJs: SQL });
    for (const k of LEDGER_KEYS) for (const r of l[k] as Array<{ id: string }>) if (r.id !== 'c') store.upsert(k, { ...r, ...('accountId' in r ? { accountId: 'acc-principal' } : {}) } as never);
    operations.forEach(([date, montant, label], i) => store.upsert('operations', { id: `op${i}`, accountId: 'acc-principal', origin: 'imported', date, label, normalizedLabel: label.toLowerCase(), amount: euros(montant), state: 'untreated' }));
    const f = join(mkdtempSync(join(tmpdir(), 'tirelire-626-')), 'projet.sqlite');
    writeFileSync(f, store.export());
    store.close();
    return f;
  }
  const ajout = (f: string, ...plus: string[]) => ['ajouter-flux', f, '--date', LE_5, '--genre', 'income', '--nom', 'Location d’été', '--saisonnier', 'oui', ...plus];

  it('déclare, relit, corrige, avec les refus de l’écran', async () => {
    const f = await fichier();
    expect((await jouer(...ajout(f, '--mois', '5,6'))).erreur).toContain('total de l’année');
    expect((await jouer(...ajout(f, '--total-annee', '960000'))).erreur).toContain('Cochez au moins un mois');
    expect((await jouer(...ajout(f, '--total-annee', '960000', '--mois', 'tous'))).erreur).toContain('Décochez au moins un mois');
    expect((await jouer(...ajout(f, '--total-annee', '960000', '--mois', '5', '--jour', '3'))).erreur).toContain('--jour');
    const r = await jouer(...ajout(f, '--total-annee', '960000', '--mois', '5,6,7,8', '--attend-sur', 'Livret', '--valider'));
    expect(r.erreur).toBe('');
    expect(r.json()).toMatchObject({ season: { annualTotal: 960000, label: 'de mai à août' }, spread: { status: 'spread', perPeriod: 80000, placement: [{ accountId: 'livret' }] } });
    const lue = async () => (await jouer('flux-prevus', f, '--date', LE_5)).json().groups[0].flows.find((x: any) => x.name === 'Location d’été');
    expect(await lue()).toMatchObject({ season: { months: [5, 6, 7, 8] } });
    expect(await lue()).not.toHaveProperty('nextOccurrence');
    const corriger = (...x: string[]) => jouer('corriger-flux', f, '--date', LE_5, '--flux', 'Location d’été', ...x);
    expect((await corriger('--montant', '100')).erreur).toContain('--montant');
    expect((await corriger('--repartir', 'non')).erreur).toContain('retirez-le');
    expect((await corriger('--mois', '1,2,7,8', '--total-annee', '480000', '--valider')).json()).toMatchObject({ season: { annualTotal: 480000, months: [1, 2, 7, 8] }, spread: { perPeriod: 40000 } });
    expect((await jouer('corriger-flux', f, '--date', LE_5, '--flux', 'Salaire', '--total-annee', '100')).code).not.toBe(0);
  });

  it('rattache un versement, lit la ligne du Bilan, répond à la proposition', async () => {
    const f = await fichier([['2026-06-12', 4000, 'CHEQUE'], ['2026-07-20', 3200, 'VIR LOCATION'], ['2026-09-20', -1, 'CB']]);
    expect((await jouer(...ajout(f, '--total-annee', '960000', '--mois', '5,6,7,8', '--motif', 'location', '--valider'))).erreur).toBe('');
    const lecture = (nom: string, ...x: string[]) => jouer(nom, f, '--date', '2026-09-20', ...x).then((r) => r.json());
    const op = await lecture('operation', '--operation', 'op0');
    const offre = op.offeredFlows.find((o: any) => o.occurrences[0].season);
    expect(offre.occurrences).toMatchObject([{ season: { label: 'mai à août 2026' } }]);
    expect((await jouer('reprendre-occurrence', f, '--operation', 'op0', '--flux', offre.flowId, '--occurrence', offre.occurrences[0].date, '--valider')).erreur).toBe('');
    expect((await jouer('accepter-reprise', f, '--date', '2026-09-20', '--operation', 'op1', '--flux', offre.flowId, '--valider')).erreur).toBe('');
    expect((await lecture('operation', '--operation', 'op0')).resumption).toMatchObject({ season: { label: 'mai à août 2026' } });
    expect((await lecture('situation')).seasons).toMatchObject([{ payments: 2, received: 720000, declared: 960000, expected: 0, finished: true }]);
    const proposition = async () => (await lecture('a-ajuster')).proposals.find((p: any) => p.code === 'payoutAdjustment');
    const { key } = await proposition();
    const repondre = (x: string) => jouer('repondre-proposition', f, '--date', '2026-09-20', '--proposition', key, '--reponse', x, '--valider');
    expect((await repondre('revenir')).erreur).toContain('pas de réponse');
    expect((await repondre('refuser')).erreur).toBe('');
    expect((await proposition()).answer).toMatchObject({ response: 'refused' });
    expect((await repondre('accepter')).erreur).toContain('déjà une réponse');
    expect((await repondre('revenir')).erreur).toBe('');
    expect((await repondre('accepter')).json()).toMatchObject({ gesture: 'accept', flows: [{ amount: 180000 }] });
    expect(await proposition()).toBeUndefined();
    expect((await jouer('flux-prevus', f, '--date', '2026-10-05')).json().groups[0].flows.find((x: any) => x.season)).toMatchObject({ season: { annualTotal: 720000 }, spread: { perPeriod: 60000 } });
    expect(readFileSync(f).length).toBeGreaterThan(0);
  });
});
