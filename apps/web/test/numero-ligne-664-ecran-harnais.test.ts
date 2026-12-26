// @vitest-environment jsdom
/**
 * Harnais d'audit de #664 à l'écran Import, sans navigateur : le numéro des lignes illisibles, après une
 * correction du profil aussi, et la case de chaque doublon probable. Niveau 2, comme au harnais du cœur.
 * Relevés inventés (D84).
 */
import { describe, expect, it } from 'vitest';
import { allerA, app, attendre, cliquer, ouvrirLApplication, projet, rendu, saisir, t, tous } from './ecran';

// Titre, ligne vide, en-tête, une opération, une date illisible (ligne 5), une ligne vide, deux opérations.
const RELEVE =
  'Relevé\n\nDate;Libellé;Montant\n05/11/2026;ACHAT UN;-1,00\n31/02/2026;ACHAT DEUX;-2,00\n\n05/11/2026;ACHAT QUATRE;-31,00\n05/11/2026;ACHAT CINQ;-47,00\n';
const main = () => t(document.querySelector('main'));

describe('[niveau 2] l’écran Import, le numéro de la ligne du fichier (#664)', () => {
  it('points 1, 4 et 5', async () => {
    await ouvrirLApplication();
    expect(await cliquer('Charger l\'exemple')).toBe(true);
    await attendre(() => app.ledger.accounts.some((a) => a.name === 'Livret A'), 'l’exemple');
    const modele = projet().operations.find((o) => o.accountId === 'acc-principal')!;
    for (const [id, amount, label] of [['q', -3100, 'ACHAT QUATRE'], ['c', -4700, 'ACHAT CINQ']] as const)
      app.store.upsert('operations', { ...modele, id, date: '2026-11-04', amount, label, normalizedLabel: label, origin: 'imported' });
    app.reload();

    await allerA('Import');
    const champ = document.querySelector('main input[type=file]') as HTMLInputElement;
    const fichier = new File([], 'releve.csv');
    Object.defineProperty(fichier, 'arrayBuffer', { value: async () => new TextEncoder().encode(RELEVE).slice().buffer });
    Object.defineProperty(champ, 'files', { configurable: true, value: [fichier] });
    champ.dispatchEvent(new Event('change', { bubbles: true }));
    await attendre(() => document.querySelector('main form') !== null, 'le profil');
    expect(main()).toContain('4 lignes lues');
    expect(main()).toContain('Ligne 5 : Date illisible : « 31/02/2026 »');

    // Une correction du profil relit le relevé : les numéros restent ceux du fichier.
    const cible = tous<HTMLSelectElement>('main select').find((s) => t(s.closest('label')).startsWith('Compte cible'))!;
    await saisir(cible, 'acc-principal');
    cible.dispatchEvent(new Event('change', { bubbles: true }));
    await rendu();
    expect(main()).toContain('Ligne 5 : Date illisible : « 31/02/2026 »');

    expect(await cliquer('Vérifier les doublons')).toBe(true);
    const cases = () => tous<HTMLInputElement>('main input[type=checkbox]');
    expect(cases().map((c) => c.checked)).toEqual([true, true]);
    cases()[1]!.click();
    await rendu();
    expect(cases().map((c) => c.checked)).toEqual([true, false]);
    expect(await cliquer('Importer 3')).toBe(true);
    await attendre(() => main().includes('Import terminé'), '« Import terminé »');
    const importes = projet().operations.filter((o) => o.label.startsWith('ACHAT ') && o.id !== 'q' && o.id !== 'c');
    expect(importes.map((o) => o.label).sort()).toEqual(['ACHAT CINQ', 'ACHAT QUATRE', 'ACHAT UN']); // #577 : toutes s'importent
  });
});
