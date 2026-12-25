/** Tests du codeur pour #25, après le premier audit : le virement parti avant la division, l'ordre du 31, la période passée. Exemples inventés (D84). */
import { describe, expect, it } from 'vitest';
import { bankOrderStatus, checkDivision, computePlan, divisionOffered, divisionStart, flowOccurrences, orderCards, regroupOrders, standingOrderFlows, transferSplits, type DivisionDraft, type Ledger } from '../src/index.js';
import { JOUR, LIVRET, MOIS, VACANCES_A_PART, enregistrer, importer, lire, nouveauDe, op, ordre, part, projet } from './diviser-ordre-25.js';

const parts = (l: Ledger, id: string, jour: string) => transferSplits(l, jour).find((s) => s.operationId === id)?.parts.map((p) => [p.tirelireId, p.amount]);

describe('[niveau 4] #25 · point 12, un virement parti avant la division', () => {
  const divise = () => enregistrer(projet(undefined, [{ ...LIVRET(), periodicity: { ...MOIS, anchorDate: '2026-06-01' } }]), VACANCES_A_PART);

  it('importé après, il se répartit encore entre toutes les tirelires du compte', () => {
    const l = importer(divise(), op('v', '2026-06-01', -30000, 'VIR TIRELIRE LIVRET'), op('carte', '2026-06-09', -500, 'CARTE'));
    expect(parts(l, 'v', JOUR)).toEqual([['taxe', 10000], ['vacances', 20000]]);
    // Des mois de retard n'y changent rien : il sert d'abord chaque tirelire comme l'ordre d'alors, puis ce qui manque.
    const enRetard = (montant: number) => parts(importer(enregistrer(projet(), VACANCES_A_PART), op('v', '2026-06-01', -montant, 'VIR TIRELIRE LIVRET'), op('carte', '2026-06-09', -500, 'CARTE')), 'v', JOUR);
    expect(enRetard(30000)).toEqual([['taxe', 10000], ['vacances', 20000]]);
    expect(enRetard(40000)).toEqual([['taxe', 20000], ['vacances', 20000]]);
  });

  it('daté de la division ou d’après, ou en avance sur un ordre d’après, il ne sert que son ordre', () => {
    for (const date of ['2026-06-29', '2026-07-01', '2026-07-03']) {
      const l = importer(divise(), op('v', date, -30000, 'VIR TIRELIRE VACANCES'), op('carte', '2026-07-09', -500, 'CARTE'));
      const lu = transferSplits(l, '2026-07-10').find((s) => s.operationId === 'v');
      expect(lu?.parts.map((p) => [p.tirelireId, p.amount]), date).toEqual([['vacances', 30000]]);
    }
  });
});

describe('[niveau 4] #25 · points 5 et 10, un ordre au jour que le mois n’a pas', () => {
  it('l’argent du mois parti, l’ordre du 31 commence le 30 juin et se lit au budget dès mai', () => {
    const d: DivisionDraft = [VACANCES_A_PART[0]!, { ...VACANCES_A_PART[1]!, day: 31 }];
    const apres = enregistrer(projet(), d, '2026-05-10');
    expect(flowOccurrences(apres, nouveauDe(apres), '2026-05-01', '2026-07-31', '2026-05-10').map((o) => o.date)).toEqual(['2026-06-30', '2026-07-31']);
    const { t } = lire(apres, '2026-05-10');
    expect(orderCards(t).map((c) => bankOrderStatus(c, 500))).toEqual([{ kind: 'atBudget' }, { kind: 'atBudget' }]);
  });

  it('une version d’ordre qui en suit une autre, close la veille, ne compte pas deux fois', () => {
    const avant = ordre('a', 10000, [part('taxe', 10000)], { periodicity: { ...MOIS, anchorDate: '2026-01-31' }, activeTo: '2026-06-29' });
    const apres = { ...avant, id: 'b', activeFrom: '2026-06-30', activeTo: undefined as unknown as string };
    delete (apres as Partial<typeof apres>).activeTo;
    expect(standingOrderFlows([avant, apres], 'courant', 'livret', JOUR).map((f) => f.id)).toEqual(['a']);
    expect(standingOrderFlows([avant, apres], 'courant', 'livret', '2026-06-30').map((f) => f.id)).toEqual(['b']);
    // Un ordre à venir par sa seule validité reste à venir.
    expect(standingOrderFlows([{ ...apres, activeFrom: '2026-07-01' }], 'courant', 'livret', JOUR)).toEqual([]);
  });
});

it('[niveau 4] #25 · point 14 : sur une période passée, le geste ne s’offre pas et se refuse ; sur une période à venir, il se date de la date de lecture', () => {
  const l = enregistrer(projet(), VACANCES_A_PART, '2026-03-10');
  const mai = computePlan(l, '2026-05-01', JOUR);
  const t = mai.transfers.find((x) => x.accountId === 'livret')!;
  expect(divisionOffered(mai, t)).toBe(false);
  expect(checkDivision(l, mai, t, divisionStart(l, mai, t), () => 'x')).toMatchObject({ ok: false, message: expect.stringContaining('passée') });
  const juillet = computePlan(l, '2026-07-01', JOUR);
  const tj = juillet.transfers.find((x) => x.accountId === 'livret')!;
  const r = checkDivision(l, juillet, tj, regroupOrders(l, juillet, tj), () => 'x');
  expect(r.ok && r.flows.find((f) => f.id === nouveauDe(l).id)?.activeTo).toBe('2026-06-09');
});
