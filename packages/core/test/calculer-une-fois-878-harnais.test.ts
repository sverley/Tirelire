/**
 * Harnais d'audit de #878 : ce que le cœur garde en mémoire ne rend jamais un état précédent (points 1, 4 et 5), et
 * ne croît pas avec le nombre de périodes vues (point 6).
 * Repris des tests du codeur, complétés de ce qui s'écrit dans le fichier, de la réception d'un autre appareil et de
 * suites de gestes tirées au hasard. L'attendu est toujours ce que rend un grand livre neuf, au même contenu, que rien
 * n'a encore lu. Témoins vus rouges : sans comparer le contenu, sans les réglages, sans les comptes, sans la date.
 */
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import initSqlJs from 'sql.js';
import { afterEach, describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS,
  LedgerStore,
  REPORT_PATTERNS,
  addDays,
  bilanPeriods,
  budgetPeriodContaining,
  computePlan,
  euros,
  exampleLedger,
  occurrenceProposals,
  operationsAsRead,
  readAlerts,
  readBuffers,
  readBudgetAhead,
  readDurationTotals,
  readPlanScreenWarnings,
  readReport,
  readReviewAlerts,
  readSituation,
  readToAdjust,
  transferDoubts,
  type ISODate,
  type Ledger,
  type Operation,
} from '../src/index.js';
import { copiesByOperation, lectureUnie } from '../src/copies.js';

const SQL = await initSqlJs();

const JOUR: ISODate = '2026-10-20';
const neuf = (l: Ledger): Ledger => structuredClone(l);

/** L'exemple, avec ce que des relevés y apportent : un ordre exécuté, un retour qui se propose, une copie d'une autre source. */
function decor(): Ledger {
  const l = neuf(exampleLedger());
  const importee = (id: string, date: ISODate, amount: number, label: string, plus: Partial<Operation> = {}): Operation => ({ id, date, amount, label, normalizedLabel: label.toLowerCase(), accountId: 'acc-principal', origin: 'imported', state: 'untreated', ...plus });
  l.accounts.find((a) => a.id === 'acc-livret')!.accountNumber = '00012345678';
  l.operations.push(
    importee('imp-1', '2026-09-30', euros(-43), 'CARTE EPICERIE DU LAC'),
    importee('imp-2', '2026-10-02', euros(-61), 'CARTE EPICERIE DU LAC'),
    importee('imp-3', '2026-10-05', euros(150), 'VIR DE 00012345678'),
    importee('imp-4', '2026-10-06', euros(-61), 'PAIEMENT EPICERIE', { resumedOperationId: 'imp-2' }),
  );
  return l;
}

/** Ce que le Bilan, le Plan et le rapport lisent, chaque patron avec un périmètre. */
const lire = (l: Ledger, t: ISODate) => {
  const periodes = bilanPeriods(l, t);
  return {
    aAjuster: readToAdjust(l, t),
    situations: periodes.map((p) => readSituation(l, p, t)),
    plan: computePlan(l, t),
    budget: readBudgetAhead(l, t, 6),
    signale: readReviewAlerts(l, t, 6, true),
    avertissements: readPlanScreenWarnings(l, t),
    alertes: readAlerts(l, { today: t, count: 2 }),
    matelas: readBuffers(l, t),
    totaux: readDurationTotals(l, periodes, t),
    rapports: REPORT_PATTERNS.map((p) => readReport(l, { ...p, scope: { tirelires: l.tirelires.slice(0, 2).map((x) => x.id) } }, t)),
    doutes: transferDoubts(l),
    lues: operationsAsRead(l),
    unies: lectureUnie(l),
    copies: copiesByOperation(l),
    propositions: occurrenceProposals(l),
  };
};

// Rend la main à Vitest entre deux tests : sans elle, le fichier calcule d'une traite, et au-delà de 60 s Vitest
// croit son processus perdu (« Timeout calling "onTaskUpdate" »), tous les tests étant verts.
afterEach(() => new Promise<void>((r) => void setImmediate(r)));

describe('#878 · point 4, jamais un chiffre d’avant', () => {
  it('les lectures rendent ce que rend un grand livre neuf, dans tout ordre et à toute date, sans rien modifier [niveau 2]', () => {
    const l = decor();
    const avant = JSON.stringify(l);
    for (const t of [JOUR, '2026-11-30', '2026-09-03', JOUR]) expect(lire(l, t), t).toEqual(lire(neuf(l), t));
    expect(JSON.stringify(l)).toBe(avant);
  });

  const CHANGEMENTS: Array<[string, (l: Ledger) => void]> = [
    ['le montant d’un besoin', (l) => void (l.needs.find((n) => n.kind === 'recurring')!.amount! += euros(37))],
    ['un besoin retiré', (l) => void (l.needs.find((n) => n.kind === 'dueDate')!.deletedAt = '2026-10-01')],
    ['un besoin ajouté', (l) => void l.needs.push({ ...l.needs.find((n) => n.kind === 'recurring')!, id: 'neuf', amount: euros(80) })],
    ['le montant d’un flux', (l) => void (l.plannedFlows.find((f) => f.kind === 'income')!.amount += euros(90))],
    ['le motif d’un flux', (l) => void (l.plannedFlows.find((f) => f.kind === 'fixedCharge')!.labelPattern = 'epicerie')],
    ['le placement d’une tirelire', (l) => void l.tirelires.find((e) => e.placement.length)!.placement.splice(0)],
    ['le solde de départ d’un compte', (l) => void (l.accounts[0]!.openingBalance! += euros(500))],
    ['le numéro d’un compte', (l) => void delete l.accounts.find((a) => a.id === 'acc-livret')!.accountNumber],
    ['le montant d’une opération', (l) => void (l.operations.find((o) => o.id === 'imp-1')!.amount -= euros(900))],
    ['le libellé d’une opération', (l) => void Object.assign(l.operations.find((o) => o.id === 'imp-3')!, { label: 'CHEQUE', normalizedLabel: 'cheque' })],
    ['une opération désignée virement', (l) => void Object.assign(l.operations.find((o) => o.id === 'imp-1')!, { transferAccountId: 'acc-livret', state: 'reconciled' })],
    ['une copie qui ne l’est plus', (l) => void delete l.operations.find((o) => o.id === 'imp-4')!.resumedOperationId],
    ['une opération classée', (l) => void l.subOperations.push({ id: 'part', operationId: 'imp-1', tirelireId: l.tirelires[0]!.id, share: { kind: 'variable' } } as Ledger['subOperations'][number])],
    ['un réglage', (l) => void (l.settings.principalCushion += euros(4000))],
    ['le jour où commence la période', (l) => void (l.settings.periodStartDay = 5)],
    ['l’ordre des opérations', (l) => void l.operations.reverse()],
    ['un tableau remplacé', (l) => void (l.needs = l.needs.slice(1))],
  ];
  it.each(CHANGEMENTS)('%s, changé sur place entre deux lectures, se relit [niveau 2]', (_, changer) => {
    const l = decor();
    const avant = structuredClone(lire(l, JOUR));
    changer(l);
    const apres = lire(l, JOUR);
    expect(apres).toEqual(lire(neuf(l), JOUR));
    expect(apres).not.toEqual(avant);
  });

  it('une simulation, et le grand livre d’où elle part, se lisent chacun pour ce qu’ils sont [niveau 2]', () => {
    const l = decor();
    const plan = computePlan(l, JOUR);
    for (let i = 1; i <= 20; i++) {
      const simule: Ledger = { ...l, needs: l.needs.map((n) => (n.kind === 'recurring' ? { ...n, amount: n.amount! + euros(i) } : n)) };
      expect(computePlan(simule, JOUR)).toEqual(computePlan(neuf(simule), JOUR));
    }
    expect(computePlan(l, JOUR)).toEqual(plan);
  });

  it('après chaque écriture dans le fichier et chaque réception, sur les deux appareils ; lire n’y écrit rien (point 5) [niveau 2]', async () => {
    const a = await LedgerStore.create({ sqlJs: SQL, siteId: 'appareil-a' });
    const debut = decor();
    for (const cle of LEDGER_KEYS) for (const r of debut[cle]) a.upsert(cle, r as never);
    const b = await LedgerStore.create({ sqlJs: SQL, siteId: 'appareil-b', bytes: a.export() });
    const montre = (s: LedgerStore) => {
      const l = s.load();
      const avant = s.export();
      const lireVite = (x: Ledger) => [readToAdjust(x, JOUR), computePlan(x, JOUR), readSituation(x, bilanPeriods(x, JOUR)[0]!, JOUR), operationsAsRead(x)];
      const lu = structuredClone(lireVite(l));
      expect(lu).toEqual(lireVite(neuf(l)));
      expect(s.export()).toEqual(avant);
      return lu;
    };
    const un = (l: Ledger, id: string) => l.operations.find((o) => o.id === id)!;
    const ecritures: Array<(s: LedgerStore) => void> = [
      (s) => s.upsert('operations', { ...un(s.load(), 'imp-1'), id: 'imp-5', date: '2026-10-12' }),
      (s) => s.upsert('subOperations', { id: 'part', operationId: 'imp-5', categoryId: s.load().categories.find((c) => c.nature === 'expense')!.id, tirelireId: s.load().tirelires[0]!.id, share: { kind: 'variable' } }),
      (s) => s.upsert('needs', { ...s.load().needs.find((n) => n.kind === 'recurring')!, amount: euros(333) }),
      (s) => s.setSetting('principalCushion', euros(4321)),
    ];
    let vu = montre(a);
    let recu = montre(b);
    for (const [i, ecrire] of ecritures.entries()) {
      ecrire(a);
      const apres = montre(a);
      expect(apres, `écriture ${i}`).not.toEqual(vu);
      vu = apres;
      b.receive(a.rowsNewerThan(b.getKnowledge()), { senderKnowledge: a.getKnowledge() });
      const chezB = montre(b);
      expect(chezB, `réception ${i}`).not.toEqual(recu);
      recu = chezB;
    }
    a.close();
    b.close();
  });

  it('des suites de changements sur place, de simulations et de lectures, tirées au hasard, rendent toujours ce que rend un grand livre neuf [niveau 2]', () => {
    let graine = 878;
    const hasard = (n: number) => (graine = (graine * 48271) % 2147483647) % n;
    const parmi = <T>(x: readonly T[]): T => x[hasard(x.length)]!;
    const changer = (l: Ledger) => {
      const table = l[parmi(LEDGER_KEYS)] as unknown as Array<Record<string, unknown>>;
      const ligne = table.length ? parmi(table) : undefined;
      if (!ligne) return;
      const montants = Object.keys(ligne).filter((k) => typeof ligne[k] === 'number');
      const facultatifs = ['deletedAt', 'resumedOperationId', 'transferAccountId', 'plannedFlowId', 'accountNumber', 'labelPattern'].filter((k) => k in ligne);
      const gestes = [
        () => void (montants.length && (ligne[parmi(montants)] = euros(1 + hasard(400)))),
        () => void (facultatifs.length && delete ligne[parmi(facultatifs)]),
        () => void (ligne.deletedAt = '2026-10-01'),
        () => void table.push({ ...structuredClone(ligne), id: `neuf-${graine}` }),
        () => void table.reverse(),
        () => void (l.settings.principalCushion += euros(10)),
        () => void (l.settings.periodStartDay = 1 + hasard(28)),
      ];
      parmi(gestes)();
    };
    const lectures: Array<(l: Ledger, t: ISODate) => unknown> = [computePlan, readToAdjust, (l, t) => readBudgetAhead(l, t, 3), (l, t) => readReviewAlerts(l, t, 3, true), operationsAsRead, occurrenceProposals, readBuffers, lectureUnie];
    const essai = (f: (l: Ledger, t: ISODate) => unknown, l: Ledger, t: ISODate) => {
      try {
        return structuredClone(f(l, t));
      } catch (e) {
        return String(e);
      }
    };
    for (let suite = 0; suite < 12; suite++) {
      const livres = [decor()];
      for (let pas = 0; pas < 10; pas++) {
        const l = parmi(livres);
        if (hasard(3)) changer(l);
        if (!hasard(4)) {
          const cle = parmi(LEDGER_KEYS);
          const simule = { ...l, [cle]: l[cle].map((x) => ({ ...x })) } as Ledger;
          changer(simule);
          livres.push(simule);
        }
        for (const [f, t] of [[parmi(lectures), JOUR], [parmi(lectures), parmi([JOUR, '2026-11-30', '2026-09-03'])]] as const) {
          const lu = parmi(livres);
          expect(essai(f, lu, t), `suite ${suite}, pas ${pas}`).toEqual(essai(f, neuf(lu), t));
        }
      }
    }
  });
});

describe('#878 · point 6, la mémoire gardée est bornée', () => {
  it('parcourir 60 périodes au Plan et au Bilan sans rien écrire ne garde ni leurs index ni leurs grands livres prévus [niveau 3]', () => {
    setFlagsFromString('--expose-gc');
    const ramasser = runInNewContext('gc') as () => void;
    const occupe = () => (ramasser(), ramasser(), process.memoryUsage().heapUsed / 1e6);
    const l = decor();
    // Assez d'opérations pour qu'un index pèse : les garder pour 60 périodes ajoute 16 Mo, les oublier, moins de 2.
    const modele = l.operations.find((o) => o.id === 'imp-1')!;
    for (let i = 0; i < 1500; i++) l.operations.push({ ...modele, id: `op-${i}`, date: addDays('2026-09-28', -(i % 700)), amount: -euros(1 + (i % 90)) });
    const vue = (t: ISODate) => {
      computePlan(l, t, JOUR);
      readPlanScreenWarnings(l, JOUR, t);
      readSituation(l, budgetPeriodContaining(t, l.settings.periodStartDay), JOUR);
    };
    vue(JOUR);
    const ouvert = occupe();
    for (let i = 1; i <= 60; i++) vue(addDays(JOUR, 30 * i));
    expect(occupe() - ouvert).toBeLessThan(6);
    expect(l.operations.length).toBeGreaterThan(1500);
  }, 60_000);
});
