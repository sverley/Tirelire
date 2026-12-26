// @vitest-environment jsdom
/** Test du codeur de #577 : la question posée avant de supprimer une opération importée qu'une autre source rapproche. */
import { expect, it, vi } from 'vitest';
import type { Operation } from '@tirelire/core';
import { app, attendre, cliquer, ouvrirLApplication } from './ecran';

it('[niveau 4] #577 · 7. la première se dit « opération importée » ; celle du milieu pose la question ordinaire ; une saisie, la sienne', async () => {
  await ouvrirLApplication();
  // Après l’ouverture, qui recharge les modules : le même état que l’application.
  const { supprimerOperations } = await import('../src/lib/suppression');
  await cliquer('Charger l\'exemple');
  await attendre(() => app.ledger.accounts.some((a) => a.name === 'Livret A'), 'l’exemple');
  const op = (id: string, o: Partial<Operation> = {}) =>
    app.store.upsert('operations', { id, accountId: 'acc-principal', origin: 'imported', date: '2026-09-02', label: id, normalizedLabel: id.toUpperCase(), amount: -5420, state: 'locked', ...o });
  op('un');
  op('deux', { resumedOperationId: 'un' });
  op('trois', { resumedOperationId: 'deux' });
  op('saisie', { origin: 'manual' });
  op('banque', { resumedOperationId: 'saisie' });
  app.reload();
  const confirmer = vi.spyOn(window, 'confirm').mockReturnValue(false);
  for (const id of ['un', 'deux', 'saisie']) expect(supprimerOperations([id], 'Supprimer ?')).toBe(false);
  const [un, deux, saisie] = confirmer.mock.calls.map((c) => c[0]!);
  expect(un).toMatch(/^Cette opération importée est rapprochée de « deux » .*supprimer l’opération importée \?$/s);
  expect(deux).toBe('Supprimer ?');
  expect(saisie).toMatch(/^Cette saisie est rapprochée de « banque » .*supprimer la saisie \?$/s);
  confirmer.mockReturnValue(true);
  expect(supprimerOperations(['deux'], 'Supprimer ?')).toBe(true);
  expect(app.ledger.operations.find((o) => o.id === 'trois')!.resumedOperationId).toBe('un');
  confirmer.mockRestore();
});
