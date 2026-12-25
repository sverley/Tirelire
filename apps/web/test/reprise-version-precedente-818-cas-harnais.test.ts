// @vitest-environment jsdom
/**
 * Harnais d'audit de #818 (D30, D88, C5), hors registre : ce que l'application dit d'une reprise, les voies qui ouvrent un
 * fichier de la `v0.4`, et le signal de l'accueil. La reprise elle-même est dans `reprise-version-precedente-818-harnais.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { exampleLedger } from '@tirelire/core';
import { fichierV04, viergeV04 } from '../../../packages/core/test/version-precedente/projet';
import { app, attendre, ecran, ouvrirLApplication, ouvrirLesSignaux, rendu, rouvrirLApplication } from './ecran';
import { bouton, categorie, donner, page, presser, retenu } from './jeuxDEssai';
import { ANNONCE, apresLaV04, demanderLOuverture, demandes, formatGarde, V04 } from './reprise-818-scene';

describe('[niveau 2] #818 · points 5 et 7 — ce qui se dit d’une reprise', () => {
  it('dit une fois que les données sont reprises, combien de paires sont dites distinctes et où le défaire, et qu’il faut réinviter les autres appareils', async () => {
    await apresLaV04();
    await demanderLOuverture();
    for (const dit of ['Vos données sont reprises', '5 paires d’opérations', '« Ne plus les dire différentes »', '« Inviter un autre appareil »']) expect(page(), dit).toContain(dit);
    await presser('J’ai vu');
    expect(page()).not.toContain('Vos données sont reprises');
    await app.ecrireMaintenant();
    await rouvrirLApplication();
    expect(page()).not.toContain('Vos données sont reprises');
  });

  it('sans autre appareil connu ni paire qui se ressemble, il n’en est rien dit', async () => {
    await apresLaV04({ octets: fichierV04((db) => void db.run(`DELETE FROM devices WHERE id = 'bbbbbbbbbbbb'; DELETE FROM operations WHERE origin = 'imported'; DELETE FROM sub_operations; UPDATE operations SET resumed_operation_id = NULL`)) });
    await demanderLOuverture();
    expect(page()).toContain('Vos données sont reprises');
    expect(page()).not.toContain('Inviter un autre appareil');
    expect(page()).not.toContain('Ne plus les dire différentes');
  });

  it('des données vierges s’ouvrent sans cet écran, et sans rien dire', async () => {
    await apresLaV04({ octets: viergeV04(), instance: { siteId: 'aaaaaaaaaaaa' } });
    expect(app.ready).toBe(true);
    expect(page()).not.toContain(ANNONCE);
    expect(page()).not.toContain('Vos données sont reprises');
    expect(await formatGarde()).not.toBe('11');
  });
});

describe('[niveau 2] #818 · points 6 et 7 — un fichier de la v0.4 donné à l’application', () => {
  it('« Importer un fichier… » dans une application vierge : la question dit d’où il vient, et qu’il ne change pas', async () => {
    await ouvrirLApplication();
    await ecran('Réglages');
    await donner('Importer un fichier', V04);
    await attendre(() => app.ledger.operations.length > 20 || !!bouton('Remplacer les données ouvertes'), 'la question');
    const dit = [...demandes, page()].join(' ');
    expect(dit).toContain('Il vient de la version précédente de Tirelire, la v0.4');
    expect(dit).toContain('ne changera pas');
    if (bouton('Remplacer les données ouvertes')) await presser('Remplacer les données ouvertes');
    await attendre(() => app.ledger.operations.length > 20, 'les données');
    for (const texte of ['Vos données sont reprises', 'Le fichier choisi vient de la version précédente', '5 paires d’opérations']) expect(page()).toContain(texte);
    expect(page()).not.toContain('Inviter un autre appareil');
  });

  it('« Ouvrir à côté » : les données ouvertes ne changent pas, et le nouveau jeu dit d’où il vient', async () => {
    await ouvrirLApplication();
    categorie('foyer');
    await retenu();
    await ecran('Réglages');
    await donner('Importer un fichier', V04);
    await attendre(() => !!bouton('Ouvrir à côté'), 'le choix');
    expect(page()).toContain('Il vient de la version précédente de Tirelire, la v0.4');
    await presser('Ouvrir à côté');
    await attendre(() => app.jeu !== 'premier' && app.ready, 'le jeu');
    expect(page()).toContain('Le fichier choisi vient de la version précédente');
    expect(app.ledger.operations.length).toBeGreaterThan(20);
    await app.ouvrirJeu('premier');
    expect(app.ledger.categories.map((c) => c.id)).toEqual(['foyer']);
    expect(app.reprise).toBeUndefined();
  });

  it('« Créer depuis un fichier… » : de même', async () => {
    await ouvrirLApplication();
    categorie('foyer');
    await retenu();
    await ecran('Jeux de données');
    await presser('Créer un jeu de données');
    await donner('Créer depuis un fichier', V04);
    await attendre(() => app.jeu !== 'premier' && app.ready, 'le jeu');
    expect(page()).toContain('Le fichier choisi vient de la version précédente');
    expect(page()).toContain('5 paires d’opérations');
  });

  it('remplacer les données efface ce qu’une reprise d’avant avait encore à dire', async () => {
    await apresLaV04();
    await demanderLOuverture();
    await app.replaceWith(exampleLedger());
    await rendu();
    expect(page()).not.toContain('Vos données sont reprises');
  });
});

describe('[niveau 2] #818 · point 10 — le signal de l’accueil', () => {
  it('ne dit plus qu’un fichier d’aujourd’hui peut ne plus s’ouvrir à la version suivante', async () => {
    await ouvrirLApplication();
    categorie('foyer');
    await rendu();
    await attendre(() => page().includes('Sauvegarde à faire'), 'le signal');
    await ouvrirLesSignaux();
    expect(page()).toContain('la version suivante de Tirelire ouvrira un fichier d\'aujourd\'hui');
    expect(page()).toContain('une version plus lointaine peut le refuser');
    expect(page()).not.toContain('ne plus s\'ouvrir');
  });
});
