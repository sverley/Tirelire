/**
 * Tests du codeur de #459 : les tirelires proposées, lues et gardées au cœur et par la ligne de commande,
 * sur des données inventées (D84). Chaque titre dit le point du « Fait quand » qu'il vérifie. L'écran est
 * dans `apps/web/test/tirelires-proposees-ecran.test.ts`.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS,
  LedgerStore,
  applyMatch,
  calibrate,
  computePlan,
  dueDatePaidBy,
  dueDateProvision,
  emptyLedger,
  euros,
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
  type BudgetProposal,
  type Category,
  type DueDateProposal,
  type Ledger,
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
  l.tirelires.push({ id, name: id, placement: [], openingBalances: [], openingDate: '2025-01-01', rollover: { mode: 'unlimited' } });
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
async function magasin(l: Ledger): Promise<LedgerStore> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'codeur-459' });
  for (const k of LEDGER_KEYS) for (const r of l[k]) store.upsert(k, r as never);
  store.setSetting('periodStartDay', 1);
  return store;
}

describe('#459 · 4 : un budget, ce qu’il lit', () => {
  it('[niveau 4] la moyenne des six dernières périodes, des trois dernières de trois à cinq, des deux s’il n’y en a que deux, plus 5 %, à la dizaine', () => {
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

  it('[niveau 4] hors ponctuelles, virements, périodes partielles ; une moyenne nulle ou négative ne propose rien ; les opérations de la plus récente à la plus ancienne', () => {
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

  it('[niveau 4] ce qu’un flux porte n’y compte pas : rapproché, reconnu par son motif hors montant et dates, ou retenu « à confirmer » ; un flux supprimé ne porte rien', () => {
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
  it('[niveau 4] les catégories d’une même tirelire par défaut font une proposition, sur leur somme ; déjà portées par un besoin récurrent, elles n’en font pas', () => {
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
  it('[niveau 4] les charges fixes et les échéances sans provision, d’au moins deux mois ; ni un mensuel, ni une échéance provisionnée, ni un flux clos, à plusieurs tirelires, ou un revenu', () => {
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
    expect(echeanceDe(l, 'Rattachee')).toMatchObject({ existingNeed: { needId: 'b-Impots' }, cruise: euros(10) });
  });

  it('[niveau 4] les séries annuelles non gardées ne sont pas proposées, mais comptées', () => {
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

describe('#459 · 8, 11 : l’ordre, ce qui n’est pas classé', () => {
  it('[niveau 4] du plus lourd au plus léger par période, puis par nom ; le même projet rend la même liste, sans rien changer', () => {
    const l = projet();
    for (const [c, m] of [['Zoo', 100], ['Bus', 100], ['Gros', 300]] as const) categorie(l, c), chaqueMois(l, c, [m, m]);
    flux(l, 'Taxe', { amount: -euros(2400) });
    const avant = JSON.stringify(l);
    const r = lire(l);
    expect(r.proposals.map((p) => p.tirelire.name)).toEqual(['Gros', 'Taxe', 'Bus', 'Zoo']);
    expect(lire(l)).toEqual(r);
    expect(JSON.stringify(l)).toBe(avant);
  });

  it('[niveau 4] les dépenses à classer des six dernières périodes complètes, hors ce qu’un flux porte ; la profondeur', () => {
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
  it('[niveau 4] un budget : la tirelire, le besoin, les catégories, rien d’autre ; il ne revient pas ; le Bilan suggère le même montant ; les périodes passées sont inchangées', async () => {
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
    expect(computePlan(apres, '2026-08-15').totals).toEqual(planAvant.totals);
    store.close();
  });

  it('[niveau 4] une échéance : le flux garde sa sélection et sa catégorie, sort des charges fixes, se relie à la tirelire dans les deux sens, et son occurrence suivante va toute dans la tirelire', async () => {
    const l = projet();
    categorie(l, 'Impôts');
    const f = flux(l, 'Taxe', { labelPattern: 'TAXE', periodicity: { interval: 1, unit: 'year', anchorDate: '2025-09-20' }, action: { state: 'lock', allocation: [{ categoryId: 'Impôts', share: { kind: 'fixed', amount: -euros(500) } }] } });
    const passee = depense(l, '2025-09-20', 'Impôts', euros(1200), { plannedFlowId: f.id, plannedDate: '2025-09-20' });
    const store = await magasin(l);
    const avant = store.load();
    expect(computePlan(avant, JOUR).totals.fixedCharges).not.toBe(0);
    const p = echeanceDe(avant, 'Taxe')!;
    expect(p.operations.map((o) => o.operationId)).toEqual([passee.id]);
    const r = keepTirelireProposal(avant, JOUR, p.key, { amount: euros(1300), tirelire: { name: ' Impôts locaux ' } }, () => `n${++n}`);
    if (!r.ok) throw new Error(r.message);
    expect(r.need).toMatchObject({ name: 'Taxe', kind: 'dueDate', amount: euros(1300), activeFrom: '2026-09-01', periodicity: f.periodicity, priority: 10 });
    expect(r.tirelire).toMatchObject({ name: 'Impôts locaux', rollover: { mode: 'unlimited' } });
    expect(r.ecriture.plannedFlows).toEqual([{ ...f, kind: 'dueDate', action: { state: 'lock', categoryId: 'Impôts', tirelireId: r.tirelire.id } }]);
    writeEcriture(store, r.ecriture);
    store.upsert('operations', op('2026-09-20', 'PRLV TAXE', -euros(1200), { id: 'suivante' }));
    let apres = store.load();
    expect(echeanceDe(apres, 'Taxe')).toBeUndefined();
    expect(computePlan(apres, JOUR).fixedCharges).toEqual([]);
    const ecrit = apres.plannedFlows.find((x) => x.id === f.id)!;
    expect(dueDateProvision(apres, ecrit, JOUR)).toMatchObject({ status: 'provided', tirelire: { id: r.tirelire.id } });
    expect(dueDatePaidBy(apres, apres.needs.find((b) => b.id === r.need.id)!, JOUR)?.id).toBe(f.id);
    expect(apres.operations.find((o) => o.id === passee.id)).toEqual(avant.operations.find((o) => o.id === passee.id));
    writeEcriture(store, applyMatch(apres, proposeMatches(apres, '2026-09-01', '2026-09-30').find((m) => m.operationId === 'suivante')!));
    apres = store.load();
    expect(apres.subOperations.filter((s) => s.operationId === 'suivante')).toEqual([expect.objectContaining({ tirelireId: r.tirelire.id, categoryId: 'Impôts', share: { kind: 'variable' } })]);
    store.close();
  });

  it('[niveau 4] la tirelire du flux porte déjà le besoin : aucun ne s’ajoute, son montant ne se change pas ici ; dans une autre tirelire, le besoin s’ajoute', () => {
    const l = projet();
    tirelire(l, 'Impots', 'dueDate');
    tirelire(l, 'Autre');
    const f = flux(l, 'Taxe', { action: { tirelireId: 'Impots' } });
    const cle = echeanceDe(l, 'Taxe')!.key;
    const garder = (c: Parameters<typeof keepTirelireProposal>[3]) => keepTirelireProposal(l, JOUR, cle, c, () => 'neuf');
    expect(garder({})).toMatchObject({ ok: true, newNeed: false, need: { id: 'b-Impots' }, ecriture: { plannedFlows: [{ ...f, kind: 'dueDate' }] } });
    expect(garder({ amount: 1 })).toMatchObject({ ok: false });
    expect(garder({ tirelire: { existingId: 'Autre' } })).toMatchObject({ ok: true, newNeed: true, need: { tirelireId: 'Autre', name: 'Taxe' } });
    for (const c of [{ amount: 0 }, { amount: -5 }, { tirelire: { existingId: 'rien' } }, { tirelire: { name: '  ' } }]) expect(garder(c)).toMatchObject({ ok: false });
    expect(keepTirelireProposal(l, JOUR, 'budget:categorie:rien', {}, () => 'x')).toMatchObject({ ok: false });
  });
});

describe('#459 · 15 : sans attente', () => {
  it('[niveau 4] 5 000 opérations, 200 flux, 100 catégories : moins d’une seconde, les propositions de rapprochement déjà lues', () => {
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
    const ms = performance.now() - t0;
    expect(r.proposals.length).toBeGreaterThan(100);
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
    depense(l, '2026-08-02', undefined, euros(12));
    tirelire(l, 'Impots');
    flux(l, 'Taxe');
    const store = await magasin(l);
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-459-'));
    const chemin = join(dossier, 'f.sqlite');
    writeFileSync(chemin, store.export());
    const ledger = store.load();
    store.close();
    return { dossier, chemin, ledger };
  }
  const lignes = (l: Ledger) => Object.fromEntries((['tirelires', 'needs', 'categories', 'plannedFlows', 'operations', 'subOperations'] as const).map((k) => [k, l[k]]));

  it('[niveau 4] la lecture rend les valeurs du cœur, sans rien écrire ; un geste refusé sort en 1, sans rien écrire', async () => {
    const { dossier, chemin, ledger } = await fichier();
    const octets = readFileSync(chemin);
    const r = await jouer(['tirelires-proposees', 'f.sqlite', '--date', JOUR], dossier);
    const attendu = lire(ledger);
    expect(r.code).toBe(0);
    expect(r.json().proposals.map((p: any) => [p.key, p.kind, p.tirelire.new, p.amount, p.operations.map((o: any) => o.operationId)])).toEqual(
      attendu.proposals.map((p) => [p.key, p.kind, !p.tirelire.existingId, p.amount, p.operations.map((o) => o.operationId)]),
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

  it('[niveau 4] le même geste, les mêmes lignes : un budget, puis une échéance dans une autre tirelire, par la fonction de l’écran et par la commande', async () => {
    const { dossier, chemin } = await fichier();
    for (const [cle, choix, args] of [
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
