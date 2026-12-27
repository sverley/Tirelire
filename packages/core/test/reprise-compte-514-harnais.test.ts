/**
 * Harnais d'audit de #514 — reprendre sur le compte principal les tirelires d'un compte, au cœur. Composé des tests du codeur, complétés ;
 * les numéros sont ceux du « Fait quand ». La ligne de commande et l'écran, joués autrement, ont chacun leur fichier. Données inventées (D84).
 * Niveaux (D83) : 1 pour I2 et I10 tels qu'ils sont écrits, 2 pour les règles de D38.
 */
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS,
  LedgerStore,
  accountBalance,
  answerAdjustment,
  componentsOnAccount,
  computePlan,
  consolidationOffered,
  countedOperations,
  indexLedger,
  readAlerts,
  readConsolidation,
  readToAdjust,
  sameConsolidation,
  proposalKey,
  tirelireBalance,
  tirelireComponents,
  unallocated,
  writeConsolidation,
  type Consolidation,
  type ConsolidationChoices,
  type ISODate,
  type Ledger,
  type PlacementPart,
} from '../src/index.js';
import { CHARGES, JOUR, LIVRET, PRINCIPAL, livre, op, reste, retour, tirelire } from './reprise-compte-514.js';

const magasin = async (l: Ledger) => {
  const store = await LedgerStore.create({ sqlJs: await initSqlJs() });
  for (const key of LEDGER_KEYS) for (const row of l[key] ?? []) store.upsert(key, row as never);
  store.setSetting('periodStartDay', l.settings.periodStartDay);
  return store;
};
/** Enregistre la reprise dans un fichier, et le relit. */
async function reprendre(l: Ledger, choix: ConsolidationChoices = {}, jour: ISODate = JOUR): Promise<{ lu: Consolidation; apres: Ledger }> {
  const store = await magasin(l);
  const lu = readConsolidation(store.load(), CHARGES, jour, choix)!;
  expect(writeConsolidation(store, lu)).toBe(!!lu.write);
  return { lu, apres: store.load() };
}
const lire = (l: Ledger, choix: ConsolidationChoices = {}, jour = JOUR) => readConsolidation(l, CHARGES, jour, choix)!;
const ligne = (c: Consolidation, id = 'retour') => c.returns.find((r) => r.operationId === id);
const parts = (c: Consolidation, id = 'retour') => ligne(c, id)?.parts.map((p) => [p.tirelireId, p.amount]);
const compte = (l: Ledger, id: string) => l.accounts.find((a) => a.id === id)!;
const surCharges = (l: Ledger, id: string, jour = JOUR) => { const idx = indexLedger(l); return tirelireComponents(idx.tireliresById.get(id)!, idx, jour).get(CHARGES) ?? 0; };
const placements = (l: Ledger, jour: ISODate) => (readAlerts(l, { today: jour }, ['placementAdjustment']));
/** Le total des dépenses et celui des recettes, virements internes à part, jusqu'à ce jour. */
const totaux = (l: Ledger, jour: ISODate) => countedOperations(l.operations).filter((o) => o.date <= jour && !o.transferAccountId).reduce((t, o) => (o.amount < 0 ? { ...t, depenses: t.depenses - o.amount } : { ...t, recettes: t.recettes + o.amount }), { depenses: 0, recettes: 0 });
const jours = (du: ISODate, au: ISODate) => { const out: ISODate[] = []; for (let d = new Date(`${du}T00:00Z`); d.toISOString().slice(0, 10) <= au; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10)); return out; };

describe('[niveau 2] #514 · l’exemple', () => {
  it('18. le panneau de « Charges », tout coché', () => {
    const c = lire(livre());
    expect(c.tirelires.map((t) => [t.tirelireName, t.checked, t.proposedPlacement])).toEqual([['Eau', true, reste(PRINCIPAL)], ['Assurance', true, reste(PRINCIPAL)]]);
    expect(c.returns).toMatchObject([{ operationId: 'retour', checked: true, expense: { operationId: 'facture' }, tirelireId: 'eau', parts: [{ tirelireId: 'eau', amount: 18000 }], withoutPart: 0 }]);
    expect(c.balances.map((b) => [b.tirelireName, b.before, b.after])).toEqual([['Eau', 18000, 0], ['Assurance', 12000, 12000]]);
    expect(c.endedOrders).toEqual([{ flowId: 'ordre', name: 'Virement Charges', label: 'PROVISIONS CHARGES', amount: 10000 }]);
    expect(c.toReturn).toMatchObject({ total: 12000, parts: [{ tirelireId: 'assurance', amount: 12000 }], unallocated: 0, estimated: false });
    expect([c.missing, c.toConfirm, c.changedOrders, c.flows]).toEqual([0, 0, [], []]);
  });

  it('[niveau 1] 14 (I2), 15, 17 et 19. enregistrée : l’ordre s’arrête la veille, le suivi dit 120 € à ramener, et rien d’autre ne bouge', async () => {
    const avant = livre();
    const { lu, apres } = await reprendre(avant);
    expect(apres.plannedFlows.find((f) => f.id === 'ordre')).toMatchObject({ activeTo: '2026-10-19', amount: -10000 });
    expect(apres.operations.filter((o) => o.plannedFlowId === 'ordre')).toHaveLength(3);
    const v = readToAdjust(apres, JOUR).transfers;
    expect(v.back.filter((g) => g.fromAccountId === CHARGES)).toMatchObject([{ tirelireId: 'assurance', amount: lu.toReturn.total }]);
    expect(v.accounts.filter((t) => t.accountId === CHARGES).map((t) => [t.surplus, t.standing, t.permanent])).toEqual([[0, 0, 0]]);
    expect(v.advances).toEqual([]);
    const idx = indexLedger(apres);
    expect([PRINCIPAL, CHARGES].map((id) => unallocated(compte(apres, id), apres, idx, JOUR))).toEqual([170000, 0]);
    for (const b of lu.balances) expect(tirelireBalance(idx.tireliresById.get(b.tirelireId)!, idx, JOUR)).toBe(b.after);
    // I2, et les totaux, chaque jour.
    const reel = (l: Ledger, id: string, d: ISODate) => accountBalance(compte(l, id), l, d);
    for (const d of jours('2026-08-01', '2026-12-31')) {
      for (const id of [PRINCIPAL, CHARGES, LIVRET]) {
        expect(reel(apres, id, d)).toBe(reel(avant, id, d));
        expect(componentsOnAccount(compte(apres, id), idx, d) + unallocated(compte(apres, id), apres, idx, d)).toBe(reel(apres, id, d));
      }
      expect(totaux(apres, d)).toEqual(totaux(avant, d));
    }
    expect(apres.needs).toEqual((await magasin(avant)).load().needs);
    expect(apres.operations.filter((o) => !['facture', 'retour'].includes(o.id)).map((o) => [o.id, o.amount, o.state])).toEqual(avant.operations.filter((o) => !['facture', 'retour'].includes(o.id)).map((o) => [o.id, o.amount, o.state]));
    // Rien d'autre à reprendre ; et la proposition inverse est refusée, aujourd'hui et plus tard.
    expect([consolidationOffered(apres, CHARGES, JOUR), readConsolidation(apres, CHARGES, JOUR)]).toEqual([false, undefined]);
    expect(consolidationOffered(apres, LIVRET, JOUR)).toBe(true);
  });

  it('19. le budget d’octobre, de décembre et de mars est celui des mêmes tirelires sur « Compte courant » depuis le 1er août, sans ordre', async () => {
    const { apres } = await reprendre(livre());
    const temoin = livre({ placement: reste(PRINCIPAL), ordre: false });
    for (const jour of [JOUR, '2026-12-01', '2027-03-01']) {
      const [a, b] = [apres, temoin].map((l) => computePlan(l, jour, JOUR));
      const budget = (p: typeof a) => [p!.lines.map((x) => [x.needId, x.cruise, x.requested, x.funded, x.status, x.virtual]), p!.incomes, p!.fixedCharges, { ...p!.totals, principalUnallocated: 0 }, p!.transfers.map((t) => [t.accountId, t.permanent, t.bankOrder]).filter((t) => t[1])];
      expect(budget(a)).toEqual(budget(b));
    }
  });

  it('20. au solde inconnu : 60 € sans part, « Eau » à −60 €, 80 € d’après les virements', async () => {
    const { lu, apres } = await reprendre(livre({ ouvre: '2026-09-01', soldeConnu: false }));
    expect([parts(lu), ligne(lu)!.withoutPart, lu.missing]).toEqual([[['eau', 12000]], 6000, 6000]);
    // Dans l'ordre où le fichier relu range ses tirelires (#879).
    const rang = (id: string) => apres.tirelires.findIndex((t) => t.id === id);
    expect(lu.balances.map((b) => [b.tirelireId, b.after])).toEqual(([['eau', -6000], ['assurance', 8000]] as Array<[string, number]>).sort(([a], [b]) => rang(a) - rang(b)));
    expect(lu.toReturn).toEqual({ total: 8000, parts: [{ tirelireId: 'assurance', tirelireName: 'Assurance', amount: 8000 }], unallocated: 0, estimated: true, enterBalance: [{ accountId: CHARGES, accountName: 'Charges' }] });
    expect(apres.accounts.find((a) => a.id === CHARGES)!.openingBalance).toBeUndefined();
  });

  it('17 et 21. le virement qui ramène l’argent fait revenir la ligne, cochée ; enregistrée, plus rien sur « Charges »', async () => {
    const { apres } = await reprendre(livre());
    const suite: Ledger = { ...apres, operations: [...apres.operations, retour('solde', '2026-10-25', 12000, 'SOLDE')] };
    const jour = '2026-10-25';
    expect(consolidationOffered(suite, CHARGES, jour)).toBe(true);
    const c = lire(suite, {}, jour);
    expect([c.tirelires, c.returns.map((r) => [r.operationId, r.checked, r.tirelireId])]).toEqual([[], [['solde', true, undefined]]]);
    expect(parts(c, 'solde')).toEqual([['assurance', 12000]]);
    const fin = (await reprendre(suite, {}, jour)).apres;
    expect([surCharges(fin, 'assurance', jour), consolidationOffered(fin, CHARGES, jour)]).toEqual([0, false]);
    expect(tirelireBalance(indexLedger(fin).tireliresById.get('assurance')!, indexLedger(fin), jour)).toBe(12000);
  });

  it('22. « Eau » décochée : ni son placement ni l’ordre ne changent, et la demande se dit en regard', async () => {
    const { lu, apres } = await reprendre(livre(), { tirelires: { eau: false } });
    expect([lu.endedOrders, lu.changedOrders]).toEqual([[], [{ flowIds: ['ordre'], names: ['Virement Charges'], amount: 10000, requested: 6000 }]]);
    expect(ligne(lu)!.checked).toBe(true);
    expect(apres.tirelires.find((t) => t.id === 'eau')!.placement).toEqual(reste(CHARGES));
    expect(apres.plannedFlows).toEqual((await magasin(livre())).load().plannedFlows);
  });
});

describe('[niveau 2] #514 · où, et le geste', () => {
  it('1. ni sur le compte principal, ni sur un compte tiers, ni sans tirelire', () => {
    const l = livre();
    const tiers = { ...l, accounts: l.accounts.map((a) => (a.id === CHARGES ? { ...a, tracksSettlement: true } : a)) };
    for (const [g, id] of [[l, PRINCIPAL], [tiers, CHARGES], [{ ...l, tirelires: [] }, CHARGES]] as Array<[Ledger, string]>) expect([consolidationOffered(g, id, JOUR), readConsolidation(g, id, JOUR)]).toEqual([false, undefined]);
  });

  it('[niveau 1] 13 (I10). rien de coché n’écrit rien ; tout ou rien', async () => {
    const l = livre();
    const store = await magasin(l);
    const avant = JSON.stringify(store.load());
    const rien = lire(store.load(), { tirelires: { eau: false, assurance: false }, returns: { retour: { checked: false } } });
    expect([rien.write, writeConsolidation(store, rien), JSON.stringify(store.load())]).toEqual([undefined, false, avant]);
    expect([rien.endedOrders, rien.balances, rien.refused]).toEqual([[], [], []]);
    const c = lire(store.load());
    const casse = { ...c, write: { ...c.write!, answers: [{ ...c.write!.answers[0]!, date: 'jamais' }] } };
    expect(() => writeConsolidation(store, casse)).toThrow();
    expect(JSON.stringify(store.load())).toBe(avant);
  });

  it('13. deux lectures se comparent sur ce qu’elles montrent', () => {
    const l = livre();
    expect(sameConsolidation(lire(l), lire(l))).toBe(true);
    expect(sameConsolidation(lire(l), lire({ ...l, plannedFlows: l.plannedFlows.map((f) => ({ ...f, amount: -11000 })) }))).toBe(false);
  });

  it('2. un virement à confirmer se compte et ne se propose pas', () => {
    const l = livre();
    const doute = { ...l, accounts: l.accounts.map((a) => (a.id === CHARGES ? { ...a, accountNumber: 'FR7612345000019876543210' } : a)), operations: [...l.operations, op('doute', '2026-10-15', 5000, 'VIR RECU 9876543210')] };
    const c = lire(doute);
    expect([c.toConfirm, c.returns.map((r) => r.operationId)]).toEqual([1, ['retour']]);
  });

  const posees = (l: Ledger, jour: ISODate) => placements({ ...l, operations: [...l.operations, op('courses', jour, -100, 'COURSES')] }, jour).map((x) => x.tirelireId);
  const sansReponse = async (l: Ledger) => { const store = await magasin(l); const c = lire(store.load()); writeConsolidation(store, { write: { ...c.write!, answers: [] } }); return store.load(); };

  it('15. la question ne naît pas aussitôt : la reprise répond « je vais les virer », et elle revient à la deuxième période si rien n’est viré (#930)', async () => {
    const l = livre();
    expect(posees(await sansReponse(l), JOUR)).toEqual(['assurance']);
    const { lu, apres } = await reprendre(l);
    expect(lu.refused.map((x) => x.tirelireId)).toEqual(['assurance']);
    expect(apres.adjustmentAnswers).toMatchObject([{ kind: 'placementAdjustment', tirelireId: 'assurance', response: 'refused', date: JOUR }]);
    for (const jour of [JOUR, '2026-10-31', '2026-11-05', '2026-11-30']) expect(posees(apres, jour), jour).toEqual([]);
    for (const jour of ['2026-12-01', '2026-12-10', '2027-02-10']) expect(posees(apres, jour), jour).toEqual(['assurance']);
  });

  it('15. un compte ouvert depuis peu : rien aussitôt, et la question, née plus tard, suit la même règle (#930)', async () => {
    for (const ouvre of ['2026-09-01', '2026-10-01']) {
      const l = livre({ ouvre });
      const { apres } = await reprendre(l);
      expect(apres.adjustmentAnswers).toMatchObject([{ tirelireId: 'assurance', response: 'refused', date: JOUR }]);
      for (const jour of [JOUR, '2026-10-31', '2026-11-05', '2026-11-30']) expect(posees(apres, jour), `${ouvre} ${jour}`).toEqual([]);
      expect(posees(apres, '2026-12-10'), ouvre).toEqual(['assurance']);
    }
    // Ouvert le 1er septembre, la réponse est ce qui la tait en novembre.
    expect(posees(await sansReponse(livre({ ouvre: '2026-09-01' })), '2026-11-05')).toEqual(['assurance']);
  });

  it('15, hors de toute reprise (D96, #930). « je vais les virer » fait taire la question ; comblé puis rouvert par les dotations, l’écart la repose', () => {
    const l = livre({ ouvre: '2026-06-01', ordre: false });
    l.tirelires = [tirelire('vacances', 'Vacances', reste(LIVRET), '2026-06-01', { openingBalances: [{ accountId: PRINCIPAL, amount: 130000 }] })];
    l.needs = [{ id: 'b-vacances', tirelireId: 'vacances', kind: 'recurring', amount: 10000, priority: 10 }];
    l.operations = [op('juillet', '2026-07-08', -100, 'COURSES')];
    const w = answerAdjustment(l, '2026-07-10', proposalKey({ kind: 'placementAdjustment', tirelireId: 'vacances' }), 'transfer').write!;
    if (!('answer' in w)) throw new Error('« je vais les virer » enregistre une réponse');
    l.adjustmentAnswers.push(w.answer);
    expect(placements(l, '2026-07-10')).toEqual([]);
    // Importé après le geste, daté d'avant son mois : au 1er juillet, rien n'était plus à déplacer.
    l.operations.push(op('comble', '2026-06-30', -140000, 'VIR LIVRET', { state: 'locked', transferAccountId: LIVRET }));
    l.subOperations.push({ id: 's-comble', operationId: 'comble', tirelireId: 'vacances', share: { kind: 'variable' } });
    for (const jour of ['2026-09-14', '2026-10-14', '2026-11-14']) {
      l.operations.push(op(`courses-${jour}`, jour, -100, 'COURSES'));
      expect(placements(l, jour).map((x) => x.tirelireId), jour).toEqual(['vacances']);
    }
  });
});

describe('[niveau 2] #514 · 3. les placements', () => {
  const fixe = (accountId: string, amount: number): PlacementPart => ({ accountId, share: { kind: 'fixed', amount } });
  const pct = (accountId: string, p: number): PlacementPart => ({ accountId, share: { kind: 'percent', pct: p } });
  const R = (id: string) => reste(id)[0]!;
  it.each<[string, PlacementPart[], PlacementPart[] | undefined]>([
    ['un montant fixe, et le reste sur le principal', [fixe(CHARGES, 5000), R(PRINCIPAL)], reste(PRINCIPAL)],
    ['sa part passe telle quelle, les autres ne changent pas', [fixe(CHARGES, 5000), R(LIVRET)], [fixe(PRINCIPAL, 5000), R(LIVRET)]],
    ['deux montants fixes s’additionnent', [fixe(CHARGES, 5000), fixe(PRINCIPAL, 2000), R(LIVRET)], [fixe(PRINCIPAL, 7000), R(LIVRET)]],
    ['deux pourcentages aussi', [pct(CHARGES, 33.3), pct(PRINCIPAL, 33.4), R(LIVRET)], [pct(PRINCIPAL, 66.7), R(LIVRET)]],
    ['« le reste » l’emporte', [fixe(LIVRET, 100), pct(PRINCIPAL, 10), R(CHARGES)], [fixe(LIVRET, 100), R(PRINCIPAL)]],
    ['un montant fixe et un pourcentage ne se réunissent pas', [fixe(CHARGES, 5000), pct(PRINCIPAL, 10), R(LIVRET)], undefined],
  ])('%s', (_dit, placement, voulu) => {
    const c = lire(livre({ placement }), { tirelires: { eau: true } });
    expect([c.tirelires[0]!.proposedPlacement, c.tirelires[0]!.checked]).toEqual([voulu, !!voulu]);
  });
});

describe('[niveau 2] #514 · 4 à 7. les retours et leurs factures', () => {
  const avec = (...operations: Parameters<typeof op>[]) => livre({ operations: operations.map((o) => op(...o)) });
  const sansRetour = (l: Ledger): Ledger => ({ ...l, operations: l.operations.filter((o) => o.id !== 'retour' && o.id !== 'facture') });

  it('4. non verrouillé, il se propose aussi ; réparti, rapproché ou à venir, non', () => {
    const l = livre();
    const change = (plus: object): Ledger => ({ ...l, operations: l.operations.map((o) => (o.id === 'retour' ? { ...o, ...plus } : o)) });
    expect(parts(lire(change({ state: 'reconciled' })))).toEqual([['eau', 18000]]);
    expect(lire(change({ plannedFlowId: 'ordre', plannedDate: '2026-10-01' })).returns).toEqual([]);
    expect(lire(change({ date: '2026-10-21' })).returns).toEqual([]);
    expect(lire({ ...l, subOperations: [...l.subOperations, { id: 's', operationId: 'retour', tirelireId: 'assurance', share: { kind: 'fixed', amount: 100 } }] }).returns).toEqual([]);
    const autreCote: Ledger = { ...change({ transferOperationId: 'miroir' }), subOperations: [...l.subOperations, { id: 's', operationId: 'miroir', tirelireId: 'eau', share: { kind: 'variable' } }] };
    autreCote.operations = [...autreCote.operations, op('miroir', '2026-10-14', -18000, 'VIR EMIS', { accountId: CHARGES, state: 'locked', transferAccountId: PRINCIPAL, transferOperationId: 'retour' })];
    expect(lire(autreCote).returns).toEqual([]);
  });

  it('5. la facture : celle qui nomme la même tirelire, puis la plus proche ; à égalité, aucune', () => {
    const facture = (l: Ledger) => { const r = ligne(lire(l))!; return [r.expense?.operationId, r.severalExpenses ?? false, r.tirelireId]; };
    expect(facture(avec(['pres', '2026-10-14', -18000, 'GARAGE']))).toEqual(['facture', false, 'eau']);
    expect(facture(avec(['pres', '2026-10-13', -18000, 'EAU BIS']))).toEqual(['pres', false, 'eau']);
    expect(facture(avec(['pres', '2026-10-16', -18000, 'EAU BIS']))).toEqual([undefined, true, 'eau']);
    const l = livre();
    const datee = (date: ISODate): Ledger => ({ ...l, operations: l.operations.map((o) => (o.id === 'facture' ? { ...o, date } : o)) });
    expect(facture(datee('2026-09-13'))).toEqual(['facture', false, 'eau']);
    expect(facture(datee('2026-09-12'))).toEqual([undefined, false, 'eau']);
    // Saisie à la main, elle vaut une dépense importée.
    expect(facture({ ...l, operations: l.operations.map((o) => (o.id === 'facture' ? { ...o, origin: 'manual' as const } : o)) })).toEqual(['facture', false, 'eau']);
    const donnee = (tirelireId: string): Ledger => ({ ...l, subOperations: [...l.subOperations, { id: 's', operationId: 'facture', tirelireId, share: { kind: 'variable' } }] });
    // Déjà donnée à une tirelire du compte : la sienne, sans choix ; d'une tirelire d'ailleurs, ce n'est pas la facture.
    const r = ligne(lire(donnee('assurance')))!;
    expect([r.tirelireId, r.expense?.assigned, r.options, r.parts.map((p) => p.amount)]).toEqual(['assurance', true, [], [12000]]);
    expect(facture(donnee('epargne'))).toEqual([undefined, false, 'eau']);
  });

  it('5. une facture ne sert qu’à un retour, même réparti par une reprise d’avant', async () => {
    const deux = livre({ operations: [op('novembre', '2026-11-08', -18000, 'PRELEVEMENT DE: EAU DU SUD'), retour('retour-2', '2026-11-10', 18000, 'EAU')] });
    const jour = '2026-11-20';
    const ensemble = lire(deux, {}, jour);
    expect(ensemble.returns.map((r) => r.expense?.operationId)).toEqual(['facture', 'novembre']);
    const { apres } = await reprendre(deux, { returns: { 'retour-2': { checked: false } }, tirelires: { eau: false, assurance: false } }, jour);
    expect(lire(apres, {}, jour).returns.map((r) => [r.operationId, r.expense?.operationId])).toEqual([['retour-2', 'novembre']]);
  });

  it('6. un nom se lit quand tous ses mots sont des mots du libellé', () => {
    const l = livre();
    const libelle = (motif: string, facture = 'PRELEVEMENT'): Ledger => ({ ...l, operations: l.operations.map((o) => (o.id === 'retour' ? { ...retour('retour', o.date, o.amount, motif) } : o.id === 'facture' ? op('facture', o.date, o.amount, facture) : o)) });
    expect(ligne(lire(libelle('BUREAU')))!.tirelireId).toBeUndefined();
    expect(ligne(lire(libelle('eau')))!.tirelireId).toBe('eau');
    expect(ligne(lire(libelle('DIVERS', 'EAU DU SUD')))!.tirelireId).toBe('eau');
    expect(ligne(lire(libelle('EAU ASSURANCE')))!.tirelireId).toBeUndefined();
    const accents = { ...libelle('SANTE D ETE'), tirelires: l.tirelires.map((t) => (t.id === 'eau' ? { ...t, name: 'Santé d’été' } : t)) };
    expect(ligne(lire(accents))!.tirelireId).toBe('eau');
  });

  it('6. sans tirelire trouvée : la répartition de #823, décochée tant que ce n’est pas à ramener ; choisir une tirelire la coche', () => {
    const l = { ...sansRetour(livre()) };
    l.operations = [...l.operations, retour('divers', '2026-10-16', 5000, 'DIVERS')];
    const c = lire(l);
    expect([ligne(c, 'divers')!.checked, parts(c, 'divers')]).toEqual([false, [['assurance', 5000]]]);
    const choisi = lire(l, { returns: { divers: { tirelireId: 'eau' } } });
    expect([ligne(choisi, 'divers')!.checked, parts(choisi, 'divers')]).toEqual([true, [['eau', 5000]]]);
    const coche = lire(l, { returns: { divers: { checked: true } } });
    expect(coche.balances.map((b) => b.tirelireId)).toEqual(['eau', 'assurance']);
  });

  it('6. avant l’ouverture de la tirelire, ni le retour ni la facture ne se proposent pour elle', () => {
    const l = livre();
    const ouverte = (jour: ISODate): Ledger => ({ ...l, tirelires: l.tirelires.map((t) => (t.id === 'eau' ? { ...t, openingDate: jour } : t)) });
    expect(ligne(lire(ouverte('2026-10-13')))!.expense).toBeUndefined();
    const apres = ligne(lire(ouverte('2026-10-15')))!;
    expect([apres.tirelireId, apres.options.map((o) => o.tirelireId)]).toEqual([undefined, ['assurance']]);
  });

  it('7. deux retours pour une même tirelire : le second ne prend que ce que le premier, coché, a laissé', () => {
    const l = livre({ operations: [retour('second', '2026-10-15', 10000, 'EAU')] });
    expect([parts(lire(l)), ligne(lire(l), 'second')!.parts, ligne(lire(l), 'second')!.checked]).toEqual([[['eau', 18000]], [], false]);
    expect(parts(lire(l, { returns: { retour: { checked: false } } }), 'second')).toEqual([['eau', 10000]]);
  });

  it('4 et 7. du plus ancien au plus récent ; plusieurs retours ne reprennent jamais plus que la tirelire ne tient, et le panneau dit ce qui s’écrit', async () => {
    const l = livre({ operations: [retour('tard', '2026-10-18', 9000, 'ASSURANCE'), retour('tot', '2026-10-15', 7000, 'ASSURANCE')] });
    const { lu, apres } = await reprendre(l);
    expect(lu.returns.map((r) => [r.operationId, r.parts.map((p) => p.amount), r.withoutPart])).toEqual([['retour', [18000], 0], ['tot', [7000], 0], ['tard', [5000], 4000]]);
    expect([lu.missing, surCharges(apres, 'eau'), surCharges(apres, 'assurance')]).toEqual([4000, 0, 0]);
    expect(lu.toReturn.total).toBe(0);
  });

  it('7. ni la facture ni le retour ne perdent leur catégorie', async () => {
    const l = livre({ ouvre: '2026-09-01' });
    const categories = [{ id: 'c-eau', name: 'Eau', nature: 'expense' as const }, { id: 'c-vir', name: 'Virements', nature: 'expense' as const }];
    const { apres } = await reprendre({ ...l, categories, subOperations: [...l.subOperations, { id: 's-f', operationId: 'facture', categoryId: 'c-eau', share: { kind: 'variable' } }, { id: 's-r', operationId: 'retour', categoryId: 'c-vir', share: { kind: 'variable' } }] });
    const lues = indexLedger(apres).linesByOperation;
    expect(lues.get('facture')!.map((x) => [x.categoryId, x.tirelireId, x.amount])).toEqual([['c-eau', 'eau', -18000]]);
    expect(lues.get('retour')!.map((x) => [x.categoryId, x.tirelireId, x.amount])).toEqual([['c-vir', 'eau', 12000], ['c-vir', undefined, 6000]]);
    expect(['facture', 'retour'].map((id) => apres.operations.find((o) => o.id === id)!.state)).toEqual(['locked', 'locked']);
  });
});

describe('[niveau 2] #514 · 9 à 11. les ordres et les flux', () => {
  it('9. un ordre sans passé se supprime ; des charges payées du compte gardent l’ordre, et leur flux se nomme', async () => {
    const l = livre();
    const neuf: Ledger = { ...l, plannedFlows: l.plannedFlows.map((f) => ({ ...f, periodicity: { ...f.periodicity, anchorDate: '2026-11-01' } })), operations: l.operations.filter((o) => !o.id.startsWith('ordre')) };
    expect((await reprendre(neuf)).apres.plannedFlows.filter((f) => !f.deletedAt)).toEqual([]);
    const charge = { id: 'box', name: 'Box', kind: 'fixedCharge' as const, amount: -3000, accountId: CHARGES, periodicity: { interval: 1, unit: 'month' as const, anchorDate: '2026-08-05' }, dateWindowDays: 5 };
    const c = lire({ ...l, plannedFlows: [...l.plannedFlows, charge] });
    expect([c.endedOrders, c.changedOrders.map((o) => [o.amount, o.requested]), c.flows]).toEqual([[], [[10000, 3000]], [{ flowId: 'box', name: 'Box', amount: 3000 }]]);
  });

  it('9. rangés, les ordres se lisent un par un', () => {
    const l = livre();
    const [f] = l.plannedFlows;
    const pour = (id: string, amount: number) => ({ ...f!, id: `ordre-${id}`, name: id, amount: -amount, labelPattern: id.toUpperCase(), action: { allocation: [{ tirelireId: id, share: { kind: 'fixed' as const, amount: -amount } }] } });
    const range = { ...l, plannedFlows: [pour('eau', 6000), pour('assurance', 4000)] };
    const c = lire(range, { tirelires: { eau: false } });
    expect([c.endedOrders.map((o) => o.flowId), c.changedOrders]).toEqual([['ordre-assurance'], []]);
    expect(lire(range).endedOrders).toHaveLength(2);
  });

  it('10. avec un solde connu, le non affecté à rapatrier se dit, et c’est ce que le suivi dit après', async () => {
    const l = livre();
    const { lu, apres } = await reprendre({ ...l, accounts: l.accounts.map((a) => (a.id === CHARGES ? { ...a, openingBalance: 5000 } : a)) });
    expect(lu.toReturn).toMatchObject({ total: 17000, unallocated: 5000 });
    expect(readToAdjust(apres, JOUR).transfers.accounts.find((t) => t.accountId === CHARGES)!.net).toBe(-lu.toReturn.total);
  });

  it('une tirelire d’un autre compte n’y paraît pas', () => {
    const l = livre();
    const c = lire({ ...l, tirelires: [...l.tirelires, tirelire('autre', 'Autre', reste(PRINCIPAL), '2026-08-01')] });
    expect(JSON.stringify({ ...c, write: undefined })).not.toMatch(/epargne|autre/);
  });
});
