// @vitest-environment jsdom
/**
 * Harnais d'audit de #591 à l'écran, sans navigateur, composé parmi les tests du codeur et complété : la question
 * dans la carte, dans le panneau et à l'étape de l'assistant. Le cœur et la ligne de commande :
 * `packages/core/test/corriger-besoin-591-harnais.test.ts`. Données inventées (D84).
 *
 * Niveaux (D83) : 1 pour rien d'écrit sans réponse (principe 4, I10) et la même question dans l'assistant (I11) ;
 * 2 pour la note de la dépense unique.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { app, ecran, etape, fixerLeJour, ouvrirLApplication, presser, projet, rendu, rouvrirAuxComptes, t, tous, validerTelQuel } from './ecran';

const bouton = (texte: string, dans: ParentNode = document) => tous<HTMLButtonElement>('button', dans).find((b) => t(b) === texte);
const carte = () => document.querySelector<HTMLElement>('.card.tirelire')!;
const montant = () => carte().querySelector<HTMLInputElement>('input[aria-label="Par période"]')!;
async function poser(e: HTMLInputElement, v: string) {
  e.value = v;
  e.dispatchEvent(new Event('input', { bubbles: true }));
  e.dispatchEvent(new Event('change', { bubbles: true }));
  await rendu();
}

describe('[niveau 1] #591 — la question à l’écran', () => {
  beforeAll(async () => {
    fixerLeJour('2026-06-10');
    await ouvrirLApplication();
    app.upsert('tirelires', { id: 't', name: 'Sorties', placement: [], openingBalances: [], openingDate: '2026-01-01', rollover: [{ mode: 'unlimited' }] });
    app.upsert('needs', { id: 'n', tirelireId: 't', kind: 'recurring', amount: 10000, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, priority: 20 });
    await ecran('Tirelires');
  });

  it('la carte n’écrit rien avant la réponse ; « Annuler » rend la valeur ; « à partir de » ouvre la suite', async () => {
    await poser(montant(), '150');
    expect(t(carte())).toContain('compte déjà dans des périodes passées');
    expect(projet().needs).toHaveLength(1);
    expect(projet().needs[0]!.amount).toBe(10000);
    await presser(bouton('Annuler', carte())!);
    expect(montant().value).toBe('100,00');
    await poser(montant(), '150');
    await presser(bouton('À partir du 1er juillet 2026', carte())!);
    expect(projet().needs.map((n) => [n.amount, n.activeFrom, n.activeTo])).toEqual(
      expect.arrayContaining([[10000, undefined, '2026-06-30'], [15000, '2026-07-01', undefined]]),
    );
    expect(bouton('Réviser', carte())).toBeUndefined();
  });

  it('le panneau pose la question à « Enregistrer » et garde sa saisie à « Annuler »', async () => {
    app.upsert('needs', { id: 'm', tirelireId: 't', kind: 'goal', name: 'Voyage', monthlyAmount: 5000, priority: 30 });
    await rendu();
    const ligne = tous('.ligne-epargne', carte())[0]!;
    await presser(bouton('Modifier', ligne)!);
    const form = () => document.querySelector<HTMLFormElement>('main form.edit')!;
    const mensualite = () => tous('label', form()).find((l) => t(l).startsWith('Montant par période'))!.querySelector('input')!;
    await poser(mensualite(), '80');
    const envoyer = async () => {
      form().dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await rendu();
    };
    await envoyer();
    expect(t(form())).toContain('compte déjà');
    await presser(bouton('Annuler', form().querySelector('.question-passe')!)!);
    expect(mensualite().value).toBe('80');
    await envoyer();
    await presser(bouton('Corriger aussi le passé', form())!);
    expect(projet().needs.find((n) => n.id === 'm')!.monthlyAmount).toBe(8000);
  });
  it('une seconde correction s’ajoute à la première, et quitter l’écran sans répondre n’écrit rien', async () => {
    app.upsert('needs', { id: 'o', tirelireId: 't', kind: 'goal', name: 'Vélo', monthlyAmount: 1000, amount: 90000, priority: 40 });
    await rendu();
    const ligne = () => tous('.ligne-epargne', carte()).find((l) => l.querySelector<HTMLInputElement>('input.besoin')!.value === 'Vélo')!;
    const champ = (nom: string) => ligne().querySelector<HTMLInputElement>(`input[aria-label="${nom}"]`)!;
    const questions = () => tous('.question-passe', carte()).length;
    await poser(champ('Par période'), '20');
    await poser(champ('Cible'), '500');
    expect(questions()).toBe(1);
    await presser(bouton('Corriger aussi le passé', carte())!);
    expect(projet().needs.find((n) => n.id === 'o')).toMatchObject({ monthlyAmount: 2000, amount: 50000 });
    await poser(champ('Par période'), '30');
    expect(questions()).toBe(1);
    await ecran('Plan');
    await ecran('Tirelires');
    expect(questions()).toBe(0);
    expect(champ('Par période').value).toBe('20,00');
    expect(projet().needs.find((n) => n.id === 'o')!.monthlyAmount).toBe(2000);
  });

  it('l’étape de l’assistant pose la même question ; la réponse s’écrit dans le brouillon, puis dans le projet à la validation', async () => {
    await rouvrirAuxComptes();
    expect(await etape('Épargne')).toBe(true);
    const ligne = () => tous('main .ligne-epargne').find((l) => l.querySelector<HTMLInputElement>('input.besoin')!.value === 'Vélo')!;
    const champ = () => ligne().querySelector<HTMLInputElement>('input[aria-label="Par période"]')!;
    const avant = projet().needs.length;
    await poser(champ(), '45');
    expect(t(document.querySelector('main'))).toContain('compte déjà dans des périodes passées');
    await presser(bouton('À partir du 1er juillet 2026', document.querySelector('main')!)!);
    expect(projet().needs).toHaveLength(avant);
    await validerTelQuel();
    const versions = projet().needs.filter((n) => n.name === 'Vélo');
    expect(versions.map((n) => [n.monthlyAmount, n.activeFrom, n.activeTo])).toEqual(
      expect.arrayContaining([[2000, undefined, '2026-06-30'], [4500, '2026-07-01', undefined]]),
    );
  });
});

describe('[niveau 2] #591 — la dépense unique à l’écran (point 7)', () => {
  it('la dépense unique se corrige sans question, et sa carte dit que sa répartition se refait', async () => {
    app.upsert('tirelires', { id: 'v', name: 'Toiture', placement: [], openingBalances: [], openingDate: '2026-01-01', rollover: [{ mode: 'unlimited' }] });
    app.upsert('needs', { id: 'u', tirelireId: 'v', kind: 'dueDate', amount: 90000, periodicity: { interval: 9, unit: 'month', anchorDate: '2026-09-30' }, activeFrom: '2026-01-01', activeTo: '2026-09-30', priority: 10 });
    await ecran('Plan');
    await ecran('Tirelires');
    const toit = () => tous('.card.tirelire').find((c) => c.querySelector<HTMLInputElement>('input.nom')!.value === 'Toiture')!;
    expect(t(toit())).toContain('refait sa répartition depuis le début');
    await poser(toit().querySelector<HTMLInputElement>('input[aria-label="Montant"]')!, '1200');
    expect(tous('.question-passe', toit())).toHaveLength(0);
    expect(projet().needs.find((n) => n.id === 'u')!.amount).toBe(120000);
  });
});
