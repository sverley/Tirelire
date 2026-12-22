/** #597 : débit et crédit en colonnes séparées, la colonne sans montant remplie de zéros. Données inventées (D84). */
import { describe, expect, it } from 'vitest';
import { emptyLedger, parseRows, prepareImport, type ImportProfile } from '../src/index.js';

const profil = (extra: Partial<ImportProfile> = {}): ImportProfile => ({
  id: 'p', name: 'p', source: 'bank', encoding: 'auto', delimiter: 'auto', headerRow: 0,
  columns: { date: 'Date', label: 'Libellé', debit: 'Débit', credit: 'Crédit' },
  dateFormat: 'DMY', debitPositive: true, accountMap: {}, accountId: 'a', ...extra,
});

const lire = (cellules: Array<[string, string]>, p = profil()) =>
  parseRows([['Date', 'Libellé', 'Débit', 'Crédit'], ...cellules.map(([d, c], i) => [`${10 + i}/01/2026`, `L${i}`, d, c])], p);

describe('[niveau 4] #597 · débit et crédit séparés', () => {
  it('point 1 : le salaire et les courses du constat, jusqu’aux opérations préparées', () => {
    const lu = lire([['0,00', '150,00'], ['20,00', '0,00']]);
    expect(lu.errors).toEqual([]);
    const prep = prepareImport(emptyLedger({ periodStartDay: 1 }), lu.rows, profil());
    expect(prep.candidates.map((c) => c.operation.amount)).toEqual([15000, -2000]);
  });

  it('point 2 : un seul montant, l’autre vide ou à zéro, signe inchangé', () => {
    const zeros = ['', ' ', '-', '€', '0,00', '0', '0.00', '-0,00', '0,00 €'];
    expect(lire(zeros.map((z) => [z, '150,00'])).rows.map((r) => r.amount)).toEqual(zeros.map(() => 15000));
    expect(lire(zeros.map((z) => ['20,00', z])).rows.map((r) => r.amount)).toEqual(zeros.map(() => -2000));
    expect(lire([['-20,00', '0'], ['20,00', '0']], profil({ debitPositive: false })).rows.map((r) => r.amount)).toEqual([-2000, 2000]);
  });

  it('points 3 et 4 : deux montants ou une cellule illisible, la ligne seule est écartée et dite', () => {
    const lu = lire([['20,00', '150,00'], ['20,00 EUR', '0,00'], ['5,00', '1,00 EUR'], ['0,00', '12,00']]);
    expect(lu.rows.map((r) => r.amount)).toEqual([1200]);
    expect(lu.errors).toEqual([
      { line: 2, message: 'Débit et crédit tous deux remplis : « 20,00 » et « 150,00 ».' },
      { line: 3, message: 'Débit illisible : « 20,00 EUR ».' },
      { line: 4, message: 'Crédit illisible : « 1,00 EUR ».' },
    ]);
  });

  it('point 5 : aucun montant', () => {
    const lu = lire([['0,00', '0,00'], ['-0,00', ''], ['', '0'], ['', '-']]);
    expect(lu.rows.map((r) => r.amount)).toEqual([0, 0, 0]);
    expect(lu.errors).toEqual([{ line: 5, message: 'Montant illisible.' }]);
  });

  it('point 6 : une colonne « Montant » remplie se lit sur elle seule', () => {
    const p = profil({ columns: { date: 'Date', label: 'Libellé', amount: 'Montant', debit: 'Débit' } });
    const lu = parseRows([['Date', 'Libellé', 'Montant', 'Débit'], ['10/01/2026', 'X', '-3,00', '9,00 EUR'], ['11/01/2026', 'Y', '', '4,00']], p);
    expect(lu.rows.map((r) => r.amount)).toEqual([-300, -400]);
    expect(lu.errors).toEqual([]);
  });
});
