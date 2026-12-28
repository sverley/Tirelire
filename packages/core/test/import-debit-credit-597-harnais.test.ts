/**
 * Harnais d'audit de #597 : un relevé qui écrit « 0,00 » dans la colonne vide, débit ou crédit,
 * s'importe avec les bons montants.
 *
 * Composé par l'auditeur des tests du codeur, retenus et complétés. Tout de niveau 0 : un montant
 * enregistré faux reste faux après correction du code (points 1 à 5), et une clé changée ferait
 * importer deux fois la même opération (point 6, D09). La documentation (point 7) est vérifiée à la
 * relecture. Relevés inventés, composés ici (D84).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import * as XLSX from '@e965/xlsx';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS,
  LedgerStore,
  exampleLedger,
  normalizeLabel,
  operationKey,
  parseRows,
  type ImportProfile,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();

const profil = (extra: Partial<ImportProfile> = {}): ImportProfile => ({
  id: 'p', name: 'p', source: 'bank', encoding: 'auto', delimiter: 'auto', headerRow: 0,
  columns: { date: 'Date', label: 'Libellé', debit: 'Débit', credit: 'Crédit' },
  dateFormat: 'DMY', debitPositive: true, accountMap: {}, accountId: 'a', ...extra,
});

/** Les lignes d'un relevé à débit et crédit : [débit, crédit]. */
const lire = (cellules: Array<[string, string]>, p = profil()) =>
  parseRows([['Date', 'Libellé', 'Débit', 'Crédit'], ...cellules.map(([d, c], i) => [`${10 + i}/01/2026`, `L${i}`, d, c])], p);
const montants = (cellules: Array<[string, string]>, p = profil()) => lire(cellules, p).rows.map((r) => r.amount);

/** Les vides (aucun chiffre) et les zéros du « Fait quand ». */
const VIDES = ['', ' ', '-', '€'];
const ZEROS = ['0,00', '0', '0.00', '-0,00', '0,00 €'];

/** Écrit l'exemple dans un fichier, importe le relevé par la commande `importer`, et rend ce qui est proposé et ce qui est enregistré. */
async function importer(nom: string, releve: Uint8Array) {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
  const ex = exampleLedger();
  for (const [k, v] of Object.entries(ex.settings)) store.setSetting(k as never, v as never);
  for (const key of LEDGER_KEYS) for (const row of ex[key] as never[]) store.upsert(key, row);
  const dossier = mkdtempSync(join(tmpdir(), 'h597-'));
  const chemin = join(dossier, 'budget.sqlite');
  writeFileSync(chemin, store.export());
  store.close();
  writeFileSync(join(dossier, nom), releve);
  const jouer = async (args: string[]) => {
    let sortie = '';
    let erreur = '';
    const code = await executer(args, { cwd: dossier, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
    expect(code, erreur).toBe(0);
    return JSON.parse(sortie) as Record<string, any>;
  };
  const args = ['importer', 'budget.sqlite', '--releve', nom, '--compte-cible', 'acc-principal'];
  const proposition = await jouer(args);
  await jouer([...args, '--valider', proposition['proposal']]);
  const relu = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(chemin)) });
  const connues = new Set(ex.operations.map((o) => o.id));
  const enregistrees = relu.load().operations.filter((o) => !connues.has(o.id)).map((o) => [o.label, o.amount]).sort();
  relu.close();
  return { proposition, enregistrees };
}

const CONSTAT = [
  ['15/01/2026', 'SALAIRE', '0,00', '150,00'],
  ['16/01/2026', 'COURSES', '20,00', '0,00'],
];
const csv = (lignes: string[][]) => new TextEncoder().encode([['Date', 'Libellé', 'Débit', 'Crédit'], ...lignes].map((l) => l.join(';')).join('\n') + '\n');
/** Le constat en classeur : des montants en nombres, au format à deux décimales et euro. */
function classeur(): Uint8Array {
  const ws = XLSX.utils.aoa_to_sheet([['Date', 'Libellé', 'Débit', 'Crédit'], ['15/01/2026', 'SALAIRE', 0, 150], ['16/01/2026', 'COURSES', 20, 0]]);
  for (const c of ['C2', 'D2', 'C3', 'D3']) ws[c]!.z = '#,##0.00 €';
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Relevé');
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}

describe('[niveau 0] #597 · débit et crédit séparés', () => {
  it('point 1 : le relevé du constat, texte ou Excel, enregistre +150,00 et −20,00', async () => {
    for (const [nom, releve] of [['r.csv', csv(CONSTAT)], ['r.xlsx', classeur()]] as const) {
      const r = await importer(nom, releve);
      expect(r.proposition['unreadable'], nom).toEqual([]);
      expect(r.enregistrees, nom).toEqual([['COURSES', -2000], ['SALAIRE', 15000]]);
    }
  });

  it('point 2 : un seul montant, l’autre vide ou à zéro, le signe inchangé', () => {
    const autres = [...VIDES, ...ZEROS];
    expect(montants(autres.map((z) => [z, '150,00']))).toEqual(autres.map(() => 15000));
    expect(montants(autres.map((z) => ['20,00', z]))).toEqual(autres.map(() => -2000));
    expect(montants([['-20,00', '0'], ['20,00', '0']], profil({ debitPositive: false }))).toEqual([-2000, 2000]);
  });

  it('points 3 et 4 : deux montants ou une cellule illisible, la ligne seule est écartée, dite et non enregistrée', async () => {
    const r = await importer('r.csv', csv([
      ['10/01/2026', 'DEUX', '20,00', '150,00'],
      ['11/01/2026', 'DEBIT', '20,00 EUR', '0,00'],
      ['12/01/2026', 'CREDIT', '5,00', '1,00 EUR'],
      ['13/01/2026', 'BONNE', '0,00', '12,00'],
    ]));
    expect(r.proposition['unreadable']).toEqual([
      { line: 2, message: 'Débit et crédit tous deux remplis : « 20,00 » et « 150,00 ».' },
      { line: 3, message: 'Débit illisible : « 20,00 EUR ».' },
      { line: 4, message: 'Crédit illisible : « 1,00 EUR ».' },
    ]);
    expect(r.enregistrees).toEqual([['BONNE', 1200]]);
  });

  it('point 5 : aucun montant', () => {
    const lu = lire([['0,00', '0,00'], ['-0,00', ''], ['', '0'], ['', '-']]);
    expect(lu.rows.map((r) => r.amount)).toEqual([0, 0, 0]);
    expect(lu.errors).toEqual([{ line: 5, message: 'Montant illisible.' }]);
  });

  it('une seule des deux colonnes au profil : l’absente compte pour vide', () => {
    for (const [colonne, signe] of [['debit', -1], ['credit', 1]] as const) {
      const p = profil({ columns: { date: 'Date', label: 'Libellé', [colonne]: 'Somme' } });
      const cellules = ['20,00', '0,00', '-', '20,00 EUR'];
      const lu = parseRows([['Date', 'Libellé', 'Somme'], ...cellules.map((c, i) => [`${10 + i}/01/2026`, `L${i}`, c])], p);
      expect(lu.rows.map((r) => r.amount), colonne).toEqual([signe * 2000, 0]);
      expect(lu.errors.map((e) => e.line), colonne).toEqual([4, 5]);
      expect(lu.errors[1]!.message, colonne).toContain('« 20,00 EUR »');
    }
  });

  it('point 6 : la colonne sans montant laissée vide, les mêmes montants, clés et lignes illisibles', () => {
    const lu = lire([['', '150,00'], ['20,00', ''], ['-', '7,50'], ['', '']]);
    expect(lu.rows.map((r) => operationKey('a', r.date, r.amount, normalizeLabel(r.label), 0))).toEqual(
      ([['2026-01-10', 15000, 'L0'], ['2026-01-11', -2000, 'L1'], ['2026-01-12', 750, 'L2']] as const).map(([d, m, l]) => operationKey('a', d, m, normalizeLabel(l), 0)),
    );
    expect(lu.errors).toEqual([{ line: 5, message: 'Montant illisible.' }]);
  });

  it('point 6 : une colonne « Montant » remplie se lit sur elle seule', () => {
    const p = profil({ columns: { date: 'Date', label: 'Libellé', amount: 'Montant', debit: 'Débit' } });
    const lu = parseRows([['Date', 'Libellé', 'Montant', 'Débit'], ['10/01/2026', 'X', '-3,00', '9,00 EUR'], ['11/01/2026', 'Y', '', '4,00'], ['12/01/2026', 'Z', 'n/a', '4,00']], p);
    expect(lu.rows.map((r) => r.amount)).toEqual([-300, -400]);
    expect(lu.errors).toEqual([{ line: 4, message: 'Montant illisible.' }]);
  });
});
