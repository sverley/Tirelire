// @vitest-environment jsdom
/**
 * Harnais d'audit de #876 (point 2), hors registre : les textes de l'écran, au mot près. Ceux du cœur et de la ligne de
 * commande sont dans `packages/core/test`, du même nom.
 */
import { describe, expect, it } from 'vitest';
import { FORMAT_VERSION } from '@tirelire/core';
import { attendre, ecran, ouvrirLApplication } from './ecran';
import { bouton, donner, page } from './jeuxDEssai';
import { apresLaV04, demandes, V04 } from './reprise-818-scene';

const dit = () => [...demandes, page()].join(' ').replace(/\s+/g, ' ');

describe('[niveau 3] #876 · point 2 — ce que l’écran dit d’un format', () => {
  it('l’écran de reprise', async () => {
    await apresLaV04();
    for (const texte of [
      'Vos données sont au format 11, celui de Tirelire v0.4',
      `Elles vont être reprises au format ${FORMAT_VERSION}, celui de cette version, sans rien perdre. Rien ne change dans ce navigateur avant que vous les ouvriez.`,
      'Vous pouvez d\'abord en enregistrer une copie. Elle est chiffrée, et s\'ouvre avec cette version de Tirelire, pas avec l\'ancienne',
    ])
      expect(dit()).toContain(texte);
  });

  it('un fichier choisi dans Réglages', async () => {
    await ouvrirLApplication();
    await ecran('Réglages');
    await donner('Importer un fichier', V04);
    await attendre(() => demandes.length > 0 || !!bouton('Remplacer les données ouvertes'), 'la question');
    expect(dit()).toContain('Il est au format 11, celui de Tirelire v0.4 : ses données seront reprises, sans rien perdre, et lui ne changera pas.');
  });
});
