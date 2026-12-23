import { describe, expect, it } from 'vitest';
import { lireReleve, newProfileFromRows, ambiguiteDesDates, parseRows, profilDuReleve, emptyLedger } from '../src/index.js';

const utf8 = (s: string) => new TextEncoder().encode(s);
const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const lire = async (octets: Uint8Array, nom: string) => {
  const r = await lireReleve(octets, nom);
  if (r.format === 'ofx') throw new Error('ofx');
  const profil = newProfileFromRows('p', 'r', r.rows, r.valeurs);
  return { format: r.format, rows: r.rows, profil, lus: parseRows(r.rows, profil, r.valeurs), ambigu: ambiguiteDesDates(r.rows, profil, r.valeurs) };
};
const EN_TETE = ['Date', 'Libellé', 'Montant', 'Num Compte'];
const LIGNES = [
  ['02/03/2026', 'CARTE ÉPICERIE', '-12,50', '00012345678'],
  ['03/03/2026', 'VIREMENT', '+12,5', '00012345678'],
  ['04/03/2026', 'LOYER', '-1 234,56 €', '00012345678'],
];
const texte = (sep: string) => [EN_TETE, ...LIGNES].map((l) => l.join(sep)).join('\n');

describe('texte nommé .xls', () => {
  it('séparé : comme le .csv [niveau 4]', async () => {
    const iso = 'Date,Libellé,Montant\n2026-03-02,CARTE ÉPICERIE,"-12,50"\n';
    for (const contenu of [texte(';'), texte('\t'), iso]) {
      for (const octets of [utf8(contenu), latin1(contenu)]) {
        const attendu = await lire(octets, 'r.csv');
        for (const nom of ['r.xls', 'r.XLSX']) expect(await lire(octets, nom)).toEqual(attendu);
      }
    }
  });

  it('page HTML : le texte de chaque cellule, en UTF-8 ou Windows-1252 [niveau 4]', async () => {
    const cellule = (s: string) => `<td style="x:'>'">\n  <span>${s.replace('É', '&Eacute;').replace(/ €/, '&nbsp;&euro;')}</span>\n</td>`;
    const page = `<!DOCTYPE html><html><head><!-- <table> --><style>td{}</style></head><body><table>\n<tr>${EN_TETE.map((e) => `<th>${e}</th>`).join('')}</tr>\n${LIGNES.map((l) => `<tr>${l.map(cellule).join('')}</tr>`).join('\n')}\n<tr><td></td></tr></table></body></html>`;
    const attendu = await lire(utf8(texte('\t')), 'r.csv');
    for (const octets of [utf8(page), latin1(page)]) {
      const lu = await lire(octets, 'r.xls');
      expect(lu.lus.rows.map((r) => ({ ...r, amount: r.amount }))).toEqual(attendu.lus.rows);
      expect(lu.lus.errors).toEqual([]);
      expect(lu.format).toBe('delimited');
    }
  });

  it('page HTML : colspan et rowspan gardent les colonnes [niveau 4]', async () => {
    const page = '<table><tr><td colspan="3">Relevé</td></tr><tr><th>Date</th><th>Libellé</th><th>Montant</th></tr><tr><td rowspan=2>02/03/2026</td><td>a</td><td>-1,00</td></tr><tr><td>b</td><td>-2,00</td></tr></table>';
    const { rows } = await lire(utf8(page), 'r.xls');
    expect(rows).toEqual([['Relevé'], ['Date', 'Libellé', 'Montant'], ['02/03/2026', 'a', '-1,00'], ['', 'b', '-2,00']]);
  });

  it('un profil enregistré avec les lignes vides du préambule retrouve son en-tête [niveau 4]', async () => {
    const { rows } = await lire(utf8(`Relevé\n\n${texte(';')}`), 'r.xls');
    const ancien = { ...newProfileFromRows('p', 'r', rows), headerRow: 2 };
    const ledger = { ...emptyLedger(), importProfiles: [ancien] };
    expect(profilDuReleve(ledger, rows, 'r.xls', 'q').profile.headerRow).toBe(1);
  });
});
