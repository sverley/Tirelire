/**
 * #28 · Le premier virement d'un ordre nouveau : à la période en cours, ou à la suivante quand le relevé
 * montre que celui de la période n'a pas eu lieu. Exemple sans son ordre vers le Livret A, lu le
 * 20 septembre 2026 (période du 28 août au 27 septembre).
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LedgerStore,
  computePlan,
  euros,
  exampleLedger,
  matchTirelireTransfers,
  missingFlows,
  normalizeLabel,
  orderPostponement,
  proposeMatches,
  proposedOrder,
  recordOrderPanel,
  recordProposedOrder,
  type Ledger,
  type Operation,
  type PlannedFlow,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const LU = '2026-09-20';
const COURANTE = '2026-08-28';
const SUIVANTE = '2026-09-28';

function op(id: string, date: string, amount: number, label = 'CARTE BOULANGERIE', plus: Partial<Operation> = {}): Operation {
  return { id, accountId: 'acc-principal', origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated', ...plus };
}

function sans(...ops: Operation[]): Ledger {
  const l = exampleLedger();
  return { ...l, plannedFlows: l.plannedFlows.filter((f) => f.id !== 'flow-vir-livret'), operations: [...l.operations, ...ops] };
}
const RELEVE = op('o-19', '2026-09-19', -euros(12));

const lire = (l: Ledger, asOf = LU) => {
  const plan = computePlan(l, asOf, LU);
  return { plan, t: plan.transfers.find((x) => x.accountId === 'acc-livret')! };
};
const enregistrer = (l: Ledger, asOf = LU): PlannedFlow => {
  const { plan, t } = lire(l, asOf);
  return recordProposedOrder(l, plan, t, 'nouveau')!;
};
const ancrage = (l: Ledger, asOf = LU) => enregistrer(l, asOf).periodicity.anchorDate;
const avecOrdre = (l: Ledger, f: PlannedFlow): Ledger => ({ ...l, plannedFlows: [...l.plannedFlows, f] });

describe('[niveau 4] #28 · le premier virement d’un ordre nouveau', () => {
  it('points 1 et 2 : le relevé montre qu’il n’a pas eu lieu, l’ordre commence à la période suivante, rien n’est attendu non reçu', () => {
    const l = sans(RELEVE);
    const avant = lire(l);
    const ordre = enregistrer(l);
    expect(ordre.periodicity.anchorDate).toBe(SUIVANTE);
    expect(ordre.amount).toBe(-euros(660));
    const apres = lire(avecOrdre(l, ordre));
    expect(apres.t.bankOrder?.flowId).toBe('nouveau');
    expect(apres.t.occurrences).toEqual([]);
    expect(missingFlows(avecOrdre(l, ordre), '2026-07-28', LU).filter((m) => m.flowId === 'nouveau')).toEqual([]);
    expect(apres.plan.transfers.find((x) => x.accountId === 'acc-livret')!.net).toBe(avant.t.net);
  });

  it('point 3 : le virement du 28 septembre rapproche l’occurrence, sans geste', () => {
    const l = avecOrdre(sans(RELEVE), enregistrer(sans(RELEVE)));
    const virement = op('o-28', SUIVANTE, -euros(660), 'VIR TIRELIRE LIVRET A');
    const lu = { ...l, operations: [...l.operations, virement] };
    const reconnus = matchTirelireTransfers(lu).operations;
    const suite = { ...lu, operations: lu.operations.map((o) => reconnus.find((r) => r.id === o.id) ?? o) };
    expect(proposeMatches(suite, SUIVANTE, SUIVANTE).filter((m) => m.flowId === 'nouveau')).toMatchObject([{ operationId: 'o-28', expectedDate: SUIVANTE, auto: true }]);
  });

  it('point 4 : ce que le relevé ne montre pas ne change rien', () => {
    expect(ancrage(sans())).toBe(COURANTE);
    expect(ancrage(sans(op('o', '2026-09-01', -euros(12))))).toBe(COURANTE);
  });

  it('point 5 : un débit qui peut être ce virement garde l’ordre à la période en cours', () => {
    expect(ancrage(sans(RELEVE, op('a', COURANTE, -euros(660), 'VIR SEPA 0042')))).toBe(COURANTE);
    expect(ancrage(sans(RELEVE, op('b', '2026-09-15', -euros(660), 'VIR TIRELIRE LIVRET A')))).toBe(COURANTE);
    expect(ancrage(sans(RELEVE, op('c', '2026-09-15', -euros(5), 'VIR TIRELIRE LIVRET A')))).toBe(COURANTE);
    expect(ancrage(sans(RELEVE, op('d', COURANTE, -euros(660), 'VIR SEPA 0042', { plannedFlowId: 'flow-tf', plannedDate: COURANTE })))).toBe(SUIVANTE);
    expect(ancrage(sans(RELEVE, op('e', COURANTE, -euros(660), 'VIR SEPA 0042', { transferAccountId: 'acc-livret-jeune' })))).toBe(SUIVANTE);
    expect(ancrage(sans(RELEVE, op('f', COURANTE, euros(660), 'VIR SEPA 0042')))).toBe(SUIVANTE);
  });

  it('points 1, 2 et 6 : la carte et le panneau disent la date, au montant qui s’enregistre', () => {
    const l = sans(RELEVE, op('a', COURANTE, -euros(900), 'VIR SEPA 0042'));
    const { plan, t } = lire(l);
    expect(proposedOrder(l, plan, t)?.postponed).toEqual({ missed: COURANTE, start: SUIVANTE });
    expect(orderPostponement(l, plan, t, euros(900))).toBeUndefined();
    expect(recordOrderPanel(l, plan, t, 'n', euros(900), [])!.periodicity.anchorDate).toBe(COURANTE);
  });

  it('point 8 : depuis une autre période, la règle se lit sur la période en cours ; un ordre enregistré garde sa date', () => {
    expect(ancrage(sans(RELEVE), '2026-11-28')).toBe(SUIVANTE);
    expect(ancrage(sans(), '2026-11-28')).toBe(COURANTE);
    const l = exampleLedger();
    const avec = { ...l, operations: [...l.operations, RELEVE] };
    const { plan, t } = lire(avec);
    expect(recordOrderPanel(avec, plan, t, 'n', euros(620), [])!.periodicity.anchorDate).toBe(COURANTE);
    expect(orderPostponement(avec, plan, t, euros(620))).toBeUndefined();
  });

  it('points 6 et 7 : la ligne de commande rend la date et la raison, et la date se corrige', async () => {
    const d = mkdtempSync(join(tmpdir(), 'tirelire-28-'));
    const fichier = join(d, 'budget.sqlite');
    const app = await LedgerStore.create({ sqlJs: SQL });
    const l = sans(RELEVE);
    for (const k of ['accounts', 'tirelires', 'needs', 'categories', 'plannedFlows', 'operations'] as const) for (const x of l[k]) app.upsert(k, x as never);
    writeFileSync(fichier, app.export());
    app.close();
    const jouer = async (...args: string[]) => {
      let sortie = '';
      let erreur = '';
      const code = await executer(args, { cwd: d, sortie: (x) => (sortie += x + '\n'), erreur: (x) => (erreur += x + '\n') });
      expect(code, erreur).toBe(0);
      return JSON.parse(sortie) as Record<string, any>;
    };
    const regler = ['regler', fichier, '--jour', '28', '--coussin', String(l.settings.principalCushion)];
    await jouer(...regler, '--valider', (await jouer(...regler))['proposal']);
    const report = { missed: COURANTE, start: SUIVANTE };
    const carte = (await jouer('plan', fichier, '--date', LU))['cards'].find((c: any) => c.accountId === 'acc-livret');
    expect(carte.proposal.postponed).toEqual(report);
    const args = ['enregistrer-ordre', fichier, '--date', LU, '--compte', 'acc-livret'];
    const p = await jouer(...args);
    expect(p['postponed']).toEqual(report);
    await jouer(...args, '--valider', p['proposal']);
    const nonRecus = async () => (await jouer('alertes', fichier, '--date', LU))['alerts'].filter((a: any) => a.code === 'missingFlow' && a.flowName === 'Virement Livret A');
    expect(JSON.stringify(await nonRecus())).not.toContain(COURANTE);
    const id = (await charger(fichier)).plannedFlows.find((f) => f.name === 'Virement Livret A')!.id;
    const c = ['panneau-flux', fichier, '--date', LU, '--flux', id, '--le', COURANTE];
    await jouer(...c, '--valider', (await jouer(...c))['proposal']);
    const apres = computePlan(await charger(fichier), LU, LU).transfers.find((x) => x.accountId === 'acc-livret')!;
    expect(apres.occurrences).toMatchObject([{ date: COURANTE, status: 'nonRecue' }]);
  });
});

async function charger(fichier: string): Promise<Ledger> {
  const { readFileSync } = await import('node:fs');
  const s = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(fichier)) });
  const l = s.load();
  s.close();
  return l;
}
