// @vitest-environment jsdom
/* #1013, point 2 : le bloc de modification dit la règle qui change, même quand aucune opération ne changera. */
import { expect, it } from 'vitest';
import { alive, type Automation } from '@tirelire/core';
import { app, attendre, cliquer, ecran, ouvrirLApplication, presser, projet, rendu, saisir, t, tous } from './ecran';

const bloc = () => document.querySelector<HTMLElement>('main form.modification')!;
const bouton = (texte: string) => tous<HTMLButtonElement>('button').find((b) => t(b) === texte)!;
const champ = (libelle: string) => tous('main label').find((l) => t(l).startsWith(libelle))!.querySelector<HTMLInputElement & HTMLSelectElement>('input, select')!;

it('[niveau 4] #1013 · 2. sans opération qui change, une sélection ou une action changée se dit ; masquée puis rouverte, la modification ne retient pas la recherche faite entre-temps', async () => {
  await ouvrirLApplication();
  await cliquer('Charger l\'exemple');
  await attendre(() => alive(app.ledger.operations).length > 0, 'l’exemple');
  const a: Automation = { id: 'essai', rank: 'z', name: 'Essai', selection: { labelPattern: 'INTROUVABLE' }, action: { categoryId: 'cat-abos', state: 'reconcile' } };
  app.applyEcriture({ operations: [], subOperations: [], automations: [a] });
  await ecran('Automatismes');
  await rendu();
  await presser(tous<HTMLButtonElement>('main [data-automatisme="essai"] button').find((b) => t(b) === 'Modifier')!);
  expect(t(bloc())).not.toContain('L’automatisme changera');
  await saisir(champ('Libellé contient'), 'ABSENTE');
  expect(t(bloc())).toContain('L’automatisme changera. Il retiendra : Le libellé contient « ABSENTE », au lieu de : Le libellé contient « INTROUVABLE ».');
  expect(t(bloc())).toContain('Aucune opération ne changera.');
  await saisir(champ('État'), 'lock');
  expect(t(bloc())).toContain('Il posera : ');
  // À la main cette fois : sélection d'une opération, recherche changée, puis désélection.
  await saisir(champ('Libellé contient'), '');
  await saisir(champ('Compte'), alive(app.ledger.operations)[0]!.accountId);
  await presser(document.querySelector<HTMLElement>('main [data-operation] button.label')!);
  expect(bloc()).toBeNull();
  await saisir(champ('Libellé contient'), 'AUTRE');
  await presser(bouton('Décocher'));
  expect([champ('Libellé contient').value, champ('Compte').value]).toEqual(['', alive(app.ledger.operations)[0]!.accountId]);
  expect(t(bloc())).not.toContain('AUTRE');
});
