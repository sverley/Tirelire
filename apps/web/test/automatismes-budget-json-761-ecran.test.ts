// @vitest-environment jsdom
/** Le résumé de l'assistant et les automatismes (#761) : une règle déplacée au même numéro, et le Plan une fois les opérations reclassées. Tout est inventé (D84). */
import { expect, it } from 'vitest';
import { BUDGET_JSON_FORMAT, BUDGET_JSON_VERSION, MAIN_ACCOUNT_ID, planDuResume } from '@tirelire/core';
import { app, cliquer, fixerLeJour, ouvrirLApplication, projet, rendu, t } from './ecran';

fixerLeJour('2026-11-15');

it('[niveau 4] #761 · 3, 7 — au même numéro, le résumé dit devant quelle règle elle passe ; son Plan est celui d’après la validation', async () => {
  await ouvrirLApplication();
  const regle = (id: string, plus = {}) => ({ id, name: `Règle ${id}`, selection: { labelPattern: 'MARCHE' }, action: {}, ...plus });
  app.store.upsert('tirelires', { id: 'tir', name: 'Repas inventés', placement: [{ accountId: MAIN_ACCOUNT_ID, share: { kind: 'variable' } }], openingBalances: [], openingDate: '2026-01-01', rollover: { mode: 'unlimited' } } as never);
  app.store.upsert('categories', { id: 'c', name: 'Repas', nature: 'expense', tirelireId: 'tir' } as never);
  app.store.upsert('needs', { id: 'n', tirelireId: 'tir', kind: 'dueDate', name: 'Échéance inventée', priority: 1, amount: 1000, periodicity: { interval: 12, unit: 'month', anchorDate: '2026-12-10' } } as never);
  app.store.upsert('operations', { id: 'o', accountId: MAIN_ACCOUNT_ID, date: '2026-11-02', label: 'MARCHE', normalizedLabel: 'MARCHE', amount: -3000, state: 'untreated', origin: 'imported' } as never);
  app.store.upsert('automations', { ...regle('A'), rank: 'q' });
  app.store.upsert('automations', { ...regle('B'), rank: 'h' });
  app.reload();
  await rendu();
  expect(app.importerBudget(JSON.stringify({ format: BUDGET_JSON_FORMAT, version: BUDGET_JSON_VERSION, automations: [regle('N', { action: { categoryId: 'c' } }), regle('B'), regle('A')] })).ok).toBe(true);
  app.switchTab('more');
  app.go('wizard');
  await rendu();
  expect(t(document.querySelector('main .difference'))).toContain('place : après « Règle A » → avant « Règle A »');
  const vu = planDuResume(app.assistantValide, app.asOf, app.assistantPlan);
  expect(vu.manques.length).toBeGreaterThan(0);
  expect(planDuResume(app.assistantLedger, app.asOf).manques).toEqual([]);
  await cliquer('Valider mon budget');
  expect(planDuResume(projet(), app.asOf)).toEqual(vu);
});
