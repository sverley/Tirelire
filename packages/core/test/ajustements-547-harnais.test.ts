/**
 * Harnais d'audit de #547 — les propositions d'ajustement s'acceptent ou se refusent au cœur, et la
 * réponse s'enregistre (D96, D88, D50, D58, D60).
 *
 * Composé après le codage (auditeur.md, étape 2). Sont repris du codeur (`ajustements.test.ts`, où ils
 * ne restent plus) les cas des points 1 à 11 et 13, tous : chacun tranche une phrase du « Fait quand ».
 *
 * Niveaux (D83) : 1 pour ce qui tient un invariant ou une contrainte tel qu'il est écrit — I10 (rien ne
 * s'écrit sans le geste), C8 (un fichier sans la table s'ouvre), I8 et D58 (deux
 * instances qui répondent écrivent une seule réponse et ne comptent qu'un lissage), U5 (sans tirelire,
 * aucune réponse) ; 2 pour les règles de D96, D88 et D50 que les points 1 à 9 disent, et pour les
 * points 14 et 15 (repris du codeur, `ajustements-547-tour2.test.ts`, qui n'existe plus) : un message
 * qui dirait une autre date que celle qu'écrit le geste, un montant non entier que le dépôt refuserait
 * (D89), sont des cas faux, l'usage restant possible.
 */
import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import {
  LEDGER_KEYS,
  LedgerStore,
  acceptAdjustment,
  amountForCruise,
  computePlan,
  emptyLedger,
  euros,
  exampleLedger,
  memoryTransportPair,
  needCruise,
  readAlerts,
  refuseAdjustment,
  runSync,
  verifierFichier,
  withdrawnAdjustmentAnswer,
  type AdjustmentWrite,
  type Alert,
  type Ledger,
  type Need,
  type Tirelire,
} from '../src/index.js';
import { relie } from './jeu-d-essai.js';

const SQL = await initSqlJs();
const LECTURE = '2026-03-10';
/** Une date de la période qui suit la lecture : la marge sous le coussin ne se lit que d'une période qui n'a pas commencé (#755). */
const SUIVANTE = '2026-04-01';
const PROPOSITIONS = ['provisionAtTarget', 'goalReached', 'payoutAdjustment', 'deficitCatchUp', 'cushionCut'] as const;
const mensuel = (anchorDate: string) => ({ interval: 1, unit: 'month' as const, anchorDate });
const deGenre = <C extends Alert['code']>(alertes: Alert[], code: C) => alertes.filter((a): a is Extract<Alert, { code: C }> => a.code === code);

function foyer(cushion = 0): Ledger {
  const l = emptyLedger({ principalCushion: cushion, periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: euros(10000), openingDate: '2025-12-31' });
  l.accounts.push({ id: 'acc-livret', name: 'Livret', kind: 'epargne', openingBalance: euros(10000), openingDate: '2025-12-31' });
  l.plannedFlows.push({ id: 'flow-salaire', name: 'Salaire', kind: 'income', amount: euros(3000), accountId: 'acc-principal', periodicity: mensuel('2026-01-02'), dateWindowDays: 3 });
  return l;
}

function avec(l: Ledger, t: Partial<Tirelire> & { id: string }, ...needs: Array<Partial<Need> & { id: string; kind: Need['kind'] }>): Ledger {
  l.tirelires.push({ name: t.id, placement: [{ accountId: 'acc-livret', share: { kind: 'variable' } }], openingBalances: [], openingDate: '2026-01-01', ...t });
  for (const n of needs) l.needs.push({ tirelireId: t.id, priority: 20, ...n } as Need);
  return l;
}

const provision = (opening = euros(1200)) =>
  avec(foyer(), { id: 'tf', name: 'Taxe foncière', openingBalances: [{ accountId: 'acc-livret', amount: opening }] }, { id: 'need-tf', kind: 'dueDate', amount: euros(1200), periodicity: { interval: 12, unit: 'month', anchorDate: '2026-10-15' }, priority: 10 });
const objectif = () => avec(foyer(), { id: 'prec', name: 'Précaution', openingBalances: [{ accountId: 'acc-livret', amount: euros(600) }] }, { id: 'need-prec', kind: 'goal', amount: euros(500), monthlyAmount: euros(50), priority: 30 });
const saison = () => avec(foyer(), { id: 'saison', name: 'Saison', openingBalances: [{ accountId: 'acc-livret', amount: euros(900) }] }, { id: 'need-saison', kind: 'payout', amount: euros(1200), priority: 5 });
const enfants = (opening = euros(-700)) =>
  avec(foyer(), { id: 'enf', name: 'Enfants', openingBalances: [{ accountId: 'acc-livret', amount: opening }] }, { id: 'need-enf', kind: 'recurring', amount: euros(200), periodicity: mensuel('2026-01-01') });

const tout = () => {
  const l = foyer(euros(3000));
  avec(l, { id: 'tf', openingBalances: [{ accountId: 'acc-livret', amount: euros(1200) }] }, { id: 'n-tf', kind: 'dueDate', amount: euros(1200), periodicity: { interval: 12, unit: 'month', anchorDate: '2026-10-15' }, priority: 10 });
  avec(l, { id: 'prec', openingBalances: [{ accountId: 'acc-livret', amount: euros(600) }] }, { id: 'n-prec', kind: 'goal', amount: euros(500), monthlyAmount: euros(50), priority: 30 });
  avec(l, { id: 'saison', openingBalances: [{ accountId: 'acc-livret', amount: euros(900) }] }, { id: 'n-saison', kind: 'payout', amount: euros(1200), priority: 5 });
  avec(l, { id: 'enf', openingBalances: [{ accountId: 'acc-livret', amount: euros(-700) }] }, { id: 'n-enf', kind: 'recurring', amount: euros(200), periodicity: mensuel('2026-01-01') });
  return l;
};

/** Ce qu'écrit l'appelant d'un geste, en mémoire. */
function ecrire(l: Ledger, w: AdjustmentWrite): Ledger {
  const ids = new Set(w.needs.map((n) => n.id));
  const retires = new Set([...(w.retired ? [w.retired.operationId, ...w.retired.subOperationIds] : [])]);
  return {
    ...l,
    needs: [...l.needs.filter((n) => !ids.has(n.id)), ...w.needs],
    operations: [...l.operations.filter((o) => !retires.has(o.id)), ...w.patch.operations],
    subOperations: [...l.subOperations.filter((s) => !retires.has(s.id)), ...w.patch.subOperations],
    adjustmentAnswers: [...l.adjustmentAnswers.filter((a) => a.id !== w.answer.id), w.answer],
  };
}

function retirer(l: Ledger, answerId: string): Ledger {
  const w = withdrawnAdjustmentAnswer(l, answerId);
  const retires = new Set([answerId, ...(w.operationId ? [w.operationId] : []), ...w.subOperationIds]);
  return {
    ...l,
    operations: l.operations.filter((o) => !retires.has(o.id)),
    subOperations: l.subOperations.filter((s) => !retires.has(s.id)),
    adjustmentAnswers: l.adjustmentAnswers.filter((a) => !retires.has(a.id)),
  };
}

const lire = (l: Ledger, today = LECTURE, count = 1) => readAlerts(l, { today, count }, PROPOSITIONS);
const requested = (l: Ledger, asOf: string, needId: string) => computePlan(l, asOf, LECTURE).lines.find((x) => x.needId === needId)?.requested;

describe('[niveau 2] #547 · 1. les options de chaque proposition', () => {
  it('sans réponse : chaque geste qui l’accepte, deux pour l’objectif atteint, puis « Refuser »', () => {
    const alertes = readAlerts(tout(), { today: LECTURE, from: SUIVANTE }, PROPOSITIONS);
    const gestes = Object.fromEntries(alertes.map((a) => [a.code, 'options' in a ? a.options.map((o) => o.gesture) : []]));
    expect(gestes).toEqual({
      provisionAtTarget: ['accept', 'refuse'],
      goalReached: ['stop', 'raiseTarget', 'refuse'],
      payoutAdjustment: ['accept', 'refuse'],
      deficitCatchUp: ['accept', 'refuse'],
      cushionCut: ['accept', 'refuse'],
    });
    for (const a of alertes) expect(a).not.toHaveProperty('answer');
  });

  it('l’ampleur de chacune (point 7)', () => {
    const alertes = readAlerts(tout(), { today: LECTURE, from: SUIVANTE }, PROPOSITIONS);
    const m = Object.fromEntries(alertes.map((a) => [a.code, 'magnitude' in a ? a.magnitude : undefined]));
    expect(m['provisionAtTarget']).toBe(euros(800));
    expect(m['goalReached']).toBe(euros(50));
    expect(m['payoutAdjustment']).toBe(euros(50));
    expect(m['deficitCatchUp']).toBe(euros(300));
    expect(m['cushionCut']).toBe(deGenre(alertes, 'cushionCut')[0]!.gap);
  });
});

describe('[niveau 2] #547 · 2. accepter la provision à sa cible', () => {
  it('s parts de moins la croisière ; dotation nulle de avril à novembre, reprise en décembre ; l’ordre permanent ne change pas', () => {
    const l = provision();
    const w = acceptAdjustment(l, LECTURE, { kind: 'provisionAtTarget', needId: 'need-tf' });
    expect(w.needs).toEqual([]);
    expect(w.patch.operations).toHaveLength(1);
    expect(w.patch.operations[0]).toMatchObject({ amount: 0, state: 'locked', origin: 'manual', date: '2026-04-01' });
    expect(w.patch.subOperations.map((s) => [s.date, s.share])).toEqual(
      ['04', '05', '06', '07', '08', '09', '10', '11'].map((m) => [`2026-${m}-01`, { kind: 'fixed', amount: -euros(100) }]),
    );
    expect(w.answer).toMatchObject({ id: 'ajustement:provisionAtTarget:need-tf', kind: 'provisionAtTarget', needId: 'need-tf', response: 'accepted', magnitude: euros(800), date: LECTURE, operationId: w.patch.operations[0]!.id });
    const apres = ecrire(l, w);
    for (const asOf of ['2026-04-10', '2026-07-10', '2026-11-10']) expect(requested(apres, asOf, 'need-tf'), asOf).toBe(0);
    expect(requested(apres, '2026-12-10', 'need-tf')).toBe(euros(100));
    // Les périodes commencées ne changent pas (point 10).
    for (const asOf of ['2026-02-10', LECTURE]) expect(requested(apres, asOf, 'need-tf')).toBe(requested(l, asOf, 'need-tf'));
    // L'ordre permanent que le budget demande : la croisière, lissage exclu (D60) ; avec un ordre enregistré, aucun écart ne naît.
    const ordre = (x: Ledger): Ledger => ({
      ...x,
      plannedFlows: [
        ...x.plannedFlows,
        { id: 'ordre', name: 'Virement livret', kind: 'transfer', amount: -euros(100), accountId: 'acc-principal', counterpartAccountId: 'acc-livret', periodicity: mensuel('2026-01-05'), dateWindowDays: 5 },
      ],
    });
    for (const asOf of [LECTURE, '2026-05-10']) {
      const avant = computePlan(ordre(l), asOf, LECTURE);
      const apresOrdre = computePlan(ordre(apres), asOf, LECTURE);
      const livret = (p: typeof avant) => p.transfers.find((t) => t.accountId === 'acc-livret');
      expect(livret(apresOrdre)?.permanent, asOf).toBe(euros(100));
      expect(livret(apresOrdre)?.permanent, asOf).toBe(livret(avant)?.permanent);
      expect(apresOrdre.warnings.filter((x) => x.code === 'bankOrderDrift'), asOf).toEqual(avant.warnings.filter((x) => x.code === 'bankOrderDrift'));
    }
    const [a] = deGenre(lire(apres), 'provisionAtTarget');
    expect(a!.answer).toMatchObject({ response: 'accepted', withdrawable: true });
    expect(a!.options).toEqual([{ gesture: 'withdraw', label: 'Retirer le lissage' }]);
    expect(a!.message).toContain('Vous avez accepté cette proposition');
  });
});

describe('[niveau 2] #547 · 3. accepter l’objectif atteint', () => {
  it('arrêter : une nouvelle version d’avril, de mensualité nulle et de même cible ; plus de proposition ensuite', () => {
    const l = objectif();
    const w = acceptAdjustment(l, LECTURE, { kind: 'goalReached', needId: 'need-prec' }, { gesture: 'stop' });
    expect(w.needs).toHaveLength(2);
    expect(w.needs[0]).toMatchObject({ id: 'need-prec', activeTo: '2026-03-31', monthlyAmount: euros(50), amount: euros(500) });
    expect(w.needs[1]).toMatchObject({ activeFrom: '2026-04-01', monthlyAmount: 0, amount: euros(500), kind: 'goal', tirelireId: 'prec' });
    expect(w.answer).toMatchObject({ response: 'accepted', magnitude: euros(50) });
    expect(w.answer).not.toHaveProperty('operationId');
    const apres = ecrire(l, w);
    expect(deGenre(lire(apres, '2026-05-10'), 'goalReached')).toEqual([]);
    expect(() => withdrawnAdjustmentAnswer(apres, w.answer.id)).toThrow(/Tirelires/);
  });

  it('relever la cible : une nouvelle version de même mensualité ; une cible qui ne dépasse pas est refusée', () => {
    const l = objectif();
    expect(() => acceptAdjustment(l, LECTURE, { kind: 'goalReached', needId: 'need-prec' }, { gesture: 'raiseTarget', target: euros(500) })).toThrow(/dépasser/);
    expect(() => acceptAdjustment(l, LECTURE, { kind: 'goalReached', needId: 'need-prec' })).toThrow();
    const w = acceptAdjustment(l, LECTURE, { kind: 'goalReached', needId: 'need-prec' }, { gesture: 'raiseTarget', target: euros(900) });
    expect(w.needs[1]).toMatchObject({ activeFrom: '2026-04-01', monthlyAmount: euros(50), amount: euros(900) });
  });
});

describe('[niveau 2] #547 · 4 et 5. le versement, le déficit', () => {
  it('le versement : une nouvelle version au montant que donne la part proposée', () => {
    const l = saison();
    const w = acceptAdjustment(l, LECTURE, { kind: 'payoutAdjustment', needId: 'need-saison' });
    expect(w.needs[0]).toMatchObject({ id: 'need-saison', activeTo: '2026-03-31' });
    expect(w.needs[1]).toMatchObject({ activeFrom: '2026-04-01', amount: euros(600), kind: 'payout' });
    expect(w.answer.magnitude).toBe(euros(50));
  });

  it('le déficit : une part du déficit sur la tirelire, au premier jour de la période suivante', () => {
    const l = enfants();
    const w = acceptAdjustment(l, LECTURE, { kind: 'deficitCatchUp', tirelireId: 'enf' });
    expect(w.patch.subOperations.map((s) => [s.tirelireId, s.date, s.share])).toEqual([['enf', '2026-04-01', { kind: 'fixed', amount: euros(300) }]]);
    expect(w.answer).toMatchObject({ id: 'ajustement:deficitCatchUp:enf', tirelireId: 'enf', needId: 'need-enf', magnitude: euros(300) });
    const apres = ecrire(l, w);
    // Au 1er mai, la part comptée : le déficit est rattrapé, la proposition ne naît plus.
    expect(deGenre(lire(apres, '2026-05-10'), 'deficitCatchUp')).toEqual([]);
    expect(deGenre(lire(l, '2026-05-10'), 'deficitCatchUp')).toEqual([]);
  });
});

describe('[niveau 2] #547 · 6 et 8. la marge sous le coussin, sur l’exemple au 20 octobre 2026', () => {
  const exemple = (coussin: number) => {
    const l = exampleLedger();
    l.settings.principalCushion = coussin;
    return l;
  };
  const coussin = (l: Ledger, today = '2026-10-20', from = '2026-10-28') => deGenre(readAlerts(l, { today, from }, ['cushionCut']), 'cushionCut');

  it('accepter : Divers et sorties à 250 € close le 27 octobre, à 175 € à partir du 28 ; la proposition ne se lit plus ; le plan suivant compte 175 €', () => {
    const l = exemple(euros(805));
    const [a] = coussin(l);
    expect(a!.from).toBe('2026-10-28');
    const w = acceptAdjustment(l, '2026-10-20', a!.subject);
    expect(w.needs).toHaveLength(2);
    const [close, ouverte] = w.needs;
    expect(close).toMatchObject({ activeTo: '2026-10-27' });
    expect(ouverte).toMatchObject({ activeFrom: '2026-10-28' });
    const apres = ecrire(l, w);
    expect(coussin(apres)).toEqual([]);
    const ligne = computePlan(apres, '2026-11-10', '2026-10-20').lines.find((x) => x.tirelireName === 'Divers et sorties');
    expect(ligne!.cruise).toBe(euros(175));
  });

  it('refusée avec G = 75 € : 810 € ne la fait pas revenir, 895 € la fait revenir', () => {
    const l = exemple(euros(805));
    const [a] = coussin(l);
    expect(a!.magnitude).toBe(euros(75));
    const apres = ecrire(l, refuseAdjustment(l, '2026-10-20', a!.subject));
    const [r] = coussin(apres);
    expect(r!.answer).toMatchObject({ response: 'refused', magnitude: euros(75) });
    expect(r!.options).toEqual([{ gesture: 'withdraw', label: 'Revenir sur le refus' }]);
    expect(r!.message).toContain('Vous avez refusé cette proposition');
    expect(() => acceptAdjustment(apres, '2026-10-20', a!.subject)).toThrow(/déjà une réponse/);
    apres.settings.principalCushion = euros(810);
    expect(coussin(apres)[0]!.answer?.response).toBe('refused');
    apres.settings.principalCushion = euros(895);
    expect(coussin(apres)[0]).not.toHaveProperty('answer');
    apres.settings.orderRounding = 0;
    apres.settings.principalCushion = euros(810);
    expect(coussin(apres)[0]).not.toHaveProperty('answer');
  });

  it('une réponse par période : refuser pour la période lue ne répond pas pour la suivante', () => {
    const l = exemple(euros(1000));
    const [a] = coussin(l);
    const apres = ecrire(l, refuseAdjustment(l, '2026-10-20', a!.subject));
    const deux = deGenre(readAlerts(apres, { today: '2026-10-20', from: '2026-10-28', count: 2 }, ['cushionCut']), 'cushionCut');
    expect(deux.map((x) => x.answer?.response)).toEqual(['refused', undefined]);
  });
});

describe('[niveau 2] #547 · 8. quand une réponse vaut', () => {
  it('une proposition qui a cessé de naître depuis le geste attend de nouveau ; née sans interruption, elle reste refusée', () => {
    // 1 050 € : à la cible au 1er mars, pas au 1er février ; la proposition naît en avril (mars et avril à la cible).
    const l = provision(euros(1050));
    expect(deGenre(lire(l, LECTURE), 'provisionAtTarget')).toEqual([]);
    const [a] = deGenre(lire(l, '2026-04-10'), 'provisionAtTarget');
    const refus = refuseAdjustment(l, '2026-04-10', a!.subject).answer;
    const avecRefus = (date: string) => ({ ...l, adjustmentAnswers: [{ ...refus, date }] });
    expect(deGenre(lire(avecRefus('2026-04-10'), '2026-05-10'), 'provisionAtTarget')[0]!.answer?.response).toBe('refused');
    // Un refus daté de février : au 1er mars, la proposition ne naissait pas.
    expect(deGenre(lire(avecRefus('2026-02-10'), '2026-04-10'), 'provisionAtTarget')[0]).not.toHaveProperty('answer');
  });

  it('un besoin remplacé par une nouvelle version à `from` : la réponse ne vaut plus', () => {
    const l = objectif();
    const refuse = ecrire(l, refuseAdjustment(l, LECTURE, { kind: 'goalReached', needId: 'need-prec' }));
    expect(deGenre(lire(refuse), 'goalReached')[0]!.answer?.response).toBe('refused');
    refuse.needs[0] = { ...refuse.needs[0]!, activeTo: '2026-03-31' };
    expect(deGenre(lire(refuse), 'goalReached')[0]).not.toHaveProperty('answer');
  });

  it('un lissage dont la saisie n’existe plus ne répond plus', () => {
    const l = enfants();
    const w = acceptAdjustment(l, LECTURE, { kind: 'deficitCatchUp', tirelireId: 'enf' });
    const apres = ecrire(l, w);
    apres.operations = apres.operations.map((o) => (o.id === w.answer.operationId ? { ...o, deletedAt: '2026-03-11T00:00:00.000Z' } : o));
    expect(deGenre(lire(apres), 'deficitCatchUp')[0]).not.toHaveProperty('answer');
  });
});

describe('[niveau 2] #547 · 9. retirer la réponse', () => {
  it('un refus se retire seul ; un lissage, avec sa saisie et ses parts ; la proposition attend de nouveau', () => {
    const l = enfants();
    const refuse = ecrire(l, refuseAdjustment(l, LECTURE, { kind: 'deficitCatchUp', tirelireId: 'enf' }));
    expect(withdrawnAdjustmentAnswer(refuse, 'ajustement:deficitCatchUp:enf')).toEqual({ answerId: 'ajustement:deficitCatchUp:enf', subOperationIds: [] });
    const w = acceptAdjustment(l, LECTURE, { kind: 'deficitCatchUp', tirelireId: 'enf' });
    const accepte = ecrire(l, w);
    expect(withdrawnAdjustmentAnswer(accepte, w.answer.id)).toEqual({ answerId: w.answer.id, operationId: w.answer.operationId, subOperationIds: w.patch.subOperations.map((s) => s.id) });
    const retire = retirer(accepte, w.answer.id);
    expect(deGenre(lire(retire), 'deficitCatchUp')[0]!.options.map((o) => o.gesture)).toEqual(['accept', 'refuse']);
    expect(computePlan(retire, '2026-04-10', LECTURE)).toEqual(computePlan(l, '2026-04-10', LECTURE));
  });

  it('répondre de nouveau à une réponse qui ne vaut plus la remplace, et retire son lissage', () => {
    const l = enfants();
    const w = acceptAdjustment(l, LECTURE, { kind: 'deficitCatchUp', tirelireId: 'enf' });
    const apres = ecrire(l, { ...w, answer: { ...w.answer, magnitude: euros(1) } });
    apres.settings.orderRounding = 0;
    const r = refuseAdjustment(apres, LECTURE, { kind: 'deficitCatchUp', tirelireId: 'enf' });
    expect(r.retired).toEqual({ operationId: w.answer.operationId, subOperationIds: w.patch.subOperations.map((s) => s.id) });
    expect(r.answer).toMatchObject({ id: w.answer.id, response: 'refused' });
  });
});

describe('[niveau 1] #547 · 10 et 13. rien sans le geste ; sans tirelire, rien', () => {
  it('lire les propositions, leurs options et leurs réponses, et préparer un geste, ne change pas le grand livre', () => {
    const l = ecrire(tout(), refuseAdjustment(tout(), LECTURE, { kind: 'goalReached', needId: 'n-prec' }));
    const avant = JSON.stringify(l);
    readAlerts(l, { today: '2026-06-10', count: 3 });
    acceptAdjustment(l, LECTURE, { kind: 'provisionAtTarget', needId: 'n-tf' });
    refuseAdjustment(l, LECTURE, { kind: 'deficitCatchUp', tirelireId: 'enf' });
    expect(JSON.stringify(l)).toBe(avant);
  });

  it('une proposition qui ne naît pas ne se répond pas ; sans tirelire, aucune', () => {
    const l = foyer(euros(5000));
    expect(() => refuseAdjustment(l, LECTURE, { kind: 'deficitCatchUp', tirelireId: 'enf' })).toThrow(/ne se lit pas/);
    expect(() => acceptAdjustment(l, LECTURE, { kind: 'cushionCut', periodStart: '2026-03-01' })).toThrow(/ne se lit pas/);
  });
});

describe('[niveau 1] #547 · 11. le fichier et deux instances', () => {
  async function deposer(l: Ledger, siteId = 'A'): Promise<LedgerStore> {
    const s = await relie({ sqlJs: SQL, siteId });
    for (const key of LEDGER_KEYS) for (const row of l[key]) s.upsert(key, row as never);
    for (const [k, v] of Object.entries(l.settings)) if (k !== 'siteId') s.setSetting(k as never, v as never);
    return s;
  }

  it('la réponse s’écrit et se relit ; un identifiant qui ne dit pas sa proposition est refusé', async () => {
    const l = enfants();
    const w = acceptAdjustment(l, LECTURE, { kind: 'deficitCatchUp', tirelireId: 'enf' });
    const s = await deposer(ecrire(l, w));
    expect(s.load().adjustmentAnswers).toEqual([w.answer]);
    expect(() => s.upsert('adjustmentAnswers', { ...w.answer, id: 'autre' })).toThrow(/adjustment_answers\.id/);
    expect(deGenre(lire(s.load()), 'deficitCatchUp')[0]!.answer?.response).toBe('accepted');
  });

  it('un fichier sans la table s’ouvre, sans réponse', async () => {
    const s = await deposer(enfants());
    const db = new SQL.Database(s.export());
    db.run('DROP TABLE adjustment_answers');
    const octets = db.export();
    const v = await verifierFichier(octets, { sqlJs: SQL });
    expect(v.ouvre).toBe(true);
    for (const verifier of [true, false]) {
      const t = await relie({ sqlJs: SQL, bytes: octets, verifier });
      expect(t.load().adjustmentAnswers).toEqual([]);
    }
  });

  it('deux instances qui acceptent le même déficit : une réponse, un conflit, un seul lissage', async () => {
    const a = await deposer(enfants(), 'A');
    const b = await relie({ sqlJs: SQL, siteId: 'B' });
    const [t1a, t1b] = memoryTransportPair();
    await Promise.all([runSync(a, t1a), runSync(b, t1b)]);
    const repondre = (s: LedgerStore) => {
      const w = acceptAdjustment(s.load(), LECTURE, { kind: 'deficitCatchUp', tirelireId: 'enf' });
      for (const o of w.patch.operations) s.upsert('operations', o);
      for (const x of w.patch.subOperations) s.upsert('subOperations', x);
      s.upsert('adjustmentAnswers', w.answer);
    };
    repondre(a);
    repondre(b);
    const [t2a, t2b] = memoryTransportPair();
    const [ra, rb] = await Promise.all([runSync(a, t2a), runSync(b, t2b)]);
    expect([...ra.conflicts, ...rb.conflicts].some((c) => c.table === 'adjustment_answers')).toBe(true);
    const [t3a, t3b] = memoryTransportPair();
    await Promise.all([runSync(a, t3a), runSync(b, t3b)]);
    for (const s of [a, b]) {
      const l = s.load();
      expect(l.adjustmentAnswers.filter((x) => !x.deletedAt)).toHaveLength(1);
      expect(l.operations.filter((o) => !o.deletedAt && o.label.startsWith('Lissage'))).toHaveLength(1);
    }
    expect(computePlan(a.load(), '2026-04-10', LECTURE).totals).toEqual(computePlan(b.load(), '2026-04-10', LECTURE).totals);
  });
});

describe('[niveau 2] #547 · 14 et 15. la marge sous le coussin : le message dit `from`, le montant écrit reste entier', () => {
  it('14. sur l’exemple lu au 20 octobre 2026, coussin de 805 € : « à partir du 28 oct. 2026 », la date d’où le geste écrit', () => {
    const l = exampleLedger();
    l.settings.principalCushion = euros(805);
    const [a] = deGenre(readAlerts(l, { today: '2026-10-20', from: '2026-10-28' }, ['cushionCut']), 'cushionCut');
    expect(a!.from).toBe('2026-10-28');
    expect(a!.message).toContain('à partir du 28 oct. 2026');
    expect(acceptAdjustment(l, '2026-10-20', { kind: 'cushionCut', periodStart: a!.period.start }).needs.some((n) => n.activeFrom === a!.from)).toBe(true);
  });

  const besoin = (periodicity: Need['periodicity'], kind: Need['kind'] = 'recurring'): Need => ({ id: 'n', tirelireId: 't', kind, priority: 40, amount: 0, periodicity }) as Need;
  const plusGrand = (n: Need, cruise: number) => {
    const a = amountForCruise(n, cruise);
    expect(Number.isInteger(a)).toBe(true);
    expect(needCruise({ ...n, amount: a })).toBeLessThanOrEqual(cruise);
    expect(needCruise({ ...n, amount: a + 1 })).toBeGreaterThan(cruise);
    return a;
  };

  it('15. le plus grand montant entier dont la croisière ne dépasse pas la croisière proposée, pour toute périodicité', () => {
    expect(plusGrand(besoin(mensuel('2026-01-01')), euros(180))).toBe(euros(180));
    plusGrand(besoin({ interval: 1, unit: 'week', anchorDate: '2026-01-05' }), euros(100));
    plusGrand(besoin({ interval: 2, unit: 'week', anchorDate: '2026-01-05' }), 12345);
    plusGrand(besoin({ interval: 1, unit: 'day', anchorDate: '2026-01-01' }), euros(100));
    plusGrand(besoin({ interval: 12, unit: 'month', anchorDate: '2026-10-15' }, 'dueDate'), euros(80));
    plusGrand(besoin(undefined, 'payout'), euros(80));
    expect(amountForCruise(besoin({ interval: 1, unit: 'week', anchorDate: '2026-01-05' }), 0)).toBe(0);
  });

  it('15. accepter la marge sous le coussin sur un besoin de 50 € par semaine écrit un montant entier', () => {
    const l = emptyLedger({ principalCushion: euros(800), periodStartDay: 1 });
    l.accounts.push({ id: 'acc', name: 'Compte courant', kind: 'principal', openingBalance: euros(5000), openingDate: '2025-12-31' });
    l.plannedFlows.push({ id: 'sal', name: 'Salaire', kind: 'income', amount: euros(1000), accountId: 'acc', periodicity: mensuel('2026-01-02'), dateWindowDays: 3 });
    l.tirelires.push({ id: 't', name: 'Courses', placement: [{ accountId: 'acc', share: { kind: 'variable' } }], openingBalances: [], openingDate: '2026-01-01' });
    l.needs.push({ id: 'n', tirelireId: 't', kind: 'recurring', priority: 40, amount: euros(50), periodicity: { interval: 1, unit: 'week', anchorDate: '2026-01-05' }, activeFrom: '2026-01-01' } as Need);
    const [a] = deGenre(readAlerts(l, { today: LECTURE, from: SUIVANTE }, ['cushionCut']), 'cushionCut');
    expect(a!.cuts).toHaveLength(1);
    const nouvelle = acceptAdjustment(l, LECTURE, { kind: 'cushionCut', periodStart: a!.period.start }).needs.find((n) => n.activeFrom === a!.from)!;
    expect(Number.isInteger(nouvelle.amount)).toBe(true);
    expect(needCruise(nouvelle)).toBeLessThanOrEqual(a!.cuts[0]!.proposedCruise);
    expect(needCruise({ ...nouvelle, amount: nouvelle.amount! + 1 })).toBeGreaterThan(a!.cuts[0]!.proposedCruise);
  });
});
