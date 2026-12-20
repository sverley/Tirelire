/**
 * Tests du codeur de #544, tour 2 : ce que les menus de chaque ligne offrent (point 2), rendu par
 * ligne par les mêmes appels que l'écran — les parentes possibles de chaque catégorie, les comptes du
 * menu de chaque flux et du placement de chaque tirelire (D56).
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { LedgerStore, MAIN_ACCOUNT_ID, alive, openAccounts, possibleParents, type Ledger } from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const DATE = '2026-10-15';

async function base(): Promise<{ octets: Uint8Array; ledger: Ledger }> {
  const s = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
  s.upsert('accounts', { id: 'f-courant', name: 'Compte joint', kind: 'courant', openingBalance: 50000, openingDate: '2026-09-01' });
  s.upsert('accounts', { id: 'f-clos', name: 'Vieux livret', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01', activeTo: '2026-06-30' });
  s.upsert('accounts', { id: 'f-clos2', name: 'Ancien compte', kind: 'courant', openingBalance: 0, openingDate: '2026-01-01', activeTo: '2026-06-30' });
  s.upsert('tirelires', { id: 'f-impot', name: 'Impôt local', placement: [{ accountId: 'f-clos', share: { kind: 'variable' } }], openingBalance: 10000, openingDate: '2026-09-01' });
  s.upsert('tirelires', { id: 'f-courses', name: 'Courses', placement: [], openingBalance: 0, openingDate: '2026-09-01' });
  s.upsert('plannedFlows', { id: 'f-vieux', name: 'Virement ancien', kind: 'transfer', amount: -5000, accountId: 'f-clos2', counterpartAccountId: 'f-clos', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-10' }, dateWindowDays: 3 });
  s.upsert('plannedFlows', { id: 'f-salaire', name: 'Paie', kind: 'income', amount: 210000, accountId: MAIN_ACCOUNT_ID, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-09-28' }, dateWindowDays: 5 });
  s.upsert('categories', { id: 'f-maison', name: 'Maison', nature: 'expense' });
  s.upsert('categories', { id: 'f-jardin', name: 'Jardin', nature: 'expense', parentId: 'f-maison' });
  s.upsert('categories', { id: 'f-potager', name: 'Potager', nature: 'expense', parentId: 'f-jardin' });
  s.upsert('categories', { id: 'f-auto', name: 'Auto', nature: 'expense' });
  s.upsert('categories', { id: 'f-paie', name: 'Paie', nature: 'income' });
  const ledger = s.load();
  const octets = s.export();
  s.close();
  return { octets, ledger };
}

async function lire(octets: Uint8Array, c: string, ...plus: string[]) {
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-544m-'));
  writeFileSync(join(dossier, 'budget.sqlite'), octets);
  let sortie = '';
  let erreur = '';
  const code = await executer([c, 'budget.sqlite', '--date', DATE, ...plus], { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
  expect(code, erreur).toBe(0);
  return JSON.parse(sortie) as Record<string, any>;
}

const ids = (l: Array<{ id: string }>) => l.map((x) => x.id);

describe('[niveau 4] #544 · 2. ce que les menus de chaque ligne offrent', () => {
  it('chaque catégorie : ses parentes possibles, ni elle-même ni ses descendantes', async () => {
    const { octets, ledger } = await base();
    const r = await lire(octets, 'categories');
    const lignes = r['natures'].flatMap((n: any) => n.categories.map((c: any) => [c.categoryId, n.nature, c.menus.parents.map((p: any) => p.categoryId)]));
    for (const [id, nature, parents] of lignes) expect(parents, id).toEqual(ids(possibleParents(ledger, nature, id)));
    const maison = lignes.find((l: any) => l[0] === 'f-maison')[2];
    expect(maison).toEqual(['f-auto']);
  });

  it('chaque flux : les comptes ouverts, plus ceux qu’il désigne déjà ; la contrepartie sans son compte', async () => {
    const { octets, ledger } = await base();
    const r = await lire(octets, 'flux-prevus', '--etats', 'active,upcoming,closed');
    const flux = r['groups'].flatMap((g: any) => g.flows);
    const comptes = alive(ledger.accounts);
    for (const f of flux) {
      expect(f.menus.accounts.map((a: any) => a.accountId)).toEqual(ids(openAccounts(comptes, DATE, f.accountId)));
      expect(f.menus.counterpartAccounts.map((a: any) => a.accountId)).toEqual(ids(openAccounts(comptes, DATE, f.counterpartAccountId).filter((a) => a.id !== f.accountId)));
    }
    const vieux = flux.find((f: any) => f.flowId === 'f-vieux');
    expect(vieux.menus.accounts.map((a: any) => a.accountId)).toContain('f-clos2');
    expect(vieux.menus.counterpartAccounts.map((a: any) => a.accountId)).toContain('f-clos');
    expect(vieux.menus.counterpartAccounts.map((a: any) => a.accountId)).not.toContain('f-clos2');
    const paie = flux.find((f: any) => f.flowId === 'f-salaire');
    expect(paie.menus.accounts.map((a: any) => a.accountId)).not.toContain('f-clos');
    // Le formulaire d'ajout garde les seuls comptes ouverts.
    expect(r['proposals'].menus.accounts.map((a: any) => a.accountId)).not.toContain('f-clos');
  });

  it('chaque tirelire : les comptes ouverts, plus ceux de son placement', async () => {
    const { octets } = await base();
    const r = await lire(octets, 'tirelires', '--etats', 'active,upcoming,closed');
    const cartes = [...r['shelves'].flatMap((s: any) => s.tirelires), ...r['orphans']];
    const placement = (id: string) => cartes.find((c: any) => c.tirelireId === id).menus.placementAccounts.map((a: any) => a.accountId);
    expect(placement('f-impot')).toContain('f-clos');
    expect(placement('f-courses')).not.toContain('f-clos');
    expect(r['proposals'].menus.placementAccounts.map((a: any) => a.accountId)).not.toContain('f-clos');
  });
});
