// @vitest-environment jsdom
/**
 * Harnais d'audit de #28 — point 6, à l'écran : la carte du Plan et son panneau disent le premier virement
 * quand il est reporté. Au cœur : `packages/core/test/ordre-nouveau-28-harnais.test.ts`. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { exampleLedger, normalizeLabel, type Ledger, type Operation } from '@tirelire/core';
import { allerA, app, attendre, cliquerExactement, ouvrirLApplication, rendu, t, tous } from './ecran';

const op = (id: string, date: string, amount: number): Operation => ({ id, accountId: 'acc-principal', origin: 'imported', date, label: 'VIR SEPA 0042', normalizedLabel: normalizeLabel('VIR SEPA 0042'), amount, state: 'untreated' });
const sans = (...ops: Operation[]): Ledger => {
  const l = exampleLedger();
  return { ...l, plannedFlows: l.plannedFlows.filter((f) => f.id !== 'flow-vir-livret'), operations: ops };
};
const carte = () => tous('[data-compte-plan="acc-livret"]')[0]!;
const texte = () => tous('[data-compte-plan="acc-livret"] .premier-virement').map(t).join(' | ');

async function ouvrir(l: Ledger) {
  await ouvrirLApplication();
  await app.replaceWith(l);
  app.asOf = '2026-09-20';
  await rendu();
  await allerA('Plan');
  await attendre(() => !!carte(), 'la carte du Livret A');
}

describe('[niveau 1] #28 · le Plan dit le premier virement d’un ordre nouveau', () => {
  it('reporté : la carte le dit, le panneau aussi quand la date change à son montant', async () => {
    // Un débit du 28 août à 900 € : ce ne peut être le virement de 660 €, mais bien celui de 900 €.
    await ouvrir(sans(op('a', '2026-08-28', -90000), op('b', '2026-09-19', -1200)));
    expect(texte()).toContain('Premier virement attendu le 28 sept. 2026 : le relevé ne montre pas celui du 28 août 2026.');
    await cliquerExactement('Modifier avant d’enregistrer');
    await rendu();
    expect(tous('.panneau-ventilation .premier-virement')).toHaveLength(0);
    const montant = carte().querySelector<HTMLInputElement>('.panneau-ventilation input')!;
    montant.value = '900';
    montant.dispatchEvent(new Event('input', { bubbles: true }));
    await rendu();
    expect(t(carte().querySelector('.panneau-ventilation .premier-virement'))).toContain('Premier virement attendu le 28 août 2026');
  });

  it('non reporté : rien de plus', async () => {
    await ouvrir(sans(op('b', '2026-09-01', -1200)));
    expect(texte()).toBe('');
  });
});
