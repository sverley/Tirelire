/**
 * #798 : `ventiler --parts`, `panneau-tirelire --placement` et `--solde-initial` gardent la ligne supprimée que
 * l'objet modifié porte déjà, comme l'écran ; toute autre, et une ligne inconnue, se refusent.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { LEDGER_KEYS, LedgerStore, exampleLedger } from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const DATE = '2026-09-06';

/** Le jeu d'exemple, une opération divisée sur deux niveaux et deux tirelires, dont des lignes sont ensuite supprimées. */
async function appel() {
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-798-'));
  const chemin = join(dossier, 'budget.sqlite');
  const s = await LedgerStore.create({ sqlJs: SQL });
  const l = exampleLedger();
  for (const k of LEDGER_KEYS) for (const r of l[k]) s.upsert(k, r as never);
  for (const id of ['cat-portee', 'cat-dessous', 'cat-autre']) s.upsert('categories', { id, name: id, nature: 'expense' });
  const tirelire = l.tirelires[0]!;
  const compte = l.accounts.find((a) => a.id === 'acc-livret')!;
  for (const id of ['acc-place', 'acc-solde', 'acc-autre']) s.upsert('accounts', { ...compte, id, name: id });
  for (const id of ['tir-portee', 'tir-autre']) s.upsert('tirelires', { ...tirelire, id, name: id });
  s.upsert('tirelires', { ...tirelire, id: 'tir-798', name: 'Essai', placement: [{ accountId: 'acc-place', share: { kind: 'variable' } }], openingBalances: [{ accountId: 'acc-solde', amount: 1000 }], openingDate: '2026-01-01' });
  s.upsert('operations', { id: 'op-798', accountId: 'acc-principal', date: '2026-09-02', amount: -5000, label: 'ESSAI', normalizedLabel: 'ESSAI', origin: 'imported', state: 'untreated' });
  s.upsert('subOperations', { id: 'sub-798', operationId: 'op-798', share: { kind: 'variable' }, categoryId: 'cat-portee', tirelireId: 'tir-portee' });
  s.upsert('subOperations', { id: 'sub-dessous', operationId: 'op-798', parentId: 'sub-798', share: { kind: 'variable' }, categoryId: 'cat-dessous' });
  for (const id of ['cat-portee', 'cat-dessous', 'cat-autre']) s.remove('categories', id);
  for (const id of ['tir-portee', 'tir-autre']) s.remove('tirelires', id);
  for (const id of ['acc-place', 'acc-solde', 'acc-autre']) s.remove('accounts', id);
  writeFileSync(chemin, s.export());
  s.close();
  const avant = readFileSync(chemin);
  const jouer = async (commande: string, args: string[]) => {
    let sortie = '';
    let erreur = '';
    const code = await executer([commande, chemin, '--date', DATE, ...args], { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
    expect(readFileSync(chemin).equals(avant)).toBe(true);
    return { code, sortie, erreur };
  };
  return {
    propose: async (commande: string, args: string[], ...dits: string[]) => {
      const { code, sortie, erreur } = await jouer(commande, args);
      expect(code, erreur).toBe(0);
      for (const d of dits) expect(JSON.stringify(JSON.parse(sortie)['changes'])).toContain(d);
    },
    refuse: async (commande: string, args: string[], ...dits: string[]) => {
      const { code, sortie, erreur } = await jouer(commande, args);
      expect([code, sortie]).toEqual([1, '']);
      for (const d of [...dits, 'Rien n’a été écrit.']) expect(erreur).toContain(d);
    },
  };
}

describe('[niveau 4] #798 · une ligne supprimée déjà portée, ventilation et panneau d’une tirelire', () => {
  it('ventiler --parts garde la catégorie et la tirelire supprimées du niveau ouvert, et refuse les autres', async () => {
    const { propose, refuse } = await appel();
    const parts = (p: object, ...niveau: string[]) => ['--operation', 'op-798', ...niveau, '--parts', JSON.stringify([{ kind: 'fixed', amount: -1000 }, { kind: 'variable', ...p }])];
    const dessous = ['--niveau', 'sub-798'];
    // La part gardée ne change pas : ce qui s'écrit est la part ajoutée. Sans son identifiant, elle se réécrit et se lit.
    await propose('ventiler', parts({ id: 'sub-798', categoryId: 'cat-portee', tirelireId: 'tir-portee' }), '-1000');
    await propose('ventiler', parts({ categoryId: 'cat-portee', tirelireId: 'tir-portee' }), 'cat-portee', 'tir-portee');
    await propose('ventiler', parts({ id: 'sub-dessous', categoryId: 'cat-dessous' }, ...dessous), '-1000');
    await refuse('ventiler', parts({ categoryId: 'cat-autre' }), '--parts', '« categoryId »', 'cat-autre');
    await refuse('ventiler', parts({ tirelireId: 'tir-autre' }), '--parts', '« tirelireId »', 'tir-autre');
    await refuse('ventiler', parts({ categoryId: 'Inconnue' }), '--parts', 'Inconnue');
    // Ce que porte un autre niveau n'est pas porté par le niveau ouvert.
    await refuse('ventiler', parts({ categoryId: 'cat-dessous' }), '--parts', 'cat-dessous');
    await refuse('ventiler', parts({ categoryId: 'cat-portee' }, ...dessous), '--parts', 'cat-portee');
  });

  it('panneau-tirelire --placement garde le compte supprimé du placement, et refuse les autres', async () => {
    const { propose, refuse } = await appel();
    const placement = (accountId: string) => ['--tirelire', 'tir-798', '--placement', JSON.stringify([{ accountId, kind: 'fixed', amount: 700 }, { accountId: 'acc-livret', kind: 'variable' }])];
    await propose('panneau-tirelire', placement('acc-place'), 'acc-place', '700');
    for (const id of ['acc-solde', 'acc-autre', 'Inconnue']) await refuse('panneau-tirelire', placement(id), '--placement', '« accountId »', id);
  });

  it('panneau-tirelire --solde-initial garde le compte supprimé du solde initial, et refuse les autres', async () => {
    const { propose, refuse } = await appel();
    const solde = (accountId: string) => ['--tirelire', 'tir-798', '--solde-initial', JSON.stringify([{ accountId, amount: 2345 }])];
    await propose('panneau-tirelire', solde('acc-solde'), 'acc-solde', '2345');
    for (const id of ['acc-place', 'acc-autre', 'Inconnue']) await refuse('panneau-tirelire', solde(id), '--solde-initial', '« accountId »', id);
  });
});
