// @vitest-environment jsdom
/** Harnais d'audit de #951, à l'écran et sans navigateur : le Bilan dit l'opération arrivée hors de la fenêtre avec le message du cœur, et la rapproche cette fois seulement. Données inventées (D84). */
import { expect, it } from 'vitest';
import { emptyLedger, euros, readAlerts, type Ledger, type Operation } from '@tirelire/core';
import { allerAuBilan, app, cliquerExactement, fixerLeJour, ouvrirLApplication, projet, rendu, t, tous } from './ecran';

fixerLeJour('2026-10-31');

function cantine(): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte courant', kind: 'principal' });
  l.plannedFlows.push({ id: 'f', name: 'Cantine', kind: 'fixedCharge', accountId: 'acc-principal', amount: -euros(60), amountTolerance: { pct: 30 }, dateWindowDays: 5, labelPattern: 'CANTINE', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-10-05' } });
  const op = (id: string, date: string, amount: number, label: string): Operation => ({ id, accountId: 'acc-principal', origin: 'imported', date, label, normalizedLabel: label, amount, state: 'untreated' });
  l.operations.push(op('a', '2026-10-15', -euros(40.8), 'PRLV CANTINE'), op('b', '2026-10-18', -euros(60), 'CANTINE BIS'), op('c', '2026-10-31', -euros(1), 'ACHAT'));
  return l;
}
const lignes = () => tous('[data-hors-fenetre]').map(t);

it('[niveau 2] #951 · 1, 2, 7. le message du cœur, un geste par opération, et plus rien après', async () => {
  await ouvrirLApplication();
  await app.replaceWith(cantine());
  await rendu();
  await allerAuBilan('Où j’en suis');
  expect(tous('main h2').map(t)).not.toContain('Attendus, non reçus');
  const [a] = readAlerts(projet(), { today: app.asOf }, ['outsideWindow']);
  const plat = (s: string) => s.replace(/\s/g, ' ');
  expect(lignes().map(plat)).toEqual([plat(a!.message)]);
  expect(a!.options).toHaveLength(2);
  expect(await cliquerExactement(a!.options[0]!.label)).toBe(true);
  expect(projet().operations.find((o) => o.id === 'a')).toMatchObject({ plannedFlowId: 'f', plannedDate: '2026-10-05', oneOff: true });
  expect(lignes()).toEqual([]);
  expect(tous('main h2').map(t)).not.toContain('Attendus, non reçus');
});
