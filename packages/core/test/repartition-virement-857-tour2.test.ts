/**
 * Tests du codeur de #857, tour 2 : le verrou qui ne tranche pas, la Saisie sur l'une des deux lignes, et ce
 * que l'éditeur montre de l'autre ligne. Exemples inventés (D84).
 */
import { describe, expect, it } from 'vitest';
import {
  applyAutomations, applyBulkAction, applyPatchToLedger, designateTransfer, editDivision, emptyLedger, entryPart, divisionLevel, indexLedger, previewAutomations, saveEntry, tirelireBalance, transferRepartitionDoubts, transferRepartitions,
  type Automation, type Ledger, type Operation, type Patch, type SubOperation,
} from '../src/index.js';
import { classerDapresFichier } from '../src/classement-fichier.js';

type Part = [tirelireId: string | undefined, amount?: number | undefined, plus?: Partial<SubOperation>];

/** Un virement de 500 € du compte courant (d) vers le livret (c), ses parts en positif, de chaque côté. */
function virement(debit: Part[], credit: Part[], d: Partial<Operation> = {}, c: Partial<Operation> = {}): Ledger {
  const l = emptyLedger();
  l.accounts = [
    { id: 'courant', name: 'Compte courant', kind: 'principal', openingBalance: 100000, openingDate: '2026-01-01' },
    { id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01' },
  ];
  for (const [id, name] of [['epargne', 'Épargne'], ['vacances', 'Vacances']] as const) l.tirelires.push({ id, name, placement: [{ accountId: 'livret', share: { kind: 'variable' } }], openingBalances: [], openingDate: '2026-01-01' });
  l.categories.push({ id: 'frais', name: 'Frais', nature: 'expense' });
  const op = (id: string, accountId: string, autre: string, amount: number, plus: Partial<Operation>): Operation => ({
    id, accountId, origin: 'imported', date: '2026-10-05', label: 'VIREMENT', normalizedLabel: 'VIREMENT', amount, state: 'reconciled', transferAccountId: autre === 'c' ? 'livret' : 'courant', transferOperationId: autre, ...plus,
  });
  l.operations = [op('d', 'courant', 'c', -50000, d), op('c', 'livret', 'd', 50000, c)];
  for (const [operationId, parts, signe] of [['d', debit, -1], ['c', credit, 1]] as const)
    parts.forEach(([tirelireId, amount, plus], i) => l.subOperations.push({ id: `${operationId}${i}`, operationId, share: amount === undefined ? { kind: 'variable' } : { kind: 'fixed', amount: signe * amount }, ...(tirelireId ? { tirelireId } : {}), ...plus }));
  return l;
}

const lue = (l: Ledger) => {
  const r = transferRepartitions(l);
  const dire = (id: string, signe: number) => r.get(id)!.parts.map((p) => `${p.tirelireId} ${signe * p.amount}`).sort().join(', ');
  expect(dire('d', -1)).toBe(dire('c', 1));
  return dire('c', 1);
};
const automatisme = (accountId: string, action: Automation['action']): Automation => ({ id: 'a', rank: 'm', selection: { accountId }, action });
const REPRISE = { plannedFlowId: 'ordre', plannedDate: '2026-10-05' };
const decide = () => virement([['epargne', 40000], ['vacances', 10000]], [['epargne']], REPRISE, { state: 'locked' });

describe('[niveau 4] #857, tour 2 : un verrou ne tranche pas un doute (points 8, 10 et 12)', () => {
  it('[niveau 4] un automatisme qui verrouille le débit garde la répartition retenue et le doute ; un second passage n’écrit rien', () => {
    const l = decide();
    expect(lue(l)).toBe('epargne 50000');
    l.automations = [automatisme('courant', { state: 'lock', oneOff: true })];
    const apres = applyPatchToLedger(l, applyAutomations(l));
    expect(apres.operations.find((o) => o.id === 'd')).toMatchObject({ state: 'reconciled', oneOff: true });
    expect(lue(apres)).toBe('epargne 50000');
    expect(transferRepartitionDoubts(apres)).toHaveLength(1);
    expect(previewAutomations(apres).filter((d) => d.changed)).toEqual([]);
  });

  it('[niveau 4] l’action groupée, sur une ligne ou les deux, et désigner le même compte n’y changent rien', () => {
    for (const ids of [['d'], ['d', 'c']])
      for (const action of [{}, { oneOff: true }, { state: 'lock' as const }]) {
        const l = decide();
        const apres = applyPatchToLedger(l, applyBulkAction(l, ids, action));
        expect(lue(apres)).toBe('epargne 50000');
        expect(transferRepartitionDoubts(apres)).toHaveLength(1);
        expect(!!apres.operations.find((o) => o.id === 'd')!.oneOff).toBe(!!('oneOff' in action));
      }
    const l = decide();
    expect(lue(applyPatchToLedger(l, designateTransfer(l, 'd', 'livret')))).toBe('epargne 50000');
  });

  it('[niveau 4] dans tous les états des deux lignes, un automatisme qui ne fait que verrouiller ne change pas la répartition ; ni aucun, celle d’une ligne verrouillée, le lien posé d’un seul côté compris', () => {
    const etats: Partial<Operation>[] = [{}, REPRISE, { state: 'locked' }];
    const parts: Part[][] = [[], [['epargne']], [['epargne', 40000], ['vacances', 10000]], [['vacances', 20000]]];
    for (const d of etats) for (const c of etats) for (const debit of parts) for (const credit of parts) for (const compte of ['courant', 'livret', undefined]) {
      const l = virement(debit, credit, d, c);
      const passer = (g: Ledger, action: Automation['action']) => {
        g.automations = [{ id: 'a', rank: 'm', selection: compte ? { accountId: compte } : {}, action }];
        return lue(applyPatchToLedger(g, applyAutomations(g)));
      };
      expect(passer(l, { state: 'lock' })).toBe(lue(l));
      for (const seule of [undefined, 'd', 'c']) {
        const g = virement(debit, credit, d, c);
        // L'autre ligne ne désigne plus rien.
        for (const o of g.operations) if (seule && o.id !== seule) (delete o.transferAccountId, delete o.transferOperationId);
        const porteuse = g.operations.find((o) => o.id === transferRepartitions(g).get('d')!.carrierId);
        if (porteuse?.state === 'locked') expect(passer(g, { tirelireId: 'vacances', state: 'lock' })).toBe(lue(g));
      }
    }
  });

  it('[niveau 4] sans doute à garder, le verrou se pose', () => {
    const l = virement([['epargne']], [], REPRISE);
    l.automations = [automatisme('courant', { state: 'lock' })];
    expect(applyAutomations(l).operations).toMatchObject([{ id: 'd', state: 'locked' }]);
  });
});

describe('[niveau 4] #857, tour 2 : la Saisie corrige la répartition du virement (points 7 et 11)', () => {
  const MANUEL = { origin: 'manual' as const, state: 'locked' as const };
  const saisie = (l: Ledger, id: string, tirelireId: string, plus = {}) => {
    const o = l.operations.find((x) => x.id === id)!;
    return saveEntry(l, { accountId: o.accountId, date: o.date, label: o.label, nature: 'transfer', amount: 50000, transferAccountId: o.transferAccountId!, tirelireId, ...plus }, id);
  };
  const ecrit = (l: Ledger, r: ReturnType<typeof saveEntry>) => {
    if (!r.ok) throw new Error(r.message);
    return applyPatchToLedger(l, r.ecriture as Patch);
  };

  it('[niveau 4] l’autre ligne montre la tirelire du virement ; la changer ou la retirer vaut pour les deux', () => {
    const l = virement([['epargne', undefined, { categoryId: 'frais' }]], [], MANUEL, MANUEL);
    expect(entryPart(l, 'c')).toEqual({ tirelireId: 'epargne' });
    const change = ecrit(l, saisie(l, 'c', 'vacances'));
    expect(lue(change)).toBe('vacances 50000');
    expect(transferRepartitionDoubts(change)).toEqual([]);
    expect(change.subOperations.filter((s) => s.operationId === 'd' && !s.deletedAt)).toMatchObject([{ categoryId: 'frais' }]);
    expect(change.subOperations.find((s) => s.operationId === 'd')!.tirelireId).toBeUndefined();
    expect(change.operations.map((o) => o.transferOperationId).sort()).toEqual(['c', 'd']);
    expect(lue(ecrit(change, saisie(change, 'd', '')))).toBe('');
    const inchangee = ecrit(l, saisie(l, 'c', 'epargne', { label: 'Autre libellé', categoryId: 'frais' }));
    expect(lue(inchangee)).toBe('epargne 50000');
    expect(transferRepartitions(inchangee).get('c')!.carrierId).toBe('d');
  });

  it('[niveau 4] une répartition entre plusieurs tirelires reste tant qu’on n’en choisit pas une ; corriger un libellé ne tranche pas un doute', () => {
    const l = virement([['epargne', 40000], ['vacances', 10000]], [], MANUEL, MANUEL);
    expect(entryPart(l, 'c')).toMatchObject({ repartition: expect.stringContaining('Vacances') });
    expect(lue(ecrit(l, saisie(l, 'c', '')))).toBe('epargne 40000, vacances 10000');
    expect(lue(ecrit(l, saisie(l, 'c', 'vacances')))).toBe('vacances 50000');
    const doute = virement([['epargne']], [['vacances']], MANUEL, MANUEL);
    for (const [id, tirelire] of [['c', 'epargne'], ['d', 'epargne']] as const) expect(transferRepartitionDoubts(ecrit(doute, saisie(doute, id, tirelire)))).toHaveLength(1);
  });

  it('[niveau 4] changer la nature ou un compte défait le virement des deux côtés, lien d’un seul côté compris ; le reste ne le défait pas', () => {
    const solde = (l: Ledger, id: string) => tirelireBalance(l.tirelires.find((t) => t.id === id)!, indexLedger(l), '2026-12-31');
    const sansLien = { transferAccountId: undefined, transferOperationId: undefined } as unknown as Partial<Operation>;
    for (const lien of ['deux', 'd', 'c']) {
      const neuf = () => {
        const l = virement([['epargne']], [], { ...MANUEL, ...(lien === 'c' ? sansLien : {}) }, lien === 'd' ? sansLien : {});
        l.accounts.push({ id: 'autre', name: 'Autre', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01' });
        return l;
      };
      const l = neuf();
      expect(transferRepartitions(l).size).toBe(2);
      for (const plus of [{ nature: 'expense' as const }, { nature: 'income' as const }, { transferAccountId: 'autre' }, { accountId: 'autre', transferAccountId: 'livret' }]) {
        if (lien === 'c' && plus.nature === 'expense') continue; // Elle se lisait déjà comme une dépense.
        const apres = ecrit(l, saisie(l, 'd', 'vacances', plus));
        expect(transferRepartitions(apres).size, `${lien} ${JSON.stringify(plus)}`).toBe(0);
        const c = apres.operations.find((o) => o.id === 'c')!;
        expect([c.transferAccountId, c.transferOperationId, c.state]).toEqual([undefined, undefined, 'reconciled']);
        if (plus.nature === 'expense') expect([solde(apres, 'epargne'), solde(apres, 'vacances')]).toEqual([0, -50000]);
      }
      // Le libellé, la date, ou le compte que l'autre ligne désignait déjà : le virement demeure.
      expect(transferRepartitions(ecrit(l, saisie(l, 'd', 'epargne', { label: 'Autre', transferAccountId: 'livret' }))).size).toBe(2);
      if (lien === 'c') expect(transferRepartitions(ecrit(l, saisie(l, 'd', 'epargne', { nature: 'expense' }))).size).toBe(2);
    }
  });

  it('[niveau 4] la répartition de l’autre ligne ne se lit plus quand la saisie en cours défait le virement', () => {
    const l = virement([['epargne', 40000], ['vacances', 10000]], [], MANUEL, MANUEL);
    const form = { accountId: 'livret', nature: 'transfer' as const, transferAccountId: 'courant' };
    expect(entryPart(l, 'c', form)?.repartition).toBeDefined();
    expect(entryPart(l, 'c', { ...form, nature: 'income' })).toBeUndefined();
    expect(entryPart(l, 'c', { ...form, transferAccountId: 'autre' })).toBeUndefined();
  });

  it('[niveau 4] une ventilation venue d’une version plus récente, sur l’autre ligne, fait refuser', () => {
    const l = virement([['epargne', undefined, { fromNewer: { inconnu: 1 } }]], [], MANUEL, MANUEL);
    expect(saisie(l, 'c', 'vacances')).toMatchObject({ ok: false, message: expect.stringContaining('version plus récente') });
    expect(saisie(l, 'c', 'epargne')).toMatchObject({ ok: true });
  });
});

describe('[niveau 4] #857, tour 3 : classer d’après le relevé', () => {
  it('[niveau 4] la tirelire que propose la catégorie ne remplace pas la répartition de l’autre ligne ; sans répartition, elle se pose', () => {
    for (const [debit, attendu] of [[[['epargne']], 'epargne 50000'], [[], 'vacances 50000']] as Array<[Part[], string]>) {
      const l = virement(debit, []);
      l.categories = [{ id: 'frais', name: 'Frais', nature: 'income', tirelireId: 'vacances' }];
      const { patch, bilan } = classerDapresFichier(l, [{ operationId: 'c', row: { suggestedCategory: 'Frais' } }]);
      expect(bilan.classified).toBe(1);
      expect(patch.subOperations).toMatchObject([{ operationId: 'c', categoryId: 'frais' }]);
      expect(lue(applyPatchToLedger(l, patch))).toBe(attendu);
    }
  });
});

describe('[niveau 4] #857, tour 2 : l’éditeur ouvert sur l’autre ligne (points 6 et 7)', () => {
  it('[niveau 4] enregistrer ce qu’il montre ne change aucun montant, ce que le débit laisse sans tirelire compris', () => {
    const cas: Part[][] = [
      [[undefined, 10000, { categoryId: 'frais' }], ['epargne']],
      [[undefined, 10000], ['epargne', 5000], ['vacances']],
      [['epargne', 40000]],
      [['epargne', 40000], [undefined]],
      [['epargne', 40000], [undefined, undefined, { categoryId: 'frais' }]],
    ];
    for (const debit of cas)
      for (const credit of [[], [[undefined, undefined, { categoryId: 'frais' }]]] as Part[][]) {
        const l = virement(debit, credit);
        const avant = lue(l);
        const patch = editDivision(l, 'c', divisionLevel(l, 'c')!.parts);
        const apres = applyPatchToLedger(l, patch);
        expect(lue(apres)).toBe(avant);
        expect(transferRepartitions(apres).get('c')!.carrierId).toBe('c');
        for (const t of apres.tirelires) expect(tirelireBalance(t, indexLedger(apres), '2026-12-31')).toBe(tirelireBalance(t, indexLedger(l), '2026-12-31'));
      }
  });
});
