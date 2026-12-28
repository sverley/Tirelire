/** #940 et #923 réunis : ce qu'une clé d'avant a fermé s'ouvre encore, chez qui la tient, et elle ne ferme plus rien. */
import { expect, it } from 'vitest';
import { datasetFileKeys, datasetOpeningKeys, openSealedFile, sealFile, type LedgerStore } from '../src/index.js';
import { cle, entrer, groupe, instance, radier } from './radier-923-essai.js';

it('[niveau 4] 923, 31 · un fichier fermé avant deux radiations s’ouvre encore ; un fichier fermé depuis ne s’ouvre pas pour un radié', async () => {
  const [a] = (await groupe('a', 'b')) as [LedgerStore, LedgerStore];
  const contenu = new TextEncoder().encode('{"format":"tirelire-budget","version":11}');
  const avant = await sealFile(contenu, datasetFileKeys(a));
  const radies: LedgerStore[] = [];
  for (const nom of ['x', 'y']) {
    const n = await instance(nom);
    entrer(a, n);
    radier(a, n);
    radies.push(n);
  }
  expect(datasetFileKeys(a)).toEqual([{ jeu: cle(a) }]);
  const cles = datasetOpeningKeys(a);
  expect(cles).toHaveLength(3);
  expect(cles[0]).toEqual({ jeu: cle(a) });
  await expect(openSealedFile(avant, datasetFileKeys(a))).rejects.toMatchObject({ reason: 'aucune-cle' });
  expect((await openSealedFile(avant, cles)).bytes).toEqual(contenu);
  const depuis = await sealFile(contenu, datasetFileKeys(a));
  for (const n of radies) await expect(openSealedFile(depuis, datasetOpeningKeys(n))).rejects.toMatchObject({ reason: 'aucune-cle' });
});
