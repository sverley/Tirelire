/** #879 : l'ordre des besoins au détail du Bilan, et les versions nées au même instant sous le même nom. Données inventées (D84). */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { afterAll, describe, expect, it } from 'vitest';
import { exampleLedger, LedgerStore, uuidv7, type Need } from '../src/index.js';
import { newVersion } from '../src/version-besoin.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const dossier = mkdtempSync(join(tmpdir(), 'ordre-879-codeur-'));
afterAll(() => rmSync(dossier, { recursive: true, force: true }));
const at = (i: number) => uuidv7(1_800_000_000_000 + i);

it('[niveau 4] #879 · 3 — au détail du Bilan, un besoin corrigé garde sa place à priorité égale, et la priorité passe avant', async () => {
  const store = await LedgerStore.create({ sqlJs: SQL });
  const { settings, accounts, tirelires } = exampleLedger();
  for (const [k, v] of Object.entries(settings)) if (k !== 'siteId') store.setSetting(k as never, v as never);
  for (const a of accounts) store.upsert('accounts', a);
  const { placement: _p, ...modele } = tirelires[0]!;
  const id = at(0);
  store.upsert('tirelires', { ...modele, placement: [], id, name: 'Foyer', openingDate: '2026-01-01' });
  const besoins = ['Abri', 'Loyer', 'Zoo', 'Urgent'].map((name, i): Need => ({ id: at(i + 1), tirelireId: id, kind: 'recurring', name, amount: 1000, priority: name === 'Urgent' ? 1 : 3 }));
  for (const n of besoins) store.upsert('needs', n);
  for (const n of newVersion(store.load(), besoins[1]!, '2026-07-01', { amount: 2000 })) store.upsert('needs', n);
  writeFileSync(join(dossier, 'lu.sqlite'), store.export());
  let sortie = '';
  expect(await executer(['bilan', 'lu.sqlite', '--date', '2026-09-06'], { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (sortie += t) }), sortie).toBe(0);
  const { periods } = JSON.parse(sortie).tirelires.find((t: { name: string }) => t.name === 'Foyer') as { periods: Array<{ start: string; details: Array<{ kind: string; label: string }> }> };
  const corrigees = periods.filter((p) => p.start >= '2026-07-01');
  expect(corrigees.length).toBeGreaterThan(0);
  for (const p of corrigees) expect(p.details.filter((d) => d.kind === 'dotation').map((d) => d.label), p.start).toEqual(['Urgent', 'Abri', 'Loyer', 'Zoo']);
});

describe('#879 · 3 — au même instant et sous le même nom', () => {
  it.each(['plannedFlows', 'needs'] as const)('[niveau 4] %s : sans date d’abord, puis par ouverture, avant l’identifiant', async (table) => {
    const store = await LedgerStore.create({ sqlJs: SQL });
    const { activeFrom: _d, activeTo: _f, ...modele } = exampleLedger()[table][0]!;
    // Les identifiants vont à rebours des dates.
    const [a, b, c] = [at(9), at(9), at(9)].sort() as [string, string, string];
    for (const [id, activeFrom] of [[a, '2026-10-01'], [b, '2026-07-01'], [c, undefined]] as const) store.upsert(table, { ...modele, id, name: 'Salaire', ...(activeFrom ? { activeFrom } : {}) } as never);
    expect(store.load()[table].map((x) => x.id)).toEqual([c, b, a]);
  });
});
