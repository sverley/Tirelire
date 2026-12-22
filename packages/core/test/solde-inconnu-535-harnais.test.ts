/**
 * Harnais d'audit de #535 — « un compte dont l'application ne connaît pas le solde : rien ne se tire
 * du réel sur lui ». Côté cœur ; ce que les écrans en disent (points 2 et 3) est gardé par
 * `apps/web/test/solde-inconnu-535-harnais.test.ts` et `apps/web/test/solde-inconnu-535-section-harnais.test.ts`.
 *
 * Composé après le codage (auditeur.md, étape 2) : les tests du codeur qui tranchent une phrase du
 * « Fait quand », repris de `solde-inconnu-535.test.ts` — qui garde au niveau 4 ceux que je ne retiens
 * pas : les numéros de version (une recopie de réglage), le refus de la version 6 du budget JSON
 * (gardé par `budget-json-v2-harnais`), le compte principal par défaut (gardé ici par la section de
 * l'application). Sont de moi : la relecture du budget JSON compte par compte, le refus qui nomme la
 * ligne et la colonne, le fichier rouvert et le paquet de synchronisation (points 8 et 9).
 *
 * Cas inventé du point 7 (D84) : un compte principal saisi au 31/12/2025, six mois de relevés
 * importés, un virement mensuel de 150 € vers un « Livret » sans solde saisi ni opération importée,
 * rapproché d'un ordre permanent ventilé sur la tirelire « Travaux ».
 *
 * Niveaux (D83), par le besoin couvert :
 * - 0 · l'irréparable : le solde initial d'un compte, saisi (0 compris) ou non saisi, s'écrit et se
 *   relit tel quel dans le budget JSON, le fichier et le paquet (points 8 et 9) — sinon un solde saisi
 *   se perd, ou un 0 que personne n'a saisi s'installe dans les données.
 * - 1 · une promesse tombe : rien ne se tire du réel sur un solde inconnu, et l'application ne le
 *   présente pas comme un fait (principe 1.3, I2 ; points 1, 4, 6, 7, 12) ; les ordres permanents ne
 *   changent pas (D96, U2 ; point 5).
 *
 * Le cas au solde du Livret saisi (dernière puce du point 7) se lit avec les chiffres tranchés dans
 * l'issue le 22/12 (option A) : depuis #533 (son point 6), les virements vus depuis le compte principal
 * comptent sur le Livret, dont le relevé n'est pas importé ; il a 2 900 €, un non affecté nul, aucune
 * tirelire non couverte, et le complément exceptionnel de 1 100 € revient.
 */
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  accountBalance,
  computePlan,
  defaultMainAccount,
  ecrireBudgetJson,
  emptyLedger,
  etatDuProjet,
  euros,
  exportBundle,
  hasKnownBalance,
  importBundle,
  indexLedger,
  LedgerStore,
  lireBudgetJson,
  normalizeLabel,
  principalNetOut,
  principalNetOutLeftAside,
  readAlerts,
  tirelireBalance,
  tirelireComponents,
  unknownBalanceAccounts,
  unknownBalanceProposals,
  type Account,
  type Ledger,
  type Operation,
  type PlannedFlow,
} from '../src/index.js';

const SQL = await initSqlJs();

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
const operationDuLivret = (origin: Operation['origin'], extra: Partial<Operation> = {}): Operation => ({
  id: `op-livret-${origin}`,
  accountId: LIVRET,
  origin,
  date: '2026-03-31',
  label: 'INTERETS',
  normalizedLabel: 'INTERETS',
  amount: euros(12),
  state: 'untreated',
  ...extra,
});

describe('[niveau 1] #535 · point 1. ce qui fait connaître un solde', () => {
  it('sans solde saisi ni opération importée, le solde du Livret est inconnu ; le virement vu depuis le compte principal ne le fait pas connaître', () => {
    const l = cas();
    expect(hasKnownBalance(l, livretDe(l))).toBe(false);
    expect(unknownBalanceAccounts(l).map((a) => a.id)).toEqual([LIVRET]);
  });

  it('un solde saisi, 0 compris, le rend connu', () => {
    for (const montant of [0, euros(2000)]) {
      const l = cas({ openingBalance: montant, openingDate: '2025-12-31' });
      expect(hasKnownBalance(l, livretDe(l)), `solde saisi de ${montant}`).toBe(true);
    }
  });

  it('une opération importée le rend connu, sans solde saisi ; une saisie à la main ou une opération importée retirée, non', () => {
    const base = cas();
    const avec = (op: Operation) => ({ ...base, operations: [...base.operations, op] });
    const importe = avec(operationDuLivret('imported'));
    const saisie = avec(operationDuLivret('manual'));
    const retiree = avec(operationDuLivret('imported', { deletedAt: '2026-04-01T00:00:00.000Z' }));
    expect(hasKnownBalance(importe, livretDe(importe))).toBe(true);
    expect(hasKnownBalance(saisie, livretDe(saisie))).toBe(false);
    expect(hasKnownBalance(retiree, livretDe(retiree))).toBe(false);
  });
});

describe('[niveau 1] #535 · points 4 à 7. le cas du point 7, lu le 15/06/2026', () => {
  const inconnu = cas();
  const connu = cas(SAISI);
  const pInconnu = computePlan(inconnu, LECTURE);
  const pConnu = computePlan(connu, LECTURE);
  const tInconnu = pInconnu.transfers.find((t) => t.accountId === LIVRET)!;
  const tConnu = pConnu.transfers.find((t) => t.accountId === LIVRET)!;

  it('point 4 : le Livret est au solde inconnu, avec une proposition ; aucun complément, aucune tirelire non couverte, aucun non affecté à rapatrier, aucun écart qui le touche', () => {
    expect(pInconnu.unknownBalances).toEqual([LIVRET]);
    expect(unknownBalanceProposals(inconnu, pInconnu)).toEqual([LIVRET]);
    expect(tInconnu.exceptional).toBe(0);
    expect(tInconnu.surplus).toBe(0);
    expect(tInconnu.orders.every((o) => o.exceptional === 0)).toBe(true);
    expect(pInconnu.gaps.some((g) => g.fromAccountId === LIVRET || g.toAccountId === LIVRET)).toBe(false);
  });

  it('« Travaux » a le même solde et les mêmes composantes dans les deux cas, dont 2 900 € sur le Livret', () => {
    const a = indexLedger(inconnu);
    const b = indexLedger(connu);
    const ta = a.tireliresById.get(TRAVAUX)!;
    const tb = b.tireliresById.get(TRAVAUX)!;
    expect(tirelireComponents(ta, a, LECTURE).get(LIVRET)).toBe(euros(2900));
    expect([...tirelireComponents(ta, a, LECTURE)]).toEqual([...tirelireComponents(tb, b, LECTURE)]);
    expect(tirelireBalance(ta, a, LECTURE)).toBe(tirelireBalance(tb, b, LECTURE));
  });

  it('point 5 : l’ordre demandé, l’ordre proposé, l’écart signalé avec l’ordre de 150 € et la part permanente qui reste à virer sont ceux du cas au solde saisi', () => {
    expect(tInconnu.permanent).toBe(tConnu.permanent);
    expect(tInconnu.permanent).toBeGreaterThan(0);
    expect(tInconnu.breakdown).toEqual(tConnu.breakdown);
    expect(tInconnu.proposal).toEqual(tConnu.proposal);
    expect(tInconnu.bankOrder).toEqual(tConnu.bankOrder);
    expect(tInconnu.bankOrder?.amount).toBe(euros(150));
    expect(tInconnu.bankOrder?.signaled).toBe(true);
    expect(tInconnu.standing).toBe(tConnu.standing);
    expect(tInconnu.standing).toBeGreaterThan(0);
    expect(tInconnu.orders.map((o) => [o.tirelireId, o.standing])).toEqual(tConnu.orders.filter((o) => o.standing !== 0).map((o) => [o.tirelireId, o.standing]));
    const ordres = (p: typeof pInconnu) => p.warnings.filter((w) => w.code === 'bankOrderDrift' || w.code === 'bankOrderPartDrift');
    expect(ordres(pInconnu)).toEqual(ordres(pConnu));
  });

  it('point 6 : le total net compte la part permanente qui reste à virer vers le Livret, sans complément, et nomme le Livret', () => {
    expect(tInconnu.net).toBe(tInconnu.standing);
    expect(principalNetOut(pInconnu)).toBe(pInconnu.transfers.reduce((s, t) => s + t.standing + t.settlement, 0));
    expect(principalNetOutLeftAside(inconnu, pInconnu)).toEqual([LIVRET]);
    expect(principalNetOutLeftAside(connu, pConnu)).toEqual([]);
  });

  it('point 7 : le même cas au solde du Livret saisi à 2 000 € au 31/12/2025 : solde connu de 2 900 €, non affecté nul, aucune tirelire non couverte, et le complément exceptionnel de 1 100 € revient', () => {
    expect(pConnu.unknownBalances).toBeUndefined();
    expect(accountBalance(livretDe(connu), connu, LECTURE)).toBe(euros(2900));
    // Non affecté (positif) et « Tirelires non couvertes par le solde » (négatif) se lisent sur `surplus`.
    expect(tConnu.surplus).toBe(0);
    expect(tConnu.exceptional).toBe(euros(1100));
    expect(principalNetOut(pConnu)).toBeGreaterThan(principalNetOut(pInconnu));
  });

  it('point 7 : une seule opération du Livret importée, sans solde saisi, rend elle aussi son solde connu', () => {
    const l = { ...inconnu, operations: [...inconnu.operations, operationDuLivret('imported', { date: '2026-01-05', amount: euros(150) })] };
    expect(computePlan(l, LECTURE).unknownBalances).toBeUndefined();
  });
});

describe('[niveau 1] #535 · point 4. le compte principal au solde inconnu, et le manque', () => {
  it('rien de tiré du réel ne part du compte principal au solde inconnu, et l’alerte d’un non affecté négatif ne se dit pas', () => {
    const l = cas(SAISI);
    const principal = l.accounts.find((a) => a.id === PRINCIPAL)!;
    delete principal.openingBalance;
    delete principal.openingDate;
    // Ses relevés deviennent des saisies : ni solde saisi, ni import.
    l.operations = l.operations.map((o) => ({ ...o, origin: 'manual' as const }));
    const p = computePlan(l, LECTURE);
    expect(p.unknownBalances).toEqual([PRINCIPAL]);
    expect(p.transfers.every((t) => t.exceptional === 0 && t.surplus === 0)).toBe(true);
    expect(p.warnings.some((w) => w.code === 'principalOverdrawn')).toBe(false);
    expect(principalNetOutLeftAside(l, p)).toEqual([PRINCIPAL]);
  });

  it('dans une période à venir, le solde prévu du Livret est inconnu, sans manque ni alerte', () => {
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

describe('[niveau 1] #535 · point 12. rien ne change ailleurs', () => {
  it('un projet dont chaque compte a un solde saisi n’a aucun compte au solde inconnu, et son plan garde son complément', () => {
    // Un solde saisi de 0 : les virements du compte principal comptent aussi sur le Livret, dont le
    // relevé n'est pas importé (#533), et SAISI le porterait juste à ce que Travaux y a.
    const l = cas({ openingBalance: 0, openingDate: '2025-12-31' });
    const p = computePlan(l, LECTURE);
    expect(unknownBalanceAccounts(l)).toEqual([]);
    expect(p.unknownBalances).toBeUndefined();
    expect(principalNetOutLeftAside(l, p)).toEqual([]);
    expect(p.transfers.find((t) => t.accountId === LIVRET)!.surplus).toBeLessThan(0);
  });
});

/** Les comptes du budget, par identifiant : leurs valeurs telles que le budget JSON les porte. */
const comptesDuBudget = (b: { tables: { accounts?: Array<{ id: string; v: Record<string, unknown> }> } }) =>
  Object.fromEntries((b.tables.accounts ?? []).map((r) => [r.id, r.v]));

describe('[niveau 0] #535 · point 8. le budget JSON', () => {
  it('un compte sans solde saisi s’écrit sans opening_balance ni opening_date ; un 0 saisi s’écrit 0 ; relire redonne les mêmes comptes', () => {
    const formes: Array<Partial<Pick<Account, 'openingBalance' | 'openingDate'>>> = [{}, { openingBalance: 0, openingDate: '2025-12-31' }, SAISI];
    for (const livret of formes) {
      const l = cas(livret);
      const json = ecrireBudgetJson(l) as { accounts: Array<Record<string, unknown>> };
      const ecrit = json.accounts.find((a) => a['id'] === LIVRET)!;
      if (livret.openingBalance === undefined) {
        expect('opening_balance' in ecrit).toBe(false);
        expect('opening_date' in ecrit).toBe(false);
      } else {
        expect(ecrit['opening_balance']).toBe(livret.openingBalance);
        expect(ecrit['opening_date']).toBe(livret.openingDate);
      }
      const relu = lireBudgetJson(JSON.parse(JSON.stringify(json)));
      expect(relu.ok ? [] : relu.problemes).toEqual([]);
      if (relu.ok) expect(comptesDuBudget(relu.budget)).toEqual(comptesDuBudget(etatDuProjet(l)));
    }
  });

  it('l’une sans l’autre refuse le budget, en nommant la ligne et la colonne ; null vaut absent', () => {
    const json = ecrireBudgetJson(cas(SAISI)) as Record<string, unknown> & { accounts: Array<Record<string, unknown>> };
    for (const retiree of ['opening_balance', 'opening_date']) {
      for (const forme of ['absente', 'null'] as const) {
        const copie = structuredClone(json);
        const ligne = copie.accounts.find((a) => a['id'] === LIVRET)!;
        if (forme === 'absente') delete ligne[retiree];
        else ligne[retiree] = null;
        const r = lireBudgetJson(copie);
        expect(r.ok, `${retiree} ${forme}`).toBe(false);
        if (!r.ok) expect(r.problemes.some((p) => p.table === 'accounts' && p.id === LIVRET && /^opening_(balance|date)$/.test(p.colonne ?? ''))).toBe(true);
      }
    }
    const nuls = structuredClone(json);
    Object.assign(nuls.accounts.find((a) => a['id'] === LIVRET)!, { opening_balance: null, opening_date: null });
    const r = lireBudgetJson(nuls);
    expect(r.ok ? [] : r.problemes).toEqual([]);
  });
});

describe('[niveau 0] #535 · point 9. le fichier et la synchronisation', () => {
  const avecComptes = (s: LedgerStore) => {
    s.upsert('accounts', { id: 'acc-vide', name: 'Livret vide', kind: 'epargne' });
    s.upsert('accounts', { id: 'acc-zero', name: 'Livret à zéro', kind: 'epargne', openingBalance: 0, openingDate: '2025-12-31' });
  };
  const compte = (s: LedgerStore, id: string) => s.load().accounts.find((a) => a.id === id)!;

  it('le fichier écrit puis rouvert, vérifié, garde un solde non saisi non saisi et un 0 saisi à 0', async () => {
    const s = await LedgerStore.create({ sqlJs: SQL, siteId: 'ecrivain' });
    avecComptes(s);
    const rouvert = await LedgerStore.create({ sqlJs: SQL, bytes: s.export(), verifier: true, siteId: 'lecteur' });
    const vide = compte(rouvert, 'acc-vide');
    expect('openingBalance' in vide || 'openingDate' in vide).toBe(false);
    expect(compte(rouvert, 'acc-zero')).toMatchObject({ openingBalance: 0, openingDate: '2025-12-31' });
  });

  it('le solde initial voyage avec sa ligne : saisi, puis vidé, il arrive vidé sur l’autre instance', async () => {
    const a = await LedgerStore.create({ sqlJs: SQL, siteId: 'a' });
    const b = await LedgerStore.create({ sqlJs: SQL, siteId: 'b' });
    avecComptes(a);
    importBundle(b, exportBundle(a));
    expect(compte(b, 'acc-zero')).toMatchObject({ openingBalance: 0, openingDate: '2025-12-31' });
    const { openingBalance: _b, openingDate: _d, ...sansSolde } = compte(a, 'acc-zero');
    a.upsert('accounts', sansSolde);
    importBundle(b, exportBundle(a, b.getKnowledge()));
    const recu = compte(b, 'acc-zero');
    expect('openingBalance' in recu || 'openingDate' in recu).toBe(false);
  });
});
