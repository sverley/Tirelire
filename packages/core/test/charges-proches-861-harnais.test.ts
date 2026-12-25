/**
 * Harnais d'audit de #861 : garder une charge ne fait pas disparaître une autre charge du même créancier,
 * de montant proche ou égal.
 *
 * Composé par l'auditeur des tests du codeur, retenus et complétés ; données inventées (D84). Niveau 2 :
 * la règle de D95, cas nominal et limites. Le point 6 (tests de #458, #532 et #849, D95) se vérifie en
 * rejouant ces tests et à la relecture.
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
const mois = (de: number, a: number, label: string, amount: number) => Array.from({ length: a - de + 1 }, (_, i) => op(`2026-${String(de + i).padStart(2, '0')}-10`, label, amount));

function ledger(ops: Operation[]): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: CC, name: 'Compte principal', kind: 'principal', openingBalance: euros(3000), openingDate: '2020-01-01' });
  l.operations.push(...ops);
  return l;
}
function garder(l: Ledger, s: DetectedSeries, cochees = true): Ledger {
  const r = recordFlowFromOperations(l, s.flow, cochees ? s.operations.map((o) => o.id) : [])!;
  const parId = new Map(r.patch.operations.map((o) => [o.id, o]));
  return { ...l, plannedFlows: [...l.plannedFlows, r.flow], operations: l.operations.map((o) => parId.get(o.id) ?? o), subOperations: [...l.subOperations, ...r.patch.subOperations] };
}
/** La même série, son flux gardé avec une tolérance de 10 % (D12) : l'autre montant y entre. */
const tolerant = (s: DetectedSeries): DetectedSeries => ({ ...s, flow: { ...s.flow, variable: true, amountTolerance: { pct: 10 } } });
const lues = (l: Ledger) => readDetectedSeries(l, LECTURE);
const montants = (ss: DetectedSeries[]) => ss.map((s) => s.flow.amount).sort((a, b) => a - b);
const de = (l: Ledger, amount: number) => lues(l).series.find((s) => s.flow.amount === euros(amount))!;

describe('#861 — une autre charge de montant proche', () => {
  for (const [premier, second] of [[-50, -46], [-46, -50]] as const) {
    for (const [nom, flux] of [['10 %', tolerant], ['sans tolérance', (x: DetectedSeries) => x]] as const) {
      it(`[niveau 2] garder ${premier} (${nom}) laisse proposée ${second} ; les deux gardées, 96 € et rien ne revient`, () => {
        let l = ledger([...mois(1, 9, L35, -46), ...mois(1, 9, L36, -50)]);
        l = garder(l, flux(de(l, premier)));
        expect(montants(lues(l).series)).toEqual([euros(second)]);
        l = garder(l, flux(de(l, second)));
        expect([...lues(l).series, ...lues(l).stopped]).toEqual([]);
        expect(computePlan(l, LECTURE).totals.fixedCharges).toBe(euros(96));
      });
    }
  }

  it('[niveau 2] deux contrats de 50 €, le même jour', () => {
    let l = ledger([...mois(1, 9, L35, -50), ...mois(1, 9, L36, -50)]);
    expect(lues(l).series).toHaveLength(2);
    l = garder(l, lues(l).series[0]!);
    expect(montants(lues(l).series)).toEqual([euros(-50)]);
    l = garder(l, lues(l).series[0]!);
    expect([...lues(l).series, ...lues(l).stopped]).toEqual([]);
    expect(computePlan(l, LECTURE).totals.fixedCharges).toBe(euros(100));
  });

  it('[niveau 2] sans opération rapprochée, le flux porte la série', () => {
    const l = ledger([...mois(1, 9, L35, -46), ...mois(1, 9, L36, -50)]);
    for (const m of [-46, -50]) expect(lues(garder(l, tolerant(de(l, m)), false)).series).toEqual([]);
  });

  it('[niveau 2] une seule occurrence rapprochée d’une autre opération ne fait pas revenir la série', () => {
    const l = ledger(mois(1, 9, LOYER, -800));
    const garde = garder(l, tolerant(lues(l).series[0]!), false);
    garde.operations.push({ ...op('2026-03-11', 'VIR REGULARISATION', -800), plannedFlowId: garde.plannedFlows[0]!.id, plannedDate: '2026-03-10' });
    expect([...lues(garde).series, ...lues(garde).stopped]).toEqual([]);
  });

  it('[niveau 2] un loyer gardé puis un peu revalorisé ne revient pas', () => {
    const avant = ledger(mois(1, 4, LOYER, -800));
    const garde = garder(avant, readDetectedSeries(avant, '2026-04-30').series[0]!);
    garde.operations.push(...mois(5, 8, LOYER, -820));
    expect([...lues(garde).series, ...lues(garde).stopped]).toEqual([]);
  });
});

describe('#861 — limites et ligne de commande', () => {
  const L37 = L35.replace('ALPHA 35', 'ALPHA 37');

  it('[niveau 2] trois contrats proches ou égaux, gardés dans tous les ordres : aucun caché, aucun ne revient', () => {
    const ordres = [[L35, L36, L37], [L35, L37, L36], [L36, L35, L37], [L36, L37, L35], [L37, L35, L36], [L37, L36, L35]];
    for (const [a, b, c] of [[-46, -48, -50], [-50, -50, -50]] as const) {
      for (const ordre of ordres) {
        let l = ledger([...mois(1, 9, L35, a), ...mois(1, 9, L36, b), ...mois(1, 9, L37, c)]);
        ordre.forEach((label, i) => {
          expect(lues(l).series).toHaveLength(3 - i);
          l = garder(l, tolerant(lues(l).series.find((s) => s.operations[0]!.label === label)!));
        });
        expect([...lues(l).series, ...lues(l).stopped]).toEqual([]);
      }
    }
  });

  it('[niveau 2] l’autre contrat arrêté reste dans les arrêtées, sans revenir en cours', () => {
    const l = ledger([...mois(1, 5, L35, -46), ...mois(1, 9, L36, -50)]);
    const garde = garder(l, tolerant(de(l, -50)));
    expect(lues(garde).series).toEqual([]);
    expect(montants(lues(garde).stopped)).toEqual([euros(-46)]);
  });

  it('[niveau 2] les reprises d’une charge gardée défaites, elle ne revient pas', () => {
    let l = ledger([...mois(1, 9, L35, -46), ...mois(1, 9, L36, -50)]);
    l = garder(l, tolerant(de(l, -50)));
    l = garder(l, tolerant(de(l, -46)));
    for (const f of l.plannedFlows) {
      const defait = { ...l, operations: l.operations.map((o) => { if (o.plannedFlowId !== f.id) return o; const { plannedFlowId: _f, plannedDate: _d, ...libre } = o; return libre; }) };
      expect([...lues(defait).series, ...lues(defait).stopped]).toEqual([]);
    }
  });

  it('[niveau 2] series-reperees, faire-flux et a-ajuster lisent de même, à montant égal', async () => {
    const s = await LedgerStore.create({ sqlJs: await initSqlJs() });
    const l = ledger([...mois(1, 9, L35, -50), ...mois(1, 9, L36, -50)]);
    for (const key of LEDGER_KEYS) for (const row of l[key] as never[]) s.upsert(key, row);
    const cwd = mkdtempSync(join(tmpdir(), 'tirelire-861-'));
    writeFileSync(join(cwd, 'b.sqlite'), s.export());
    s.close();
    const jouer = async (commande: string, ...plus: string[]) => {
      let sortie = '';
      let erreur = '';
      const code = await executer([commande, 'b.sqlite', '--date', LECTURE, ...plus], { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
      expect(code, erreur).toBe(0);
      return JSON.parse(sortie) as Record<string, any>;
    };
    for (const reste of [1, 0]) {
      const args = ['--operations', (await jouer('series-reperees'))['series'][0].operationIds.join(',')];
      await jouer('faire-flux', ...args, '--valider', (await jouer('faire-flux', ...args))['proposal']);
      expect((await jouer('series-reperees'))['series']).toHaveLength(reste);
      expect((await jouer('a-ajuster'))['series']).toHaveLength(reste);
    }
  });
});
