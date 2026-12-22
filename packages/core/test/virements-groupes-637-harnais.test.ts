/**
 * Harnais d'audit de #637 — confirmer ensemble les virements proposés : le cœur et la ligne de commande.
 * L'écran : `apps/web/test/virements-groupes-637-ecran-harnais.test.ts`.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS,
  LedgerStore,
  applyPatchToLedger,
  bulkTransferAccounts,
  bulkTransferPlan,
  confirmTransferAccount,
  resetOperation,
  type Ledger,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';
import { CHARGES, LIBELLE, LIVRET, PRINCIPAL, grandLivre, mois, operation } from './donnees-637.js';

const SQL = await initSqlJs();
const douze = Array.from({ length: 12 }, (_, i) => mois(i + 1));
const parId = (l: Ledger) => Object.fromEntries(l.operations.map((o) => [o.id, o]));

function unAUn(l: Ledger, ids: string[], compte: string): Ledger {
  const dates = parId(l);
  return [...ids].sort((a, b) => dates[a]!.date.localeCompare(dates[b]!.date)).reduce((x, id) => applyPatchToLedger(x, confirmTransferAccount(x, id, compte)), l);
}

describe('#637 — au cœur', () => {
  it('[niveau 2] point 1 : chaque compte proposé avec son nombre, le plus concernant d’abord, puis par ordre alphabétique ; aucun compte sans cible concernée', () => {
    const l = grandLivre();
    expect(bulkTransferAccounts(l, ['connu-charges', ...douze])).toEqual([
      { accountId: CHARGES, accountName: 'Charges', count: 12 },
      { accountId: LIVRET, accountName: 'Livret A', count: 12 },
    ]);
    expect(bulkTransferAccounts(l, ['connu-charges'])).toEqual([]);
  });

  it('[niveau 2] points 3 et 4 : l’aperçu nomme toutes les concernées dans l’ordre de la liste, décochées comprises, et compte les autres', () => {
    const l = grandLivre();
    const plan = bulkTransferPlan(l, ['connu-charges', ...douze], CHARGES, new Set([mois(3)]));
    expect(plan.lines.map((x) => x.operationId)).toEqual([...douze].reverse());
    expect(plan.lines[0]).toMatchObject({ label: LIBELLE, amount: 5000, direction: 'depuis', accountName: 'Compte principal', otherAccounts: [{ accountId: LIVRET, accountName: 'Livret A' }] });
    expect(plan.notConcerned).toEqual(['connu-charges']);
    expect(plan.patch.operations.map((o) => o.id).sort()).toEqual(douze.filter((id) => id !== mois(3)));
  });

  it('[niveau 0] point 5 : le grand livre est celui des confirmations une à une ; un seul crédit en face, apparié au plus ancien, et l’aperçu le dit', () => {
    const l = grandLivre();
    l.operations.push(operation('d4', '2025-06-04', -5000), operation('d3', '2025-06-03', -5000), operation('c4', '2025-06-04', 5000, 'VERSEMENT', CHARGES));
    const cibles = ['d4', 'd3'];
    const plan = bulkTransferPlan(l, cibles, CHARGES);
    const apres = applyPatchToLedger(l, plan.patch);
    expect(parId(apres)).toEqual(parId(unAUn(l, cibles, CHARGES)));
    expect(plan.lines.map((x) => [x.operationId, x.pairedWith?.operationId])).toEqual([['d4', undefined], ['d3', 'c4']]);
    expect(parId(apres)['d4']).toMatchObject({ state: 'locked', transferAccountId: CHARGES });
    expect(parId(apres)['d4']!.transferOperationId).toBeUndefined();
  });

  it('[niveau 0] point 5 : de même sur les douze', () => {
    const l = grandLivre();
    const apres = applyPatchToLedger(l, bulkTransferPlan(l, douze, LIVRET).patch);
    expect(parId(apres)).toEqual(parId(unAUn(l, douze, LIVRET)));
  });

  it('[niveau 2] point 8 : « Tout remettre à zéro » délie les deux côtés d’une paire, sans toucher aux autres du groupe', () => {
    const l = grandLivre();
    l.operations.push(operation('en-face', '2025-05-10', -5000, 'PRLV', CHARGES));
    const apres = applyPatchToLedger(l, bulkTransferPlan(l, douze, CHARGES).patch);
    expect(parId(apres)[mois(5)]!.transferOperationId).toBe('en-face');
    const defait = parId(applyPatchToLedger(apres, resetOperation(apres, mois(5))));
    for (const id of [mois(5), 'en-face']) {
      expect(defait[id]!.transferOperationId, id).toBeUndefined();
      expect(defait[id]!.transferAccountId, id).toBeUndefined();
    }
    for (const id of douze.filter((x) => x !== mois(5))) expect(defait[id], id).toEqual(parId(apres)[id]);
  });

  it('[niveau 2] point 1 : le compte qui concerne le plus de cibles vient d’abord, avant l’ordre alphabétique, le plus probable ou non', () => {
    const l = grandLivre();
    const autre = 'VIR RECU DE: MME MARTIN MOTIF: LOYER';
    l.operations.push(operation('connu-autre', '2025-01-06', 7000, autre, PRINCIPAL, { state: 'locked', transferAccountId: LIVRET }), operation('x', '2025-12-28', 7000, autre));
    expect(bulkTransferAccounts(l, [...douze, 'x']).map((c) => [c.accountName, c.count])).toEqual([['Livret A', 13], ['Charges', 12]]);
  });

  it('[niveau 2] point 3 : un débit se lit « vers », avec son compte, sa date et son montant', () => {
    const l = grandLivre();
    l.operations.push(operation('debit', '2025-06-15', -5000));
    expect(bulkTransferPlan(l, ['debit'], CHARGES).lines).toMatchObject([{ operationId: 'debit', direction: 'vers', date: '2025-06-15', accountId: PRINCIPAL, amount: -5000 }]);
  });
});

async function fichier(l: Ledger) {
  const store = await LedgerStore.create({ sqlJs: SQL });
  for (const cle of LEDGER_KEYS) for (const r of l[cle]) store.upsert(cle, r as never);
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-637-'));
  const chemin = join(dossier, 'budget.sqlite');
  writeFileSync(chemin, store.export());
  store.close();
  return { dossier, chemin };
}

async function jouer(args: string[], cwd: string) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
  return { code, sortie, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
}

async function operations(chemin: string) {
  const store = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(chemin)) });
  const ops = parId(store.load());
  store.close();
  return ops;
}

describe('#637 — la ligne de commande (point 9)', () => {
  it('[niveau 0] sans --valider rien ne s’écrit ; avec, elle écrit ce que le cœur donne à l’écran, et rend l’aperçu et les non concernées', async () => {
    const l = grandLivre();
    const { dossier, chemin } = await fichier(l);
    const avant = await operations(chemin);
    const ids = ['connu-livret', ...douze.filter((id) => id !== mois(3))];
    const args = ['confirmer-virements', chemin, '--operations', ids.join(','), '--compte', CHARGES];
    const essai = await jouer(args, dossier);
    expect(essai.code, essai.erreur).toBe(0);
    // La commande rend ce que dit l'aperçu (point 3), ligne pour ligne.
    expect(essai.json()['lines']).toMatchObject(JSON.parse(JSON.stringify(bulkTransferPlan(l, ids, CHARGES).lines)));
    expect(essai.json()['lines']).toHaveLength(11);
    expect(essai.json()['notConcerned']).toEqual(['connu-livret']);
    expect(await operations(chemin)).toEqual(avant);
    const r = await jouer([...args, '--valider', essai.json()['proposal']], dossier);
    expect(r.code, r.erreur).toBe(0);
    const apres = await operations(chemin);
    expect(apres).toEqual(parId(unAUn(l, ids.slice(1), CHARGES)));
    expect(apres[mois(3)]!.state).toBe('untreated');
  });

  it('[niveau 1] retenues par une recherche ; un compte qu’aucune cible ne se voit proposer est refusé sans rien écrire', async () => {
    const { dossier, chemin } = await fichier(grandLivre());
    const recherche = ['confirmer-virements', chemin, '--libelle', 'DUPONT MOTIF: EAU', '--filtre', 'all', '--compte', CHARGES];
    for (const args of [recherche, [...recherche, '--sur-compte', PRINCIPAL]]) {
      const r = await jouer(args, dossier);
      expect(r.code, r.erreur).toBe(0);
      expect(r.json()['lines']).toHaveLength(12);
    }
    const avant = await operations(chemin);
    const refus = await jouer(['confirmer-virements', chemin, '--operations', mois(1), '--compte', PRINCIPAL], dossier);
    expect(refus.code).toBe(1);
    expect(refus.erreur).toContain('n’est proposé à aucune');
    expect(await operations(chemin)).toEqual(avant);
  });
});
