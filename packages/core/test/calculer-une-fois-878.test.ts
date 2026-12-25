/**
 * Ne calculer qu'une fois la même chose, sans jamais rendre un état précédent (#878). Ce qui est gardé se compare
 * toujours à ce que rend un grand livre neuf, au même contenu, que rien n'a encore lu.
 */
import { describe, expect, it } from 'vitest';
import {
  addDays,
  bilanPeriods,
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
  readReviewAlerts,
  readSituation,
  readToAdjust,
  transferDoubts,
  type ISODate,
  type Ledger,
  type Operation,
} from '../src/index.js';
import { copiesByOperation, lectureUnie } from '../src/copies.js';
import { enLecture, gardeParEtat, gardePendantLaLecture } from '../src/lecture-gardee.js';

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

/** Ce que le Bilan, le Plan et le rapport lisent. */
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
    doutes: transferDoubts(l),
    lues: operationsAsRead(l),
    unies: lectureUnie(l),
    copies: copiesByOperation(l),
    propositions: occurrenceProposals(l),
  };
};

describe('ce qui se garde (#878)', () => {
  it('le même plan, demandé deux fois, ne se calcule qu’une fois [niveau 4]', () => {
    const l = decor();
    const plan = computePlan(l, JOUR);
    readToAdjust(l, JOUR);
    readBudgetAhead(l, JOUR, 6);
    expect(computePlan(l, JOUR, JOUR)).toBe(plan);
    // Un autre objet, aux mêmes tableaux, est le même grand livre.
    expect(computePlan({ ...l }, JOUR)).toBe(plan);
    expect(computePlan(l, addDays(JOUR, 1))).not.toBe(plan);
  });

  it('pendant une lecture, un calcul ne se fait qu’une fois ; hors d’elle, il se refait [niveau 4]', () => {
    const l = decor();
    let n = 0;
    const garde = gardePendantLaLecture((x: Ledger, jour: ISODate) => [++n, jour, x.needs.length]);
    enLecture(l, () => {
      expect(garde(l, JOUR)).toBe(garde({ ...l }, JOUR));
      garde(l, addDays(JOUR, 1));
      garde({ ...l, needs: [] }, JOUR);
    });
    expect(n).toBe(3);
    garde(l, JOUR);
    garde(l, JOUR);
    expect(n).toBe(5);
    enLecture(l, () => garde(l, JOUR));
    expect(n).toBe(5);
  });

  it('une lecture qui échoue ne garde rien et ne laisse pas de lecture commencée [niveau 4]', () => {
    const l = decor();
    let echoue = true;
    const garde = gardeParEtat((x: Ledger) => {
      if (echoue) throw new Error('échec');
      return x.needs.length;
    });
    expect(() => garde(l)).toThrow('échec');
    echoue = false;
    expect(garde(l)).toBe(l.needs.length);
    l.needs.pop();
    expect(garde(l)).toBe(l.needs.length);
  });
});

describe('jamais un chiffre d’avant (#878, point 4)', () => {
  it('les lectures rendent ce que rend un grand livre neuf, dans tout ordre et à toute date, sans rien modifier [niveau 4]', () => {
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
    ['un tableau remplacé', (l) => void (l.needs = l.needs.slice(1))],
  ];
  it.each(CHANGEMENTS)('%s, changé sur place entre deux lectures, se relit [niveau 4]', (_, changer) => {
    const l = decor();
    const avant = structuredClone(lire(l, JOUR));
    changer(l);
    const apres = lire(l, JOUR);
    expect(apres).toEqual(lire(neuf(l), JOUR));
    expect(apres).not.toEqual(avant);
  });

  it('une simulation, et le grand livre d’où elle part, se lisent chacun pour ce qu’ils sont [niveau 4]', () => {
    const l = decor();
    const plan = computePlan(l, JOUR);
    for (let i = 1; i <= 20; i++) {
      const simule: Ledger = { ...l, needs: l.needs.map((n) => (n.kind === 'recurring' ? { ...n, amount: n.amount! + euros(i) } : n)) };
      expect(computePlan(simule, JOUR)).toEqual(computePlan(neuf(simule), JOUR));
    }
    expect(computePlan(l, JOUR)).toEqual(plan);
  });
});
