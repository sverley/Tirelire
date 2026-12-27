/**
 * Harnais d'audit de #849 : garder une charge ne fait pas disparaître une autre charge du même créancier.
 *
 * Composé par l'auditeur des tests du codeur, retenus et complétés ; données inventées (D84). Niveau 2 :
 * la règle de D95, cas nominal et limites. Les points 5 (tests de #458 et de #532) et 6 (D95) se
 * vérifient en rejouant ces tests et à la relecture.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS,
  LedgerStore,
  computePlan,
  emptyLedger,
  euros,
  normalizeLabel,
  readDetectedSeries,
  recordFlowFromOperations,
  type DetectedSeries,
  type Ledger,
  type Operation,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const CC = 'acc-principal';
const L35 = 'PRELEVEMENT EUROPEEN 55201 DE: ASSUREUR ALPHA ID: FR99ZZZ1 MOTIF: ASSURANCE DE PRET (CONTRAT N ALPHA 35)';
const L36 = L35.replace('ALPHA 35', 'ALPHA 36');
const LOYER = 'PRLV SEPA LOYER BETA';
const LECTURE = '2026-09-30';
let n = 0;
const op = (date: string, label: string, amount: number): Operation => ({ id: `op${String(++n).padStart(4, '0')}`, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount: euros(amount), state: 'untreated' });
const mois = (de: number, a: number, label: string, amount: number, jour = 10) =>
  Array.from({ length: a - de + 1 }, (_, i) => op(`2026-${String(de + i).padStart(2, '0')}-${jour}`, label, amount));

function ledger(ops: Operation[], dernier = [op('2026-09-25', 'CB BOULANGERIE DU COIN', -4)]): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' });
  l.operations.push(...ops, ...dernier);
  return l;
}

/** Garde la série lue dans le même historique, avec ses reprises (`cochees`) ou sans aucune. */
function garder(l: Ledger, s: DetectedSeries, cochees = true): Ledger {
  const r = recordFlowFromOperations(l, s.flow, cochees ? s.operations.map((o) => o.id) : [])!;
  const parId = new Map(r.patch.operations.map((o) => [o.id, o]));
  return { ...l, plannedFlows: [...l.plannedFlows, r.flow], operations: l.operations.map((o) => parId.get(o.id) ?? o), subOperations: [...l.subOperations, ...r.patch.subOperations] };
}
const lues = (l: Ledger) => readDetectedSeries(l, LECTURE);
const montants = (ss: DetectedSeries[]) => ss.map((s) => s.flow.amount).sort((a, b) => a - b);
const de = (l: Ledger, amount: number) => lues(l).series.find((s) => s.flow.amount === euros(amount))!;

describe('#849 — une autre charge du même créancier', () => {
  const constat = () => ledger([...mois(1, 9, L35, -40), ...mois(1, 9, L36, -50)]);

  for (const cochees of [true, false]) {
    for (const [premier, second] of [[-50, -40], [-40, -50]] as const) {
      it(`[niveau 2] garder ${premier} (${cochees ? 'reprises cochées' : 'sans reprise'}) laisse proposée ${second} ; les deux gardées, 90 € et rien ne revient`, () => {
        const avant = constat();
        let l = garder(avant, de(avant, premier), cochees);
        expect(montants(lues(l).series)).toEqual([euros(second)]);
        l = garder(l, de(l, second), cochees);
        expect([...lues(l).series, ...lues(l).stopped]).toEqual([]);
        expect(computePlan(l, LECTURE).totals.fixedCharges).toBe(euros(90));
      });
    }
  }

  it('[niveau 2] un loyer gardé à 800 € puis payé 820 € ne revient pas, avec ou sans reprise', () => {
    for (const cochees of [true, false]) {
      const avant = ledger(mois(1, 4, LOYER, -800), []);
      const s = readDetectedSeries(avant, '2026-04-30').series[0]!;
      const l = garder(avant, s, cochees);
      l.operations.push(...mois(5, 8, LOYER, -820));
      expect([...lues(l).series, ...lues(l).stopped]).toEqual([]);
    }
  });

  it('[niveau 2] une autre charge arrêtée reste dans les arrêtées ; le tronçon ancien d’une série gardée en sort', () => {
    const l = ledger([...mois(1, 5, L35, -40), ...mois(1, 9, L36, -50)]);
    expect(montants(lues(l).stopped)).toEqual([euros(-40)]);
    const garde = garder(l, de(l, -50));
    expect(montants(lues(garde).stopped)).toEqual([euros(-40)]);
    // Tronçon ancien (janvier à mars), un trou, puis le tronçon vivant gardé.
    const t = ledger([...mois(1, 3, LOYER, -700), ...mois(6, 9, LOYER, -800)]);
    const vivant = lues(t).series[0]!;
    expect(lues(t).stopped).toHaveLength(1);
    expect(lues(garder(t, vivant)).stopped).toEqual([]);
  });
});

describe('#849 — les limites', () => {
  it('[niveau 2] trois contrats du même créancier, montants voisins : chacun reste proposé jusqu’à être gardé', () => {
    const L37 = L35.replace('ALPHA 35', 'ALPHA 37');
    let l = ledger([...mois(1, 9, L35, -40), ...mois(1, 9, L36, -41), ...mois(1, 9, L37, -42)]);
    for (const [garde, reste] of [[-41, [-42, -40]], [-42, [-40]], [-40, []]] as const) {
      l = garder(l, de(l, garde));
      expect(montants(lues(l).series)).toEqual(reste.map(euros).sort((a, b) => a - b));
    }
    expect(computePlan(l, LECTURE).totals.fixedCharges).toBe(euros(123));
  });

  it('[niveau 2] une série à montant variable gardée ne revient pas : reprises toutes, aucune ou en partie, puis montants qui dérivent', () => {
    const factures = [62, 75, 58, 90, 70, 66, 81, 95, 60].map((v, i) => op(`2026-0${i + 1}-10`, 'PRLV SEPA ENERGIE GAMMA', -v));
    const base = ledger(factures, []);
    const s = lues(base).series[0]!;
    for (const ids of [s.operations, [], s.operations.slice(-3), s.operations.filter((_, i) => i % 2)]) {
      const r = recordFlowFromOperations(base, s.flow, ids.map((o) => o.id))!;
      const parId = new Map(r.patch.operations.map((o) => [o.id, o]));
      const l = { ...base, plannedFlows: [r.flow], operations: base.operations.map((o) => parId.get(o.id) ?? o) };
      expect([...lues(l).series, ...lues(l).stopped]).toEqual([]);
      const plus = { ...l, operations: [...l.operations, op('2026-10-10', 'PRLV SEPA ENERGIE GAMMA', -160), op('2026-11-10', 'PRLV SEPA ENERGIE GAMMA', -170), op('2026-12-10', 'PRLV SEPA ENERGIE GAMMA', -165)] };
      const apres = readDetectedSeries(plus, '2026-12-31');
      expect([...apres.series, ...apres.stopped]).toEqual([]);
    }
  });

  it('[niveau 2] le montant du flux corrigé ensuite ne fait pas revenir la série, même quand le nouveau montant est payé', () => {
    const avant = ledger(mois(1, 9, LOYER, -800), []);
    const s = lues(avant).series[0]!;
    for (const cochees of [true, false]) {
      const l = garder(avant, s, cochees);
      l.plannedFlows = l.plannedFlows.map((f) => ({ ...f, amount: euros(-820) }));
      expect([...lues(l).series, ...lues(l).stopped]).toEqual([]);
      l.operations = [...l.operations, ...mois(10, 12, LOYER, -820)];
      const apres = readDetectedSeries(l, '2026-12-31');
      expect([...apres.series, ...apres.stopped]).toEqual([]);
    }
  });
});

// La ligne de commande et le budget JSON, sur un fichier (points 1 et 5).
const SQL = await initSqlJs();

async function fichier(l: Ledger): Promise<Uint8Array> {
  const s = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
  for (const [k, v] of Object.entries(l.settings)) s.setSetting(k as never, v as never);
  for (const key of LEDGER_KEYS) for (const row of l[key] as never[]) s.upsert(key, row);
  const octets = s.export();
  s.close();
  return octets;
}

async function session(l: Ledger) {
  const cwd = mkdtempSync(join(tmpdir(), 'tirelire-849-'));
  writeFileSync(join(cwd, 'b.sqlite'), await fichier(l));
  const jouer = async (commande: string, ...plus: string[]) => {
    let sortie = '';
    let erreur = '';
    const code = await executer([commande, 'b.sqlite', '--date', LECTURE, ...plus], { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
    expect(code, erreur).toBe(0);
    return JSON.parse(sortie) as Record<string, any>;
  };
  const relu = async () => {
    const s = await LedgerStore.create({ sqlJs: SQL, bytes: readFileSync(join(cwd, 'b.sqlite')), verifier: true });
    const lu = s.load();
    s.close();
    return lu;
  };
  return { cwd, jouer, relu };
}
const proposes = (d: Record<string, any>) => (d['series'] as { flow: { amount: number } }[]).map((s) => s.flow.amount);

describe('#849 — par la ligne de commande et par le budget JSON', () => {
  const constat = () => ledger([...mois(1, 9, L35, -40), ...mois(1, 9, L36, -50)]);

  it('[niveau 2] series-reperees puis faire-flux, l’autre reste proposée, a-ajuster de même', async () => {
    for (const [premier, second] of [[-50, -40], [-40, -50]] as const) {
      const { jouer, relu } = await session(constat());
      const garderPar = async (montant: number) => {
        const s = (await jouer('series-reperees'))['series'].find((x: { flow: { amount: number } }) => x.flow.amount === euros(montant));
        const args = ['--operations', s.operationIds.join(',')];
        const montre = await jouer('faire-flux', ...args);
        await jouer('faire-flux', ...args, '--valider', montre['proposal']);
      };
      await garderPar(premier);
      expect(proposes(await jouer('series-reperees'))).toEqual([euros(second)]);
      expect(proposes(await jouer('a-ajuster'))).toEqual([euros(second)]);
      expect((await relu()).operations.filter((o) => o.plannedFlowId)).toHaveLength(9);
      await garderPar(second);
      const fin = await jouer('series-reperees');
      expect([fin['series'], fin['stopped']]).toEqual([[], []]);
      expect(computePlan(await relu(), LECTURE).totals.fixedCharges).toBe(euros(90));
    }
  });

  it('[niveau 2] un flux écrit à la main, au motif large, par le budget JSON : il porte les deux séries, sauf celle qu’il ne reconnaît pas quand il a ses propres opérations', async () => {
    for (const [montant, reste] of [[-50, [-40]], [-90, []], [-45, []]] as const) {
      const { cwd, jouer } = await session(constat());
      const budget = (await jouer('budget'))['budget'] as Record<string, any>;
      budget['planned_flows'] = [{ id: 'flow-main', name: 'Assurance', kind: 'fixedCharge', amount: euros(montant), account_id: CC, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-10' }, date_window_days: 5, label_pattern: 'ASSUREUR' }];
      writeFileSync(join(cwd, 'budget.json'), JSON.stringify(budget));
      const montre = await jouer('appliquer-budget', '--budget', 'budget.json');
      await jouer('appliquer-budget', '--budget', 'budget.json', '--valider', montre['proposal']);
      expect(proposes(await jouer('series-reperees'))).toEqual(reste.map(euros));
    }
  });
});
