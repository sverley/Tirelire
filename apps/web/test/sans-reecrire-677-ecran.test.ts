// @vitest-environment jsdom
/** Tests du codeur de #677 à l'écran, sans navigateur. Données inventées (D84). */
import { beforeAll, describe, expect, it } from 'vitest';
import { app, ecran, fixerLeJour, ouvrirLApplication, presser, projet, rendu, t, tous } from './ecran';

const bouton = (texte: string, dans: ParentNode = document) => tous<HTMLButtonElement>('button', dans).find((b) => t(b) === texte);
const carte = () => document.querySelector<HTMLElement>('.card.tirelire')!;
const garder = () => carte().querySelector<HTMLInputElement>('.garde input')!;

describe('[niveau 4] #677 — les questions à l’écran', () => {
  beforeAll(async () => {
    fixerLeJour('2026-06-10');
    await ouvrirLApplication();
    app.upsert('tirelires', { id: 't', name: 'Sorties', placement: [], openingBalances: [], openingDate: '2026-01-01', rollover: { mode: 'unlimited' } });
    for (const [id, amount] of [['n', 10000], ['m', 5000]] as const)
      app.upsert('needs', { id, tirelireId: 't', kind: 'recurring', amount, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, priority: 20 });
    await ecran('Tirelires');
  });

  it('point 10 : « garder » pose la question, « Annuler » rend la case', async () => {
    garder().click();
    await rendu();
    expect(t(carte())).toContain('toutes les périodes depuis l’ouverture');
    expect(projet().tirelires[0]!.rollover).toEqual({ mode: 'unlimited' });
    await presser(bouton('Annuler', carte())!);
    expect(garder().checked).toBe(true);
    expect(t(carte())).not.toContain('toutes les périodes depuis l’ouverture');
  });

  it('points 4 et 10, au panneau et à la ligne : « Enregistrer » demande, le retrait offre trois réponses', async () => {
    await presser(bouton('Modifier', carte().querySelector<HTMLElement>(':scope > .actions')!)!);
    const report = tous<HTMLSelectElement>('form.edit select').find((s) => [...s.options].some((o) => o.value === 'capped'))!;
    report.value = 'none';
    report.dispatchEvent(new Event('change', { bubbles: true }));
    await rendu();
    const form = report.closest('form')!;
    await presser(bouton('Enregistrer', form)!);
    expect(projet().tirelires[0]!.rollover).toEqual({ mode: 'unlimited' });
    await presser(bouton('Changer aussi le passé', form)!);
    expect(projet().tirelires[0]!.rollover).toEqual({ mode: 'none' });

    await presser(carte().querySelector<HTMLButtonElement>('button[title="Retirer ce besoin"]')!);
    expect(projet().needs).toHaveLength(2);
    expect(bouton('Arrêter au 30 juin 2026', carte())).toBeDefined();
    expect(bouton('Supprimer, passé compris', carte())).toBeDefined();
    await presser(bouton('Arrêter au 30 juin 2026', carte())!);
    expect(projet().needs.filter((n) => n.activeTo === '2026-06-30')).toHaveLength(1);
  });

  it('point 2 : le panneau d’ajout s’ouvre daté, et dit quand la date vidée atteint le passé', async () => {
    await presser(bouton('Ajouter un besoin d\'un autre type', carte())!);
    const debut = tous<HTMLLabelElement>('label', carte()).find((l) => t(l).startsWith('En vigueur à partir du'))!.querySelector('input')!;
    expect(debut.value).toBe('2026-06-01');
    expect(t(carte())).not.toContain('comptera aussi dans des périodes passées');
    debut.value = '';
    debut.dispatchEvent(new Event('input', { bubbles: true }));
    await rendu();
    expect(t(carte())).toContain('comptera aussi dans des périodes passées');
  });
});
