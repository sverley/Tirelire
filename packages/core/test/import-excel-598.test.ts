/**
 * Tests du codeur de #598 (tour 2) : les trois retours de l'audit. Classeurs inventés (D84).
 */
import * as XLSX from 'xlsx';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyLedger, lireReleve, profilDuReleve, relireReleve } from '../src/index.js';

const ENTETE = ['Date', 'Libellé', 'Montant'];

async function lire(octets: Uint8Array, nom = 'r.xlsx') {
  const releve = await lireReleve(octets, nom);
  if (releve.format === 'ofx') throw new Error('ofx');
  const { profile } = profilDuReleve(emptyLedger(), releve.rows, nom, 'p', releve.valeurs);
  return relireReleve(emptyLedger(), releve.rows, profile, {}, releve.valeurs).parsed;
}

function classeur(cellules: Array<[unknown, unknown]>, bookType: 'xlsx' | 'biff8' = 'xlsx'): Uint8Array {
  const ws = XLSX.utils.aoa_to_sheet([ENTETE, ...cellules.map(() => [null, 'X', null])]);
  cellules.forEach(([d, m], i) => {
    ws[`A${i + 2}`] = d;
    ws[`C${i + 2}`] = m;
  });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Relevé');
  return new Uint8Array(XLSX.write(wb, { type: 'buffer', bookType }) as Buffer);
}

/** Un `.xlsx` dont les cellules de date sont écrites en ISO 8601 (type `d`), comme certains outils. */
function classeurIso(dates: string[], options: { sansAdresse?: boolean } = {}): Uint8Array {
  const octets = classeur(dates.map((_, i) => [{ t: 's', v: `@${i}` }, { t: 'n', v: 1 }]));
  const zip = XLSX.CFB.read(octets, { type: 'array' });
  const feuille = XLSX.CFB.find(zip, '/xl/worksheets/sheet1.xml')!;
  let xml = Buffer.from(feuille.content as Uint8Array).toString('utf8');
  dates.forEach((d, i) => {
    xml = xml.replace(new RegExp(`<c r="A${i + 2}"[^>]*>.*?</c>`), `<c r="A${i + 2}" t="d"><v>${d}</v></c>`);
  });
  if (options.sansAdresse) xml = xml.replace(/<c r="[A-Z]+\d+"/g, '<c');
  feuille.content = Buffer.from(xml, 'utf8');
  feuille.size = feuille.content.length;
  return new Uint8Array(XLSX.CFB.write(zip, { type: 'buffer', fileType: 'zip' }) as Buffer);
}

describe('[niveau 4] classeur Excel : les retours de l’audit (#598)', () => {
  const fuseau = process.env.TZ;
  afterEach(() => {
    if (fuseau === undefined) delete process.env.TZ;
    else process.env.TZ = fuseau;
  });

  it.each(['xlsx', 'biff8'] as const)('point 4, %s : une cellule de montant au format de date donne sa valeur', async (bt) => {
    const jour = { t: 'n', v: 46083, z: 'm/d/yy' };
    const parsed = await lire(
      classeur(
        [
          [jour, { t: 'n', v: 1234.56, z: 'm/d/yy' }],
          [jour, { t: 'n', v: -1234.56, z: 'm/d/yy' }],
          [jour, { t: 'n', v: 0.5, z: 'dd/mm/yyyy' }],
        ],
        bt,
      ),
      bt === 'xlsx' ? 'r.xlsx' : 'r.xls',
    );
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows.map((r) => r.amount)).toEqual([123456, -123456, 50]);
  });

  it('point 2 : 23:59:59,999 reste du jour, minuit passe au suivant', async () => {
    const jour = 46083; // 2 mars 2026
    const parsed = await lire(
      classeur(
        [86399 / 86400, 86399.999 / 86400, 1].map((h) => [
          { t: 'n', v: jour + h, z: 'dd/mm/yyyy hh:mm' },
          { t: 'n', v: 1 },
        ]),
      ),
    );
    expect(parsed.rows.map((r) => r.date)).toEqual(['2026-03-02', '2026-03-02', '2026-03-03']);
  });

  it.each(['America/Sao_Paulo', 'America/Los_Angeles', 'Europe/Paris', 'Pacific/Auckland'])(
    'point 12, %s : une cellule de date écrite en ISO donne le jour écrit',
    async (tz) => {
      process.env.TZ = tz;
      const ecrites = ['2026-03-02', '2026-03-02T00:00:00', '2026-03-02T23:59:59.999', '2026-03-02T23:59:59Z'];
      for (const sansAdresse of [false, true]) {
        const parsed = await lire(classeurIso(ecrites, { sansAdresse }));
        expect(parsed.errors).toEqual([]);
        expect(parsed.rows.map((r) => r.date)).toEqual(ecrites.map(() => '2026-03-02'));
      }
    },
  );

  it('point 12 : une heure seule écrite en ISO reste une date illisible, avec sa ligne', async () => {
    const parsed = await lire(classeurIso(['2026-03-02', '1899-12-31T12:00:00', '12:00:00']));
    expect(parsed.rows.map((r) => r.date)).toEqual(['2026-03-02']);
    expect(parsed.errors.map((e) => e.line)).toEqual([3, 4]);
  });
});
