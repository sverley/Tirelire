/** #940 et #923 réunis : ce qu'une clé d'avant a fermé s'ouvre encore, chez qui la tient. */
import { expect, it } from 'vitest';
import { datasetFileKeys, openSealedFile, sealFile, type LedgerStore } from '../src/index.js';
import { cle, entrer, groupe, instance, radier } from './radier-923-essai.js';

it('[niveau 4] 923, 31 · un fichier fermé avant deux radiations s’ouvre avec les clés de l’instance, celle d’aujourd’hui en tête', async () => {
  const [a] = (await groupe('a', 'b')) as [LedgerStore, LedgerStore];
  const contenu = new TextEncoder().encode('{"format":"tirelire-budget","version":11}');
  const avant = await sealFile(contenu, datasetFileKeys(a));
  for (const nom of ['x', 'y']) {
    const n = await instance(nom);
    entrer(a, n);
    radier(a, n);
  }
  const cles = datasetFileKeys(a);
  expect(cles).toHaveLength(3);
  expect(cles[0]).toEqual({ jeu: cle(a) });
  await expect(openSealedFile(avant, cles.slice(0, 1))).rejects.toMatchObject({ reason: 'aucune-cle' });
  expect((await openSealedFile(avant, cles)).bytes).toEqual(contenu);
});
