/**
 * Harnais d'audit de #533 — les tests du codeur retenus, au niveau 2 (les cas de D11 amendée), et deux
 * tests de niveau 1 de l'auditeur : « jamais d'office » (principe 4.4, I10) et I2 avec une proposition retenue.
 *
 * #533 — un virement reçu (ou émis) dont le libellé désigne un compte du foyer se propose comme virement
 * interne avec ce compte, jamais d'office ; en attendant le choix de l'utilisateur, les calculs retiennent
 * le compte le plus probable. Exemples inventés (D84, D89).
 */
import { describe, expect, it } from 'vitest';
import {
  accountBalance,
  applyPatchToLedger,
  componentsOnAccount,
  computeForecast,
  confirmTransferAccount,
  emptyLedger,
  euros,
  indexLedger,
  normalizeLabel,
  operationsToProcess,
  readAlerts,
  reviewCategories,
  runPipeline,
  settlementBalance,
  transferDoubts,
  unallocated,
  unallocatedAmount,
  withRetainedTransfers,
  type Account,
  type Ledger,
  type Operation,
  type PlannedFlow,
} from '../src/index.js';

const CC = 'acc-principal';
const CHARGES = 'acc-charges';
const LIVRET = 'acc-livret';
const MARIE = 'acc-marie';

function op(id: string, date: string, label: string, amount: number, over: Partial<Operation> = {}): Operation {
  return { id, accountId: CC, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'untreated', ...over };
}

function ordre(id: string, vers: string, motif: string, amount = -euros(500)): PlannedFlow {
  return {
    id,
    name: id,
    kind: 'transfer',
    accountId: CC,
    counterpartAccountId: vers,
    amount,
    labelPattern: motif,
    dateWindowDays: 3,
    periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' },
  };
}

function base(flows: PlannedFlow[], operations: Operation[], comptes: Partial<Record<string, Partial<Account>>> = {}): Ledger {
  const l = emptyLedger();
  const compte = (id: string, name: string, kind: Account['kind']): Account => ({ id, name, kind, openingBalance: 0, openingDate: '2025-12-31', ...comptes[id] });
  l.accounts.push(
    compte(CC, 'Compte principal', 'principal'),
    compte(CHARGES, 'Charges', 'courant'),
    compte(LIVRET, 'Livret A', 'epargne'),
    compte(MARIE, 'Compte de Marie', 'courant'),
  );
  l.accounts[0]!.openingBalance = euros(2000);
  l.plannedFlows.push(...flows);
  l.operations.push(...operations);
  return l;
}

/** Le grand livre après l'import : le pipeline appliqué, comme l'application le fait. */
function importe(l: Ledger): Ledger {
  let cur = l;
  runPipeline(l, '2025-12-01', '2026-12-31', (p) => (cur = applyPatchToLedger(cur, p)));
  return cur;
}

const aller = op('aller', '2026-01-01', 'VIR PERM POUR: M. DUPONT MOTIF: PROVISIONS CHARGES', -euros(500));
const retour = op('retour', '2026-01-14', 'VIR RECU DE: M. DUPONT MOTIF: EAU', euros(180));
const constat = () => importe(base([ordre('o-charges', CHARGES, 'PROVISIONS CHARGES')], [aller, retour]));

const doute = (l: Ledger, id: string) => transferDoubts(l).find((d) => d.operationId === id);

describe('#533 · A. ce qui désigne un compte du foyer', () => {
  it('[niveau 1] #533 · I10, principe 4.4 : rien ne s’écrit avant le geste — l’import ne désigne ni n’apparie le retour proposé, et lire les calculs ne modifie pas la base', () => {
    const cote = op('cote', '2026-01-13', 'VIR VERS COMPTE PRINCIPAL', -euros(180), { accountId: CHARGES });
    for (const l of [constat(), importe(base([ordre('o-charges', CHARGES, 'PROVISIONS CHARGES')], [aller, retour, cote]))]) {
      expect(doute(l, 'retour')!.retainedAccountId).toBe(CHARGES);
      for (const id of ['retour', ...(l.operations.some((o) => o.id === 'cote') ? ['cote'] : [])]) {
        const o = l.operations.find((x) => x.id === id)!;
        expect([o.state, o.transferAccountId, o.transferOperationId], id).toEqual(['untreated', undefined, undefined]);
      }
      const avant = structuredClone(l);
      const charges = l.accounts.find((a) => a.id === CHARGES)!;
      accountBalance(charges, l, '2026-01-31');
      unallocated(charges, l, indexLedger(l), '2026-01-31');
      computeForecast(l, { start: '2026-01-01', end: '2026-01-31', key: 'p', label: 'janvier' }, '2026-01-31');
      operationsToProcess(l, readAlerts(l, { today: '2026-01-31' }));
      withRetainedTransfers(l);
      expect(l).toEqual(avant);
    }
  });

  it('[niveau 2] le constat — la contrepartie DUPONT de l’aller vers Charges propose le retour depuis Charges, retenu, avec ses raisons, sans rien écrire (points 1, 2, 4)', () => {
    const l = constat();
    const r = l.operations.find((o) => o.id === 'retour')!;
    expect(r.state).toBe('untreated');
    expect(r.transferAccountId).toBeUndefined();
    const d = doute(l, 'retour')!;
    expect(d.retainedAccountId).toBe(CHARGES);
    expect(d.proposals.map((p) => [p.accountId, p.direction, p.retained])).toEqual([[CHARGES, 'depuis', true]]);
    expect(d.proposals[0]!.reasons).toEqual(['contrepartie DUPONT, comme les virements vers Charges', 'retenu dans les calculs en attendant votre choix']);
    // L'aller, reconnu par l'ordre, ne se propose pas.
    expect(doute(l, 'aller')).toBeUndefined();
  });

  it('[niveau 2] un numéro mémorisé (D18) cité dans le libellé désigne le compte, et l’emporte sur une contrepartie', () => {
    const l = importe(
      base([ordre('o-charges', CHARGES, 'PROVISIONS CHARGES')], [aller, op('r', '2026-02-10', 'VIR RECU DE: M. DUPONT CPTE 00012345678', euros(40))], {
        [LIVRET]: { accountNumber: 'FR76 3000 4000 0001 2345 678' },
      }),
    );
    const d = doute(l, 'r')!;
    expect(d.retainedAccountId).toBe(LIVRET);
    expect(d.proposals.map((p) => [p.accountId, p.retained, p.reasons[0]])).toEqual([
      [LIVRET, true, 'numéro du compte reconnu'],
      [CHARGES, false, 'contrepartie DUPONT, comme les virements vers Charges'],
    ]);
  });

  it('[niveau 2] point 2, premier exemple — deux comptes connaissent DUPONT : le retour se propose depuis les deux, aucun n’est retenu', () => {
    const l = importe(
      base(
        [ordre('o-charges', CHARGES, 'PROVISIONS CHARGES'), ordre('o-livret', LIVRET, 'EPARGNE LIVRET', -euros(100))],
        [aller, op('al', '2026-01-02', 'VIR PERM POUR: M. DUPONT MOTIF: EPARGNE LIVRET', -euros(100)), retour],
      ),
    );
    const d = doute(l, 'retour')!;
    expect(d.retainedAccountId).toBeUndefined();
    expect(d.proposals.map((p) => [p.accountId, p.retained]).sort()).toEqual([
      [CHARGES, false],
      [LIVRET, false],
    ]);
    // Rien de retenu : il compte comme aujourd'hui, sur son seul compte.
    expect(withRetainedTransfers(l).operations.find((o) => o.id === 'retour')!.transferAccountId).toBeUndefined();
  });

  it('[niveau 2] point 2, second exemple — la contrepartie la plus longue, connue par une désignation, l’emporte ; sans elle, le seul Livret A', () => {
    const flows = [ordre('o-livret', LIVRET, 'EPARGNE LIVRET', -euros(100))];
    const ops = [op('al', '2026-01-02', 'VIR PERM POUR: M. DUPONT MOTIF: EPARGNE LIVRET', -euros(100)), op('vi', '2026-03-10', 'VIR INST MME MARIE DUPONT', euros(60))];
    const sans = importe(base(flows, ops));
    expect(doute(sans, 'vi')!.proposals.map((p) => [p.accountId, p.retained])).toEqual([[LIVRET, true]]);
    const designee = op('vd', '2026-02-10', 'VIR INST MME MARIE DUPONT', euros(75), { state: 'locked', transferAccountId: MARIE });
    const avec = importe(base(flows, [...ops, designee]));
    const d = doute(avec, 'vi')!;
    expect(d.retainedAccountId).toBe(MARIE);
    expect(d.proposals.map((p) => [p.accountId, p.retained])).toEqual([
      [MARIE, true],
      [LIVRET, false],
    ]);
    expect(d.proposals[0]!.reasons[0]).toBe('contrepartie MME MARIE DUPONT, comme les virements depuis Compte de Marie');
  });

  it('[niveau 2] un débit qui désigne un compte du foyer, que l’ordre ne reconnaît pas, se propose comme virement vers lui (principe 13)', () => {
    const l = importe(base([ordre('o-charges', CHARGES, 'PROVISIONS CHARGES')], [aller, op('d', '2026-01-20', 'VIR POUR: M. DUPONT MOTIF: COMPLEMENT', -euros(70))]));
    const d = doute(l, 'd')!;
    expect(d.proposals.map((p) => [p.accountId, p.direction, p.retained])).toEqual([[CHARGES, 'vers', true]]);
    expect(accountBalance(l.accounts.find((a) => a.id === CHARGES)!, l, '2026-01-31')).toBe(euros(570));
  });

  it('[niveau 2] une opération classée par un automatisme ne se propose pas', () => {
    const l = base([ordre('o-charges', CHARGES, 'PROVISIONS CHARGES')], [aller, retour]);
    l.automations.push({ id: 'auto-eau', name: 'Eau', rank: 'a', selection: { labelPattern: 'EAU' }, action: { categoryId: 'cat-eau', state: 'reconcile' } } as Ledger['automations'][number]);
    l.categories.push({ id: 'cat-eau', name: 'Eau', nature: 'expense' } as Ledger['categories'][number]);
    const apres = importe(l);
    expect(apres.operations.find((o) => o.id === 'retour')!.state).not.toBe('untreated');
    expect(doute(apres, 'retour')).toBeUndefined();
  });

  it('[niveau 2] une opération seulement proposée ne fait connaître aucune contrepartie', () => {
    // Le retour de Charges est proposé ; un crédit de même contrepartie ne se propose pas depuis lui, il se propose depuis Charges.
    const l = constat();
    const autre = importe({ ...l, operations: [...l.operations, op('r2', '2026-02-14', 'VIR RECU DE: M. DUPONT MOTIF: GAZ', euros(50), { accountId: LIVRET })] });
    expect(doute(autre, 'r2')!.proposals.map((p) => p.accountId)).toEqual([CHARGES]);
    // Sans l'aller, rien ne fait connaître DUPONT : rien ne se propose.
    expect(transferDoubts(importe(base([], [retour])))).toEqual([]);
  });

  it('[niveau 2] confirmer — désignée, verrouillée, les autres propositions disparaissent (point 5)', () => {
    const l = importe(
      base(
        [ordre('o-charges', CHARGES, 'PROVISIONS CHARGES'), ordre('o-livret', LIVRET, 'EPARGNE LIVRET', -euros(100))],
        [aller, op('al', '2026-01-02', 'VIR PERM POUR: M. DUPONT MOTIF: EPARGNE LIVRET', -euros(100)), retour],
      ),
    );
    expect(confirmTransferAccount(l, 'retour', MARIE).operations).toEqual([]);
    const apres = applyPatchToLedger(l, confirmTransferAccount(l, 'retour', LIVRET));
    const r = apres.operations.find((o) => o.id === 'retour')!;
    expect([r.state, r.transferAccountId]).toEqual(['locked', LIVRET]);
    expect(doute(apres, 'retour')).toBeUndefined();
  });

  it('[niveau 2] l’autre côté déjà importé — rien ne s’ajoute sur le compte, et confirmer apparie les deux côtés (point 3)', () => {
    const cote = op('cote', '2026-01-13', 'VIR VERS COMPTE PRINCIPAL', -euros(180), { accountId: CHARGES });
    const l = importe(base([ordre('o-charges', CHARGES, 'PROVISIONS CHARGES')], [aller, retour, cote], { [CHARGES]: { openingBalance: euros(1000) } }));
    const d = doute(l, 'retour')!;
    expect(d.proposals[0]!.otherSideIds).toEqual(['cote']);
    expect(d.proposals[0]!.reasons).toContain('l’autre côté est déjà importé sur ce compte');
    const charges = l.accounts.find((a) => a.id === CHARGES)!;
    // Charges est importé : son solde ne bouge que par ses lignes (hypothèse tranchée, 21/12) — 1000 − 180,
    // le côté importé compté une seule fois ; ni l'aller sans ligne ni le retour n'y ajoutent rien.
    expect(accountBalance(charges, l, '2026-01-31')).toBe(euros(820));
    const lu = withRetainedTransfers(l).operations;
    expect(lu.find((o) => o.id === 'retour')!.transferOperationId).toBe('cote');
    expect(lu.find((o) => o.id === 'cote')!.transferOperationId).toBe('retour');
    const apres = applyPatchToLedger(l, confirmTransferAccount(l, 'retour', CHARGES));
    const [r, c] = ['retour', 'cote'].map((id) => apres.operations.find((o) => o.id === id)!);
    expect([r!.state, r!.transferOperationId, c!.state, c!.transferOperationId]).toEqual(['locked', 'cote', 'locked', 'retour']);
    expect(accountBalance(charges, apres, '2026-01-31')).toBe(euros(820));
  });
});

describe('#533 · B. en attendant, les calculs retiennent le plus probable', () => {
  it('[niveau 2] le constat — le solde de Charges au 14 baisse de 180, son non affecté aussi, et le crédit ne compte pas parmi les recettes (points 6, 7)', () => {
    const l = constat();
    const charges = l.accounts.find((a) => a.id === CHARGES)!;
    expect(accountBalance(charges, l, '2026-01-13')).toBe(euros(500));
    expect(accountBalance(charges, l, '2026-01-14')).toBe(euros(320));
    expect(unallocated(charges, l, indexLedger(l), '2026-01-14')).toBe(euros(320));
    // Le même grand livre, le retour classé en recette par l'utilisateur : Charges garde 500.
    const classe: Ledger = { ...l, operations: l.operations.map((o) => (o.id === 'retour' ? { ...o, state: 'locked' as const } : o)) };
    expect(accountBalance(charges, classe, '2026-01-14')).toBe(euros(500));
    // Le solde prévu suit (sans opération future, il vaut le solde réel).
    const f = computeForecast(l, { start: '2026-01-01', end: '2026-01-31', key: 'p', label: 'janvier' }, '2026-01-31');
    expect(f.accounts.find((a) => a.id === CHARGES)!.end).toBe(euros(320));
    // Ni recette ni dépense dans le bilan.
    l.categories.push({ id: 'cat-rev', name: 'Revenus', nature: 'income' } as Ledger['categories'][number]);
    const bilan = reviewCategories(l, [{ start: '2026-01-01', end: '2026-01-31', key: 'p', label: 'janvier' }] as never);
    expect(bilan.flatMap((c) => c.periods).reduce((s, p) => s + p.count, 0)).toBe(0);
    // Les calculs le lisent comme un virement depuis Charges : le bilan l'écarte des recettes et des dépenses.
    expect(indexLedger(l).operationsById.get('retour')!.transferAccountId).toBe(CHARGES);
    // Rien ne s'écrit.
    expect(l.operations.find((o) => o.id === 'retour')!.transferAccountId).toBeUndefined();
  });

  it('[niveau 2] un compte tiers proposé pèse, en attendant, sur son solde à régler (D04)', () => {
    const l = constat();
    const tiers: Ledger = { ...l, accounts: l.accounts.map((a) => (a.id === CHARGES ? { ...a, kind: 'tiers' as Account['kind'] } : a)) };
    const t = tiers.accounts.find((a) => a.id === CHARGES)!;
    // −500 (l'aller règle) puis +180 (le retour, reçu de lui).
    expect(settlementBalance(t, tiers, indexLedger(tiers), '2026-01-31')).toBe(-euros(320));
  });

  it('[niveau 1] #533 · I2 : avec une proposition retenue, le solde de chaque compte égale ses tirelires plus son non affecté, compté opération par opération, à chaque date', () => {
    // Le non affecté se compte ici sans passer par le solde (`unallocated` vaut solde − composantes) :
    // l'ouverture, la part sans tirelire de chaque opération du compte, moins celle de chaque virement
    // qui y arrive sans y avoir sa propre ligne (D88), sur les opérations telles que les calculs les lisent.
    const l = constat();
    l.tirelires.push({ id: 'env-eau', name: 'Eau', openingBalances: [], openingDate: '2025-12-31', placement: [{ accountId: CHARGES, share: { kind: 'variable' } }] } as never);
    const ventile: Ledger = { ...l, subOperations: [...l.subOperations, { id: 's1', operationId: 'aller', share: { kind: 'variable' }, tirelireId: 'env-eau' }] };
    const idx = indexLedger(ventile);
    const lues = withRetainedTransfers(ventile).operations;
    const charges = ventile.accounts.find((a) => a.id === CHARGES)!;
    // Au 14 : Charges a reçu 500 (dans Eau) et rendu 180 (sans tirelire) : 320 = 500 + (−180).
    expect([accountBalance(charges, ventile, '2026-01-14'), componentsOnAccount(charges, idx, '2026-01-14')]).toEqual([euros(320), euros(500)]);
    for (const a of ventile.accounts)
      for (let j = 1; j <= 31; j++) {
        const d = `2026-01-${String(j).padStart(2, '0')}`;
        let nonAffecte = a.openingBalance!;
        for (const o of lues) {
          if (o.date > d || o.date < a.openingDate!) continue;
          if (o.accountId === a.id) nonAffecte += unallocatedAmount(o, idx);
          else if (o.transferAccountId === a.id && !o.transferOperationId) nonAffecte -= unallocatedAmount(o, idx);
        }
        expect(accountBalance(a, ventile, d), `${a.id} ${d}`).toBe(componentsOnAccount(a, idx, d) + nonAffecte);
      }
  });
});

describe('#533 · C. les alertes et la liste à traiter', () => {
  it('[niveau 2] readAlerts nomme l’opération, chaque compte proposé avec ses raisons, et le compte retenu ; operationsToProcess la porte (point 9)', () => {
    const l = constat();
    const alertes = readAlerts(l, { today: '2026-01-31' }, ['transferAccountProposal', 'untreatedOperations']);
    const a = alertes.find((x) => x.code === 'transferAccountProposal')!;
    expect(a).toMatchObject({
      operationId: 'retour',
      operation: { id: 'retour', label: retour.label, amount: euros(180) },
      retainedAccountId: CHARGES,
      options: [{ accountId: CHARGES, accountName: 'Charges', direction: 'depuis', retained: true }],
    });
    expect(a.message).toMatch(/virement depuis « Charges »/);
    const ligne = operationsToProcess(l, alertes).find((x) => x.operation.id === 'retour')!;
    expect(ligne.transferAccounts?.operationId).toBe('retour');
  });

  it('[niveau 2] le rapport d’import compte les propositions (point 10)', () => {
    let cur = base([ordre('o-charges', CHARGES, 'PROVISIONS CHARGES')], [aller, retour]);
    const rapport = runPipeline(cur, '2025-12-01', '2026-12-31', (p) => (cur = applyPatchToLedger(cur, p)));
    expect(rapport.transferAccountProposals).toBe(1);
  });
});

describe('#533 · D. le second compte importé plus tard', () => {
  it('[niveau 2] un retour désigné depuis Charges, puis le relevé de Charges : les deux côtés s’apparient d’office, et le virement ne compte qu’une fois (point 11)', () => {
    const l = constat();
    const designe = applyPatchToLedger(l, confirmTransferAccount(l, 'retour', CHARGES));
    const charges = designe.accounts.find((a) => a.id === CHARGES)!;
    expect(accountBalance(charges, designe, '2026-01-31')).toBe(euros(320));
    const releve = importe({ ...designe, operations: [...designe.operations, op('cote', '2026-01-14', 'VIR VERS COMPTE PRINCIPAL', -euros(180), { accountId: CHARGES })] });
    const c = releve.operations.find((o) => o.id === 'cote')!;
    expect(c.transferOperationId).toBe('retour');
    // Charges désormais importé : ses seules lignes comptent (hypothèse tranchée, 21/12) ; le retour, une fois.
    expect(accountBalance(charges, releve, '2026-01-31')).toBe(-euros(180));
  });

  it('[niveau 2] un retour seulement proposé, puis le relevé de Charges : le point 3 s’applique', () => {
    const l = constat();
    const releve = importe({ ...l, operations: [...l.operations, op('cote', '2026-01-14', 'VIR VERS COMPTE PRINCIPAL', -euros(180), { accountId: CHARGES })] });
    expect(doute(releve, 'retour')!.proposals[0]!.otherSideIds).toEqual(['cote']);
    expect(accountBalance(releve.accounts.find((a) => a.id === CHARGES)!, releve, '2026-01-31')).toBe(-euros(180));
  });

  it('[niveau 2] un virement désigné vers un compte importé dont la ligne n’est pas reliée : le solde de ce compte reste celui de ses lignes (hypothèse tranchée, 21/12)', () => {
    // L'exemple de la question au porteur : 100 € désignés de A vers B le 10, le crédit de B importé le 13,
    // hors des deux jours, non relié. La banque dit 100 € sur B ; l'application aussi, et non 200 €.
    const l = emptyLedger();
    for (const id of ['a', 'b']) l.accounts.push({ id, name: id, kind: 'principal', openingBalance: 0, openingDate: '2025-12-31' });
    l.operations.push(op('vir', '2026-01-10', 'VIR VERS B', -euros(100), { accountId: 'a', state: 'locked', transferAccountId: 'b' }));
    l.operations.push(op('credit', '2026-01-13', 'VIR DE A', euros(100), { accountId: 'b', state: 'locked' }));
    const b = l.accounts.find((a) => a.id === 'b')!;
    expect(accountBalance(b, l, '2026-01-31')).toBe(euros(100));
    const f = computeForecast(l, { start: '2026-01-01', end: '2026-01-31', key: 'p', label: 'janvier' }, '2026-01-31');
    expect(f.accounts.find((a) => a.id === 'b')!.end).toBe(euros(100));
  });
});
