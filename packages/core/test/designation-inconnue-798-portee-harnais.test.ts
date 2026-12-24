// Harnais d'audit de #798 : niveau 2, hors registre. Tests du codeur retenus.
/**
 * #798 : une ligne supprimée que l'objet modifié porte déjà se garde, comme à l'écran ; toute
 * autre, et une ligne inconnue, se refusent. Et le refus d'un budget JSON nomme l'argument et dit que rien n'est écrit.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { LEDGER_KEYS, LedgerStore, budgetDefiniEnJson, etatDuProjet, exampleLedger, type Ledger, type PartieBudget } from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const DATE = '2026-09-06';

/** Le jeu d'exemple dans un fichier, puis `changer` ; et l'appel d'une commande sur lui. */
async function fichier(changer: (s: LedgerStore) => void) {
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-798-'));
  const chemin = join(dossier, 'budget.sqlite');
  const s = await LedgerStore.create({ sqlJs: SQL });
  const l = exampleLedger();
  for (const k of LEDGER_KEYS) for (const r of l[k]) s.upsert(k, r as never);
  s.upsert('tirelires', { ...l.tirelires[0]!, id: 'tir-autre', name: 'Autre' });
  s.upsert('categories', { id: 'cat-autre', name: 'Autre', nature: 'expense' });
  s.upsert('categories', { id: 'cat-portee', name: 'Portée', nature: 'expense' });
  changer(s);
  for (const [k, id] of [['tirelires', 'tir-autre'], ['categories', 'cat-autre'], ['categories', 'cat-portee']] as const) s.remove(k, id);
  const ledger = s.load();
  writeFileSync(chemin, s.export());
  s.close();
  const avant = readFileSync(chemin);
  const jouer = async (commande: string, ...args: string[]) => {
    let sortie = '';
    let erreur = '';
    const code = await executer([commande, chemin, ...args], { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
    expect(readFileSync(chemin).equals(avant)).toBe(true);
    return { code, sortie, erreur };
  };
  return { dossier, ledger, jouer };
}
type Appel = Awaited<ReturnType<typeof fichier>>['jouer'];
async function refuse(r: ReturnType<Appel>, ...dits: string[]) {
  const { code, sortie, erreur } = await r;
  expect([code, sortie]).toEqual([1, '']);
  for (const d of [...dits, 'Rien n’a été écrit.']) expect(erreur).toContain(d);
}
async function propose(r: ReturnType<Appel>, ...dits: string[]) {
  const { code, sortie, erreur } = await r;
  expect(code, erreur).toBe(0);
  for (const d of dits) expect(JSON.stringify(JSON.parse(sortie)['changes'])).toContain(d);
}
const part = (p: object) => JSON.stringify([{ kind: 'variable', ...p }]);

describe('[niveau 2] #798 · une ligne supprimée déjà portée', () => {
  it('modifier-ordre garde la tirelire et la catégorie supprimées que l’ordre porte, et refuse les autres', async () => {
    const { jouer } = await fichier((s) => {
      const f = s.load().plannedFlows.find((x) => x.id === 'flow-vir-livret')!;
      s.upsert('plannedFlows', { ...f, action: { ...f.action, allocation: f.action!.allocation!.map((p) => (p.tirelireId === 'env-auto' ? { ...p, categoryId: 'cat-portee' } : p)) } });
      s.remove('tirelires', 'env-auto');
    });
    const ordre = (parts: string) => jouer('modifier-ordre', '--date', DATE, '--compte', 'acc-livret', '--montant', '6000', '--parts', parts);
    await propose(ordre(part({ tirelireId: 'env-auto', categoryId: 'cat-portee' })), 'env-auto', 'cat-portee');
    await refuse(ordre(part({ tirelireId: 'tir-autre' })), '--parts', '« tirelireId »', 'tir-autre');
    await refuse(ordre(part({ categoryId: 'cat-autre' })), '--parts', '« categoryId »', 'cat-autre');
    await refuse(ordre(part({ tirelireId: 'Inconnue' })), '--parts', 'Inconnue');
  });

  it('faire-flux garde la tirelire supprimée que porte l’ordre proposé, et refuse les autres', async () => {
    const { jouer } = await fichier((s) => {
      s.upsert('accounts', { ...s.load().accounts.find((a) => a.id === 'acc-livret')!, id: 'acc-neuf', name: 'Neuf' });
      s.upsert('operations', { id: 'op-798', accountId: 'acc-principal', date: '2026-09-02', amount: -5000, label: 'VIR NEUF', normalizedLabel: 'VIR NEUF', origin: 'imported', state: 'untreated', transferAccountId: 'acc-neuf' });
      s.upsert('subOperations', { id: 'sub-798', operationId: 'op-798', share: { kind: 'variable' }, tirelireId: 'env-auto' });
      s.remove('tirelires', 'env-auto');
    });
    const flux = (...args: string[]) => jouer('faire-flux', '--date', DATE, '--operations', 'op-798', '--rythme', '1:month', ...args);
    await propose(flux(), 'env-auto', '"transfer"');
    await propose(flux('--parts', part({ tirelireId: 'env-auto' })), 'env-auto', '"transfer"');
    await refuse(flux('--parts', part({ tirelireId: 'tir-autre' })), '--parts', 'tir-autre');
    await refuse(flux('--parts', part({ tirelireId: 'Inconnue' })), '--parts', 'Inconnue');
  });

  it('modifier-patron-rapport garde la catégorie supprimée du périmètre, et refuse les autres ; creer-patron-rapport n’en porte aucune', async () => {
    const { jouer, ledger } = await fichier((s) => s.upsert('reportTemplates', { id: 'patron-798', name: 'Essai', follows: 'general', scope: { categories: ['cat-portee'] } }));
    const vivante = ledger.categories.find((c) => !c.deletedAt)!.id;
    const patron = (...args: string[]) => jouer('modifier-patron-rapport', '--patron', 'patron-798', ...args);
    await propose(patron('--categories', `cat-portee,${vivante}`), 'cat-portee', vivante);
    await refuse(patron('--categories', 'cat-portee,cat-autre'), '--categories', 'cat-autre');
    await refuse(patron('--categories', 'cat-portee,Inconnue'), '--categories', 'Inconnue');
    await refuse(patron('--tirelires', 'cat-portee'), '--tirelires', 'cat-portee');
    await refuse(jouer('creer-patron-rapport', '--suit', 'general', '--categories', 'cat-portee'), '--categories', 'cat-portee');
  });
});

describe('[niveau 2] #798 · une ligne supprimée déjà portée, ventilation et panneau d’une tirelire', () => {
  /** Une opération divisée sur deux niveaux et une tirelire, dont des lignes sont ensuite supprimées. */
  const appel = () =>
    fichier((s) => {
      const l = s.load();
      const compte = l.accounts.find((a) => a.id === 'acc-livret')!;
      s.upsert('categories', { id: 'cat-dessous', name: 'Dessous', nature: 'expense' });
      for (const id of ['acc-place', 'acc-solde', 'acc-autre']) s.upsert('accounts', { ...compte, id, name: id });
      s.upsert('tirelires', { ...l.tirelires[0]!, id: 'tir-portee', name: 'Portée' });
      s.upsert('tirelires', { ...l.tirelires[0]!, id: 'tir-798', name: 'Essai', placement: [{ accountId: 'acc-place', share: { kind: 'variable' } }], openingBalances: [{ accountId: 'acc-solde', amount: 1000 }], openingDate: '2026-01-01' });
      s.upsert('operations', { id: 'op-798', accountId: 'acc-principal', date: '2026-09-02', amount: -5000, label: 'ESSAI', normalizedLabel: 'ESSAI', origin: 'imported', state: 'untreated' });
      s.upsert('subOperations', { id: 'sub-798', operationId: 'op-798', share: { kind: 'variable' }, categoryId: 'cat-portee', tirelireId: 'tir-portee' });
      s.upsert('subOperations', { id: 'sub-dessous', operationId: 'op-798', parentId: 'sub-798', share: { kind: 'variable' }, categoryId: 'cat-dessous' });
      s.remove('categories', 'cat-dessous');
      s.remove('tirelires', 'tir-portee');
      for (const id of ['acc-place', 'acc-solde', 'acc-autre']) s.remove('accounts', id);
    });

  it('ventiler --parts garde la catégorie et la tirelire supprimées du niveau ouvert, et refuse les autres', async () => {
    const { jouer } = await appel();
    const ventiler = (p: object, ...niveau: string[]) => jouer('ventiler', '--date', DATE, '--operation', 'op-798', ...niveau, '--parts', JSON.stringify([{ kind: 'fixed', amount: -1000 }, { kind: 'variable', ...p }]));
    const dessous = ['--niveau', 'sub-798'];
    // La part gardée ne change pas : ce qui s'écrit est la part ajoutée. Sans son identifiant, elle se réécrit et se lit.
    await propose(ventiler({ id: 'sub-798', categoryId: 'cat-portee', tirelireId: 'tir-portee' }), '-1000');
    await propose(ventiler({ categoryId: 'cat-portee', tirelireId: 'tir-portee' }), 'cat-portee', 'tir-portee');
    await propose(ventiler({ id: 'sub-dessous', categoryId: 'cat-dessous' }, ...dessous), '-1000');
    await refuse(ventiler({ categoryId: 'cat-autre' }), '--parts', '« categoryId »', 'cat-autre');
    await refuse(ventiler({ tirelireId: 'tir-autre' }), '--parts', '« tirelireId »', 'tir-autre');
    await refuse(ventiler({ categoryId: 'Inconnue' }), '--parts', 'Inconnue');
    // Ce que porte un autre niveau n'est pas porté par le niveau ouvert.
    await refuse(ventiler({ categoryId: 'cat-dessous' }), '--parts', 'cat-dessous');
    await refuse(ventiler({ categoryId: 'cat-portee' }, ...dessous), '--parts', 'cat-portee');
  });

  it('panneau-tirelire --placement garde le compte supprimé du placement, et refuse les autres', async () => {
    const { jouer } = await appel();
    const placement = (accountId: string) => jouer('panneau-tirelire', '--date', DATE, '--tirelire', 'tir-798', '--placement', JSON.stringify([{ accountId, kind: 'fixed', amount: 700 }, { accountId: 'acc-livret', kind: 'variable' }]));
    await propose(placement('acc-place'), 'acc-place', '700');
    for (const id of ['acc-solde', 'acc-autre', 'Inconnue']) await refuse(placement(id), '--placement', '« accountId »', id);
  });

  it('panneau-tirelire --solde-initial garde le compte supprimé du solde initial, et refuse les autres', async () => {
    const { jouer } = await appel();
    const solde = (accountId: string) => jouer('panneau-tirelire', '--date', DATE, '--tirelire', 'tir-798', '--solde-initial', JSON.stringify([{ accountId, amount: 2345 }]));
    await propose(solde('acc-solde'), 'acc-solde', '2345');
    for (const id of ['acc-place', 'acc-autre', 'Inconnue']) await refuse(solde(id), '--solde-initial', '« accountId »', id);
  });
});

describe('[niveau 2] #798 · un budget JSON qui désigne une ligne inconnue', () => {
  it('appliquer-budget nomme l’argument et la valeur, et dit que rien n’est écrit', async () => {
    const { dossier, jouer, ledger } = await fichier(() => {});
    const budget = (nom: string, parties: PartieBudget[], tirelire?: string) => {
      const l: Ledger = structuredClone(ledger);
      if (tirelire) l.categories.find((c) => !c.deletedAt)!.tirelireId = tirelire;
      const chemin = join(dossier, nom);
      writeFileSync(chemin, JSON.stringify(budgetDefiniEnJson(etatDuProjet(l, parties))));
      return chemin;
    };
    const bon = budget('bon.json', ['tirelires', 'categories']);
    const interne = budget('interne.json', ['tirelires', 'categories'], 'Inconnue');
    const projet = budget('projet.json', ['categories'], 'Inconnue');
    await refuse(jouer('appliquer-budget', '--date', DATE, '--budget', interne), '--budget : ', '« Inconnue »');
    await refuse(jouer('appliquer-budget', '--date', DATE, '--budget', projet), '--budget : ', '« Inconnue »');
    await refuse(jouer('appliquer-budget', '--date', DATE, '--budget', projet, '--lecture', bon), '--budget : ', '« Inconnue »');
    await refuse(jouer('appliquer-budget', '--date', DATE, '--budget', bon, '--lecture', interne), '--lecture : ', '« Inconnue »');
    await propose(jouer('appliquer-budget', '--date', DATE, '--budget', budget('neuf.json', ['categories'], 'env-auto')), 'env-auto');
  });
});
