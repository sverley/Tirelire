/** Des données inventées (D84) pour le harnais de #1027 : ce que l'exemple n'a pas, des listes longues et des virements entre comptes à confirmer. */
import type { Ledger } from '@tirelire/core';
import { app, allerA, rendu } from './ecran';
import { JOUR, tousLesBlocs } from './rapport-629-donnees';
import { operation } from '../../../packages/core/test/rapport-628-foyer.js';

/** Tous les blocs du rapport, `virements` paires en plus de celle qu'ils ont déjà vers la réserve — une vers le livret, une de la réserve, les autres vers elle —, et `echeances` échéances. */
export function fourni(virements = 6, echeances = 6): Ledger {
  const l = tousLesBlocs();
  for (let i = 1; i <= virements; i++) {
    const [de, vers] = i === 1 ? ['acc-principal', 'livret'] : i === 2 ? ['reserve', 'acc-principal'] : ['acc-principal', 'reserve'];
    l.operations.push(
      operation(`vd-${i}`, '2031-05-08', -(5100 + i), { accountId: de!, state: 'untreated', label: 'VIREMENT' }),
      operation(`vc-${i}`, '2031-05-09', 5100 + i, { accountId: vers!, state: 'untreated', label: 'VIREMENT' }),
    );
  }
  for (let i = 1; i <= echeances; i++)
    l.needs.push({ id: `ech-${i}`, tirelireId: 'voiture', kind: 'dueDate', name: `Échéance ${i}`, amount: 1000 * i, periodicity: { interval: 12, unit: 'month', anchorDate: `2031-1${i % 3}-1${i}` }, priority: 50 + i });
  return l;
}

/** Ce projet, lu à cette date, le rapport ouvert. */
export async function lireLeRapport(l: Ledger, jour = JOUR): Promise<void> {
  await app.replaceWith(l);
  app.asOf = jour;
  await rendu();
  await allerA('Bilan');
}
