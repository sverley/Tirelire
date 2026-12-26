/**
 * Harnais d'audit de #531 : un relevé en UTF-16 se lit seul, « Notes » se propose en libellé complet,
 * un fichier illisible dit pourquoi — par les fonctions du cœur que l'écran Import appelle (D89).
 *
 * Composé par l'auditeur ; relevés inventés (D84). Les tests du codeur (`import-utf16-notes-531.test.ts`)
 * restent à leur place, au niveau 4. Le besoin n'a pas de ligne `Harnais` au registre : aucun test
 * n'est de niveau 0, et le fichier n'est pas cité par `docs/gardes.md`.
 */
import { describe, expect, it } from 'vitest';
import * as XLSX from '@e965/xlsx';
import {
  RELEVE_ENCODAGE_INCONNU,
  alive,
  exampleLedger,
  lireReleve,
  newProfileFromRows,
  parseRows,
  prepareImport,
  profilDuReleve,
  type ImportProfile,
} from '../src/index.js';

const ENTETE = 'Date\tLibellé\tCatégorie\tMontant\tNotes';
const LIGNES = ['02/10/2028\tCARTE ÉPICERIE\tAlimentation\t-12,50\tCARTE X1234 02/10 ÉPICERIE DU COIN', '05/10/2028\tVIREMENT SALAIRE\tRevenus\t2100,00\tVIR SEPA EMPLOYEUR 10/2028'];
const TEXTE = [ENTETE, ...LIGNES].join('\r\n') + '\r\n';

function utf16(texte: string, be: boolean, bom: boolean): Uint8Array {
  const out: number[] = bom ? (be ? [0xfe, 0xff] : [0xff, 0xfe]) : [];
  for (let i = 0; i < texte.length; i++) {
    const c = texte.charCodeAt(i);
    out.push(...(be ? [c >> 8, c & 0xff] : [c & 0xff, c >> 8]));
  }
  return new Uint8Array(out);
}
const utf8 = (t: string) => new TextEncoder().encode(t);

async function lu(octets: Uint8Array, nom = 'export.csv') {
  const r = await lireReleve(octets, nom);
  if (r.format === 'ofx') throw new Error('OFX inattendu');
  const profil = { ...newProfileFromRows('p', 'p', r.rows), accountId: 'acc-principal' };
  const parsed = parseRows(r.rows, profil);
  return { rows: r.rows, profil, parsed };
}
const resume = (l: Awaited<ReturnType<typeof lu>>) => ({ lignes: l.parsed.rows.map((x) => [x.date, x.label, x.amount]), colonnes: l.profil.columns, erreurs: l.parsed.errors });

describe('[niveau 1] #531 · U4 étape 1, C1 — un relevé en UTF-16 se lit sans rien choisir', () => {
  const variantes: [string, boolean, boolean][] = [
    ['petit-boutiste avec marque', false, true],
    ['petit-boutiste sans marque', false, false],
    ['gros-boutiste avec marque', true, true],
    ['gros-boutiste sans marque', true, false],
  ];
  it.each(variantes)('point 1 · UTF-16 %s : mêmes dates, libellés, montants et colonnes devinées que l’UTF-8', async (_n, be, bom) => {
    const ref = resume(await lu(utf8(TEXTE)));
    expect(ref.erreurs).toEqual([]);
    expect(ref.lignes).toHaveLength(2);
    expect(resume(await lu(utf16(TEXTE, be, bom)))).toEqual(ref);
  });
});

describe('[niveau 2] #531 · cas', () => {
  it('point 2 · UTF-8 avec et sans marque, Windows-1252, classeur Excel et OFX se lisent comme avant', async () => {
    const ref = resume(await lu(utf8(TEXTE)));
    expect(resume(await lu(Uint8Array.from([0xef, 0xbb, 0xbf, ...utf8(TEXTE)])))).toEqual(ref);
    const w1252 = Uint8Array.from(Array.from(TEXTE, (c) => (c.charCodeAt(0) < 256 ? c.charCodeAt(0) : 63)));
    expect(resume(await lu(w1252))).toEqual(ref);
    const ws = XLSX.utils.aoa_to_sheet([ENTETE.split('\t'), ...LIGNES.map((l) => l.split('\t'))]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'S');
    const xlsx = new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
    const x = await lireReleve(xlsx, 'export.xlsx');
    expect(x.format).toBe('excel');
    const ofx = utf8('OFXHEADER:100\r\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><ACCTID>0001234567</ACCTID></BANKACCTFROM><BANKTRANLIST><STMTTRN><DTPOSTED>20281002<TRNAMT>-12.50<FITID>A1<NAME>EPICERIE</STMTTRN></BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>');
    expect((await lireReleve(ofx, 'releve.ofx')).format).toBe('ofx');
  });

  it('point 3 · « Notes », « Note », « Mémo », « Memo », sans distinction de casse, se proposent en libellé complet', () => {
    for (const nom of ['Notes', 'NOTE', 'mémo', 'Memo', 'MÉMO']) {
      expect(newProfileFromRows('p', 'p', [['Date', 'Libellé', 'Montant', nom]]).columns.fullLabel).toBe(nom);
    }
    expect(newProfileFromRows('p', 'p', [['Date', 'Libellé', 'Montant', 'Notes', 'Libellé complet']]).columns.fullLabel).toBe('Libellé complet');
    expect(newProfileFromRows('p', 'p', [['Date', 'Libellé', 'Montant', 'Notes', 'Description longue']]).columns.fullLabel).toBe('Description longue');
  });

  it('point 3 · un profil d’import déjà enregistré garde ses colonnes : « Notes » ne s’y ajoute pas', async () => {
    const ledger = exampleLedger();
    const rows = (await lu(utf8(TEXTE))).rows;
    const enregistre: ImportProfile = { ...newProfileFromRows('prof-531', 'Mon export', rows), accountId: 'acc-principal' };
    delete enregistre.columns.fullLabel;
    const avec = { ...ledger, importProfiles: [...ledger.importProfiles, enregistre] };
    const pris = profilDuReleve(avec, rows, 'export.csv', 'nouveau');
    expect(pris.isNew).toBe(false);
    expect(pris.profile.columns.fullLabel).toBeUndefined();
    expect(profilDuReleve(ledger, rows, 'export.csv', 'nouveau').profile.columns.fullLabel).toBe('Notes');
  });

  it('point 4 · « Notes » en libellé complet ou retirée, ou le relevé en UTF-16 : mêmes identifiants ; réimporté sans la colonne : que des doublons exacts (D09)', async () => {
    const ledger = exampleLedger();
    const l = await lu(utf8(TEXTE));
    const avec = prepareImport(ledger, parseRows(l.rows, l.profil).rows, l.profil);
    const sans = { ...l.profil, columns: { ...l.profil.columns } };
    delete sans.columns.fullLabel;
    const prepSans = prepareImport(ledger, parseRows(l.rows, sans).rows, sans);
    expect(avec.candidates.every((c) => c.operation.details !== undefined)).toBe(true);
    expect(prepSans.candidates.every((c) => c.operation.details === undefined)).toBe(true);
    const ids = avec.candidates.map((c) => c.operation.id);
    expect(ids).toHaveLength(2);
    expect(prepSans.candidates.map((c) => c.operation.id)).toEqual(ids);
    const en16 = await lu(utf16(TEXTE, false, true));
    expect(prepareImport(ledger, en16.parsed.rows, en16.profil).candidates.map((c) => c.operation.id)).toEqual(ids);
    const importe = { ...ledger, operations: [...ledger.operations, ...avec.candidates.map((c) => c.operation)] };
    const encore = prepareImport(importe, parseRows(l.rows, sans).rows, sans);
    expect(encore.counts.exact).toBe(2);
    expect(encore.counts.new).toBe(0);
    expect(alive(importe.operations).length).toBe(alive(ledger.operations).length + 2);
  });
});

describe('[niveau 3] #531 · le message d’un fichier illisible', () => {
  it('point 5 · un binaire, un PDF, un UTF-32 (avec ou sans marque) renommés en .csv : le message d’encodage, rien n’est lu', async () => {
    const utf32 = (t: string, bom: boolean) => Uint8Array.from([...(bom ? [0xff, 0xfe, 0, 0] : []), ...Array.from(t).flatMap((c) => [c.charCodeAt(0) & 0xff, c.charCodeAt(0) >> 8, 0, 0])]);
    const pdf = Uint8Array.from([...utf8('%PDF-1.4\n'), 0, 0, 0, 1, 0, 0x80, 0xff, 0, 0, 0, 2, 0, 0]);
    for (const octets of [utf32(TEXTE, true), utf32(TEXTE, false), pdf]) {
      await expect(lireReleve(octets, 'releve.csv')).rejects.toThrow(RELEVE_ENCODAGE_INCONNU);
    }
    expect(RELEVE_ENCODAGE_INCONNU).toBe('Ce fichier ne se lit pas comme un texte : son encodage n’est pas reconnu.');
  });
});
