/**
 * Harnais d'audit de #459 : les tirelires proposées, lues et gardées au cœur et par la ligne de commande,
 * sur des données inventées (D84). Chaque titre dit le point du « Fait quand » qu'il tranche.
 *
 * Composé par l'auditeur des tests du codeur, retenus et complétés ; hors registre (le parcours d'U4 est
 * #461). De niveau 1 : ce que garder écrit et n'écrit pas (point 12 ; I10, D50, D24, principe 13) et la ligne
 * de commande (point 18 ; I12). De niveau 2 : ce que chaque proposition lit et exclut. De niveau 3 : l'ordre
 * et la durée. L'écran est dans `apps/web/test/tirelires-proposees-ecran-harnais.test.ts`, les mesures à
 * 375 px dans `apps/web/test/navigateur/tirelires-proposees-harnais.test.ts`.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS,
  LedgerStore,
  TirelireSection,
  applyMatch,
  calibrate,
  computePlan,
  dueDatePaidBy,
  dueDateProvision,
  emptyLedger,
  euros,
  flowVentilation,
  keepTirelireProposal,
  lastPeriods,
  normalizeLabel,
  occurrenceProposals,
  proposeMatches,
  readBudgetComparison,
  readDetectedSeries,
  readTirelireProposals,
  seriesKey,
  withIdSource,
  writeEcriture,
  type AllocationLine,
  type BudgetProposal,
  type Category,
  type DueDateProposal,
  type Ledger,
  type Need,
  type Operation,
  type PlannedFlow,
} from '../src/index.js';
import { executer, generateurIds } from '../bin/commandes.js';

const SQL = await initSqlJs();
const CC = 'acc-principal';
const JOUR = '2026-09-15';
let n = 0;

/** Un projet dont la première opération, une saisie de revenu, est du 1er du mois `debut` : les périodes complètes en partent. */
function projet(debut = '2025-10-01'): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' });
  l.operations.push(op(debut, 'VIR SALAIRE', euros(2000)));
  return l;
}
function op(date: string, label: string, amount: number, extra: Partial<Operation> = {}): Operation {
  return { id: `op${String(++n).padStart(5, '0')}`, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated', ...extra };
}
function categorie(l: Ledger, id: string, extra: Partial<Category> = {}): void {
  l.categories.push({ id, name: id, nature: 'expense', ...extra });
}
function depense(l: Ledger, date: string, categoryId: string | undefined, montant: number, extra: Partial<Operation> = {}, tirelireId?: string): Operation {
  const o = op(date, `CARTE ${categoryId ?? 'INCONNU'} ${n}`, -montant, extra);
  l.operations.push(o);
  if (categoryId || tirelireId) l.subOperations.push({ id: `${o.id}-s`, operationId: o.id, share: { kind: 'variable' }, ...(categoryId ? { categoryId } : {}), ...(tirelireId ? { tirelireId } : {}) });
  return o;
}
function tirelire(l: Ledger, id: string, besoin?: 'recurring' | 'dueDate'): void {
  l.tirelires.push({ id, name: id, placement: [], openingBalances: [], openingDate: '2025-01-01', rollover: [{ mode: 'unlimited' }] });
  if (besoin) l.needs.push({ id: `b-${id}`, tirelireId: id, kind: besoin, amount: euros(120), periodicity: { interval: besoin === 'dueDate' ? 12 : 1, unit: 'month', anchorDate: '2025-01-01' }, priority: 10 });
}
function flux(l: Ledger, id: string, extra: Partial<PlannedFlow> = {}): PlannedFlow {
  const f: PlannedFlow = { id, name: id, kind: 'fixedCharge', amount: -euros(1200), accountId: CC, periodicity: { interval: 1, unit: 'year', anchorDate: '2024-11-15' }, dateWindowDays: 5, ...extra };
  l.plannedFlows.push(f);
  return f;
}
const lire = (l: Ledger, today = JOUR) => readTirelireProposals(l, today);
const budgetDe = (l: Ledger, nom: string, today = JOUR) => lire(l, today).proposals.find((p): p is BudgetProposal => p.kind === 'recurring' && p.categories.some((c) => c.name === nom));
const echeanceDe = (l: Ledger, id: string, today = JOUR) => lire(l, today).proposals.find((p): p is DueDateProposal => p.kind === 'dueDate' && p.flowId === id);
/** `mois` montants, du plus ancien au dernier mois terminé (août 2026), en euros. */
function chaqueMois(l: Ledger, categoryId: string, montants: number[], extra: Partial<Operation> = {}, tirelireId?: string): void {
  montants.forEach((m, i) => depense(l, new Date(Date.UTC(2026, 8 - montants.length + i, 10)).toISOString().slice(0, 10), categoryId, euros(m), extra, tirelireId));
}
/** Tout le projet, sauf cette tirelire, ce besoin et la tirelire par défaut de ces catégories. */
function sansCeQuiSEcrit(l: Ledger, tirelireId: string, besoinId: string, categories: string[]) {
  const reste = Object.fromEntries(LEDGER_KEYS.map((k) => [k, l[k] as unknown[]]));
  return {
    ...reste,
    settings: l.settings,
    tirelires: l.tirelires.filter((t) => t.id !== tirelireId),
    needs: l.needs.filter((b) => b.id !== besoinId),
    categories: l.categories.map((c) => (categories.includes(c.id) ? { ...c, tirelireId: undefined } : c)),
  };
}
/** La tirelire que le formulaire d'ajout de l'écran Tirelires écrit pour cette saisie, lue à `JOUR`. */
function auFormulaire(ledger: Ledger, name: string, amount: number, genre: 'budget' | 'echeance'): unknown {
  const ecrites: unknown[] = [];
  const section = new TirelireSection({
    ledger, asOf: JOUR, upsert: (table: string, x: unknown) => void (table === 'tirelires' && ecrites.push(x)), remove: () => {}, newId: () => 'formulaire', periodStart: () => '2026-09-01', mainAccountId: () => CC,
  } as unknown as ConstructorParameters<typeof TirelireSection>[0]);
  if (genre === 'budget') section.addEveryday({ name, amount });
  else section.addPeriodic({ name, amount, dueDate: '2026-09-20', withFlow: false } as Parameters<typeof section.addPeriodic>[0]);
  expect(ecrites).toHaveLength(1);
  return ecrites[0];
}
async function magasin(l: Ledger): Promise<LedgerStore> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'harnais-459' });
  for (const k of LEDGER_KEYS) for (const r of l[k]) store.upsert(k, r as never);
  store.setSetting('periodStartDay', 1);
  return store;
}

describe('#459 · 4 : un budget, ce qu’il lit', () => {
  it('[niveau 2] la moyenne des six dernières périodes, des trois dernières de trois à cinq, des deux s’il n’y en a que deux, plus 5 %, à la dizaine', () => {
    const l = projet();
    categorie(l, 'Huit');
    chaqueMois(l, 'Huit', [900, 900, 100, 200, 300, 400, 500, 600]);
    categorie(l, 'Cinq');
    chaqueMois(l, 'Cinq', [900, 900, 100, 200, 300]);
    categorie(l, 'Deux');
    chaqueMois(l, 'Deux', [100, 200]);
    categorie(l, 'Une');
    chaqueMois(l, 'Une', [100]);
    depense(l, '2026-09-03', 'Huit', euros(5000)); // la période en cours n'y entre pas
    expect(budgetDe(l, 'Huit')).toMatchObject({ average: euros(350), amount: euros(370), periodsRead: 6, firstPeriod: { key: '2026-03' }, lastPeriod: { key: '2026-08' }, tirelire: { name: 'Huit' } });
    expect(budgetDe(l, 'Cinq')).toMatchObject({ average: euros(200), amount: euros(210), periodsRead: 3 });
    expect(budgetDe(l, 'Deux')).toMatchObject({ average: euros(150), amount: euros(160), periodsRead: 2 });
    expect(budgetDe(l, 'Une')).toBeUndefined();
    expect(lire(l).tooRecent.map((c) => c.name)).toEqual(['Une']);
    expect(calibrate([euros(10)])).toBeUndefined();
  });

  it('[niveau 2] hors ponctuelles, virements, périodes partielles ; une moyenne nulle ou négative ne propose rien ; les opérations de la plus récente à la plus ancienne', () => {
    const l = projet('2026-06-10'); // juin est partiel
    categorie(l, 'Courses');
    chaqueMois(l, 'Courses', [9000, 100, 300]);
    depense(l, '2026-07-20', 'Courses', euros(700), { oneOff: true });
    l.accounts.push({ id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2020-01-01' });
    depense(l, '2026-08-20', 'Courses', euros(800), { transferAccountId: 'livret', label: 'VIR LIVRET', normalizedLabel: 'VIR LIVRET' });
    categorie(l, 'Remboursee');
    chaqueMois(l, 'Remboursee', [50, -80]);
    const p = budgetDe(l, 'Courses')!;
    expect(p).toMatchObject({ average: euros(200), periodsRead: 2 });
    expect(p.operations.map((o) => [o.date, o.amount])).toEqual([['2026-08-10', -euros(300)], ['2026-07-10', -euros(100)]]);
    expect(budgetDe(l, 'Remboursee')).toBeUndefined();
    expect(lire(l).tooRecent).toEqual([]);
  });

  it('[niveau 2] ce qu’un flux porte n’y compte pas : rapproché, reconnu par son motif hors montant et dates, ou retenu « à confirmer » ; un flux supprimé ne porte rien', () => {
    const l = projet();
    categorie(l, 'Maison');
    chaqueMois(l, 'Maison', [100, 100, 100]);
    const loyer = flux(l, 'loyer', { periodicity: { interval: 1, unit: 'month', anchorDate: '2025-01-05' }, amount: -euros(700), labelPattern: 'LOYER' });
    const sans = flux(l, 'sans-motif', { periodicity: { interval: 1, unit: 'month', anchorDate: '2025-01-20' }, amount: -euros(40) });
    const lie = depense(l, '2026-07-05', 'Maison', euros(700), { plannedFlowId: loyer.id, plannedDate: '2026-07-05' });
    const reconnue = depense(l, '2026-08-25', 'Maison', euros(33));
    Object.assign(reconnue, { label: 'PRLV LOYER X', normalizedLabel: normalizeLabel('PRLV LOYER X') });
    const doute = depense(l, '2026-08-20', 'Maison', euros(40));
    expect([...occurrenceProposals(l).values()].flat().some((p) => p.operationId === doute.id && p.retained && p.flowId === sans.id)).toBe(true);
    expect(budgetDe(l, 'Maison')!.average).toBe(euros(100));
    loyer.deletedAt = '2026-09-01';
    sans.deletedAt = '2026-09-01';
    l.operations = [...l.operations];
    expect(budgetDe(l, 'Maison')!.operations.map((o) => o.operationId)).toEqual(expect.arrayContaining([lie.id, reconnue.id, doute.id]));
  });
});

describe('#459 · 5 : sa tirelire, ce qu’il ne propose pas', () => {
  it('[niveau 2] les catégories d’une même tirelire par défaut font une proposition, sur leur somme ; déjà portées par un besoin récurrent, elles n’en font pas', () => {
    const l = projet();
    tirelire(l, 'Table', 'dueDate');
    tirelire(l, 'Tenu', 'recurring');
    categorie(l, 'Courses', { tirelireId: 'Table' });
    categorie(l, 'Cantine', { tirelireId: 'Table' });
    categorie(l, 'Loisirs', { tirelireId: 'Tenu' });
    categorie(l, 'Ventilee');
    chaqueMois(l, 'Courses', [100, 100, 100]);
    chaqueMois(l, 'Cantine', [200, 200]);
    chaqueMois(l, 'Loisirs', [80, 80, 80]);
    chaqueMois(l, 'Ventilee', [80, 80, 80]);
    depense(l, '2026-08-11', 'Ventilee', euros(5), {}, 'Tenu');
    const { proposals } = lire(l);
    expect(proposals).toHaveLength(1);
    expect(proposals[0]).toMatchObject({ tirelire: { existingId: 'Table', name: 'Table' }, categories: [{ name: 'Courses' }, { name: 'Cantine' }], average: Math.round(euros(700) / 3) });
    // Le besoin clos ne porte plus rien.
    l.needs.find((b) => b.tirelireId === 'Tenu')!.activeTo = '2026-08-31';
    expect(lire(l).proposals.map((p) => p.tirelire.name).sort()).toEqual(['Table', 'Tenu', 'Ventilee']);
  });
});

describe('#459 · 6 : une échéance, ce qu’elle lit', () => {
  it('[niveau 2] les charges fixes et les échéances sans provision, d’au moins deux mois ; ni un mensuel, ni une échéance provisionnée, ni un flux clos, à plusieurs tirelires, ou un revenu', () => {
    const l = projet();
    tirelire(l, 'Vide');
    tirelire(l, 'Impots', 'dueDate');
    flux(l, 'Taxe', { variable: true });
    flux(l, 'Eau', { periodicity: { interval: 2, unit: 'month', anchorDate: '2026-01-31' }, amount: -euros(90) });
    flux(l, 'Orpheline', { kind: 'dueDate' });
    flux(l, 'SansBesoin', { kind: 'dueDate', action: { tirelireId: 'Vide' } });
    flux(l, 'Rattachee', { action: { tirelireId: 'Impots' } });
    flux(l, 'Provisionnee', { kind: 'dueDate', action: { tirelireId: 'Impots' } });
    flux(l, 'Mensuelle', { periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' } });
    flux(l, 'Semaines', { periodicity: { interval: 12, unit: 'week', anchorDate: '2026-01-01' } });
    flux(l, 'Close', { activeTo: '2026-08-01' });
    flux(l, 'Deux', { action: { allocation: [{ tirelireId: 'Vide', share: { kind: 'percent', pct: 50 } }, { tirelireId: 'Impots', share: { kind: 'variable' } }] } });
    flux(l, 'Prime', { kind: 'income', amount: euros(1200) });
    expect(lire(l).proposals.map((p) => (p as DueDateProposal).flowName).sort()).toEqual(['Eau', 'Orpheline', 'Rattachee', 'SansBesoin', 'Taxe']);
    expect(echeanceDe(l, 'Taxe')).toMatchObject({ tirelire: { name: 'Taxe' }, amount: euros(1200), cruise: euros(100), nextDueDate: '2026-11-15', operations: [] });
    expect(echeanceDe(l, 'Eau')).toMatchObject({ cruise: euros(45), nextDueDate: '2026-09-30' });
    expect(echeanceDe(l, 'SansBesoin')).toMatchObject({ tirelire: { existingId: 'Vide' } });
    // Le besoin d'« Impots » tombe le 1er janvier, pas le 15 novembre : ce n'est pas celui de ce flux.
    expect(echeanceDe(l, 'Rattachee')).toMatchObject({ tirelire: { existingId: 'Impots' }, cruise: euros(100) });
    expect(echeanceDe(l, 'Rattachee')).not.toHaveProperty('existingNeed');
  });

  it('[niveau 2] les séries annuelles non gardées ne sont pas proposées, mais comptées', () => {
    const l = projet('2024-10-01');
    for (const d of ['2024-11-15', '2025-11-15']) l.operations.push(op(d, 'PRLV TAXE FONCIERE', -euros(900)));
    for (const k of [5, 6, 7, 8]) l.operations.push(op(`2026-0${k}-05`, 'PRLV TELEPHONE', -euros(20)));
    l.operations.push(op('2026-09-14', 'CARTE X', -euros(3)));
    const series = readDetectedSeries(l, JOUR).series;
    const r = lire(l);
    expect(r.proposals).toEqual([]);
    expect(r.seriesToKeep).toEqual(series.filter((s) => s.flow.periodicity.unit === 'year').map(seriesKey));
    expect(r.seriesToKeep).toHaveLength(1);
  });
});

describe('#459 · 6 : un besoin à échéance ne provisionne qu’un flux', () => {
  /** Une charge annuelle payée par la tirelire « Impots » ; un besoin à échéance de cette tirelire. */
  const charge = (l: Ledger, id: string, montant: number, date: string, kind: PlannedFlow['kind'] = 'fixedCharge') =>
    flux(l, id, { kind, amount: -euros(montant), periodicity: { interval: 1, unit: 'year', anchorDate: date }, action: { tirelireId: 'Impots' } });
  const besoin = (l: Ledger, id: string, montant: number, date: string, extra: Partial<Need> = {}) =>
    void l.needs.push({ id, tirelireId: 'Impots', kind: 'dueDate', name: id, amount: euros(montant), periodicity: { interval: 12, unit: 'month', anchorDate: date }, priority: 10, ...extra });
  const avecImpots = () => {
    const l = projet();
    tirelire(l, 'Impots');
    return l;
  };
  /** Les flux proposés en échéance, chacun avec le besoin que sa tirelire porte déjà pour lui. */
  const lues = (l: Ledger) => lire(l).proposals.flatMap((p) => (p.kind === 'dueDate' ? [[p.flowId, p.existingNeed?.needId]] : []));

  it.each((['fixedCharge', 'dueDate'] as const).flatMap((genre) => ['2025-11-15', '2026-02-10'].flatMap((date) => [['fonciere', 'habitation'], ['habitation', 'fonciere']].map((ordre) => ({ genre, date, ordre })))))(
    '[niveau 2] 1 200 € et 600 € dans la même tirelire ($genre, la seconde au $date, gardées dans l’ordre $ordre) : deux besoins, 150 € par période, plus rien de proposé',
    ({ genre, date, ordre }) => {
      const l = avecImpots();
      charge(l, 'fonciere', 1200, '2025-11-15', genre);
      charge(l, 'habitation', 600, date, genre);
      expect(lues(l)).toEqual([['fonciere', undefined], ['habitation', undefined]]);
      ordre.forEach((id, i) => {
        const r = keepTirelireProposal(l, JOUR, `echeance:${id}`, {}, () => `besoin-${id}`);
        if (!r.ok) throw new Error(r.message);
        expect(r).toMatchObject({ newTirelire: false, newNeed: true, tirelire: { id: 'Impots' } });
        l.needs.push(...r.ecriture.needs!);
        l.plannedFlows = l.plannedFlows.map((f) => r.ecriture.plannedFlows!.find((x) => x.id === f.id) ?? f);
        expect(lues(l)).toEqual(i === 0 ? [[ordre[1], undefined]] : []);
      });
      expect(l.needs.map((b) => [b.id, b.amount]).sort()).toEqual([['besoin-fonciere', euros(1200)], ['besoin-habitation', euros(600)]]);
      const plan = computePlan(l, JOUR);
      expect(plan.lines.filter((x) => l.needs.some((b) => b.id === x.needId)).reduce((s, x) => s + x.cruise, 0)).toBe(euros(150));
      expect(plan.fixedCharges).toEqual([]);
    },
  );

  it('[niveau 2] le besoin du flux a son rythme et sa date, à quinze jours au plus, et est en vigueur ; sinon un besoin nouveau dans la même tirelire', () => {
    const avec = (date: string, extra: Partial<Need> = {}) => {
      const l = avecImpots();
      charge(l, 'fonciere', 1200, '2025-11-15');
      besoin(l, 'b', 1200, date, extra);
      return lues(l);
    };
    for (const date of ['2025-10-31', '2025-11-15', '2025-11-30']) expect(avec(date), date).toEqual([['fonciere', 'b']]);
    for (const date of ['2025-10-30', '2025-12-01']) expect(avec(date), date).toEqual([['fonciere', undefined]]);
    expect(avec('2025-11-15', { periodicity: { interval: 6, unit: 'month', anchorDate: '2025-11-15' } })).toEqual([['fonciere', undefined]]);
    expect(avec('2025-11-15', { activeTo: '2026-08-31' })).toEqual([['fonciere', undefined]]);
  });

  it('[niveau 2] un pour un : la date la plus proche, puis le montant ; les échéances sont servies avant les charges fixes', () => {
    const l = avecImpots();
    charge(l, 'fonciere', 1200, '2025-11-15');
    charge(l, 'habitation', 600, '2025-11-15');
    besoin(l, 'petit', 600, '2025-11-15');
    besoin(l, 'grand', 1200, '2025-11-15');
    expect(lues(l)).toEqual([['fonciere', 'grand'], ['habitation', 'petit']]);
    // La date passe avant le montant.
    l.needs[1]!.periodicity!.anchorDate = '2025-11-12';
    l.plannedFlows[1]!.periodicity.anchorDate = '2025-11-12';
    expect(lues(l)).toEqual([['habitation', 'grand'], ['fonciere', 'petit']]);
    // Un seul besoin, le plus proche d'« habitation » : « fonciere », déjà échéance, est servie d'abord.
    l.needs.shift();
    expect(lues(l)).toEqual([['fonciere', undefined], ['habitation', 'grand']]);
    l.plannedFlows[0]!.kind = 'dueDate';
    expect(lues(l)).toEqual([['habitation', undefined]]);
  });

  it('[niveau 2] une échéance que ne provisionnent que les besoins d’autres flux se propose, sauf s’ils suffisent à toutes ou si l’un n’est à aucun', () => {
    const l = avecImpots();
    charge(l, 'fonciere', 1200, '2025-11-15', 'dueDate');
    charge(l, 'habitation', 600, '2026-02-10', 'dueDate');
    besoin(l, 'b', 1200, '2025-11-15');
    expect(lues(l)).toEqual([['habitation', undefined]]);
    l.needs[0]!.amount = euros(1800);
    expect(lues(l)).toEqual([]);
    l.needs[0]!.amount = euros(1200);
    besoin(l, 'seul', 10, '2025-06-01');
    expect(lues(l)).toEqual([]);
  });
});

describe('#459 · 8, 11 : l’ordre, ce qui n’est pas classé', () => {
  it('[niveau 3] du plus lourd au plus léger par période, puis par nom ; le même projet rend la même liste, sans rien changer', () => {
    const l = projet();
    for (const [c, m] of [['Zoo', 100], ['Bus', 100], ['Gros', 300]] as const) categorie(l, c), chaqueMois(l, c, [m, m]);
    flux(l, 'Taxe', { amount: -euros(2400) });
    const avant = JSON.stringify(l);
    const r = lire(l);
    expect(r.proposals.map((p) => p.tirelire.name)).toEqual(['Gros', 'Taxe', 'Bus', 'Zoo']);
    expect(lire(l)).toEqual(r);
    expect(JSON.stringify(l)).toBe(avant);
  });

  it('[niveau 2] les dépenses à classer des six dernières périodes complètes, hors ce qu’un flux porte ; la profondeur', () => {
    const l = projet();
    flux(l, 'Loyer', { labelPattern: 'LOYER', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-05' } });
    l.operations.push(op('2026-08-05', 'PRLV LOYER', -euros(700)));
    const a = depense(l, '2026-03-02', undefined, euros(30));
    const b = depense(l, '2026-08-02', undefined, euros(12));
    depense(l, '2026-02-27', undefined, euros(99));
    depense(l, '2026-09-02', undefined, euros(99));
    expect(lire(l)).toMatchObject({ nothingClassified: true, toClassify: { count: 2, total: euros(42), operations: [{ operationId: b.id }, { operationId: a.id }] }, history: { first: '2025-10-01', completePeriods: 11 } });
    expect(lire(projet('2026-07-20')).history).toEqual({ first: '2026-07-20', completePeriods: 1 });
  });
});

describe('#459 · 12, 14 : garder', () => {
  it('[niveau 1] un budget : la tirelire, le besoin, les catégories, rien d’autre ; il ne revient pas ; le Bilan suggère le même montant ; les périodes passées sont inchangées', async () => {
    const l = projet();
    categorie(l, 'Courses');
    chaqueMois(l, 'Courses', [310, 295, 322, 301, 333, 340, 328]);
    const store = await magasin(l);
    const avant = store.load();
    const planAvant = computePlan(avant, '2026-08-15');
    const p = budgetDe(avant, 'Courses')!;
    let i = 0;
    const r = keepTirelireProposal(avant, JOUR, p.key, {}, () => `neuf-${++i}`);
    if (!r.ok) throw new Error(r.message);
    expect(r.ecriture).toMatchObject({
      tirelires: [{ id: 'neuf-1', name: 'Courses', placement: [], openingBalances: [], openingDate: '2026-09-01' }],
      needs: [{ tirelireId: 'neuf-1', kind: 'recurring', amount: p.amount, priority: 20, activeFrom: '2026-09-01', periodicity: { interval: 1, unit: 'month' } }],
      categories: [{ id: 'Courses', tirelireId: 'neuf-1' }],
      operations: [],
      subOperations: [],
    });
    expect(r.ecriture.plannedFlows).toBeUndefined();
    writeEcriture(store, r.ecriture);
    const apres = store.load();
    expect(budgetDe(apres, 'Courses')).toBeUndefined();
    const periodes = lastPeriods(apres, JOUR, 12);
    expect(readBudgetComparison(apres, periodes, 12, JOUR).lines.find((x) => x.review.categoryId === 'Courses')!.suggestion).toBe(p.amount);
    expect(computePlan(apres, JOUR).lines.find((b) => b.needId === r.need.id)!.requested).toBe(p.amount);
    // Les périodes passées : le même plan, au besoin nouveau près, qui n'y demande rien (D50).
    expect(computePlan(apres, '2026-08-15').totals).toEqual(planAvant.totals);
    expect(computePlan(apres, '2026-08-15').lines.filter((b) => b.requested !== 0)).toEqual(planAvant.lines.filter((b) => b.requested !== 0));
    // Rien d'autre : hors la tirelire, le besoin et la catégorie, tout le projet se relit identique.
    expect(sansCeQuiSEcrit(apres, r.tirelire.id, r.need.id, ['Courses'])).toEqual(sansCeQuiSEcrit(avant, '', '', ['Courses']));
    // Le même geste au formulaire d'ajout de l'écran Tirelires écrit la même tirelire.
    expect(auFormulaire(avant, 'Courses', p.amount, 'budget')).toEqual({ ...r.tirelire, id: 'formulaire' });
    store.close();
  });

  it('[niveau 1] une échéance : le flux garde sa sélection et sa catégorie, sort des charges fixes, se relie à la tirelire dans les deux sens, et son occurrence suivante va toute dans la tirelire', async () => {
    const l = projet();
    categorie(l, 'Impôts');
    const f = flux(l, 'Taxe', { labelPattern: 'TAXE', periodicity: { interval: 1, unit: 'year', anchorDate: '2025-09-20' }, action: { state: 'lock', allocation: [{ categoryId: 'Impôts', share: { kind: 'variable' } }] } });
    const passee = depense(l, '2025-09-20', 'Impôts', euros(1200), { plannedFlowId: f.id, plannedDate: '2025-09-20' });
    const store = await magasin(l);
    const avant = store.load();
    expect(computePlan(avant, JOUR).totals.fixedCharges).not.toBe(0);
    const p = echeanceDe(avant, 'Taxe')!;
    expect(p.operations.map((o) => o.operationId)).toEqual([passee.id]);
    const r = keepTirelireProposal(avant, JOUR, p.key, { amount: euros(1300), tirelire: { name: ' Impôts locaux ' } }, () => `n${++n}`);
    if (!r.ok) throw new Error(r.message);
    expect(r.need).toMatchObject({ name: 'Taxe', kind: 'dueDate', amount: euros(1300), activeFrom: '2026-09-01', periodicity: f.periodicity, priority: 10 });
    expect(r.tirelire).toMatchObject({ name: 'Impôts locaux', rollover: [{ mode: 'unlimited' }] });
    // L'échéance de septembre 2025 reste une charge fixe : le flux se clôt, et un autre lui succède à la période en cours (#682).
    const suite = r.dueDateFlow!.flowId;
    expect(r.ecriture.plannedFlows).toEqual([
      { ...f, activeTo: '2026-08-31' },
      { ...f, id: suite, kind: 'dueDate', action: { state: 'lock', categoryId: 'Impôts', tirelireId: r.tirelire.id }, activeFrom: '2026-09-01' },
    ]);
    expect(auFormulaire(avant, 'Impôts locaux', euros(1300), 'echeance')).toEqual({ ...r.tirelire, id: 'formulaire' });
    writeEcriture(store, r.ecriture);
    const garde = store.load();
    expect({ ...sansCeQuiSEcrit(garde, r.tirelire.id, r.need.id, []), plannedFlows: [] }).toEqual({ ...sansCeQuiSEcrit(avant, '', '', []), plannedFlows: [] });
    // Le Plan dote le besoin de sa croisière dès la période en cours, et rien avant (D29, D50).
    expect(computePlan(garde, JOUR).lines.find((b) => b.needId === r.need.id)!.cruise).toBe(Math.round(euros(1300) / 12));
    expect(computePlan(garde, '2026-08-15').lines.filter((b) => b.needId === r.need.id && b.requested !== 0)).toEqual([]);
    store.upsert('operations', op('2026-09-20', 'PRLV TAXE', -euros(1200), { id: 'suivante' }));
    let apres = store.load();
    expect(echeanceDe(apres, 'Taxe')).toBeUndefined();
    expect(computePlan(apres, JOUR).fixedCharges).toEqual([]);
    const ecrit = apres.plannedFlows.find((x) => x.id === suite)!;
    expect(dueDateProvision(apres, ecrit, JOUR)).toMatchObject({ status: 'provided', tirelire: { id: r.tirelire.id } });
    expect(dueDatePaidBy(apres, apres.needs.find((b) => b.id === r.need.id)!, JOUR)?.id).toBe(suite);
    expect(apres.operations.find((o) => o.id === passee.id)).toEqual(avant.operations.find((o) => o.id === passee.id));
    writeEcriture(store, applyMatch(apres, proposeMatches(apres, '2026-09-01', '2026-09-30').find((m) => m.operationId === 'suivante')!));
    apres = store.load();
    expect(apres.subOperations.filter((s) => s.operationId === 'suivante')).toEqual([expect.objectContaining({ tirelireId: r.tirelire.id, categoryId: 'Impôts', share: { kind: 'variable' } })]);
    store.close();
  });

  it.each<AllocationLine['share']>([{ kind: 'fixed', amount: -euros(500) }, { kind: 'percent', pct: 40 }])(
    '[niveau 1] une échéance dont une part $kind est classée : elle garde sa catégorie, le reste va dans la tirelire sans qu’une catégorie soit devinée',
    (share) => {
      const l = projet();
      categorie(l, 'Impôts');
      flux(l, 'Taxe', { action: { allocation: [{ categoryId: 'Impôts', share }] } });
      const r = keepTirelireProposal(l, JOUR, 'echeance:Taxe', {}, () => `n${++n}`);
      if (!r.ok) throw new Error(r.message);
      const tirelireId = r.tirelire.id;
      const lignes = flowVentilation({ ...l, tirelires: [r.tirelire] }, r.ecriture.plannedFlows!.find((f) => f.id === r.dueDateFlow!.flowId)!, 'suivante');
      expect(lignes.map((s) => [s.share, s.categoryId, s.tirelireId])).toEqual([[share, 'Impôts', tirelireId], [{ kind: 'variable' }, undefined, tirelireId]]);
    },
  );

  it('[niveau 2] la tirelire du flux porte déjà le besoin : aucun ne s’ajoute, son montant ne se change pas ici ; dans une autre tirelire, le besoin s’ajoute', () => {
    const l = projet();
    tirelire(l, 'Impots', 'dueDate');
    tirelire(l, 'Autre');
    // Ancré après l'ouverture de la tirelire : elle payait déjà toutes ses occurrences, donc un seul flux (#682, point 10).
    const f = flux(l, 'Taxe', { action: { tirelireId: 'Impots' }, periodicity: { interval: 1, unit: 'year', anchorDate: '2025-11-15' } });
    l.needs[0]!.periodicity = { ...f.periodicity };
    const cle = echeanceDe(l, 'Taxe')!.key;
    const garder = (c: Parameters<typeof keepTirelireProposal>[3]) => keepTirelireProposal(l, JOUR, cle, c, () => 'neuf');
    expect(garder({})).toMatchObject({ ok: true, newNeed: false, need: { id: 'b-Impots' }, ecriture: { plannedFlows: [{ ...f, kind: 'dueDate' }] } });
    expect(garder({ amount: 1 })).toMatchObject({ ok: false });
    expect(garder({ tirelire: { existingId: 'Autre' } })).toMatchObject({ ok: true, newNeed: true, need: { tirelireId: 'Autre', name: 'Taxe' } });
    for (const c of [{ amount: 0 }, { amount: -5 }, { tirelire: { existingId: 'rien' } }, { tirelire: { name: '  ' } }]) expect(garder(c)).toMatchObject({ ok: false });
    expect(keepTirelireProposal(l, JOUR, 'budget:categorie:rien', {}, () => 'x')).toMatchObject({ ok: false });
  });
});

describe('#459 · 14 : une règle, un calcul', () => {
  it('[niveau 2] sur une à onze périodes, le montant proposé est la cible que le Bilan montre une fois le budget gardé, et rien avec une seule', () => {
    for (let mois = 1; mois <= 11; mois++) {
      const l = projet();
      categorie(l, 'Courses');
      chaqueMois(l, 'Courses', Array.from({ length: mois }, (_, i) => 101 + ((i * 37) % 90)));
      const p = budgetDe(l, 'Courses');
      if (mois === 1) {
        expect(p).toBeUndefined();
        l.categories[0]!.tirelireId = 'T';
        tirelire(l, 'T', 'recurring');
        expect(cible(l)).toBeUndefined();
        continue;
      }
      const r = keepTirelireProposal(l, JOUR, p!.key, {}, () => `neuf-${++n}`);
      if (!r.ok) throw new Error(r.message);
      const apres: Ledger = { ...l, tirelires: [r.tirelire], needs: [r.need], categories: r.ecriture.categories! };
      expect(cible(apres), `${mois} périodes`).toBe(p!.amount);
    }
    function cible(l: Ledger) {
      return readBudgetComparison(l, lastPeriods(l, JOUR, 12), 12, JOUR).lines.find((x) => x.review.categoryId === 'Courses')?.suggestion;
    }
  });
});

describe('#459 · 15 : sans attente', () => {
  it('[niveau 3] 5 000 opérations, 200 flux, 100 catégories : moins d’une seconde, les propositions de rapprochement déjà lues', () => {
    // Trois essais au plus, chacun sur un projet neuf : la durée est celle du calcul, pas de ce qui tourne à côté.
    let ms = Infinity;
    for (let essai = 0; essai < 3 && ms >= 1000; essai++) {
      const l = projet('2025-10-01');
      for (let c = 0; c < 100; c++) categorie(l, `C${c}`);
      for (let k = 0; k < 200; k++) flux(l, `F${k}`, { labelPattern: `PRLV FOURNISSEUR${k}.*CONTRAT`, periodicity: { interval: k % 2 ? 1 : 12, unit: 'month', anchorDate: '2025-10-05' } });
      for (let i = 0; i < 5000; i++) {
        const date = new Date(Date.UTC(2025, 9, 1 + (i % 340))).toISOString().slice(0, 10);
        const o = depense(l, date, i % 5 ? `C${i % 100}` : undefined, 1000 + (i % 700));
        if (i % 4 === 0) Object.assign(o, { label: `PRLV FOURNISSEUR${i % 220} CONTRAT ${i}`, normalizedLabel: normalizeLabel(`PRLV FOURNISSEUR${i % 220} CONTRAT ${i}`) });
        else Object.assign(o, { label: `CARTE MAGASIN${i % 900} VILLE${i}`, normalizedLabel: normalizeLabel(`CARTE MAGASIN${i % 900} VILLE${i}`) });
      }
      occurrenceProposals(l);
      const t0 = performance.now();
      const r = lire(l);
      ms = performance.now() - t0;
      expect(r.proposals.length).toBeGreaterThan(100);
    }
    expect(ms, `${Math.round(ms)} ms`).toBeLessThan(1000);
  });
});

describe('#459 · 18 : par la ligne de commande', () => {
  async function jouer(args: string[], cwd: string) {
    let sortie = '';
    let erreur = '';
    const code = await executer(args, { cwd, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
    return { code, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
  }
  async function fichier(): Promise<{ dossier: string; chemin: string; ledger: Ledger }> {
    const l = projet();
    categorie(l, 'Courses');
    chaqueMois(l, 'Courses', [300, 310, 320]);
    categorie(l, 'Sorties');
    chaqueMois(l, 'Sorties', [40, 50, 60]);
    depense(l, '2026-08-02', undefined, euros(12));
    tirelire(l, 'Impots');
    categorie(l, 'Cantine', { tirelireId: 'Impots' });
    chaqueMois(l, 'Cantine', [30, 30, 30]);
    flux(l, 'Taxe');
    const store = await magasin(l);
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-459-'));
    const chemin = join(dossier, 'f.sqlite');
    writeFileSync(chemin, store.export());
    const ledger = store.load();
    store.close();
    return { dossier, chemin, ledger };
  }
  const lignes = (l: Ledger) => Object.fromEntries(LEDGER_KEYS.map((k) => [k, l[k]]));

  it('[niveau 1] la lecture rend les valeurs du cœur, sans rien écrire ; un geste refusé sort en 1, sans rien écrire', async () => {
    const { dossier, chemin, ledger } = await fichier();
    const octets = readFileSync(chemin);
    const r = await jouer(['tirelires-proposees', 'f.sqlite', '--date', JOUR], dossier);
    const attendu = lire(ledger);
    expect(r.code).toBe(0);
    expect(attendu.proposals.map((p) => !!p.tirelire.existingId)).toContain(true);
    // La commande ajoute à chaque identifiant le nom qu'il désigne ; toutes les autres valeurs sont celles du cœur.
    expect(r.json().proposals).toMatchObject(
      JSON.parse(JSON.stringify(attendu.proposals.map((p) => ({ ...p, tirelire: p.tirelire.existingId ? { new: false, tirelireId: p.tirelire.existingId, name: p.tirelire.name } : { new: true, name: p.tirelire.name } })))),
    );
    expect(r.json()).toMatchObject({ toClassify: { count: 1, total: euros(12) }, seriesToKeep: 0, tooRecent: [], history: { completePeriods: 11 } });
    const cle = attendu.proposals[0]!.key;
    for (const args of [['--cle', 'rien'], ['--cle', cle, '--montant', '0'], ['--cle', cle, '--montant', '-5'], ['--cle', cle, '--montant', 'abc'], ['--cle', cle, '--tirelire', 'Inconnue'], ['--cle', cle, '--nouvelle-tirelire', ' ']]) {
      const refus = await jouer(['garder-tirelire-proposee', 'f.sqlite', '--date', JOUR, ...args], dossier);
      expect(refus.code, args.join(' ')).toBe(1);
      expect(refus.erreur).toContain('Rien n’a été écrit');
    }
    expect(readFileSync(chemin).equals(octets)).toBe(true);
  });

  it('[niveau 1] le même geste, les mêmes lignes : un budget, puis une échéance, tels quels ou modifiés, par la fonction de l’écran et par la commande', async () => {
    const { dossier, chemin } = await fichier();
    for (const [cle, choix, args] of [
      ['budget:categorie:Sorties', { amount: euros(55), tirelire: { name: 'Loisirs' } }, ['--montant', String(euros(55)), '--nouvelle-tirelire', 'Loisirs']],
      ['budget:categorie:Courses', {}, []],
      ['echeance:Taxe', { amount: euros(1100), tirelire: { existingId: 'Impots' } }, ['--montant', String(euros(1100)), '--tirelire', 'Impots']],
    ] as const) {
      const ecran = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(chemin)) });
      const base = ['garder-tirelire-proposee', 'f.sqlite', '--date', JOUR, '--cle', cle, ...args];
      const propose = (await jouer(base, dossier)).json();
      expect(propose.written).toBe(false);
      const ecrit = await jouer([...base, '--valider', propose.proposal], dossier);
      expect(ecrit.json().written).toBe(true);
      const at = Number(/^\d+/.exec(String(propose.proposal))?.[0]);
      const ids = generateurIds(at, propose.instance);
      const r = withIdSource(ids, () => keepTirelireProposal(ecran.load(), JOUR, cle, choix, ids));
      if (!r.ok) throw new Error(r.message);
      writeEcriture(ecran, r.ecriture);
      const commande = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(chemin)) });
      expect(lignes(commande.load())).toEqual(lignes(ecran.load()));
      ecran.close();
      commande.close();
    }
  });
});
