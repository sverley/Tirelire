/**
 * Harnais d'audit de #590 — l'argent d'une échéance revient d'un autre compte avant elle (D20, D52, D88).
 * Les numéros sont ceux du « Fait quand » ; l'exemple de référence est celui de l'issue, inventé (D84).
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS,
  LedgerStore,
  computePlan,
  defaultMainAccount,
  emptyLedger,
  euros,
  exampleLedger,
  indexLedger,
  principalNetOut,
  readSituation,
  readToAdjust,
  remainingToTransfer,
  bilanPeriods,
  tirelireComponents,
  type Account,
  type Ledger,
  type Operation,
  type PlannedFlow,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const CC = 'acc-principal';
const PREMIER = '2027-01-01';
const AN = { interval: 12, unit: 'month' as const, anchorDate: '2027-02-15' };
const MOIS = (anchorDate: string) => ({ interval: 1, unit: 'month' as const, anchorDate });

interface Cas {
  principal?: number;
  livret?: number;
  /** Où la tirelire s'ouvre, avec le montant du livret. */
  sur?: string;
  payeur?: string;
  sansVirement?: boolean;
  /** Le jour de l'ordre permanent de 100,00 vers « Livret ». */
  ordre?: string;
  joint?: Partial<Account>;
}

function cas({ principal = 600, livret = 1100, sur = 'livret', payeur = CC, sansVirement, ordre, joint }: Cas = {}): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.settings.transferThreshold = 0;
  l.accounts.push(
    { ...defaultMainAccount(), openingBalance: euros(principal), openingDate: PREMIER },
    { id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: euros(livret), openingDate: PREMIER },
  );
  if (payeur === 'joint' || joint) l.accounts.push({ id: 'joint', name: 'Joint', kind: 'courant', openingBalance: 0, openingDate: PREMIER, ...joint });
  l.tirelires.push({ id: 'taxe', name: 'Taxe', placement: [{ accountId: 'livret', share: { kind: 'variable' } }], openingBalances: [{ accountId: sur, amount: euros(sur === CC ? 1100 : livret) }], openingDate: PREMIER, rollover: [{ mode: 'unlimited' }] });
  l.needs.push({ id: 'n', tirelireId: 'taxe', kind: 'dueDate', amount: euros(1200), periodicity: AN, priority: 10 } as Ledger['needs'][number]);
  l.plannedFlows.push(flux('impot', 'dueDate', -1200, payeur, AN));
  if (ordre) l.plannedFlows.push({ ...flux('ordre', 'transfer', -100, CC, MOIS(ordre)), counterpartAccountId: 'livret' });
  if (!sansVirement && sur !== CC) virer(l, '2027-01-02', 100, CC, 'livret');
  return l;
}
function flux(id: string, kind: PlannedFlow['kind'], amount: number, accountId: string, periodicity: PlannedFlow['periodicity']): PlannedFlow {
  return { id, name: id, kind, amount: euros(amount), accountId, periodicity, dateWindowDays: 5, action: { tirelireId: 'taxe' } } as PlannedFlow;
}
function saisir(l: Ledger, date: string, montant: number, accountId: string, plus: Partial<Operation> = {}): Ledger {
  const id = `op-${l.operations.length}`;
  l.operations.push({ id, accountId, origin: 'manual', date, label: id, normalizedLabel: id, amount: euros(montant), state: 'locked', ...plus });
  l.subOperations.push({ id: `${id}:p`, operationId: id, tirelireId: 'taxe', share: { kind: 'fixed', amount: euros(montant) } });
  return l;
}
const virer = (l: Ledger, date: string, montant: number, de: string, vers: string) => saisir(l, date, -montant, de, { transferAccountId: vers });
const payer = (l: Ledger, date = '2027-02-15', payeur = CC) => saisir(l, date, -1200, payeur, { plannedFlowId: 'impot', plannedDate: '2027-02-15' });

/** Ce qui est à ramener et à virer, le total net à sortir du compte principal, et la date limite du retour. */
function lu(l: Ledger, date: string) {
  const plan = computePlan(l, date);
  const a = readToAdjust(l, date);
  return {
    ramener: a.transfers.back.map((g) => `${g.fromAccountId}>${g.toAccountId} ${g.amount / 100}${g.before ? ` avant ${g.before}` : ''}${g.late ? ' en retard' : ''}`),
    virer: plan.transfers.flatMap((t) => {
      const r = remainingToTransfer(t, 'taxe');
      return r ? [`${t.accountId} ${r.amount / 100}${r.before ? ` avant ${r.before}` : ''}`] : [];
    }),
    net: principalNetOut(plan) / 100,
  };
}
const RIEN = { ramener: [], virer: [], net: 0 };
const manque = (l: Ledger, date: string, id = CC) => readToAdjust(l, date).shortfalls.find((s) => s.id === id);

describe('[niveau 2] #590 — ramener l’argent avant l’échéance', () => {
  it('1 · le retour se propose avec sa date limite, puis se dit en retard', () => {
    expect(lu(cas(), '2027-02-10')).toEqual({ ramener: ['livret>acc-principal 1100 avant 2027-02-15'], virer: [], net: -1100 });
    expect(lu(cas(), '2027-02-15').ramener).toEqual(['livret>acc-principal 1100 avant 2027-02-15']);
    expect(lu(cas(), '2027-02-16').ramener).toEqual(['livret>acc-principal 1100 avant 2027-02-15 en retard']);
  });
  it('1 · une charge fixe ventilée sur la tirelire compte comme une échéance ; une échéance sans flux ne propose rien', () => {
    const sansFlux = cas();
    sansFlux.plannedFlows = [];
    expect(lu(sansFlux, '2027-02-10')).toEqual({ ramener: [], virer: ['livret 100'], net: 100 });
    const mensuel = cas();
    Object.assign(mensuel.plannedFlows[0]!, { kind: 'fixedCharge', periodicity: MOIS('2027-02-15') });
    expect(lu(mensuel, '2027-02-10').ramener).toEqual(['livret>acc-principal 1100 avant 2027-02-15']);
  });
  it('1 · une correction saisie d’avance tient la place du prélèvement prévu', () => {
    expect(lu(payer(cas()), '2027-02-10').ramener).toEqual(['livret>acc-principal 1100 avant 2027-02-15']);
  });
  it('2 · avec l’ordre permanent, dont la demande ne bouge pas', () => {
    const passe = virer(cas({ ordre: '2027-03-02' }), '2027-02-02', 100, CC, 'livret');
    expect(lu(passe, '2027-02-10')).toEqual({ ramener: ['livret>acc-principal 1200 avant 2027-02-15'], virer: [], net: -1200 });
    expect(lu(cas({ ordre: '2027-02-20' }), '2027-02-10')).toEqual({ ramener: ['livret>acc-principal 1200 avant 2027-02-15'], virer: ['livret 100'], net: -1100 });
    const u2 = cas({ ordre: '2027-01-02', sansVirement: true });
    expect(lu(u2, '2027-02-10')).toEqual({ ramener: ['livret>acc-principal 1200 avant 2027-02-15'], virer: [], net: -1200 });
    for (const l of [passe, u2]) {
      const t = computePlan(l, '2027-02-10').transfers.find((x) => x.accountId === 'livret')!;
      expect([t.permanent, t.proposal!.amount, t.proposal!.allocation, t.breakdown[0]!.cruise]).toEqual([euros(100), euros(100), [{ tirelireId: 'taxe', share: { kind: 'fixed', amount: -euros(100) } }], euros(100)]);
      expect(t.bankOrder?.signaled ?? false).toBe(false);
    }
  });
  it('3 · rien à ramener quand le compte qui paie suffit', () => {
    const attendu = { ramener: [], virer: ['livret 100'], net: 100 };
    expect(lu(cas({ payeur: 'livret' }), '2027-02-10')).toEqual(attendu);
    expect(lu(cas({ payeur: 'livret', ordre: '2027-02-20' }), '2027-02-10')).toEqual(attendu);
    const resteLa = cas({ principal: 1700, livret: 0, sur: CC });
    expect(lu(resteLa, '2027-02-10')).toEqual(attendu);
    resteLa.plannedFlows = [];
    expect(lu(resteLa, '2027-02-10').virer).toEqual(['livret 1300']);
  });
  it('4 · le retour fait, plus aucun écart ; pas fait, la proposition reste après le paiement', () => {
    for (const date of ['2027-02-05', '2027-02-12', '2027-02-15']) {
      const l = virer(cas(), date, 1100, 'livret', CC);
      expect(lu(l, '2027-02-10'), date).toEqual(RIEN);
      expect(lu(payer(l), '2027-02-16'), date).toEqual(RIEN);
    }
    expect(lu(virer(cas(), '2027-02-20', 1100, 'livret', CC), '2027-02-10').ramener).toHaveLength(1);
    // Importé et ventilé sur la tirelire : le compte principal devient suivi, son prélèvement reste attendu.
    const importe = saisir(cas(), '2027-02-08', 1100, CC, { origin: 'imported', transferAccountId: 'livret' });
    expect(lu(importe, '2027-02-10')).toEqual(RIEN);
    expect(lu(payer(importe), '2027-02-16')).toEqual(RIEN);
    expect(lu(payer(cas()), '2027-02-16')).toEqual({ ramener: ['livret>acc-principal 1100'], virer: [], net: -1100 });
  });
  it('5 · un retour d’avance ne se renvoie pas', () => {
    const l = virer(cas(), '2027-01-30', 1100, 'livret', CC);
    for (const date of ['2027-01-30', '2027-02-10']) expect(lu(l, date), date).toEqual(RIEN);
    expect(lu(virer(cas({ livret: 1500 }), '2027-01-30', 1300, 'livret', CC), '2027-01-30').virer).toEqual(['livret 200']);
    expect(lu(cas({ sansVirement: true }), '2027-01-10')).toEqual({ ramener: [], virer: ['livret 100'], net: 100 });
  });
  it('6 · jamais plus que ce que la tirelire y tient', () => {
    const l = cas({ livret: 600 });
    expect(lu(l, '2027-02-10')).toEqual({ ramener: ['livret>acc-principal 700 avant 2027-02-15'], virer: [], net: -700 });
    expect(readToAdjust(l, '2027-02-10').dueDates.map((d) => d.amount)).toEqual([euros(400)]);
    expect(lu(payer(l), '2027-02-16')).toEqual({ ramener: ['livret>acc-principal 700'], virer: [], net: -700 });
    // Un ordre plus gros à venir après l'échéance ne se ramène pas avant d'être passé.
    const gros = cas({ principal: 3000, ordre: '2027-02-20' });
    gros.plannedFlows[1]!.amount = euros(-500);
    const tenu = tirelireComponents(gros.tirelires[0]!, indexLedger(gros), '2027-02-10').get('livret')!;
    expect(computePlan(gros, '2027-02-10').gaps[0]!.amount).toBe(tenu);
  });
  it('7 · tout compte qui paie', () => {
    const l = cas({ payeur: 'joint' });
    expect(lu(l, '2027-02-10')).toEqual({ ramener: ['livret>joint 1100 avant 2027-02-15'], virer: ['joint 100 avant 2027-02-15'], net: 100 });
    const a = readToAdjust(l, '2027-02-10').transfers;
    expect([a.otherGaps, a.accounts.map((t) => t.accountId)]).toEqual([[], ['joint']]);
    const tiers = lu(cas({ payeur: 'joint', joint: { tracksSettlement: true, settlementThreshold: 0 } }), '2027-02-10');
    expect(tiers.ramener).toEqual([]);
    for (const [inconnu, payeur] of [[CC, 'joint'], ['joint', 'joint'], [CC, CC], ['livret', CC]] as const) {
      const x = cas({ payeur });
      const sans = cas({ payeur });
      sans.plannedFlows = [];
      for (const b of [x, sans]) for (const c of b.accounts) if (c.id === inconnu) delete c.openingBalance;
      expect(lu(x, '2027-02-10'), inconnu).toEqual(lu(sans, '2027-02-10'));
    }
    const seuil = cas();
    seuil.settings.transferThreshold = euros(2000);
    expect(computePlan(seuil, '2027-02-10').gaps.map((g) => g.status)).toEqual(['watch']);
  });
  it('7 · deux comptes qui paient ont chacun leur retour et leur date limite', () => {
    const l = cas({ payeur: 'joint' });
    l.plannedFlows[0]!.amount = euros(-600);
    l.plannedFlows.push(flux('impot-2', 'dueDate', -500, CC, { ...AN, anchorDate: '2027-02-20' }));
    // 1 300,00 en tout : 600,00 pour le compte joint ; au compte principal, qui en tient 100,00, il en manque 400,00.
    expect(lu(l, '2027-02-10').ramener.sort()).toEqual(['livret>acc-principal 400 avant 2027-02-20', 'livret>joint 600 avant 2027-02-15']);
  });
  it('7 · de deux livrets, seul celui dont le solde est connu a un retour', () => {
    const l = cas();
    l.accounts.push({ id: 'autre', name: 'Autre', kind: 'epargne', openingBalance: euros(300), openingDate: PREMIER });
    l.tirelires[0]!.openingBalances = [{ accountId: 'livret', amount: euros(800) }, { accountId: 'autre', amount: euros(300) }];
    expect(lu(l, '2027-02-10').ramener).toEqual(['livret>acc-principal 800 avant 2027-02-15', 'autre>acc-principal 300 avant 2027-02-15']);
    delete l.accounts.at(-1)!.openingBalance;
    expect(lu(l, '2027-02-10').ramener).toEqual(['livret>acc-principal 800 avant 2027-02-15']);
  });
  it('8 · le manque nomme son remède', () => {
    const retour = { tirelireId: 'taxe', tirelireName: 'Taxe', fromAccountId: 'livret', fromAccountName: 'Livret', amount: euros(1100), before: '2027-02-15', fromPrincipal: false };
    expect(manque(cas(), '2027-01-10')).toMatchObject({ amount: euros(-700), date: '2027-02-15', recurs: 0, cover: { transfers: [retour] } });
    expect(manque(cas(), '2027-01-10')!.cover!.remaining).toBeUndefined();
    expect(manque(cas(), '2027-02-10')!.cover).toEqual({ transfers: [retour] });
    const court = manque(cas({ principal: 150 }), '2027-01-10')!;
    expect([court.amount, court.recurs, court.cover]).toEqual([euros(-1150), 2, { transfers: [retour], remaining: { date: '2027-02-15', amount: euros(-50) } }]);
    const joint = cas({ payeur: 'joint' });
    for (const date of ['2027-01-10', '2027-02-10']) {
      const m = manque(joint, date, 'joint')!;
      expect([m.amount, m.recurs, m.cover!.remaining, m.cover!.transfers.map((x) => [x.fromAccountId, x.amount / 100, x.before])]).toEqual([euros(-1200), 0, undefined, [['livret', 1100, '2027-02-15'], [CC, 100, '2027-02-15']]]);
    }
    const sansFlux = cas({ principal: 150 });
    delete sansFlux.plannedFlows[0]!.action;
    const sans = manque(sansFlux, '2027-01-10')!;
    expect([sans.cover, sans.recurs]).toEqual([undefined, 2]);
  });
  it('8 · un prélèvement de chaque mois : les retours s’additionnent sans se compter deux fois', () => {
    const l = cas({ principal: 1300, livret: 4000 });
    l.plannedFlows[0]!.periodicity = MOIS('2027-02-15');
    // Solde prévu : 0 après février, −1 200 après mars, −2 400 après avril.
    const m = manque(l, '2027-01-10')!;
    expect([m.period.start, m.amount, m.recurs]).toEqual(['2027-03-01', euros(-1200), 0]);
    expect(m.cover).toMatchObject({ transfers: [{ amount: euros(1100), before: '2027-02-15' }, { amount: euros(1100), before: '2027-03-15' }] });
    expect(m.cover!.remaining).toBeUndefined();
  });
  it('8 · « Où j’en suis » nomme le même remède, dans la période choisie', () => {
    const [, fevrier, mars] = bilanPeriods(cas(), '2027-01-10');
    const [c] = readSituation(cas(), fevrier!, '2027-01-10').covers;
    expect(c).toEqual({ accountId: CC, ...manque(cas(), '2027-01-10')!.cover });
    expect(readSituation(cas(), mars!, '2027-01-10').covers[0]!.remaining).toBeUndefined();
  });
  it('1, 8 · sur un compte suivi, un prélèvement encore attendu garde son retour, en retard, à la période suivante', () => {
    const l = saisir(cas(), '2027-02-12', 0, CC, { origin: 'imported' });
    expect(lu(l, '2027-03-02').ramener).toEqual([expect.stringMatching(/^livret>acc-principal \d+ avant 2027-02-15 en retard$/)]);
    expect(manque(l, '2027-03-02')!.cover!.transfers[0]).toMatchObject({ fromAccountId: 'livret', before: '2027-02-15', late: true });
  });
  it('9 · le nombre de points ne compte pas deux fois un retour', () => {
    // Le manque, puis un point par virement ; le reste vient des propositions sur le budget.
    const points = (l: Ledger) => {
      const a = readToAdjust(l, '2027-02-10');
      return a.count - a.proposals.length - a.warnings.length - a.dueDates.length;
    };
    expect(points(cas())).toBe(2);
    expect(points(cas({ payeur: 'joint' }))).toBe(3);
  });
  it('10 · la lecture ne change rien au grand livre', () => {
    const l = cas({ payeur: 'joint' });
    const avant = JSON.stringify(l);
    readToAdjust(l, '2027-02-10');
    readSituation(l, bilanPeriods(l, '2027-02-10')[0]!, '2027-02-10');
    expect(JSON.stringify(l)).toBe(avant);
  });
  it('11 · la ligne de commande rend les mêmes retours, dates limites et manques couverts', async () => {
    const sql = await initSqlJs();
    for (const l of [cas({ principal: 150 }), cas({ payeur: 'joint' })]) {
      const store = await LedgerStore.create({ sqlJs: sql, siteId: 'fabrique' });
      for (const [k, v] of Object.entries(l.settings)) store.setSetting(k as never, v as never);
      for (const key of LEDGER_KEYS) for (const row of l[key] as Array<{ id: string }>) store.upsert(key, row as never);
      const cwd = mkdtempSync(join(tmpdir(), 'tirelire-590-'));
      writeFileSync(join(cwd, 'budget.sqlite'), store.export());
      const relu = store.load();
      store.close();
      for (const date of ['2027-01-10', '2027-02-10', '2027-02-16']) {
        const lire = async (nom: string) => {
          let sortie = '';
          expect(await executer([nom, 'budget.sqlite', '--date', date], { cwd, sortie: (x) => (sortie += x), erreur: () => {} })).toBe(0);
          return JSON.parse(sortie);
        };
        const enJson = (v: unknown) => JSON.parse(JSON.stringify(v));
        const a = readToAdjust(relu, date);
        const d = await lire('a-ajuster');
        expect(d.shortfalls.map((x: any) => [x.accountId ?? x.tirelireId, x.recurs, x.cover])).toEqual(a.shortfalls.map((x) => [x.id, x.recurs, x.cover && enJson(x.cover)]));
        expect(d.transfers.back.map(({ fromAccountName, toAccountName, ...g }: any) => g)).toEqual(enJson(a.transfers.back));
        expect(d.transfers.accounts.flatMap((t: any) => t.remaining.map((r: any) => [t.accountId, r.amount, r.before]))).toEqual(
          a.transfers.accounts.flatMap((t) => t.orders.flatMap((o) => { const r = remainingToTransfer(t, o.tirelireId); return r ? [[t.accountId, r.amount, r.before]] : []; })),
        );
        expect((await lire('situation')).covers.map(({ accountName, ...c }: any) => c)).toEqual(enJson(readSituation(relu, bilanPeriods(relu, date)[0]!, date).covers));
      }
    }
  });
  it('13 · une période à venir demande la même chose, et l’exemple garde ses virements', () => {
    const sans = cas();
    delete sans.plannedFlows[0]!.action;
    const demande = (l: Ledger) => computePlan(l, '2027-02-01', '2027-01-10').transfers;
    expect(demande(cas())).toEqual(demande(sans));
    const e = exampleLedger();
    const plan = computePlan(e, '2026-09-06');
    expect(plan.gaps.some((g) => g.before)).toBe(false);
  });
});
