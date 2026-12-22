/**
 * Harnais d'audit de #585 — ce qu'un flux ventile sur une tirelire ne compte qu'une fois. Composé des
 * tests du codeur, complétés (« ajouté par l'auditeur »). Chaque titre dit le point du « Fait quand »
 * qu'il tranche. Montants et noms inventés (D84, D89).
 *
 * Niveaux (D83), par le besoin couvert :
 * - 1 · une promesse tombe : la ligne de commande rend les mêmes montants (I12, point 8) ;
 * - 2 · un cas est faux : la règle de D96 sur le plan, le résumé et les soldes (points 1 à 5, 7, 9, 10).
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import {
  LedgerStore,
  accountBalance,
  computeForecast,
  computePlan,
  cushionProposal,
  dueDateShortfalls,
  ecrireBudgetJson,
  emptyLedger,
  euros,
  exampleLedger,
  periodsAround,
  periodReadingDate,
  planDuResume,
  type Ledger,
  type Need,
  type PlannedFlow,
  type Tirelire,
} from '../src/index.js';

const SQL = await initSqlJs();
const CC = 'acc-principal';
const flux = (id: string, name: string, kind: 'income' | 'fixedCharge', amount: number, anchorDate: string, x: Partial<PlannedFlow> = {}): PlannedFlow => ({
  id, name, kind, amount: euros(amount), accountId: CC, periodicity: { interval: 1, unit: 'month', anchorDate }, dateWindowDays: 5, ...x,
});
const SALAIRE = flux('salaire', 'Salaire', 'income', 3000, '2026-01-02');
const prime = (x: Partial<PlannedFlow> = {}) =>
  flux('prime', 'Prime', 'income', 2400, '2026-06-15', { periodicity: { interval: 1, unit: 'year', anchorDate: '2026-06-15' }, action: { tirelireId: 'prime' }, ...x });
const tirelire = (id: string, name: string, openingDate = '2026-01-01'): Tirelire => ({ id, name, placement: [], openingBalances: [], openingDate });
const versement = (montant: number, id = 'prime'): Need => ({ id: `v-${id}`, tirelireId: id, kind: 'payout', amount: euros(montant), periodicity: { interval: 1, unit: 'year', anchorDate: '2026-06-15' }, priority: 0 });
const credit: Need = { id: 'n-credit', tirelireId: 'credit', kind: 'recurring', amount: euros(800), priority: 1 };

function projet(flows: PlannedFlow[], tirelires: Tirelire[] = [], needs: Need[] = []): Ledger {
  const l = emptyLedger({ periodStartDay: 1, principalCushion: 0 });
  l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: 0, openingDate: '2026-01-01' });
  l.plannedFlows.push(...flows);
  l.tirelires.push(...tirelires);
  l.needs.push(...needs);
  return l;
}
const MOIS = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}-01`);
const annee = (l: Ledger) => MOIS.map((m) => computePlan(l, m, '2026-01-01'));
const codes = (p: ReturnType<typeof computePlan>) => p.warnings.map((w) => w.code);

describe('[niveau 2] #585 · 1. un revenu mis en réserve ne compte qu’une fois', () => {
  for (const [titre, action, categories] of [
    ['action sur la tirelire', { tirelireId: 'prime' }, []],
    ['action sur une catégorie dont la tirelire est celle par défaut', { categoryId: 'cat' }, [{ id: 'cat', name: 'Primes', nature: 'income' as const, tirelireId: 'prime' }]],
  ] as const) {
    it(titre, () => {
      const l = projet([SALAIRE, prime({ action })], [tirelire('prime', 'Prime')], [versement(2400)]);
      l.categories.push(...categories);
      const plans = annee(l);
      for (const p of plans) {
        expect(p.totals.incomes).toBe(euros(3000));
        expect(p.totals.margin).toBe(euros(3200));
      }
      expect(plans.reduce((s, p) => s + p.totals.margin, 0)).toBe(euros(38400));
      expect(plans[5]!.incomes.find((f) => f.flowId === 'prime')).toMatchObject({ amount: 0, reserve: [{ tirelireId: 'prime', tirelireName: 'Prime', amount: euros(2400) }] });
      expect(plans[5]!.incomes.find((f) => f.flowId === 'salaire')).not.toHaveProperty('reserve');
    });
  }
});

describe('[niveau 2] #585 · 2. une charge payée par une tirelire', () => {
  it('charges fixes à zéro, marge de 2 200 €', () => {
    const l = projet([SALAIRE, flux('c', 'Crédit', 'fixedCharge', -800, '2026-01-05', { action: { tirelireId: 'credit' } })], [tirelire('credit', 'Crédit')], [credit]);
    for (const p of annee(l)) {
      expect(Object.is(p.totals.fixedCharges, 0) || Object.is(p.totals.fixedCharges, -0)).toBe(true);
      expect(p.totals.margin).toBe(euros(2200));
      expect(p.fixedCharges[0]).toMatchObject({ amount: 0, reserve: [{ tirelireName: 'Crédit', amount: euros(-800) }] });
    }
  });
});

describe('[niveau 2] #585 · 3. ventilation en partie, occurrence par occurrence', () => {
  it('prime ventilée à 1 500 €', () => {
    const l = projet([SALAIRE, prime({ action: { allocation: [{ tirelireId: 'prime', share: { kind: 'fixed', amount: euros(1500) } }] } })], [tirelire('prime', 'Prime')], [versement(1500)]);
    const plans = annee(l);
    plans.forEach((p, i) => {
      expect(p.totals.incomes).toBe(euros(i === 5 ? 3900 : 3000));
      expect(p.totals.margin).toBe(euros(i === 5 ? 4025 : 3125));
    });
    expect(plans.reduce((s, p) => s + p.totals.margin, 0)).toBe(euros(38400));
    expect(plans[5]!.incomes.find((f) => f.flowId === 'prime')!.amount).toBe(euros(900));
  });
  it('une charge qui prend 500 € compte 300 € ; un flux hebdomadaire se calcule à chaque occurrence', () => {
    const charge = flux('c', 'Crédit', 'fixedCharge', -800, '2026-01-05', { action: { allocation: [{ tirelireId: 'credit', share: { kind: 'fixed', amount: euros(-500) } }] } });
    expect(computePlan(projet([SALAIRE, charge], [tirelire('credit', 'Crédit')]), '2026-02-01', '2026-01-01').totals.fixedCharges).toBe(euros(300));
    // Cinq lundis en mars 2026 ; la tirelire ouvre le 16 : les deux premiers sont directs.
    const hebdo = flux('h', 'Cantine', 'fixedCharge', -50, '2026-03-02', { periodicity: { interval: 1, unit: 'week', anchorDate: '2026-03-02' }, action: { tirelireId: 'credit' } });
    const p = computePlan(projet([hebdo], [tirelire('credit', 'Crédit', '2026-03-16')]), '2026-03-01', '2026-03-01');
    expect(p.fixedCharges[0]).toMatchObject({ amount: euros(-100), reserve: [{ amount: euros(-150) }] });
  });
  it('plusieurs tirelires, part en pourcentage et reste variable ; une tirelire retirée reste directe', () => {
    const action = { allocation: [{ tirelireId: 'a', share: { kind: 'percent' as const, pct: 25 } }, { tirelireId: 'b', share: { kind: 'variable' as const } }] };
    const l = projet([prime({ action })], [tirelire('a', 'A'), tirelire('b', 'B')]);
    expect(computePlan(l, '2026-06-01', '2026-01-01').incomes[0]).toMatchObject({ amount: 0, reserve: [{ tirelireName: 'A', amount: euros(600) }, { tirelireName: 'B', amount: euros(1800) }] });
    l.tirelires[1]!.deletedAt = '2026-01-01T00:00:00.000Z';
    expect(computePlan(l, '2026-06-01', '2026-01-01').incomes[0]).toMatchObject({ amount: euros(1800), reserve: [{ tirelireName: 'A', amount: euros(600) }] });
  });
});

describe('[niveau 2] #585 · 4 et 5. sans versement ; un revenu en réserve reste prévu', () => {
  const projetEnObjectif = () =>
    projet([SALAIRE, prime({ action: { tirelireId: 'projet' } })], [tirelire('projet', 'Projet')], [{ id: 'o', tirelireId: 'projet', kind: 'goal', monthlyAmount: euros(100), priority: 1 }]);
  it('la prime n’entre dans les revenus d’aucun mois ; marge de 2 900 € chaque mois', () => {
    for (const p of annee(projetEnObjectif())) {
      expect(p.totals.incomes).toBe(euros(3000));
      expect(p.totals.margin).toBe(euros(2900));
    }
  });
  it('seul revenu en réserve : ni « aucun revenu prévu », et la proposition sous le coussin se calcule', () => {
    const l = projetEnObjectif();
    l.plannedFlows.splice(0, 1);
    l.settings.principalCushion = euros(50);
    const juin = computePlan(l, '2026-06-01', '2026-01-01');
    expect(codes(juin)).not.toContain('noIncome');
    expect(cushionProposal(juin)).toMatchObject({ margin: euros(-100), gap: euros(150) });
    const juillet = computePlan(l, '2026-07-01', '2026-01-01');
    expect(codes(juillet)).toContain('noIncome');
    expect(cushionProposal(juillet)).toBeUndefined();
  });
});

describe('[niveau 2] #585 · 7. le résumé de l’assistant', () => {
  it('les totaux en réserve, en positif, seulement quand il y en a', () => {
    const l = projet([SALAIRE, prime(), flux('c', 'Crédit', 'fixedCharge', -800, '2026-06-05', { action: { tirelireId: 'credit' } })], [tirelire('prime', 'Prime'), tirelire('credit', 'Crédit')]);
    const r = planDuResume(l, '2026-06-01');
    expect(r.revenusEnReserve).toEqual({ total: euros(2400), tirelires: [{ tirelireId: 'prime', tirelireName: 'Prime', amount: euros(2400) }] });
    expect(r.chargesPayeesParTirelires).toEqual({ total: euros(800), tirelires: [{ tirelireId: 'credit', tirelireName: 'Crédit', amount: euros(800) }] });
    const sans = planDuResume(projet([SALAIRE]), '2026-06-01');
    expect(sans).not.toHaveProperty('revenusEnReserve');
    expect(sans).not.toHaveProperty('chargesPayeesParTirelires');
  });
});

describe('[niveau 2] #585 · 9 et 10. les soldes et le reste ne changent pas', () => {
  it('la prime arrive en entier sur le compte et dans sa tirelire ; les dotations ne changent pas', () => {
    const l = projet([SALAIRE, prime()], [tirelire('prime', 'Prime')], [versement(2400)]);
    const f = computeForecast(l, computePlan(l, '2026-06-01', '2026-01-01').period, '2026-01-01');
    expect(f.accounts[0]!.end).toBe(euros(20400));
    // La prime entre en entier ; six versements de 200 € en sortent (D48).
    expect(f.tirelires[0]!.movements.map((m) => m.amount)).toContain(euros(2400));
    expect(f.tirelires[0]!.end).toBe(euros(1200));
    expect(computePlan(l, '2026-06-01', '2026-01-01').totals.requested).toBe(euros(-200));
    expect(accountBalance(l.accounts[0]!, l, '2026-01-01')).toBe(0);
    expect(dueDateShortfalls(l, '2026-01-01')).toEqual([]);
  });
});

describe('[niveau 2] #585 · 9 et 10, ajouté par l’auditeur', () => {
  it('9 · une charge qu’une tirelire ne peut pas payer s’annonce par son solde prévu négatif', () => {
    const l = projet([flux('c', 'Crédit', 'fixedCharge', -800, '2026-01-05', { action: { tirelireId: 'credit' } })], [tirelire('credit', 'Crédit')]);
    const f = computeForecast(l, computePlan(l, '2026-02-01', '2026-01-01').period, '2026-01-01');
    expect(f.tirelires[0]!.end).toBe(euros(-1600));
  });
  it('un flux dont le compte est retiré n’a pas d’opération prévue : il est entièrement direct', () => {
    const l = projet([SALAIRE, prime({ accountId: 'ancien' })], [tirelire('prime', 'Prime')]);
    l.accounts.push({ id: 'ancien', name: 'Ancien compte', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01', deletedAt: '2026-01-01T00:00:00.000Z' });
    const ligne = computePlan(l, '2026-06-01', '2026-01-01').incomes.find((f) => f.flowId === 'prime')!;
    expect(ligne.amount).toBe(euros(2400));
    expect(ligne).not.toHaveProperty('reserve');
  });
  it('10 · l’exemple embarqué : aucune part en réserve, chaque ligne vaut son flux, les totaux leurs lignes', () => {
    const l = exampleLedger();
    let lignes = 0;
    for (const periode of periodsAround(l, '2026-09-06', 0, 12)) {
      const plan = computePlan(l, periodReadingDate(periode, '2026-09-06'), '2026-09-06');
      for (const x of [...plan.incomes, ...plan.fixedCharges]) {
        lignes++;
        expect(x).not.toHaveProperty('reserve');
        expect(x.amount).toBe(l.plannedFlows.find((f) => f.id === x.flowId)!.amount * x.dates.length);
      }
      expect(plan.totals.incomes).toBe(plan.incomes.reduce((s, x) => s + x.amount, 0));
      expect(plan.totals.fixedCharges + 0).toBe(-plan.fixedCharges.reduce((s, x) => s + x.amount, 0) + 0);
    }
    expect(lignes).toBeGreaterThan(0);
  });
});

describe('[niveau 1] #585 · 8. la ligne de commande rend les mêmes montants', () => {
  it('plan et appliquer-budget', async () => {
    const l = projet([SALAIRE, prime(), flux('c', 'Crédit', 'fixedCharge', -800, '2026-01-05', { action: { tirelireId: 'credit' } })], [tirelire('prime', 'Prime'), tirelire('credit', 'Crédit')], [versement(2400), credit]);
    const s = await LedgerStore.create({ sqlJs: SQL });
    for (const table of ['accounts', 'tirelires', 'needs', 'plannedFlows'] as const) for (const x of l[table]) s.upsert(table, x);
    const cwd = mkdtempSync(join(tmpdir(), 'tirelire-585-'));
    writeFileSync(join(cwd, 'budget.sqlite'), s.export());
    writeFileSync(join(cwd, 'budget.json'), JSON.stringify(ecrireBudgetJson(s.load())));
    s.close();
    const lance = async (...args: string[]) => {
      let sortie = '';
      let erreur = '';
      const code = await executer(args, { cwd, sortie: (t) => void (sortie += t), erreur: (t) => void (erreur += t) });
      expect(erreur).toBe('');
      expect(code).toBe(0);
      return JSON.parse(sortie);
    };
    const { plan } = await lance('plan', 'budget.sqlite', '--date', '2026-06-01');
    expect(plan.incomes.find((f: { flowId: string }) => f.flowId === 'prime')).toMatchObject({ amount: 0, reserve: [{ tirelireName: 'Prime', amount: 240000 }] });
    expect(plan.fixedCharges[0]).toMatchObject({ amount: 0, reserve: [{ tirelireName: 'Crédit', amount: -80000 }] });
    const { summary } = await lance('appliquer-budget', 'budget.sqlite', '--budget', 'budget.json', '--date', '2026-06-01');
    expect(summary.plan).toMatchObject({ incomes: 300000, reservedIncomes: { total: 240000 }, fixedChargesPaidByTirelires: { total: 80000 } });
  });
});
