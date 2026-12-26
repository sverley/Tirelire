/**
 * Tests du codeur, #911 : la bibliothèque de lecture des classeurs. Classeurs inventés (D84).
 */
import * as XLSX from '@e965/xlsx';
import { describe, expect, it } from 'vitest';
import { lireExcel } from '../src/ecran-import.js';

const RESERVES = ['__proto__', 'constructor', 'prototype'];
const PROTOTYPES = [Object.prototype, Array.prototype, Function.prototype, String.prototype, Number.prototype];
const releverPrototypes = () => PROTOTYPES.map((p) => Reflect.ownKeys(p).map(String).sort());

/** Un `.xlsx` dont les noms « _nomN_ » sont remplacés, dans ses fichiers, par le nom voulu. */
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
    if (!texte.includes('_nom0_')) continue;
    remplacements++;
    fichier.content = Buffer.from(texte.replaceAll('_nom0_', nom));
    fichier.size = fichier.content.length;
  }
  expect(remplacements).toBeGreaterThan(2);
  return new Uint8Array(XLSX.CFB.write(zip, { type: 'buffer', fileType: 'zip' }) as Buffer);
}

describe('#911 [niveau 4]', () => {
  it.each(RESERVES)('point 3 : un classeur qui nomme « %s » se lit ou se refuse, sans toucher un prototype', async (nom) => {
    const octets = classeurReserve(nom);
    const avant = releverPrototypes();
    await lireExcel(octets).catch((e: unknown) => expect(e).toBeInstanceOf(Error));
    expect(releverPrototypes()).toEqual(avant);
  });

  it('point 2 : un .xls d’avant Excel 97 garde, hors de la page, ses caractères de la page de codes 1252', async () => {
    const wb = { SheetNames: ['a'], Sheets: { a: XLSX.utils.aoa_to_sheet([['QQZZ']]) } };
    const octets = Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'biff5' }) as Buffer);
    // « É é € œ » en 1252, à la place des lettres témoins.
    const ou = octets.indexOf('QQZZ', 0, 'latin1');
    expect(ou).toBeGreaterThan(0);
    octets.set([0xc9, 0xe9, 0x80, 0x9c], ou);
    expect((await lireExcel(new Uint8Array(octets))).rows).toEqual([['Éé€œ']]);
  });
});
