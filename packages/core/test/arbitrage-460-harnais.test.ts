/**
 * Harnais d'audit de #460 : l'arbitrage — les tirelires proposées face aux revenus déclarés —, au cœur et par
 * la ligne de commande, sur des données inventées (D84). Chaque titre dit le point du « Fait quand » qu'il tranche.
 *
 * Composé par l'auditeur des tests du codeur, retenus et complétés. De niveau 1 : le même calcul que le Plan
 * (principe 13), aucun revenu tiré des crédits observés (principe 1.3), lire n'écrit rien (I10), la ligne de
 * commande rend ce que l'écran montre (I12). L'écran est dans `apps/web/test/arbitrage-460-ecran-harnais.test.ts`.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS, LedgerStore, acceptAdjustment, emptyLedger, euros, hasBudget, keepTirelireProposal, normalizeLabel, occurrenceProposals, readArbitration, readBudgetAhead, readDetectedSeries, readTirelireProposals, writeEcriture,
  type ArbitrationReading, type Ledger, type Operation, type PlannedFlow,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const CC = 'acc-principal';
const JOUR = '2026-09-15';
let n = 0;

function op(l: Ledger, date: string, label: string, amount: number, extra: Partial<Operation> = {}): Operation {
  const o: Operation = { id: `op${String(++n).padStart(5, '0')}`, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated', ...extra };
  l.operations.push(o);
  return o;
}
function flux(l: Ledger, id: string, amount: number, extra: Partial<PlannedFlow> = {}): PlannedFlow {
  const f: PlannedFlow = { id, name: id, kind: amount > 0 ? 'income' : 'fixedCharge', amount: euros(amount), accountId: CC, periodicity: { interval: 1, unit: 'month', anchorDate: '2025-01-05' }, dateWindowDays: 5, ...extra };
  l.plannedFlows.push(f);
  return f;
}
const annuel = (anchorDate: string): Partial<PlannedFlow> => ({ periodicity: { interval: 1, unit: 'year', anchorDate } });
function depenses(l: Ledger, categorie: string, montant: number): void {
  l.categories.push({ id: categorie, name: categorie, nature: 'expense' });
  for (let k = 0; k < 6; k++) {
    const o = op(l, `2026-0${3 + k}-10`, `CARTE ${categorie} ${k}`, -euros(montant));
    l.subOperations.push({ id: `${o.id}-s`, operationId: o.id, categoryId: categorie, share: { kind: 'variable' } });
  }
}
function tirelire(l: Ledger, id: string, besoin: Partial<Ledger['needs'][number]> & { kind: Ledger['needs'][number]['kind'] }): void {
  l.tirelires.push({ id, name: id, placement: [], openingBalances: [], openingDate: '2025-01-01', rollover: [{ mode: 'unlimited' }] });
  l.needs.push({ id: `b-${id}`, tirelireId: id, amount: euros(100), periodicity: { interval: 1, unit: 'month', anchorDate: '2025-01-01' }, priority: 20, ...besoin });
}
function vide(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: CC, name: 'Compte', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' });
  op(l, '2025-06-01', 'SOLDE ANCIEN', -euros(1));
  return l;
}
/** Un budget enregistré, un versement de saison, deux budgets et trois échéances proposés ; `salaire` en euros par mois. */
function projet(salaire: number): Ledger {
  const l = vide();
  if (salaire) flux(l, 'Salaire', salaire);
  flux(l, 'Loyer', -700);
  tirelire(l, 'Loisirs', { kind: 'recurring' });
  tirelire(l, 'Saison', { kind: 'payout', amount: euros(50) });
  // La tirelire porte déjà le besoin de ce flux : aucun ne s'ajoute.
  tirelire(l, 'Auto', { kind: 'dueDate', amount: euros(600), periodicity: { interval: 1, unit: 'year', anchorDate: '2025-11-20' }, priority: 10 });
  flux(l, 'Assurance auto', -600, { ...annuel('2025-11-20'), action: { tirelireId: 'Auto' } });
  // Un objectif déjà atteint et un compte à découvert : aucun solde ne change ce que le budget demande (D29).
  tirelire(l, 'Projet', { kind: 'goal', amount: euros(60), monthlyAmount: euros(30), priority: 30 } as never);
  op(l, '2026-08-20', 'ACHAT', -euros(9000));
  depenses(l, 'Courses', 400);
  depenses(l, 'Sorties', 90);
  // Un flux qui suit une catégorie proposée, et dont l'occurrence de la période en cours est déjà reprise.
  flux(l, 'Taxe', -1200, { ...annuel('2025-09-08'), action: { categoryId: 'Courses' } });
  op(l, '2026-09-08', 'PRLV TAXE', -euros(1200), { plannedFlowId: 'Taxe', plannedDate: '2026-09-08' });
  flux(l, 'Assurance maison', -240, annuel('2025-12-10'));
  return l;
}
const lire = (l: Ledger, count = 12, sans: string[] = []) => readArbitration(l, JOUR, readTirelireProposals(l, JOUR).proposals.filter((p) => !sans.includes(p.key)), count);
async function magasin(l: Ledger): Promise<LedgerStore> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'codeur-460' });
  for (const k of LEDGER_KEYS) for (const r of l[k]) store.upsert(k, r as never);
  store.setSetting('periodStartDay', 1);
  return store;
}
/** Chaque proposition gardée telle qu'elle se lit, par « Garder », dans cet ordre. */
async function toutGarder(l: Ledger, cles: string[]): Promise<Ledger> {
  const store = await magasin(l);
  let i = 0;
  for (const cle of cles) {
    const r = keepTirelireProposal(store.load(), JOUR, cle, {}, () => `neuf-${++i}`);
    if (!r.ok) throw new Error(`${cle} : ${r.message}`);
    writeEcriture(store, r.ecriture);
  }
  const out = store.load();
  store.close();
  return out;
}
const sansIds = (periods: Array<{ period: unknown; asOf: string; totals: unknown; uncovered: Array<{ name: string; tirelireName: string; kind?: unknown; requested: number; funded: number; uncovered: number }> }>) =>
  periods.map((p) => ({ period: p.period, asOf: p.asOf, totals: p.totals, uncovered: p.uncovered.map((u) => [u.name, u.tirelireName, u.kind, u.requested, u.funded, u.uncovered]) }));

describe('#460 · l’arbitrage, au cœur', () => {
  it('[niveau 1] 2 · les périodes sont, au centime et dans le même ordre, celles du budget une fois tout gardé, dans un ordre ou dans l’autre', async () => {
    for (const salaire of [0, 1100, 1500, 4000]) {
      const l = projet(salaire);
      const cles = readTirelireProposals(l, JOUR).proposals.map((p) => p.key);
      expect(cles).toHaveLength(5);
      const a = lire(l)!;
      expect(a.periods).toHaveLength(12);
      for (const ordre of [cles, [...cles].reverse()]) {
        const garde = await toutGarder(l, ordre);
        expect(readTirelireProposals(garde, JOUR).proposals).toEqual([]);
        expect(sansIds(a.periods)).toEqual(sansIds(readBudgetAhead(garde, JOUR, 12)!.periods));
      }
    }
  });

  it('[niveau 1] 2 · un lissage décidé, qu’aucun besoin ne porte, se lit comme au Plan', async () => {
    const l = projet(1100);
    l.tirelires.push({ id: 'Voiture', name: 'Voiture', placement: [], openingBalances: [], openingDate: '2025-01-01', rollover: [{ mode: 'unlimited' }] });
    const o = op(l, '2026-08-10', 'GARAGE', -euros(700));
    l.subOperations.push({ id: `${o.id}-s`, operationId: o.id, tirelireId: 'Voiture', share: { kind: 'variable' } });
    const w = acceptAdjustment(l, JOUR, { kind: 'deficitCatchUp', tirelireId: 'Voiture' });
    l.operations.push(...w.patch.operations);
    l.subOperations.push(...w.patch.subOperations);
    l.adjustmentAnswers.push(w.answer);
    const a = lire(l)!;
    expect(a.periods.flatMap((p) => p.uncovered).some((u) => u.name === 'Voiture' && !u.kind)).toBe(true);
    const garde = await toutGarder(l, readTirelireProposals(l, JOUR).proposals.map((p) => p.key));
    expect(sansIds(a.periods)).toEqual(sansIds(readBudgetAhead(garde, JOUR, 12)!.periods));
  });

  it('[niveau 2] 2 · une charge fixe proposée en échéance sort des charges fixes, et sa provision entre au demandé', () => {
    const l = vide();
    flux(l, 'Salaire', 3000);
    flux(l, 'Assurance', -240, annuel('2025-11-10'));
    const a = lire(l, 4)!;
    expect(a.periods.map((p) => p.totals.fixedCharges + 0)).toEqual([0, 0, 0, 0]);
    expect(a.periods.map((p) => p.totals.requested)).toEqual([2000, 2000, 2000, 2000]);
  });

  it('[niveau 2] 2 · seul un besoin que la proposition ajoute est marqué ; aucun identifiant provisoire ne sort', () => {
    const l = projet(700);
    const a = lire(l)!;
    const u = a.periods[0]!.uncovered;
    expect(u.find((x) => x.name === 'Auto')).toMatchObject({ needId: 'b-Auto', tirelireId: 'Auto' });
    expect(u.find((x) => x.name === 'Auto')!.proposalKey).toBeUndefined();
    expect(u.find((x) => x.name === 'Courses')).toMatchObject({ proposalKey: 'budget:categorie:Courses' });
    expect(JSON.stringify(a)).not.toContain('proposee:');
  });

  it('[niveau 1] 3, 4 · sans revenu : elle le dit, les périodes se lisent ; un versement de saison est un revenu ; une série de crédit s’annonce sans compter, une série arrêtée ne s’annonce pas', () => {
    const l = vide();
    depenses(l, 'Courses', 400);
    for (let k = 0; k < 9; k++) op(l, `2026-0${k + 1}-02`, 'VIR EMPLOYEUR SALAIRE', euros(2000));
    for (let k = 0; k < 6; k++) op(l, `2025-0${k + 4}-20`, 'VIR ANCIEN LOCATAIRE', euros(500));
    expect(readDetectedSeries(l, JOUR).stopped.map((s) => s.flow.kind)).toEqual(['income']);
    const a = lire(l, 4)!;
    expect(a.verdict).toEqual({ kind: 'noIncome', shortPeriods: 4, worst: euros(420) });
    expect(a.periods.map((p) => p.totals.incomes)).toEqual([0, 0, 0, 0]);
    expect(a.creditSeries).toHaveLength(1);
    tirelire(l, 'Saison', { kind: 'payout', amount: euros(50) });
    expect(lire(l, 4)!.verdict).toEqual({ kind: 'short', shortPeriods: 4, worst: euros(370) });
    flux(l, 'Paie', 2000, { labelPattern: 'VIR EMPLOYEUR' });
    const paye = lire({ ...l }, 4)!;
    expect(paye.verdict.kind).toBe('holds');
    expect(paye.creditSeries).toEqual([]);
  });

  it('[niveau 2] 4, 5 · le verdict, et ce que chaque proposition a de non couvert, dans combien de périodes', () => {
    const l = vide();
    flux(l, 'Salaire', 400);
    // Un mois sur quatre, un prélèvement de plus.
    flux(l, 'Cantine', -100, { periodicity: { interval: 1, unit: 'month', anchorDate: '2025-01-05', months: [11] } });
    depenses(l, 'Courses', 200); // 210 par période
    depenses(l, 'Sorties', 100); // 110 par période (105 à la dizaine)
    const a = lire(l, 4)!;
    expect(a.verdict).toEqual({ kind: 'short', shortPeriods: 1, worst: euros(20) });
    expect(a.proposals).toEqual([{ key: 'budget:categorie:Sorties', periods: 1, worst: euros(20) }]);
    // Écarter l'une : tout tient, et l'autre ne change pas.
    expect(lire(l, 4, ['budget:categorie:Sorties'])!.verdict).toEqual({ kind: 'holds', shortPeriods: 0, worst: 0 });
  });

  it('[niveau 2] 5 · une proposition dont la tirelire porte déjà le besoin dit aussi ce qu’il a de non couvert', () => {
    const a = lire(projet(0), 4)!;
    expect(a.proposals.find((p) => p.key === 'echeance:Assurance auto')).toEqual({ key: 'echeance:Assurance auto', periods: 4, worst: euros(50) });
  });

  it('[niveau 2] 1, 6, 7 · rien sans proposition comptée ; les montants proposés ne dépendent pas des revenus ; la priorité d’un besoin enregistré se relit', () => {
    const l = projet(1000);
    expect(readArbitration(l, JOUR, [])).toBeUndefined();
    const montants = (s: number) => { n = 0; return readTirelireProposals(projet(s), JOUR).proposals.map((p) => [p.key, p.amount]); };
    expect(montants(0)).toEqual(montants(9000));
    const loisirs = (x: ArbitrationReading) => x.periods[0]!.uncovered.find((u) => u.name === 'Loisirs')?.uncovered ?? 0;
    expect(loisirs(lire(l, 4)!)).toBeGreaterThan(0);
    const avant = { ...l, needs: l.needs.map((b) => (b.id === 'b-Loisirs' ? { ...b, priority: 1 } : b)) };
    expect(loisirs(lire(avant, 4)!)).toBe(0);
  });

  it('[niveau 1] 8 · lire ne change rien au grand livre', () => {
    const l = projet(1100);
    const avant = JSON.stringify(l);
    const budget = JSON.stringify(readBudgetAhead(l, JOUR, 4));
    lire(l);
    expect(JSON.stringify(l)).toBe(avant);
    expect(JSON.stringify(readBudgetAhead(l, JOUR, 4))).toBe(budget);
    expect(hasBudget(l)).toBe(true);
  });

  it('[niveau 3] 9 · 5 000 opérations, 200 flux, 100 catégories, 12 périodes : moins de deux secondes, les propositions déjà lues', () => {
    let ms = Infinity;
    for (let essai = 0; essai < 3 && ms >= 2000; essai++) {
      const l = vide();
      for (let c = 0; c < 100; c++) l.categories.push({ id: `C${c}`, name: `C${c}`, nature: 'expense' });
      for (let k = 0; k < 200; k++) flux(l, `F${k}`, -1200, { labelPattern: `PRLV FOURNISSEUR${k}.*CONTRAT`, periodicity: { interval: k % 2 ? 1 : 12, unit: 'month', anchorDate: '2025-10-05' } });
      for (let i = 0; i < 5000; i++) {
        const label = i % 4 === 0 ? `PRLV FOURNISSEUR${i % 220} CONTRAT ${i}` : `CARTE MAGASIN${i % 900} VILLE${i}`;
        const o = op(l, new Date(Date.UTC(2025, 9, 1 + (i % 340))).toISOString().slice(0, 10), label, -(1000 + (i % 700)));
        if (i % 5) l.subOperations.push({ id: `${o.id}-s`, operationId: o.id, categoryId: `C${i % 100}`, share: { kind: 'variable' } });
      }
      occurrenceProposals(l);
      const series = readDetectedSeries(l, JOUR);
      const { proposals } = readTirelireProposals(l, JOUR, series);
      expect(proposals.length).toBeGreaterThan(100);
      const t0 = performance.now();
      const a = readArbitration(l, JOUR, proposals, 12, series)!;
      ms = performance.now() - t0;
      expect(a.periods).toHaveLength(12);
    }
    expect(ms, `${Math.round(ms)} ms`).toBeLessThan(2000);
  });
});

describe('[niveau 1] #460 · 12 : par la ligne de commande', () => {
  async function jouer(l: Ledger, ...args: string[]) {
    const store = await magasin(l);
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-460-'));
    const chemin = join(dossier, 'f.sqlite');
    writeFileSync(chemin, store.export());
    const ledger = store.load();
    store.close();
    const octets = readFileSync(chemin);
    let sortie = '';
    let erreur = '';
    const code = await executer(['arbitrage', 'f.sqlite', '--date', JOUR, ...args], { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
    expect(readFileSync(chemin).equals(octets)).toBe(true);
    return { code, erreur, ledger, json: () => JSON.parse(sortie) as Record<string, any> };
  }

  it('elle rend ce que le cœur lit, sur la période en cours et les trois suivantes, sans rien écrire', async () => {
    const r = await jouer(projet(1100));
    expect(r.code).toBe(0);
    const a = lire(r.ledger, 4)!;
    const { arbitration, setAside } = r.json();
    expect(setAside).toEqual([]);
    expect(arbitration).toMatchObject({ verdict: a.verdict, proposals: a.proposals, creditSeries: a.creditSeries.length });
    expect(sansIds(arbitration.periods)).toEqual(sansIds(a.periods));
    expect(arbitration.periods[0].uncovered.map((u: any) => u.proposalKey)).toEqual(a.periods[0]!.uncovered.map((u) => u.proposalKey));
  });

  it('des propositions laissées de côté ; toutes ; une inconnue, refusée en 1 ; aucune opération importée', async () => {
    const l = projet(1100);
    const cles = readTirelireProposals(l, JOUR).proposals.map((p) => p.key);
    const deux = await jouer(l, '--sans', cles.slice(0, 2).join(','));
    expect(deux.json().arbitration.verdict).toEqual(lire(l, 4, cles.slice(0, 2))!.verdict);
    expect((await jouer(l, '--sans', cles.join(','))).json().arbitration).toBeNull();
    const inconnue = await jouer(l, '--sans', 'budget:categorie:Rien');
    expect(inconnue.code).toBe(1);
    expect(inconnue.erreur).toContain('« budget:categorie:Rien »');
    const saisi = vide();
    saisi.operations = [];
    flux(saisi, 'Assurance', -240, annuel('2025-11-10'));
    expect((await jouer(saisi)).json().arbitration).toBeNull();
  });
});
