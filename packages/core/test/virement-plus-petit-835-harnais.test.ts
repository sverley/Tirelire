/**
 * Harnais d'audit de #835 — un virement plus petit que son ordre reprend son occurrence, sans taire un vrai
 * manque. Composé des tests du codeur, complétés. Les numéros sont ceux du « Fait quand ». Le point 7 (D21)
 * se relit ; le reste du point 5 est tenu par le harnais de #817. Données inventées (D84).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import {
  LEDGER_KEYS, LedgerStore, acceptTransferSplit, applyPatchToLedger, emptyLedger, missingFlows, normalizeLabel,
  readAlerts, runPipeline, transferSplits, type Ledger, type Operation, type PlannedFlow,
} from '../src/index.js';
import { flowAdjustments } from '../src/flux-contredits.js';

/** La date de lecture de l'exemple. */
const DATE = '2026-01-31';
const op = (id: string, date: string, amount: number, label = 'VIR RESERVE'): Operation => ({ id, accountId: 'acc-principal', origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated' });
const ordre: PlannedFlow = {
  id: 'ordre', name: 'Virement vers Réserve', kind: 'transfer', amount: -30000, accountId: 'acc-principal', counterpartAccountId: 'reserve',
  periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-05' }, dateWindowDays: 5, amountTolerance: { pct: 5 }, labelPattern: 'VIR RESERVE',
  action: { allocation: [['velo', -10000], ['cadeau', -12000], ['jardin', -8000]].map(([tirelireId, amount]) => ({ tirelireId: tirelireId as string, share: { kind: 'fixed' as const, amount: amount as number } })) },
};
/** L'exemple de l'issue : un ordre de 300 € le 5, et les virements donnés, puis une dépense qui dit le mois connu. */
function livre(virements: Operation[], flux: PlannedFlow[] = [ordre]): Ledger {
  const tirelires = [['velo', 'Vélo', 10000], ['cadeau', 'Cadeau commun', 12000], ['jardin', 'Jardin', 8000]] as const;
  let l: Ledger = {
    ...emptyLedger(),
    accounts: [
      { id: 'acc-principal', name: 'Compte courant', kind: 'principal', openingBalance: 300000, openingDate: '2026-01-01' },
      { id: 'reserve', name: 'Réserve', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01' },
    ],
    tirelires: tirelires.map(([id, name]) => ({ id, name, placement: [{ accountId: 'reserve', share: { kind: 'variable' as const } }], openingDate: '2026-01-01', openingBalances: [], rollover: [{ mode: 'unlimited' as const }] })),
    needs: tirelires.map(([id, name, amount], i) => ({ id: `b-${id}`, tirelireId: id, name, kind: 'recurring' as const, amount, periodicity: { interval: 1, unit: 'month' as const, anchorDate: '2026-01-01' }, priority: 10 + i })),
    plannedFlows: flux,
    operations: [...virements, op('fin', '2026-01-30', -500, 'CARTE KIOSQUE')],
  };
  runPipeline(l, '2026-01-01', '2026-12-31', (p) => (l = applyPatchToLedger(l, p)));
  return l;
}
const exemple = () => livre([op('jan', '2026-01-05', -27000)]);
const de = (l: Ledger, id = 'jan') => transferSplits(l, DATE).find((s) => s.operationId === id);
const occ = (l: Ledger, id = 'jan') => (de(l, id)?.occurrences ?? []).map((o) => `${o.gesture} ${o.date}`);
function valider(l: Ledger, id = 'jan', declined: string[] = []): Ledger {
  const r = acceptTransferSplit(l, id, DATE, { declined });
  if (!r.ok) throw new Error(r.message);
  return applyPatchToLedger(l, r.patch);
}
const manques = (l: Ledger) => missingFlows(l, '2026-01-01', DATE).map((m) => m.expectedDate);
const corrections = (l: Ledger) => flowAdjustments(l, DATE).map((a) => [a.flowId, a.occurrenceDate, a.proposedAmount]);
const repris = (l: Ledger, id: string) => l.operations.find((o) => o.id === id)!;

describe('[niveau 2] #835 · un virement plus petit que son ordre', () => {
  it('1 à 3. l’exemple : l’occurrence se reprend, aucun « non reçu », l’ordre à 270 € reste proposé', () => {
    const l = exemple();
    expect(occ(l)).toEqual(['resumed 2026-01-05']);
    expect(de(l)!.parts.map((p) => [p.tirelireId, p.amount, p.missing])).toEqual([['velo', 10000, 0], ['cadeau', 12000, 0], ['jardin', 5000, 3000]]);
    expect(de(l)!.oneOff).toBe(false);
    const v = valider(l);
    expect(repris(v, 'jan')).toMatchObject({ state: 'locked', plannedFlowId: 'ordre', plannedDate: '2026-01-05' });
    expect(repris(v, 'jan').oneOff).toBeFalsy();
    expect(manques(v)).toEqual([]);
    expect(corrections(v)).toEqual([['ordre', '2026-01-05', -27000]]);
    expect(readAlerts(v, { today: DATE }).map((a) => a.code)).toContain('flowAdjustment');
    expect(v.plannedFlows).toEqual(l.plannedFlows);
  });

  it('4. écartée, l’occurrence se dit « non reçue »', () => {
    const l = exemple();
    const v = valider(l, 'jan', [de(l)!.occurrences[0]!.key]);
    expect(repris(v, 'jan').plannedFlowId).toBeUndefined();
    expect(manques(v)).toEqual(['2026-01-05']);
  });

  it('4. un virement très petit ne couvre que l’occurrence proposée, et les parts disent ce qui manque', () => {
    const l = livre([op('jan', '2026-01-05', -100)]);
    expect(occ(l)).toEqual(['resumed 2026-01-05']);
    expect(de(l)!.parts.map((p) => p.missing)).toEqual([9900, 12000, 8000]);
    expect(corrections(valider(l))).toEqual([['ordre', '2026-01-05', -100]]);
  });

  it('4. une autre occurrence que rien ne paie reste « non reçue », jamais « N’aura pas lieu »', () => {
    const l = livre([op('fev', '2026-01-05', -10000)], [{ ...ordre, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-05' } }, { ...ordre, id: 'autre', name: 'Autre ordre', amount: -90000, labelPattern: 'AUTRE LIBELLE', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-06' } }]);
    expect(occ(l, 'fev')).toEqual(['resumed 2026-01-05']);
    expect(manques(valider(l, 'fev'))).toEqual(['2026-01-06']);
  });

  it('4. deux virements pour une seule occurrence : un seul la reprend, rien n’est masqué', () => {
    const l = livre([op('a', '2026-01-04', -15000), op('b', '2026-01-06', -10000)]);
    expect([occ(l, 'a'), occ(l, 'b')]).toEqual([['resumed 2026-01-05'], []]);
    const v = valider(valider(l, 'a'), 'b');
    expect([repris(v, 'a').plannedDate, repris(v, 'b').plannedDate]).toEqual(['2026-01-05', undefined]);
    expect(v.operations).toHaveLength(l.operations.length);
    expect(manques(v)).toEqual([]);
  });

  it('5. proposé pour deux occurrences, il ne reprend rien, comme avant', () => {
    const l = livre([op('jan', '2026-01-05', -15000)], [ordre, { ...ordre, id: 'autre', name: 'Autre ordre', amount: -90000 }]);
    expect(occ(l)).toEqual([]);
    expect(manques(valider(l))).toEqual(['2026-01-05', '2026-01-05']);
  });
});

describe('[niveau 1] #835 · 6. la ligne de commande (I12)', () => {
  it('dit la reprise, puis écrit ce que le cœur écrit', async () => {
    const SQL = await initSqlJs();
    const l = exemple();
    const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
    for (const k of LEDGER_KEYS) for (const r of l[k] as never[]) store.upsert(k, r);
    const cwd = mkdtempSync(join(tmpdir(), 'tirelire-835-'));
    writeFileSync(join(cwd, 'budget.sqlite'), store.export());
    store.close();
    const jouer = async (commande: string, ...args: string[]) => {
      let sortie = '';
      let erreur = '';
      const code = await executer([commande, 'budget.sqlite', '--date', DATE, ...args], { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
      expect(code, erreur).toBe(0);
      return JSON.parse(sortie) as Record<string, any>;
    };
    const lue = (await jouer('operation', '--operation', 'jan'))['transferSplit'];
    expect(lue['occurrences']).toMatchObject([{ gesture: 'resumed', date: '2026-01-05' }]);
    const { proposal } = await jouer('repartir-virement', '--operation', 'jan');
    await jouer('repartir-virement', '--operation', 'jan', '--valider', proposal);
    const s = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(join(cwd, 'budget.sqlite'))) });
    const ecrit = s.load();
    s.close();
    expect(repris(ecrit, 'jan')).toMatchObject({ state: 'locked', plannedFlowId: 'ordre', plannedDate: '2026-01-05' });
    expect(repris(ecrit, 'jan').oneOff).toBeFalsy();
    expect(manques(ecrit)).toEqual([]);
    expect(corrections(ecrit)).toEqual([['ordre', '2026-01-05', -27000]]);
  });
});
