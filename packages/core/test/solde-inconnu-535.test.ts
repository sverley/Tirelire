/**
 * Tests du codeur de #535 — « un compte dont l'application ne connaît pas le solde : rien ne se tire
 * du réel sur lui ». Cas inventé du point 7 (D84) : un compte principal saisi au 31/12/2025, six mois
 * de relevés importés, un virement mensuel de 150 € vers un « Livret » dont ni le solde n'est saisi ni
 * une opération importée, rapproché d'un ordre permanent ventilé sur la tirelire « Travaux ».
 *
 * Chaque `describe` reprend un point du « Fait quand » sous son numéro.
 */
import { describe, expect, it } from 'vitest';
import {
  computePlan,
  defaultMainAccount,
  ecrireBudgetJson,
  emptyLedger,
  euros,
  hasKnownBalance,
  hasOpeningBalance,
  indexLedger,
  lireBudgetJson,
  normalizeLabel,
  principalNetOut,
  principalNetOutLeftAside,
  readAlerts,
  rowProblem,
  TABLES,
  tirelireBalance,
  tirelireComponents,
  unknownBalanceAccounts,
  unknownBalanceProposals,
  BUDGET_JSON_VERSION,
  FORMAT_VERSION,
  type Account,
  type Ledger,
  type Operation,
  type PlannedFlow,
} from '../src/index.js';

const PRINCIPAL = 'acc-principal';
const LIVRET = 'acc-livret';
const TRAVAUX = 'env-travaux';
const LECTURE = '2026-06-15';
const LIBELLE = 'VIR PERMANENT LIVRET';

const ORDRE: PlannedFlow = {
  id: 'flow-livret',
  name: 'Virement Livret',
  kind: 'transfer',
  amount: euros(-150),
  accountId: PRINCIPAL,
  counterpartAccountId: LIVRET,
  periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-05' },
  dateWindowDays: 3,
  labelPattern: 'LIVRET',
  action: { allocation: [{ tirelireId: TRAVAUX, share: { kind: 'fixed', amount: euros(-150) } }] },
};

function virement(mois: number): { op: Operation; part: Ledger['subOperations'][number] } {
  const date = `2026-0${mois}-05`;
  const id = `op-vir-${mois}`;
  return {
    op: {
      id,
      accountId: PRINCIPAL,
      origin: 'imported',
      date,
      label: LIBELLE,
      normalizedLabel: normalizeLabel(LIBELLE),
      amount: euros(-150),
      state: 'reconciled',
      plannedFlowId: ORDRE.id,
      plannedDate: date,
      transferAccountId: LIVRET,
    },
    part: { id: `${id}:part-0`, operationId: id, tirelireId: TRAVAUX, share: { kind: 'fixed', amount: euros(-150) } },
  };
}

/** Le cas du point 7 ; `livret` remplace ce que le compte « Livret » porte de son solde initial. */
function cas(livret: Partial<Pick<Account, 'openingBalance' | 'openingDate'>> = {}): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ ...defaultMainAccount(), openingBalance: euros(5000), openingDate: '2025-12-31' }, { id: LIVRET, name: 'Livret', kind: 'epargne', ...livret });
  l.tirelires.push({ id: TRAVAUX, name: 'Travaux', placement: [{ accountId: LIVRET, share: { kind: 'variable' } }], openingBalances: [{ accountId: LIVRET, amount: euros(2000) }], openingDate: '2026-01-01' });
  l.needs.push({ id: 'need-travaux', tirelireId: TRAVAUX, kind: 'recurring', amount: euros(400), periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, priority: 20 });
  l.plannedFlows.push(
    { id: 'flow-salaire', name: 'Salaire', kind: 'income', amount: euros(3000), accountId: PRINCIPAL, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, dateWindowDays: 3 },
    ORDRE,
  );
  for (let m = 1; m <= 6; m++) {
    const { op, part } = virement(m);
    l.operations.push(op);
    l.subOperations.push(part);
  }
  return l;
}

const livretDe = (l: Ledger) => l.accounts.find((a) => a.id === LIVRET)!;
const SAISI = { openingBalance: euros(2000), openingDate: '2025-12-31' };

describe('[niveau 4] #535 · point 1. ce qui fait connaître un solde', () => {
  it('[niveau 4] sans solde saisi ni opération importée, le solde du Livret est inconnu ; le virement vu depuis le compte principal ne le fait pas connaître', () => {
    const l = cas();
    expect(hasKnownBalance(l, livretDe(l))).toBe(false);
    expect(unknownBalanceAccounts(l).map((a) => a.id)).toEqual([LIVRET]);
  });

  it('[niveau 4] un solde saisi, 0 compris, le rend connu', () => {
    for (const montant of [0, euros(2000)]) {
      const l = cas({ openingBalance: montant, openingDate: '2025-12-31' });
      expect(hasKnownBalance(l, livretDe(l))).toBe(true);
    }
  });

  it('[niveau 4] une opération importée le rend connu, sans solde saisi ; une saisie à la main, non', () => {
    const base = cas();
    const op = (origin: Operation['origin']): Operation => ({ id: `op-${origin}`, accountId: LIVRET, origin, date: '2026-03-31', label: 'INTERETS', normalizedLabel: 'INTERETS', amount: euros(12), state: 'untreated' });
    const importe = { ...base, operations: [...base.operations, op('imported')] };
    const saisie = { ...base, operations: [...base.operations, op('manual')] };
    expect(hasKnownBalance(importe, livretDe(importe))).toBe(true);
    expect(hasKnownBalance(saisie, livretDe(saisie))).toBe(false);
  });

  it('[niveau 4] une opération importée retirée ne le fait plus connaître', () => {
    const base = cas();
    const op: Operation = { id: 'op-retiree', accountId: LIVRET, origin: 'imported', date: '2026-03-31', label: 'INTERETS', normalizedLabel: 'INTERETS', amount: euros(12), state: 'untreated', deletedAt: '2026-04-01T00:00:00.000Z' };
    const l = { ...base, operations: [...base.operations, op] };
    expect(hasKnownBalance(l, livretDe(l))).toBe(false);
  });
});

describe('[niveau 4] #535 · points 4 à 7. le cas du point 7, lu le 15/06/2026', () => {
  const inconnu = cas();
  const connu = cas(SAISI);
  const pInconnu = computePlan(inconnu, LECTURE);
  const pConnu = computePlan(connu, LECTURE);
  const tInconnu = pInconnu.transfers.find((t) => t.accountId === LIVRET)!;
  const tConnu = pConnu.transfers.find((t) => t.accountId === LIVRET)!;

  it('[niveau 4] le Livret se lit au solde inconnu, avec une proposition : aucun complément, aucune tirelire non couverte, aucun non affecté à rapatrier', () => {
    expect(pInconnu.unknownBalances).toEqual([LIVRET]);
    expect(unknownBalanceProposals(inconnu, pInconnu)).toEqual([LIVRET]);
    expect(tInconnu.exceptional).toBe(0);
    expect(tInconnu.surplus).toBe(0);
    expect(tInconnu.orders.every((o) => o.exceptional === 0)).toBe(true);
    expect(pInconnu.gaps.some((g) => g.fromAccountId === LIVRET || g.toAccountId === LIVRET)).toBe(false);
  });

  it('[niveau 4] « Travaux » a le même solde et les mêmes composantes dans les deux cas, dont 2 900 € sur le Livret', () => {
    for (const l of [inconnu, connu]) {
      const idx = indexLedger(l);
      const t = idx.tireliresById.get(TRAVAUX)!;
      expect(tirelireComponents(t, idx, LECTURE).get(LIVRET)).toBe(euros(2900));
    }
    const a = indexLedger(inconnu);
    const b = indexLedger(connu);
    expect(tirelireBalance(a.tireliresById.get(TRAVAUX)!, a, LECTURE)).toBe(tirelireBalance(b.tireliresById.get(TRAVAUX)!, b, LECTURE));
    expect([...tirelireComponents(a.tireliresById.get(TRAVAUX)!, a, LECTURE)]).toEqual([...tirelireComponents(b.tireliresById.get(TRAVAUX)!, b, LECTURE)]);
  });

  it('[niveau 4] point 5 : l’ordre demandé, l’ordre proposé, l’écart signalé avec l’ordre de 150 € et la part permanente qui reste à virer sont ceux du cas au solde saisi', () => {
    expect(tInconnu.permanent).toBe(tConnu.permanent);
    expect(tInconnu.breakdown).toEqual(tConnu.breakdown);
    expect(tInconnu.proposal).toEqual(tConnu.proposal);
    expect(tInconnu.bankOrder).toEqual(tConnu.bankOrder);
    expect(tInconnu.bankOrder?.amount).toBe(euros(150));
    expect(tInconnu.bankOrder?.signaled).toBe(true);
    expect(tInconnu.standing).toBe(tConnu.standing);
    expect(tInconnu.orders.map((o) => [o.tirelireId, o.standing])).toEqual(tConnu.orders.filter((o) => o.standing !== 0).map((o) => [o.tirelireId, o.standing]));
    const ordres = (p: typeof pInconnu) => p.warnings.filter((w) => w.code === 'bankOrderDrift' || w.code === 'bankOrderPartDrift');
    expect(ordres(pInconnu)).toEqual(ordres(pConnu));
  });

  it('[niveau 4] point 6 : le total net compte la part permanente qui reste à virer vers le Livret, et nomme le Livret', () => {
    expect(principalNetOut(pInconnu)).toBe(pInconnu.transfers.reduce((s, t) => s + t.standing + t.settlement, 0));
    expect(tInconnu.net).toBe(tInconnu.standing);
    expect(principalNetOutLeftAside(inconnu, pInconnu)).toEqual([LIVRET]);
    expect(principalNetOutLeftAside(connu, pConnu)).toEqual([]);
  });

  /*
   * Le point 7 dit aussi « solde connu de 2 900 €, non affecté nul, aucune tirelire non couverte » :
   * ce serait compter sur le Livret les virements vus depuis le compte principal, sans leur autre côté,
   * ce que le solde d'un compte ne fait pas (D04, D88). Hypothèse écrite dans l'issue : le solde du
   * Livret saisi reste son solde initial et ses propres opérations ; ce test ne vérifie que ce que le
   * besoin change — le solde connu, et le complément qui revient.
   */
  it('[niveau 4] le même cas au solde saisi à 2 000 € : solde connu, le complément revient', () => {
    expect(pConnu.unknownBalances).toBeUndefined();
    expect(tConnu.exceptional).toBeGreaterThan(0);
  });

  it('[niveau 4] une seule opération du Livret importée, sans solde saisi, rend elle aussi son solde connu', () => {
    const op: Operation = { id: 'op-livret', accountId: LIVRET, origin: 'imported', date: '2026-01-05', label: 'VIR RECU', normalizedLabel: 'VIR RECU', amount: euros(150), state: 'untreated' };
    const l = { ...inconnu, operations: [...inconnu.operations, op] };
    const p = computePlan(l, LECTURE);
    expect(p.unknownBalances).toBeUndefined();
  });
});

describe('[niveau 4] #535 · point 4. le compte principal au solde inconnu', () => {
  it('[niveau 4] rien de tiré du réel ne part de lui, et l’alerte d’un non affecté négatif ne se dit pas', () => {
    const l = cas(SAISI);
    const principal = l.accounts.find((a) => a.id === PRINCIPAL)!;
    delete principal.openingBalance;
    delete principal.openingDate;
    // Ses relevés retirés : ni solde saisi, ni import.
    l.operations = l.operations.map((o) => ({ ...o, origin: 'manual' as const }));
    const p = computePlan(l, LECTURE);
    expect(p.unknownBalances).toEqual([PRINCIPAL]);
    expect(p.transfers.every((t) => t.exceptional === 0 && t.surplus === 0)).toBe(true);
    expect(p.warnings.some((w) => w.code === 'principalOverdrawn')).toBe(false);
    expect(principalNetOutLeftAside(l, p)).toEqual([PRINCIPAL]);
  });
});

describe('[niveau 4] #535 · point 4. aucun manque sur un compte au solde inconnu', () => {
  it('[niveau 4] dans une période à venir, le solde prévu du Livret est inconnu, sans manque ni alerte', () => {
    const l = cas();
    // Un prélèvement prévu sur le Livret ferait passer un solde parti de zéro sous zéro.
    l.plannedFlows.push({ id: 'flow-frais', name: 'Frais', kind: 'fixedCharge', amount: euros(-80), accountId: LIVRET, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-07-10' }, dateWindowDays: 3 });
    const p = computePlan(l, '2026-07-01', LECTURE);
    const a = p.forecast!.accounts.find((x) => x.id === LIVRET)!;
    expect(a.unknownBalance).toBe(true);
    expect(a.shortfall).toBeUndefined();
    const alertes = readAlerts(l, { today: LECTURE, from: '2026-07-01' }, ['forecastShortfall']);
    expect(alertes.some((x) => 'accountId' in x && x.accountId === LIVRET)).toBe(false);
  });
});

describe('[niveau 4] #535 · point 12. rien ne change ailleurs', () => {
  it('[niveau 4] un projet dont chaque compte a un solde saisi ne porte aucun compte au solde inconnu', () => {
    const l = cas(SAISI);
    expect(computePlan(l, LECTURE).unknownBalances).toBeUndefined();
  });
});

describe('[niveau 4] #535 · points 2, 8 et 9. le solde initial non saisi, dans les formats', () => {
  it('[niveau 4] le compte principal naît sans solde saisi', () => {
    expect(hasOpeningBalance(defaultMainAccount())).toBe(false);
  });

  it('[niveau 4] le budget JSON passe à la version 7, le fichier à la version 10', () => {
    expect(BUDGET_JSON_VERSION).toBe(7);
    expect(FORMAT_VERSION).toBe(10);
  });

  it('[niveau 4] le budget JSON n’écrit ni opening_balance ni opening_date pour un compte sans solde saisi, et se relit tel quel', () => {
    const l = cas();
    const json = ecrireBudgetJson(l) as { accounts: Array<Record<string, unknown>> };
    const livret = json.accounts.find((a) => a['id'] === LIVRET)!;
    expect('opening_balance' in livret).toBe(false);
    expect('opening_date' in livret).toBe(false);
    const relu = lireBudgetJson(json);
    expect(relu.ok ? [] : relu.problemes).toEqual([]);
  });

  it('[niveau 4] un 0 écrit est un solde saisi de 0', () => {
    const l = cas({ openingBalance: 0, openingDate: '2025-12-31' });
    const json = ecrireBudgetJson(l) as { accounts: Array<Record<string, unknown>> };
    expect(json.accounts.find((a) => a['id'] === LIVRET)!['opening_balance']).toBe(0);
  });

  it('[niveau 4] l’une sans l’autre refuse le budget, avec la ligne et la colonne', () => {
    const json = ecrireBudgetJson(cas(SAISI)) as Record<string, unknown> & { accounts: Array<Record<string, unknown>> };
    for (const retiree of ['opening_balance', 'opening_date']) {
      const copie = structuredClone(json);
      delete copie.accounts.find((a) => a['id'] === LIVRET)![retiree];
      const r = lireBudgetJson(copie);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message).toMatch(/accounts\.opening_(balance|date)/);
    }
  });

  it('[niveau 4] la version précédente du budget JSON est refusée en le disant', () => {
    const json = { ...(ecrireBudgetJson(cas(SAISI)) as Record<string, unknown>), version: 6 };
    const r = lireBudgetJson(json);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/version/);
  });

  it('[niveau 4] le fichier refuse un solde sans date, et une date sans solde', () => {
    expect(rowProblem(TABLES.accounts!, LIVRET, { id: LIVRET, name: 'Livret', kind: 'epargne', opening_balance: 100, opening_date: null })).toMatch(/opening_balance/);
    expect(rowProblem(TABLES.accounts!, LIVRET, { id: LIVRET, name: 'Livret', kind: 'epargne', opening_balance: null, opening_date: '2026-01-01' })).toMatch(/opening_date/);
    expect(rowProblem(TABLES.accounts!, LIVRET, { id: LIVRET, name: 'Livret', kind: 'epargne', opening_balance: null, opening_date: null })).toBeUndefined();
  });
});
