import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import { ambiguiteDesDates, emptyLedger, LedgerStore, lireReleve, parseRows, profilDuReleve, relireReleve } from '../src/index.js';

/** Numéro de série Excel (calendrier 1900) d'un jour. */
const serie = (y: number, m: number, d: number) => (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 864e5;
const date = (v: number, z = 'm/d/yy') => ({ t: 'n', v, z });
const nombre = (v: number, z = 'General') => ({ t: 'n', v, z });

type Cellule = string | { t: string; v: number; z: string };

function classeur(lignes: Cellule[][], bookType: 'xlsx' | 'biff8' = 'xlsx', date1904 = false): Uint8Array {
  const ws = XLSX.utils.aoa_to_sheet(lignes.map((l) => l.map((c) => (typeof c === 'string' ? c : null))));
  lignes.forEach((l, r) => l.forEach((c, j) => { if (typeof c !== 'string') ws[XLSX.utils.encode_cell({ r, c: j })] = { ...c }; }));
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: lignes.length - 1, c: lignes[0]!.length - 1 } });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Relevé');
  if (date1904) wb.Workbook = { WBProps: { date1904: true } };
  return new Uint8Array(XLSX.write(wb, { type: 'buffer', bookType }) as Buffer);
}

async function lire(octets: Uint8Array, nom = 'r.xlsx') {
  const releve = await lireReleve(octets, nom);
  if (releve.format === 'ofx') throw new Error('ofx');
  const { profile } = profilDuReleve(emptyLedger(), releve.rows, nom, 'p', releve.valeurs);
  const { parsed } = relireReleve(emptyLedger(), releve.rows, profile, {}, releve.valeurs);
  return { releve, profile, parsed };
}

const ENTETE = ['Date', 'Libellé', 'Montant'];

describe('[niveau 4] classeur Excel : dates et montants par leur valeur (#598)', () => {
  it.each(['xlsx', 'biff8'] as const)('points 1 et 4, %s : jour exact et centime, quel que soit l’affichage', async (bt) => {
    const formats = ['0', '0.0', '0.000', '#,##0.00_);(#,##0.00)'];
    const affichages = ['m/d/yy', 'dd/mm/yyyy', 'mmm-yy', 'dd/mm'];
    const { parsed, profile } = await lire(
      classeur([ENTETE, ...formats.map((z, i) => [date(serie(2026, 3, i % 2 ? 5 : 2), affichages[i]), 'X', nombre(-1234.56, z)])], bt),
      bt === 'xlsx' ? 'r.xlsx' : 'r.xls',
    );
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows.map((r) => r.date)).toEqual(['2026-03-02', '2026-03-05', '2026-03-02', '2026-03-05']);
    expect(parsed.rows.map((r) => r.amount)).toEqual([-123456, -123456, -123456, -123456]);
    for (const dateFormat of ['MDY', 'YMD'] as const) {
      const releve = await lireReleve(classeur([ENTETE, [date(serie(2026, 3, 2)), 'X', nombre(1)]]), 'r.xlsx');
      if (releve.format === 'ofx') throw new Error('ofx');
      expect(parseRows(releve.rows, { ...profile, dateFormat }, releve.valeurs).rows[0]!.date).toBe('2026-03-02');
    }
  });

  it('point 2 : heure sans effet, calendrier 1904, heure seule illisible', async () => {
    const a = await lire(classeur([ENTETE, [date(serie(2026, 3, 2) + 86399 / 86400, 'dd/mm/yyyy hh:mm'), 'X', nombre(1)], [date(0.5, 'h:mm'), 'Y', nombre(1)]]));
    expect(a.parsed.rows.map((r) => r.date)).toEqual(['2026-03-02']);
    expect(a.parsed.errors).toEqual([{ line: 3, message: 'Date illisible : « 12:00 »' }]);
    const b = await lire(classeur([ENTETE, [date(serie(2026, 3, 2) - 1462), 'X', nombre(1)]], 'xlsx', true));
    expect(b.parsed.rows[0]!.date).toBe('2026-03-02');
  });

  it('point 3 : cellules date et dates en texte mélangées', async () => {
    const texte = await lire(classeur([ENTETE, [date(serie(2026, 3, 2)), 'X', '1,00'], ['03/15/2026', 'Y', '-2,50']]));
    expect(texte.profile.dateFormat).toBe('MDY');
    expect(texte.parsed.rows.map((r) => [r.date, r.amount])).toEqual([['2026-03-02', 100], ['2026-03-15', -250]]);
    const sans = await lire(classeur([ENTETE, [date(serie(2026, 3, 15)), 'X', '1,00']]));
    expect(sans.profile.dateFormat).toBe('DMY');
  });

  it('débit et crédit : un zéro affiché vide ne perd pas le crédit', async () => {
    const z = '#,##0.00;-#,##0.00;';
    const { parsed } = await lire(classeur([['Date', 'Libellé', 'Débit', 'Crédit'], [date(serie(2026, 3, 2)), 'X', nombre(0, z), nombre(150, z)]]));
    expect(parsed.rows.map((r) => r.amount)).toEqual([15000]);
  });

  it('point 5 : le texte des autres colonnes ne change pas', async () => {
    const { parsed } = await lire(classeur([ENTETE, [date(serie(2026, 3, 2)), nombre(12.5, '0.000') as never, nombre(1)]]));
    expect(parsed.rows[0]!.label).toBe('12.500');
  });
});

describe('[niveau 4] dates en texte qui ne tranchent pas (#598)', () => {
  const lignes = (dates: string[]) => [ENTETE, ...dates.map((d) => [d, 'X', '-1,00'])];
  const profilDe = (rows: string[][]) => profilDuReleve(emptyLedger(), rows, 'r.csv', 'p').profile;

  it('point 6 : la 40e ligne décide, date de valeur comprise', () => {
    const rows = lignes([...Array<string>(39).fill('03/02/2026'), '03/13/2026']);
    expect(profilDe(rows).dateFormat).toBe('MDY');
    expect(profilDe([['Date', 'Date de valeur', 'Libellé', 'Montant'], ['03/02/2026', '03/13/2026', 'X', '1']]).dateFormat).toBe('MDY');
  });

  it('points 7 et 8 : ambigu ou non, et la lecture suit le format', () => {
    const rows = lignes(['03/03/2026', '03/02/2026']);
    const p = profilDe(rows);
    expect(ambiguiteDesDates(rows, p)).toEqual({ texte: '03/02/2026', lu: '2026-02-03', autre: '2026-03-02' });
    expect(ambiguiteDesDates(rows, { ...p, dateFormat: 'MDY' })).toEqual({ texte: '03/02/2026', lu: '2026-03-02', autre: '2026-02-03' });
    for (const d of [['03/03/2026'], ['2026-03-02'], ['03/02/2026', '13/02/2026']]) expect(ambiguiteDesDates(lignes(d), profilDe(lignes(d)))).toBeUndefined();
  });
});

describe('[niveau 4] commande importer (#598)', () => {
  it('point 10 : la proposition rend l’ambiguïté et l’aide la dit', async () => {
    const dossier = mkdtempSync(join(tmpdir(), 'i598-'));
    writeFileSync(join(dossier, 'releve.csv'), 'Date;Libellé;Montant\n03/02/2026;ACHAT INVENTE;-1,00\n');
    const store = await LedgerStore.create({ sqlJs: await initSqlJs() });
    const id = store.load().accounts[0]!.id;
    writeFileSync(join(dossier, 'f.sqlite'), store.export());
    store.close();
    let sortie = '';
    const io = { cwd: dossier, sortie: (t: string) => void (sortie += t), erreur: (t: string) => void (sortie += t) };
    expect(await executer(['importer', 'f.sqlite', '--releve', 'releve.csv', '--compte-cible', id], io)).toBe(0);
    expect(sortie).toContain('"ambiguousDates"');
    expect(sortie).toContain('2026-02-03');
    expect(sortie).toContain('2026-03-02');
    sortie = '';
    await executer(['aide', 'importer'], io);
    expect(sortie).toContain('ambiguousDates');
  }, 60000);
});
