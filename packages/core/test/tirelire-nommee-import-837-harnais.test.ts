// Harnais d'audit de #837, hors registre : la tirelire d'un ordre, le compte d'un relevé par son nom,
// et les deux par la ligne de commande (I12). Tests du codeur retenus et complétés ; données inventées (D84).
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import { emptyLedger, flowFromOperations, LedgerStore, orderAllocation, relireReleve, type Account, type ImportProfile, type Ledger } from '../src/index.js';

const sqlJs = await initSqlJs();
const compte = (id: string, name: string, extra: Partial<Account> = {}) => ({ id, name, kind: 'epargne', ...extra }) as Account;

function proposer(accounts: Account[], valeur: string, accountMap: Record<string, string> = {}) {
  const ledger: Ledger = { ...emptyLedger(), accounts };
  const profile = { columns: { date: 'Date', label: 'Libellé', amount: 'Montant', account: 'Nom du compte' }, headerRow: 0, dateFormat: 'DMY', accountMap } as unknown as ImportProfile;
  const r = relireReleve(ledger, [['Date', 'Libellé', 'Montant', 'Nom du compte'], ['01/09/2026', 'X', '-1,00', valeur]], profile);
  return { compte: r.profile.accountMap[valeur], memoriser: r.remember[valeur] };
}

describe('#837 · le compte du relevé', () => {
  it('[niveau 2] le seul compte de ce nom, sans majuscules ni accents, sans case cochée (points 4 et 7)', () => {
    expect(proposer([compte('a', 'Compte épargne')], 'COMPTE EPARGNE')).toEqual({ compte: 'a', memoriser: false });
    expect(proposer([compte('a', 'Compte epargne')], 'Compte Épargne')).toEqual({ compte: 'a', memoriser: false });
  });
  it('[niveau 0] deux comptes de ce nom, clos compris, ou aucun : aucun d’eux, le compte se propose à créer (point 5, #1096)', () => {
    expect(proposer([compte('a', 'Joint'), compte('b', 'joint')], 'Joint').compte).toBe('create');
    expect(proposer([compte('a', 'Joint', { activeTo: '2025-01-31' }), compte('b', 'Joint')], 'Joint').compte).toBe('create');
    expect(proposer([compte('a', 'Joint')], 'Autre')).toEqual({ compte: 'create', memoriser: true });
    // Un compte retiré ne compte pas.
    expect(proposer([compte('a', 'Joint', { deletedAt: '2025-01-31' }), compte('b', 'Joint')], 'Joint').compte).toBe('b');
  });
  it('[niveau 0] un numéro reconnu, IBAN entier ou fin, l’emporte sur un nom ; un choix mémorisé au profil prime sur les deux (points 5 et 6)', () => {
    const iban = 'FR7600000000000000012345678';
    const deux = [compte('a', iban), compte('b', 'B', { accountNumber: '12345678' })];
    expect(proposer(deux, iban).compte).toBe('b');
    expect(proposer([compte('a', 'Joint'), compte('b', 'B')], 'Joint', { Joint: 'b' }).compte).toBe('b');
    expect(proposer(deux, iban, { [iban]: '' }).compte).toBe('');
  });
});

describe('#837 · la tirelire d’un ordre', () => {
  it('[niveau 2] sans parts, elle se lit, nommée ou par la catégorie ; sans tirelire, rien ; des parts restent telles (points 1 et 3)', () => {
    const ordre = { kind: 'transfer', amount: -5000 } as const;
    const v = [{ tirelireId: 'v', share: { kind: 'variable' } }];
    expect(orderAllocation({ ...ordre, action: { tirelireId: 'v' } }, [])).toEqual(v);
    expect(orderAllocation({ ...ordre, action: { categoryId: 'c' } }, [{ id: 'c', name: 'C', tirelireId: 'v' } as never])).toEqual([{ categoryId: 'c', ...v[0] }]);
    expect(orderAllocation({ ...ordre, action: { categoryId: 'c' } }, [])).toBeUndefined();
    expect(orderAllocation(ordre, [])).toBeUndefined();
    const parts = [{ tirelireId: 'v', share: { kind: 'fixed' as const, amount: -100 } }];
    expect(orderAllocation({ ...ordre, action: { allocation: parts } }, [])).toBe(parts);
  });

  it('[niveau 2] le panneau d’un flux, depuis un virement ventilé sur la tirelire, la nomme (point 1)', async () => {
    const store = await LedgerStore.create({ sqlJs, siteId: 'a' });
    store.upsert('accounts', compte('l', 'Livret'));
    store.upsert('tirelires', { id: 'v', name: 'Voyage', openingBalances: [], openingDate: '2026-01-01', carryOver: { mode: 'capped' }, placement: [{ accountId: 'l', share: { kind: 'variable' } }] } as never);
    const principal = store.load().accounts.find((a) => a.kind === 'principal')!.id;
    store.upsert('operations', { id: 'o', accountId: principal, origin: 'imported', date: '2026-09-01', label: 'VIREMENT LIVRET', normalizedLabel: 'VIREMENT LIVRET', amount: -5000, state: 'untreated', transferAccountId: 'l' } as never);
    store.upsert('subOperations', { id: 's', operationId: 'o', tirelireId: 'v', share: { kind: 'variable' } } as never);
    const ledger = store.load();
    const flux = flowFromOperations(ledger, ['o'], '2026-09-10', 'apercu')!.flow;
    expect(flux.kind).toBe('transfer');
    expect(orderAllocation(flux, ledger.categories)).toMatchObject([{ tirelireId: 'v' }]);
  });
});

describe('[niveau 1] I12 · #837 · la ligne de commande (point 9)', () => {
  async function dossier(comptes: Account[]) {
    const cwd = mkdtempSync(join(tmpdir(), 'audit-837-'));
    const s = await LedgerStore.create({ sqlJs, siteId: 'a' });
    for (const c of comptes) s.upsert('accounts', c);
    s.upsert('tirelires', { id: 'v', name: 'Voyage', openingBalances: [], openingDate: '2026-01-01', carryOver: { mode: 'capped' }, placement: [{ accountId: 'l', share: { kind: 'variable' } }] } as never);
    s.upsert('needs', { id: 'n', tirelireId: 'v', kind: 'dueDate', name: 'Échéance inventée', priority: 1, amount: 60000, periodicity: { interval: 12, unit: 'month', anchorDate: '2027-06-10' } } as never);
    s.upsert('plannedFlows', {
      id: 'ordre', name: 'Ordre inventé', kind: 'transfer', accountId: 'acc-principal', counterpartAccountId: 'l', amount: -5000,
      periodicity: { anchorDate: '2026-09-01', interval: 1, unit: 'month' }, dateWindowDays: 4, labelPattern: 'ORDRE', action: { tirelireId: 'v' },
    } as never);
    const fichier = join(cwd, 'budget.sqlite');
    writeFileSync(fichier, s.export());
    const releve = join(cwd, 'releve.csv');
    writeFileSync(releve, 'Date;Libellé;Montant;Nom du compte\n01/09/2026;A;-1,00;COMPTE COURANT\n02/09/2026;B;-2,00;COMPTE COURANT\n');
    const jouer = async (...args: string[]) => {
      let texte = '';
      const code = await executer(args, { cwd, sortie: (t) => (texte += t), erreur: (t) => (texte += t) });
      return { code, texte, json: () => JSON.parse(texte) as Record<string, any> };
    };
    return { fichier, releve, jouer };
  }
  const base = [compte('acc-principal', 'Compte courant', { kind: 'principal' }), compte('l', 'Livret')];

  it('propose le même compte que l’écran, sans le mémoriser ; deux de ce nom : aucun d’eux, à créer (#1096)', async () => {
    const { fichier, releve, jouer } = await dossier(base);
    const r = await jouer('importer', fichier, '--releve', releve);
    expect(r.code, r.texte).toBe(0);
    expect(r.json().accounts).toMatchObject([{ value: 'COMPTE COURANT', accountId: 'acc-principal', remember: false }]);
    const deux = await dossier([...base, compte('q', 'compte courant')]);
    const q = await deux.jouer('importer', deux.fichier, '--releve', deux.releve);
    expect(q.code, q.texte).toBe(0);
    expect(q.json().accounts).toMatchObject([{ value: 'COMPTE COURANT', main: true, accountId: 'acc-principal' }]);
  });

  it('lit et corrige l’ordre avec sa tirelire, comme le Plan (points 1 et 2)', async () => {
    const { fichier, jouer } = await dossier(base);
    const plan = await jouer('plan', fichier, '--date', '2026-09-10');
    expect(plan.code, plan.texte).toBe(0);
    const carte = (plan.json().cards as any[]).find((c) => c.recordedOrders.length);
    expect(carte.recordedOrders[0].allocation.lines).toMatchObject([{ tirelireId: 'v', amount: 5000 }]);
    const m = await jouer('modifier-ordre', fichier, '--date', '2026-09-10', '--compte', 'l', '--montant', '6000');
    expect(m.code, m.texte).toBe(0);
    expect(JSON.stringify(m.json())).toContain('"tirelireId":"v"');
  });
});
