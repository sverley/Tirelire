/**
 * Un fichier que l'application a enregistré, lu par les tests, avec ou sans navigateur (#905) : c'est l'entrée commune.
 * Elle vérifie qu'il est sorti chiffré, l'ouvre avec le code de secours du test, et rend ses octets.
 */
import { fileKeyFromSecret, openSealedFile, readFileKind } from '@tirelire/core';

export async function ouvrirLeFichierRemis(remis: Uint8Array | ArrayBuffer, code: string): Promise<Uint8Array> {
  const octets = new Uint8Array(remis);
  const { kind } = readFileKind(octets);
  if (kind !== 'sealed') throw new Error(`Ce fichier enregistré n’est pas chiffré : ${kind}.`);
  return (await openSealedFile(octets, [{ code: fileKeyFromSecret({ code }) }])).bytes;
}
