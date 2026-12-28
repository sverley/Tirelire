/** #905 et #923 réunis : les clés d'avant qu'une instance a gardées ouvrent un fichier du jeu, et n'en ferment plus. */
import { expect, it } from 'vitest';
import type { InstanceState } from '@tirelire/core';
import { clesDeLInstance, clesDOuvertureDeLInstance } from '../src/lib/jeux';

const cle = (n: number) => btoa(String.fromCharCode(...new Uint8Array(32).fill(n))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

it('[niveau 4] la clé d’aujourd’hui seule ferme ; celles d’avant ouvrent aussi', () => {
  const [ici, avant] = [cle(1), cle(2)];
  const instance = { local: { dataset_key: ici, former_keys: JSON.stringify([avant]) } } as unknown as InstanceState;
  expect(clesDeLInstance(instance)).toEqual([{ jeu: ici }]);
  expect(clesDOuvertureDeLInstance(instance)).toEqual([{ jeu: ici }, { jeu: avant }]);
  expect([clesDeLInstance(undefined), clesDOuvertureDeLInstance(undefined)]).toEqual([[], []]);
});
