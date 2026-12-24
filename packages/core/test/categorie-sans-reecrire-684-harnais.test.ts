/**
 * Harnais d'audit de #684, composé parmi les tests du codeur et complété : relier, délier ou supprimer une catégorie, ou
 * garder un budget proposé, sans réécrire sans le dire ce que les flux prévus payaient, au cœur et par la ligne de
 * commande. L'écran : `apps/web/test/categorie-sans-reecrire-684-ecran-harnais.test.ts`. Données inventées (D84).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  CategorySection,
  IncomeChargesSection,
  LEDGER_KEYS,
  LedgerStore,
  TirelireSection,
  budgetPeriodContaining,
  budgetStart,
  budgetStartText,
  categoryLinkQuestionText,
  cibleDuBrouillon,
  computeForecast,
  computePlan,
  emptyLedger,
  euros,
  flowAdvancedFields,
  flowPanelFields,
  keepTirelireProposal,
  linkCategories,
  montrerLeBrouillon,
  normalizeLabel,
  nouveauBrouillon,
  readTirelireProposals,
  resumeDeLAssistant,
  saveFlowPanel,
  touchedFlowsText,
  validerLeBrouillon,
  verifierFichier,
  type BudgetProposal,
  type Ecriture,
  type Ledger,
  type PastAnswer,
  type PlannedFlow,
  type ProposalChoice,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const LE_10 = '2026-06-10';
const P = 'acc-principal';
const mensuel = (anchorDate: string) => ({ interval: 1, unit: 'month' as const, anchorDate });
const LOYER: PlannedFlow = { id: 'loyer', name: 'Loyer', kind: 'fixedCharge', amount: euros(-800), accountId: P, periodicity: mensuel('2026-01-05'), dateWindowDays: 5, action: { categoryId: 'logement' } };

function banc(flux: PlannedFlow[] = [LOYER], tirelireId?: string, fluxEnregistre?: (id: string) => boolean) {
  let l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: P, name: 'Compte courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-01-01' });
  l.plannedFlows.push({ id: 'salaire', name: 'Salaire', kind: 'income', amount: euros(3000), accountId: P, periodicity: mensuel('2026-01-02'), dateWindowDays: 5 }, ...structuredClone(flux));
  const vide = { placement: [], openingBalances: [], openingDate: '2026-01-01', rollover: [{ mode: 'unlimited' as const }] };
  l.tirelires.push({ id: 'maison', name: 'Maison', ...vide }, { id: 'autre', name: 'Autre', ...vide });
  l.needs.push({ id: 'b', tirelireId: 'maison', kind: 'recurring', amount: euros(100), periodicity: mensuel('2026-01-01'), priority: 20 });
  l.categories.push({ id: 'logement', name: 'Logement', nature: 'expense', ...(tirelireId ? { tirelireId } : {}) });
  let k = 0;
  const cible = {
    get ledger() {
      return l;
    },
    asOf: LE_10,
    newId: () => `id${++k}`,
    periodStart: () => budgetPeriodContaining(LE_10, 1).start,
    mainAccountId: () => P,
    ...(fluxEnregistre ? { fluxEnregistre } : {}),
    upsert(key: keyof Ledger, row: { id: string }) {
      l = { ...l, [key]: [...(l[key] as unknown as Array<{ id: string }>).filter((x) => x.id !== row.id), row] };
    },
    remove(key: keyof Ledger, id: string) {
      l = { ...l, [key]: (l[key] as unknown as Array<{ id: string }>).filter((x) => x.id !== id) };
    },
  };
  const c = new CategorySection(cible as never, () => undefined);
  const s = new IncomeChargesSection(cible as never);
  const cat = () => l.categories.find((x) => x.id === 'logement')!;
  const ecrire = (e: Ecriture) => {
    for (const key of ['tirelires', 'needs', 'categories', 'plannedFlows', 'operations', 'subOperations'] as const) for (const row of e[key] ?? []) cible.upsert(key, row);
  };
  const relier = (answer?: PastAnswer, past = false) => {
    const r = linkCategories(l, LE_10, { tirelireId: 'maison', categoryIds: ['logement'], past, answer }, cible.newId);
    if (r.ok) ecrire(r.ecriture);
    return r;
  };
  const vers = (id: string, answer?: PastAnswer) => c.enregistrerPanneau(cat(), { nature: 'expense', parentId: '', tirelireId: id }, answer);
  const versions = (nom = 'Loyer') => l.plannedFlows.filter((f) => f.name === nom).sort((a, b) => (a.activeFrom ?? '').localeCompare(b.activeFrom ?? ''));
  return { cible, c, s, l: () => l, cat, ecrire, relier, vers, versions };
}
const marge = (l: Ledger, mois: string) => computePlan(l, `${mois}-10`).totals.margin / 100;
const prevu = (l: Ledger, fin: string) => computeForecast(l, budgetPeriodContaining(fin, 1), LE_10);
const reserve = (l: Ledger, fin: string, id = 'maison') => prevu(l, fin).tirelires.find((t) => t.id === id)!.end / 100;
const compte = (l: Ledger) => ['2026-06-30', '2026-07-31'].map((d) => prevu(l, d).accounts.find((a) => a.id === P)!.end / 100);
/** Une ligne du tableau de l'issue. */
const tableau = (l: Ledger) => [...['2026-03', '2026-06', '2026-07'].map((m) => marge(l, m)), reserve(l, '2026-06-30'), reserve(l, '2026-07-31')];
const SANS = [2100, 2100, 2100, 600, 700];
const RELIEE = [2900, 2900, 2900, -4200, -4900];
const RELIEE_JUILLET = [2100, 2100, 2900, 600, -100];
const DELIEE_JUILLET = [2900, 2900, 2100, -4200, -4100];

describe('[niveau 1] #684 — relier, délier, changer de tirelire (points 1 à 9)', () => {
  it('au Bilan : rien ne s’écrit sans réponse, et chaque réponse donne sa ligne du tableau', () => {
    const b = banc();
    const [avant, soldes] = [JSON.stringify(b.l()), compte(b.l())];
    expect(tableau(b.l())).toEqual(SANS);
    const r = b.relier();
    if (!r.ok || !r.question) throw new Error('la question se pose');
    expect(r.question).toMatchObject({ from: '2026-07-01', flows: [{ flowId: 'loyer', count: 5, total: euros(4000) }] });
    expect(categoryLinkQuestionText(r.question)).toMatch(/« Loyer », 5 occurrences, pour un montant prévu de 4.000,00/);
    expect(touchedFlowsText(r.touched)).toBe('Le flux prévu « Loyer » se paiera dans la tirelire « Maison ».');
    expect(JSON.stringify(b.l())).toBe(avant);
    const suite = b.relier('suivante');
    const [vieux, neuf] = b.versions();
    expect(suite).toMatchObject({ ok: true, touched: { flows: [{ closedFlowId: 'loyer', openedFlowId: neuf!.id }] } });
    expect([tableau(b.l()), compte(b.l())]).toEqual([RELIEE_JUILLET, soldes]);
    expect(neuf).toEqual({ ...LOYER, id: neuf!.id, activeFrom: '2026-07-01' });
    expect(vieux).toMatchObject({ amount: LOYER.amount, activeTo: '2026-06-30', action: { categoryId: 'logement' } });
    expect(b.c.details(b.cat()).flows).toHaveLength(2);
    const passe = banc();
    passe.relier('aussi-le-passe');
    expect(passe.versions()).toEqual([LOYER]);
    expect([tableau(passe.l()), compte(passe.l())]).toEqual([RELIEE, soldes]);
  });

  it('au panneau : délier, passer en revenu, changer de tirelire', () => {
    const b = banc([LOYER], 'maison');
    expect(tableau(b.l())).toEqual(RELIEE);
    expect(touchedFlowsText(b.c.fluxDuPanneau(b.cat(), { nature: 'income', parentId: '', tirelireId: '' }))).toBe('Le flux prévu « Loyer » se paiera directement sur le compte.');
    expect(b.vers('')).toMatchObject({ ok: false, question: { from: '2026-07-01' } });
    expect(b.vers('', 'suivante')).toMatchObject({ ok: true });
    expect(tableau(b.l())).toEqual(DELIEE_JUILLET);
    // L'ancienne version ne suit plus aucun changement du lien : elle ne se nomme plus.
    expect(b.vers('autre', 'suivante')).toMatchObject({ ok: false });
    expect(b.vers('autre')).toMatchObject({ ok: true, touched: { flows: [{ count: 0 }] } });
    expect([marge(b.l(), '2026-03'), reserve(b.l(), '2026-06-30'), reserve(b.l(), '2026-07-31', 'autre')]).toEqual([2900, -4200, -800]);
    const a = banc([LOYER], 'maison');
    a.vers('autre', 'suivante');
    expect(['maison', 'autre'].flatMap((t) => ['2026-06-30', '2026-07-31'].map((d) => reserve(a.l(), d, t)))).toEqual([-4200, -4100, 0, -800]);
  });

  it('supprimer la catégorie : la question garde ce qu’elle dit des opérations, l’ancienne version sa tirelire', () => {
    const b = banc([LOYER], 'maison');
    const q = b.c.retirer(b.cat());
    expect(q).toMatchObject({ ok: false, message: expect.stringMatching(/« Loyer », 5 occurrences.*Les opérations déjà classées avec cette catégorie gardent leur ventilation/) });
    expect(b.c.retirer(b.cat(), 'suivante')).toMatchObject({ ok: true });
    expect([b.l().categories, b.versions().map((f) => f.action)]).toEqual([[], [{ tirelireId: 'maison' }, undefined]]);
    expect(tableau(b.l())).toEqual(DELIEE_JUILLET);
    const passe = banc([LOYER], 'maison');
    passe.c.retirer(passe.cat(), 'aussi-le-passe');
    expect([tableau(passe.l()), passe.versions().length]).toEqual([SANS, 1]);
    // Sans tirelire, la suppression ne touche aucun flux.
    const libre = banc();
    expect(libre.c.retirer(libre.cat(), 'suivante')).toMatchObject({ ok: false });
    expect(libre.c.retirer(libre.cat())).toEqual({ ok: true, touched: { flows: [] } });
    // Une version gardée d'avant, puis sa catégorie supprimée, paie ce qu'elle payait.
    const g = banc();
    g.relier('suivante');
    g.c.retirer(g.cat());
    expect(g.versions()[0]).not.toHaveProperty('action');
  });

  it('les flux qui finissent avant, qui n’arrivent qu’une fois, ou qui commencent après ne se coupent pas', () => {
    const b = banc([{ ...LOYER, activeTo: '2026-04-30' }]);
    b.relier('suivante');
    expect([b.versions().length, b.versions()[0]!.activeTo, marge(b.l(), '2026-03'), reserve(b.l(), '2026-06-30')]).toEqual([1, '2026-04-30', 2100, 600]);
    const passe = banc([{ ...LOYER, activeTo: '2026-04-30' }]);
    passe.relier('aussi-le-passe');
    expect([marge(passe.l(), '2026-03'), reserve(passe.l(), '2026-06-30')]).toEqual([2900, -2600]);
    const c = banc([
      { ...LOYER, activeTo: '2026-12-31' },
      { ...LOYER, id: 'unique', name: 'Unique', periodicity: mensuel('2026-05-08'), activeTo: '2026-05-08' },
      { ...LOYER, id: 'juin', name: 'Juin', periodicity: mensuel('2026-06-20') },
      { ...LOYER, id: 'aout', name: 'Août', periodicity: mensuel('2026-08-05') },
      { ...LOYER, id: 'parts', name: 'Parts', action: { categoryId: 'logement', allocation: [{ categoryId: 'logement', share: { kind: 'fixed', amount: euros(-10) } }] } },
      { ...LOYER, id: 'nomme', name: 'Nommé', action: { categoryId: 'logement', tirelireId: 'autre' } },
      { ...LOYER, id: 'vir', name: 'Virement', kind: 'transfer' },
    ]);
    const avant = structuredClone(c.l());
    const r = c.relier();
    if (!r.ok) throw new Error(r.message);
    expect(r.touched.flows.map((f) => f.name)).toEqual(['Loyer', 'Unique', 'Juin', 'Août']);
    expect(r.question!.flows.map((f) => [f.name, f.count])).toEqual([['Loyer', 5], ['Unique', 1]]);
    c.relier('suivante');
    expect(['Loyer', 'Unique', 'Juin', 'Août', 'Parts', 'Nommé', 'Virement'].map((n) => c.versions(n).length)).toEqual([2, 1, 2, 1, 1, 1, 1]);
    expect(c.versions('Loyer')[1]!.activeTo).toBe('2026-12-31');
    for (const m of ['2026-03', '2026-05', '2026-06']) expect(computePlan(c.l(), `${m}-10`).totals).toEqual(computePlan(avant, `${m}-10`).totals);
  });

  it('tous les rythmes, deux catégories à la fois : rien ne change avant le 1er juillet, tout suit ensuite', () => {
    const f = (id: string, x: Partial<PlannedFlow> = {}): PlannedFlow => ({ ...LOYER, id, name: id, amount: euros(-100), ...x });
    const jardin = { action: { categoryId: 'jardin' } };
    const b = banc([
      f('hebdo', { periodicity: { interval: 1, unit: 'week', anchorDate: '2026-01-07' } }),
      f('quinzaine', { periodicity: { interval: 2, unit: 'week', anchorDate: '2025-12-24' } }),
      f('saison', { periodicity: { ...mensuel('2026-01-07'), months: [1, 2, 9] } }),
      f('annuel', { periodicity: { interval: 1, unit: 'year', anchorDate: '2025-06-20' } }),
      f('fin de mois', { periodicity: mensuel('2026-01-31') }),
      f('borné', { activeFrom: '2026-03-01', activeTo: '2026-07-20' }),
      f('échéance', { kind: 'dueDate', ...jardin }),
      f('remboursement', { kind: 'income', amount: euros(50), ...jardin }),
    ]);
    b.cible.upsert('categories', { id: 'jardin', name: 'Jardin', nature: 'expense' } as never);
    const avant = b.l();
    // « Autre » n'ouvre qu'en avril : avant, une part qui la vise est directe (D96).
    b.cible.upsert('tirelires', { ...avant.tirelires.find((t) => t.id === 'autre')!, openingDate: '2026-04-01' } as never);
    const depart = b.l();
    for (const tirelireId of ['maison', 'autre']) {
      const apres = (answer: PastAnswer) => {
        const r = linkCategories(depart, LE_10, { tirelireId, categoryIds: ['logement', 'jardin'], past: false, answer }, b.cible.newId);
        if (!r.ok) throw new Error(r.message);
        for (const key of ['tirelires', 'categories', 'plannedFlows'] as const) for (const row of depart[key]) b.cible.upsert(key, row);
        b.ecrire(r.ecriture);
        const l = b.l();
        for (const x of l.plannedFlows.filter((y) => !depart.plannedFlows.some((z) => z.id === y.id))) b.cible.remove('plannedFlows', x.id);
        return l;
      };
      const [suivante, partout] = [apres('suivante'), apres('aussi-le-passe')];
      for (const m of ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06']) expect(computePlan(suivante, `${m}-10`).totals, `${tirelireId} ${m}`).toEqual(computePlan(depart, `${m}-10`).totals);
      for (const m of ['2026-07', '2026-08', '2026-09', '2027-01', '2027-06']) expect(marge(suivante, m), `${tirelireId} ${m}`).toBe(marge(partout, m));
      for (const t of ['maison', 'autre']) expect(reserve(suivante, '2026-06-30', t)).toBe(reserve(depart, '2026-06-30', t));
      expect(compte(suivante)).toEqual(compte(depart));
    }
  });

  it('[niveau 2] corriger l’ancienne version la garde ; lui donner une autre catégorie la fait suivre', () => {
    const b = banc([LOYER], 'maison');
    b.c.enregistrerPanneau(b.cat(), { nature: 'expense', parentId: '', tirelireId: '' }, 'suivante');
    b.cible.upsert('categories', { id: 'jardin', name: 'Jardin', nature: 'expense' } as never);
    const vieux = () => b.versions()[0]!;
    const champs = flowAdvancedFields(vieux());
    expect(champs.categoryId).toBe('logement');
    const l = b.s.ligneDuPanneau(vieux(), 'fixedCharge', { ...champs, dateWindowDays: 9 });
    if (!l.ok) throw new Error(l.message);
    expect(l.row.action).toEqual(vieux().action);
    const autre = b.s.ligneDuPanneau(vieux(), 'fixedCharge', { ...champs, categoryId: 'jardin' });
    if (!autre.ok) throw new Error(autre.message);
    expect(autre.row.action).toEqual({ categoryId: 'jardin' });
    expect(b.s.enregistrerLigne(vieux(), autre.row)).toMatchObject({ ok: false, question: { stops: '2026-06-30' } });
    const echeance = saveFlowPanel(b.l(), LE_10, vieux(), { ...flowPanelFields(vieux()), kind: 'dueDate', tirelireId: 'maison', categoryId: 'jardin' });
    expect(echeance).toMatchObject({ ok: true, row: { action: { categoryId: 'jardin', tirelireId: 'maison' } } });
  });

  it('[niveau 2] catégorie supprimée : en donner une autre à l’ancienne version lui fait suivre celle-ci, avec la question de #676', () => {
    const b = banc([LOYER], 'maison');
    b.c.retirer(b.cat(), 'suivante');
    b.cible.upsert('categories', { id: 'jardin', name: 'Jardin', nature: 'expense', tirelireId: 'autre' } as never);
    b.cible.upsert('categories', { id: 'divers', name: 'Divers', nature: 'expense' } as never);
    const vieux = b.versions()[0]!;
    const donner = (categoryId: string, reponse?: PastAnswer) => {
      const r = b.s.ligneDuPanneau(vieux, 'fixedCharge', { ...flowAdvancedFields(vieux), categoryId });
      if (!r.ok) throw new Error(r.message);
      return b.s.enregistrerLigne(vieux, r.row, reponse);
    };
    // Sans tirelire, le budget des périodes closes changerait ; d'une tirelire à l'autre, ce qu'elles y ont payé (#721, point 2).
    for (const categorie of ['divers', 'jardin']) expect(donner(categorie)).toMatchObject({ ok: false, question: { stops: '2026-06-30' } });
    expect(b.versions()[0]).toEqual(vieux);
    expect(donner('jardin', 'aussi-le-passe')).toMatchObject({ ok: true });
    expect(['maison', 'autre'].map((t) => reserve(b.l(), '2026-06-30', t))).toEqual([600, -4800]);
  });

  it('[niveau 2] sans question : une tirelire de la période en cours, un flux sans passé, un renommage', () => {
    const b = banc();
    b.cible.upsert('tirelires', { ...b.l().tirelires[0]!, openingDate: '2026-06-01' } as never);
    expect(b.relier()).toMatchObject({ ok: true, touched: { flows: [{ count: 0 }] } });
    expect([b.versions().length, marge(b.l(), '2026-03'), marge(b.l(), '2026-06')]).toEqual([1, 2200, 2900]);
    const n = banc([{ ...LOYER, periodicity: mensuel('2026-06-20') }]);
    expect(n.relier('suivante')).toMatchObject({ ok: false });
    const r = n.relier();
    expect(r.ok && touchedFlowsText(r.touched)).toBe('Le flux prévu « Loyer » se paiera dans la tirelire « Maison ».');
    const m = banc([LOYER], 'maison');
    expect(m.c.renommer(m.cat(), 'Habitat')).toBe('');
  });

  it('les opérations : le rattachement est le même quelle que soit la réponse ; une occurrence d’après, masquée, le reste', () => {
    const ops = (b: ReturnType<typeof banc>) => {
      b.cible.upsert('operations', { id: 'mars', accountId: P, origin: 'imported', date: '2026-03-05', label: 'LOYER', normalizedLabel: 'LOYER', amount: euros(-800), state: 'reconciled', plannedFlowId: 'loyer', plannedDate: '2026-03-05' } as never);
      b.cible.upsert('subOperations', { id: 'mars-s', operationId: 'mars', categoryId: 'logement', share: { kind: 'variable' } } as never);
      b.cible.upsert('operations', { id: 'aout', accountId: P, origin: 'manual', date: '2026-08-05', label: 'X', normalizedLabel: 'X', amount: 0, state: 'untreated', plannedFlowId: 'loyer', plannedDate: '2026-08-05' } as never);
    };
    const [a, s, sans] = [banc(), banc(), banc()];
    [a, s, sans].forEach(ops);
    a.relier('aussi-le-passe', true);
    s.relier('suivante', true);
    const mars = (b: ReturnType<typeof banc>) => [b.l().operations.find((o) => o.id === 'mars'), b.l().subOperations];
    expect(mars(s)).toEqual(mars(a));
    expect(mars(s)).toMatchObject([{ state: 'locked', plannedFlowId: 'loyer' }, [{ tirelireId: 'maison' }]]);
    expect(s.l().operations.find((o) => o.id === 'aout')).toMatchObject({ plannedFlowId: s.versions()[1]!.id, plannedDate: '2026-08-05' });
    sans.relier('suivante');
    expect(sans.l().subOperations[0]).not.toHaveProperty('tirelireId');
  });
});

function avecDepenses(tirelireId?: string) {
  const b = banc([LOYER], tirelireId);
  b.cible.upsert('needs', { ...b.l().needs[0]!, id: 'b2', tirelireId: 'autre', kind: 'goal', amount: euros(1000), monthly: euros(0) } as never);
  for (const m of ['01', '02', '03', '04', '05']) {
    const id = `achat-${m}`;
    b.cible.upsert('operations', { id, accountId: P, origin: 'imported', date: `2026-${m}-12`, label: `BRICO ${m}`, normalizedLabel: normalizeLabel(`BRICO ${m}`), amount: euros(-50), state: 'locked' } as never);
    b.cible.upsert('subOperations', { id: `${id}-s`, operationId: id, categoryId: 'logement', share: { kind: 'variable' } } as never);
  }
  const p = () => readTirelireProposals(b.l(), LE_10).proposals.find((x): x is BudgetProposal => x.kind === 'recurring' && x.categories.some((c) => c.categoryId === 'logement'))!;
  const garder = (choix: ProposalChoice) => {
    const r = keepTirelireProposal(b.l(), LE_10, p().key, choix, b.cible.newId);
    if (!r.ok) throw new Error(r.message);
    b.ecrire(r.ecriture);
    return r;
  };
  return { ...b, p, garder };
}

describe('[niveau 1] #684 — garder un budget proposé (points 10 et 11)', () => {
  it('dans une tirelire qui existe : le passé reste, la période en cours suit, et c’est dit', () => {
    const b = avecDepenses();
    const start = budgetStart(b.l(), LE_10, b.p(), { existingId: 'maison' })!;
    expect(budgetStartText(start)).toBe('Le flux prévu « Loyer » se paiera dans la tirelire « Maison » à partir du 1er juin 2026 ; avant, il reste ce qu’il était.');
    const r = b.garder({ amount: euros(50), tirelire: { existingId: 'maison' } });
    expect([marge(b.l(), '2026-03'), marge(b.l(), '2026-06')]).toEqual([2100, 2850]);
    expect(b.versions().map((f) => [f.activeFrom, f.activeTo])).toEqual([[undefined, '2026-05-31'], ['2026-06-01', undefined]]);
    expect(r.budgetStart).toMatchObject({ from: '2026-06-01', pastKept: true, flows: [{ closedFlowId: 'loyer', openedFlowId: b.versions()[1]!.id }] });
  });

  it('[niveau 2] dans une tirelire nouvelle : rien d’avant ne change, un seul flux', () => {
    const b = avecDepenses();
    expect(b.p().start).toMatchObject({ from: '2026-06-01', pastKept: true, destination: { name: 'Logement' } });
    b.garder({});
    expect([marge(b.l(), '2026-03'), marge(b.l(), '2026-06'), b.versions().length]).toEqual([2100, 2850, 1]);
  });
});

describe('[niveau 1] #684 — l’assistant et la ligne de commande (points 12 et 13)', () => {
  async function enregistre(l: Ledger) {
    const store = await LedgerStore.create({ sqlJs: SQL });
    for (const key of LEDGER_KEYS) for (const row of l[key]) store.upsert(key, row as never);
    store.setSetting('periodStartDay', 1);
    return store;
  }

  it('le brouillon : la même question, sauf pour un flux que le projet n’enregistre pas', async () => {
    const neuf = banc([LOYER], 'maison', () => false);
    expect(neuf.c.retirer(neuf.cat())).toMatchObject({ ok: true });
    const b = banc([LOYER], 'maison');
    b.cible.upsert('operations', { id: 'm', accountId: P, origin: 'manual', date: '2026-08-05', label: 'X', normalizedLabel: 'X', amount: 0, state: 'untreated', plannedFlowId: 'loyer', plannedDate: '2026-08-05' } as never);
    const store = await enregistre(b.l());
    const projet = store.load();
    const brouillon = nouveauBrouillon(projet);
    let k = 0;
    const cible = cibleDuBrouillon(projet, brouillon, LE_10, () => `n${++k}`);
    const c = new CategorySection(cible, () => undefined);
    const cat = montrerLeBrouillon(projet, brouillon).categories[0]!;
    expect(c.retirer(cat)).toMatchObject({ ok: false, question: { flows: [{ count: 5 }] } });
    expect(c.retirer(cat, 'suivante')).toMatchObject({ ok: true });
    expect(store.load()).toEqual(projet);
    validerLeBrouillon(store, projet, brouillon);
    const apres = store.load();
    expect(tableau(apres).slice(0, 3)).toEqual(DELIEE_JUILLET.slice(0, 3));
    expect(apres.operations[0]!.plannedFlowId).toBe(apres.plannedFlows.find((f) => f.activeFrom === '2026-07-01')!.id);
  });

  it.each(['délier', 'supprimer'])('[niveau 2] %s à partir de la période suivante, puis retirer la tirelire : l’assistant se valide', async (geste) => {
    const store = await enregistre(banc([LOYER], 'maison').l());
    const projet = store.load();
    const brouillon = nouveauBrouillon(projet);
    let k = 0;
    const cible = cibleDuBrouillon(projet, brouillon, LE_10, () => `n${++k}`);
    const c = new CategorySection(cible, () => undefined);
    const montre = () => montrerLeBrouillon(projet, brouillon);
    const cat = montre().categories[0]!;
    expect(geste === 'délier' ? c.enregistrerPanneau(cat, { nature: 'expense', parentId: '', tirelireId: '' }, 'suivante') : c.retirer(cat, 'suivante')).toMatchObject({ ok: true });
    new TirelireSection(cible).removeTirelire(montre().tirelires.find((t) => t.id === 'maison')!, 'supprimer');
    expect(() => validerLeBrouillon(store, projet, brouillon)).not.toThrow();
    expect(marge(store.load(), '2026-03')).toBe(2200);
  });

  it.each(['suivante', 'aussi-le-passe'] as const)('[niveau 2] supprimer une catégorie que portent des opérations, réponse « %s » : l’assistant se valide et donne le projet de l’écran', async (reponse) => {
    const depart = avecDepenses('maison');
    // Une occurrence reprise de chaque côté de la coupure, et une opération classée sans flux (`achat-…`).
    for (const [id, date] of [['mars', '2026-03-05'], ['aout', '2026-08-05']] as const) {
      depart.cible.upsert('operations', { id, accountId: P, origin: 'manual', date, label: 'LOYER', normalizedLabel: 'LOYER', amount: euros(-800), state: 'untreated', plannedFlowId: 'loyer', plannedDate: date } as never);
      depart.cible.upsert('subOperations', { id: `${id}-s`, operationId: id, categoryId: 'logement', tirelireId: 'maison', share: { kind: 'variable' } } as never);
    }
    const ecran = await enregistre(depart.l());
    const auProjet = { get ledger() { return ecran.load(); }, asOf: LE_10, newId: () => 'x', upsert: ecran.upsert.bind(ecran), remove: ecran.remove.bind(ecran) };
    const retirer = (cible: unknown, l: Ledger) => new CategorySection(cible as never, () => undefined).retirer(l.categories[0]!, reponse);
    expect(retirer(auProjet, ecran.load())).toMatchObject({ ok: true });
    const contenu = (l: Ledger) => LEDGER_KEYS.map((k) => (l[k] as unknown as Array<{ id: string; deletedAt?: string }>).map((x) => ({ ...x, deletedAt: !!x.deletedAt })).sort((a, b) => a.id.localeCompare(b.id)));
    for (const section of [undefined, 'categories'] as const) {
      const store = await enregistre(depart.l());
      const projet = store.load();
      const brouillon = nouveauBrouillon(projet, section);
      expect(retirer(cibleDuBrouillon(projet, brouillon, LE_10, () => 'x'), projet)).toMatchObject({ ok: true });
      // La différence dit les opérations qui la portent encore (#718) : cinq achats, deux loyers.
      const retirees = resumeDeLAssistant(projet, brouillon, LE_10).difference.parties.find((p) => p.cle === 'categories')!.encoreDesignees;
      expect(retirees).toMatchObject([{ id: 'logement', operations: 7, lignes: [] }]);
      validerLeBrouillon(store, projet, brouillon);
      const apres = store.load();
      expect(contenu(apres)).toEqual(contenu(ecran.load()));
      expect(apres.categories[0]!.deletedAt).toBeTruthy();
      expect(apres.subOperations).toEqual(projet.subOperations);
      const neuf = apres.plannedFlows.find((f) => f.activeFrom === '2026-07-01')?.id;
      expect(!!neuf).toBe(reponse === 'suivante');
      expect(['mars', 'aout'].map((id) => apres.operations.find((o) => o.id === id)!.plannedFlowId)).toEqual(['loyer', neuf ?? 'loyer']);
      expect((await verifierFichier(store.export(), { sqlJs: SQL })).ouvre).toBe(true);
    }
  });

  it('tirelires-proposees et garder-tirelire-proposee disent les flux touchés et leurs deux versions', async () => {
    const fichier = join(mkdtempSync(join(tmpdir(), 'tirelire-684-')), 'budget.sqlite');
    writeFileSync(fichier, (await enregistre(avecDepenses().l())).export());
    const jouer = async (...args: string[]) => {
      const sortie: string[] = [];
      expect(await executer([args[0]!, fichier, '--date', LE_10, ...args.slice(1)], { sortie: (x: string) => sortie.push(x), erreur: (x: string) => sortie.push(x) } as never), sortie.join('\n')).toBe(0);
      return JSON.parse(sortie.join('\n'));
    };
    const p = (await jouer('tirelires-proposees')).proposals.find((x: { kind: string }) => x.kind === 'recurring');
    expect(p.start).toMatchObject({ from: '2026-06-01', pastKept: true, flows: [{ flowId: 'loyer' }], text: expect.stringMatching(/« Loyer » se paiera .* à partir du 1er juin 2026 ; avant, il reste ce qu’il était/) });
    const commande = ['garder-tirelire-proposee', '--cle', p.key, '--montant', '5000', '--tirelire', 'Maison'];
    const fait = await jouer(...commande, '--valider', (await jouer(...commande)).proposal);
    const l = (await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(fichier)) })).load();
    expect([marge(l, '2026-03'), marge(l, '2026-06')]).toEqual([2100, 2850]);
    const ouvert = l.plannedFlows.find((f) => f.activeFrom === '2026-06-01')!.id;
    expect(fait.touched).toMatchObject({ from: '2026-06-01', destination: { name: 'Maison' }, flows: [{ flowId: 'loyer', count: 5, total: euros(4000), closedFlowId: 'loyer', openedFlowId: ouvert }], text: expect.stringContaining('« Maison » à partir du 1er juin 2026') });
  });

  it('relier-categories, panneau-categorie, supprimer-ligne : refusées sans réponse, puis écrites', async () => {
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-684-'));
    const poser = async (tirelireId?: string) => {
      const fichier = join(dossier, `${tirelireId ?? 'sans'}-${Math.random()}.sqlite`);
      writeFileSync(fichier, (await enregistre(banc([LOYER], tirelireId).l())).export());
      const jouer = async (...args: string[]) => {
        const [sortie, erreurs]: [string[], string[]] = [[], []];
        const code = await executer([args[0]!, fichier, '--date', LE_10, ...args.slice(1)], { sortie: (x: string) => sortie.push(x), erreur: (x: string) => erreurs.push(x) } as never);
        return { code, erreurs: erreurs.join('\n'), json: () => JSON.parse(sortie.join('\n')) };
      };
      const lire = async () => (await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(fichier)) })).load();
      return { fichier, jouer, lire };
    };
    const cas: Array<[string | undefined, string[], number[]]> = [
      [undefined, ['relier-categories', '--tirelire', 'Maison', '--categories', 'Logement', '--passe', 'non'], RELIEE_JUILLET],
      ['maison', ['panneau-categorie', '--categorie', 'Logement', '--tirelire', 'aucune'], DELIEE_JUILLET],
      ['maison', ['supprimer-ligne', '--categorie', 'Logement'], DELIEE_JUILLET],
    ];
    for (const [depart, commande, attendu] of cas) {
      const f = await poser(depart);
      const octets = () => readFileSync(f.fichier).toString('base64');
      const avant = octets();
      const refus = await f.jouer(...commande);
      expect([refus.code, octets() === avant]).toEqual([1, true]);
      expect(refus.erreurs).toMatch(/« Loyer », 5 occurrences.*4.000,00.*--vaut suivante \(à partir du 1er juillet 2026\) ou --vaut aussi-le-passe/);
      const propose = (await f.jouer(...commande, '--vaut', 'suivante')).json();
      const fait = await f.jouer(...commande, '--vaut', 'suivante', '--valider', propose.proposal);
      expect([fait.code, fait.erreurs]).toEqual([0, '']);
      const l = await f.lire();
      expect(tableau(l)).toEqual(attendu);
      const ouvert = l.plannedFlows.find((x) => x.activeFrom === '2026-07-01')!.id;
      expect(fait.json().touched).toMatchObject({ flows: [{ flowId: 'loyer', count: 5, total: euros(4000), closedFlowId: 'loyer', openedFlowId: ouvert }], text: expect.stringMatching(/« Loyer » se paiera/) });
      const f2 = await poser();
      expect((await f2.jouer('panneau-categorie', '--categorie', 'Logement', '--vaut', 'suivante')).code).toBe(1);
      expect((await f2.jouer('supprimer-ligne', '--flux', 'Loyer', '--vaut', 'suivante')).code).toBe(2);
    }
  });
});
