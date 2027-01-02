// @vitest-environment jsdom
/** Harnais d'audit de #1075 — points 2 à 5 et 7 : la recherche floue à l'écran Opérations, et ses mots dans la différence et chez le copilote. Sur l'exemple (D108). */
import { expect, it } from 'vitest';
import { alive, fuzzyPattern, listedOperations, searchSelection, WORDLESS_TEXT, type Automation } from '@tirelire/core';
import { nomsDuProjet, valeurEnMots } from '../src/lib/enMots';
import { allerA, app, attendre, cliquer, ecran, ouvrirLApplication, presser, projet, rendu, saisir, t, tous } from './ecran';

const carte = () => document.querySelector<HTMLElement>('main .card.recherche')!;
const textes = () => tous<HTMLInputElement>('.textes-du-libelle input', carte());
const exacte = () => tous('label.check', carte()).find((l) => t(l) === 'Recherche exacte (expression régulière)')!.querySelector<HTMLInputElement>('input')!;
const bouton = (nom: string) => tous<HTMLButtonElement>('button', carte()).find((b) => t(b) === nom);
const trouvees = () => Number(t(carte().querySelector('.row .sub')).match(/^(\d+) opération/)![1]);
const attendues = (labelPattern: string | string[], regex = false) => listedOperations(projet(), { filter: 'all', selection: searchSelection({ labelPattern, regex }), today: app.asOf }).length;

async function ouvrir() {
  await ouvrirLApplication();
  await cliquer('Charger l\'exemple');
  await attendre(() => alive(app.ledger.operations).length > 0, 'l’exemple');
}

it('[niveau 2] #1075 · 2, 4, 5. floue à l’ouverture, la case garde le texte ; plusieurs textes séparés par « ou », chacun retirable', async () => {
  await ouvrir();
  await allerA('Opérations');
  await saisir([...carte().querySelectorAll('select')].at(-1)!, 'all');
  const avant = projet();
  expect([t(textes()[0]!.closest('label')), exacte().checked, exacte().closest('[hidden]')]).toEqual(['Libellé', false, null]);
  expect(bouton('Compte, montants, dates')).toBeDefined();
  await saisir(textes()[0]!, 'pharmacie carte');
  expect(trouvees()).toBe(attendues('pharmacie carte'));
  expect(trouvees()).toBeGreaterThan(0);
  await presser(exacte());
  expect([textes()[0]!.value, trouvees()]).toEqual(['pharmacie carte', 0]);
  await presser(exacte());
  expect(textes()[0]!.value).toBe('pharmacie carte');

  await presser(bouton('Ou un autre texte')!);
  expect(textes()).toHaveLength(2);
  expect(document.activeElement).toBe(textes()[1]);
  expect(t(textes()[1]!.closest('label'))).toBe('ou');
  expect(trouvees()).toBe(attendues('pharmacie carte'));
  await saisir(textes()[1]!, 'épicerie');
  expect(trouvees()).toBe(attendues(['pharmacie carte', 'épicerie']));
  await presser(tous<HTMLButtonElement>('.texte-du-libelle button', carte())[0]!);
  expect(textes().map((x) => x.value)).toEqual(['épicerie']);
  expect(trouvees()).toBe(attendues('épicerie'));

  await saisir(textes()[0]!, '***');
  expect([trouvees(), t(carte().querySelector('.sans-mot'))]).toEqual([0, WORDLESS_TEXT]);
  await presser(exacte());
  expect(carte().querySelector('.sans-mot')).toBeNull();
  await presser(bouton('Effacer')!);
  expect([textes().map((x) => x.value), exacte().checked]).toEqual([[''], false]);
  expect(projet()).toEqual(avant);
});

it('[niveau 1] I10 · #1075 · 3, 5, 7. « Modifier » relit les textes, case non cochée ; un automatisme d’avant, son expression, case cochée', async () => {
  await ouvrir();
  const regle = (id: string, labelPattern: string): Automation => ({ id, rank: id, selection: { labelPattern }, action: { state: 'reconcile' } });
  app.applyEcriture({ operations: [], subOperations: [], automations: [regle('floue', fuzzyPattern(['super u', 'Marché'])!), regle('avant', 'SUPER U|MARCHE')] });
  const modifier = async (id: string) => {
    await ecran('Automatismes');
    await rendu();
    await presser(tous<HTMLButtonElement>(`main [data-automatisme="${id}"] button`).find((b) => t(b) === 'Modifier')!);
    return [textes().map((x) => x.value), exacte().checked];
  };
  expect(await modifier('floue')).toEqual([['super u', 'Marché'], false]);
  await presser(tous<HTMLButtonElement>('main button').find((b) => t(b) === 'Annuler')!);
  expect(t(document.querySelector('main [data-automatisme="floue"]'))).toContain('Le libellé contient « super u » ou « Marché »');
  expect(await modifier('avant')).toEqual([['SUPER U|MARCHE'], true]);

  const dit = (s: object) => valeurEnMots('automations', 'selection', JSON.stringify(s), nomsDuProjet(app.ledger));
  expect(dit({ labelPattern: fuzzyPattern(['super u', 'Marché']) })).toBe('le libellé contient « super u » ou « Marché »');
});
