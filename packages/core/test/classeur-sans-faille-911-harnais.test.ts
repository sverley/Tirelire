/**
 * Harnais d'audit de #911 : la bibliothèque qui lit les classeurs. Classeurs inventés (D84).
 */
import * as XLSX from '@e965/xlsx';
import { describe, expect, it } from 'vitest';
import { lireExcel } from '../src/ecran-import.js';

const RESERVES = ['__proto__', 'constructor', 'prototype'];
const PROTOTYPES = [Object.prototype, Array.prototype, Function.prototype, String.prototype, Number.prototype];
/** Chaque propriété de chaque prototype, avec sa valeur : un ajout comme un remplacement se voient. */
const releverPrototypes = () =>
  PROTOTYPES.map((p) => new Map(Reflect.ownKeys(p).map((c) => [c, Object.getOwnPropertyDescriptor(p, c)!.value as unknown])));

/**
 * Un `.xlsx` où le nom voulu est celui de la feuille, d'une propriété, d'un nom défini et la cellule
 * qu'un commentaire vise : par ce dernier, la bibliothèque d'avant #911 écrivait dans
 * `Object.prototype` (GHSA-4r6h-8v6p-xvw6).
 */
function classeurReserve(nom: string): Uint8Array {
  const feuille = XLSX.utils.aoa_to_sheet([['_nom0_', 'Montant'], ['_nom0_', 1]]);
  feuille['A2']!.c = [{ a: '_nom0_', t: 'note' }];
  const wb: XLSX.WorkBook = {
    SheetNames: ['_nom0_'],
    Sheets: { _nom0_: feuille },
    Props: { Title: '_nom0_' },
    Custprops: { _nom0_: '_nom0_' },
    Workbook: { Names: [{ Name: '_nom0_', Ref: '_nom0_!$A$1' }] },
  };
  const zip = XLSX.CFB.read(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer' });
  let remplacements = 0;
  for (const fichier of zip.FileIndex) {
    if (!fichier.content?.length) continue;
    const texte = Buffer.from(fichier.content as number[]).toString('utf8');
    const change = texte.replaceAll('_nom0_', nom).replace('<comment ref="A2"', `<comment ref="${nom}"`);
    if (change === texte) continue;
    remplacements++;
    fichier.content = Buffer.from(change);
    fichier.size = fichier.content.length;
  }
  expect(remplacements).toBeGreaterThan(2);
  return new Uint8Array(XLSX.CFB.write(zip, { type: 'buffer', fileType: 'zip' }) as Buffer);
}

describe('#911', () => {
  it('[niveau 0] point 3 : « __proto__ », « constructor » ou « prototype » se lit ou se refuse, aucun prototype changé', async () => {
    const avant = releverPrototypes();
    try {
      for (const nom of RESERVES) {
        await lireExcel(classeurReserve(nom)).catch((e: unknown) => expect(e).toBeInstanceOf(Error));
        expect(releverPrototypes(), nom).toEqual(avant);
      }
    } finally {
      // Une pollution constatée ne doit pas rester pour la suite du fichier.
      for (const [i, p] of PROTOTYPES.entries())
        for (const c of Reflect.ownKeys(p)) if (!avant[i]!.has(c)) Reflect.deleteProperty(p, c);
    }
  });

  it('[niveau 2] point 2 : un .xls d’avant Excel 97 garde, hors de la page, ses caractères de la page de codes 1252', async () => {
    const wb = { SheetNames: ['a'], Sheets: { a: XLSX.utils.aoa_to_sheet([['QQZZ']]) } };
    const octets = Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'biff5' }) as Buffer);
    // « É é € œ » en 1252, à la place des lettres témoins.
    const ou = octets.indexOf('QQZZ', 0, 'latin1');
    expect(ou).toBeGreaterThan(0);
    octets.set([0xc9, 0xe9, 0x80, 0x9c], ou);
    expect((await lireExcel(new Uint8Array(octets))).rows).toEqual([['Éé€œ']]);
  });
});
