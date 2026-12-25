// @vitest-environment jsdom
/** #844, retour de l'audit : un ordre trimestriel au rapport et au résumé de l'assistant, sans navigateur (points 10 et 11). */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Ledger } from '@tirelire/core';
import { allerA, app, etape, fixerLeJour, ouvrirLApplication, presser, rendu, rouvrirAuxComptes, t, tous } from './ecran';
import { LECTURE_844, ranges } from './ordres-844-donnees';

fixerLeJour(LECTURE_844);
window.scrollTo = (() => {}) as typeof window.scrollTo;
window.scrollBy = (() => {}) as typeof window.scrollBy;

/** « Taxe » vire 600 € par trimestre ; le budget lui demande 300 € par mois. */
function trimestriel(seul: boolean, garde: boolean): Ledger {
  const l = ranges([{ id: 'taxe', nom: 'Taxe', demande: 30000, vire: 60000, ...(garde ? { garde } : {}) }, ...(seul ? [] : [{ id: 'noel', nom: 'Noël', demande: 5000, vire: 5000 }])]);
  l.plannedFlows.find((f) => f.id === 'ordre-taxe')!.periodicity = { interval: 3, unit: 'month', anchorDate: '2026-01-01' };
  return l;
}
beforeEach(async () => {
  await ouvrirLApplication();
});

describe('[niveau 4] #844 · un ordre trimestriel se dit par virement et par mois', () => {
  for (const seul of [true, false]) for (const garde of [true, false]) {
    it(`${seul ? 'seul' : 'rangé'}, ${garde ? 'gardé' : 'à changer'}`, async () => {
      await app.replaceWith(trimestriel(seul, garde));
      await rendu();
      await allerA('Bilan');
      await presser(document.querySelector<HTMLElement>('.entree-rapport')!);
      await rendu();
      const carte = t(tous('[data-ordre="livret"]').find((c) => t(c).includes('Taxe')));
      expect(carte).toContain('le budget demande 900,00 € par virement, soit 300,00 € par mois');
      expect(carte).toContain(garde ? 'montant d’un virement, soit 200,00 € par mois' : 'de 600,00 € à 900,00 € par virement');
      if (!garde) expect(carte).toContain('Le budget demande 900,00 € par virement pour « Taxe »');
      expect(carte).toContain('Il finance, par mois : Taxe 300,00 €');

      await rouvrirAuxComptes();
      expect(await etape('Résumé')).toBe(true);
      const resume = t(document.querySelector('.card.ordre[data-ordre="ordre-taxe"]'));
      expect(resume).toContain(`Votre budget demande 900,00 € par virement, soit 300,00 € par mois, ${seul ? 'pour' : 'à cet ordre :'}`);
      if (!seul) {
        expect(resume).toContain(garde ? 'gardé tel quel, à surveiller : le budget demande 900,00 € par virement, soit 300,00 € par mois' : 'à passer à 900,00 € par virement chez la banque');
        expect(t(document.querySelector('.card.ordre[data-ordre="ordre-noel"]'))).toContain('Votre budget demande 50,00 € par période à cet ordre');
      }
    });
  }
});
