/** Tests du codeur pour #25, après le premier audit : le virement parti avant la division, l'ordre du 31, la période passée. Exemples inventés (D84). */
import { describe, expect, it } from 'vitest';
import { CHARGES_ELEMENT, bankOrderStatus, checkDivision, computePlan, divisionOffered, divisionStart, flowOccurrences, orderCards, regroupOrders, standingOrderFlows, transferSplits, type DivisionDraft, type Ledger } from '../src/index.js';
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

describe('[niveau 4] #25 · point 12, l’ordre d’alors', () => {
  const split = (l: Ledger, jour = JOUR) => transferSplits(l, jour).find((s) => s.operationId === 'v')!;
  const carte = op('carte', '2026-06-09', -500, 'CARTE');
  const lu = (l: Ledger, jour?: string) => split(l, jour)?.parts.filter((p) => p.amount > 0).map((p) => [p.tirelireId, p.amount]);
  /** Taxe et Vacances ont chacune leur ordre depuis janvier ; Noël en reçoit un en juin. */
  const noelEnPlus = (jour = JOUR) => {
    const l = projet({ taxe: 10000, vacances: 20000, noel: 3000 }, [ordre('a', 10000, [part('taxe', 10000)], { labelPattern: 'TIRELIRE TAXE' }), ordre('b', 20000, [part('vacances', 20000)], { labelPattern: 'TIRELIRE VACANCES' })]);
    return enregistrer(l, [{ key: 'a', flowId: 'a', elements: ['taxe'] }, { key: 'b', flowId: 'b', elements: ['vacances'] }, { key: 'nouveau-1', elements: ['noel'] }], jour);
  };

  it('deux fois le montant d’alors reprennent deux occurrences, et la part des charges d’alors compte autant de fois', () => {
    const l = enregistrer(projet(undefined, [{ ...LIVRET(), amount: -34000 }], 4000), [{ key: 'livret-ordre', flowId: 'livret-ordre', elements: ['taxe', CHARGES_ELEMENT] }, { key: 'nouveau-1', elements: ['vacances'] }]);
    const une = split(importer(l, op('v', '2026-06-01', -34000, 'VIR TIRELIRE LIVRET'), carte));
    expect(une.occurrences.map((o) => o.date)).toEqual(['2026-06-01']);
    const deux = split(importer(l, op('v', '2026-06-01', -68000, 'VIR TIRELIRE LIVRET'), carte));
    expect(deux.occurrences).toHaveLength(2);
    expect(deux.forCharges - une.forCharges).toBe(4000);
  });

  it('un virement du montant même de l’ordre, ou dont les virements d’avant n’ont pas servi l’autre tirelire, ne sert que son ordre', () => {
    const l = noelEnPlus();
    // Le virement de mai, importé, a rapproché son ordre et n'a servi que Vacances.
    const avec = importer(l, op('mai', '2026-05-01', -20000, 'VIR TIRELIRE VACANCES'));
    expect(lu(importer(avec, op('v', '2026-06-01', -40000, 'VIR TIRELIRE VACANCES'), carte))).toEqual([['vacances', 40000]]);
    const meme = split(importer(l, op('v', '2026-06-01', -20000, 'VIR TIRELIRE VACANCES'), carte));
    expect(meme?.parts.filter((p) => p.amount > 0).map((p) => p.tirelireId) ?? ['vacances']).toEqual(['vacances']);
  });

  it('un virement passé après la division, dans la période où un ordre nouveau part plus tard, ne sert que son ordre', () => {
    const l = enregistrer(projet(), [VACANCES_A_PART[0]!, { ...VACANCES_A_PART[1]!, day: 5 }]);
    expect(nouveauDe(l).periodicity.anchorDate).toBe('2026-07-05');
    expect(lu(importer(l, op('v', '2026-07-01', -30000, 'VIR TIRELIRE LIVRET'), op('carte', '2026-07-02', -500, 'CARTE')), '2026-07-03')).toEqual([['taxe', 30000]]);
  });

  it('au solde de départ inconnu, le retard des tirelires sorties de l’ordre compte aussi', () => {
    const l = enregistrer(projet(), VACANCES_A_PART);
    const { openingBalance: _s, ...livret } = l.accounts[1]!;
    const s = split(importer({ ...l, accounts: [l.accounts[0]!, livret] }, op('v', '2026-06-01', -60000, 'VIR TIRELIRE LIVRET'), carte));
    expect(s.occurrences).toHaveLength(2);
    expect(s.parts.map((p) => [p.tirelireId, p.amount, p.advance])).toEqual([['taxe', 40000, 0], ['vacances', 20000, 0]]);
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
