import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { lireReleve, newProfileFromRows, parseRows } from '../src/index.js';

const octets = (texte: string) => new TextEncoder().encode(texte);
const separe = (s: string) => ['Date', 'Libellé', 'Montant'].join(s) + '\n' + ['02/03/2026', 'ACHAT', '-12,50'].join(s) + '\n';
const html = '<html><body><table><tr><td>Date</td><td>Libellé</td><td>Montant</td></tr><tr><td>02/03/2026</td><td>ACHAT</td><td>-12,50</td></tr></table></body></html>';

async function lu(contenu: Uint8Array, nom: string) {
  const releve = await lireReleve(contenu, nom);
  if (releve.format === 'ofx') throw new Error('OFX inattendu');
  const profil = newProfileFromRows('p', nom, releve.rows, releve.valeurs);
  return { releve, lignes: parseRows(releve.rows, profil, releve.valeurs).rows };
}

describe('[niveau 4] un texte nommé .xls ou .xlsx (#598)', () => {
  it.each([
    ['tabulations', separe('\t')],
    ['points-virgules', separe(';')],
  ])('point 13, %s : jour et montant lus comme un texte', async (_, texte) => {
    for (const nom of ['releve.xls', 'releve.xlsx']) {
      const { releve, lignes } = await lu(octets(texte), nom);
      expect(releve.valeurs).toBeUndefined();
      expect(lignes.map((l) => [l.date, l.amount])).toEqual([['2026-03-02', -1250]]);
    }
  });

  it('point 13, page HTML : le jour lu comme aujourd’hui', async () => {
    const { lignes } = await lu(octets(html), 'releve.xls');
    expect(lignes.map((l) => l.date)).toEqual(['2026-03-02']);
  });

  it.each(['xlsx', 'biff8', 'biff5', 'xlml'] as const)('point 13 : un vrai classeur %s garde ses valeurs', async (bookType) => {
    const feuille: XLSX.WorkSheet = XLSX.utils.aoa_to_sheet([['Date', 'Montant']]);
    feuille['A2'] = { t: 'n', v: 46083, z: 'm/d/yy' };
    feuille['B2'] = { t: 'n', v: -1234.56, z: '0' };
    feuille['!ref'] = 'A1:B2';
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, feuille, 'Relevé');
    const { lignes } = await lu(new Uint8Array(XLSX.write(wb, { type: 'array', bookType })), 'releve.xls');
    expect(lignes.map((l) => [l.date, l.amount])).toEqual([['2026-03-02', -123456]]);
  });
});
