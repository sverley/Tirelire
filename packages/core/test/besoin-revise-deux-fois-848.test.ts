import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import { LedgerStore, alive, exampleLedger, memoryTransportPair, reviseNeed, runSync } from '../src/index.js';
import { newVersion } from '../src/version-besoin.js';
import { relie } from './jeu-d-essai.js';

const SQL = await initSqlJs();
const LE_20 = '2026-01-20';

async function appareils() {
  const a = await relie({ sqlJs: SQL, siteId: 'A' });
  const l = exampleLedger();
  for (const x of l.accounts) a.upsert('accounts', x);
  for (const x of l.tirelires) a.upsert('tirelires', x);
  a.upsert('needs', { id: 'eau', tirelireId: l.tirelires[0]!.id, kind: 'recurring', amount: 6000, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, priority: 1 });
  const b = await relie({ sqlJs: SQL, siteId: 'B' });
  await echange(a, b);
  return [a, b] as const;
}
async function echange(a: LedgerStore, b: LedgerStore) {
  const [ta, tb] = memoryTransportPair();
  return Promise.all([runSync(a, ta), runSync(b, tb)]);
}
const eau = (s: LedgerStore) => s.load().needs.find((n) => n.id === 'eau')!;
const ouvertes = (s: LedgerStore) => alive(s.load().needs).filter((n) => n.activeFrom);
function reviser(s: LedgerStore, amount: number) {
  const { closed, opened } = reviseNeed(s.load(), eau(s), LE_20);
  s.upsert('needs', closed);
  s.upsert('needs', { ...opened, amount });
}

describe('[niveau 4] un besoin révisé sur deux appareils (#848)', () => {
  it('70 et 80 : une seule version, la dernière écrite, et le conflit se montre', async () => {
    const [a, b] = await appareils();
    reviser(a, 7000);
    reviser(b, 8000);
    const [ra, rb] = await echange(a, b);
    for (const s of [a, b]) expect(ouvertes(s).map((n) => n.amount)).toEqual([ouvertes(a)[0]!.amount]);
    expect([...ra.conflicts, ...rb.conflicts].length).toBeGreaterThan(0);
  });

  it('70 des deux côtés : un seul besoin, aucun conflit', async () => {
    const [a, b] = await appareils();
    reviser(a, 7000);
    reviser(b, 7000);
    const [ra, rb] = await echange(a, b);
    expect(ouvertes(a).map((n) => n.amount)).toEqual([7000]);
    expect(ouvertes(b)).toHaveLength(1);
    expect([...ra.conflicts, ...rb.conflicts]).toEqual([]);
  });

  it('« Réviser » d’un côté, une proposition acceptée de l’autre, pour la même période : un seul besoin', async () => {
    const [a, b] = await appareils();
    reviser(a, 7000);
    for (const n of newVersion(b.load(), eau(b), ouvertes(a)[0]!.activeFrom!, { amount: 8000 })) b.upsert('needs', n);
    await echange(a, b);
    expect(ouvertes(a)).toHaveLength(1);
    expect(ouvertes(b)).toHaveLength(1);
  });

  it('réviser de nouveau après avoir supprimé la version ouverte ne reprend pas la ligne supprimée', async () => {
    const [a] = await appareils();
    reviser(a, 7000);
    const premiere = ouvertes(a)[0]!.id;
    a.remove('needs', premiere);
    const { activeTo: _fin, ...rouvert } = eau(a);
    a.upsert('needs', rouvert);
    reviser(a, 7500);
    expect(ouvertes(a).map((n) => n.amount)).toEqual([7500]);
    expect(ouvertes(a)[0]!.id).not.toBe(premiere);
  });
});
