// @vitest-environment jsdom
/**
 * Harnais d'audit de #592, côté écran — composé des tests du codeur, complétés (« ajouté par
 * l'auditeur ») : la case, la carte, le panneau et l'écran Flux, sans navigateur. Données inventées (D84).
 *
 * Niveaux (D83) : 2, ce que chaque écran déclare, corrige, refuse et dit (points 1, 4, 6 et 7).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { arriverAuxComptes, ecran, etape, fixerLeJour, ouvrirLApplication, presser, projet, rendu, t, tous } from './ecran';

const etiquette = (libelle: string, dans: ParentNode) => tous('label', dans).find((l) => t(l).startsWith(libelle));
async function mettre(libelle: string, valeur: string | boolean, dans: ParentNode) {
  const e = etiquette(libelle, dans)!.querySelector<HTMLInputElement>('input, select')!;
  if (typeof valeur === 'boolean') e.checked = valeur;
  else e.value = valeur;
  e.dispatchEvent(new Event('input', { bubbles: true }));
  e.dispatchEvent(new Event('change', { bubbles: true }));
  await rendu();
}
const bouton = (texte: string, dans: ParentNode = document) => tous<HTMLButtonElement>('button', dans).find((b) => t(b) === texte);
const formulaire = () => document.querySelector<HTMLFormElement>('main form.edit')!;
const carte = () => document.querySelector<HTMLElement>('.card.tirelire')!;
async function envoyer() {
  formulaire().dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await rendu();
}

describe('[niveau 2] #592 — les écrans', () => {
  beforeAll(async () => {
    fixerLeJour('2027-01-20');
    await ouvrirLApplication();
  });

  it('point 1 — la case retire le rythme, dit la dotation avant d’enregistrer, et refuse une date passée', async () => {
    await ecran('Tirelires');
    await presser(bouton('Ajouter une tirelire')!);
    await mettre('Quelle sorte', 'periodic', formulaire());
    expect(etiquette('Une seule fois', formulaire())!.querySelector('input')!.checked).toBe(false);
    await mettre('Une seule fois', true, formulaire());
    expect(etiquette('Elle revient', formulaire())).toBeUndefined();
    await mettre('Quoi', 'Mariage', formulaire());
    await mettre('Montant de la dépense', '3000', formulaire());
    await mettre('Date de la dépense', '2027-01-02', formulaire());
    await envoyer();
    expect(t(formulaire().querySelector('.err'))).toContain('passée');
    await mettre('Date de la dépense', '2027-08-15', formulaire());
    expect(t(formulaire())).toContain('Soit 375,00 € à mettre de côté par période, sur 8 périodes');
    await envoyer();
    expect(projet().needs[0]).toMatchObject({ activeTo: '2027-08-15', periodicity: { interval: 8 } });
  });

  it('point 6 — la carte dit la date sans rythme ni validité, ne propose pas « Réviser », corrige et refuse', async () => {
    expect(t(carte())).toContain('une seule fois, le 15 août 2027');
    expect(t(carte())).not.toMatch(/en vigueur|par mois/);
    expect(bouton('Réviser', carte())).toBeUndefined();
    const date = () => carte().querySelector<HTMLInputElement>('input[aria-label="Date de la dépense"]')!;
    const poser = async (v: string) => {
      date().value = v;
      date().dispatchEvent(new Event('change', { bubbles: true }));
      await rendu();
    };
    await poser('2026-12-15');
    expect(t(carte())).toContain('avant le début de sa validité');
    expect(date().value).toBe('2027-08-15');
    await poser('2027-10-15');
    expect(t(carte())).toContain('300,00 € à mettre de côté par période, sur 10 périodes');
    expect(t(carte())).not.toContain('avant le début');
    expect(projet().plannedFlows[0]).toMatchObject({ activeTo: '2027-10-15' });
    await presser(bouton('Modifier', carte().querySelector('.par-besoin')!)!);
    expect(t(formulaire())).toContain('une seule fois, le 15 oct. 2027');
    for (const l of ['Une seule fois', 'Tous les', 'En vigueur', 'Ce que vous connaissez']) expect(etiquette(l, formulaire())).toBeUndefined();
    await mettre('Date de la dépense', '2027-08-15', formulaire());
    await envoyer();
    expect(projet().needs[0]).toMatchObject({ activeTo: '2027-08-15', periodicity: { interval: 8 } });
    expect(projet().plannedFlows[0]).toMatchObject({ activeTo: '2027-08-15' });
  });

  it('point 6 — le type changé puis remis à « Échéance », le panneau s’enregistre comme s’il n’avait pas bougé, priorité comprise', async () => {
    const ouvrir = () => presser(bouton('Modifier', carte().querySelector('.par-besoin')!)!);
    const besoin = () => ({ ...projet().needs[0]!, updatedAt: undefined });
    await ouvrir();
    await mettre('Priorité', '7', formulaire());
    await envoyer();
    const avant = besoin();
    expect(avant).toMatchObject({ priority: 7, activeTo: '2027-08-15', periodicity: { interval: 8 } });
    await ouvrir();
    await mettre('Type', 'recurring', formulaire());
    await mettre('En vigueur jusqu', '2027-12-31', formulaire());
    await mettre('Type', 'dueDate', formulaire());
    await envoyer();
    expect(document.querySelector('main form.edit')).toBeNull();
    expect(besoin()).toEqual(avant);
  });

  it('point 4 — décoché puis recoché, le prélèvement revient unique', async () => {
    const coche = () => carte().querySelector<HTMLInputElement>('.prelevement input')!;
    for (const attendu of [false, true]) {
      coche().checked = attendu;
      coche().dispatchEvent(new Event('change', { bubbles: true }));
      await rendu();
      expect(projet().plannedFlows.filter((f) => !f.deletedAt)).toHaveLength(attendu ? 1 : 0);
    }
    expect(projet().plannedFlows.find((f) => !f.deletedAt)).toMatchObject({ activeTo: '2027-08-15' });
  });

  it('point 1 — le panneau « Ajouter un besoin » porte la case pour une échéance seulement', async () => {
    await presser(bouton("Ajouter un objectif d'un autre type", carte())!);
    expect(etiquette('Une seule fois', formulaire())).toBeUndefined();
    await mettre('Type', 'dueDate', formulaire());
    await mettre('Une seule fois', true, formulaire());
    expect(etiquette('Tous les', formulaire())).toBeUndefined();
    expect(etiquette('En vigueur', formulaire())).toBeUndefined();
    await mettre('Nom', 'Robe', formulaire());
    await mettre('Montant de la dépense', '800', formulaire());
    await mettre('Date de la dépense', '2027-08-01', formulaire());
    expect(t(formulaire())).toContain('Soit 100,00 € à mettre de côté par période, sur 8 périodes');
    await envoyer();
    expect(projet().needs.find((n) => n.name === 'Robe')).toMatchObject({ activeFrom: '2027-01-01', activeTo: '2027-08-01' });
  });

  it('point 7 — l’écran Flux la dit sans prochaine ni rythme, et la garde', async () => {
    await ecran('Flux prévus');
    const ligne = () => tous('main .row').find((r) => t(r).startsWith('Mariage'))!;
    expect(t(ligne())).toContain('une seule fois, le 15 août 2027');
    expect(t(ligne())).not.toMatch(/prochaine|tous les/);
    await presser(bouton('Modifier', ligne())!);
    expect(etiquette("Actif jusqu'au", formulaire())).toBeUndefined();
    await mettre('Première date', '2027-08-20', formulaire());
    await envoyer();
    expect(projet().plannedFlows.find((f) => !f.deletedAt)).toMatchObject({ activeTo: '2027-08-20', periodicity: { anchorDate: '2027-08-20' } });
    expect(t(ligne())).toContain('une seule fois, le 20 août 2027');
  });
});

describe('[niveau 2] #592 — à l’étape de l’assistant (point 1, ajouté par l’auditeur)', () => {
  it('la case y est, décochée ; cochée, elle déclare la même dépense, et la carte de l’étape la dit pareil', async () => {
    fixerLeJour('2027-01-20');
    await ouvrirLApplication();
    await arriverAuxComptes();
    expect(await etape('Pas tous les mois')).toBe(true);
    const f = () => tous('main form').find((x) => etiquette('Une seule fois', x))!;
    expect(etiquette('Une seule fois', f())!.querySelector('input')!.checked).toBe(false);
    await mettre('Une seule fois', true, f());
    expect(etiquette('Elle revient', f())).toBeUndefined();
    await mettre('Quoi', 'Mariage', f());
    await mettre('Montant de la dépense', '3000', f());
    await mettre('Date de la dépense', '2027-08-15', f());
    expect(t(f())).toContain('Soit 375,00 € à mettre de côté par période, sur 8 périodes');
    f().dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await rendu();
    const posee = tous('main .card.tirelire').find((c) => c.querySelector<HTMLInputElement>('input.nom')?.value === 'Mariage')!;
    expect(t(posee)).toContain('une seule fois, le 15 août 2027');
    expect(t(posee)).toContain('375,00 € à mettre de côté par période, sur 8 périodes');
  });
});
