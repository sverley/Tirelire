/**
 * Harnais d'audit de #826 : niveau 1 (I12). La ligne de commande du clone, lancée par Node sans Vitest ni
 * assemblage, importe un classeur dont le montant ou la date se lisent par leur valeur, et refuse toujours
 * un classeur illisible. Tests du codeur retenus et complétés. Classeurs inventés (D84).
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import * as XLSX from '@e965/xlsx';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const COEUR = resolve(import.meta.dirname, '..');
const DOSSIER = mkdtempSync(join(tmpdir(), 'clone-826-'));
afterAll(() => rmSync(DOSSIER, { recursive: true, force: true }));

function lancer(args: string[]) {
  return spawnSync(
    process.execPath,
    ['--experimental-transform-types', '--no-warnings', '--import', './bin/resolution-ts.mjs', 'bin/tirelire.ts', ...args],
    { cwd: COEUR, env: { PATH: process.env.PATH, INIT_CWD: DOSSIER }, encoding: 'utf8', maxBuffer: 1 << 28 },
  );
}

function clone(...args: string[]) {
  const p = lancer(args);
  expect(p.status, p.stderr).toBe(0);
  return JSON.parse(p.stdout) as Record<string, any>;
}

/** Numéro de série Excel d'un jour, au calendrier 1900 ou 1904. */
const serie = (y: number, m: number, d: number, date1904 = false) =>
  (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 864e5 - (date1904 ? 1462 : 0);

function classeur(nom: string, lignes: (string | number | { t: string; v: number; z: string })[][], date1904 = false) {
  const ws = XLSX.utils.aoa_to_sheet(lignes.map((l) => l.map((c) => (typeof c === 'object' ? null : c))));
  lignes.forEach((l, r) => l.forEach((c, j) => { if (typeof c === 'object') ws[XLSX.utils.encode_cell({ r, c: j })] = { ...c }; }));
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: lignes.length - 1, c: lignes[0]!.length - 1 } });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'a');
  if (date1904) wb.Workbook = { WBProps: { date1904: true } };
  writeFileSync(join(DOSSIER, nom), XLSX.write(wb, { type: 'buffer', bookType: nom.endsWith('.xls') ? 'biff8' : 'xlsx' }));
}

const importer = (releve: string) => ['importer', 'b.sqlite', '--releve', releve, '--compte-cible', 'acc-principal'];
const lus = (p: Record<string, any>) => p.rows.map((r: any) => [r.date, r.amount]);

describe('[niveau 1] I12 · import d’un classeur par la ligne de commande du clone (#826)', () => {
  beforeAll(() => {
    const p = clone('remplacer-donnees', 'b.sqlite', '--par-exemple');
    clone('remplacer-donnees', 'b.sqlite', '--par-exemple', '--valider', p.proposal);
  }, 60_000);

  for (const ext of ['xlsx', 'xls'])
    for (const date1904 of [false, true]) {
      const suffixe = `${date1904 ? '1904' : '1900'}.${ext}`;
      it(`montant en nombre et date de type date, ${suffixe}`, () => {
        const jour = (d: number, heure = 0) => ({ t: 'n', v: serie(2026, 10, d, date1904) + heure, z: 'm/d/yy' });
        classeur(`m${suffixe}`, [['Date', 'Libellé', 'Montant'], [jour(15), 'CARTE M', -3.456], [jour(16, 0.75), 'VIR N', 12]], date1904);
        expect(lus(clone(...importer(`m${suffixe}`)))).toEqual([['2026-10-15', -346], ['2026-10-16', 1200]]);
      }, 60_000);
      it(`débit et crédit en nombres, ${suffixe}`, () => {
        const jour = (d: number) => ({ t: 'n', v: serie(2026, 10, d, date1904), z: 'm/d/yy' });
        classeur(`d${suffixe}`, [['Date', 'Libellé', 'Débit', 'Crédit'], [jour(15), 'CARTE M', 3.5, ''], [jour(16), 'VIR N', '', 12]], date1904);
        expect(lus(clone(...importer(`d${suffixe}`)))).toEqual([['2026-10-15', -350], ['2026-10-16', 1200]]);
      }, 60_000);
    }

  // Délai (#946) : la ligne de commande est lancée trois fois ici, près de 1,8 s chacune sur la machine
  // de l’audit du 27/12 ; 60 s couvrent une machine quatre fois plus lente.
  it('validée, l’opération est au fichier', () => {
    classeur('v.xlsx', [['Date', 'Libellé', 'Montant'], ['17/10/2026', 'CARTE VALIDEE INVENTEE', -7.25]]);
    const p = clone(...importer('v.xlsx'));
    clone(...importer('v.xlsx'), '--valider', p.proposal);
    const ops = clone('operations', 'b.sqlite', '--date', '2026-10-31', '--filtre', 'all').operations;
    expect(ops.filter((o: any) => o.label === 'CARTE VALIDEE INVENTEE').map((o: any) => [o.date, o.amount])).toEqual([['2026-10-17', -725]]);
  }, 60_000);

  it('un classeur illisible est toujours refusé, sans rien écrire', () => {
    classeur('c.xlsx', [['Date', 'Libellé', 'Montant'], ['17/10/2026', 'CARTE M', -1]]);
    writeFileSync(join(DOSSIER, 'c.xlsx'), readFileSync(join(DOSSIER, 'c.xlsx')).subarray(0, 200));
    const avant = readFileSync(join(DOSSIER, 'b.sqlite'));
    const p = lancer(importer('c.xlsx'));
    expect([p.status, p.stdout]).toEqual([1, '']);
    expect(p.stderr).toContain('Fichier vide ou illisible.');
    expect(readFileSync(join(DOSSIER, 'b.sqlite')).equals(avant)).toBe(true);
  }, 60_000);
});
