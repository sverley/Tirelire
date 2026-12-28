// @vitest-environment jsdom
/**
 * Harnais d'audit de #899 — ce que le raccourci d'une sous-catégorie dit à l'écran Catégories (point 17), sur
 * l'application montée sans navigateur. Écrit par l'auditeur ; le reste du harnais est dans le cœur
 * (`exemple-capacites-899-harnais.test.ts`, `exemple-complet.test.ts`). Hors registre, de niveau 2 : D43.
 */
import { expect, it } from 'vitest';
import { alive } from '@tirelire/core';
import { cliquer, ecran, ouvrirLApplication, projet, t, tous } from './ecran';

const dit = (nom: string) => t(tous('main .propositions .prop').find((p) => t(p.querySelector('.n')) === `+ ${nom}`)?.querySelector('.v'));

it('[niveau 2] #899 · 17 — le raccourci dit la parente avant le geste, quand elle est là, et la sous-catégorie s’y range ; sinon il ne dit que sa nature, et elle s’ajoute seule', async () => {
  await ouvrirLApplication();
  expect(await ecran('Catégories')).toBe(true);
  expect([dit('Courses'), dit('Alimentation'), dit('Salaire')]).toEqual(['dépense', 'dépense', 'revenu']);
  expect(await cliquer('+ Courses')).toBe(true);
  expect(await cliquer('+ Alimentation')).toBe(true);
  expect(dit('Marché')).toBe('dépense, dans « Alimentation »');
  expect(await cliquer('+ Marché')).toBe(true);
  const cats = alive(projet().categories);
  const parente = (nom: string) => cats.find((x) => x.id === cats.find((c) => c.name === nom)!.parentId)?.name;
  expect([cats.length, parente('Courses'), parente('Marché')]).toEqual([3, undefined, 'Alimentation']);
});
