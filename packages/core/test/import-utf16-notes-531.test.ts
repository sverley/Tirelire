import { describe, expect, it } from 'vitest';
import { decodeBytes, parseCsv } from '../src/csv.js';
import { newProfileFromRows } from '../src/importer.js';
import { lireReleve, RELEVE_ENCODAGE_INCONNU } from '../src/ecran-import.js';

const TEXTE = 'Date\tLibellé\tMontant\tNotes\r\n02/10/2028\tCARTE X\t-12,50\tCARTE X1234 02/10 ÉPICERIE\r\n';

function utf16(texte: string, be: boolean, bom: boolean): Uint8Array {
  const out: number[] = bom ? (be ? [0xfe, 0xff] : [0xff, 0xfe]) : [];
  for (let i = 0; i < texte.length; i++) {
    const c = texte.charCodeAt(i);
    out.push(...(be ? [c >> 8, c & 0xff] : [c & 0xff, c >> 8]));
  }
  return new Uint8Array(out);
}

describe('#531 · UTF-16 et « Notes »', () => {
  it.each([
    ['petit-boutiste avec marque', false, true],
    ['petit-boutiste sans marque', false, false],
    ['gros-boutiste avec marque', true, true],
    ['gros-boutiste sans marque', true, false],
  ])('[niveau 4] UTF-16 %s : mêmes lignes que l’UTF-8', (_n, be, bom) => {
    const lu = parseCsv(decodeBytes(utf16(TEXTE, be, bom)));
    expect(lu).toEqual(parseCsv(decodeBytes(new TextEncoder().encode(TEXTE))));
    expect(lu[1]![1]).toBe('CARTE X');
  });

  it('[niveau 4] UTF-8 et Windows-1252 se lisent encore', () => {
    expect(decodeBytes(new TextEncoder().encode('é;à'))).toBe('é;à');
    expect(decodeBytes(Uint8Array.from([0xe9, 0x3b, 0xe0]))).toBe('é;à');
  });

  it('[niveau 4] « Notes », « Mémo » se proposent en libellé complet ; un libellé complet déjà deviné l’emporte', () => {
    expect(newProfileFromRows('p', 'p', parseCsv(TEXTE)).columns.fullLabel).toBe('Notes');
    expect(newProfileFromRows('p', 'p', [['Date', 'Libellé', 'Montant', 'mémo']]).columns.fullLabel).toBe('mémo');
    expect(newProfileFromRows('p', 'p', [['Date', 'Libellé', 'Montant', 'Notes', 'Détail']]).columns.fullLabel).toBe('Détail');
    expect(newProfileFromRows('p', 'p', [['Date', 'Montant', 'Notes']]).columns.fullLabel).toBeUndefined();
  });

  it('[niveau 4] un fichier à octets nuls (UTF-32) est refusé avec le message d’encodage', async () => {
    const o = Uint8Array.from([0xff, 0xfe, 0, 0, 0x44, 0, 0, 0, 0x61, 0, 0, 0]);
    await expect(lireReleve(o, 'x.csv')).rejects.toThrow(RELEVE_ENCODAGE_INCONNU);
  });
});
