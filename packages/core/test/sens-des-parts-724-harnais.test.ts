/**
 * Harnais d'audit de #724 — une part fixe d'un ordre permanent vaut son montant dans le sens de
 * l'ordre, quel que soit le signe écrit (D60). Composé parmi les tests du codeur et complété :
 * les chemins de la reprise, la ligne de commande, le plan, le fichier déjà fait et le budget JSON.
 * Données inventées (D17) : l'exemple de l'issue. Points 5 et 6 : la relecture.
 *
 * Niveaux (D83), par le besoin couvert :
 * - 0 · l'irréparable : la reprise écrit la ventilation dans le fichier (points 1 à 3) ; appliquer un
 *   budget JSON écrit le projet (point 4).
 * - 2 · un cas est faux : les lectures qui n'écrivent rien (point 1), et ce qui reste hors de la tâche.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LedgerStore,
  MAIN_ACCOUNT_ID,
  budgetPeriodContaining,
  accountBalance,
  alive,
  applyBulkOccurrence,
  applyPatchToLedger,
  appliquerBudget,
  computeForecast,
  computePlan,
  ecrireBudgetJson,
  emptyLedger,
  importerBudgetJson,
  indexLedger,
  orderPartsOf,
  orderPartsShown,
  readOrderAllocation,
  resolveShares,
  resumeOccurrence,
  runPipeline,
  tirelireRealPosition,
  verifierFichier,
  withPlannedOperations,
  type AllocationLine,
  type Ledger,
  type Operation,
  type Patch,
  type PlannedFlow,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();

const fixe = (tirelireId: string, amount: number): AllocationLine => ({ tirelireId, share: { kind: 'fixed', amount } });
const parts = (signe: 1 | -1): AllocationLine[] => [fixe('taxe', signe * 10_000), fixe('eau', signe * 8_000), { tirelireId: 'entretien', share: { kind: 'variable' } }];
const TIRELIRES = [['taxe', 'Taxe foncière'], ['eau', 'Eau'], ['entretien', 'Entretien']] as const;

function ordre(amount: number, allocation: AllocationLine[], kind: PlannedFlow['kind'] = 'transfer'): PlannedFlow {
  return {
    id: 'f-provisions',
    name: 'Provisions',
    kind,
    amount,
    accountId: MAIN_ACCOUNT_ID,
    ...(kind === 'transfer' ? { counterpartAccountId: 'reserves' } : {}),
    periodicity: { interval: 1, unit: 'month', anchorDate: '2026-09-05' },
    dateWindowDays: 5,
    labelPattern: 'provisions',
    action: { allocation },
  };
}

function budget(flow: PlannedFlow): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push(
    { id: MAIN_ACCOUNT_ID, name: 'Compte principal', kind: 'principal', openingBalance: 100_000, openingDate: '2026-09-01' },
    { id: 'reserves', name: 'Réserves', kind: 'epargne', openingBalance: 0, openingDate: '2026-09-01' },
  );
  for (const [i, [id, name]] of TIRELIRES.entries()) {
    l.tirelires.push({ id, name, placement: [{ accountId: 'reserves', share: { kind: 'variable' } }], openingBalances: [], openingDate: '2026-09-01' });
    l.needs.push({ id: `b-${id}`, tirelireId: id, kind: 'recurring', amount: 5_000 + i * 1_000, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-09-01' }, priority: i + 1 });
  }
  l.plannedFlows.push(flow);
  return l;
}

const operation = (amount: number): Operation => ({
  id: 'op',
  accountId: MAIN_ACCOUNT_ID,
  origin: 'imported',
  date: '2026-09-05',
  label: 'PROVISIONS',
  normalizedLabel: 'provisions',
  amount,
  state: 'untreated',
});

/** Ce que reçoit chaque part de l'opération reprise, et chaque tirelire sur chaque compte. */
function lu(l: Ledger, operationId = 'op') {
  const op = l.operations.find((o) => o.id === operationId)!;
  const subs = l.subOperations.filter((s) => s.operationId === op.id && !s.deletedAt);
  const montants = resolveShares(op.amount, subs);
  const idx = indexLedger(l);
  return {
    parts: subs.map((s) => montants.get(s.id)!),
    tirelires: Object.fromEntries(l.tirelires.map((t) => [t.id, tirelireRealPosition(t, idx, '2026-09-30').filter((p) => p.accountId === 'reserves')])),
  };
}

const surReserves = (taxe: number, eau: number, entretien: number) =>
  Object.fromEntries(Object.entries({ taxe, eau, entretien }).map(([t, amount]) => [t, [{ accountId: 'reserves', amount }]]));

/** Les trois gestes du cœur qui reprennent une occurrence : à l'import, à la main, par la sélection. */
const CHEMINS: Array<[string, (l: Ledger) => Ledger]> = [
  [
    'à l’import',
    (l) => {
      let courant = l;
      const r = runPipeline(l, '2026-09-01', '2026-09-30', (p: Patch) => (courant = applyPatchToLedger(courant, p)));
      expect(r.autoMatched).toBe(1);
      return courant;
    },
  ],
  ['à la main', (l) => applyPatchToLedger(l, resumeOccurrence(l, 'op', 'f-provisions', '2026-09-05'))],
  ['par la sélection', (l) => applyPatchToLedger(l, applyBulkOccurrence(l, ['op'], 'f-provisions'))],
];

describe('[niveau 0] #724 · 1 et 2 — la reprise écrit la ventilation dans le sens de l’ordre', () => {
  for (const [nom, reprendre] of CHEMINS) {
    it(`${nom} : -300 € en -100, -80, -120 ; -250 € en -100, -80, -70 ; quel que soit le signe écrit`, () => {
      // L'import ne reprend de lui-même que le montant de l'ordre ; -250 € se reprend par un geste.
      const cas = [[-30_000, 12_000], [-25_000, 7_000]].slice(0, nom === 'à l’import' ? 1 : 2) as Array<[number, number]>;
      for (const signe of [1, -1] as const) {
        for (const [montant, entretien] of cas) {
          const l = budget(ordre(-30_000, parts(signe)));
          l.operations.push(operation(montant));
          const apres = lu(reprendre(l));
          expect(apres.parts).toEqual([-10_000, -8_000, -entretien]);
          expect(apres.tirelires).toEqual(surReserves(10_000, 8_000, entretien));
        }
      }
    });

    it(`${nom} : un ordre positif aux parts écrites en négatif se lit de même`, () => {
      for (const signe of [1, -1] as const) {
        const l = budget(ordre(30_000, parts(signe)));
        l.operations.push(operation(30_000));
        expect(lu(reprendre(l)).parts).toEqual([10_000, 8_000, 12_000]);
      }
    });
  }

  it('par reprendre-groupe, sur un fichier aux parts écrites à l’envers, qui n’est ni refusé ni réécrit (point 3)', async () => {
    const source = budget(ordre(-30_000, parts(1)));
    source.operations.push(operation(-30_000));
    const s = await LedgerStore.create({ sqlJs: SQL, siteId: 't' });
    for (const cle of ['accounts', 'tirelires', 'needs', 'plannedFlows', 'operations'] as const) for (const r of source[cle]) s.upsert(cle, r);
    const octets = s.export();
    s.close();
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-724-'));
    const fichier = join(dossier, 'budget.sqlite');
    writeFileSync(fichier, octets);
    const jouer = async (args: string[]) => {
      let sortie = '';
      let erreur = '';
      const code = await executer(args, { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
      expect(code, erreur).toBe(0);
      return sortie;
    };
    const ouvrir = async () => (await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(fichier)), verifier: true })).load();

    expect(await verifierFichier(octets, { sqlJs: SQL })).toMatchObject({ ouvre: true });
    await jouer(['verifier-fichier', fichier]);
    expect((await ouvrir()).plannedFlows[0]!.action!.allocation).toEqual(parts(1));

    const args = ['reprendre-groupe', fichier, '--operations', 'op', '--flux', 'f-provisions'];
    const proposition = JSON.parse(await jouer(args));
    await jouer([...args, '--valider', proposition.proposal]);
    const apres = await ouvrir();
    expect(lu(apres).parts).toEqual([-10_000, -8_000, -12_000]);
    expect(lu(apres).tirelires).toEqual(surReserves(10_000, 8_000, 12_000));
    expect(apres.plannedFlows[0]!.action!.allocation).toEqual(parts(1));
  });
});

/** Tout ce que le budget fait lire : soldes des comptes et des tirelires, soldes prévus, plan. */
function lectures(l: Ledger) {
  const idx = indexLedger(l);
  return {
    comptes: alive(l.accounts).map((a) => [a.id, accountBalance(a, l, '2026-09-30')]),
    tirelires: alive(l.tirelires).map((t) => [t.id, tirelireRealPosition(t, idx, '2026-09-30')]),
    prevu: computeForecast(l, budgetPeriodContaining('2026-10-15', 1), '2026-09-02'),
    plan: computePlan(l, '2026-09-02'),
  };
}

describe('[niveau 2] #724 · 1 — ce qui se lit sans rien écrire', () => {
  it('l’opération prévue se ventile dans le sens de l’ordre, des deux côtés du virement', () => {
    for (const signe of [1, -1] as const) {
      const l = withPlannedOperations(budget(ordre(-30_000, parts(signe))), '2026-09-02', '2026-09-30').ledger;
      const op = l.operations.find((o) => o.accountId === MAIN_ACCOUNT_ID)!;
      expect(lu(l, op.id).parts).toEqual([-10_000, -8_000, -12_000]);
      expect(lu(l, op.id).tirelires).toEqual(surReserves(10_000, 8_000, 12_000));
    }
  });

  it('le plan, les écarts signalés et les soldes prévus ne dépendent pas du signe écrit', () => {
    const juste = lectures(budget(ordre(-30_000, parts(-1))));
    expect(juste.plan.transfers[0]!.bankOrder!.parts.map((p) => [p.tirelireId, p.amount])).toEqual([['taxe', 10_000], ['eau', 8_000]]);
    expect(lectures(budget(ordre(-30_000, parts(1))))).toEqual(juste);
  });

  it('la ventilation montrée, la saisie du panneau et l’assistant lisent les mêmes montants', () => {
    const [juste, inverse] = [ordre(-30_000, parts(-1)), ordre(-30_000, parts(1))];
    const noms = { tirelires: budget(juste).tirelires, categories: [] };
    expect(readOrderAllocation(30_000, inverse.action!.allocation, noms)).toEqual(readOrderAllocation(30_000, juste.action!.allocation, noms));
    expect(orderPartsOf(inverse.action!.allocation)).toEqual(orderPartsOf(juste.action!.allocation));
    expect(orderPartsShown(inverse, budget(inverse)).map((p) => p.amount)).toEqual([10_000, 8_000, 12_000]);
  });

  it('hors de la tâche : les parts d’un revenu ou d’une charge fixe gardent le signe écrit', () => {
    const l = budget(ordre(-30_000, parts(1), 'fixedCharge'));
    l.operations.push(operation(-30_000));
    expect(lu(applyPatchToLedger(l, resumeOccurrence(l, 'op', 'f-provisions', '2026-09-05'))).parts).toEqual([10_000, 8_000, -48_000]);
  });
});

describe('[niveau 0] #724 · 4 — à l’entrée d’un budget JSON', () => {
  it('un budget qui ne diffère du projet que par ce signe est accepté, et ne change aucun compte ni aucun solde', async () => {
    const source = budget(ordre(-30_000, parts(-1)));
    source.operations.push(operation(-30_000));
    const s = await LedgerStore.create({ sqlJs: SQL, siteId: 't' });
    for (const cle of ['accounts', 'tirelires', 'needs', 'plannedFlows', 'operations'] as const) for (const r of source[cle]) s.upsert(cle, r);
    const repris = resumeOccurrence(s.load(), 'op', 'f-provisions', '2026-09-05');
    for (const cle of ['operations', 'subOperations'] as const) for (const r of repris[cle]) s.upsert(cle, r);
    const avant = s.load();
    expect(lu(avant).parts).toEqual([-10_000, -8_000, -12_000]);

    const json = ecrireBudgetJson(avant) as { planned_flows: Array<{ action: { allocation: Array<{ share: { kind: string; amount?: number } }> } }> };
    for (const part of json.planned_flows[0]!.action.allocation) if (part.share.kind === 'fixed') part.share.amount = Math.abs(part.share.amount!);
    const r = importerBudgetJson(json, avant);
    if (!r.ok) throw new Error(r.message);
    appliquerBudget(s, r.application);
    const apres = s.load();

    // Le budget est bien entré avec l'autre signe.
    expect(apres.plannedFlows[0]!.action!.allocation!.map((l) => l.share)).toEqual(parts(1).map((l) => l.share));
    expect(apres.accounts).toEqual(avant.accounts);
    expect(apres.operations).toEqual(avant.operations);
    expect(apres.subOperations).toEqual(avant.subOperations);
    expect(lectures(apres)).toEqual(lectures(avant));
  });
});
