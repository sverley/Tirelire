// @vitest-environment jsdom
/** #592, point 6 — le panneau d'une dépense unique dont on change le type, puis qu'on remet à « Échéance ». Données inventées (D84). */
import { beforeAll, describe, expect, it } from 'vitest';
import { ecran, fixerLeJour, ouvrirLApplication, presser, projet, rendu, t, tous } from './ecran';

const formulaire = () => document.querySelector<HTMLFormElement>('main form.edit')!;
const carte = () => document.querySelector<HTMLElement>('.card.tirelire')!;
const bouton = (texte: string, dans: ParentNode = document) => tous<HTMLButtonElement>('button', dans).find((b) => t(b) === texte)!;
async function mettre(libelle: string, valeur: string | boolean) {
  const e = tous('label', formulaire()).find((l) => t(l).startsWith(libelle))!.querySelector<HTMLInputElement>('input, select')!;
  if (typeof valeur === 'boolean') e.checked = valeur;
  else e.value = valeur;
  e.dispatchEvent(new Event('input', { bubbles: true }));
  e.dispatchEvent(new Event('change', { bubbles: true }));
  await rendu();
}
async function envoyer() {
  formulaire().dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await rendu();
}

describe('[niveau 4] #592 — changer le type puis y revenir', () => {
  beforeAll(async () => {
    fixerLeJour('2027-01-20');
    await ouvrirLApplication();
    await ecran('Tirelires');
    await presser(bouton('Ajouter une tirelire'));
    await mettre('Quelle sorte', 'periodic');
    await mettre('Une seule fois', true);
    await mettre('Quoi', 'Mariage');
    await mettre('Montant de la dépense', '3000');
    await mettre('Date de la dépense', '2027-08-15');
    await envoyer();
  });

  it('point 6 — revenu à « Échéance », le panneau s’enregistre comme s’il n’avait pas bougé', async () => {
    const avant = { ...projet().needs[0]! };
    await presser(bouton('Modifier', carte().querySelector('.par-besoin')!));
    await mettre('Type', 'recurring');
    await mettre('En vigueur jusqu', '2027-12-31');
    await mettre('Type', 'dueDate');
    await envoyer();
    expect(document.querySelector('main form.edit')).toBeNull();
    const { updatedAt: _a, ...apres } = projet().needs[0] as unknown as Record<string, unknown>;
    const { updatedAt: _b, ...attendu } = avant as unknown as Record<string, unknown>;
    expect(apres).toEqual(attendu);
  });
});
