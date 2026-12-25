// @vitest-environment jsdom
/** #57 — « Train de vie à tenir » à l'écran : la section, son message, son geste. Exemple inventé (D84). */
import { describe, expect, it } from 'vitest';
import { emptyLedger, euros, type Ledger } from '@tirelire/core';
import { allerAuBilan, app, attendre, fixerLeJour, ouvrirLApplication, rendu, t, tous } from './ecran';

function courses(): Ledger {
  const l = emptyLedger({ periodStartDay: 1, orderRounding: euros(10) });
  l.accounts.push({ id: 'acc-principal', name: 'Courant', kind: 'principal', openingBalance: euros(9000), openingDate: '2025-01-01' });
  l.tirelires.push({ id: 'c', name: 'Courses', placement: [], openingBalances: [], openingDate: '2025-01-01' });
  l.needs.push({ id: 'n', tirelireId: 'c', kind: 'recurring', priority: 20, amount: euros(500), activeTo: '2026-07-31' });
  l.needs.push({ id: 'n2', tirelireId: 'c', kind: 'recurring', priority: 20, amount: euros(400), activeFrom: '2026-08-01' });
  const achat = (id: string, date: string, amount: number) => {
    l.operations.push({ id, accountId: 'acc-principal', origin: 'imported', date, label: 'ACHAT', normalizedLabel: 'ACHAT', amount: euros(amount), state: 'locked' });
    l.subOperations.push({ id: `s-${id}`, operationId: id, tirelireId: 'c', share: { kind: 'variable' } });
  };
  for (let m = 1; m <= 6; m++) achat(`a${m}`, `2026-0${m}-12`, -480);
  achat('dernier', '2026-07-10', -10);
  return l;
}

describe('[niveau 4] #57 · l’écran Bilan', () => {
  it('[niveau 4] la section, son message et « Modifier ce besoin »', async () => {
    fixerLeJour('2026-07-10');
    await ouvrirLApplication();
    await app.replaceWith(courses());
    await rendu();
    await allerAuBilan('À ajuster');
    await attendre(() => tous('[data-train-de-vie="c"]').length === 1, 'le point');
    expect(t(document.body)).toContain('Train de vie à tenir');
    expect(t(tous('[data-train-de-vie="c"]')[0])).toMatch(/80,00.€ de moins/);
    (tous('[data-train-de-vie="c"] button')[0] as HTMLButtonElement).click();
    await attendre(() => app.view === 'tirelires' && tous('[data-panneau-besoin="n2"]').length === 1, 'le besoin ouvert');
    expect(app.ledger.needs).toHaveLength(2);
  });
});
