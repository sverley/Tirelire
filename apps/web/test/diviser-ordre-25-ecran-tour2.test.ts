// @vitest-environment jsdom
/** Tests du codeur pour #25, après le premier audit, à l'écran sans navigateur. Données inventées (D84). */
import { beforeEach, describe, expect, it } from 'vitest';
import { allerA, app, fixerLeJour, ouvrirLApplication, presser, projet, rendu, saisir, t, tous } from './ecran';
import { LECTURE_844, ranges } from './ordres-844-donnees';

fixerLeJour(LECTURE_844);
window.scrollTo = (() => {}) as typeof window.scrollTo;
window.scrollBy = (() => {}) as typeof window.scrollBy;

const carte = () => document.querySelector<HTMLElement>('[data-compte-plan="livret"]')!;
const panneau = () => document.querySelector<HTMLFormElement>('[data-division="livret"]');
const bouton = (texte: string, dans: ParentNode = document) => tous<HTMLButtonElement>('button', dans).find((b) => t(b) === texte);

beforeEach(async () => {
  await ouvrirLApplication();
  await app.replaceWith(ranges([{ id: 'taxe', nom: 'Taxe', demande: 10000, vire: 10000 }, { id: 'vacances', nom: 'Vacances', demande: 20000, vire: 20000 }, { id: 'noel', nom: 'Noël', demande: 3000 }]));
  await rendu();
  await allerA('Plan');
});

describe('[niveau 4] #25 · le panneau, après le premier audit', () => {
  it('point 5 : ce qui est à faire a changé : il se redit, puis s’écrit tel que redit', async () => {
    await presser(bouton('Ranger', carte())!);
    await saisir(panneau()!.querySelector<HTMLSelectElement>('[data-element="noel"] select')!, 'ordre-taxe');
    await presser(bouton('Enregistrer', panneau()!)!);
    expect(t(panneau())).toContain('à 130,00 €');
    expect(t(panneau())).not.toContain('entre-temps');
    app.upsert('needs', { ...projet().needs.find((n) => n.tirelireId === 'noel')!, amount: 5000 });
    await rendu();
    await presser(bouton('Tout enregistrer', panneau()!)!);
    expect(t(panneau())).toContain('ont changé entre-temps, et rien n’est encore enregistré');
    expect(t(panneau())).toContain('à 150,00 €');
    expect(projet().plannedFlows.find((f) => f.id === 'ordre-taxe')!.amount).toBe(-10000);
    await presser(bouton('Tout enregistrer', panneau()!)!);
    expect(panneau()).toBeNull();
    expect(projet().plannedFlows.find((f) => f.id === 'ordre-taxe')!.amount).toBe(-15000);
  });

  it('point 14 : une période passée n’offre ni « Diviser », ni « Ranger »', async () => {
    expect(bouton('Ranger', carte())).toBeDefined();
    // Les périodes se suivent : la première est passée.
    const enCours = tous<HTMLButtonElement>('button.small.primary').find((b) => /20\d\d/.test(t(b)))!;
    await presser(enCours.parentElement!.querySelector<HTMLButtonElement>('button')!);
    expect(t(document.body)).toContain('ce que votre budget prévoit pour elle');
    expect(bouton('Ranger', carte())).toBeUndefined();
    if (bouton('Détail', carte())) await presser(bouton('Détail', carte())!);
    expect(bouton('Diviser en plusieurs ordres', carte())).toBeUndefined();
  });
});
