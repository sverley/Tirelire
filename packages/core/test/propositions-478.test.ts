import { describe, expect, it } from 'vitest';
import {
  computePlan,
  emptyLedger,
  euros,
  exampleLedger,
  readAlerts,
  type Alert,
  type Ledger,
  type Need,
  type Tirelire,
} from '../src/index.js';

/**
 * #478 : ce que le réel dit de la dotation devient une proposition, au-delà du seuil de D96. Tests du
 * codeur. Décor : un foyer aux périodes calendaires, lu le 10 mars 2026 — la période lue est mars, la
 * précédente février.
 */

const LECTURE = '2026-03-10';
const PROPOSITIONS = ['provisionAtTarget', 'goalReached', 'payoutAdjustment', 'deficitCatchUp', 'cushionCut'] as const;
const mensuel = (anchorDate: string) => ({ interval: 1, unit: 'month' as const, anchorDate });
const deGenre = <C extends Alert['code']>(alertes: Alert[], code: C) => alertes.filter((a): a is Extract<Alert, { code: C }> => a.code === code);

function foyer(cushion = 0): Ledger {
  const l = emptyLedger({ principalCushion: cushion, periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: euros(10000), openingDate: '2025-12-31' });
  l.plannedFlows.push({ id: 'flow-salaire', name: 'Salaire', kind: 'income', amount: euros(3000), accountId: 'acc-principal', periodicity: mensuel('2026-01-02'), dateWindowDays: 3 });
  return l;
}

function avec(l: Ledger, t: Partial<Tirelire> & { id: string }, ...needs: Array<Partial<Need> & { id: string; kind: Need['kind'] }>): Ledger {
  l.tirelires.push({ name: t.id, placement: [{ accountId: 'acc-principal', share: { kind: 'variable' } }], openingBalance: 0, openingDate: '2026-01-01', ...t });
  for (const n of needs) l.needs.push({ tirelireId: t.id, priority: 20, ...n } as Need);
  return l;
}

const lire = (l: Ledger, today = LECTURE, count = 1) => readAlerts(l, { today, count }, PROPOSITIONS);

describe('#478 · 3. la provision à sa cible', () => {
  const provision = (opening: number, openingDate = '2026-01-01', amount = euros(1200)) =>
    avec(foyer(), { id: 'tf', name: 'Taxe foncière', openingBalance: opening, openingDate }, { id: 'need-tf', kind: 'dueDate', amount, periodicity: { interval: 12, unit: 'month', anchorDate: '2026-10-15' }, priority: 10 });

  it('à sa cible au début de mars et de février : suspendre sa dotation `s` périodes à partir d’avril [niveau 4]', () => {
    const [a, ...reste] = deGenre(lire(provision(euros(1200))), 'provisionAtTarget');
    expect(reste).toEqual([]);
    // Solde au 1er mars : 1 200 + 2 × 100, dont la provision retient sa cible, 1 200 (D29) ; m = 8 (mars à octobre) ;
    // E = 1 200 + 800 − 1 200 = 800 ; s = 8 : avril à novembre, reprise le 1er décembre.
    expect(a).toMatchObject({ needId: 'need-tf', tirelireId: 'tf', cruise: euros(100), held: euros(1200), target: euros(1200), dueDate: '2026-10-15', excess: euros(800), periods: 8, from: '2026-04-01', resumesOn: '2026-12-01' });
    expect(a!.message).toContain('suspendre');
  });

  it('à sa cible au début de la seule période lue : rien (point 1) [niveau 4]', () => {
    // 1 050 + 100 = 1 150 au 1er février, sous la cible ; 1 250 au 1er mars.
    expect(lire(provision(euros(1050)))).toEqual([]);
  });

  it('dans une tirelire ouverte pendant la période précédente : rien, faute de période précédente (point 1) [niveau 4]', () => {
    expect(lire(provision(euros(1500), '2026-02-15'))).toEqual([]);
    expect(lire(provision(euros(1500), '2026-03-05'))).toEqual([]);
  });

  it('une croisière nulle ne fait rien naître [niveau 4]', () => {
    expect(lire(provision(euros(10), '2026-01-01', 0))).toEqual([]);
  });
});

describe('#478 · 4. l’objectif atteint', () => {
  const objectif = (target: number | undefined) =>
    avec(foyer(), { id: 'prec', name: 'Précaution', openingBalance: euros(600) }, { id: 'need-prec', kind: 'goal', ...(target !== undefined ? { amount: target } : {}), monthlyAmount: euros(50), priority: 30 });

  it('atteint au début de mars et de février : l’arrêter à partir d’avril, ou en relever la cible [niveau 4]', () => {
    const [a, ...reste] = deGenre(lire(objectif(euros(500))), 'goalReached');
    expect(reste).toEqual([]);
    expect(a).toMatchObject({ needId: 'need-prec', tirelireId: 'prec', cruise: euros(50), held: euros(500), target: euros(500), from: '2026-04-01' });
    expect(a!.message).toMatch(/arrêter.*relever la cible/);
  });

  it('atteint au début de la seule période lue : rien [niveau 4]', () => {
    // 600 + 50 au 1er février, 700 au 1er mars : cible de 680.
    expect(lire(objectif(euros(680)))).toEqual([]);
  });

  it('sans cible, jamais atteint [niveau 4]', () => {
    expect(lire(objectif(undefined))).toEqual([]);
  });
});

describe('#478 · 5. la réserve qui ne tiendra pas', () => {
  const saison = (opening: number, periodicity?: Need['periodicity']) =>
    avec(foyer(), { id: 'saison', name: 'Saison', openingBalance: opening }, { id: 'need-saison', kind: 'payout', amount: euros(1200), ...(periodicity ? { periodicity } : {}), priority: 5 });

  it('le solde prévu passe sous zéro dans l’horizon : la plus grande part qui le garde positif [niveau 4]', () => {
    // 900 − 100 (janvier) − 100 (février) − 100 (mars) = 600 après mars ; −100 au 1er octobre ; −600 au 1er mars 2027.
    const [a, ...reste] = deGenre(lire(saison(euros(900))), 'payoutAdjustment');
    expect(reste).toEqual([]);
    expect(a).toMatchObject({
      needId: 'need-saison',
      tirelireId: 'saison',
      declaredPart: euros(100),
      proposedPart: euros(50),
      periodicityMonths: 12,
      proposedAmount: euros(600),
      from: '2026-04-01',
      horizonEnd: '2027-03-09',
      shortfallDate: '2026-10-01',
      lowest: { date: '2027-03-01', amount: euros(-600) },
      shortfallRemains: false,
    });
  });

  it('au centime : la part proposée tient, un centime de plus ne tient pas [niveau 4]', () => {
    // 1 000 − 300 = 700 après mars ; douze périodes d'avril à mars 2027 : 700 / 12 = 58,33.
    const [a] = deGenre(lire(saison(euros(1000))), 'payoutAdjustment');
    expect(a!.proposedPart).toBe(5833);
  });

  it('déjà sous zéro avant la période suivante : zéro, et le manque demeure [niveau 4]', () => {
    const [a] = deGenre(lire(saison(euros(100))), 'payoutAdjustment');
    expect(a).toMatchObject({ proposedPart: 0, proposedAmount: 0, shortfallRemains: true, shortfallDate: LECTURE });
    expect(a!.message).toContain('le manque demeure');
  });

  it('l’horizon s’arrête la veille de la prochaine occurrence de sa périodicité [niveau 4]', () => {
    const [a] = deGenre(lire(saison(euros(400), { interval: 12, unit: 'month', anchorDate: '2026-07-01' })), 'payoutAdjustment');
    // 400 − 300 = 100 après mars ; −100 au 1er mai, −200 au 1er juin ; x ≤ 100 − 200 / 3.
    expect(a).toMatchObject({ horizonEnd: '2026-06-30', shortfallDate: '2026-05-01', lowest: { date: '2026-06-01', amount: euros(-200) }, proposedPart: 3333 });
  });

  it('une réserve qui tient jusqu’à la fin de l’horizon ne fait rien naître [niveau 4]', () => {
    expect(lire(saison(euros(5000)))).toEqual([]);
  });
});

describe('#478 · 6. le déficit', () => {
  const enfants = (opening: number, openingDate = '2026-01-01') =>
    avec(foyer(), { id: 'enf', name: 'Enfants', openingBalance: opening, openingDate }, { id: 'need-enf', kind: 'recurring', amount: euros(200), periodicity: mensuel('2026-01-01') });

  it('qui gêne : le solde, dotation de la période comprise, reste négatif [niveau 4]', () => {
    // −700, −500, −300 au 1er mars ; −100 après la dotation.
    const [a] = deGenre(lire(enfants(euros(-700))), 'deficitCatchUp');
    expect(a).toEqual(expect.objectContaining({ tirelireId: 'enf', needId: 'need-enf', deficit: euros(300), date: '2026-04-01', reason: 'hinders' }));
  });

  it('qui dure : négatif au début de février et de mars [niveau 4]', () => {
    // −450, −250, −50 au 1er mars ; +150 après la dotation.
    const [a] = deGenre(lire(enfants(euros(-450))), 'deficitCatchUp');
    expect(a).toEqual(expect.objectContaining({ deficit: euros(50), date: '2026-04-01', reason: 'lasts' }));
  });

  it('ni l’un ni l’autre : rien ; ouvert pendant la période précédente, il ne dure pas [niveau 4]', () => {
    expect(lire(enfants(euros(-50), '2026-02-15'))).toEqual([]);
  });

  it('sur l’exemple lu au 20 octobre 2026, Enfants et loisirs ne propose rien [niveau 4]', () => {
    expect(deGenre(readAlerts(exampleLedger(), { today: '2026-10-20' }, PROPOSITIONS), 'deficitCatchUp')).toEqual([]);
  });
});

describe('#478 · 2. le solde prévu', () => {
  it('sur l’exemple lu au 10 janvier 2027, rien sur la taxe foncière, que le plan dit pourtant à sa cible [niveau 4]', () => {
    const l = exampleLedger();
    const tf = computePlan(l, '2027-01-10').lines.find((x) => x.needId === 'need-tf')!;
    expect(tf.held).toBe(euros(1200));
    expect(readAlerts(l, { today: '2027-01-10' }, PROPOSITIONS).filter((a) => 'tirelireId' in a && a.tirelireId === 'env-tf')).toEqual([]);
  });
});

describe('#478 · 7. la marge sous le coussin', () => {
  const budget = (cushion: number) => {
    const l = foyer(cushion);
    l.plannedFlows.push({ id: 'flow-loyer', name: 'Loyer', kind: 'fixedCharge', amount: euros(-1000), accountId: 'acc-principal', periodicity: mensuel('2026-01-05'), dateWindowDays: 3 });
    avec(l, { id: 'tf' }, { id: 'n-tf', kind: 'dueDate', amount: euros(1200), periodicity: { interval: 12, unit: 'month', anchorDate: '2026-10-15' }, priority: 10 });
    avec(l, { id: 'alim' }, { id: 'n-alim', kind: 'recurring', amount: euros(500), periodicity: mensuel('2026-01-01'), priority: 20 });
    avec(l, { id: 'prec' }, { id: 'n-prec', kind: 'goal', monthlyAmount: euros(300), priority: 30 });
    avec(l, { id: 'divers' }, { id: 'n-divers', kind: 'recurring', amount: euros(150), periodicity: mensuel('2026-01-01'), priority: 40 }, { id: 'n-sorties', kind: 'recurring', name: 'Sorties', amount: euros(100), periodicity: mensuel('2026-01-01'), priority: 40 });
    return l;
  };
  // Marge déclarée : 3 000 − 1 000 − (100 + 500 + 300 + 150 + 100) = 850.

  it('au-dessus du coussin : rien [niveau 4]', () => {
    expect(lire(budget(euros(850)))).toEqual([]);
  });

  it('de la dernière priorité vers la première, à égalité dans l’ordre inverse des lignes du plan [niveau 4]', () => {
    const [a] = deGenre(lire(budget(euros(1000))), 'cushionCut');
    // Lignes de priorité 40, dans l'ordre du plan : « divers », puis « Sorties ».
    expect(a).toMatchObject({ margin: euros(850), cushion: euros(1000), gap: euros(150), remaining: 0 });
    expect(a!.cuts.map((c) => [c.needId, c.cruise, c.proposedCruise])).toEqual([
      ['n-sorties', euros(100), 0],
      ['n-divers', euros(150), euros(100)],
    ]);
  });

  it('jamais une échéance ; ce qui reste de l’écart quand les croisières ne suffisent pas [niveau 4]', () => {
    const [a] = deGenre(lire(budget(euros(2000))), 'cushionCut');
    expect(a!.cuts.map((c) => [c.needId, c.proposedCruise])).toEqual([
      ['n-sorties', 0],
      ['n-divers', 0],
      ['n-prec', 0],
      ['n-alim', 0],
    ]);
    expect(a).toMatchObject({ gap: euros(1150), remaining: euros(100) });
  });

  it('sur l’exemple lu au 20 octobre 2026 : 630 € de marge, rien pour 600 € ; 700 € et 1 000 € de coussin [niveau 4]', () => {
    const coussin = (c: number) => {
      const l = exampleLedger();
      l.settings.principalCushion = c;
      return deGenre(readAlerts(l, { today: '2026-10-20' }, ['cushionCut']), 'cushionCut');
    };
    expect(coussin(euros(600))).toEqual([]);
    const [a] = coussin(euros(700));
    expect(a!.margin).toBe(euros(630));
    expect(a!.cuts.map((c) => [c.tirelireName, c.cruise, c.proposedCruise])).toEqual([['Divers et sorties', euros(250), euros(180)]]);
    const [b] = coussin(euros(1000));
    expect(b!.cuts.map((c) => [c.tirelireName, c.cruise, c.proposedCruise])).toEqual([
      ['Divers et sorties', euros(250), 0],
      ['Épargne de précaution', euros(300), euros(180)],
    ]);
  });

  it('sans revenu prévu, ou sans besoin en vigueur : rien [niveau 4]', () => {
    const l = budget(euros(2000));
    l.plannedFlows = l.plannedFlows.filter((f) => f.kind !== 'income');
    expect(deGenre(lire(l), 'cushionCut')).toEqual([]);
    expect(lire(foyer(euros(5000)))).toEqual([]);
  });
});

describe('#478 · 8 et 9. readAlerts les rend, et rien ne s’écrit', () => {
  const tout = () => {
    const l = foyer(euros(3000));
    avec(l, { id: 'tf', openingBalance: euros(1200) }, { id: 'n-tf', kind: 'dueDate', amount: euros(1200), periodicity: { interval: 12, unit: 'month', anchorDate: '2026-10-15' }, priority: 10 });
    avec(l, { id: 'prec', openingBalance: euros(600) }, { id: 'n-prec', kind: 'goal', amount: euros(500), monthlyAmount: euros(50), priority: 30 });
    avec(l, { id: 'saison', openingBalance: euros(900) }, { id: 'n-saison', kind: 'payout', amount: euros(1200), priority: 5 });
    avec(l, { id: 'enf', openingBalance: euros(-700) }, { id: 'n-enf', kind: 'recurring', amount: euros(200), periodicity: mensuel('2026-01-01') });
    return l;
  };

  it('chaque genre à part, que `only` demande ; ceux de la date une fois, quelles que soient les périodes lues ; le coussin par période [niveau 4]', () => {
    const l = tout();
    const trois = readAlerts(l, { today: LECTURE, count: 3 });
    const codes = trois.map((a) => a.code).filter((c) => (PROPOSITIONS as readonly string[]).includes(c));
    expect(codes).toEqual(['provisionAtTarget', 'goalReached', 'payoutAdjustment', 'deficitCatchUp', 'cushionCut', 'cushionCut', 'cushionCut']);
    expect(deGenre(trois, 'cushionCut').map((a) => a.period.key)).toEqual(['2026-03', '2026-04', '2026-05']);
    expect(readAlerts(l, { today: LECTURE, from: '2026-06-01', count: 2 }, ['goalReached'])).toHaveLength(1);
    for (const c of PROPOSITIONS) expect(readAlerts(l, { today: LECTURE }, [c]).map((a) => a.code)).toEqual([c]);
  });

  it('un message en français, au vouvoiement, ses montants et ses dates portés à part [niveau 4]', () => {
    for (const a of readAlerts(tout(), { today: LECTURE }, PROPOSITIONS)) {
      expect(a.message).toMatch(/vous/);
      expect(a.message).not.toMatch(/\b(?:tu|toi|ton|ta|tes|te)\b/i);
    }
  });

  it('sans tirelire (U5), aucune [niveau 4]', () => {
    expect(lire(foyer(euros(5000)), LECTURE, 3)).toEqual([]);
  });

  it('la base lue est identique avant et après (I10) [niveau 4]', () => {
    const l = tout();
    const copie = structuredClone(l);
    readAlerts(l, { today: LECTURE, count: 3 });
    expect(l).toEqual(copie);
  });
});
