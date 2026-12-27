/**
 * Harnais d'audit de #483 — le solde initial d'une tirelire se saisit par compte (cœur).
 * Niveaux : 1 pour les points 1 et 2 (I2 : chaque montant une composante sur son compte, compté dans
 * le non affecté) et pour le refus de la version précédente du budget JSON (C8) ; 0 pour le dépôt qui
 * écrit et relit le solde initial (une perte serait irréparable) ; 2 pour le reste (règles de D19,
 * D38, D40). Écrit par le codeur, retenu et classé par l'auditeur. Données inventées (D84).
 */
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  BUDGET_JSON_FORMAT,
  BUDGET_JSON_VERSION,
  budgetSuggestions,
  defaultOpeningAccount,
  emptyLedger,
  euros,
  exampleLedger,
  indexLedger,
  LedgerStore,
  lireBudgetJson,
  openingFollowingPlacement,
  openingTotal,
  placementGaps,
  rowProblem,
  singleOpening,
  suggestedTirelire,
  TABLES,
  tirelireBalance,
  tirelireComponents,
  unallocated,
  type Ledger,
  type OpeningPart,
  type PlacementPart,
} from '../src/index.js';

const SQL = await initSqlJs();
const P = 'acc-principal';
const L = 'acc-livret';
const LECTURE = '2026-01-15';
const PLACEMENT: PlacementPart[] = [
  { accountId: L, share: { kind: 'fixed', amount: euros(300) } },
  { accountId: P, share: { kind: 'variable' } },
];

/** Le cas du « Fait quand », point 2 : périodes mensuelles qui commencent le 1er. */
function cas(openingBalance: OpeningPart[]): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push(
    { id: P, name: 'Compte principal', kind: 'principal', openingBalance: euros(10000), openingDate: '2025-12-31' },
    { id: L, name: 'Livret', kind: 'epargne', openingBalance: euros(1000), openingDate: '2025-12-31' },
  );
  l.tirelires.push({ id: 't', name: 'Réserve', placement: PLACEMENT, openingBalances: openingBalance, openingDate: '2026-01-01' });
  return l;
}

function lire(l: Ledger) {
  const idx = indexLedger(l);
  const t = l.tirelires[0]!;
  const compte = (id: string) => l.accounts.find((a) => a.id === id)!;
  return {
    solde: tirelireBalance(t, idx, LECTURE),
    composantes: Object.fromEntries(tirelireComponents(t, idx, LECTURE)),
    nonAffecte: { livret: unallocated(compte(L), l, idx, LECTURE), principal: unallocated(compte(P), l, idx, LECTURE) },
    ecarts: placementGaps(t, idx, LECTURE),
  };
}

describe('[niveau 1] #483 · 1 et 2 — un solde initial par compte, chaque montant une composante sur son compte', () => {
  it('400 € sur le livret et 50 € sur le compte principal : solde 450 €, composantes 400 et 50, non affecté 600 et 9 950', () => {
    const r = lire(cas([{ accountId: L, amount: euros(400) }, { accountId: P, amount: euros(50) }]));
    expect(r.solde).toBe(euros(450));
    expect(r.composantes).toEqual({ [L]: euros(400), [P]: euros(50) });
    expect(r.nonAffecte).toEqual({ livret: euros(600), principal: euros(9950) });
  });

  it('le même solde initial tout entier sur le compte principal : composante de 450 € sur lui, aucune sur le livret, non affecté du livret 1 000 €, et un écart de placement', () => {
    const r = lire(cas([{ accountId: P, amount: euros(450) }]));
    expect(r.solde).toBe(euros(450));
    expect(r.composantes).toEqual({ [P]: euros(450) });
    expect(r.nonAffecte.livret).toBe(euros(1000));
    expect(r.ecarts.length).toBeGreaterThan(0);
    expect(Math.abs(r.ecarts.find((e) => e.accountId === L)?.amount ?? 0)).toBe(euros(300));
  });

  it('avant le jour d’ouverture, aucun montant ne compte ; un solde initial nul n’a aucun montant', () => {
    const l = cas([{ accountId: L, amount: euros(400) }]);
    const idx = indexLedger(l);
    expect(tirelireBalance(l.tirelires[0]!, idx, '2025-12-31')).toBe(0);
    expect(openingTotal(cas([]).tirelires[0]!)).toBe(0);
    expect(lire(cas([])).composantes).toEqual({});
  });
});

describe('[niveau 2] #483 — le compte par défaut, et la saisie d’un seul montant', () => {
  it('le seul compte du placement ; le compte principal sinon', () => {
    expect(defaultOpeningAccount([{ accountId: L, share: { kind: 'variable' } }], P)).toBe(L);
    expect(defaultOpeningAccount([], P)).toBe(P);
    expect(defaultOpeningAccount(PLACEMENT, P)).toBe(P);
  });

  it('un seul montant s’écrit sur le compte qu’il porte, ou sur le compte par défaut ; sur plusieurs comptes, il ne se ramène pas', () => {
    const livret = [{ accountId: L, share: { kind: 'variable' as const } }];
    expect(singleOpening({ placement: livret, openingBalances: [] }, euros(80), P)).toEqual([{ accountId: L, amount: euros(80) }]);
    expect(singleOpening({ placement: livret, openingBalances: [{ accountId: P, amount: 1 }] }, euros(80), P)).toEqual([{ accountId: P, amount: euros(80) }]);
    expect(singleOpening({ placement: livret, openingBalances: [{ accountId: P, amount: 1 }] }, 0, P)).toEqual([]);
    expect(singleOpening({ placement: livret, openingBalances: [{ accountId: P, amount: 1 }, { accountId: L, amount: 2 }] }, 5, P)).toBeUndefined();
  });

  it('un montant sur le compte par défaut suit le placement ; posé ailleurs, il reste', () => {
    const livret = [{ accountId: L, share: { kind: 'variable' as const } }];
    expect(openingFollowingPlacement({ placement: [], openingBalances: [{ accountId: P, amount: 9 }] }, livret, P)).toEqual([{ accountId: L, amount: 9 }]);
    expect(openingFollowingPlacement({ placement: livret, openingBalances: [{ accountId: L, amount: 9 }] }, [], P)).toEqual([{ accountId: P, amount: 9 }]);
    expect(openingFollowingPlacement({ placement: livret, openingBalances: [{ accountId: P, amount: 9 }] }, [], P)).toEqual([{ accountId: P, amount: 9 }]);
  });
});

describe('[niveau 2] #483 · 5 — l’exemple embarqué et les propositions', () => {
  it('chaque tirelire de l’exemple porte son solde initial sur le compte par défaut de son placement ; placée sur deux comptes, un montant sur chacun', () => {
    const l = exampleLedger();
    for (const t of l.tirelires.filter((x) => x.placement.length === 1)) for (const o of t.openingBalances) expect(o.accountId, t.name).toBe(defaultOpeningAccount(t.placement, P));
    const deux = l.tirelires.filter((t) => t.placement.length > 1);
    expect(deux.map((t) => t.name)).toEqual(['Épargne de précaution']);
    for (const t of deux) expect(t.openingBalances.map((o) => o.accountId)).toEqual(t.placement.map((p) => p.accountId));
    expect(l.tirelires.find((t) => t.id === 'env-vac')!.openingBalances).toEqual([{ accountId: L, amount: euros(1200) }]);
  });

  it('une tirelire qu’une proposition crée : sur le livret si elle y est placée, sur le compte principal sinon', () => {
    const vac = budgetSuggestions().tirelires.find((t) => t.name === 'Vacances')!;
    expect(vac.openingBalance).toBe(euros(400));
    const ids = { id: 'x', newId: () => 'y', openingDate: '2026-01-01', principalId: P };
    expect(suggestedTirelire(vac, { ...ids, compte: (n) => (n === 'Livret A' ? 'mon-livret' : undefined) }).tirelire.openingBalances).toEqual([{ accountId: 'mon-livret', amount: euros(400) }]);
    expect(suggestedTirelire(vac, { ...ids, compte: () => undefined }).tirelire.openingBalances).toEqual([{ accountId: P, amount: euros(400) }]);
  });
});

describe('[niveau 2] #483 · 6 — le format', () => {
  const t = TABLES['tirelires']!;
  const ligne = (opening: string) => ({ name: 'T', placement: '[]', opening_balances: opening, opening_date: '2026-01-01' });

  it('le fichier refuse deux montants sur le même compte, un montant nul, et une valeur qui n’est pas une liste', () => {
    expect(rowProblem(t, 't', ligne('[{"accountId":"acc-livret","amount":100}]'))).toBeUndefined();
    expect(rowProblem(t, 't', ligne('[]'))).toBeUndefined();
    expect(rowProblem(t, 't', ligne('[{"accountId":"a","amount":1},{"accountId":"a","amount":2}]'))).toMatch(/deux fois/);
    expect(rowProblem(t, 't', ligne('[{"accountId":"a","amount":0}]'))).toMatch(/non nul/);
    expect(rowProblem(t, 't', { ...ligne('[]'), opening_balances: 100 })).toBeDefined();
  });

  it('[niveau 0] le dépôt écrit et relit le solde initial par compte tel quel', async () => {
    const s = await LedgerStore.create({ sqlJs: SQL, siteId: 'test' });
    s.upsert('accounts', { id: L, name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01' });
    const opening = [{ accountId: L, amount: euros(400) }, { accountId: P, amount: euros(50) }];
    s.upsert('tirelires', { id: 't', name: 'T', placement: [], openingBalances: opening, openingDate: '2026-01-01' });
    expect(s.load().tirelires.find((x) => x.id === 't')!.openingBalances).toEqual(opening);
  });

  const budget = (opening: unknown, version: number = BUDGET_JSON_VERSION) => ({
    format: BUDGET_JSON_FORMAT,
    version,
    accounts: [
      { id: 'mon-principal', name: 'Courant', kind: 'principal', opening_balance: 0, opening_date: '2026-01-01' },
      { id: L, name: 'Livret', kind: 'epargne', opening_balance: 0, opening_date: '2026-01-01' },
    ],
    tirelires: [{ id: 't', name: 'T', placement: [{ accountId: 'mon-principal', share: { kind: 'variable' } }], opening_balances: opening, opening_date: '2026-01-01' }],
  });

  it('le budget JSON relie les comptes du solde initial comme ceux du placement, le compte principal compris', () => {
    const lu = lireBudgetJson(budget([{ accountId: L, amount: 100 }, { accountId: 'mon-principal', amount: 200 }]));
    expect(lu.ok).toBe(true);
    if (lu.ok) expect(JSON.parse(lu.budget.tables.tirelires![0]!.v['opening_balances'] as string)).toEqual([{ accountId: L, amount: 100 }, { accountId: P, amount: 200 }]);
  });

  it('le budget JSON refuse, avec sa ligne, un compte inconnu ou nommé deux fois, et l’ancienne forme', () => {
    for (const opening of [[{ accountId: 'acc-absent', amount: 100 }], [{ accountId: L, amount: 1 }, { accountId: L, amount: 2 }], 100]) {
      const lu = lireBudgetJson(budget(opening));
      expect(lu.ok, JSON.stringify(opening)).toBe(false);
      if (!lu.ok) expect(lu.problemes[0]).toMatchObject({ table: 'tirelires', id: 't', colonne: 'opening_balances' });
    }
  });

  it('[niveau 1] un budget JSON de la version précédente est refusé en le disant', () => {
    const lu = lireBudgetJson(budget([], BUDGET_JSON_VERSION - 1));
    expect(lu.ok).toBe(false);
    if (!lu.ok) expect(lu.message).toMatch(/version/);
  });
});
