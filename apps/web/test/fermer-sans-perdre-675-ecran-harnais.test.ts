// @vitest-environment jsdom
/**
 * Harnais d'audit de #675, second fichier, hors registre — composé des tests du codeur : ce qui attend un geste
 * attend toujours (point 3), une saisie ordinaire ne demande ni message ni attente, un gros import si (points 5 et 9).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { exampleLedger } from '@tirelire/core';
import { abrisGardes as abris } from './garde';
import { allerA, app, cliquer, ecran, ouvrirLApplication, pause, projet, rouvrirLApplication, t, tous } from './ecran';

const fermer = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
/** Tape dans un champ, sans le quitter. */
function taper(el: HTMLInputElement, valeur: string): void {
  el.focus();
  el.value = valeur;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
const jour = () => projet().settings.periodStartDay;

beforeEach(async () => {
  localStorage.clear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await ouvrirLApplication();
});

describe('[niveau 2] #675 · ce qui attend un geste attend toujours', () => {
  it('3, 2 · un formulaire qui attend « Enregistrer » n’est pas enregistré, ni une valeur refusée', async () => {
    await ecran('Réglages');
    const champ = tous<HTMLInputElement>('main input[type=number]')[0]!;
    taper(champ, '12');
    const avant = jour();
    expect(fermer()).toBe(true);
    expect(jour()).toBe(avant);
    await ecran('Comptes');
    const nomDuCompte = document.querySelector<HTMLInputElement>('main .principal input')!;
    const nomAvant = projet().accounts.map((a) => a.name);
    taper(nomDuCompte, ' ');
    fermer();
    expect(projet().accounts.map((a) => a.name)).toEqual(nomAvant);
  });

  it('3 · un champ de l’assistant va dans son brouillon, pas dans le projet', async () => {
    await allerA('Plan');
    await cliquer('Construire mon budget');
    await cliquer('Commencer');
    const avant = JSON.stringify(projet());
    const champ = tous<HTMLInputElement>('main input').find((i) => i.placeholder.startsWith('Banque'))!;
    taper(champ, 'Banque Brouillon');
    fermer();
    expect(JSON.stringify(projet())).toBe(avant);
    expect(JSON.stringify(app.assistantLedger.accounts)).toContain('Banque Brouillon');
    expect(abris()).toEqual([]);
  });
});

describe('[niveau 3] #675 · rien d’autre ne change', () => {
  it('9 · sans rien à enregistrer, ou enregistré, fermer ne laisse rien dans le navigateur et ne demande rien', async () => {
    expect(fermer()).toBe(true);
    app.setSetting('periodStartDay', 8);
    expect(fermer()).toBe(true);
    expect(abris()).toHaveLength(1);
    await pause(600);
    expect(abris()).toEqual([]);
  });

  it('5 · un gros import : la confirmation, puis plus rien une fois enregistré', async () => {
    const { plannedFlowId: _flux, plannedDate: _date, ...modele } = exampleLedger().operations[0]!;
    // Des montants distincts et aucun flux nommé : 70 000 copies d'une même opération se proposeraient toutes deux à deux,
    // à la lecture de l'accueil où l'application se rouvre (#987).
    app.applyPatch({ operations: Array.from({ length: 70_000 }, (_, i) => ({ ...modele, id: `op-${i}`, label: `Achat inventé ${i}`, amount: modele.amount - i })), subOperations: [] });
    expect(fermer()).toBe(false);
    await app.ecrireMaintenant();
    expect(fermer()).toBe(true);
    app.setSetting('periodStartDay', 8);
    expect(fermer(), 'une saisie ordinaire, même dans ce gros fichier').toBe(true);
    await rouvrirLApplication();
    expect(projet().operations).toHaveLength(70_000);
  });

  it('9 · une saisie dans un gros fichier tient en peu de place, et vite', async () => {
    const l = exampleLedger();
    const modele = l.operations[0]!;
    l.operations = Array.from({ length: 12_000 }, (_, i) => ({ ...modele, id: `op-${i}`, label: `Achat inventé ${i}` }));
    l.subOperations = [];
    await app.replaceWith(l);
    app.setSetting('periodStartDay', 8);
    const debut = performance.now();
    expect(fermer()).toBe(true);
    const duree = performance.now() - debut;
    const taille = abris()[0]!.brut.length;
    expect(taille).toBeLessThan(300_000);
    expect(duree).toBeLessThan(2000);
    expect(t(document.querySelector('.refus-enregistrement'))).toBe('');
  });
});
