// @vitest-environment jsdom
/**
 * Harnais d'audit de #594, hors registre : le point 8, sans navigateur. Le refus lui-même est dans
 * `enregistrement-refuse-594-harnais.test.ts` ; ici, seul compte ce que l'accueil montre tant qu'il dure.
 */
import { expect, it } from 'vitest';
import { app, ouvrirLApplication, rendu, t } from './ecran';

it('[niveau 3] #594 · 8. tant que le message est là, l’accueil ne montre pas en plus son signal sur la sûreté des données ; il revient ensuite', async () => {
  const signal = 'Vos données peuvent être effacées par le navigateur';
  await ouvrirLApplication();
  app.setSetting('periodStartDay', 5);
  await app.ecrireMaintenant();
  app.persistance = 'refusee';
  await rendu();
  expect(t(document.body)).toContain(signal);
  app.enregistrementRefuse = true;
  await rendu();
  expect(document.querySelector('.refus-enregistrement')).not.toBeNull();
  expect(t(document.body)).not.toContain(signal);
  app.enregistrementRefuse = false;
  await rendu();
  expect(t(document.body)).toContain(signal);
});
