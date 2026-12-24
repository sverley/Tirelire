/**
 * Harnais d'audit de #666 — le cœur et la ligne de commande : le budget compte toutes les parts de lissage décidé que le solde de la tirelire compte (D96).
 * L'exemple « A » : salaire de 3 000 € le 2 ; « Voiture », dotée de 100 € par mois ; 700 € dépensés le
 * 10 février 2026 ; lecture du 5 mars 2026.
 * L'écran : `apps/web/test/lissage-au-budget-666-ecran-harnais.test.ts`.
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  acceptAdjustment, computePlan, dateProposals, dueDateShortfalls, emptyLedger, euros, hasBudget, indexLedger, LedgerStore,
  planDuResume, readAlerts, readBudgetAhead, smoothingAnswer, tirelireBalance, withdrawnAdjustmentAnswer,
  type Ledger, type Need, type NeedKind, type Tirelire,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();

const LECTURE = '2026-03-05';
const mensuel = (anchorDate: string) => ({ interval: 1, unit: 'month' as const, anchorDate });
const annuel = (anchorDate: string) => ({ interval: 12, unit: 'month' as const, anchorDate });
const BUDGET: Need = { id: 'b', tirelireId: 't', kind: 'recurring', amount: euros(100), periodicity: mensuel('2026-01-01'), priority: 20 };

function base(o: { needs?: Need[]; initial?: number; tirelire?: Partial<Tirelire>; salaire?: number; depense?: number; livret?: boolean } = {}): Ledger {
  const l = emptyLedger();
  l.settings = { ...l.settings, periodStartDay: 1, principalCushion: 0 };
  l.accounts = [
    { id: 'acc-principal', name: 'Courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-01-01' },
    { id: 'l', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01' },
  ];
  l.tirelires.push({
    id: 't', name: 'Voiture', openingDate: '2026-01-01',
    openingBalances: o.initial ? [{ accountId: 'acc-principal', amount: euros(o.initial) }] : [],
    placement: o.livret ? [{ accountId: 'l', share: { kind: 'variable' } }] : [],
    rollover: [{ mode: 'unlimited' }], ...o.tirelire,
  });
  l.needs.push(...(o.needs ?? [BUDGET]));
  l.plannedFlows.push({ id: 's', name: 'Salaire', kind: 'income', amount: euros(o.salaire ?? 3000), accountId: 'acc-principal', periodicity: mensuel('2026-01-02'), dateWindowDays: 5 });
  if (o.depense !== 0) {
    l.operations.push({ id: 'd', date: '2026-02-10', amount: -euros(o.depense ?? 700), label: 'Garage', normalizedLabel: 'GARAGE', accountId: 'acc-principal', state: 'locked', origin: 'manual' });
    l.subOperations.push({ id: 'dl', operationId: 'd', tirelireId: 't', share: { kind: 'variable' } });
  }
  return l;
}

function rattraper(l: Ledger): Ledger {
  const w = acceptAdjustment(l, LECTURE, { kind: 'deficitCatchUp', tirelireId: 't' });
  return { ...l, operations: [...l.operations, ...w.patch.operations], subOperations: [...l.subOperations, ...w.patch.subOperations], adjustmentAnswers: [...l.adjustmentAnswers, w.answer] };
}
function retirer(l: Ledger): Ledger {
  const w = withdrawnAdjustmentAnswer(l, 'ajustement:deficitCatchUp:t');
  return { ...l, operations: l.operations.filter((o) => o.id !== w.operationId), subOperations: l.subOperations.filter((s) => !w.subOperationIds.includes(s.id)), adjustmentAnswers: [] };
}
const plan = (l: Ledger, mois: string) => computePlan(l, mois === '2026-03' ? LECTURE : `${mois}-01`, LECTURE);
const totaux = (l: Ledger, mois: string) => {
  const { requested, margin } = plan(l, mois).totals;
  return [requested / 100, margin / 100];
};
const propre = (l: Ledger, mois: string) => plan(l, mois).lines.filter((x) => !x.needId);
const virement = (l: Ledger, mois = '2026-04') => {
  const t = plan(l, mois).transfers.find((x) => x.accountId === 'l');
  return t && [t.net / 100, t.standing / 100, t.exceptional / 100, t.permanent / 100];
};
const revise = (l: Ledger, changes: Partial<Need>, de = '2026-04-01', veille = '2026-03-31'): Ledger => ({
  ...l,
  needs: l.needs.flatMap((n) => [{ ...n, activeTo: veille }, { ...n, id: `${n.id}2`, activeFrom: de, ...changes }]),
});

describe('[niveau 2] #666 · le budget et les soldes (points 1, 2, 9)', () => {
  const genres: Array<[NeedKind, Need]> = [
    ['recurring', BUDGET],
    ['goal', { id: 'b', tirelireId: 't', kind: 'goal', monthlyAmount: euros(100), priority: 30 }],
    ['dueDate', { id: 'b', tirelireId: 't', kind: 'dueDate', amount: euros(1200), periodicity: annuel('2026-12-15'), priority: 10 }],
  ];
  it.each(genres)('A, %s : avril demande 600, marge 2 400 ; les autres mois ne changent pas', (genre, need) => {
    const l = rattraper(base({ needs: [need] }));
    expect(totaux(l, '2026-04')).toEqual([600, 2400]);
    for (const m of ['2026-03', '2026-05', '2026-06']) expect(totaux(l, m), m).toEqual([100, 2900]);
    expect(plan(l, '2026-04').lines).toMatchObject([{ needId: 'b', cruise: euros(100), smoothing: euros(500), floor: genre === 'dueDate' ? euros(600) : 0, status: 'catchUp' }]);
  });

  it('A : les soldes', () => {
    const l = rattraper(base());
    const idx = indexLedger(l);
    const solde = (d: string) => tirelireBalance(l.tirelires[0]!, idx, d) / 100;
    expect([solde('2026-03-31'), solde('2026-04-01'), solde('2026-05-01')]).toEqual([-400, 200, 300]);
    expect(plan(l, '2026-04').lines[0]!.balance).toBe(euros(-400));
    expect(plan(l, '2026-04').forecast!.tirelires[0]!.end).toBe(euros(200));
  });

  it('retirer le lissage rend le plan d’avant', () => {
    const l = base({ livret: true });
    for (const m of ['2026-03', '2026-04', '2026-05']) expect(plan(retirer(rattraper(l)), m)).toEqual(plan(l, m));
  });
});

describe('[niveau 2] #666 · quelle ligne porte la part (points 3, 4, 10)', () => {
  it('le besoin révisé : la nouvelle version, au budget comme à l’échéance', () => {
    const l = revise(rattraper(base()), { amount: euros(150) });
    expect(totaux(l, '2026-04')).toEqual([650, 2350]);
    expect(plan(l, '2026-04').lines).toMatchObject([{ needId: 'b2', smoothing: euros(500) }]);
    const ech = revise(rattraper(base({ needs: [{ id: 'b', tirelireId: 't', kind: 'dueDate', amount: euros(1200), periodicity: annuel('2026-12-15'), priority: 10 }] })), { amount: euros(1800) });
    expect(plan(ech, '2026-04').lines).toMatchObject([{ needId: 'b2', requested: euros(650), floor: euros(650) }]);
  });

  it('un besoin retiré, un autre du même genre : la part passe au premier dans l’ordre des priorités, une seule fois', () => {
    const l = rattraper(base());
    l.needs = [{ ...l.needs[0]!, deletedAt: 'x' }, { ...BUDGET, id: 'z', priority: 25 }, { ...BUDGET, id: 'y', priority: 21 }, { ...BUDGET, id: 'g', kind: 'goal', monthlyAmount: 0, priority: 1 }];
    expect(plan(l, '2026-04').lines.map((x) => [x.needId, x.smoothing / 100])).toEqual([['g', 0], ['y', 500], ['z', 0]]);
  });

  it('un besoin qui commence dans la période porte la part sans croisière ; une part négative plus grande que la croisière rend la différence', () => {
    const tard = revise(rattraper(base()), {}, '2026-04-10', '2026-03-31');
    expect(totaux(tard, '2026-04')).toEqual([500, 2500]);
    expect(plan(tard, '2026-04').lines).toMatchObject([{ needId: 'b2', cruise: 0, smoothing: euros(500), requested: euros(500) }]);
    const l = revise(rattraper(base()), { amount: euros(30) });
    l.subOperations = l.subOperations.map((s) => (s.id === 'dl' ? s : { ...s, share: { kind: 'fixed', amount: -euros(100) } }));
    expect(totaux(l, '2026-04')).toEqual([-70, 3070]);
    expect(plan(l, '2026-04').lines).toMatchObject([{ needId: 'b2', cruise: euros(30), funded: -euros(70) }]);
  });

  it.each([['sans besoin', () => rattraper(base({ needs: [], initial: 200 }))], ['besoin clos le 31 mars', () => { const l = rattraper(base()); l.needs[0] = { ...BUDGET, activeTo: '2026-03-31' }; return l; }]] as const)('%s : la ligne propre à la tirelire', (_n, faire) => {
    const l = faire();
    expect(totaux(l, '2026-04')).toEqual([500, 2500]);
    const [x, ...reste] = plan(l, '2026-04').lines;
    expect(reste).toEqual([]);
    expect(x).toMatchObject({ name: 'Voiture', tirelireId: 't', requested: euros(500), smoothing: euros(500), funded: euros(500), cruise: 0, floor: 0, status: 'catchUp' });
    for (const cle of ['needId', 'kind', 'priority', 'target', 'dueDate']) expect(x).not.toHaveProperty(cle);
    expect(propre(l, '2026-05')).toEqual([]);
  });

  it('sans besoin : le budget par période se lit, et rien avant l’acceptation', () => {
    const l = base({ needs: [], initial: 200 });
    expect(hasBudget(l)).toBe(false);
    const apres = rattraper(l);
    expect(hasBudget(apres)).toBe(true);
    expect(readBudgetAhead(apres, LECTURE, 3)!.periods.map((p) => p.totals.requested / 100)).toEqual([0, 500, 0]);
    expect(readBudgetAhead(apres, LECTURE, 3)!.periods[1]!.needs).toEqual([{ tirelireId: 't', tirelireName: 'Voiture', name: 'Voiture', smoothing: euros(500), requested: euros(500), funded: euros(500), uncovered: 0, status: 'catchUp' }]);
    expect(planDuResume(apres, '2026-04-02')).toMatchObject({ besoinsEnVigueur: 0, plan: { totals: { requested: euros(500) } } });
  });

  const versement: Need = { id: 'v', tirelireId: 't', kind: 'payout', amount: euros(1200), periodicity: annuel('2026-01-01'), priority: 0 };
  it('versement : sa ligne ne change pas, la part est sur la ligne propre', () => {
    const l = base({ needs: [versement], initial: 500 });
    expect(dateProposals(l, LECTURE).deficitCatchUp[0]!.deficit).toBe(euros(400));
    const apres = rattraper(l);
    expect(totaux(apres, '2026-04')).toEqual([300, 2700]);
    expect(plan(apres, '2026-04').lines[0]).toEqual(plan(l, '2026-04').lines[0]);
    expect(propre(apres, '2026-04')).toMatchObject([{ requested: euros(400) }]);
  });

  it('une part négative sans besoin rend son montant au budget', () => {
    const l = rattraper(base({ needs: [], initial: 200 }));
    l.subOperations = l.subOperations.map((s) => (s.id === 'dl' ? s : { ...s, share: { kind: 'fixed', amount: -euros(50) } }));
    expect(totaux(l, '2026-04')).toEqual([-50, 3050]);
    expect(readBudgetAhead(l, LECTURE, 2)!.periods[1]!.uncovered).toEqual([]);
  });
});

describe('[niveau 2] #666 · revenus insuffisants et virements (points 5, 6)', () => {
  it('sans besoin, salaire de 400 : 400 couverts, 100 non couverts, au nom de la tirelire', () => {
    const l = rattraper(base({ needs: [], initial: 200, salaire: 400 }));
    expect(plan(l, '2026-04').lines).toMatchObject([{ requested: euros(500), funded: euros(400), status: 'reduced' }]);
    const [a] = readAlerts(l, { today: LECTURE, from: '2026-04-01' }, ['reduced', 'unfunded']);
    expect(a).toMatchObject({ code: 'reduced', tirelireId: 't', tirelireName: 'Voiture', uncovered: euros(100), message: expect.stringContaining('« Voiture »') });
    expect(a).not.toHaveProperty('needId');
  });

  it('la part suit la priorité de son besoin, et le plancher pour une échéance seulement', () => {
    const financer = (need: Need) => {
      const l = rattraper(base({ salaire: 700, needs: [need] }));
      l.tirelires.push({ ...l.tirelires[0]!, id: 'u', name: 'Zoo' });
      l.needs.push({ ...BUDGET, id: 'z', tirelireId: 'u', amount: euros(200), priority: 15 });
      return Object.fromEntries(plan(l, '2026-04').lines.map((x) => [x.needId, x.funded / 100]));
    };
    expect(financer(BUDGET)).toEqual({ z: 200, b: 500 });
    expect(financer({ id: 'b', tirelireId: 't', kind: 'dueDate', amount: euros(1200), periodicity: annuel('2026-12-15'), priority: 40 })).toEqual({ z: 100, b: 600 });
  });

  it('la ligne propre se sert après tous les besoins', () => {
    const l = rattraper(base({ needs: [], initial: 200, salaire: 400 }));
    l.tirelires.push({ ...l.tirelires[0]!, id: 'u', name: 'Zoo', openingBalances: [] });
    l.needs.push({ ...BUDGET, id: 'z', tirelireId: 'u', amount: euros(350), priority: 99 });
    expect(plan(l, '2026-04').lines.map((x) => [x.name, x.funded / 100])).toEqual([['Zoo', 350], ['Voiture', 50]]);
  });

  it('les virements d’avril : la part en complément exceptionnel, l’ordre inchangé', () => {
    expect(virement(rattraper(base({ livret: true })))).toEqual([600, 100, 500, 100]);
    expect(virement(rattraper(base({ livret: true, needs: [], initial: 200 })))).toEqual([500, 0, 500, 0]);
    expect(virement(rattraper(base({ livret: true, initial: 500, needs: [{ id: 'v', tirelireId: 't', kind: 'payout', amount: euros(1200), periodicity: annuel('2026-01-01'), priority: 0 }] })))).toEqual([300, 0, 300, 0]);
  });
});

describe('[niveau 2] #666 · une ouverture en cours de période (point 7)', () => {
  const ouvrir = (livret: boolean) => {
    const l = base({ livret, depense: 0, tirelire: { openingDate: '2026-03-04' }, needs: [{ id: 'e', tirelireId: 't', kind: 'dueDate', amount: euros(600), periodicity: annuel('2026-05-15'), priority: 10 }] });
    const w = smoothingAnswer(l, 'e', '2026-05-15', dueDateShortfalls(l, LECTURE)[0]!.proposal!);
    expect(w.patch.subOperations.map((s) => s.date)).toEqual(['2026-03-04', '2026-04-01', '2026-05-01']);
    return { avant: l, apres: { ...l, operations: w.patch.operations, subOperations: w.patch.subOperations, shortfallAnswers: [w.answer] } as Ledger };
  };
  it('mars demande sa part, sans croisière ; avril comme avant', () => {
    const { avant, apres } = ouvrir(false);
    expect(totaux(avant, '2026-03')).toEqual([0, 3000]);
    expect(totaux(apres, '2026-03')).toEqual([166.66, 2833.34]);
    expect(plan(apres, '2026-03').lines).toMatchObject([{ needId: 'e', cruise: 0, smoothing: 16666, floor: 16666 }]);
    expect(totaux(apres, '2026-04')[0]).toBe(216.66);
  });
  it('son virement est tout exceptionnel, et l’ordre demandé reste nul', () => {
    expect(virement(ouvrir(true).apres, '2026-03')).toEqual([166.66, 0, 166.66, 0]);
  });
});

describe('[niveau 2] #666 · ce que le suivi en tire (point 8)', () => {
  const deficits = (l: Ledger, today: string) => readAlerts(l, { today }, ['deficitCatchUp']);
  it('A : au 5 avril « depuis deux périodes », accepté ; au 5 mai, plus rien', () => {
    const l = rattraper(base());
    const toutes = readAlerts(l, { today: '2026-04-05' }, ['provisionAtTarget', 'goalReached', 'payoutAdjustment', 'deficitCatchUp', 'cushionCut']);
    expect(toutes).toMatchObject([{ code: 'deficitCatchUp', reason: 'lasts', answer: { response: 'accepted' } }]);
    expect(deficits(l, '2026-05-05')).toEqual([]);
  });

  it('la marge sous le coussin compte la part, et ne baisse que la croisière', () => {
    const l = rattraper(base());
    l.settings.principalCushion = euros(2600);
    const lire = (x: Ledger) => readAlerts(x, { today: LECTURE, from: '2026-04-01' }, ['cushionCut']);
    expect(lire(l)).toMatchObject([{ margin: euros(2400), gap: euros(200), cuts: [{ needId: 'b', cruise: euros(100), proposedCruise: 0 }], remaining: euros(100) }]);
    expect(lire(retirer(l))).toEqual([]);
  });

  it('une remise à zéro ne propose rien ; un rattrapage déjà accepté y compte, et se retire', () => {
    const l = base({ depense: 0, initial: -500, tirelire: { openingDate: '2026-02-05' } });
    const zero = (x: Ledger): Ledger => ({ ...x, tirelires: x.tirelires.map((t) => ({ ...t, rollover: [{ mode: 'none' }] })) });
    expect(deficits(l, LECTURE)).toHaveLength(1);
    expect(deficits(zero(l), LECTURE)).toEqual([]);
    expect(() => acceptAdjustment(zero(l), LECTURE, { kind: 'deficitCatchUp', tirelireId: 't' })).toThrow(/ne se lit pas/);
    const accepte = zero(rattraper(l));
    expect(totaux(accepte, '2026-04')).toEqual([600, 2400]);
    expect(deficits(accepte, LECTURE)).toMatchObject([{ answer: { response: 'accepted' }, options: [{ gesture: 'withdraw' }] }]);
    expect(deficits(retirer(accepte), LECTURE)).toEqual([]);
  });
});

describe('[niveau 1] #666 · la ligne de commande (points 10 et 11, I12)', () => {
  it('plan, bilan, situation : les montants du cœur, la ligne propre sans besoin', async () => {
    const l = rattraper(base({ needs: [], initial: 200 }));
    const store = await LedgerStore.create({ sqlJs: SQL });
    for (const t of ['accounts', 'tirelires', 'plannedFlows', 'operations', 'subOperations', 'adjustmentAnswers'] as const)
      for (const x of l[t]) store.upsert(t, x as never);
    const d = mkdtempSync(join(tmpdir(), 'tirelire-666-'));
    const fichier = join(d, 'f.sqlite');
    writeFileSync(fichier, store.export());
    const relu = store.load();
    store.close();
    const lancer = async (...args: string[]) => {
      let sortie = '';
      let erreur = '';
      const code = await executer([args[0]!, fichier, '--date', LECTURE, ...args.slice(1)], { cwd: d, sortie: (x) => (sortie += x), erreur: (x) => (erreur += x) });
      expect(code, erreur).toBe(0);
      return JSON.parse(sortie) as Record<string, any>;
    };
    const p = (await lancer('plan', '--periode', '2026-04-01'))['plan'];
    expect(p.lines).toMatchObject([{ name: 'Voiture', smoothing: euros(500), requested: euros(500) }]);
    expect(p.lines[0]).not.toHaveProperty('needId');
    expect(p.lines[0]).not.toHaveProperty('needName');
    expect(p.totals).toEqual(JSON.parse(JSON.stringify(computePlan(relu, '2026-04-01', LECTURE).totals)));
    const b = await lancer('bilan');
    expect(b['budget'].periods[1].totals.requested).toBe(euros(500));
    const s = await lancer('situation', '--periode', '2026-04-01');
    expect([s['hasBudget'], s['held']]).toEqual([true, []]);
  });
});
