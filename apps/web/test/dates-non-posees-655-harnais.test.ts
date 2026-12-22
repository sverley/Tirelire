// @vitest-environment jsdom
/**
 * Harnais d'audit de #655 — l'écran Flux prévus, sur l'application montée sans navigateur (`ecran.ts`).
 * Le cœur et la ligne de commande sont dans `packages/core/test/dates-non-posees-655-harnais.test.ts`.
 * Niveau 0 : une date enregistrée sans avoir été posée reste dans le fichier après correction du code.
 */
import { describe, expect, it } from 'vitest';
import { alive, type ISODate, type PlannedFlow } from '@tirelire/core';
import { champ, cliquerExactement, ecran, fixerLeJour, ouvrirLApplication, projet, saisir, t, tous } from './ecran';

const BOUTONS = ['Ajouter un revenu', 'Ajouter une charge fixe'];

async function ouvrir(jour: ISODate, bouton: string): Promise<void> {
  fixerLeJour(jour);
  await ouvrirLApplication();
  expect(await ecran('Flux prévus')).toBe(true);
  expect(await cliquerExactement(bouton)).toBe(true);
}
async function ajouter(nom: string, montant: string): Promise<PlannedFlow[]> {
  await saisir(champ('Quoi ?').el, nom);
  await saisir(champ('Combien ?').el, montant);
  expect(await cliquerExactement('Ajouter')).toBe(true);
  return alive(projet().plannedFlows).filter((f) => f.name === nom);
}
const nomsMontres = () => tous<HTMLInputElement>('main .ligne-flux input.nom').map((i) => i.value);

describe('[niveau 0] #655 · 1, 2 — à l’écran, les dates partent vides et ne s’enregistrent que posées', () => {
  it('« Actif à partir du » et « Actif jusqu’au » vides, pour les deux genres et aux deux dates de lecture', async () => {
    for (const jour of ['2026-10-10', '2026-12-22'])
      for (const bouton of BOUTONS) {
        await ouvrir(jour, bouton);
        expect([champ('Actif à partir du').valeur, champ("Actif jusqu'au").valeur], `${bouton}, ${jour}`).toEqual(['', '']);
      }
  });

  it('« Scolarité » le 22/12/2026, « Prime » aux deux dates : ni début ni fin, et la ligne se montre sans toucher au filtre', async () => {
    const cas = [
      ['2026-12-22', 'Ajouter une charge fixe', 'Scolarité', '80,00'],
      ['2026-10-10', 'Ajouter un revenu', 'Prime', '300,00'],
      ['2026-12-22', 'Ajouter un revenu', 'Prime', '300,00'],
    ] as const;
    for (const [jour, bouton, nom, montant] of cas) {
      await ouvrir(jour, bouton);
      const lignes = await ajouter(nom, montant);
      expect(lignes.map((f) => [f.activeFrom, f.activeTo]), `${nom}, ${jour}`).toEqual([[undefined, undefined]]);
      expect(nomsMontres(), `${nom}, ${jour}`).toContain(nom);
    }
    expect(t(document.querySelector('main h1'))).toBe('Flux prévus');
  });

  it('une date posée s’enregistre telle quelle ; posée puis vidée, elle n’est pas posée', async () => {
    await ouvrir('2026-12-22', 'Ajouter une charge fixe');
    await saisir(champ('Actif à partir du').el, '2027-01-01');
    await saisir(champ("Actif jusqu'au").el, '2027-06-30');
    await saisir(champ("Actif jusqu'au").el, '');
    expect((await ajouter('Scolarité', '80,00')).map((f) => [f.activeFrom, f.activeTo])).toEqual([['2027-01-01', undefined]]);
  });
});
