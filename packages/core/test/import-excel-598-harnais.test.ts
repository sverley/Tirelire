/**
 * Harnais d'audit de #598 : un classeur s'importe aux jours et aux montants que ses cellules
 * contiennent, et un relevé en texte qui ne tranche pas entre jour/mois et mois/jour se dit.
 *
 * Composé par l'auditeur des tests du codeur, retenus et complétés. Niveau 0 pour les points 1 à 6, 12 et 13 :
 * une opération enregistrée à un autre jour ou pour un autre montant reste fausse après correction
 * du code, et une clé changée ferait importer deux fois (D09). Niveau 1 pour les points 7 à 10
 * (principes 1.3 et 4, I12). Le point 11 se relit. Relevés inventés, composés ici (D84).
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import * as XLSX from '@e965/xlsx';
import { describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import {
  ambiguiteDesDates,
  emptyLedger,
  LedgerStore,
  lireReleve,
  parseRows,
  preparerReleve,
  profilDuReleve,
  relireReleve,
  type ImportProfile,
} from '../src/index.js';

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

/** Un `.xlsx` dont les cellules de date sont écrites en ISO 8601 (type `d`), comme certains outils. */
function classeurIso(dates: string[], options: { sansAdresse?: boolean } = {}): Uint8Array {
  const octets = classeur([ENTETE, ...dates.map((_, i) => [`@${i}`, 'X', nombre(1)])]);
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

describe('[niveau 0] classeur Excel : dates et montants par leur valeur (#598)', () => {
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
    for (const dateFormat of ['DMY', 'MDY', 'YMD'] as const) {
      const releve = await lireReleve(classeur([ENTETE, [date(serie(2026, 3, 2)), 'X', nombre(1)]]), 'r.xlsx');
      if (releve.format === 'ofx') throw new Error('ofx');
      expect(parseRows(releve.rows, { ...profile, dateFormat }, releve.valeurs).rows[0]!.date).toBe('2026-03-02');
    }
  });

  it('point 1 : date de valeur comprise, sous tout fuseau', async () => {
    const fuseau = process.env.TZ;
    try {
      for (const tz of ['Pacific/Auckland', 'America/Sao_Paulo']) {
        process.env.TZ = tz;
        const { parsed } = await lire(
          classeur([['Date', 'Date de valeur', 'Libellé', 'Montant'], [date(serie(2026, 3, 2)), date(serie(2026, 3, 5), 'mmm-yy'), 'X', nombre(1)]]),
        );
        expect(parsed.rows.map((r) => [r.date, r.valueDate])).toEqual([['2026-03-02', '2026-03-05']]);
      }
    } finally {
      if (fuseau === undefined) delete process.env.TZ;
      else process.env.TZ = fuseau;
    }
  });

  it('point 2 : heure sans effet, calendrier 1904, heure seule illisible', async () => {
    const a = await lire(classeur([ENTETE, [date(serie(2026, 3, 2) + 86399 / 86400, 'dd/mm/yyyy hh:mm'), 'X', nombre(1)], [date(0.5, 'h:mm'), 'Y', nombre(1)]]));
    expect(a.parsed.rows.map((r) => r.date)).toEqual(['2026-03-02']);
    expect(a.parsed.errors).toEqual([{ line: 3, message: 'Date illisible : « 12:00 »' }]);
    const b = await lire(classeur([ENTETE, [date(serie(2026, 3, 2) - 1462), 'X', nombre(1)]], 'xlsx', true));
    expect(b.parsed.rows[0]!.date).toBe('2026-03-02');
  });

  it.each(['xlsx', 'biff8'] as const)('point 4, %s : une cellule de montant au format de date donne sa valeur', async (bt) => {
    const jour = date(serie(2026, 3, 2));
    const { parsed } = await lire(
      classeur([ENTETE, ...[1234.56, -1234.56].map((v) => [jour, 'X', date(v)]), [jour, 'X', date(0.5, 'dd/mm/yyyy')]], bt),
      bt === 'xlsx' ? 'r.xlsx' : 'r.xls',
    );
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows.map((r) => r.amount)).toEqual([123456, -123456, 50]);
  });

  it('point 2 : 23:59:59,999 reste du jour, minuit passe au suivant', async () => {
    const heures = [86399.999 / 86400, 1];
    const { parsed } = await lire(classeur([ENTETE, ...heures.map((h) => [date(serie(2026, 3, 2) + h, 'dd/mm/yyyy hh:mm'), 'X', nombre(1)])]));
    expect(parsed.rows.map((r) => r.date)).toEqual(['2026-03-02', '2026-03-03']);
  });

  it('point 12 : une cellule de date écrite en ISO donne le jour écrit, sous tout fuseau', async () => {
    const fuseau = process.env.TZ;
    const ecrites = ['2026-03-02', '2026-03-02T00:00:00', '2026-03-02T23:59:59.999', '2026-03-02T23:59:59Z'];
    try {
      for (const tz of ['America/Sao_Paulo', 'America/Los_Angeles', 'Europe/Paris', 'Pacific/Auckland']) {
        process.env.TZ = tz;
        for (const sansAdresse of [false, true]) {
          const { parsed } = await lire(classeurIso(ecrites, { sansAdresse }));
          expect(parsed.errors).toEqual([]);
          expect(parsed.rows.map((r) => r.date)).toEqual(ecrites.map(() => '2026-03-02'));
        }
      }
    } finally {
      if (fuseau === undefined) delete process.env.TZ;
      else process.env.TZ = fuseau;
    }
  });

  it('points 2 et 12 : une heure seule écrite en ISO reste une date illisible, avec sa ligne', async () => {
    const { parsed } = await lire(classeurIso(['2026-03-02', '1899-12-31T12:00:00', '12:00:00']));
    expect(parsed.rows.map((r) => r.date)).toEqual(['2026-03-02']);
    expect(parsed.errors.map((e) => e.line)).toEqual([3, 4]);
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

  it('point 4 : débit et crédit en cellules de nombre, signe compris', async () => {
    const { parsed } = await lire(
      classeur([
        ['Date', 'Libellé', 'Débit', 'Crédit'],
        [date(serie(2026, 3, 2)), 'X', nombre(1234.56, '0'), ''],
        [date(serie(2026, 3, 3)), 'Y', '', nombre(1234.56, '0.000')],
      ]),
    );
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows.map((r) => r.amount)).toEqual([-123456, 123456]);
  });

  it('point 5 : un classeur déjà importé aux bons jours et montants ne donne que des « Déjà connues »', async () => {
    const releve = await lireReleve(
      classeur([
        ENTETE,
        [date(serie(2026, 3, 2), 'dd/mm/yyyy'), 'ACHAT INVENTE', nombre(-1234.56, '0.00')],
        [date(serie(2026, 3, 15), 'dd/mm/yyyy'), 'AUTRE INVENTE', nombre(12, '0.00')],
      ]),
      'r.xlsx',
    );
    if (releve.format === 'ofx') throw new Error('ofx');
    const ledger = emptyLedger();
    const profile: ImportProfile = { ...profilDuReleve(ledger, releve.rows, 'r.xlsx', 'p', releve.valeurs).profile, accountId: 'a' };
    const preparer = (valeurs: typeof releve.valeurs) => {
      const r = preparerReleve(ledger, { parsed: parseRows(releve.rows, profile, valeurs), profile });
      if (!r.ok) throw new Error(r.message);
      return r.prep;
    };
    // Sans les valeurs, la lecture est celle du texte affiché, comme avant #598.
    ledger.operations.push(...preparer(undefined).candidates.map((c) => c.operation));
    expect(ledger.operations.map((o) => [o.date, o.amount])).toEqual([['2026-03-02', -123456], ['2026-03-15', 1200]]);
    expect(preparer(releve.valeurs).counts).toMatchObject({ total: 2, exact: 2, new: 0, probable: 0 });
  });

  it('point 5 : le texte des autres colonnes ne change pas', async () => {
    const { parsed } = await lire(classeur([ENTETE, [date(serie(2026, 3, 2)), nombre(12.5, '0.000') as never, nombre(1)]]));
    expect(parsed.rows[0]!.label).toBe('12.500');
  });
});

// Les jours d'un texte nommé .xls viennent, comme sur `main`, de la bibliothèque, qui les décale d'un
// mois sous quelques fuseaux (São Paulo, La Havane…) : #689, hors de ce besoin. Ces deux tests supposent
// un autre fuseau, comme UTC en CI.
describe('[niveau 0] un texte nommé .xls ou .xlsx se lit comme un texte (#598)', () => {
  const octets = (texte: string) => new TextEncoder().encode(texte);
  const jours = async (contenu: Uint8Array, nom: string) => {
    const { releve, parsed } = await lire(contenu, nom);
    expect(releve.valeurs).toBeUndefined();
    return parsed.rows.map((l) => [l.date, l.amount]);
  };

  it.each([['tabulations', '\t'], ['points-virgules', ';']])('point 13, %s : jour et montant', async (_, s) => {
    const texte = [ENTETE, ['02/03/2026', 'ACHAT', '-12,50']].map((l) => l.join(s)).join('\n');
    for (const nom of ['r.xls', 'r.xlsx']) expect(await jours(octets(texte), nom)).toEqual([['2026-03-02', -1250]]);
  });

  it('point 13, page HTML : le jour (le montant, déjà faux sur `main` : #686)', async () => {
    const lignes = [ENTETE, ['02/03/2026', 'ACHAT', '-12,50']].map((l) => `<tr>${l.map((c) => `<td>${c}</td>`).join('')}</tr>`);
    const lus = await jours(octets(`<html><body><table>${lignes.join('')}</table></body></html>`), 'r.xls');
    expect(lus.map((l) => l[0])).toEqual(['2026-03-02']);
  });

  it('point 13 : une feuille XML d’Excel 2003 est un classeur, elle garde ses valeurs', async () => {
    const wb = XLSX.read(classeur([ENTETE, [date(serie(2026, 3, 2)), 'A', nombre(-1234.56, '0')]]), { type: 'array', cellNF: true });
    const xml = new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlml' }) as ArrayBuffer);
    expect((await lire(xml, 'r.xls')).parsed.rows.map((l) => [l.date, l.amount])).toEqual([['2026-03-02', -123456]]);
  });
});

describe('[niveau 1] dates en texte qui ne tranchent pas (#598)', () => {
  const lignes = (dates: string[]) => [ENTETE, ...dates.map((d) => [d, 'X', '-1,00'])];
  const profilDe = (rows: string[][]) => profilDuReleve(emptyLedger(), rows, 'r.csv', 'p').profile;

  it('[niveau 0] point 6 : la 40e ligne décide, date de valeur comprise', () => {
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

describe('[niveau 1] commande importer (#598)', () => {
  it('point 10 : la proposition rend l’ambiguïté et l’aide la dit', async () => {
    const dossier = mkdtempSync(join(tmpdir(), 'i598-'));
    writeFileSync(join(dossier, 'releve.csv'), 'Date;Libellé;Montant\n03/02/2026;ACHAT INVENTE;-1,00\n');
    const store = await LedgerStore.create({ sqlJs: await initSqlJs() });
    const id = store.load().accounts[0]!.id;
    writeFileSync(join(dossier, 'f.sqlite'), store.export());
    store.close();
    let sortie = '';
    const io = { cwd: dossier, sortie: (t: string) => void (sortie += t), erreur: (t: string) => void (sortie += t) };
    const args = ['importer', 'f.sqlite', '--releve', 'releve.csv', '--compte-cible', id];
    const jouer = async (a: string[]) => {
      sortie = '';
      expect(await executer(a, io), sortie).toBe(0);
      return JSON.parse(sortie) as Record<string, unknown>;
    };
    const proposition = await jouer(args);
    expect(proposition['ambiguousDates']).toEqual({ text: '03/02/2026', read: '2026-02-03', other: '2026-03-02' });
    // Validée, la proposition enregistre le profil : au relevé suivant, plus rien ne se dit (point 9).
    await jouer([...args, '--valider', proposition['proposal'] as string]);
    writeFileSync(join(dossier, 'releve.csv'), 'Date;Libellé;Montant\n04/05/2026;AUTRE INVENTE;-2,00\n');
    const suivante = await jouer(args);
    expect(suivante['profile']).toMatchObject({ isNew: false });
    expect(suivante).not.toHaveProperty('ambiguousDates');
    sortie = '';
    await executer(['aide', 'importer'], io);
    expect(sortie).toContain('ambiguousDates');
  }, 60000);
});
