import { describe, expect, it } from 'vitest';
import { lireReleve } from '../src/index.js';

const utf8 = (s: string) => new TextEncoder().encode(s);

describe('texte nommé .xls', () => {
  it('page HTML : colspan et rowspan gardent les colonnes [niveau 4]', async () => {
    const page = '<table><tr><td colspan="3">Relevé</td></tr><tr><th>Date</th><th>Libellé</th><th>Montant</th></tr><tr><td rowspan=2>02/03/2026</td><td>a</td><td>-1,00</td></tr><tr><td>b</td><td>-2,00</td></tr></table>';
    const r = await lireReleve(utf8(page), 'r.xls');
    expect(r.format !== 'ofx' && r.rows).toEqual([['Relevé'], ['Date', 'Libellé', 'Montant'], ['02/03/2026', 'a', '-1,00'], ['', 'b', '-2,00']]);
  });
});
