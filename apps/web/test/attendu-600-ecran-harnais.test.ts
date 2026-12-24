// @vitest-environment jsdom
/**
 * Harnais d'audit de #600, à l'écran, sans navigateur (points 5 à 8) : un compte, un relevé qui s'arrête
 * avant une opération prévue dont la fenêtre est close à la date de lecture. Au cœur :
 * `packages/core/test/attendu-600-harnais.test.ts`. Les tests du codeur, déplacés ici ; les points 5, 7
 * et 8 à l'écran sont de l'auditeur.
 */
import { describe, expect, it } from 'vitest';
import { addDays, emptyLedger, euros, shortDate, type Ledger } from '@tirelire/core';
import { JOUR, allerAuBilan, app, cliquer, ecran, ouvrirLApplication, ouvrirLesSignaux, rendu, t, tous } from './ecran';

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

describe('#600 [niveau 3] au Bilan, le relevé et ce qu’il ne montre pas encore', () => {
  it('points 6 et 8 : « relevé importé jusqu’au », le nombre attendu, « Importer la suite » ; rien non reçu', async () => {
    await ouvrir(budget(true));
    expect(texte()).toContain(`relevé importé jusqu'au ${shortDate(DERNIER)}`);
    expect(texte()).toContain('1 opération prévue depuis, encore attendue');
    expect(tous('main h2').map(t)).not.toContain('Attendus, non reçus');
    // Ce n'est pas une alerte : ni couleur d'avertissement sur la ligne.
    for (const s of tous('main span.sub').filter((e) => /relevé importé|encore attendue/.test(t(e)))) expect(s.className).not.toMatch(/neg|warn/);
    expect(await cliquer('Importer la suite')).toBe(true);
    await rendu();
    expect(app.view).toBe('import');
  });

  it('point 6 : un compte sans opération importée n’en dit rien', async () => {
    await ouvrir(budget(false));
    expect(texte()).not.toContain('relevé importé');
    expect(texte()).not.toContain('Importer la suite');
  });

  it('points 5 et 7 : l’ordre permanent se dit « attendu : relevé importé jusqu’au », et « attendu » aux Flux prévus', async () => {
    const l = budget(true);
    l.accounts.push({ id: 'acc-livret', name: 'Livret', kind: 'epargne', openingBalance: 0, openingDate: addDays(JOUR, -60) });
    l.plannedFlows = [{ id: 'ordre', name: 'Virement Livret', kind: 'transfer', amount: -euros(100), accountId: 'acc-principal', counterpartAccountId: 'acc-livret', labelPattern: 'VIR LIVRET', periodicity: { interval: 1, unit: 'month', anchorDate: addDays(JOUR, -8) }, dateWindowDays: 3 }];
    await ouvrir(l);
    expect(texte()).toContain(`attendu : relevé importé jusqu'au ${shortDate(DERNIER)}`);
    expect(texte()).not.toContain(`attendu, jusqu'au ${shortDate(addDays(JOUR, -5))}`);
    expect(texte()).not.toContain('attendu, non reçu');
    expect(await ecran('Flux prévus')).toBe(true);
    await rendu();
    expect(texte()).toContain(`${shortDate(addDays(JOUR, -8))} : attendu`);
    expect(texte()).not.toContain('attendu, non reçu');
  });

  it('point 8 : l’historique en retard ne suppose plus qu’il ne s’est rien passé', async () => {
    const l = budget(true);
    l.operations[0]!.date = addDays(JOUR, -55);
    await ouvrirLApplication();
    await app.replaceWith(l);
    await rendu();
    await ouvrirLesSignaux(); // le détail d'un signal ne se lit qu'ouvert (#279)
    expect(t(document.body)).toContain('les opérations prévues depuis restent attendues');
    expect(t(document.body)).not.toContain('rien passé');
  });
});
