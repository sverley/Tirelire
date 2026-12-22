/**
 * #557, point 9 — une part nouvelle ne prend pas l'identité d'une part gardée : un automatisme qui
 * ventile de nouveau une opération rendue aux règles (D22), après que l'utilisateur a retiré une
 * part à l'éditeur, donne à chaque ligne de son action un identifiant distinct ; la part gardée
 * garde le sien (D23), et la vérification du cœur accepte le fichier. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import { LEDGER_KEYS, LedgerStore, applyAutomations, editDivision, exampleLedger, liveSubOperations, partKey, unlock, type Automation, type Patch } from '../src/index.js';

const SQL = await initSqlJs();

const LIBRAIRIE: Automation = {
  id: 'auto-librairie',
  selection: { labelPattern: 'LIBRAIRIE' },
  action: { state: 'reconcile', allocation: [{ categoryId: 'cat-enfants', share: { kind: 'fixed', amount: -1000 } }, { categoryId: 'cat-alim', share: { kind: 'variable' } }] },
  rank: 'm',
};

function poser(store: LedgerStore, p: Patch): void {
  for (const o of p.operations) store.upsert('operations', o);
  for (const s of p.subOperations) store.upsert('subOperations', s);
  for (const id of p.removedSubOperations ?? []) store.remove('subOperations', id);
}

describe('[niveau 4] #557 · 9. une part nouvelle ne prend pas l\'identité d\'une part gardée', () => {
  it('part fixe retirée à l\'éditeur, opération déverrouillée, automatismes appliqués : deux parts distinctes, la gardée garde son identifiant, fichier accepté', async () => {
    const s = await LedgerStore.create({ sqlJs: SQL, siteId: 'appareil-a' });
    const ex = exampleLedger();
    for (const [k, v] of Object.entries(ex.settings)) s.setSetting(k as never, v as never);
    for (const key of LEDGER_KEYS) for (const row of ex[key] as never[]) s.upsert(key, row);
    s.upsert('operations', { id: 'op_x', accountId: 'acc-principal', origin: 'imported', date: '2026-11-15', label: 'CARTE LIBRAIRIE', normalizedLabel: 'LIBRAIRIE', amount: -2490, state: 'untreated' });
    s.upsert('automations', LIBRAIRIE);
    poser(s, applyAutomations(s.load()));
    const vivantes = () => liveSubOperations(s.load().subOperations).filter((p) => p.operationId === 'op_x');
    const variable = vivantes().find((p) => p.share.kind === 'variable')!;
    expect(variable.id).toBe(partKey('op_x', 1));
    // L'utilisateur retire la part fixe à l'éditeur, en gardant la variable.
    poser(s, editDivision(s.load(), 'op_x', [{ id: variable.id, categoryId: 'cat-alim', share: { kind: 'variable' } }]));
    expect(vivantes().map((p) => p.id)).toEqual([variable.id]);
    // « Déverrouiller », puis les automatismes.
    s.upsert('operations', unlock(s.load().operations.find((o) => o.id === 'op_x')!));
    const p = applyAutomations(s.load());
    const ids = p.subOperations.filter((x) => x.operationId === 'op_x').map((x) => x.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    expect(ids).toContain(variable.id);
    poser(s, p);
    const apres = vivantes();
    expect(apres.map((x) => x.share.kind).sort()).toEqual(['fixed', 'variable']);
    expect(apres.find((x) => x.share.kind === 'fixed')!.categoryId).toBe('cat-enfants');
    const v = await LedgerStore.create({ sqlJs: SQL, bytes: s.export(), verifier: true });
    v.close();
    // Appliquer de nouveau n'écrit plus rien.
    const encore = applyAutomations(s.load());
    expect([encore.subOperations, encore.removedSubOperations]).toEqual([[], []]);
    s.close();
  });
});
