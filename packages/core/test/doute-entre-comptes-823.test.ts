/**
 * Test du codeur, tour 2 de #823 : la répartition se lit sur une partie du grand livre (point 15), avec les doutes de
 * tout le grand livre. Un crédit que son libellé rapproche autant de deux comptes n'est compté sur aucun (#533) :
 * il ne change pas ce qui se propose, même si un seul de ces comptes est lu. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { transferDoubts, transferSplits, type Ledger, type Operation } from '../src/index.js';
import { livre, op, ordre } from './virement-cumule-817.js';

const virement = (id: string, date: string, amount: number, compte: string, label: string): Operation => op(id, date, amount, 'acc-principal', label, { state: 'locked', transferAccountId: compte });
const douteux = op('douteux', '2026-10-08', 4000, 'acc-principal', 'VIR INST DE: CAMILLE EXEMPLE');

const lire = (...plus: Operation[]): Ledger => {
  const l = livre([
    op('aout', '2026-08-03', -25000),
    virement('libre', '2026-10-05', -10000, 'livret', 'VIREMENT EPARGNE LIBRE'),
    virement('connu-livret', '2026-09-10', 100, 'livret', 'VIR INST DE: CAMILLE EXEMPLE'),
    virement('connu-joint', '2026-09-11', 100, 'joint', 'VIR INST DE: CAMILLE EXEMPLE'),
    op('retour', '2026-10-12', 16000, 'acc-principal', 'RETOUR LIVRET', { state: 'reconciled', transferAccountId: 'livret' }),
    ...plus,
  ], [ordre()]);
  return { ...l, accounts: [...l.accounts, { id: 'joint', name: 'Compte joint', kind: 'courant', openingBalance: 0, openingDate: '2026-08-01' }] };
};

describe('[niveau 4] #823 · tour 2 : le doute entre deux comptes', () => {
  it('un crédit que rien ne départage entre deux comptes ne change pas la répartition d’un retour de l’un d’eux', () => {
    const avec = lire(douteux);
    expect(transferDoubts(avec).map((d) => [d.operationId, d.retainedAccountId, d.proposals.length])).toEqual([['douteux', undefined, 2]]);
    const attendues = transferSplits(lire(), '2026-10-22');
    expect(attendues.some((x) => x.takenBack!.fromUnallocated > 0)).toBe(true);
    expect(transferSplits(avec, '2026-10-22')).toEqual(attendues);
  });
});
