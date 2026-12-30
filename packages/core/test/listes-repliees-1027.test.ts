/** Le chiffre de chaque bloc du rapport et les groupes de virements à confirmer, au cœur et par la commande (#1027, D110). */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import { exampleLedger, LEDGER_KEYS, LedgerStore, listedOperations, readReport, REPORT_PATTERNS, type Ledger, type ReportBlock, type ReportBlockId } from '../src/index.js';
import { figureOfAmounts, signedTotals } from '../src/chiffre-de-liste.js';
import { transferGroups } from '../src/virements-a-confirmer.js';
import { JOUR, foyer, operation } from './rapport-628-foyer.js';

const lire = (l: Ledger, jour = JOUR) => readReport(l, REPORT_PATTERNS[0]!, jour);
type Lu<I extends ReportBlockId> = Extract<ReportBlock, { block: I; status: 'read' }>;
const bloc = <I extends ReportBlockId>(l: Ledger, id: I, jour = JOUR) => lire(l, jour).blocks.find((b) => b.block === id && b.status === 'read') as Lu<I>;

/** Un foyer à sept virements à confirmer : quatre du principal au livret, deux du livret au principal, un du principal à la réserve. */
export function avecVirements(): Ledger {
  const l = foyer() as Ledger;
  const paire = (n: number, de: string, vers: string, montant: number) =>
    l.operations.push(
      operation(`d${n}`, `2031-05-${10 + (n % 4)}`, -montant, { accountId: de, state: 'untreated', label: 'VIREMENT' }),
      operation(`c${n}`, `2031-05-${11 + (n % 4)}`, montant, { accountId: vers, state: 'untreated', label: 'VIREMENT' }),
    );
  for (let i = 0; i < 4; i++) paire(i, 'acc-principal', 'livret', 4201 + i * 100);
  for (let i = 4; i < 6; i++) paire(i, 'livret', 'acc-principal', 7001 + i * 100);
  paire(6, 'acc-principal', 'reserve', 9901);
  return l;
}

describe('[niveau 4] #1027 · la règle du total (point 3)', () => {
  it('une ligne sans montant se compte à part ; sans aucun montant, le nombre seul ; longue au-delà de cinq', () => {
    expect(figureOfAmounts([100, null, 250, null])).toEqual({ count: 4, lines: 4, long: false, totals: [{ amount: 350 }], withoutAmount: 2 });
    expect(figureOfAmounts([null, null])).toEqual({ count: 2, lines: 2, long: false, totals: [] });
    expect([5, 6].map((n) => figureOfAmounts(Array(n).fill(1)).long)).toEqual([false, true]);
  });
  it('deux sens : deux totaux nommés, jamais leur différence', () => {
    expect(signedTotals([500, -200, -50], 'income', 'expense')).toEqual([{ of: 'income', amount: 500 }, { of: 'expense', amount: 250 }]);
    expect(signedTotals([-200], 'income', 'expense')).toEqual([{ of: 'expense', amount: 200 }]);
  });
});

describe('[niveau 4] #1027 · le chiffre de chaque bloc lu (points 1, 2 et 4)', () => {
  it.each([['le foyer', avecVirements, JOUR], ['l’exemple', () => exampleLedger(), '2026-09-06']] as const)('%s', (_n, faire, jour) => {
    const somme = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
    for (const b of lire(faire(), jour).blocks) {
      if (b.status !== 'read') {
        expect(b.figure).toBeUndefined();
        continue;
      }
      const f = b.figure;
      switch (b.block) {
        case 'incomeSplit':
        case 'durationTotals':
          expect(f).toBeUndefined();
          break;
        case 'standingTransfers':
          expect(f).toMatchObject({ count: b.values.accounts.length, totals: [] });
          break;
        case 'oneOffTransfers': {
          const faire = b.values.transfers.filter((t) => t.status === 'todo');
          expect(f).toMatchObject({ count: faire.length, lines: b.values.transfers.length, totals: faire.length ? [{ amount: somme(faire.map((t) => t.amount)) }] : [] });
          expect(f!.watch ?? 0).toBe(b.values.transfers.length - faire.length);
          break;
        }
        case 'upcomingDueDates':
          expect(f).toMatchObject({ count: b.values.dueDates.length, totals: [{ amount: somme(b.values.dueDates.map((d) => d.amount)) }] });
          break;
        case 'goalProgress':
          expect(f).toMatchObject({ count: b.values.goals.length, totals: [{ amount: somme(b.values.goals.map((g) => g.target ?? 0)) }] });
          break;
        case 'tirelireTransfers': {
          const t = Object.fromEntries(f!.totals.map((x) => [x.of, x.amount]));
          expect([t['setAside'] ?? 0, t['takenBack'] ?? 0]).toEqual([somme(b.values.tirelires.map((x) => x.setAside)), somme(b.values.tirelires.map((x) => x.takenBack))]);
          break;
        }
        case 'regularTransfers':
          expect(f).toMatchObject({ count: b.values.destinations.length, totals: [{ amount: somme(b.values.destinations.map((d) => d.total)) }] });
          break;
        case 'categorySpending': {
          const premieres = b.values.categories.filter((c) => c.level === 1);
          expect(f).toMatchObject({ count: premieres.length, totals: [{ of: 'averagePerPeriod', amount: somme(premieres.map((c) => c.average)) }] });
          break;
        }
        case 'budgetComparison':
          expect(f!.count).toBe(b.values.tirelires.length);
          break;
        case 'transfersToConfirm':
          expect(f!.count).toBe(b.actions);
          break;
        case 'missingFlows':
          expect(f!.count).toBe(b.values.flows.length);
          break;
        case 'adjustments':
          expect(f).toMatchObject({ count: Object.values(b.values).flat().length, totals: [] });
      }
    }
  });
});

describe('[niveau 4] #1027 · les groupes de virements (points 8 à 13)', () => {
  it('par couple de comptes et par sens, du plus nombreux au moins nombreux ; une paire compte une fois', () => {
    const b = bloc(avecVirements(), 'transfersToConfirm');
    const dit = b.values.groups.map((g) => ({ de: 'accountId' in g.from && g.from.accountId, vers: 'accountId' in g.to && g.to.accountId, n: g.count, total: g.total, ops: g.operationIds.length }));
    expect(dit).toEqual([
      { de: 'acc-principal', vers: 'livret', n: 4, total: 4201 + 4301 + 4401 + 4501, ops: 8 },
      { de: 'livret', vers: 'acc-principal', n: 2, total: 7401 + 7501, ops: 4 },
      { de: 'acc-principal', vers: 'reserve', n: 1, total: 9901, ops: 2 },
    ]);
    expect(b.figure).toMatchObject({ count: 7, long: true, totals: [{ amount: dit.reduce((s, g) => s + g.total, 0) }] });
    expect(b.actions).toBe(7);
  });
  it('une opération seule : au compte retenu ou seul proposé, dans son sens ; sinon à « un compte à choisir », qui dit les comptes proposés', () => {
    const l = foyer() as Ledger;
    const option = (accountId: string, retained = false) => ({ accountId, accountName: accountId, direction: 'vers' as const, reasons: [], retained });
    const seule = (id: string, amount: number, options: ReturnType<typeof option>[]) => ({ code: 'transferAccountProposal' as const, message: '', operationId: id, operation: { id, label: id, accountId: 'acc-principal', date: JOUR, amount }, options });
    const groupes = transferGroups(l, [], [
      seule('retenu', -100, [option('livret', true), option('reserve')]),
      seule('seul', 200, [option('livret')]),
      seule('doute', -300, [option('livret'), option('reserve')]),
      seule('doute-2', -50, [option('reserve'), option('proche')]),
      seule('doute-credit', 400, [option('livret'), option('reserve')]),
    ]);
    const cote = (c: (typeof groupes)[number]['from']) => ('accountId' in c ? c.accountId : c.toChoose.map((x) => x.accountId));
    expect(groupes.map((g) => [cote(g.from), cote(g.to), g.accounts, g.total])).toEqual([
      ['acc-principal', ['livret', 'reserve', 'proche'], ['doute', 'doute-2'], 350],
      ['acc-principal', 'livret', ['retenu'], 100],
      ['livret', 'acc-principal', ['seul'], 200],
      [['livret', 'reserve'], 'acc-principal', ['doute-credit'], 400],
    ]);
  });
  it('avec un périmètre, les groupes ne réunissent que les propositions que le bloc retient', () => {
    const l = avecVirements();
    const r = readReport(l, { ...REPORT_PATTERNS[0]!, scope: { accounts: ['reserve'] } }, JOUR);
    const b = r.blocks.find((x) => x.block === 'transfersToConfirm') as Lu<'transfersToConfirm'>;
    expect(b.values.groups.map((g) => g.pairs)).toEqual([b.values.pairs.map(({ debitId, creditId }) => ({ debitId, creditId }))]);
    expect(b.values.groups[0]!.count).toBe(1);
  });
  it('la liste d’Opérations restreinte à un groupe montre ses opérations, quel que soit leur état', () => {
    const l = avecVirements();
    const g = bloc(l, 'transfersToConfirm').values.groups[0]!;
    l.operations.find((o) => o.id === g.operationIds[0])!.state = 'locked';
    expect(listedOperations(l, { filter: 'all', today: JOUR, only: new Set(g.operationIds) }).map((o) => o.id).sort()).toEqual([...g.operationIds].sort());
  });
  it('la commande `rapport` rend les mêmes chiffres et les mêmes groupes', async () => {
    const dossier = await mkdtemp(join(tmpdir(), 'rapport-1027-'));
    try {
      const l = avecVirements();
      const store = await LedgerStore.create({ sqlJs: await initSqlJs(), siteId: 'essai' });
      for (const [k, v] of Object.entries(l.settings)) store.setSetting(k as never, v as never);
      for (const key of LEDGER_KEYS) for (const row of l[key] as never[]) store.upsert(key, row);
      const lu = lire(store.load());
      await writeFile(join(dossier, 'projet.sqlite'), store.export());
      const sortie: string[] = [];
      expect(await executer(['rapport', 'projet.sqlite', '--date', JOUR], { cwd: dossier, sortie: (t) => void sortie.push(t), erreur: () => {} })).toBe(0);
      const rendu = JSON.parse(sortie.join('\n')) as { blocks: ReportBlock[] };
      // La commande ajoute les noms des identifiants qu'elle rend.
      for (const b of lu.blocks) expect(rendu.blocks.find((x) => x.block === b.block), b.block).toMatchObject(JSON.parse(JSON.stringify(b)));
      expect(rendu.blocks.filter((b) => b.figure).length).toBeGreaterThan(8);
    } finally {
      await rm(dossier, { recursive: true, force: true });
    }
  });
});
