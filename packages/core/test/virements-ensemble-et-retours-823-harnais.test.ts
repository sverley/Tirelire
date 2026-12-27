/**
 * Harnais d'audit de #823 — valider ensemble plusieurs répartitions, et répartir un retour, au cœur et en ligne
 * de commande, sur l'exemple de l'issue. Composé des tests du codeur, complétés. Les numéros sont ceux du « Fait
 * quand ». L'écran et le navigateur, deux autres environnements, sont dans `apps/web/test/`. Données inventées (D84).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  acceptTransferSplit,
  acceptTransferSplits,
  applyPatchToLedger,
  checkTransferSplit,
  computePlan,
  countedLines,
  indexLedger,
  LEDGER_KEYS,
  LedgerStore,
  leaveTransferUnallocated,
  missingFlows,
  operationsToProcess,
  PROCESS_ALERT_CODES,
  readAlerts,
  remainingToTransfer,
  resetOperation,
  surplusReading,
  transferDoubts,
  transferSplits,
  unallocated,
  type Id,
  type ISODate,
  type Ledger,
  type Operation,
  type PlannedFlow,
  type SubOperation,
  type TransferSplit,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';
import { livre, op, ordre } from './virement-cumule-817.js';

const aout = op('aout', '2026-08-03', -25000);
const temoin = op('temoin', '2026-09-28', -1000, 'acc-principal', 'CARTE BOULANGERIE');
const oct = op('oct', '2026-10-03', -50000);
const ponctuel = op('ponctuel', '2026-10-20', -30000);
const retour = (amount: number, date: ISODate = '2026-10-12', plus: Partial<Operation> = {}) => op('retour', date, amount, 'acc-principal', 'VIR RECU EPARGNE', { state: 'reconciled', transferAccountId: 'livret', ...plus });
const depense = op('sejour', '2026-10-10', -6000, 'acc-principal', 'CARTE SEJOUR', { state: 'locked' });
const deVacances: SubOperation = { id: 's-sejour', operationId: 'sejour', tirelireId: 'vacances', share: { kind: 'variable' } };
const JOUR = '2026-10-22';

const valider = (l: Ledger, id: Id, today: ISODate = JOUR, choix = {}): Ledger => {
  const r = acceptTransferSplit(l, id, today, choix);
  if (!r.ok) throw new Error(r.message);
  return applyPatchToLedger(l, r.patch);
};
const laisser = (l: Ledger, id: Id): Ledger => {
  const r = leaveTransferUnallocated(l, id, JOUR);
  if (!r.ok) throw new Error(r.message);
  return applyPatchToLedger(l, r.patch);
};
const de = (l: Ledger, id: Id, today: ISODate = JOUR) => transferSplits(l, today).find((s) => s.operationId === id);
const portees = (l: Ledger, id: Id) => Object.fromEntries(countedLines(l.operations.find((o) => o.id === id)!, l.subOperations).filter((x) => x.tirelireId).map((x) => [x.tirelireId!, x.amount]));
const parts = (s: TransferSplit | undefined) => Object.fromEntries((s?.parts ?? []).map((p) => [p.tirelireId, p.amount]));
const nonAffecte = (l: Ledger, date: ISODate) => unallocated(l.accounts.find((a) => a.id === 'livret')!, l, indexLedger(l), date);
const carte = (l: Ledger, date: ISODate) => computePlan(l, date).transfers.find((t) => t.accountId === 'livret');
/** L'exemple, les 500 € validés le 5 octobre, la dépense de 60 € payée du compte courant, et ces opérations. */
const apres = (operations: Operation[], { sejour = true, plus = {}, flux = [ordre()] }: { sejour?: boolean; plus?: Partial<Ledger>; flux?: PlannedFlow[] } = {}): Ledger =>
  valider(livre([aout, temoin, oct, ...(sejour ? [depense] : []), ...operations], flux, { ...(sejour ? { subOperations: [deVacances] } : {}), ...plus }), 'oct', '2026-10-05');

describe('[niveau 2] #823 · A. plusieurs virements d’un coup', () => {
  const l = livre([aout, temoin, oct, ponctuel]);

  it('3 et 5. les 500 et les 300 € se valident d’un geste, comme un à un', () => {
    const r = acceptTransferSplits(l, ['ponctuel', 'oct'], JOUR);
    if (!r.ok) throw new Error(r.message);
    expect(r.splits.map((s) => s.operationId)).toEqual(['oct', 'ponctuel']);
    const ensemble = applyPatchToLedger(l, r.patch);
    expect([portees(ensemble, 'oct'), portees(ensemble, 'ponctuel')]).toEqual([{ vacances: -10000, epargne: -40000 }, { vacances: -6000, epargne: -24000 }]);
    expect([nonAffecte(ensemble, JOUR), transferSplits(ensemble, JOUR), missingFlows(ensemble, '2026-08-01', JOUR)]).toEqual([0, [], []]);
    expect(ensemble.operations.find((o) => o.id === 'oct')).toMatchObject({ state: 'locked', oneOff: true, plannedDate: '2026-10-01' });
    const unAUn = valider(valider(l, 'oct'), 'ponctuel');
    const sansId = (x: Ledger) => [x.operations.map((o) => (o.origin === 'manual' ? { ...o, id: '' } : o)), x.subOperations.map((s) => ({ ...s, id: '' }))];
    expect(sansId(ensemble)).toEqual(sansId(unAUn));
  });

  it('4 et 5. une répartition décochée n’est pas touchée, reste proposée, et ne change pas les autres', () => {
    const r = acceptTransferSplits(l, ['ponctuel'], JOUR);
    if (!r.ok) throw new Error(r.message);
    const w = applyPatchToLedger(l, r.patch);
    expect(portees(w, 'ponctuel')).toEqual({ vacances: -6000, epargne: -24000 });
    expect(w.operations.find((o) => o.id === 'oct')).toBe(l.operations.find((o) => o.id === 'oct'));
    expect(transferSplits(w, JOUR).map((s) => s.operationId)).toEqual(['oct']);
  });

  it('3. retours compris, l’ensemble est ce que donne la validation une à une', () => {
    const m = livre([aout, temoin, oct, depense, retour(10000), ponctuel], [ordre()], { subOperations: [deVacances] });
    const ids = transferSplits(m, JOUR).map((s) => s.operationId);
    expect(ids).toEqual(['oct', 'retour', 'ponctuel']);
    const r = acceptTransferSplits(m, ids, JOUR);
    if (!r.ok) throw new Error(r.message);
    const ensemble = applyPatchToLedger(m, r.patch);
    const unAUn = ids.reduce((x, id) => valider(x, id), m);
    const lu = (x: Ledger) => [ids.map((id) => portees(x, id)), nonAffecte(x, JOUR), x.operations.filter((o) => o.origin === 'imported'), carte(x, JOUR)];
    expect(lu(ensemble)).toEqual(lu(unAUn));
    // La dépense du 10 octobre est déjà couverte en partie par ce que les 500 € donnent, lus le 22 : il ne reste que 12 € à ramener.
    expect(portees(ensemble, 'retour')).toEqual({ vacances: 1200, epargne: 8800 });
  });

  it('3. une ventilation venue d’une version plus récente (D100) : celle-là se refuse, nommée, et rien n’est écrit ; les autres se valident', () => {
    const protegee: SubOperation = { id: 'oct-p', operationId: 'oct', share: { kind: 'fixed', amount: -10000 }, fromNewer: { person_id: 'p1' } };
    const m = { ...l, subOperations: [...l.subOperations.filter((s) => s.operationId !== 'oct'), protegee] };
    expect(transferSplits(m, JOUR).map((s) => s.operationId)).toEqual(['ponctuel']);
    expect(acceptTransferSplits(m, ['oct', 'ponctuel'], JOUR)).toEqual({ ok: false, message: expect.stringMatching(/« VIR LIVRET EXEMPLE » du .*3.*500,00.*version plus récente/) });
    const r = acceptTransferSplits(m, ['ponctuel'], JOUR);
    if (!r.ok) throw new Error(r.message);
    const w = applyPatchToLedger(m, r.patch);
    expect(w.subOperations.filter((s) => s.operationId === 'oct')).toEqual([protegee]);
    expect(Object.keys(portees(w, 'ponctuel')).sort()).toEqual(['epargne', 'vacances']);
  });

  it('2 et 3. aucune cochée, ou une qui ne se propose plus : rien n’est écrit, et le message la nomme', () => {
    expect(acceptTransferSplits(l, [], JOUR)).toMatchObject({ ok: false, message: 'Aucune répartition n’est choisie.' });
    expect(acceptTransferSplits(l, ['oct', 'aout'], JOUR)).toMatchObject({ ok: false, message: expect.stringMatching(/« VIR LIVRET EXEMPLE » du .*3.*250,00/) });
  });
});

describe('[niveau 2] #823 · B. un retour', () => {
  it.each([
    [6000, { vacances: 6000, epargne: 0 }, 0],
    [10000, { vacances: 6000, epargne: 4000 }, 0],
    [80000, { vacances: 15000, epargne: 60000 }, 5000],
  ])('9. %i centimes, rien de non affecté', (montant, attendu, sansPart) => {
    const s = de(apres([retour(montant)]), 'retour')!;
    expect(parts(s)).toEqual(attendu);
    expect(s.takenBack).toEqual({ fromUnallocated: 0, uncovered: sansPart });
    expect(s.unallocated).toBe(sansPart);
    expect(s.parts.find((p) => p.tirelireId === 'vacances')).toMatchObject({ toReturn: 6000, held: 15000 });
    expect(s.beyondReturnNote !== undefined).toBe(montant > 6000);
  });

  it('9. ce qui était non affecté revient d’abord ; sans la dépense, il explique tout et rien ne se propose', () => {
    const plus = op('plus', '2026-10-05', -10000);
    const s = de(laisser(apres([plus, retour(16000)]), 'plus'), 'retour')!;
    expect([parts(s), s.takenBack]).toEqual([{ vacances: 6000, epargne: 0 }, { fromUnallocated: 10000, uncovered: 0 }]);
    expect(transferSplits(laisser(apres([plus, retour(10000)], { sejour: false }), 'plus'), JOUR)).toEqual([]);
    // En attente, les 100 € se lisent comme répartis : le retour ne les reprend pas au non affecté.
    expect(de(apres([plus, retour(16000)]), 'retour')!.takenBack!.fromUnallocated).toBe(0);
  });

  it('9. validés, les 60 € règlent tout ; après 100 €, 40 € sont à virer pour « Épargne »', () => {
    const l = apres([retour(6000)]);
    const dit = (x: Ledger) => ({ aRamener: carte(x, JOUR)!.orders.map((o) => o.back ?? 0).filter(Boolean), non: surplusReading(x, computePlan(x, JOUR), carte(x, JOUR)!)?.kind });
    expect(dit(l)).toEqual({ aRamener: [6000], non: 'uncovered' });
    const v = valider(l, 'retour');
    expect(portees(v, 'retour')).toEqual({ vacances: 6000 });
    expect(dit(v)).toEqual({ aRamener: [], non: undefined });
    expect([v.operations.find((o) => o.id === 'retour')!.state, transferSplits(v, JOUR)]).toEqual(['locked', []]);
    expect(remainingToTransfer(carte(valider(apres([retour(10000)]), 'retour'), JOUR)!, 'epargne')!.amount).toBe(4000);
  });

  it('8. aucune part ne dépasse ce que la tirelire tient un jour suivant, et ce qui a une date limite passe d’abord', () => {
    // Le 20 octobre, 500 € d'« Épargne » sont dépensés depuis « Livret » : il n'en reste que 100.
    const l = apres([retour(80000), op('achat', '2026-10-20', -50000, 'livret', 'CARTE ACHAT', { state: 'locked' })], { sejour: false, plus: { subOperations: [{ id: 's-achat', operationId: 'achat', tirelireId: 'epargne', share: { kind: 'variable' } }] } });
    expect(parts(de(l, 'retour'))).toEqual({ vacances: 15000, epargne: 10000 });
    expect(parts(de(l, 'retour', '2026-10-15'))).toEqual({ vacances: 15000, epargne: 60000 });
    // Une charge du 25 octobre, payée du compte courant sur « Épargne » : ses 70 € ont une date limite, les 60 € déjà dépensés de « Vacances » n'en ont pas.
    const charge: PlannedFlow = { id: 'charge', name: 'Cotisation', kind: 'fixedCharge', amount: -7000, accountId: 'acc-principal', periodicity: { interval: 12, unit: 'month', anchorDate: '2026-10-25' }, dateWindowDays: 5, action: { tirelireId: 'epargne' } };
    const s = de({ ...apres([retour(9000)]), plannedFlows: [ordre(), charge] }, 'retour')!;
    expect(s.parts.map((p) => [p.tirelireId, p.toReturn, p.amount])).toEqual([['vacances', 6000, 2000], ['epargne', 7000, 7000]]);
  });

  it('7. ne se proposent pas : verrouillé, compte tiers, après la lecture, avant l’ouverture, montant exact, supposé par le libellé', () => {
    const l = apres([retour(6000)]);
    const change = (o: Partial<Operation>) => ({ ...l, operations: l.operations.map((x) => (x.id === 'retour' ? { ...x, ...o } : x)) });
    expect(de(change({ state: 'locked' }), 'retour')).toBeUndefined();
    expect(de(l, 'retour', '2026-10-11')).toBeUndefined();
    expect(de(change({ date: '2026-07-30' }), 'retour')).toBeUndefined();
    const { transferAccountId: _, ...suppose } = l.operations.find((o) => o.id === 'retour')!;
    expect(de({ ...l, operations: l.operations.map((x) => (x.id === 'retour' ? suppose : x)) }, 'retour')).toBeUndefined();
    expect(de({ ...l, accounts: l.accounts.map((a) => (a.id === 'livret' ? { ...a, tracksSettlement: true } : a)) }, 'retour')).toBeUndefined();
    expect(transferSplits({ ...l, tirelires: [], needs: [] }, JOUR)).toEqual([]);
  });

  it('7. les deux côtés importés : une seule proposition', () => {
    const l = apres([retour(6000), op('aout-l', '2026-08-03', 25000, 'livret', 'VIR DE COURANT'), op('oct-l', '2026-10-03', 50000, 'livret', 'VIR DE COURANT'), op('retour-l', '2026-10-12', -6000, 'livret', 'VIR VERS COURANT')]);
    expect(l.operations.find((o) => o.id === 'retour')!.transferOperationId).toBe('retour-l');
    expect(transferSplits(l, JOUR).map((s) => [s.operationId, parts(s)])).toEqual([['retour', { vacances: 6000, epargne: 0 }]]);
    expect(nonAffecte(valider(l, 'retour'), JOUR)).toBe(0);
  });

  it('11. les parts corrigées, leurs refus, « Laisser non affecté », et la remise à zéro', () => {
    const l = apres([retour(60000)]);
    const s = de(l, 'retour')!;
    const lire = (vacances: number, epargne = 0) => checkTransferSplit(s, [{ tirelireId: 'vacances', amount: vacances }, { tirelireId: 'epargne', amount: epargne }]);
    expect(lire(15001)).toEqual({ ok: false, message: expect.stringMatching(/« Vacances » ne tient que 150,00/) });
    expect(lire(-1)).toMatchObject({ ok: false, message: expect.stringMatching(/négative/) });
    expect(lire(15000, 60000)).toMatchObject({ ok: false, message: expect.stringMatching(/plus que/) });
    expect(lire(6000)).toEqual({ ok: true, unallocated: 54000, forCharges: 0 });
    expect(lire(7000)).toMatchObject({ beyondReturnNote: expect.stringMatching(/« Vacances ».*pas moins.*à virer/) });
    expect(acceptTransferSplit(l, 'retour', JOUR, { parts: [{ tirelireId: 'vacances', amount: 15001 }] })).toEqual(lire(15001));
    expect(portees(valider(l, 'retour', JOUR, { parts: [{ tirelireId: 'vacances', amount: 5000 }] }), 'retour')).toEqual({ vacances: 5000 });
    expect(de(laisser(l, 'retour'), 'retour')).toBeUndefined();
    const v = valider(l, 'retour');
    expect(portees(applyPatchToLedger(v, resetOperation(v, 'retour')), 'retour')).toEqual({});
  });

  it('11. un retour dont la ventilation vient d’une version plus récente (D100) ne se propose pas, et reste tel quel', () => {
    const protegee: SubOperation = { id: 'retour-p', operationId: 'retour', share: { kind: 'fixed', amount: 1000 }, fromNewer: { person_id: 'p1' } };
    const l0 = apres([retour(6000)]);
    const l = { ...l0, subOperations: [...l0.subOperations, protegee] };
    expect(de(l, 'retour')).toBeUndefined();
    expect(acceptTransferSplit(l, 'retour', JOUR)).toEqual({ ok: false, message: expect.stringMatching(/version plus récente/) });
  });

  it('11. il est dans « Non traitées », et se valide avec les autres', () => {
    const l = livre([aout, temoin, oct, depense, retour(6000)], [ordre()], { subOperations: [deVacances] });
    const liste = operationsToProcess(l, readAlerts(l, { today: JOUR }, PROCESS_ALERT_CODES));
    expect(liste.find((o) => o.operation.id === 'retour')!.transferSplit!.message).toMatch(/^Le retour .*depuis « Livret » peut se répartir : .* de « Épargne »/);
    const r = acceptTransferSplits(l, ['oct', 'retour'], JOUR);
    if (!r.ok) throw new Error(r.message);
    const w = applyPatchToLedger(l, r.patch);
    expect([nonAffecte(w, JOUR), transferSplits(w, JOUR), carte(w, JOUR)!.orders]).toEqual([0, [], []]);
  });

  it('12. il reprend la seule occurrence d’un flux qui revient du compte, sans jamais en dire une « n’aura pas lieu »', () => {
    const revient: PlannedFlow = { id: 'revient', name: 'Retour Livret', kind: 'transfer', amount: 5000, accountId: 'acc-principal', counterpartAccountId: 'livret', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-10-12' }, dateWindowDays: 5, labelPattern: 'VIR RECU EPARGNE' };
    const l = apres([retour(6000)], { flux: [ordre(), revient] });
    const s = de(l, 'retour')!;
    expect(s.occurrences.map((o) => [o.gesture, o.flowId, o.date])).toEqual([['resumed', 'revient', '2026-10-12']]);
    expect(s.oneOff).toBe(true);
    expect(valider(l, 'retour').operations.find((o) => o.id === 'retour')).toMatchObject({ plannedFlowId: 'revient', plannedDate: '2026-10-12', oneOff: true });
    const ecartee = valider(l, 'retour', JOUR, { declined: [s.occurrences[0]!.key] }).operations.find((o) => o.id === 'retour')!;
    expect([ecartee.plannedFlowId, ecartee.oneOff]).toEqual([undefined, undefined]);
    // Sans tel flux, un retour ne couvre rien, même quand des ordres vers le compte manquent.
    expect(de(livre([aout, temoin, retour(6000)]), 'retour')!.occurrences).toEqual([]);
  });

  it('13. solde inconnu : le compte se lit comme parti de 0 €, et la proposition le dit', () => {
    const l = apres([retour(10000)]);
    const inconnu = { ...l, accounts: l.accounts.map((a) => (a.id === 'livret' ? { id: a.id, name: a.name, kind: a.kind } : a)) };
    const s = de(inconnu, 'retour')!;
    expect(parts(s)).toEqual({ vacances: 6000, epargne: 4000 });
    expect(s.unknownBalanceNote).toMatch(/« Livret » n’est pas connu.*n’est pas compté.*revenir d’abord/);
  });

  it('13. compte clos : un retour du jour de la clôture se propose, sans la phrase ; après elle, non', () => {
    const clos = (date: ISODate) => {
      const l = apres([retour(75000, date)], { sejour: false });
      return de({ ...l, accounts: l.accounts.map((a) => (a.id === 'livret' ? { ...a, activeTo: '2026-10-31' } : a)) }, 'retour', '2026-11-10');
    };
    const s = clos('2026-10-31')!;
    expect(parts(s)).toEqual({ vacances: 15000, epargne: 60000 });
    expect(s.beyondReturnNote).toBeUndefined();
    expect(clos('2026-11-02')).toBeUndefined();
  });
});

describe('[niveau 1] #823 · I10. rien ne s’écrit sans geste', () => {
  it('lire les répartitions et leurs alertes, retours compris, ne change pas le grand livre', () => {
    const l = livre([aout, temoin, oct, depense, retour(6000)], [ordre()], { subOperations: [deVacances] });
    const avant = JSON.stringify(l);
    expect(transferSplits(l, JOUR)).toHaveLength(2);
    operationsToProcess(l, readAlerts(l, { today: JOUR }, PROCESS_ALERT_CODES));
    acceptTransferSplits(l, ['oct', 'retour'], JOUR);
    expect(JSON.stringify(l)).toBe(avant);
  });
});

describe('[niveau 1] #823 · 14. la ligne de commande', async () => {
  const SQL = await initSqlJs();
  async function fichier(l: Ledger): Promise<string> {
    const store = await LedgerStore.create({ sqlJs: SQL });
    for (const k of LEDGER_KEYS) for (const row of l[k] as never[]) store.upsert(k, row);
    const chemin = join(mkdtempSync(join(tmpdir(), 'tirelire-823-')), 'essai.sqlite');
    writeFileSync(chemin, store.export());
    store.close();
    return chemin;
  }
  async function cli(...args: string[]) {
    const sorties: string[] = [];
    const erreurs: string[] = [];
    const code = await executer(args, { cwd: tmpdir(), sortie: (t) => void sorties.push(t), erreur: (t) => void erreurs.push(t) });
    return { code, json: sorties.length ? JSON.parse(sorties.join('\n')) : undefined, erreur: erreurs.join('\n') };
  }
  const l = livre([aout, temoin, oct, depense, retour(6000)], [ordre()], { subOperations: [deVacances] });

  it('lit, valide plusieurs ensemble, et refuse comme le cœur', async () => {
    const f = await fichier(l);
    const lu = await cli('operations', f, '--date', JOUR);
    expect(lu.json.operations.filter((o: { transferSplit?: unknown }) => o.transferSplit).map((o: { operationId: string }) => o.operationId).sort()).toEqual(['oct', 'retour']);
    const args = ['repartir-virements', f, '--date', JOUR, '--filtre', 'untreated'];
    const propose = await cli(...args);
    expect([propose.code, propose.json.count]).toEqual([0, 2]);
    expect(propose.json.splits.map(parts)).toEqual(transferSplits(l, JOUR).map(parts));
    expect(propose.json.splits[1].takenBack).toEqual({ fromUnallocated: 0, uncovered: 0 });
    expect((await cli('repartir-virements', f, '--date', JOUR, '--operations', 'retour')).json.count).toBe(1);
    const refus = await cli('repartir-virements', f, '--date', JOUR, '--operations', 'oct,aout');
    expect([refus.code, refus.erreur]).toEqual([1, expect.stringMatching(/Aucune répartition ne se propose pour « VIR LIVRET EXEMPLE ».*Rien n’a été écrit/)]);
    const trop = await cli('repartir-virement', f, '--date', JOUR, '--operation', 'retour', '--parts', JSON.stringify([{ tirelireId: 'vacances', amount: 16000 }]));
    expect([trop.code, trop.erreur]).toEqual([1, expect.stringMatching(/ne tient que \d+,00/)]);
    const ecrit = await cli(...args, '--valider', propose.json.proposal);
    expect(ecrit.code, ecrit.erreur).toBe(0);
    expect((await cli(...args)).code).toBe(1);
    const relu = async (chemin: string) => (await LedgerStore.create({ sqlJs: SQL, bytes: readFileSync(chemin) })).load();
    const r = acceptTransferSplits(l, ['oct', 'retour'], JOUR);
    if (!r.ok) throw new Error(r.message);
    const [w, duCoeur] = [await relu(f), applyPatchToLedger(l, r.patch)];
    expect(['oct', 'retour'].map((id) => portees(w, id))).toEqual(['oct', 'retour'].map((id) => portees(duCoeur, id)));
    expect([nonAffecte(w, JOUR), carte(w, JOUR)]).toEqual([nonAffecte(duCoeur, JOUR), carte(duCoeur, JOUR)]);
  });

  it('un retour seul, corrigé, s’écrit comme au cœur', async () => {
    const f = await fichier(l);
    const parties = [{ tirelireId: 'vacances', amount: 5000 }];
    const args = ['repartir-virement', f, '--date', JOUR, '--operation', 'retour', '--parts', JSON.stringify(parties)];
    const propose = await cli(...args);
    expect([propose.code, propose.json.unallocated]).toEqual([0, 1000]);
    expect((await cli(...args, '--valider', propose.json.proposal)).code).toBe(0);
    const w = (await LedgerStore.create({ sqlJs: SQL, bytes: readFileSync(f) })).load();
    expect(portees(w, 'retour')).toEqual(portees(valider(l, 'retour', JOUR, { parts: parties }), 'retour'));
  });
});

/** La durée elle-même se mesure hors des tests ; ceci, trouvé en la tenant, dit que ce qui se propose n'en dépend pas. */
describe('[niveau 2] #823 · 15. les propositions ne changent pas', () => {
  const virement = (id: string, date: string, amount: number, compte: string, label: string): Operation => op(id, date, amount, 'acc-principal', label, { state: 'locked', transferAccountId: compte });
  const douteux = op('douteux', '2026-10-08', 4000, 'acc-principal', 'VIR INST DE: CAMILLE EXEMPLE');

  const lire = (...plus: Operation[]): Ledger => {
    const l = livre([
      op('aout', '2026-08-03', -25000),
      virement('libre', '2026-10-05', -10000, 'livret', 'VIREMENT EPARGNE LIBRE'),
      virement('connu-livret', '2026-09-10', 100, 'livret', 'VIR INST DE: CAMILLE EXEMPLE'),
      virement('connu-joint', '2026-09-11', 100, 'joint', 'VIR INST DE: CAMILLE EXEMPLE'),
      op('retour', '2026-10-12', 16000, 'acc-principal', 'RETOUR LIVRET', { state: 'reconciled', transferAccountId: 'livret' }),
      ...plus,
    ], [ordre()]);
    return { ...l, accounts: [...l.accounts, { id: 'joint', name: 'Compte joint', kind: 'courant', openingBalance: 0, openingDate: '2026-08-01' }] };
  };

  it('un crédit que rien ne départage entre deux comptes ne change pas la répartition d’un retour de l’un d’eux', () => {
    const avec = lire(douteux);
    expect(transferDoubts(avec).map((d) => [d.operationId, d.retainedAccountId, d.proposals.length])).toEqual([['douteux', undefined, 2]]);
    const attendues = transferSplits(lire(), '2026-10-22');
    expect(attendues.some((x) => x.takenBack!.fromUnallocated > 0)).toBe(true);
    expect(transferSplits(avec, '2026-10-22')).toEqual(attendues);
  });
});
