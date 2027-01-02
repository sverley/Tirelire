/**
 * Harnais d'audit de #570 — répondre aux propositions d'ajustement, et les essayer ensemble (#632) : le cœur et la ligne de commande.
 *
 * Les cas du codeur, dont le titre porte le numéro de la phrase du « Fait quand » qu'ils tranchent, complétés par l'auditeur.
 * Niveaux (D83) : 1 pour ce qui tient un énoncé tel qu'il est écrit — I10 (simuler n'écrit rien), I12 (la ligne de commande fait
 * ce que fait l'écran) ; 2 pour les règles de D96 ; 3 pour les phrases. Foyers inventés (D84).
 */
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS, LedgerStore, acceptAdjustment, acceptAdjustments, answerAdjustment, bilanPeriods, computePlan, emptyLedger, euros,
  lastPeriods, periodReadingDate, proposalKey, readAdjustmentChoices, readAdoption, readBudgetComparison, readRealProposals, readToAdjust,
  simulateAdjustments, writeAdjustmentReply, writeAdjustments, type Ledger, type Need,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const LE = '2026-03-10';
const mensuel = (anchorDate: string) => ({ interval: 1, unit: 'month' as const, anchorDate });
const annuel = (anchorDate: string) => ({ interval: 12, unit: 'month' as const, anchorDate });

/** Un compte principal, un livret, un salaire ; mois civils. */
function foyer(salaire: number, coussin = 0): Ledger {
  const l = emptyLedger({ principalCushion: euros(coussin), periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: euros(10000), openingDate: '2025-12-31' });
  l.accounts.push({ id: 'acc-livret', name: 'Livret', kind: 'epargne', openingBalance: euros(20000), openingDate: '2025-12-31' });
  l.plannedFlows.push({ id: 'flow-salaire', name: 'Salaire', kind: 'income', amount: euros(salaire), accountId: 'acc-principal', periodicity: mensuel('2026-01-02'), dateWindowDays: 3 });
  return l;
}
function tirelire(l: Ledger, id: string, solde: number, need: Partial<Need> & { kind: Need['kind'] }): void {
  l.tirelires.push({ id, name: id, placement: [{ accountId: 'acc-livret', share: { kind: 'variable' } }], openingBalances: solde ? [{ accountId: 'acc-livret', amount: euros(solde) }] : [], openingDate: '2026-01-01' });
  l.needs.push({ id: `n-${id}`, tirelireId: id, priority: 20, ...need } as Need);
}
/** Une provision à sa cible, un objectif atteint, une réserve qui ne tient pas, un déficit, une dépense courante. */
function tout(coussin = 3000): Ledger {
  const l = foyer(3000, coussin);
  tirelire(l, 'tf', 1200, { kind: 'dueDate', amount: euros(1200), periodicity: annuel('2026-10-15'), priority: 10 });
  tirelire(l, 'prec', 600, { kind: 'goal', amount: euros(500), monthlyAmount: euros(50), priority: 30 });
  tirelire(l, 'saison', 900, { kind: 'payout', amount: euros(1200), priority: 5 });
  tirelire(l, 'enf', -700, { kind: 'recurring', amount: euros(200), periodicity: mensuel('2026-01-01') });
  return l;
}
/** L'exemple du point 9 : marge de 50 €, coussin de 100 €, un objectif atteint doté de 60 €. */
function marge50(): Ledger {
  const l = foyer(1000, 100);
  tirelire(l, 'prec', 600, { kind: 'goal', amount: euros(500), monthlyAmount: euros(60), priority: 30 });
  tirelire(l, 'courses', 0, { kind: 'recurring', amount: euros(890), periodicity: mensuel('2026-01-01') });
  return l;
}

/** Des dépenses mensuelles importées, de janvier à juin, lues le 8 juillet. */
const JUILLET = '2026-07-08';
function depenses(cases: Array<[id: string, dotation: number, depense: number]>): Ledger {
  const l = foyer(3000);
  salaireAilleurs(l);
  for (const [id, dotation, depense] of cases) {
    tirelire(l, id, 0, { kind: 'recurring', amount: euros(dotation), periodicity: mensuel('2026-01-01') });
    l.categories.push({ id: `cat-${id}`, name: `Catégorie ${id}`, nature: 'expense', tirelireId: id } as never);
    for (let m = 1; m <= 7; m++) operation(l, `${id}-${m}`, `2026-0${m}-05`, -depense, id);
  }
  return l;
}
/** Le salaire arrive sur un compte que rien ne suit : son absence des opérations ne propose rien (#575). */
const salaireAilleurs = (l: Ledger) => void (l.plannedFlows[0]!.accountId = 'acc-livret');
function operation(l: Ledger, id: string, date: string, montant: number, tirelireId?: string): void {
  l.operations.push({ id: `op-${id}`, accountId: 'acc-principal', date, label: `CARTE ${id}`, normalizedLabel: `carte ${id}`, amount: euros(montant), state: 'locked', origin: 'imported' } as never);
  if (tirelireId) l.subOperations.push({ id: `s-${id}`, operationId: `op-${id}`, amount: euros(montant), share: { kind: 'variable' }, categoryId: `cat-${tirelireId}`, tirelireId } as never);
}

async function magasin(l: Ledger): Promise<LedgerStore> {
  const s = await LedgerStore.create({ sqlJs: SQL });
  s.setSetting('principalCushion', l.settings.principalCushion);
  s.setSetting('periodStartDay', l.settings.periodStartDay);
  for (const k of LEDGER_KEYS) for (const r of l[k]) s.upsert(k, r as never);
  return s;
}
const cles = (l: Ledger, today = LE) => readAdjustmentChoices(l, today).flatMap((c) => (c.option ? [c.key] : []));
const plans = (l: Ledger, today = LE) => bilanPeriods(l, today).map((p) => computePlan(l, periodReadingDate(p, today), today));
/** Ce que le Plan dit d'une période : sa marge, ses ordres, l'état de chaque besoin. */
const dit = (l: Ledger, today = LE) =>
  plans(l, today).map((p) => ({
    margin: p.totals.margin,
    orders: p.transfers.map((t) => [t.accountId, t.permanent, t.bankOrder?.amount]),
    needs: p.lines.map((x) => [x.name, x.tirelireName, x.requested, x.funded, x.status]),
  }));

/** La simulation, face au Plan d'un fichier où ces choix ont été acceptés (point 8). */
async function commeLePlan(l: Ledger, keys: string[], today = LE) {
  const s = await magasin(l);
  const avant = plans(s.load(), today);
  const sim = simulateAdjustments(s.load(), today, keys);
  const a = acceptAdjustments(s.load(), today, keys);
  writeAdjustments(s, a);
  const apres = plans(s.load(), today);
  expect(dit(a.ledger, today)).toEqual(dit(s.load(), today));
  expect(sim.margins.map((m) => [m.period.key, m.before, m.after])).toEqual(apres.flatMap((p, i) => (p.totals.margin === avant[i]!.totals.margin ? [] : [[p.period.key, avant[i]!.totals.margin, p.totals.margin]])));
  for (const [i, p] of apres.entries())
    for (const t of p.transfers) {
      const was = avant[i]!.transfers.find((x) => x.accountId === t.accountId)?.permanent ?? 0;
      const lu = sim.orders.find((o) => o.accountId === t.accountId)?.periods.find((x) => x.period.key === p.period.key);
      if (was !== t.permanent) expect(lu).toMatchObject({ before: was, after: t.permanent });
    }
  return { s, sim, a };
}

describe('[niveau 2] #570 · les gestes', () => {
  it('2. chaque geste offert s’écrit ; la proposition garde sa ligne, dit sa réponse, et offre le geste qui la retire quand il existe', async () => {
    for (const p of readRealProposals(tout(), LE))
      for (const o of p.options) {
        const s = await magasin(tout());
        const key = proposalKey(p.subject);
        const lue = () => readRealProposals(s.load(), LE).find((x) => proposalKey(x.subject) === key);
        const nombre = readToAdjust(s.load(), LE).proposals.filter((x) => !x.answer).length;
        const r = answerAdjustment(s.load(), LE, key, o.gesture, euros(900));
        writeAdjustmentReply(s, r);
        expect(!!r.message, `${key} ${o.label}`).toBe(o.gesture !== 'refuse');
        // Une part ajustée tient de nouveau, une marge à venir est au coussin : la proposition cesse de naître.
        if (o.gesture === 'accept' && (p.code === 'payoutAdjustment' || (p.code === 'cushionCut' && p.period.start > LE))) {
          expect(lue()).toBeUndefined();
          continue;
        }
        expect(lue()?.answer?.response, `${key} ${o.label}`).toBe(o.gesture === 'refuse' ? 'refused' : 'accepted');
        expect(readToAdjust(s.load(), LE).proposals.filter((x) => !x.answer).length).toBeLessThan(nombre);
        const retrait = lue()!.options.map((x) => x.label);
        expect(retrait).toEqual(o.gesture === 'refuse' ? ['Revenir sur le refus'] : ['provisionAtTarget', 'deficitCatchUp'].includes(p.code) ? ['Retirer le lissage'] : []);
        if (!retrait.length) continue;
        writeAdjustmentReply(s, answerAdjustment(s.load(), LE, key, 'withdraw'));
        expect(lue()).toEqual(p);
      }
  });

  it('2. un objectif accepté ne s’accepte pas deux fois dans la période, et ne se lit plus à la suivante', async () => {
    const s = await magasin(tout());
    writeAdjustmentReply(s, answerAdjustment(s.load(), LE, 'goalReached:n-prec', 'raiseTarget', euros(900)));
    expect(() => answerAdjustment(s.load(), LE, 'goalReached:n-prec', 'raiseTarget', euros(1000))).toThrow(/déjà une réponse/);
    expect(() => answerAdjustment(s.load(), LE, 'goalReached:n-prec', 'withdraw')).toThrow(/Tirelires/);
    expect(readRealProposals(s.load(), '2026-04-02', ['goalReached'])).toEqual([]);
  });

  it('3 et 5. une cible qui ne dépasse pas, un geste non offert, une proposition absente : refusés', () => {
    const l = tout();
    for (const cible of [euros(500), undefined]) expect(() => answerAdjustment(l, LE, 'goalReached:n-prec', 'raiseTarget', cible)).toThrow(/doit dépasser la cible en vigueur, 500,00/);
    expect(() => answerAdjustment(l, LE, 'goalReached:n-prec', 'accept')).toThrow(/« Arrêter la mise de côté », « Relever la cible », « Refuser »/);
    expect(() => answerAdjustment(l, LE, 'goalReached:n-prec', 'withdraw')).toThrow(/pas de réponse/);
    expect(() => answerAdjustment(l, LE, 'goalReached:inconnu', 'refuse')).toThrow(/ne se lit pas/);
  });

  it('[niveau 3] 4. la phrase dit ce qui est écrit et où le revoir', () => {
    const l = tout();
    const message = (key: string, g: 'accept' | 'stop' = 'accept') => answerAdjustment(l, LE, key, g).message!;
    expect(message('provisionAtTarget:n-tf')).toBe('La mise de côté pour « tf » est suspendue pendant 8 périodes, à partir du 1 avr. 2026. Ce lissage se retire ici, par « Retirer le lissage ».');
    expect(message('goalReached:n-prec', 'stop')).toBe('La mise de côté pour « prec » s’arrête à partir du 1 avr. 2026. Aucun geste ne retire une nouvelle version : elle se révise à l’écran Tirelires.');
  });
});

describe('[niveau 2] #632 · la simulation', () => {
  it('6. chaque proposition sans réponse et acceptable se coche ; l’objectif atteint vaut « Arrêter la dotation »', async () => {
    const s = await magasin(tout());
    writeAdjustmentReply(s, answerAdjustment(s.load(), LE, 'deficitCatchUp:enf', 'refuse'));
    const c = readAdjustmentChoices(s.load(), LE);
    expect(c.find((x) => x.key === 'goalReached:n-prec')!.option!.label).toBe('Arrêter la mise de côté');
    expect(c.find((x) => x.key === 'deficitCatchUp:enf')!.option).toBeUndefined();
    expect(c.every((x) => x.conflicts.length === 0)).toBe(true);
  });

  it('[niveau 1] 6. simuler, ou préparer une acceptation, ne change pas le grand livre (I10)', () => {
    const l = tout();
    const avant = JSON.stringify(l);
    const k = cles(l);
    expect(simulateAdjustments(l, LE, k).outcomes.filter((o) => o.outcome === 'written').length).toBeGreaterThan(3);
    acceptAdjustments(l, LE, k);
    expect(JSON.stringify(l)).toBe(avant);
  });

  it('8. pour tout ensemble de choix, le Plan du fichier où ils sont acceptés, au centime', async () => {
    const l = tout();
    const k = cles(l);
    expect(k.length).toBe(7);
    for (let n = 1; n < 2 ** k.length; n += 9) await commeLePlan(l, k.filter((_, i) => n & (1 << i)));
  });

  it('9. deux choix sur le même ordre s’additionnent : +30 € et −20 € font +10 €', async () => {
    const l = depenses([['plus', 100, 125], ['moins', 100, 75]]);
    const k = cles(l, JUILLET).filter((x) => x.startsWith('recurringAdjustment'));
    expect(k).toHaveLength(2);
    const seul = k.map((x) => simulateAdjustments(l, JUILLET, [x]).orders[0]!.periods[0]!);
    const { sim } = await commeLePlan(l, k, JUILLET);
    const ensemble = sim.orders[0]!.periods[0]!;
    expect([...seul, ensemble].map((o) => o.after - o.before)).toEqual([euros(30), euros(-20), euros(10)]);
  });

  it('9. marge de 50 €, coussin de 100 €, objectif de 60 € arrêté : la marge sous le coussin, cochée avec lui, ne baisse rien, à aucune période', async () => {
    const l = marge50();
    const coussins = readRealProposals(l, LE, ['cushionCut']).map((p) => proposalKey(p.subject));
    expect(coussins).toHaveLength(3);
    for (const c of [...coussins.map((x) => [x]), coussins]) {
      const { sim, a } = await commeLePlan(l, ['goalReached:n-prec', ...c]);
      expect(sim.margins.map((m) => [m.before, m.after])).toEqual([1, 2, 3].map(() => [euros(50), euros(110)]));
      expect(sim.outcomes.slice(1).map((o) => o.outcome)).toEqual(c.map(() => 'settled'));
      expect(a.writes).toHaveLength(1);
    }
    // Seule, elle baisse comme son propre geste ; la première règle les suivantes.
    const { sim } = await commeLePlan(l, coussins);
    expect(sim.outcomes.map((o) => o.outcome)).toEqual(['written', 'settled', 'settled']);
    expect(sim.outcomes[0]!.cuts).toEqual([expect.objectContaining({ needId: 'n-prec', cruise: euros(60), proposedCruise: euros(10) })]);
  });

  it('9. ce que les autres choix laissent en partie : la baisse se relit, et dit ce qu’elle ferait alors', async () => {
    const l = marge50();
    l.settings.principalCushion = euros(200);
    const [avril, mai] = readRealProposals(l, LE, ['cushionCut']).map((p) => proposalKey(p.subject));
    for (const c of [avril!, mai!]) {
      const { sim } = await commeLePlan(l, ['goalReached:n-prec', c]);
      expect(sim.outcomes[1]).toMatchObject({ outcome: 'written', cuts: [{ needName: 'courses', cruise: euros(890), proposedCruise: euros(800) }] });
      expect(sim.margins.find((m) => c.endsWith(m.period.start))!.after).toBe(euros(200));
    }
  });

  it('9. plus aucune dotation à baisser : le choix n’écrit rien, et le dit ; la marge sous le coussin se lit dans ce qui gêne', () => {
    const l = foyer(100, 100);
    tirelire(l, 'prec', 600, { kind: 'goal', amount: euros(500), monthlyAmount: euros(60), priority: 30 });
    l.plannedFlows[0]!.amount = euros(90);
    const { outcomes, obstacles } = simulateAdjustments(l, LE, ['goalReached:n-prec', 'cushionCut:2026-04-01']);
    expect(outcomes[1]).toMatchObject({ outcome: 'nothingLeft' });
    expect(obstacles.find((o) => o.period.start === '2026-04-01')).toMatchObject({ kind: 'belowCushion', amount: euros(90), already: euros(30) });
  });

  it('11. ce qui gênerait : la marge et le besoin non couvert, avec leur période ; ce qui était déjà vrai est dit comme tel', () => {
    const l = depenses([['courses', 100, 200]]);
    l.plannedFlows[0]!.amount = euros(150);
    const { obstacles } = simulateAdjustments(l, JUILLET, ['recurringAdjustment:courses']);
    expect(obstacles).toHaveLength(3);
    expect(obstacles[0]).toMatchObject({ kind: 'uncovered', needName: 'courses', period: { start: '2026-08-01' } });
    expect(obstacles[0]).not.toHaveProperty('already');
    l.plannedFlows[0]!.amount = euros(50);
    expect(simulateAdjustments(l, JUILLET, ['recurringAdjustment:courses']).obstacles.find((o) => o.period.start === '2026-08-01')).toMatchObject({ already: euros(50), message: expect.stringContaining('C’est déjà le cas sans ces choix, pour 50,00') });
  });

  it('10. l’ensemble écrit chaque acceptation et sa réponse, comme son propre geste ; un refus n’écrit rien', async () => {
    const l = tout(0);
    const { a } = await commeLePlan(l, ['provisionAtTarget:n-tf', 'goalReached:n-prec']);
    const seuls = [acceptAdjustment(l, LE, { kind: 'provisionAtTarget', needId: 'n-tf' }), acceptAdjustment(l, LE, { kind: 'goalReached', needId: 'n-prec' }, { gesture: 'stop' })];
    const sansId = (w: unknown) => JSON.parse(JSON.stringify(w, (k, v) => (k === 'id' || k === 'operationId' ? undefined : v)));
    expect(a.writes.map(sansId)).toEqual(seuls.map(sansId));
    const s = await magasin(l);
    const avant = JSON.stringify(s.load());
    const faux = { writes: [a.writes[1]!, { ...a.writes[0]!, answer: { ...(a.writes[0] as any).answer, kind: 'inconnu' } }] } as never;
    expect(() => writeAdjustments(s, faux)).toThrow();
    expect(JSON.stringify(s.load())).toBe(avant);
  });

  it('10. le même Plan que chaque geste fait à son tour, dans l’ordre de l’écran ; une marge à venir baisse la dotation qu’un autre choix vient d’augmenter', async () => {
    const l = depenses([['plus', 100, 125]]);
    l.plannedFlows[0]!.amount = euros(150);
    l.settings.principalCushion = euros(100);
    const k = ['recurringAdjustment:plus', 'cushionCut:2026-08-01'];
    const { s, sim } = await commeLePlan(l, k, JUILLET);
    expect(sim.outcomes[1]).toMatchObject({ outcome: 'written', remaining: 0, cuts: [{ cruise: euros(130), proposedCruise: euros(50) }] });
    const un = await magasin(l);
    for (const x of k) writeAdjustmentReply(un, answerAdjustment(un.load(), JUILLET, x, 'accept'));
    expect(dit(un.load(), JUILLET)).toEqual(dit(s.load(), JUILLET));
  });

  it('14. inconnu, déjà répondu, vide : refusés', async () => {
    const s = await magasin(tout());
    writeAdjustmentReply(s, answerAdjustment(s.load(), LE, 'goalReached:n-prec', 'refuse'));
    for (const k of [[], ['goalReached:inconnu'], ['goalReached:n-prec'], ['deficitCatchUp:enf', 'goalReached:n-prec']]) expect(() => simulateAdjustments(s.load(), LE, k)).toThrow(/rien n’a été écrit/i);
  });
});

/** Une provision déjà à sa cible, dont l'échéance a été payée à un autre montant ; son prélèvement est passé hors de sa fenêtre si `retard`. */
function echeancePayee(paye: number, jour: string): Ledger {
  const l = foyer(3000);
  salaireAilleurs(l);
  tirelire(l, 'assurance', 3000, { kind: 'dueDate', amount: euros(600), periodicity: annuel('2026-02-10'), priority: 10 });
  l.plannedFlows.push({ id: 'flow-assurance', name: 'Prélèvement assurance', kind: 'dueDate', amount: euros(-600), accountId: 'acc-principal', periodicity: annuel('2026-02-10'), dateWindowDays: 3, amountTolerance: { pct: 0 }, labelPattern: 'assurance', action: { allocation: [{ tirelireId: 'assurance', share: { kind: 'variable' } }] } } as never);
  l.operations.push({ id: 'op-a', accountId: 'acc-principal', date: jour, label: 'PRLV ASSURANCE', normalizedLabel: 'prlv assurance', amount: euros(-paye), state: 'locked', origin: 'imported', plannedFlowId: 'flow-assurance', plannedDate: '2026-02-10' } as never);
  l.subOperations.push({ id: 's-a', operationId: 'op-a', amount: euros(-paye), share: { kind: 'variable' }, tirelireId: 'assurance' } as never);
  operation(l, 'jour', LE, -1);
  return l;
}

describe('[niveau 2] #570 · 9. deux propositions sur le même besoin', () => {
  it('une échéance payée à un autre montant et la suspension de sa dotation ; la date de son prélèvement aussi (#575)', () => {
    for (const [l, codes] of [[echeancePayee(700, '2026-02-10'), ['provisionAtTarget', 'dueDateAdjustment']], [echeancePayee(600, '2026-02-20'), ['provisionAtTarget', 'flowAdjustment']]] as Array<[Ledger, string[]]>) {
      const p = readRealProposals(l, LE);
      expect(p.map((x) => x.code)).toEqual(codes);
      const c = readAdjustmentChoices(l, LE);
      expect(c.map((x) => x.conflicts.map((y) => y.key))).toEqual([[c[1]!.key], [c[0]!.key]]);
      expect(c[0]!.conflicts[0]!.reason).toContain('même objectif, « assurance »');
      expect(() => simulateAdjustments(l, LE, c.map((x) => x.key))).toThrow(/même objectif/);
      expect(simulateAdjustments(l, LE, [c[1]!.key]).outcomes[0]!.outcome).toBe('written');
    }
  });

  it('un flux corrigé (#575) s’essaie et s’accepte avec les autres, au centime du Plan', async () => {
    const l = tout(0);
    salaireAilleurs(l);
    l.plannedFlows.push({ id: 'flow-loyer', name: 'Loyer', kind: 'fixedCharge', amount: euros(-800), accountId: 'acc-principal', periodicity: mensuel('2026-01-05'), dateWindowDays: 3, amountTolerance: { pct: 0 }, labelPattern: 'loyer' } as never);
    l.operations.push({ id: 'op-l', accountId: 'acc-principal', date: '2026-03-05', label: 'PRLV LOYER', normalizedLabel: 'prlv loyer', amount: euros(-830), state: 'locked', origin: 'imported', plannedFlowId: 'flow-loyer', plannedDate: '2026-03-05' } as never);
    const k = cles(l);
    expect(k).toContain('flowAdjustment:flow-loyer');
    const { sim, a } = await commeLePlan(l, ['goalReached:n-prec', 'flowAdjustment:flow-loyer']);
    expect(sim.margins[0]!.after - sim.margins[0]!.before).toBe(euros(20));
    expect(a.message.replace(/\s/g, ' ')).toBe('La mise de côté pour « prec » s’arrête à partir du 1 avr. 2026. « Loyer » passe à 830,00 € à partir du 1 avr. 2026. Aucun geste ne retire une nouvelle version : elle se révise à l’écran Tirelires, et le flux qui a changé se revoit à l’écran Flux prévus.');
  });
});

describe('[niveau 2] #570 · 12. « Adopter »', () => {
  it('laisse place à la proposition de la même tirelire ; se tait en le disant là où le cœur le refuse', async () => {
    const s = await magasin(depenses([['courses', 100, 200]]));
    const offre = () => {
      const l = s.load();
      const ligne = readBudgetComparison(l, lastPeriods(l, JUILLET, 6), 6, JUILLET).lines.find((x) => x.review.tirelireId === 'courses')!;
      return { ligne, offre: readAdoption(l, ligne, readRealProposals(l, JUILLET), JUILLET) };
    };
    const { ligne, offre: o } = offre();
    expect(o).toMatchObject({ kind: 'proposal', proposal: { tirelireId: 'courses' } });
    expect(readAdoption(s.load(), ligne, [], JUILLET)).toEqual({ kind: 'adopt' });
    writeAdjustmentReply(s, answerAdjustment(s.load(), JUILLET, 'recurringAdjustment:courses', 'accept'));
    expect(offre().offre).toMatchObject({ kind: 'refused', message: expect.stringContaining('avant la période suivante') });
  });
});

describe('[niveau 1] #570 · 13 et 14. la ligne de commande (I12)', () => {
  async function fichier(l: Ledger) {
    const f = join(await mkdtemp(join(tmpdir(), 'tirelire-570-')), 'b.sqlite');
    await writeFile(f, (await magasin(l)).export());
    const jouer = async (...args: string[]) => {
      let sortie = '';
      let erreur = '';
      const code = await executer(args, { dossier: process.cwd(), sortie: (t: string) => void (sortie += t), erreur: (t: string) => void (erreur += t) } as never);
      return { code, erreur, json: () => JSON.parse(sortie) };
    };
    const ecrire = async (nom: string, ...args: string[]) => {
      const p = await jouer(nom, f, '--date', LE, ...args);
      return p.code ? p : jouer(nom, f, '--date', LE, ...args, '--valider', p.json().proposal);
    };
    return { f, jouer, ecrire, lire: async (nom: string, ...args: string[]) => (await jouer(nom, f, '--date', LE, ...args)).json() };
  }

  it('répond à chaque proposition par la clé qu’a-ajuster en rend, par chacun de ses gestes', async () => {
    const c = await fichier(tout());
    const etat = async (key: string) => (await c.lire('a-ajuster')).proposals.find((p: any) => p.key === key)?.answer?.response;
    const suite: Array<[string, string, string | undefined, ...string[]]> = [
      ['provisionAtTarget:n-tf', 'accepter', 'accepted'],
      ['provisionAtTarget:n-tf', 'retirer', undefined],
      ['deficitCatchUp:enf', 'refuser', 'refused'],
      ['deficitCatchUp:enf', 'revenir', undefined],
      ['goalReached:n-prec', 'relever', 'accepted', '--cible', '90000'],
    ];
    for (const [key, reponse, attendu, ...plus] of suite) {
      const r = await c.ecrire('repondre-proposition', '--proposition', key, '--reponse', reponse, ...plus);
      expect(r.erreur, `${key} ${reponse}`).toBe('');
      expect(await etat(key)).toBe(attendu);
    }
    const avant = await readFile(c.f);
    expect((await c.ecrire('repondre-proposition', '--proposition', 'goalReached:n-prec', '--reponse', 'arreter')).erreur).toContain('déjà une réponse');
    expect((await c.ecrire('repondre-proposition', '--proposition', 'deficitCatchUp:enf', '--reponse', 'relever')).code).toBe(2);
    expect(await readFile(c.f)).toEqual(avant);
  });

  it('simule ce que le cœur simule, puis accepte l’ensemble ; un choix refusé n’écrit rien', async () => {
    const c = await fichier(tout());
    const keys = ['goalReached:n-prec', 'cushionCut:2026-04-01'];
    const attendu = simulateAdjustments(tout(), LE, keys);
    const { margins, orders, obstacles, outcomes } = await c.lire('simuler-propositions', '--propositions', keys.join(','));
    expect({ margins, orders, obstacles, outcomes }).toMatchObject(JSON.parse(JSON.stringify({ margins: attendu.margins, orders: attendu.orders, obstacles: attendu.obstacles, outcomes: attendu.outcomes })));
    const avant = await readFile(c.f);
    expect(await c.ecrire('accepter-propositions', '--propositions', `${keys[0]},goalReached:autre`)).toMatchObject({ code: 1 });
    expect(await readFile(c.f)).toEqual(avant);
    expect((await c.ecrire('accepter-propositions', '--propositions', keys.join(','))).erreur).toBe('');
    const ecrit = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(await readFile(c.f)) });
    expect(dit(ecrit.load())).toEqual(dit(acceptAdjustments(tout(), LE, keys).ledger));
    expect(ecrit.load().adjustmentAnswers.map((a) => [a.kind, a.response]).sort()).toEqual([['cushionCut', 'accepted'], ['goalReached', 'accepted']]);
  });

  it('14. deux choix sur le même besoin : a-ajuster le dit (« notWith »), simuler et accepter refusent, sans rien écrire', async () => {
    const c = await fichier(echeancePayee(700, '2026-02-10'));
    const [a, b] = (await c.lire('a-ajuster')).proposals;
    expect([a.notWith, b.notWith]).toEqual([[b.key], [a.key]]);
    const avant = await readFile(c.f);
    expect(await c.jouer('simuler-propositions', c.f, '--date', LE, '--propositions', `${a.key},${b.key}`)).toMatchObject({ code: 1, erreur: expect.stringContaining('même objectif') });
    expect(await c.ecrire('accepter-propositions', '--propositions', `${a.key},${b.key}`)).toMatchObject({ code: 1, erreur: expect.stringContaining('même objectif') });
    expect(await readFile(c.f)).toEqual(avant);
  });
});
