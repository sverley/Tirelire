// #930 : deux instances qui répondent « à autre chose » avant de se synchroniser, et ce qui reste à classer. Foyer inventé (D84).
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  answerAdjustment, emptyLedger, euros, indexLedger, lastPeriods, memoryTransportPair, removeOperations, runSync,
  tirelireComponents, unclassifiedOperations, writeAdjustmentReply, writeEcriture, type Ledger, type LedgerStore, type Need, type Operation,
} from '../src/index.js';
import { relie } from './jeu-d-essai.js';

const SQL = await initSqlJs();
const JOUR = '2026-07-10';
let temps = Date.UTC(2026, 6, 10);
const now = () => (temps += 1000);

/** Vacances devrait être sur le livret : 1 400 € dorment sur le compte courant. */
function garnir(s: LedgerStore, part = 0): void {
  for (const a of [
    { id: 'acc-principal', name: 'Courant', kind: 'principal' as const, openingBalance: euros(20000), openingDate: '2025-01-01' },
    { id: 'l', name: 'Livret', kind: 'epargne' as const, openingBalance: euros(5000), openingDate: '2025-01-01' },
  ]) s.upsert('accounts', a);
  for (const id of ['Vac', 'Travaux', 'Auto'])
    s.upsert('tirelires', {
      id, name: id, openingDate: '2026-01-01',
      placement: id !== 'Vac' ? [] : part ? [{ accountId: 'l', share: { kind: 'percent', pct: part } }, { accountId: 'acc-principal', share: { kind: 'variable' } }] : [{ accountId: 'l', share: { kind: 'variable' } }],
      openingBalances: id === 'Vac' ? [{ accountId: 'acc-principal', amount: euros(1400) }] : [],
    });
  s.upsert('needs', { id: 'n', tirelireId: 'Vac', kind: 'goal', monthlyAmount: 0, priority: 20 } as Need);
  s.upsert('operations', { id: 'paie', accountId: 'acc-principal', origin: 'imported', date: '2026-07-08', label: 'Paie', normalizedLabel: 'PAIE', amount: euros(10), state: 'locked' } as Operation);
}
async function direct(de: LedgerStore, a: LedgerStore): Promise<void> {
  const [x, y] = memoryTransportPair();
  await Promise.all([runSync(de, x), runSync(a, y)]);
}
async function appareils(part = 0): Promise<[LedgerStore, LedgerStore]> {
  const a = await relie({ sqlJs: SQL, siteId: 's0', now }), b = await relie({ sqlJs: SQL, siteId: 's1', now });
  garnir(a, part);
  await direct(a, b);
  return [a, b];
}
const repondre = (s: LedgerStore, vers: string | null) => writeAdjustmentReply(s, answerAdjustment(s.load(), JOUR, 'placementAdjustment:Vac', 'elsewhere', undefined, vers));
const saisies = (l: Ledger) => l.operations.filter((o) => o.origin === 'manual' && !o.deletedAt);
const soldes = (l: Ledger) => {
  const idx = indexLedger(l);
  return Object.fromEntries(['Vac', 'Travaux', 'Auto'].map((id) => [id, [...tirelireComponents(idx.tireliresById.get(id)!, idx, JOUR).values()].reduce((s, v) => s + v, 0)]));
};
const attendu = (vers: string | null) => ({ Vac: 0, Travaux: 0, Auto: 0, ...(vers ? { [vers]: euros(1400) } : {}) });

describe('#930', () => {
  it.each([
    ['Travaux', null], [null, 'Travaux'], ['Travaux', 'Auto'], ['Auto', 'Travaux'],
  ])('[niveau 4] deux réponses (%s puis %s) : une seule saisie, la dernière écrite, dans les deux ordres de synchronisation', async (premiere, derniere) => {
    for (const aDAbord of [true, false]) {
      const [a, b] = await appareils();
      repondre(a, premiere);
      repondre(b, derniere);
      await (aDAbord ? direct(a, b) : direct(b, a));
      await direct(a, b);
      for (const l of [a.load(), b.load()]) {
        expect(saisies(l)).toHaveLength(1);
        expect(l.subOperations.filter((x) => !x.deletedAt && x.operationId === saisies(l)[0]!.id).map((x) => x.tirelireId ?? null).sort()).toEqual(['Vac', derniere].sort());
        expect(soldes(l)).toEqual(attendu(derniere));
      }
    }
  });

  /** La question se repose quand le placement change : il retire la réponse. */
  function replacer(s: LedgerStore): void {
    const vac = s.load().tirelires.find((t) => t.id === 'Vac')!;
    s.upsert('tirelires', { ...vac, placement: [{ accountId: 'l', share: { kind: 'variable' } }] });
  }

  it('[niveau 4] un retrait puis une nouvelle réponse dans la même période : la saisie revient, seule, chez les deux', async () => {
    const [a, b] = await appareils(80);
    repondre(a, 'Travaux');
    await direct(a, b);
    writeEcriture(a, removeOperations(a.load(), [saisies(a.load())[0]!.id], false).ecriture!);
    replacer(a);
    repondre(a, null);
    await direct(a, b);
    for (const l of [a.load(), b.load()]) {
      expect(saisies(l).map((o) => o.label)).toEqual(['De « Vac » vers l’argent hors tirelires']);
      expect(soldes(l)).toEqual(attendu(null));
    }
  });

  it('[niveau 4] une seconde réponse, la première vue et gardée, ne la remplace pas', async () => {
    const [a] = await appareils(80);
    repondre(a, 'Travaux');
    replacer(a);
    repondre(a, 'Auto');
    expect(saisies(a.load())).toHaveLength(2);
    expect(soldes(a.load())).toEqual({ Vac: 0, Travaux: euros(1120), Auto: euros(280) });
  });

  it('[niveau 4] une opération importée marquée « déjà à vous », sans tirelire ni catégorie, reste à classer', () => {
    const l = emptyLedger();
    l.operations.push({ id: 'o', accountId: 'acc-principal', origin: 'imported', date: JOUR, label: 'Don', normalizedLabel: 'DON', amount: euros(50), state: 'locked' } as Operation);
    l.subOperations.push({ id: 's', operationId: 'o', share: { kind: 'variable' }, replenishment: 'internal' });
    expect(unclassifiedOperations(indexLedger(l), lastPeriods(l, JOUR, 1), 1).map((x) => x.amount)).toEqual([euros(50)]);
  });
});
