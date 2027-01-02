/**
 * Harnais d'audit de #755 : la marge sous le coussin ne se propose que pour une période qui n'a pas commencé (D50,
 * D96), et son acceptation cesse de valoir dès qu'une dotation peut de nouveau être baissée. Composé par l'auditeur
 * des tests du codeur, retenus et complétés ; hors registre. De niveau 2 : la règle est celle d'une décision (D96).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS,
  LedgerStore,
  acceptAdjustment,
  acceptAdjustments,
  answerAdjustment,
  computePlan,
  emptyLedger,
  euros,
  needCruise,
  amountForCruise,
  proposalKey,
  readAdjustmentChoices,
  readAlerts,
  readRealProposals,
  refuseAdjustment,
  simulateAdjustments,
  withdrawnAdjustmentAnswer,
  type AdjustmentWrite,
  type Alert,
  type Ledger,
  type Need,
  type Periodicity,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();

const LE = '2026-03-10';

/** Le foyer du défaut : 1 000 € de revenu, un objectif atteint doté de 60 €, des courses de 890 €. */
function foyer(coussin = 100): Ledger {
  const l = emptyLedger({ principalCushion: euros(coussin), periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2025-12-31' });
  l.plannedFlows.push({ id: 'sal', name: 'Salaire', kind: 'income', amount: euros(1000), accountId: 'acc-principal', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-02' }, dateWindowDays: 3 });
  const tirelire = (id: string, solde: number, need: Partial<Need> & { kind: Need['kind'] }) => {
    l.tirelires.push({ id, name: id, placement: [{ accountId: 'acc-principal', share: { kind: 'variable' } }], openingBalances: solde ? [{ accountId: 'acc-principal', amount: euros(solde) }] : [], openingDate: '2026-01-01' });
    l.needs.push({ id: `n-${id}`, tirelireId: id, priority: 20, ...need } as Need);
  };
  tirelire('prec', 600, { kind: 'goal', amount: euros(500), monthlyAmount: euros(60), priority: 10 });
  tirelire('courses', 0, { kind: 'recurring', amount: euros(890), periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' } });
  return l;
}
const ecrire = (l: Ledger, w: AdjustmentWrite): Ledger => {
  const ids = new Set(w.needs.map((n) => n.id));
  return { ...l, needs: [...l.needs.filter((n) => !ids.has(n.id)), ...w.needs], adjustmentAnswers: [...l.adjustmentAnswers.filter((a) => a.id !== w.answer.id), w.answer] };
};
const marges = (l: Ledger) => ['2026-04-01', '2026-05-01', '2026-06-01'].map((d) => computePlan(l, d, LE).totals.margin);
type Coupe = Extract<Alert, { code: 'cushionCut' }>;
const lues = (l: Ledger, today = LE, count = 4) => readAlerts(l, { today, count }, ['cushionCut']) as Coupe[];
const avril = { kind: 'cushionCut', periodStart: '2026-04-01' } as const;
const mars = { kind: 'cushionCut', periodStart: '2026-03-01' } as const;
const arreter = (l: Ledger) => ecrire(l, acceptAdjustment(l, LE, { kind: 'goalReached', needId: 'n-prec' }, { gesture: 'stop' }));

describe('#755 · une période commencée ne propose rien [niveau 2]', () => {
  it('points 1 et 3 : avril, mai, juin, chacune de 50 € ; rien pour mars ni pour février', () => {
    expect(lues(foyer()).map((a) => [a.period.start, a.gap])).toEqual([['2026-04-01', euros(50)], ['2026-05-01', euros(50)], ['2026-06-01', euros(50)]]);
    expect(readAlerts(foyer(), { today: LE, from: '2026-02-01', count: 2 }, ['cushionCut'])).toEqual([]);
    expect(readRealProposals(foyer(), LE, ['cushionCut']).map((p) => proposalKey(p.subject))).toEqual(['cushionCut:2026-04-01', 'cushionCut:2026-05-01', 'cushionCut:2026-06-01']);
  });

  it('point 1 : répondre à la période commencée est refusé, au premier jour compris', () => {
    for (const [sujet, today] of [[mars, LE], [mars, '2026-03-01'], [avril, '2026-04-01']] as const) {
      expect(() => acceptAdjustment(foyer(), today, sujet)).toThrow(/ne se lit pas/);
      expect(() => refuseAdjustment(foyer(), today, sujet)).toThrow(/ne se lit pas/);
    }
    expect(() => answerAdjustment(foyer(), LE, 'cushionCut:2026-03-01', 'accept')).toThrow(/ne se lit pas/);
    expect(() => acceptAdjustments(foyer(), LE, ['cushionCut:2026-03-01'])).toThrow(/ne se lit/);
    expect(() => simulateAdjustments(foyer(), LE, ['cushionCut:2026-03-01'])).toThrow(/ne se lit/);
  });

  it('point 3 : arrêter l’objectif, ou accepter avril, ne laisse plus rien ; les deux ordres donnent le même budget', () => {
    const arrete = arreter(foyer());
    expect(lues(arrete)).toEqual([]);
    expect(marges(arrete)).toEqual([euros(110), euros(110), euros(110)]);
    const coupe = ecrire(foyer(), acceptAdjustment(foyer(), LE, avril));
    expect(lues(coupe)).toEqual([]);
    expect(marges(coupe)).toEqual([euros(100), euros(100), euros(100)]);
    expect(computePlan(coupe, '2026-04-01', LE).lines.find((x) => x.tirelireName === 'courses')!.cruise).toBe(euros(840));
  });

  it('point 3 : coussin de 200 €, trois propositions de 90 € après l’arrêt, et le même budget des deux façons', () => {
    const arrete = arreter(foyer(200));
    expect(lues(arrete).map((a) => a.gap)).toEqual([euros(90), euros(90), euros(90)]);
    const puis = ecrire(arrete, acceptAdjustment(arrete, LE, avril));
    expect(marges(puis)).toEqual([euros(200), euros(200), euros(200)]);
    const ensemble = acceptAdjustments(foyer(200), LE, ['goalReached:n-prec', 'cushionCut:2026-04-01']).ledger;
    const budget = (l: Ledger) => l.needs.map((n) => [n.tirelireId, n.amount, n.monthlyAmount, n.activeFrom, n.activeTo].join(' ')).sort();
    expect(budget(ensemble)).toEqual(budget(puis));
  });
});

describe('#755 · 4. ce que vaut une réponse [niveau 2]', () => {
  const acceptee = () => ecrire(foyer(), acceptAdjustment(foyer(), LE, avril));
  const remonter = (l: Ledger): Ledger => ({ ...l, needs: l.needs.map((n) => (n.tirelireId === 'courses' && n.activeFrom === '2026-04-01' ? { ...n, amount: n.amount! + euros(40) } : n)) });

  it('une acceptation renaît dès qu’une dotation peut de nouveau être baissée, et s’accepte à nouveau', () => {
    const l = remonter(acceptee());
    const [a] = lues(l);
    expect(a).toMatchObject({ gap: euros(40) });
    expect(a).not.toHaveProperty('answer');
    expect(a!.options.map((o) => o.label)).toEqual(['Baisser les mises de côté', 'Refuser']);
    const w = acceptAdjustment(l, LE, avril);
    expect(w.answer).toMatchObject({ id: 'ajustement:cushionCut:2026-04-01', magnitude: euros(40) });
    expect(lues(ecrire(l, w))).toEqual([]);
  });

  it('une acceptation qui a tout baissé sans suffire vaut encore, sans geste', () => {
    const l = foyer(2000);
    const apres = ecrire(l, acceptAdjustment(l, LE, avril));
    const [a] = lues(apres);
    expect(a).toMatchObject({ cuts: [], options: [], answer: { response: 'accepted' } });
    expect(() => acceptAdjustment(apres, LE, avril)).toThrow(/déjà une réponse/);
  });

  it('une proposition renée se coche de nouveau, avec un autre choix', () => {
    const l = remonter(acceptee());
    expect(readAdjustmentChoices(l, LE).find((c) => c.key === 'cushionCut:2026-04-01')!.option).toBeDefined();
    const ensemble = acceptAdjustments(l, LE, ['goalReached:n-prec', 'cushionCut:2026-04-01']);
    expect(ensemble.writes).toHaveLength(1);
    expect(marges(ensemble.ledger)[0]).toBe(euros(120));
    const seule = acceptAdjustments(l, LE, ['cushionCut:2026-04-01']).ledger;
    expect(marges(seule)[0]).toBe(euros(100));
    expect(lues(seule)).toEqual([]);
  });

  it('sans rien à baisser, un écart qui grandit de plus que le pas d’arrondi rouvre la question', () => {
    const l = foyer(2000);
    const apres = ecrire(l, acceptAdjustment(l, LE, avril));
    const gardee = apres.adjustmentAnswers[0]!.magnitude;
    expect(gardee).toBe(euros(1950));
    // La marge est alors de 1 000 € : l'écart atteint l'ampleur gardée et le pas pour ce coussin.
    apres.settings.principalCushion = euros(1000) + gardee + apres.settings.orderRounding;
    expect(lues(apres)[0]!.answer?.response).toBe('accepted');
    apres.settings.principalCushion += 1;
    const [a] = lues(apres);
    expect(a).not.toHaveProperty('answer');
    expect(a!.options.map((o) => o.label)).toEqual(['Refuser']);
  });

  it('une réponse d’une période commencée ne se lit pas, et les baisses écrites restent', () => {
    const l = acceptee();
    expect(lues(l, '2026-04-10', 1)).toEqual([]);
    expect(l.adjustmentAnswers).toHaveLength(1);
    expect(computePlan(l, '2026-04-10').totals.margin).toBe(euros(100));
  });

  it('un refus ne change pas : il tient, se rouvre sur un écart plus grand que le pas d’arrondi, et se retire', () => {
    const l = ecrire(foyer(), refuseAdjustment(foyer(), LE, avril));
    expect(lues(l)[0]!.answer?.response).toBe('refused');
    expect(lues(l)[0]!.options.map((o) => o.label)).toEqual(['Revenir sur le refus']);
    l.settings.principalCushion += l.settings.orderRounding;
    expect(lues(l)[0]!.answer?.response).toBe('refused');
    l.settings.principalCushion += 1;
    expect(lues(l)[0]).not.toHaveProperty('answer');
    l.settings.principalCushion = euros(100);
    expect(withdrawnAdjustmentAnswer(l, 'ajustement:cushionCut:2026-04-01').answerId).toBe('ajustement:cushionCut:2026-04-01');
  });
});

describe('#755 · 2. une période à venir se calcule comme avant [niveau 2]', () => {
  it('la marge, l’écart, les baisses et le message d’avril', () => {
    const [a] = lues(foyer(2000));
    expect(a).toMatchObject({ from: '2026-04-01', margin: euros(50), gap: euros(1950), remaining: euros(1000) });
    // De la dernière priorité vers la première (D06).
    expect(a!.cuts.map((c) => [c.needId, c.cruise, c.proposedCruise])).toEqual([['n-courses', euros(890), 0], ['n-prec', euros(60), 0]]);
    expect(a!.message.replace(/\s/g, ' ')).toContain('à partir du 1 avr. 2026 ; il resterait 1 000,00 € à trouver.');
  });
});

describe('#755 · 1. par la ligne de commande, à la même date [niveau 2]', () => {
  it('a-ajuster ne porte que les périodes à venir et les compte ; répondre à la période en cours est refusé, fichier intact', async () => {
    const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
    const l = foyer();
    for (const [k, v] of Object.entries(l.settings)) store.setSetting(k as never, v as never);
    for (const key of LEDGER_KEYS) for (const row of l[key] as never[]) store.upsert(key, row);
    const cwd = mkdtempSync(join(tmpdir(), 'marge-755-'));
    writeFileSync(join(cwd, 'b.sqlite'), store.export());
    store.close();
    const jouer = async (args: string[]) => {
      let sortie = '';
      let erreur = '';
      const code = await executer(args, { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
      return { code, sortie, erreur };
    };
    const vue = await jouer(['a-ajuster', 'b.sqlite', '--date', LE]);
    expect(vue.code).toBe(0);
    const { proposals, count } = JSON.parse(vue.sortie) as { proposals: Array<{ key: string }>; count: number };
    expect(proposals.map((p) => p.key).filter((k) => k.startsWith('cushionCut'))).toEqual(['cushionCut:2026-04-01', 'cushionCut:2026-05-01', 'cushionCut:2026-06-01']);
    // Les trois marges et l'objectif atteint.
    expect(count).toBe(4);
    const avant = readFileSync(join(cwd, 'b.sqlite'));
    for (const reponse of ['accepter', 'refuser']) {
      const r = await jouer(['repondre-proposition', 'b.sqlite', '--date', LE, '--proposition', 'cushionCut:2026-03-01', '--reponse', reponse]);
      expect(r.code).not.toBe(0);
      expect(r.erreur).toMatch(/ne se lit pas/);
    }
    expect(readFileSync(join(cwd, 'b.sqlite'))).toEqual(avant);
  });
});

describe('#755 · 7. ce qui ne change pas [niveau 2]', () => {
  it('le Plan de la période en cours garde sa marge et son avertissement', () => {
    const plan = computePlan(foyer(), LE, LE);
    expect(plan.totals.margin).toBe(euros(50));
    expect(plan.warnings.map((w) => w.code)).toContain('belowCushion');
    expect(readAlerts(foyer(), { today: LE }, ['belowCushion'])).toHaveLength(1);
  });

  it('la marge sous le coussin de la période en cours se dit toujours parmi ce qui gênerait', () => {
    const { obstacles } = simulateAdjustments(foyer(), LE, ['goalReached:n-prec']);
    expect(obstacles.filter((o) => o.kind === 'belowCushion').map((o) => [o.period.start, o.already])).toEqual([['2026-03-01', euros(50)]]);
  });
});

// --- Point 9 : les baisses comptent le reste d'arrondi (D29) ---

const MOIS = ['2026-04-01', '2026-05-01', '2026-06-01'];
function foyerRythme(montant: number, periodicity: Periodicity, coussin = 100, kind: 'recurring' | 'buffer' = 'recurring'): Ledger {
  const l = emptyLedger({ principalCushion: euros(coussin), periodStartDay: 1, orderRounding: 0 });
  l.accounts.push({ id: 'acc', name: 'Compte courant', kind: 'principal', openingBalance: euros(20000), openingDate: '2025-12-31' });
  l.plannedFlows.push({ id: 'sal', name: 'Salaire', kind: 'income', amount: euros(1000), accountId: 'acc', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-02' }, dateWindowDays: 3 });
  for (const id of ['prec', 'courses']) l.tirelires.push({ id, name: id, placement: [{ accountId: 'acc', share: { kind: 'variable' } }], openingBalances: id === 'prec' ? [{ accountId: 'acc', amount: euros(600) }] : [], openingDate: '2026-01-01' });
  l.needs.push({ id: 'n-prec', tirelireId: 'prec', priority: 10, kind: 'goal', amount: euros(500), monthlyAmount: euros(60) });
  l.needs.push({ id: 'n-courses', tirelireId: 'courses', priority: 20, kind, amount: euros(montant), periodicity });
  return l;
}
const margeLe = (l: Ledger, d: string) => computePlan(l, d, LE).totals.margin;
const budgetDe = (l: Ledger) => l.needs.map((n) => [n.tirelireId, n.amount, n.monthlyAmount, n.activeFrom, n.activeTo].join(' ')).sort();

const rythmes: Array<[string, number, Omit<Periodicity, 'anchorDate'>]> = [
  ['trimestriel', 3, { interval: 3, unit: 'month' }],
  ['semestriel', 6, { interval: 6, unit: 'month' }],
  ['annuel', 12, { interval: 1, unit: 'year' }],
  ['biennal', 24, { interval: 2, unit: 'year' }],
];

describe('#755 · 9. les baisses comptent le reste d’arrondi [niveau 2]', () => {
  it('une acceptation suffit : la marge revient au coussin, ou il manque exactement ce qui était dit', () => {
    for (const [nom, n, per] of rythmes) {
      for (const ecart of [-4, -1, 0, 5, 1]) {
        for (const mois of ['03', '04', '05']) {
          for (const coussin of [100, 200, 2000]) {
            const cas = `${nom} ${ecart} c, échéance ${mois}, coussin ${coussin}`;
            const l = foyerRythme(890 * n + ecart / 100, { ...per, anchorDate: `2026-${mois}-01` }, coussin);
            const proposee = lues(l).find((a) => a.period.start === '2026-04-01')!;
            const apres = ecrire(l, acceptAdjustment(l, LE, avril));
            const nouvelle = apres.needs.find((x) => x.tirelireId === 'courses' && x.activeFrom === '2026-04-01')!;
            expect(nouvelle.amount! - n * needCruise(nouvelle), cas).toBe(0);
            for (const d of MOIS) {
              const manque = euros(coussin) - margeLe(apres, d);
              if (proposee.remaining > 0) expect(margeLe(apres, '2026-04-01'), cas).toBe(euros(coussin) - proposee.remaining);
              else {
                expect(manque, cas).toBeLessThanOrEqual(0);
                expect(manque, cas).toBeGreaterThan(-n);
              }
            }
            const restantes = lues(apres);
            if (proposee.remaining === 0) expect(restantes, cas).toEqual([]);
            else {
              const avrilLu = restantes.filter((a) => a.period.start === '2026-04-01');
              expect(avrilLu.map((a) => [a.options, a.answer?.response]), cas).toEqual([[[], 'accepted']]);
            }
            expect(budgetDe(acceptAdjustments(l, LE, ['cushionCut:2026-04-01']).ledger), cas).toEqual(budgetDe(apres));
          }
        }
      }
    }
  });

  it('les exemples : annuel 10 680 € et trimestriel 2 670 €, échéance en avril', () => {
    for (const [montant, per] of [[10680, { interval: 1, unit: 'year' }], [2670, { interval: 3, unit: 'month' }]] as const) {
      const l = foyerRythme(montant, { ...per, anchorDate: '2026-04-01' });
      const apres = ecrire(l, acceptAdjustment(l, LE, avril));
      expect(computePlan(apres, '2026-04-01', LE).lines.find((x) => x.tirelireName === 'courses')!.requested).toBe(euros(840));
      expect(MOIS.map((d) => margeLe(apres, d))).toEqual([euros(100), euros(100), euros(100)]);
      expect(lues(apres)).toEqual([]);
    }
  });

  it('avec un autre choix coché, le même budget qu’un geste après l’autre', () => {
    const l = foyerRythme(10680.05, { interval: 1, unit: 'year', anchorDate: '2026-04-01' });
    const arrete = ecrire(l, acceptAdjustment(l, LE, { kind: 'goalReached', needId: 'n-prec' }, { gesture: 'stop' }));
    // L'arrêt suffit ici à avril : la proposition cochée avec lui n'écrit rien de plus.
    const coussin = foyerRythme(10680.05, { interval: 1, unit: 'year', anchorDate: '2026-04-01' }, 200);
    const sansPrec = ecrire(coussin, acceptAdjustment(coussin, LE, { kind: 'goalReached', needId: 'n-prec' }, { gesture: 'stop' }));
    const puis = ecrire(sansPrec, acceptAdjustment(sansPrec, LE, avril));
    const ensemble = acceptAdjustments(coussin, LE, ['goalReached:n-prec', 'cushionCut:2026-04-01']).ledger;
    expect(budgetDe(ensemble)).toEqual(budgetDe(puis));
    expect(margeLe(puis, '2026-04-01')).toBe(euros(200));
    expect(lues(puis)).toEqual([]);
    expect(lues(arrete)).toEqual([]);
  });

  it('quand le seul écart est le reste d’arrondi, la croisière ne change pas et le reste disparaît', () => {
    const l = foyerRythme(10680.05, { interval: 1, unit: 'year', anchorDate: '2026-04-01' }, 50);
    const [a] = lues(l);
    expect(a).toMatchObject({ period: { start: '2026-04-01' }, gap: 5, remaining: 0 });
    expect(a!.cuts.map((c) => [c.needId, c.cruise, c.proposedCruise])).toEqual([['n-courses', euros(890), euros(890)]]);
    const apres = ecrire(l, acceptAdjustment(l, LE, avril));
    expect(MOIS.map((d) => margeLe(apres, d))).toEqual([euros(50), euros(50), euros(50)]);
    expect(lues(apres)).toEqual([]);
  });

  it('un matelas aussi : la marge revient au coussin et rien ne renaît', () => {
    for (const montant of [10680.05, 10679.96]) {
      const l = foyerRythme(montant, { interval: 12, unit: 'month', anchorDate: '2026-04-01' }, 100, 'buffer');
      const apres = ecrire(l, acceptAdjustment(l, LE, avril));
      const nouveau = apres.needs.find((x) => x.tirelireId === 'courses' && x.activeFrom === '2026-04-01')!;
      expect(nouveau.amount).toBe(12 * needCruise(nouveau));
      expect(MOIS.map((d) => margeLe(apres, d))).toEqual([euros(100), euros(100), euros(100)]);
      expect(lues(apres)).toEqual([]);
    }
  });

  it('en semaines, rien ne change : le plus grand montant entier qui tient la croisière proposée', () => {
    const l = foyerRythme(205, { interval: 1, unit: 'week', anchorDate: '2026-01-02' });
    const [a] = lues(l);
    const [coupe] = a!.cuts;
    expect(coupe!.proposedCruise).toBe(coupe!.cruise - a!.gap);
    const apres = ecrire(l, acceptAdjustment(l, LE, avril));
    const nouveau = apres.needs.find((x) => x.tirelireId === 'courses' && x.activeFrom === '2026-04-01')!;
    expect(Number.isInteger(nouveau.amount)).toBe(true);
    expect(nouveau.amount).toBe(amountForCruise(nouveau, coupe!.proposedCruise));
    expect(lues(apres)).toEqual([]);
  });
});
