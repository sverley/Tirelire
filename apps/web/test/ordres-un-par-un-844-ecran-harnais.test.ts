// @vitest-environment jsdom
/**
 * Harnais d'audit de #844, à l'écran, sans navigateur : la carte d'un compte à plusieurs ordres, ses gestes ordre par ordre, l'avertissement
 * qui y mène, et la tirelire dans aucun ordre. Niveau 0 : un geste n'écrit que son ordre.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Ledger } from '@tirelire/core';
import { allerA, app, etape, fixerLeJour, ouvrirLApplication, presser, projet, rendu, rouvrirAuxComptes, t, tous } from './ecran';
import { LECTURE_844, ranges } from './ordres-844-donnees';

fixerLeJour(LECTURE_844);
window.scrollTo = (() => {}) as typeof window.scrollTo;
window.scrollBy = (() => {}) as typeof window.scrollBy;
window.confirm = () => true;

const constat1 = () => ranges([{ id: 'taxe', nom: 'Taxe', demande: 14000, vire: 10000 }, { id: 'vacances', nom: 'Vacances', demande: 16000, vire: 20000 }]);
const bloc = (id: string) => document.querySelector<HTMLElement>(`[data-ordre-plan="ordre-${id}"]`)!;
const boutons = (e: ParentNode) => tous('.actions button', e).map(t);
const bouton = (e: ParentNode, texte: string) => tous('.actions button', e).find((b) => t(b) === texte)!;
const flux = (id: string) => projet().plannedFlows.find((f) => f.id === `ordre-${id}`)!;
async function poser(l: Ledger) {
  await app.replaceWith(l);
  await rendu();
  await allerA('Plan');
}
/** « Taxe » vire 600 € par trimestre ; le budget lui demande 300 € par période. */
function trimestriel(seul: boolean, garde: boolean): Ledger {
  const l = ranges([{ id: 'taxe', nom: 'Taxe', demande: 30000, vire: 60000, ...(garde ? { garde } : {}) }, ...(seul ? [] : [{ id: 'noel', nom: 'Noël', demande: 5000, vire: 5000 }])]);
  l.plannedFlows.find((f) => f.id === 'ordre-taxe')!.periodicity = { interval: 3, unit: 'month', anchorDate: '2026-01-01' };
  return l;
}
beforeEach(async () => {
  await ouvrirLApplication();
});

describe('[niveau 2] #844 · la carte du Plan', () => {
  it('[niveau 0] points 2, 6 et 7 : chaque ordre a son état et ses gestes ; en confirmer un n’écrit que lui', async () => {
    await poser(constat1());
    expect(t(bloc('taxe'))).toContain('à passer à 140,00 € chez la banque');
    expect(t(bloc('vacances'))).toContain('à passer à 160,00 € chez la banque');
    expect(boutons(bloc('taxe'))).toEqual(['Confirmer mon nouvel ordre', 'Garder mon ordre tel quel', 'Corriger mon ordre']);
    const noms = tous('[data-compte-plan="livret"] button[aria-label]').map((b) => b.getAttribute('aria-label'));
    expect(noms).toContain('Confirmer mon nouvel ordre : « Virement Taxe »');
    const autre = JSON.stringify(flux('vacances'));
    await presser(bouton(bloc('taxe'), 'Confirmer mon nouvel ordre'));
    expect(flux('taxe').amount).toBe(-14000);
    expect(JSON.stringify(flux('vacances'))).toBe(autre);
    expect(t(bloc('taxe'))).toContain('au montant du budget');
    await presser(bouton(bloc('vacances'), 'Garder mon ordre tel quel'));
    expect(flux('vacances').kept?.amount).toBe(16000);
    expect(boutons(bloc('vacances'))).toEqual(['Revenir à la proposition', 'Corriger mon ordre']);
  });

  it('point 6 : « Corriger mon ordre » ouvre le panneau dans le cadre de cet ordre, et lui seul', async () => {
    await poser(constat1());
    await presser(bouton(bloc('vacances'), 'Corriger mon ordre'));
    expect(tous('.panneau-ventilation')).toHaveLength(1);
    expect(t(bloc('vacances').querySelector('.titre-panneau'))).toBe('Corriger mon ordre — Virement Vacances');
  });

  it('[niveau 3] point 12 : l’avertissement nomme l’ordre et mène à la carte du compte', async () => {
    await poser(constat1());
    const w = tous('main [data-avertissement="bankOrderDrift"]');
    expect(w).toHaveLength(2);
    expect(t(w[0])).toContain('« Virement Taxe »');
    await presser(w[0]!.querySelector('button')!);
    await rendu();
    expect((document.activeElement as HTMLElement).dataset['comptePlan']).toBe('livret');
  });

  it('points 3 et 4 : une tirelire dans aucun ordre, une tirelire dans deux', async () => {
    const l = ranges([{ id: 'taxe', nom: 'Taxe', demande: 10000, vire: 10000 }, { id: 'vacances', nom: 'Vacances', demande: 20000, vire: 20000 }, { id: 'noel', nom: 'Noël', demande: 3000 }]);
    await poser(l);
    expect(t(document.querySelector('.dans-aucun-ordre'))).toContain('Noël : 30,00 € par période, dans aucun ordre');
    expect(tous('main [data-avertissement="tirelireInNoOrder"]')).toHaveLength(1);
    const f = l.plannedFlows.find((x) => x.id === 'ordre-taxe')!;
    await poser({ ...l, plannedFlows: [...l.plannedFlows, { ...f, id: 'ordre-double' }] });
    expect(t(document.querySelector('.ordres-meme-tirelire'))).toContain('« Taxe »');
    expect(tous('[data-ordre-plan]')).toEqual([]);
    expect(boutons(document.querySelector('[data-compte-plan="livret"]')!)).toEqual(['Détail']);
  });

  it('point 11 : le rapport dit chaque ordre, sa demande et son état', async () => {
    await poser(constat1());
    await allerA('Bilan');
    await presser(document.querySelector<HTMLElement>('.entree-rapport')!);
    await rendu();
    const cartes = tous('[data-ordre="livret"]');
    expect(cartes.map((c) => c.dataset['flux'])).toEqual(['ordre-taxe', 'ordre-vacances']);
    expect(t(cartes[0])).toContain('de 100,00 € à 140,00 €');
  });

  for (const seul of [true, false]) for (const garde of [true, false]) {
    it(`points 10 et 11 : un ordre trimestriel ${seul ? 'seul' : 'rangé'}, ${garde ? 'gardé' : 'à changer'}, se dit par virement et par période, au rapport et au résumé`, async () => {
      await app.replaceWith(trimestriel(seul, garde));
      await rendu();
      await allerA('Bilan');
      await presser(document.querySelector<HTMLElement>('.entree-rapport')!);
      await rendu();
      const carte = t(tous('[data-ordre="livret"]').find((c) => t(c).includes('Taxe')));
      expect(carte).toContain('le budget demande 900,00 € par virement, soit 300,00 € par période');
      expect(carte).toContain(garde ? 'montant d’un virement, soit 200,00 € par période' : 'de 600,00 € à 900,00 € par virement');
      if (!garde) expect(carte).toContain('Le budget demande 900,00 € par virement pour « Taxe »');
      expect(carte).toContain('Il finance, par période : Taxe 300,00 €');

      await rouvrirAuxComptes();
      expect(await etape('Résumé')).toBe(true);
      const resume = t(document.querySelector('.card.ordre[data-ordre="ordre-taxe"]'));
      expect(resume).toContain(`Votre budget demande 900,00 € par virement, soit 300,00 € par période, ${seul ? 'pour' : 'à cet ordre :'}`);
      if (!seul) {
        expect(resume).toContain(garde ? 'gardé tel quel, à surveiller : le budget demande 900,00 € par virement, soit 300,00 € par période' : 'à passer à 900,00 € par virement chez la banque');
        expect(t(document.querySelector('.card.ordre[data-ordre="ordre-noel"]'))).toContain('Votre budget demande 50,00 € par période à cet ordre');
      }
    });
  }
});
