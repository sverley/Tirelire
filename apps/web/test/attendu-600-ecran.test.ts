// @vitest-environment jsdom
/**
 * #600, à l'écran, sans navigateur (points 6 à 8) : un compte, un relevé qui s'arrête avant une opération
 * prévue dont la fenêtre est close à la date de lecture.
 */
import { describe, expect, it } from 'vitest';
import { addDays, emptyLedger, euros, shortDate, type Ledger } from '@tirelire/core';
import { JOUR, allerAuBilan, app, cliquer, ouvrirLApplication, rendu, t, tous } from './ecran';

const DERNIER = addDays(JOUR, -20);

function budget(avecImport: boolean): Ledger {
  const l = emptyLedger({ periodStartDay: 1 });
  l.accounts.push({ id: 'acc-principal', name: 'Compte principal', kind: 'principal', openingBalance: euros(1000), openingDate: addDays(JOUR, -60) });
  l.tirelires.push({ id: 'ti', name: 'Courses', placement: [], openingBalances: [], openingDate: addDays(JOUR, -60) });
  l.needs.push({ id: 'b', tirelireId: 'ti', kind: 'recurring', amount: euros(100), periodicity: { interval: 1, unit: 'month', anchorDate: JOUR }, priority: 30 } as never);
  l.plannedFlows.push({ id: 'loyer', name: 'Loyer', kind: 'fixedCharge', amount: -euros(900), accountId: 'acc-principal', periodicity: { interval: 1, unit: 'month', anchorDate: addDays(JOUR, -8) }, dateWindowDays: 3 });
  if (avecImport) l.operations.push({ id: 'o', accountId: 'acc-principal', origin: 'imported', date: DERNIER, label: 'CB', normalizedLabel: 'CB', amount: -500, state: 'untreated' });
  return l;
}

async function ouvrir(l: Ledger) {
  await ouvrirLApplication();
  await app.replaceWith(l);
  await allerAuBilan('Où j’en suis');
  await rendu();
}
const texte = () => t(document.querySelector('main'));

describe('#600 [niveau 4] au Bilan, le relevé et ce qu’il ne montre pas encore', () => {
  it('points 6 et 8 : « relevé importé jusqu’au », le nombre attendu, « Importer la suite » ; rien non reçu', async () => {
    await ouvrir(budget(true));
    expect(texte()).toContain(`relevé importé jusqu'au ${shortDate(DERNIER)}`);
    expect(texte()).toContain('1 opération prévue depuis, encore attendue');
    expect(tous('main h2').map(t)).not.toContain('Attendus, non reçus');
    expect(await cliquer('Importer la suite')).toBe(true);
    await rendu();
    expect(app.view).toBe('import');
  });

  it('point 6 : un compte sans opération importée n’en dit rien', async () => {
    await ouvrir(budget(false));
    expect(texte()).not.toContain('relevé importé');
    expect(texte()).not.toContain('Importer la suite');
  });
});
