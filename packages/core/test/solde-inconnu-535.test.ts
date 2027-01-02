/**
 * Tests du codeur de #535 — « un compte dont l'application ne connaît pas le solde : rien ne se tire
 * du réel sur lui ». Cas inventé du point 7 (D84) : un compte principal saisi au 31/12/2025, six mois
 * de relevés importés, un virement mensuel de 150 € vers un « Livret » dont ni le solde n'est saisi ni
 * une opération importée, rapproché d'un ordre permanent ventilé sur la tirelire « Travaux ».
 *
 * Les tests qui tranchent le « Fait quand » sont passés dans le harnais d'audit,
 * `solde-inconnu-535-harnais.test.ts` ; restent ici, au niveau 4, ceux qu'il ne retient pas.
 */
import { describe, expect, it } from 'vitest';
import {
  defaultMainAccount,
  ecrireBudgetJson,
  emptyLedger,
  euros,
  hasOpeningBalance,
  lireBudgetJson,
  normalizeLabel,
  BUDGET_JSON_VERSION,
  FORMAT_VERSION,
  type Account,
  type Ledger,
  type Operation,
  type PlannedFlow,
} from '../src/index.js';

const PRINCIPAL = 'acc-principal';
const LIVRET = 'acc-livret';
const TRAVAUX = 'env-travaux';
const LIBELLE = 'VIR PERMANENT LIVRET';

const ORDRE: PlannedFlow = {
  id: 'flow-livret',
  name: 'Virement Livret',
  kind: 'transfer',
  amount: euros(-150),
  accountId: PRINCIPAL,
  counterpartAccountId: LIVRET,
  periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-05' },
  dateWindowDays: 3,
  labelPattern: 'LIVRET',
  action: { allocation: [{ tirelireId: TRAVAUX, share: { kind: 'fixed', amount: euros(-150) } }] },
};

function virement(mois: number): { op: Operation; part: Ledger['subOperations'][number] } {
  const date = `2026-0${mois}-05`;
  const id = `op-vir-${mois}`;
  return {
    op: {
      id,
      accountId: PRINCIPAL,
      origin: 'imported',
      date,
      label: LIBELLE,
      normalizedLabel: normalizeLabel(LIBELLE),
      amount: euros(-150),
      state: 'reconciled',
      plannedFlowId: ORDRE.id,
      plannedDate: date,
      transferAccountId: LIVRET,
    },
    part: { id: `${id}:part-0`, operationId: id, tirelireId: TRAVAUX, share: { kind: 'fixed', amount: euros(-150) } },
  };
}

/** Le cas du point 7 ; `livret` remplace ce que le compte « Livret » porte de son solde initial. */
function cas(livret: Partial<Pick<Account, 'openingBalance' | 'openingDate'>> = {}): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ ...defaultMainAccount(), openingBalance: euros(5000), openingDate: '2025-12-31' }, { id: LIVRET, name: 'Livret', kind: 'epargne', ...livret });
  l.tirelires.push({ id: TRAVAUX, name: 'Travaux', placement: [{ accountId: LIVRET, share: { kind: 'variable' } }], openingBalances: [{ accountId: LIVRET, amount: euros(2000) }], openingDate: '2026-01-01' });
  l.needs.push({ id: 'need-travaux', tirelireId: TRAVAUX, kind: 'recurring', amount: euros(400), periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, priority: 20 });
  l.plannedFlows.push(
    { id: 'flow-salaire', name: 'Salaire', kind: 'income', amount: euros(3000), accountId: PRINCIPAL, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, dateWindowDays: 3 },
    ORDRE,
  );
  for (let m = 1; m <= 6; m++) {
    const { op, part } = virement(m);
    l.operations.push(op);
    l.subOperations.push(part);
  }
  return l;
}

const SAISI = { openingBalance: euros(2000), openingDate: '2025-12-31' };

describe('[niveau 4] #535 · points 2, 8 et 9. le solde initial non saisi, dans les formats', () => {
  it('[niveau 4] le compte principal naît sans solde saisi', () => {
    expect(hasOpeningBalance(defaultMainAccount())).toBe(false);
  });

  it('[niveau 4] le budget JSON est passé à la version 7, puis 8 (#513), 9 (#680), 10 (#756), 11 (#761) et 12 (#1052), le fichier à la version 10, puis 11 (#513), 12 (#671), 13 (#630), 14 (#680, #748), 15 (#756), 16 (#487, #577, #578), 17 (#43), 18 (#1026), 19 (#1052) et 20 (#1098)', () => {
    expect(BUDGET_JSON_VERSION).toBe(12);
    expect(FORMAT_VERSION).toBe(20);
  });

  it('[niveau 4] la version 10 du budget JSON est refusée en le disant', () => {
    const json = { ...(ecrireBudgetJson(cas(SAISI)) as Record<string, unknown>), version: 10 };
    const r = lireBudgetJson(json);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/version/);
  });
});
