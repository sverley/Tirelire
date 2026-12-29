// @vitest-environment jsdom
/**
 * Tests du codeur de #992 — la catégorie proposée à l'écran Opérations, sous jsdom : sur l'exemple, et sur
 * des opérations inventées pour ce qu'il ne montre pas (D108).
 */
import { describe, expect, it } from 'vitest';
import { LEDGER_KEYS, alive, liveSubOperations, type Ledger, type Operation } from '@tirelire/core';
import { allerA, app, attendre, cliquer, ouvrirLApplication, presser, projet, rendu, sortirDuGroupe, t, tous } from './ecran';

async function ouvrirLesOperations(): Promise<void> {
  await ouvrirLApplication();
  expect(await cliquer('Charger l\'exemple')).toBe(true);
  await attendre(() => alive(app.ledger.operations).length > 0, 'l’exemple');
  await allerA('Opérations');
}
const ligne = () => tous<HTMLButtonElement>('main .ligne-groupe')[0]!;
const panneau = () => document.querySelector<HTMLFormElement>('main .panneau-groupe')!;
const liste = () => panneau().querySelector('select')!;
const primaire = () => panneau().querySelector<HTMLButtonElement>('button[type="submit"]')!;
const dite = () => t(panneau().querySelector('[data-categorie-proposee]'));
const nonTraitee = (label: string) => alive(projet().operations).find((o) => o.label === label && o.state === 'untreated')!;
const ouvrirLaLigne = (id: string) => presser(tous(`main [data-operation="${id}"] > button.label`)[0]!);
const propositions = () => tous('main form.edit [data-categorie-proposee]');
const fichier = () => JSON.stringify(LEDGER_KEYS.map((k) => projet()[k]));
const choisir = async (id: string) => {
  liste().value = id;
  liste().dispatchEvent(new Event('change', { bubbles: true }));
  await rendu();
};
const classement = (id: string) => {
  const parts = liveSubOperations(projet().subOperations).filter((s) => s.operationId === id);
  return [projet().operations.find((o) => o.id === id)!.state, parts.map((p) => projet().categories.find((c) => c.id === p.categoryId)?.name)];
};

describe('#992 — la catégorie proposée à l’écran', () => {
  it('[niveau 4] le panneau du groupe s’ouvre sur elle, la dit, et un geste la prend', async () => {
    await ouvrirLesOperations();
    const avant = fichier();
    const ids = alive(projet().operations).filter((o) => o.label === 'CARTE PHARMACIE' && o.state === 'untreated').map((o) => o.id);
    await presser(ligne());
    const PHRASE = 'Proposée : « Santé », d’après une opération semblable que vous avez classée.';
    expect(t(liste().selectedOptions[0])).toBe('Santé');
    expect(dite()).toBe(PHRASE);
    expect(panneau().querySelectorAll('.avant-apres')).toHaveLength(2);
    expect(t(primaire())).toBe('Classer les 2 opérations');
    expect(primaire().disabled).toBe(false);
    expect(panneau().querySelector<HTMLInputElement>('label.check input')!.checked).toBe(false);
    // Une autre catégorie, « — » ou une opération retirée ne changent pas ce qui est proposé.
    await choisir('');
    expect(primaire().disabled).toBe(true);
    expect(dite()).toBe(PHRASE);
    await presser(panneau().querySelector<HTMLInputElement>('.membre input')!);
    expect(dite()).toBe(PHRASE);
    await presser(ligne());
    expect(fichier()).toBe(avant);
    await presser(ligne());
    await presser(primaire());
    expect(ids.map(classement)).toEqual([['locked', ['Santé']], ['locked', ['Santé']]]);
  });

  it('[niveau 4] le panneau d’une opération : une seule proposition, d’après vos classements, à défaut la banque, sinon rien', async () => {
    await ouvrirLesOperations();
    const avant = fichier();
    const restaurant = nonTraitee('CARTE RESTAURANT EN FAMILLE').id;
    await ouvrirLaLigne(nonTraitee('CARTE EPICERIE DU QUARTIER').id);
    expect(propositions().map(t)).toEqual(['Proposition de la banque : Alimentation / Courses Classer dans « Courses »']);
    await ouvrirLaLigne(nonTraitee('VIR LOYER DU LOCATAIRE').id);
    expect(propositions()).toHaveLength(0);
    await sortirDuGroupe('CARTE PHARMACIE');
    expect(propositions().map(t)).toEqual(['D’après une opération semblable que vous avez classée Classer dans « Santé »']);
    await ouvrirLaLigne(restaurant);
    expect(propositions().map(t)).toEqual(['D’après 4 opérations semblables que vous avez classées Classer dans « Sorties »']);
    expect(t(document.querySelector('main form.edit'))).not.toContain('Proposition de la banque');
    expect(fichier()).toBe(avant);
    await presser(propositions()[0]!.querySelector('button')!);
    expect(classement(restaurant)).toEqual(['locked', ['Sorties']]);
    expect(propositions()).toHaveLength(0);
  });

  it('[niveau 4] un groupe d’après la banque ; sans catégorie proposée, la liste sur « — » et aucune phrase', async () => {
    for (const [banques, attendue] of [[['Divers', 'divers'], 'cat'], [['Divers', 'Inconnue'], '']] as const) {
      await ouvrirLApplication();
      app.store.upsert('accounts', { id: 'cc', name: 'Courant', kind: 'courant' } as Ledger['accounts'][number]);
      app.store.upsert('categories', { id: 'cat', name: 'Divers', nature: 'expense' });
      banques.forEach((suggestedCategory, i) => app.store.upsert('operations', { id: `o${i}`, accountId: 'cc', date: '2026-09-01', label: 'CARTE LIBRAIRIE INVENTEE', amount: -1000 - i, state: 'untreated', origin: 'imported', suggestedCategory } as Operation));
      (app as unknown as { reload(): void }).reload();
      await allerA('Opérations');
      await presser(ligne());
      expect(liste().value).toBe(attendue);
      expect(primaire().disabled).toBe(!attendue);
      if (attendue) expect(dite()).toBe('Proposée : « Divers », d’après la catégorie de la banque.');
      else expect(panneau().querySelector('[data-categorie-proposee]')).toBeNull();
    }
  });
});
