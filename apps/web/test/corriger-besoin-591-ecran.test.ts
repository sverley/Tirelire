// @vitest-environment jsdom
/**
 * Tests du codeur de #591 à l'écran, sans navigateur : la question dans la carte et dans le panneau.
 * Données inventées (D84).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { app, ecran, fixerLeJour, ouvrirLApplication, presser, projet, rendu, t, tous } from './ecran';

const bouton = (texte: string, dans: ParentNode = document) => tous<HTMLButtonElement>('button', dans).find((b) => t(b) === texte);
const carte = () => document.querySelector<HTMLElement>('.card.tirelire')!;
const montant = () => carte().querySelector<HTMLInputElement>('input[aria-label="Par période"]')!;
async function poser(e: HTMLInputElement, v: string) {
  e.value = v;
  e.dispatchEvent(new Event('input', { bubbles: true }));
  e.dispatchEvent(new Event('change', { bubbles: true }));
  await rendu();
}

describe('[niveau 4] #591 — la question à l’écran', () => {
  beforeAll(async () => {
    fixerLeJour('2026-06-10');
    await ouvrirLApplication();
    app.upsert('tirelires', { id: 't', name: 'Sorties', placement: [], openingBalances: [], openingDate: '2026-01-01', rollover: { mode: 'unlimited' } });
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
    const mensualite = () => tous('label', form()).find((l) => t(l).startsWith('Mensualité'))!.querySelector('input')!;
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
});
