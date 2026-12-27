/**
 * Harnais d'audit de #877 — la répartition dans le geste qui écrit un virement, au cœur et en ligne de commande. Composé des
 * tests du codeur, complétés. Les numéros sont ceux du « Fait quand ». L'écran et le navigateur, deux autres environnements,
 * sont dans `apps/web/test/`. Données inventées (D84).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it, vi } from 'vitest';
import { executer } from '../bin/commandes.js';
import {
  LEDGER_KEYS,
  LedgerStore,
  acceptInternalTransfer,
  acceptTransferGesture,
  acceptTransferSplit,
  applyPatchToLedger,
  budgetPeriodContaining,
  bulkTransferPlan,
  computePlan,
  confirmTransferAccount,
  countedLines,
  designateTransfer,
  indexLedger,
  leaveTransferUnallocated,
  nextPeriod,
  resetOperation,
  transferDoubts,
  transferGestureSplit,
  transferRepartitions,
  transferSplits,
  unallocated,
  unlockedTransferSplit,
  type Id,
  type Ledger,
  type Patch,
  type SubOperation,
  type TransferSplit,
  type TransferSplitChoice,
} from '../src/index.js';
import { CHARGES, JOUR, PRINCIPAL, complement, divers, livre, op, recu, retour } from './repartition-confirmation-877.js';

/**
 * L'opération dont le cœur refuse d'écrire les parts, une fois proposées : aucune donnée connue ne produit ce refus dans un groupe,
 * le point 10 le force. La proposition, qui essaie d'écrire elle aussi (`proposees`), reste permise.
 */
// Sans isolation (la nuit et les crochets), un autre fichier a pu charger ces modules avant : ils se rechargent, sans quoi
// le remplacement ci-dessous ne prend pas (#864).
const force = vi.hoisted(() => {
  vi.resetModules();
  return { refusee: '' };
});
vi.mock('../src/edit.js', async (original) => {
  const vrai = await original<typeof import('../src/edit.js')>();
  const editDivision: typeof vrai.editDivision = (l, id, ...reste) => {
    if (id === force.refusee && !new Error().stack!.includes('proposees')) throw new vrai.DivisionProtegee();
    return vrai.editDivision(l, id, ...reste);
  };
  return { ...vrai, editDivision };
});

const parts = (s: TransferSplit | undefined) => s && Object.fromEntries(s.parts.map((p) => [p.tirelireId, p.amount]));
const portees = (l: Ledger, id: Id) => Object.fromEntries(countedLines(l.operations.find((o) => o.id === id)!, l.subOperations).filter((x) => x.tirelireId).map((x) => [x.tirelireId!, x.amount]));
const lire = (l: Ledger, id: Id) => l.operations.find((o) => o.id === id)!;
const nonAffecte = (l: Ledger) => unallocated(l.accounts.find((a) => a.id === CHARGES)!, l, indexLedger(l), JOUR);
const aRamener = (l: Ledger) => (computePlan(l, JOUR).transfers.find((t) => t.accountId === CHARGES)?.orders ?? []).reduce((s, o) => s + (o.back ?? 0), 0);
const sansIds = (l: Ledger) => [l.operations.map((o) => (o.origin === 'manual' ? { ...o, id: '' } : o)), l.subOperations.map((s) => ({ ...s, id: '' }))];
const ecrire = (l: Ledger, g: Patch, id: Id, choix?: TransferSplitChoice): Ledger => {
  const r = acceptTransferGesture(l, g, id, JOUR, choix);
  if (!r.ok) throw new Error(r.message);
  return applyPatchToLedger(l, r.patch);
};
/** L'opération écrite comme ce virement sans être verrouillée, puis répartie (point 6). */
const commeSansVerrou = (l: Ledger, id: Id): Ledger => {
  const w = { ...l, operations: l.operations.map((o) => (o.id === id ? { ...o, state: 'reconciled' as const, transferAccountId: CHARGES } : o)) };
  const r = acceptTransferSplit(w, id, JOUR);
  if (!r.ok) throw new Error(r.message);
  return applyPatchToLedger(w, r.patch);
};

describe('[niveau 2] #877 · un geste', () => {
  const l = livre();
  const confirmer = confirmTransferAccount(l, 'retour', CHARGES);

  it('8 et 11. rien avant le geste ; le confirmer montre « Eau » 180 €, « Assurance » 0 €', () => {
    expect(transferSplits(l, JOUR)).toEqual([]);
    const s = transferGestureSplit(l, confirmer, 'retour', JOUR)!;
    expect(parts(s)).toEqual({ eau: 18000, assurance: 0 });
    expect([s.parts[0]!.toReturn, s.unallocated, s.takenBack]).toEqual([18000, 0, { fromUnallocated: 0, uncovered: 0 }]);
  });

  it('6 et 11. validé : verrouillée, 180 € pour « Eau », plus rien de non affecté ni à ramener', () => {
    const w = ecrire(l, confirmer, 'retour');
    expect(lire(w, 'retour')).toMatchObject({ state: 'locked', transferAccountId: CHARGES });
    expect([portees(w, 'retour'), nonAffecte(w), aRamener(w)]).toEqual([{ eau: 18000 }, 0, 0]);
    expect(sansIds(w)).toEqual(sansIds(commeSansVerrou(l, 'retour')));
    expect(transferSplits(w, JOUR)).toEqual([]);
  });

  it('5, 11 et 18. laissé non affecté : −180 € et 180 € à ramener ; rien ne se repropose avant une remise à zéro', () => {
    const w = applyPatchToLedger(l, confirmer);
    expect([nonAffecte(w), aRamener(w), transferSplits(w, JOUR)]).toEqual([-18000, 18000, []]);
    const w2 = { ...w, operations: w.operations.map((o) => (o.id === 'retour' ? { ...o, state: 'reconciled' as const } : o)) };
    const laisse = leaveTransferUnallocated(w2, 'retour', JOUR);
    expect(laisse.ok && sansIds(applyPatchToLedger(w2, laisse.patch))).toEqual(sansIds(w));
    // Le même compte, désigné de nouveau, ne change rien et n'interroge pas.
    expect(transferGestureSplit(w, designateTransfer(w, 'retour', CHARGES), 'retour', JOUR)).toBeUndefined();
    const zero = applyPatchToLedger(w, resetOperation(w, 'retour'));
    expect(transferDoubts(zero).map((d) => d.operationId)).toContain('retour');
  });

  it('5. corrigée ; une part refusée n’écrit rien', () => {
    expect(portees(ecrire(l, confirmer, 'retour', { parts: [{ tirelireId: 'eau', amount: 10000 }] }), 'retour')).toEqual({ eau: 10000 });
    const r = acceptTransferGesture(l, confirmer, 'retour', JOUR, { parts: [{ tirelireId: 'eau', amount: 19000 }] });
    expect(r).toMatchObject({ ok: false, message: expect.stringContaining('dépass') });
  });

  it('12 et 13. facture non classée, solde inconnu : mêmes phrases que #823', () => {
    const geste = (x: Ledger) => transferGestureSplit(x, confirmTransferAccount(x, 'retour', CHARGES), 'retour', JOUR)!;
    const sansFacture = geste(livre([retour], { facture: false }));
    expect(parts(sansFacture)).toEqual({ eau: 6000, assurance: 12000 });
    expect(sansFacture.beyondReturnNote).toMatch(/se lira de nouveau comme à virer/);
    const inconnu = geste(livre([retour], { soldeConnu: false }));
    expect(parts(inconnu)).toEqual({ eau: 18000, assurance: 0 });
    expect(inconnu.unknownBalanceNote).toMatch(/n’est pas connu/);
  });

  it('14. un débit désigné à la main, ou apparié depuis l’une ou l’autre ligne', () => {
    const d = livre([complement]);
    const s = transferGestureSplit(d, designateTransfer(d, 'complement', CHARGES), 'complement', JOUR)!;
    expect([parts(s), s.parts.map((p) => p.advance)]).toEqual([{ eau: 9000, assurance: 6000 }, [9000, 6000]]);
    const p = livre([complement, recu]);
    const paire = acceptInternalTransfer(p, { debitId: 'complement', creditId: 'recu' });
    for (const ligne of ['complement', 'recu']) {
      expect(parts(transferGestureSplit(p, paire, ligne, JOUR))).toEqual({ eau: 9000, assurance: 6000 });
      const w = ecrire(p, paire, ligne);
      expect([lire(w, 'complement'), lire(w, 'recu')]).toMatchObject([{ state: 'locked', transferOperationId: 'recu' }, { state: 'locked', transferOperationId: 'complement' }]);
      const lues = transferRepartitions(w);
      expect([lues.get('complement')!.parts, lues.get('recu')!.parts].map((x) => x.map((y) => Math.abs(y.amount)))).toEqual([[9000, 6000], [9000, 6000]]);
    }
  });

  it('3. verrouillée avec une part : pas interrogée ; sans part, corriger son compte l’interroge', () => {
    const part: SubOperation = { id: 's', operationId: 'complement', tirelireId: 'eau', share: { kind: 'variable' } };
    const avec = livre([{ ...complement, state: 'locked' }]);
    const l1 = { ...avec, subOperations: [...avec.subOperations, part] };
    expect(transferGestureSplit(l1, designateTransfer(l1, 'complement', CHARGES), 'complement', JOUR)).toBeUndefined();
    const autre: Ledger = { ...avec, accounts: [...avec.accounts, { id: 'autre', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2026-08-01' }] };
    const mal = applyPatchToLedger(autre, designateTransfer(autre, 'complement', 'autre'));
    expect(parts(transferGestureSplit(mal, designateTransfer(mal, 'complement', CHARGES), 'complement', JOUR))).toEqual({ eau: 9000, assurance: 6000 });
  });

  it('16. sans tirelire, ou vers un compte qui n’en héberge pas, rien ne se propose', () => {
    const u5 = livre([retour, complement, recu], { tirelires: false });
    expect(transferGestureSplit(u5, confirmTransferAccount(u5, 'retour', CHARGES), 'retour', JOUR)).toBeUndefined();
    expect(transferGestureSplit(u5, acceptInternalTransfer(u5, { debitId: 'complement', creditId: 'recu' }), 'recu', JOUR)).toBeUndefined();
    expect(bulkTransferPlan(u5, ['retour'], CHARGES, new Set(), JOUR).distributed).toBeUndefined();
  });

  it('#514. un retour confirmé se lit comme non verrouillé, de la même fonction', () => {
    const w = applyPatchToLedger(l, confirmer);
    expect(unlockedTransferSplit(w, 'retour', JOUR)).toEqual(transferGestureSplit(l, confirmer, 'retour', JOUR));
    expect(unlockedTransferSplit(ecrire(l, confirmer, 'retour'), 'retour', JOUR)).toBeUndefined();
  });
});

describe('[niveau 2] #877 · plusieurs', () => {
  const l = livre([retour, divers]);
  const unAUn = (x: Ledger, ids: Id[]) => ids.reduce((w, id) => {
    const g = confirmTransferAccount(w, id, CHARGES);
    return transferGestureSplit(w, g, id, JOUR) ? ecrire(w, g, id) : applyPatchToLedger(w, g);
  }, x);
  const splits = (p: ReturnType<typeof bulkTransferPlan>) => Object.fromEntries(p.lines.map((x) => [x.operationId, parts(x.split)]));

  it('9, 10 et 15. le premier « Eau », le second « Assurance » ; le premier décoché, le second « Eau »', () => {
    const p = bulkTransferPlan(l, ['retour', 'divers'], CHARGES, new Set(), JOUR);
    expect(splits(p)).toEqual({ retour: { eau: 18000, assurance: 0 }, divers: { eau: 0, assurance: 5000 } });
    if (!p.distributed?.ok) throw new Error('refusé');
    expect(sansIds(applyPatchToLedger(l, p.distributed.patch))).toEqual(sansIds(unAUn(l, ['retour', 'divers'])));
    expect(splits(bulkTransferPlan(l, ['retour', 'divers'], CHARGES, new Set(['retour']), JOUR))).toEqual({ retour: undefined, divers: { eau: 5000, assurance: 0 } });
    expect(p.patch).toEqual(bulkTransferPlan(l, ['retour', 'divers'], CHARGES).patch);
  });

  it('10. allégé pour la durée, l’aperçu reste celui des gestes un à un, des répartitions attendant et l’autre côté importé', () => {
    const attente = op('attente', '2026-10-05', -3000, 'VIR INST PETIT', PRINCIPAL, { state: 'reconciled', transferAccountId: CHARGES });
    const autres = Array.from({ length: 12 }, (_, i) => op(`x${i}`, `2026-09-${10 + i}`, -1000 - i, `CARTE MAGASIN ${i}`));
    const enFace = op('en-face', '2026-10-15', -18000, 'VIR EMIS', CHARGES);
    const m = livre([retour, divers, attente, ...autres, enFace]);
    const p = bulkTransferPlan(m, ['divers', 'retour'], CHARGES, new Set(), JOUR);
    if (!p.distributed?.ok) throw new Error('refusé');
    const w = applyPatchToLedger(m, p.distributed.patch);
    expect(sansIds(w)).toEqual(sansIds(unAUn(m, ['retour', 'divers'])));
    expect(lire(w, 'retour').transferOperationId).toBe('en-face');
    expect(lire(w, 'attente')).toBe(lire(m, 'attente'));
  });
});

describe('[niveau 2] #877 · 19. chaque période ne se calcule qu’une fois', () => {
  it('modifier une période reçue n’atteint pas les suivantes, et un autre jour de paie a les siennes', () => {
    const lues = () => [budgetPeriodContaining('2026-10-05', 1), nextPeriod(budgetPeriodContaining('2026-09-30', 1), 1), budgetPeriodContaining('2026-10-01', 31), budgetPeriodContaining('2026-10-05', 30)];
    const octobre = { start: '2026-10-01', end: '2026-10-31', label: 'octobre 2026', key: '2026-10' };
    const attendu = [octobre, octobre, { start: '2026-09-30', end: '2026-10-30', label: 'octobre 2026', key: '2026-10' }, { start: '2026-09-30', end: '2026-10-29', label: 'octobre 2026', key: '2026-10' }];
    for (const p of lues()) Object.assign(p, { start: '', end: '', label: '', key: '' });
    expect(lues()).toEqual(attendu);
  });
});

const SQL = await initSqlJs();
async function poser(l: Ledger): Promise<string> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
  for (const k of LEDGER_KEYS) for (const r of l[k] as never[]) store.upsert(k, r);
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-877-'));
  writeFileSync(join(dossier, 'budget.sqlite'), store.export());
  store.close();
  return dossier;
}
async function jouer(cwd: string, ...args: string[]) {
  let sortie = '';
  let erreur = '';
  const code = await executer([args[0]!, ...(args[0] === 'aide' ? [] : ['budget.sqlite', '--date', JOUR]), ...args.slice(1)], { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
  return { code, sortie, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
}
async function valider(cwd: string, ...args: string[]) {
  const p = await jouer(cwd, ...args);
  expect(p.code, p.erreur).toBe(0);
  const v = await jouer(cwd, ...args, '--valider', p.json()['proposal']);
  expect(v.code, v.erreur).toBe(0);
  const s = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(join(cwd, 'budget.sqlite'))) });
  const l = s.load();
  s.close();
  return l;
}
const confirmer = ['confirmer-virement', '--operation', 'retour', '--compte', CHARGES];
const gestes: Array<[string, Ledger, string[], string, Record<string, number>]> = [
  ['confirmer-virement', livre(), confirmer, 'retour', { eau: 18000 }],
  ['designer-virement', livre([complement]), ['designer-virement', '--operation', 'complement', '--compte', CHARGES], 'complement', { eau: -9000, assurance: -6000 }],
  ['apparier', livre([complement, recu]), ['apparier', '--debit', 'complement', '--credit', 'recu'], 'complement', { eau: -9000, assurance: -6000 }],
  ['confirmer-virements', livre([retour, divers]), ['confirmer-virements', '--operations', 'retour,divers', '--compte', CHARGES], 'retour', { eau: 18000 }],
];

describe('[niveau 1] #877 · 17. la ligne de commande', () => {
  it.each(gestes)('%s : sans réponse, code 2 et rien d’écrit ; répartir ; laisser non affecté', async (_nom, l, args, id, attendu) => {
    const d = await poser(l);
    const avant = readFileSync(join(d, 'budget.sqlite'));
    const muette = await jouer(d, ...args);
    expect([muette.code, muette.sortie]).toEqual([2, '']);
    expect(muette.erreur).toMatch(/--repartir .*--laisser-non-affecte .*Rien n’a été écrit/s);
    expect((await jouer(d, ...args, '--repartir', '--laisser-non-affecte')).code).toBe(2);
    expect((await jouer(d, ...args, '--repartir')).json()).toMatchObject({ written: false });
    expect(readFileSync(join(d, 'budget.sqlite')).equals(avant)).toBe(true);
    const laisse = await valider(await poser(l), ...args, '--laisser-non-affecte');
    expect([laisse.operations.find((o) => o.id === id)!.state, portees(laisse, id)]).toEqual(['locked', {}]);
    const w = await valider(d, ...args, '--repartir');
    expect([w.operations.find((o) => o.id === id)!.state, portees(w, id)]).toEqual(['locked', attendu]);
  });

  it('répartir rend toute la répartition ; corrigée, elle s’écrit ; refusée, rien', async () => {
    const d = await poser(livre());
    expect((await jouer(d, ...confirmer, '--repartir')).json()).toMatchObject({ split: { accountName: 'Charges', takenBack: { uncovered: 0 } }, parts: [{ tirelireId: 'eau', amount: 18000 }, { tirelireId: 'assurance', amount: 0 }], unallocated: 0, declined: [] });
    expect((await jouer(d, ...confirmer, '--repartir', '--parts', '[{"tirelireId":"eau","amount":19000}]')).code).toBe(1);
    expect((await jouer(d, ...confirmer, '--parts', '[]', '--laisser-non-affecte')).code).toBe(2);
    expect(portees(await valider(d, ...confirmer, '--parts', '[{"tirelireId":"eau","amount":10000}]'), 'retour')).toEqual({ eau: 10000 });
  });

  it('plusieurs : chaque ligne porte sa répartition, lue une fois la précédente validée', async () => {
    const lignes = (await jouer(await poser(livre([retour, divers])), ...gestes[3]![2], '--repartir')).json()['lines'] as Array<Record<string, any>>;
    expect(Object.fromEntries(lignes.map((x) => [x['operationId'], x['split'].parts.map((p: { amount: number }) => p.amount)]))).toEqual({ retour: [18000, 0], divers: [0, 5000] });
  });

  it('16. sans répartition, comme avant ; la demander se refuse', async () => {
    const l = livre([retour], { tirelires: false });
    for (const args of [confirmer, ['confirmer-virements', '--operations', 'retour', '--compte', CHARGES]]) {
      expect(await jouer(await poser(l), ...args, '--repartir')).toMatchObject({ code: 1, erreur: expect.stringContaining('Aucune répartition ne se propose') });
      expect((await valider(await poser(l), ...args)).operations.find((o) => o.id === 'retour')).toMatchObject({ state: 'locked', transferAccountId: CHARGES });
    }
    const r = (await jouer(await poser(l), ...confirmer)).json();
    expect(Object.keys(r)).not.toContain('split');
  });

  it('10. l’une refusée : rien ne s’écrit, et le message la nomme', async () => {
    const l = livre([retour, divers]);
    const d = await poser(l);
    const avant = readFileSync(join(d, 'budget.sqlite'));
    force.refusee = 'divers';
    try {
      const { distributed } = bulkTransferPlan(l, ['retour', 'divers'], CHARGES, new Set(), JOUR);
      expect(distributed).toEqual({ ok: false, message: expect.stringMatching(/« VIR RECU DE: M\. DUPONT MOTIF: DIVERS » du 16 oct\. 2026, de 50,00/) });
      const r = await jouer(d, ...gestes[3]![2], '--repartir');
      expect([r.code, r.sortie]).toEqual([1, '']);
      expect(r.erreur).toMatch(/MOTIF: DIVERS.*Rien n’a été écrit/s);
      expect(readFileSync(join(d, 'budget.sqlite')).equals(avant)).toBe(true);
    } finally {
      force.refusee = '';
    }
  });

  it('l’aide le dit', async () => {
    for (const [nom] of gestes) expect((await jouer('.', 'aide', nom)).sortie).toMatch(/--repartir[\s\S]*--laisser-non-affecte/);
  });
});
