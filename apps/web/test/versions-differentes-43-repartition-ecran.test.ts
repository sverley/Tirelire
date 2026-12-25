// @vitest-environment jsdom
/** Test du codeur, tour 3 de #43 : une répartition (#817) que le dépôt refuse garde son panneau et sa saisie. Données inventées (D84). */
import { expect, it } from 'vitest';
import { allerA, app, fixerLeJour, ouvrirLApplication, presser, rendu, saisir, t, tous } from './ecran';
import { livreCumule } from './virement-cumule-817';

fixerLeJour('2026-10-31');

it.each(['Valider la répartition', 'Laisser non affecté'])('[niveau 4] #43 · 11. « %s » refusé laisse le panneau ouvert, la saisie intacte', async (geste) => {
  await ouvrirLApplication();
  await app.replaceWith(livreCumule());
  await rendu();
  await allerA('Opérations');
  const ligne = () => document.querySelector('main [data-operation="oct"]')!;
  const bouton = (texte: string, dans: ParentNode) => tous<HTMLButtonElement>('button', dans).find((b) => t(b) === texte)!;
  await presser(bouton('Voir et corriger', ligne()));
  const champ = () => ligne().querySelector<HTMLInputElement>('.part-repartie input')!;
  await saisir(champ(), '50');
  app.applyEcriture = () => false;
  await presser(bouton(geste, ligne().querySelector('.repartition')!));
  expect(ligne().querySelector('.repartition')).not.toBeNull();
  expect(champ().value).toBe('50');
});
