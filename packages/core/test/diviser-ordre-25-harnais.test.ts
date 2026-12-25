/**
 * Harnais d'audit de #25 : diviser le virement permanent d'un compte en plusieurs ordres, et les regrouper, au cœur et
 * par la ligne de commande ; un test par point du « Fait quand ». Niveau 0 : un geste ne touche ni un ordre qui ne
 * change pas, ni une opération, ni le passé d'un ordre ; niveau 1 : simple par défaut (I4), hors de l'assistant (I11),
 * par la ligne de commande (I12) ; niveau 2, le reste. L'écran : `apps/web/test/diviser-ordre-25-ecran-harnais.test.ts`.
 * Exemples inventés (D84).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  CHARGES_ELEMENT, LEDGER_KEYS, LedgerStore, MAIN_ACCOUNT_ID, addDraftOrder, checkDivision, nouveauBrouillon, resumeDeLAssistant, divisionOffered, divisionStart, flowOccurrences, indexLedger, labelRecognizer, placeElement, planCardGestures, bankOrderStatus, orderCards, readDivision, regroupOrders,
  tirelireBalance, transferSplits, type DivisionDraft, type Ledger, type PlannedFlow, type Settings,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';
import { JOUR, LIVRET, MOIS, VACANCES_A_PART, enregistrer, importer, lire, nouveauDe, op, ordre, part, projet, verifier } from './diviser-ordre-25.js';

const division = (l: Ledger, d: DivisionDraft, jour = JOUR) => readDivision(l, lire(l, jour).plan, lire(l, jour).t, d);
const debut = (l: Ledger) => divisionStart(l, lire(l).plan, lire(l).t);
const regrouper = (l: Ledger, jour = JOUR) => regroupOrders(l, lire(l, jour).plan, lire(l, jour).t);
const refus = (l: Ledger, d: DivisionDraft) => {
  const r = verifier(l, d);
  return r.ok ? '' : r.message;
};
const flux = (l: Ledger, id: string) => l.plannedFlows.find((f) => f.id === id)!;
/** Un ordre par tirelire, de même montant et de même jour. */
const QUATRE = { taxe: 10000, vacances: 10000, noel: 10000, livre: 10000 };

describe('[niveau 2] #25 · diviser', () => {
  it('[niveau 1] points 1 et 2, I4 : un seul ordre sans rien demander ; diviser s’offre à deux éléments, ou deux ordres', () => {
    const sans = projet(undefined, []);
    expect(lire(sans).t.proposal).toMatchObject({ amount: 30000 });
    expect(planCardGestures(sans, lire(sans).t)).toEqual(['record', 'modifyBeforeRecord']);
    const offre = (l: Ledger) => divisionOffered(lire(l).plan, lire(l).t);
    expect(offre(sans)).toBe(true);
    expect(offre(projet({ taxe: 10000 }, [ordre('a', 10000, [part('taxe', 10000)])]))).toBe(false);
    expect(offre(projet({ taxe: 10000 }, [], 5000))).toBe(true);
    expect(offre(projet({ taxe: 10000 }, [ordre('a', 5000, [part('taxe', 5000)]), ordre('b', 5000, [part('taxe', 5000)])]))).toBe(true);
  });

  it('point 3 : le panneau s’ouvre sur les ordres enregistrés, ou l’ordre proposé ; ce qu’aucun ne nomme, ou que deux nomment, est à ranger et empêche d’enregistrer', () => {
    expect(debut(projet(undefined, []))).toEqual([{ key: 'propose', elements: ['taxe', 'vacances'] }]);
    const l = projet({ taxe: 10000, vacances: 20000, noel: 3000 }, [ordre('a', 30000, [part('taxe', 10000), part('vacances', 20000)]), ordre('b', 20000, [part('vacances', 20000)], { labelPattern: 'VACANCES' })], 4000);
    expect(debut(l)).toEqual([{ key: 'a', flowId: 'a', elements: ['taxe', CHARGES_ELEMENT] }, { key: 'b', flowId: 'b', elements: [] }]);
    expect(refus(l, debut(l))).toMatch(/À ranger|à ranger/);
    expect(refus(l, debut(l))).toMatch(/« Vacances », « Noel »/);
    expect(refus(l, [...debut(l).map((o) => ({ ...o, elements: ['taxe', 'vacances', 'noel', CHARGES_ELEMENT] }))])).toContain('deux ordres');
  });

  it('point 4 : la demande, le montant arrondi au-dessus, modifiable ; un montant qui ne laisse rien à une tirelire est refusé, en la nommant', () => {
    const l = projet({ taxe: 10200, vacances: 20100 });
    const d = division(l, VACANCES_A_PART);
    expect(d.requested).toBe(30300);
    expect(d.orders.map((o) => [o.requested, o.amount, o.status])).toEqual([[10200, 10500, 'changed'], [20100, 20500, 'new']]);
    const trop = verifier(projet(), [{ key: 'livret-ordre', flowId: 'livret-ordre', elements: ['taxe', 'vacances'], amount: 10000 }]);
    expect(trop).toMatchObject({ ok: false });
    expect(trop.ok ? '' : trop.message).toContain('« Vacances »');
    expect(refus(l, [VACANCES_A_PART[0]!, { ...VACANCES_A_PART[1]!, amount: null }])).toContain('montant');
  });

  it('points 5, 7 et 9 : l’exemple, ce qui est à faire chez la banque, puis deux ordres au budget, sans écart', () => {
    const l = projet();
    const r = verifier(l, VACANCES_A_PART);
    expect(r).toMatchObject({ ok: true, removed: [], bank: [{ kind: 'change', flowId: 'livret-ordre', label: 'TIRELIRE LIVRET', from: 30000, to: 10000 }, { kind: 'create', label: 'TIRELIRE VACANCES', day: 1, amount: 20000, start: '2026-07-01' }] });
    const apres = enregistrer(l, VACANCES_A_PART);
    const { t } = lire(apres);
    expect(t.ranged).toBe(true);
    expect(orderCards(t).map((c) => bankOrderStatus(c, 500))).toEqual([{ kind: 'atBudget' }, { kind: 'atBudget' }]);
    expect(lire(apres).plan.warnings.filter((w) => w.accountId === 'livret')).toEqual([]);
    expect(nouveauDe(apres)).toMatchObject({ name: 'Virement Vacances', amount: -20000, accountId: 'courant', counterpartAccountId: 'livret', labelPattern: 'TIRELIRE VACANCES', action: { allocation: [part('vacances', 20000)] } });
  });

  it('[niveau 0] point 6 : un ordre qui ne change pas n’est pas réécrit ; un ordre qui change garde son libellé, sa date, son rythme et son état', () => {
    const garde = ordre('noel-ordre', 9000, [{ tirelireId: 'noel', share: { kind: 'percent', pct: 80 } }], { labelPattern: 'NOEL', kept: { amount: 3000 } });
    const trimestre = { ...LIVRET(), amount: -90000, periodicity: { ...MOIS, interval: 3 }, action: { allocation: [part('taxe', 30000), part('vacances', 60000)], state: 'lock' as const } };
    const l = projet({ taxe: 10000, vacances: 20000, noel: 3000 }, [trimestre, garde]);
    const d = placeElement(addDraftOrder(debut(l)), 'vacances', 'nouveau-1');
    const apres = enregistrer(l, d);
    expect(flux(apres, 'noel-ordre')).toBe(garde);
    expect(flux(apres, 'livret-ordre')).toEqual({ ...trimestre, amount: -30000, action: { allocation: [part('taxe', 30000)], state: 'lock' } });
    expect(nouveauDe(apres).periodicity.interval).toBe(1);
    // Rien ne change : rien ne s'écrit, et rien n'est à faire chez la banque.
    expect(verifier(l, debut(l))).toMatchObject({ ok: true, flows: [], removed: [], bank: [] });
  });

  it('points 7 et 8 : la part des charges seule, et un libellé qui se confondrait, proposé autrement et refusé s’il est saisi', () => {
    const l = projet({ taxe: 10000, 'livret bis': 5000 }, [ordre('livret-ordre', 15000, [part('taxe', 10000), part('livret bis', 5000)])], 6000);
    const d: DivisionDraft = [{ key: 'livret-ordre', flowId: 'livret-ordre', elements: ['taxe'] }, { key: 'n1', elements: [CHARGES_ELEMENT] }, { key: 'n2', elements: ['livret bis'] }];
    const lus = division(l, d).orders;
    expect(lus.slice(1).map((o) => o.label)).toEqual(['TIRELIRE CHARGES', 'TIRELIRE BIS']);
    // Sans rien qui s'y confonde, le nom du compte suit.
    expect(division(projet({ taxe: 10000 }, [], 6000), [{ key: 'a', elements: ['taxe'] }, { key: 'b', elements: [CHARGES_ELEMENT] }]).orders[1]).toMatchObject({ label: 'TIRELIRE CHARGES LIVRET', name: 'Virement Charges Livret' });
    const op2 = (label: string) => op('x', JOUR, -1, label);
    for (const [a, b] of [['TIRELIRE LIVRET', lus[1]!.label!], ['TIRELIRE LIVRET', lus[2]!.label!], [lus[1]!.label!, lus[2]!.label!]] as const) {
      // « TIRELIRE CHARGES LIVRET » se lirait par « TIRELIRE LIVRET » : l'application propose autre chose.
      expect(labelRecognizer(a)(op2(b)), `${a} / ${b}`).toBeUndefined();
      expect(labelRecognizer(b)(op2(a)), `${b} / ${a}`).toBeUndefined();
    }
  });

  it('point 8 : la longueur, le vide et la confusion avec l’ordre d’un autre compte sont refusés, en le nommant ; le libellé d’un ordre déjà posé se saisit', () => {
    const l = projet();
    l.accounts.push({ id: 'pel', name: 'Pel', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01' });
    l.plannedFlows.push(ordre('pel-ordre', 5000, [], { name: 'Virement Pel', counterpartAccountId: 'pel', labelPattern: 'VIR PROJET MAISON' }));
    const avec = (label: string): DivisionDraft => [VACANCES_A_PART[0]!, { ...VACANCES_A_PART[1]!, label }];
    expect(refus(l, avec('COFFRE ROUGE'))).toBe('');
    expect(refus(l, avec('VIR PROJET MAISON 2'))).toContain('« Virement Pel »');
    expect(refus(l, avec('TIRELIRE LIVRET VACANCES'))).toContain('« TIRELIRE LIVRET »');
    expect(refus(l, avec('A'.repeat(36)))).toContain('36 caractères');
    expect(refus(l, avec('A'.repeat(35)))).toBe('');
    expect(refus(l, avec(' '))).toContain('libellé');
    expect(refus(l, avec('VACANCES (ETE'))).toContain('signe');
    // Un ordre arrêté n'est plus en vigueur : son libellé se reprend.
    l.plannedFlows.at(-1)!.activeTo = '2026-05-31';
    expect(refus(l, avec('VIR PROJET MAISON 2'))).toBe('');
  });

  it('point 10 : le premier virement, à son jour dans la période, ou à la suivante quand l’argent est parti ou que le relevé le montre absent', () => {
    const premier = (l: Ledger, jour: string, day?: number) => division(l, [VACANCES_A_PART[0]!, { ...VACANCES_A_PART[1]!, ...(day ? { day } : {}) }], jour).orders[1]!;
    const au15 = projet(undefined, [{ ...LIVRET(), periodicity: { ...MOIS, anchorDate: '2026-01-15' } }]);
    expect(premier(au15, JOUR)).toMatchObject({ day: 15, start: '2026-06-15' });
    expect(premier(au15, '2026-06-15')).toMatchObject({ start: '2026-07-15', alreadySent: '2026-06-15' });
    // Attendue, non reçue : l'argent n'est pas parti ; au jour de l'ordre nouveau, le relevé tranche (#28).
    const suivi = importer(projet(), op('carte', '2026-06-09', -500, 'CARTE BOULANGERIE'));
    expect(premier(suivi, JOUR)).toMatchObject({ start: '2026-07-01', missed: '2026-06-01' });
    expect(premier(suivi, JOUR).alreadySent).toBeUndefined();
    expect(premier(suivi, JOUR, 20)).toMatchObject({ start: '2026-06-20' });
    const recu = importer(suivi, op('v', '2026-06-01', -30000, 'VIR TIRELIRE LIVRET'));
    expect(premier(recu, JOUR, 20)).toMatchObject({ start: '2026-07-20', alreadySent: '2026-06-01' });
    expect(refus(projet(), [VACANCES_A_PART[0]!, { ...VACANCES_A_PART[1]!, day: 32 }])).toContain('1 à 31');
  });

  it('point 10 : le 31, d’une période de février, reste le 31', () => {
    const apres = enregistrer(projet(undefined, []), [{ key: 'n1', elements: ['taxe'], day: 31 }, { key: 'n2', elements: ['vacances'], day: 5 }], '2026-02-03');
    const f = apres.plannedFlows.find((x) => x.labelPattern === 'TIRELIRE TAXE')!;
    expect(flowOccurrences(apres, f, '2026-01-01', '2026-04-30', '2026-02-03').map((o) => o.date)).toEqual(['2026-02-28', '2026-03-31', '2026-04-30']);
  });

  it('points 5 et 10 : un ordre nouveau le 31, dans un mois qui n’en a que 30, est au budget dès qu’il est enregistré', () => {
    const au31 = projet(undefined, [{ ...LIVRET(), periodicity: { ...MOIS, anchorDate: '2026-01-31' } }]);
    const apres = enregistrer(au31, VACANCES_A_PART);
    expect(flowOccurrences(apres, nouveauDe(apres), '2026-05-01', '2026-07-31', JOUR).map((o) => o.date)).toEqual(['2026-06-30', '2026-07-31']);
    const { t } = lire(apres);
    expect(t.inNoOrder ?? []).toEqual([]);
    expect(t.bankOrder!.flowIds).toHaveLength(2);
    expect(orderCards(t).map((c) => bankOrderStatus(c, 500))).toEqual([{ kind: 'atBudget' }, { kind: 'atBudget' }]);
  });

  it('la part des charges se relit dans l’ordre où elle est rangée ; un rangement que les montants ne tiennent pas est refusé', () => {
    const l = projet(undefined, [LIVRET()], 5000);
    const d: DivisionDraft = [{ key: 'livret-ordre', flowId: 'livret-ordre', elements: ['taxe'] }, { key: 'n1', elements: ['vacances', CHARGES_ELEMENT] }];
    const apres = enregistrer(l, d);
    expect(lire(apres).t.perOrder!.map((o) => [o.permanent, !!o.charges])).toEqual([[10000, false], [25000, true]]);
    expect(refus(l, [{ ...d[0]!, amount: 40000 }, d[1]!])).toContain('part des charges');
  });

  it('point 3 : un compte divisé dont un ordre ne nommait rien se range', () => {
    const l = projet(undefined, [LIVRET(), ordre('vide', 5000, [], { labelPattern: 'EPARGNE LIBRE' })]);
    expect(lire(l).t.ranged).toBeUndefined();
    const apres = enregistrer(l, placeElement(debut(l), 'vacances', 'vide'));
    expect(lire(apres).t.ranged).toBe(true);
  });
});

describe('[niveau 2] #25 · à l’import', () => {
  it('point 11 : quatre ordres de même montant et de même jour ; chaque ligne rapproche le sien et sert ses seules tirelires', () => {
    const l = projet(QUATRE, [ordre('livret-ordre', 40000, Object.keys(QUATRE).map((id) => part(id, 10000)))]);
    const d = [['livret-ordre', 'taxe'], ['n1', 'vacances'], ['n2', 'noel'], ['n3', 'livre']].map(([key, e], i) => ({ key: key!, elements: [e!], ...(i ? {} : { flowId: key! }) }));
    const divise = enregistrer(l, d);
    const ordres = lire(divise).t.perOrder!.map((o) => flux(divise, o.flowId));
    const ops = ordres.map((f, i) => op(`o${i}`, '2026-07-02', -10000, `VIR SEPA ${f.labelPattern}`));
    const lu = importer(divise, ...ops);
    ordres.forEach((f, i) => {
      expect(lu.operations.find((o) => o.id === `o${i}`)).toMatchObject({ plannedFlowId: f.id, plannedDate: '2026-07-01' });
      expect(lu.subOperations.filter((s) => s.operationId === `o${i}`).map((s) => s.tirelireId)).toEqual(f.action!.allocation!.map((a) => a.tirelireId));
    });
  });

  const ranges = (charges = 0): PlannedFlow[] => [ordre('taxe-ordre', 10000 + charges, [part('taxe', 10000)], { name: 'Taxe', labelPattern: 'TIRELIRE TAXE' }), ordre('vacances-ordre', 20000, [part('vacances', 20000)], { name: 'Vacances', labelPattern: 'TIRELIRE VACANCES' })];
  /** Deux mois de retard chacun, un relevé qui le montre. */
  const enRetard = (label: string, montant: number, charges = 0, date = '2026-02-03') => {
    const l = projet(undefined, ranges(charges), charges);
    return transferSplits(importer(l, op('gros', date, -montant, label), op('carte', '2026-02-09', -500, 'CARTE')), '2026-02-10').find((s) => s.operationId === 'gros');
  };

  it('point 12 : 400 € « TIRELIRE VACANCES » en retard de deux mois vont à Vacances, même si Taxe manque', () => {
    for (const date of ['2026-02-03', '2026-02-08']) {
      const s = enRetard('VIR TIRELIRE VACANCES', 40000, 0, date)!;
      expect(s.parts.map((p) => [p.tirelireId, p.amount]), date).toEqual([['vacances', 40000]]);
      expect(new Set(s.occurrences.map((o) => o.flowId))).toEqual(new Set(['vacances-ordre']));
      expect(s.occurrences).toHaveLength(2);
    }
  });

  it('point 12 : la part des charges n’est servie que par l’ordre qui la porte ; un virement que rien ne rattache à un ordre se répartit comme aujourd’hui', () => {
    expect(enRetard('VIR TIRELIRE VACANCES', 50000, 5000)).toMatchObject({ forCharges: 0, unallocated: 0, parts: [{ tirelireId: 'vacances', amount: 50000, advance: 10000 }] });
    const s = enRetard('VIR TIRELIRE TAXE', 30000, 5000)!;
    expect(s.forCharges).toBe(10000);
    expect(s.parts.map((p) => [p.tirelireId, p.amount])).toEqual([['taxe', 20000]]);
    const l = projet(undefined, ranges());
    const autre = transferSplits(importer(l, op('gros', '2026-02-03', -60000, 'VIREMENT RATTRAPAGE', { transferAccountId: 'livret' }), op('carte', '2026-02-09', -500, 'CARTE')), '2026-02-10')[0]!;
    expect(autre.parts.map((p) => [p.tirelireId, p.amount])).toEqual([['taxe', 20000], ['vacances', 40000]]);
  });

  const importeApres = (l: Ledger, montant: number, libelle: string) =>
    transferSplits(importer(l, op('v', '2026-06-01', -montant, libelle), op('carte', '2026-06-09', -500, 'CARTE')), JOUR).find((x) => x.operationId === 'v')!;

  it('point 12 : un virement parti avant la division et importé après se répartit entre toutes les tirelires du compte, comme l’ordre qui l’a viré', () => {
    const s = importeApres(enregistrer(projet(), VACANCES_A_PART), 30000, 'VIR TIRELIRE LIVRET');
    expect(s.parts.map((p) => [p.tirelireId, p.amount])).toEqual([['taxe', 10000], ['vacances', 20000]]);
  });

  it('point 12 : ce virement ne reprend que l’occurrence qu’il a payée, pas des mois qui manquent', () => {
    // 300 € étaient l'ordre entier d'alors : janvier et février, jamais reçus, le restent.
    const s = importeApres(enregistrer(projet(), VACANCES_A_PART), 30000, 'VIR TIRELIRE LIVRET');
    expect(s.occurrences.map((o) => o.date)).toEqual(['2026-06-01']);
  });

  it('point 12 : un ordre nouveau pour une autre tirelire ne change rien au virement d’un ordre déjà rangé', () => {
    const l = projet({ taxe: 10000, vacances: 20000, noel: 3000 }, ranges());
    const [a, b] = l.plannedFlows.filter((f) => f.kind === 'transfer');
    const avec = enregistrer(l, [{ key: 'a', flowId: a!.id, elements: ['taxe'] }, { key: 'b', flowId: b!.id, elements: ['vacances'] }, { key: 'nouveau-1', elements: ['noel'] }]);
    // Taxe a son propre ordre depuis toujours : « TIRELIRE VACANCES » ne l'a jamais servie.
    expect(importeApres(avec, 40000, 'VIR TIRELIRE VACANCES').parts.filter((p) => p.amount > 0).map((p) => p.tirelireId)).not.toContain('taxe');
  });
});

describe('[niveau 2] #25 · regrouper', () => {
  it('points 13 et 15 : diviser puis regrouper rend un ordre au budget, avec le libellé et la date d’origine', () => {
    const l = projet();
    const divise = enregistrer(l, VACANCES_A_PART);
    const r = verifier(divise, regrouper(divise));
    expect(r).toMatchObject({ ok: true, removed: [nouveauDe(divise).id], bank: [{ kind: 'change', from: 10000, to: 30000 }, { kind: 'end', name: 'Virement Vacances', amount: 20000 }] });
    const apres = enregistrer(divise, regrouper(divise));
    expect(flux(apres, 'livret-ordre')).toEqual(LIVRET());
    expect(bankOrderStatus(lire(apres).t, 500)).toEqual({ kind: 'atBudget' });
  });

  it('[niveau 0] point 14 : un ordre vidé s’arrête la veille, et garde son passé ; opérations et soldes ne bougent pas', () => {
    const avant = importer(enregistrer(projet(), VACANCES_A_PART, '2026-03-10'), op('v', '2026-04-01', -20000, 'VIR TIRELIRE VACANCES'), op('t', '2026-04-01', -10000, 'VIR TIRELIRE LIVRET'));
    const id = nouveauDe(avant).id;
    expect(avant.operations.find((o) => o.id === 'v')!.plannedFlowId).toBe(id);
    const apres = enregistrer(avant, regrouper(avant));
    expect(flux(apres, id)).toMatchObject({ activeTo: '2026-06-09' });
    expect(flux(apres, id).deletedAt).toBeUndefined();
    expect(flowOccurrences(apres, flux(apres, id), '2026-01-01', '2027-01-01', JOUR).map((o) => o.date)).toEqual(['2026-04-01', '2026-05-01', '2026-06-01']);
    expect(apres.operations).toBe(avant.operations);
    expect(apres.subOperations).toBe(avant.subOperations);
    // Relire le relevé après le geste ne reclasse rien.
    const relu = importer(apres);
    expect(relu.operations).toEqual(avant.operations);
    expect(relu.subOperations).toEqual(avant.subOperations);
    const solde = (l: Ledger, e: string) => tirelireBalance(l.tirelires.find((x) => x.id === e)!, indexLedger(l), JOUR);
    for (const e of ['taxe', 'vacances']) expect(solde(apres, e)).toBe(solde(avant, e));
    expect(lire(apres).t.bankOrder!.flowIds).toEqual(['livret-ordre']);
  });

  it('[niveau 0] point 14 : sans occurrence avant ce jour, mais reprise par une opération, l’ordre s’arrête sans se supprimer', () => {
    const divise = enregistrer(projet(), VACANCES_A_PART);
    const id = nouveauDe(divise).id;
    const avec = { ...divise, operations: [op('v', '2026-06-29', -20000, 'VIR', { plannedFlowId: id, plannedDate: '2026-07-01', state: 'locked' })] };
    const r = verifier(avec, regrouper(avec));
    expect(r).toMatchObject({ ok: true, removed: [] });
    expect(flux(enregistrer(avec, regrouper(avec)), id).activeTo).toBe('2026-06-09');
  });

  it('point 17 : deux divisions hors ligne se retrouvent ; rien n’est perdu, la carte le dit, et le panneau les range', () => {
    const l = projet();
    const [a, b] = [enregistrer(l, VACANCES_A_PART), enregistrer(l, VACANCES_A_PART)];
    const fusion = { ...a, plannedFlows: [...a.plannedFlows, nouveauDe(b)] };
    expect(lire(fusion).t.inSeveralOrders).toEqual([{ tirelireId: 'vacances', tirelireName: 'Vacances' }]);
    const d = debut(fusion);
    expect(division(fusion, d).elements.find((e) => e.id === 'vacances')!.orderKey).toBeUndefined();
    const apres = enregistrer(fusion, placeElement(d, 'vacances', nouveauDe(a).id));
    expect(lire(apres).t.ranged).toBe(true);
    expect(flux(apres, nouveauDe(b).id).deletedAt).toBeDefined();
    expect(flux(apres, nouveauDe(a).id)).toBe(nouveauDe(a));
  });
});

const SQL = await initSqlJs();

/** Le compte principal d'un fichier porte l'identifiant que l'application lui donne. */
const duFichier = (l: Ledger): Ledger => JSON.parse(JSON.stringify(l).replaceAll('"courant"', JSON.stringify(MAIN_ACCOUNT_ID)));
async function fichier(projete: Ledger): Promise<string> {
  const l = duFichier(projete);
  const store = await LedgerStore.create({ sqlJs: SQL });
  for (const cle of LEDGER_KEYS) for (const r of l[cle]) store.upsert(cle, r as never);
  for (const k of ['periodStartDay', 'orderRounding'] as const) store.setSetting(k as keyof Settings, l.settings[k] as never);
  const f = join(mkdtempSync(join(tmpdir(), 'tirelire-25-')), 'livre.sqlite');
  writeFileSync(f, store.export());
  return f;
}
const relire = async (f: string) => (await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(f)) })).load();
async function jouer(...args: string[]) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd: tmpdir(), sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
  return { code, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
}
/** Propose, puis écrit ce qui est validé. */
const valider = async (...args: string[]) => jouer(...args, '--valider', (await jouer(...args)).json()['proposal']);
const VACANCES = JSON.stringify([{ tirelires: ['Vacances'] }]);

describe('[niveau 1] #25 · point 18, par la ligne de commande', () => {
  it('[niveau 0] divise puis regroupe, comme le panneau ; sans --valider, rien ne s’écrit', async () => {
    const f = await fichier(projet());
    const plan = await jouer('plan', f, '--date', JOUR);
    expect(plan.json()['cards'].find((c: any) => c.accountId === 'livret').divisible).toBe(true);
    const essai = await jouer('diviser-ordre', f, '--date', JOUR, '--compte', 'livret', '--ordres', VACANCES);
    expect(essai.code, essai.erreur).toBe(0);
    expect((await relire(f)).plannedFlows.filter((x) => x.kind === 'transfer')).toHaveLength(1);
    const d = (await valider('diviser-ordre', f, '--date', JOUR, '--compte', 'livret', '--ordres', VACANCES)).json();
    const attendu = verifier(projet(), VACANCES_A_PART);
    expect(d['bank']).toEqual(attendu.ok && attendu.bank.map((b) => expect.objectContaining(b)));
    const divise = await relire(f);
    expect(lire(divise).t.ranged).toBe(true);
    const r = await valider('regrouper-ordres', f, '--date', JOUR, '--compte', 'livret');
    expect(r.code, r.erreur).toBe(0);
    expect(r.json()['removedOrders']).toHaveLength(1);
    const apres = await relire(f);
    expect(apres.plannedFlows.find((x) => x.id === 'livret-ordre')).toEqual((await relire(await fichier(projet()))).plannedFlows.find((x) => x.id === 'livret-ordre'));
  });

  it('[niveau 0] point 14 : depuis une période passée, un ordre s’arrête à la date de lecture, ou le geste se refuse ; son passé reste', async () => {
    // Le second n'a qu'une occurrence passée, le 1er juin, après la période regardée.
    for (const divise of ['2026-03-10', '2026-05-10']) {
      const f = await fichier(enregistrer(projet(), VACANCES_A_PART, divise));
      const avant = nouveauDe(await relire(f));
      const geste = ['regrouper-ordres', f, '--date', JOUR, '--periode', '2026-05-15', '--compte', 'livret'];
      const essai = await jouer(...geste);
      if (essai.code === 0) await valider(...geste);
      const apres = (await relire(f)).plannedFlows.find((x) => x.id === avant.id);
      expect(apres && { fin: apres.activeTo, retire: !!apres.deletedAt }, divise).toEqual({ fin: essai.code === 0 ? '2026-06-09' : undefined, retire: false });
    }
  });

  it('[niveau 0] rend les refus du panneau, et n’écrit rien', async () => {
    const f = await fichier(projet());
    const avant = readFileSync(f);
    const essais: Array<[string, string]> = [
      ['[{"flowId":"livret-ordre","tirelires":["taxe"]}]', 'à ranger'],
      ['[{"tirelires":["vacances"],"label":"TIRELIRE LIVRET VACANCES"}]', 'se confond avec « TIRELIRE LIVRET »'],
      ['[{"tirelires":["vacances"],"day":40}]', 'de 1 à 31'],
      ['[{"flowId":"livret-ordre","amount":5000}]', '« Vacances »'],
      ['[{"tirelires":["vacances"]},{"tirelires":["vacances"]}]', 'deux ordres'],
      ['[{"flowId":"livret-ordre","label":"AUTRE"}]', 'modifier-flux'],
    ];
    for (const [ordres, dit] of essais) {
      const r = await jouer('diviser-ordre', f, '--date', JOUR, '--compte', 'livret', '--ordres', ordres);
      expect(r.code, ordres).toBe(1);
      expect(r.erreur, ordres).toContain(dit);
    }
    expect((await jouer('diviser-ordre', f, '--date', JOUR, '--compte', 'livret', '--ordres', '{}')).code).toBe(2);
    expect(readFileSync(f).equals(avant)).toBe(true);
    const un = await fichier(projet({ taxe: 10000 }, []));
    expect((await jouer('regrouper-ordres', un, '--date', JOUR, '--compte', 'livret')).erreur).toContain('pas de quoi se diviser');
  });

  it('[niveau 2] un panneau ouvert avant un changement des ordres ne s’enregistre pas', () => {
    const l = projet();
    const divise = enregistrer(l, VACANCES_A_PART);
    const { plan, t } = lire(divise);
    expect(checkDivision(divise, plan, t, regroupOrders(l, lire(l).plan, lire(l).t), () => 'x')).toMatchObject({ ok: false, message: expect.stringContaining('ont changé') });
  });

  it('I11 : l’assistant montre les ordres divisés tels quels, sans l’ordre arrêté, et n’en réécrit aucun', () => {
    const l = enregistrer(projet(), VACANCES_A_PART);
    const vu = (x: Ledger) => resumeDeLAssistant(x, nouveauBrouillon(x, undefined), JOUR);
    expect(vu(l).ordres.map((o) => [Math.abs(o.ordre.amount), o.demande, o.pourLui])).toEqual([[10000, 10000, true], [20000, 20000, true]]);
    expect(vu(l).montre.plannedFlows).toEqual(l.plannedFlows);
    const arrete = { ...l, plannedFlows: l.plannedFlows.map((f) => (f.id.startsWith('neuf') ? { ...f, activeTo: '2026-06-09' } : f)) };
    expect(vu(arrete).ordres.map((o) => o.ordre.id)).toEqual(['livret-ordre']);
  });
});
