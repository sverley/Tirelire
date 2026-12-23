// @vitest-environment jsdom
/**
 * Harnais d'audit de #677 à l'écran, sans navigateur, composé parmi les tests du codeur et complété : les questions
 * dans la carte, dans les panneaux et à l'étape de l'assistant. Le cœur et la ligne de commande :
 * `packages/core/test/sans-reecrire-677-harnais.test.ts`. Données inventées (D84).
 *
 * Niveau 1 (D83) : rien ne s'écrit sans réponse (principe 4, I10), et l'assistant pose les mêmes questions (I11).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { app, ecran, etape, fixerLeJour, ouvrirLApplication, presser, projet, rendu, rouvrirAuxComptes, t, tous, validerTelQuel } from './ecran';

const bouton = (texte: string, dans: ParentNode = document) => tous<HTMLButtonElement>('button', dans).find((b) => t(b) === texte);
const carte = () => document.querySelector<HTMLElement>('.card.tirelire')!;
const garder = () => carte().querySelector<HTMLInputElement>('.garde input')!;

describe('[niveau 1] #677 — les questions à l’écran', () => {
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

  it('point 10 : recocher « garder » sans répondre abandonne la question et garde le plafond', async () => {
    const sorties = projet().tirelires[0]!;
    const plafond = { mode: 'capped' as const, months: 12 };
    app.upsert('tirelires', { ...sorties, rollover: plafond });
    await rendu();
    garder().click();
    await rendu();
    expect(t(carte())).toContain('toutes les périodes depuis l’ouverture');
    garder().click();
    await rendu();
    expect(t(carte())).not.toContain('toutes les périodes depuis l’ouverture');
    expect(garder().checked).toBe(true);
    expect(projet().tirelires[0]!.rollover).toEqual(plafond);
    app.upsert('tirelires', sorties);
    await rendu();
  });

  it('point 4 : retirer remplace la correction en attente, « Annuler » n’écrit rien, quitter l’écran non plus', async () => {
    const questions = () => tous('.question-passe', carte());
    const montant = () => carte().querySelector<HTMLInputElement>('input[aria-label="Par période"]')!;
    const retirer = () => presser(carte().querySelector<HTMLButtonElement>('button[title="Retirer ce besoin"]')!);
    const avant = JSON.stringify(projet().needs);
    montant().value = '150';
    montant().dispatchEvent(new Event('change', { bubbles: true }));
    await rendu();
    await retirer();
    expect(questions()).toHaveLength(1);
    expect(t(questions()[0]!)).toMatch(/périodes passées.*10 juin 2026/);
    await presser(bouton('Annuler', questions()[0]!)!);
    expect(questions()).toHaveLength(0);
    expect(montant().value).toMatch(/^(100|50),00$/);
    await retirer();
    garder().click();
    await rendu();
    expect(questions()).toHaveLength(2);
    await ecran('Plan');
    await ecran('Tirelires');
    expect(questions()).toHaveLength(0);
    expect(garder().checked).toBe(true);
    expect(JSON.stringify(projet().needs)).toBe(avant);
    expect(projet().tirelires[0]!.rollover).toEqual({ mode: 'unlimited' });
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

  it('point 13 : l’étape de l’assistant pose les mêmes questions ; les réponses vont au brouillon, puis au projet', async () => {
    app.upsert('tirelires', { id: 'v', name: 'Loisirs', placement: [], openingBalances: [], openingDate: '2026-01-01', rollover: { mode: 'unlimited' } });
    for (const [id, name, amount] of [['x', 'Cinéma', 10000], ['y', 'Musée', 5000]] as const)
      app.upsert('needs', { id, name, tirelireId: 'v', kind: 'recurring', amount, periodicity: { interval: 1, unit: 'month', anchorDate: '2026-01-01' }, priority: 20 });
    await rouvrirAuxComptes();
    expect(await etape('Budgets')).toBe(true);
    const loisirs = () => tous('main .card.tirelire').find((c) => c.querySelector<HTMLInputElement>('input.nom')!.value === 'Loisirs')!;
    const musee = () => tous('.ligne-courant', loisirs()).find((l) => l.querySelector<HTMLInputElement>('input.besoin')?.value === 'Musée')!;
    await presser(musee().querySelector<HTMLButtonElement>('button[title="Retirer ce besoin"]')!);
    await presser(bouton('Arrêter au 30 juin 2026', loisirs())!);
    loisirs().querySelector<HTMLInputElement>('.garde input')!.click();
    await rendu();
    await presser(bouton('Changer aussi le passé', loisirs())!);
    const saisir = async (nom: string, v: string) => {
      const e = loisirs().querySelector<HTMLInputElement>(`input[aria-label="${nom}"]`)!;
      e.value = v;
      e.dispatchEvent(new Event('input', { bubbles: true }));
      await rendu();
    };
    await saisir('Nom du besoin à ajouter', 'Théâtre');
    await saisir('Montant par période du besoin à ajouter', '30');
    loisirs().querySelector('form.ajout-besoin')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await rendu();
    expect(projet().needs.find((n) => n.id === 'y')!.activeTo).toBeUndefined();
    expect(projet().tirelires.find((x) => x.id === 'v')!.rollover).toEqual({ mode: 'unlimited' });
    await validerTelQuel();
    expect(projet().needs.find((n) => n.id === 'y')!.activeTo).toBe('2026-06-30');
    expect(projet().needs.find((n) => n.name === 'Théâtre')).toMatchObject({ amount: 3000, activeFrom: '2026-06-01' });
    expect(projet().tirelires.find((x) => x.id === 'v')!.rollover).toEqual({ mode: 'none' });
  });
});
