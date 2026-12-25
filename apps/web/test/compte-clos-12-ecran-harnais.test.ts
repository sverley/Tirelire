// @vitest-environment jsdom
/**
 * Harnais d'audit de #12 — un compte clos au Plan et dans « À ajuster », sans navigateur. Au cœur :
 * `packages/core/test/compte-clos-12-harnais.test.ts`. Les tests du codeur, déplacés ici. Foyer inventé (D84).
 */
import { beforeEach, expect, it } from 'vitest';
import { MAIN_ACCOUNT_ID, accountBalance, alive, closedAccountRemainders, emptyLedger, euros, readPlanScreenWarnings, type Ledger } from '@tirelire/core';
import { allerA, allerAuBilan, app, fixerLeJour, ouvrirLApplication, presser, projet, rendu, t, tous } from './ecran';

const LU = '2026-10-12';
fixerLeJour(LU);
window.scrollTo = (() => {}) as typeof window.scrollTo;
window.scrollBy = (() => {}) as typeof window.scrollBy;

function foyer(): Ledger {
  const periodicity = { interval: 1, unit: 'month' as const, anchorDate: '2026-01-05' };
  const l = emptyLedger({ periodStartDay: 1, transferThreshold: 0 });
  l.accounts.push(
    { id: MAIN_ACCOUNT_ID, name: 'Compte principal', kind: 'principal', openingBalance: euros(5000), openingDate: '2026-01-01' },
    { id: 'livret', name: 'Livret', kind: 'epargne', openingBalance: euros(620), openingDate: '2026-01-01', activeTo: '2026-09-30' },
    { id: 'tiers', name: 'Compte de Zoé', kind: 'courant', tracksSettlement: true, activeTo: '2026-09-30' },
  );
  l.tirelires.push({ id: 'vac', name: 'Vacances', placement: [{ accountId: 'livret', share: { kind: 'variable' } }], openingBalances: [{ accountId: 'livret', amount: euros(500) }], openingDate: '2026-01-01' });
  l.needs.push({ id: 'n-vac', tirelireId: 'vac', kind: 'goal', monthlyAmount: euros(100), priority: 10 });
  l.plannedFlows.push(
    { id: 'salaire', name: 'Salaire', kind: 'income', amount: euros(3000), accountId: MAIN_ACCOUNT_ID, periodicity, dateWindowDays: 5 },
    { id: 'assurance', name: 'Assurance', kind: 'fixedCharge', amount: -euros(40), accountId: 'livret', periodicity, dateWindowDays: 5 },
    { id: 'ordre', name: 'Virement Livret', kind: 'transfer', amount: -euros(140), accountId: MAIN_ACCOUNT_ID, counterpartAccountId: 'livret', periodicity, dateWindowDays: 5 },
    { id: 'futur', name: 'Vers Livret plus tard', kind: 'transfer', amount: -euros(10), accountId: MAIN_ACCOUNT_ID, counterpartAccountId: 'livret', periodicity, dateWindowDays: 5, activeFrom: '2027-01-01' },
  );
  l.operations.push({ id: 'z', accountId: 'tiers', date: '2026-09-05', amount: -euros(80), label: 'Achat', normalizedLabel: 'ACHAT', origin: 'manual', state: 'locked' });
  return l;
}
const net = (s: string) => s.replace(/\s+/g, ' ');
const bouton = (nom: string) => tous<HTMLButtonElement>('main button').find((b) => b.getAttribute('aria-label') === nom)!;
const revenir = async () => presser(tous('main a').find((a) => t(a).startsWith('‹'))!);

beforeEach(async () => {
  await ouvrirLApplication();
  await app.replaceWith(foyer());
  await rendu();
});

it('[niveau 2] points 3 et 4 : le Plan dit chaque ligne, et son bouton ouvre la ligne à corriger, sans rien écrire', async () => {
  await allerA('Plan');
  const avant = JSON.stringify(projet());
  expect(tous('main .avertissement .texte').map((x) => t(x))).toEqual(readPlanScreenWarnings(foyer(), LU).map((a) => net(a.message)));
  expect(tous('main [data-compte-plan]').map((c) => t(c.querySelector('.sub')))).toEqual([expect.stringContaining('compte clos le 30 septembre 2026 : le budget n’y demande rien')]);
  await presser(bouton('Modifier son placement : « Vacances »'));
  const panneau = tous('main [data-panneau-tirelire="vac"]')[0]!;
  expect(panneau.contains(document.activeElement)).toBe(true);
  await revenir();
  // Livret clos, le compte principal est le seul ouvert : la ligne offre quand même de changer de compte.
  await presser(bouton('Modifier ce flux : « Assurance »'));
  expect(document.activeElement).toBe(tous('main [data-flux="assurance"] select.cpt')[0]);
  await revenir();
  await presser(bouton('Modifier ce flux : « Vers Livret plus tard »'));
  expect(tous('main .titre-panneau').map((x) => t(x))).toContain('Modifier le flux — Vers Livret plus tard');
  expect(JSON.stringify(projet())).toBe(avant);
});

it('[niveau 0] points 8, 9 et 11 : « À ajuster » dit ce que le geste écrira, l’écrit, et le point disparaît ; le compte tiers s’ouvre', async () => {
  await allerAuBilan('À ajuster');
  const points = () => tous('main [data-compte-clos]').map((x) => x.dataset['compteClos']);
  expect(points()).toEqual(['tiers', 'livret']);
  const [reste] = closedAccountRemainders(foyer(), LU);
  expect(tous('main .warnings > div').map((x) => t(x))[1]).toContain(net(reste!.message));
  expect(alive(projet().operations)).toHaveLength(1);
  await presser(bouton('Enregistrer le virement de fermeture : « Livret »'));
  expect(points()).toEqual(['tiers']);
  const l = projet();
  expect(alive(l.operations).filter((o) => o.transferAccountId)).toMatchObject([{ amount: -euros(620), date: '2026-09-30', origin: 'manual' }]);
  expect(accountBalance(l.accounts.find((a) => a.id === 'livret')!, l, LU)).toBe(0);
  await presser(bouton('Ouvrir le compte : « Compte de Zoé »'));
  expect(tous('main .titre-panneau').map((x) => t(x))).toContain('Modifier le compte — Compte de Zoé');
});
