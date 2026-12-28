/**
 * Harnais d'audit de #664, dans le cœur : le numéro d'une ligne est celui de la ligne du fichier ou de la
 * rangée du tableur, le même dans l'aperçu et dans la commande, et rien d'autre ne change. Niveau 2 :
 * un numéro faux, l'usage restant possible. Composé par l'auditeur du test du codeur, complété ; à
 * l'écran : apps/web/test/numero-ligne-664-ecran-harnais.test.ts. Relevés inventés (D84).
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import * as XLSX from '@e965/xlsx';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS,
  LedgerStore,
  apercuImport,
  exampleLedger,
  lireReleve,
  normalizeLabel,
  parseCsv,
  preparerReleve,
  profilDuReleve,
  relireReleve,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const utf8 = (s: string) => new TextEncoder().encode(s);

async function lire(octets: Uint8Array, nom = 'r.csv', headerRow?: number, colonnes?: Record<string, string>) {
  const r = await lireReleve(octets, nom);
  if (r.format === 'ofx') throw new Error('ofx');
  const pris = profilDuReleve(exampleLedger(), r.rows, nom, 'p', r.valeurs);
  const profile = { ...pris.profile, accountId: 'acc-principal', ...(headerRow === undefined ? {} : { headerRow }), ...(colonnes ? { columns: { ...pris.profile.columns, ...colonnes } } : {}) };
  return { r, profile, parsed: relireReleve(exampleLedger(), r.rows, profile, {}, r.valeurs, r.lignes).parsed };
}

function classeur(cellules: Record<string, string>, ref: string, type: XLSX.BookType = 'xlsx'): Uint8Array {
  const ws: XLSX.WorkSheet = { '!ref': ref };
  for (const [a, v] of Object.entries(cellules)) ws[a] = { t: 's', v };
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'F');
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: type }) as ArrayBuffer);
}

describe('#664 numéro de ligne', () => {
  for (const fin of ['\n', '\r\n', '\r']) {
    it(`titre et ligne vide avant l'en-tête, BOM, fin ${JSON.stringify(fin)} [niveau 2]`, async () => {
      const t = ['Relevé', '', 'Date;Libellé;Montant', '05/01/2026;a;-1,00', '32/01/2026;b;-2,00', ';;', '06/01/2026;c;x1y'].join(fin) + fin;
      const { parsed, profile } = await lire(utf8('\ufeff' + t));
      expect(parsed.rows.map((l) => l.line)).toEqual([4]);
      expect(parsed.errors.map((e) => e.line)).toEqual([5, 7]);
      expect(profile.headerRow).toBe(1);
    });
    it(`libellé sur deux lignes, fin ${JSON.stringify(fin)} [niveau 2]`, async () => {
      const t = ['Date;Libellé;Montant', `05/01/2026;"a${fin}suite";-1,00`, '06/01/2026;b;'].join(fin);
      const { parsed } = await lire(utf8(t));
      expect(parsed.rows.map((l) => l.line)).toEqual([2]);
      expect(parsed.errors.map((e) => e.line)).toEqual([4]);
    });
  }

  for (const type of ['xlsx', 'biff8'] as const) {
    it(`Excel ${type} : rangées vides avant la première cellule, au milieu, cellule multiligne [niveau 2]`, async () => {
      const octets = classeur({ A3: 'Date', B3: 'Libellé', C3: 'Montant', A4: '05/01/2026', B4: 'a\nsuite', C4: '-1,00', A6: '32/01/2026', B6: 'b', C6: '-2,00' }, 'A3:C6', type);
      const { parsed, profile, r } = await lire(octets, type === 'xlsx' ? 'r.xlsx' : 'r.xls');
      expect(r.format).toBe('excel');
      expect(profile.headerRow).toBe(0);
      expect(parsed.rows.map((l) => l.line)).toEqual([4]);
      expect(parsed.errors.map((e) => e.line)).toEqual([6]);
    });
  }

  it('page HTML nommée .xls : le rang de la rangée du tableau [niveau 2]', async () => {
    const page = '<table><tr><td>Relevé</td></tr><tr></tr><tr><th>Date</th><th>Libellé</th><th>Montant</th></tr><tr><td>32/01/2026</td><td>a</td><td>-1,00</td></tr></table>';
    const { parsed } = await lire(utf8(page), 'r.xls');
    expect(parsed.errors.map((e) => e.line)).toEqual([4]);
  });

  it('colonnes introuvables : le numéro de la ligne d’en-tête [niveau 2]', async () => {
    const { parsed } = await lire(utf8('Relevé\n\nDate;Libellé;Montant\n05/01/2026;a;-1,00\n'), 'r.csv', 1, { date: 'Jour', amount: 'Somme' });
    expect(parsed.errors.map((e) => [e.line, e.message])).toEqual([[3, 'Colonne de date introuvable.'], [3, 'Colonne de montant introuvable.']]);
  });

  it('Excel, colonnes introuvables : la rangée de l’en-tête, rangées vides d’avant comprises [niveau 2]', async () => {
    const octets = classeur({ A3: 'Date', B3: 'Libellé', C3: 'Montant', A4: '05/01/2026', B4: 'a', C4: '-1,00' }, 'A3:C4');
    const { parsed } = await lire(octets, 'r.xlsx', 0, { date: 'Jour', amount: 'Somme' });
    expect(parsed.errors.map((e) => e.line)).toEqual([3, 3]);
  });

  it('rien d’autre ne change : mêmes lignes, mêmes valeurs, même ligne d’en-tête [niveau 2]', async () => {
    const serre = ['Relevé', 'Date;Libellé;Montant', '05/01/2026;a;-1,00', '32/01/2026;b;-2,00', '06/01/2026;c;x1y', '07/01/2026;d;3,00'];
    const aere = serre.flatMap((l) => ['', l, ';;']);
    const a = await lire(utf8(serre.join('\n')));
    const b = await lire(utf8(aere.join('\n')));
    expect(b.r.rows).toEqual(a.r.rows);
    expect(b.r.rows).toEqual(parseCsv(aere.join('\n')));
    expect(b.profile).toEqual(a.profile);
    expect(b.profile.headerRow).toBe(1);
    const sansNumero = (p: typeof a.parsed) => ({ ...p, rows: p.rows.map(({ line, ...l }) => l), errors: p.errors.map((e) => e.message) });
    expect(sansNumero(b.parsed)).toEqual(sansNumero(a.parsed));
    expect(a.parsed.rows.map((l) => l.label)).toEqual(['a', 'd']);
    expect(a.parsed.errors.map((e) => e.message)).toEqual(['Date illisible : « 32/01/2026 »', 'Montant illisible.']);
  });

  it('la commande et l’écran : même numéro, --doublons désigne la ligne du fichier [niveau 2]', async () => {
    const SQL = await initSqlJs();
    const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
    const ex = exampleLedger();
    for (const [k, v] of Object.entries(ex.settings)) store.setSetting(k as never, v as never);
    for (const key of LEDGER_KEYS) for (const row of ex[key] as never[]) store.upsert(key, row);
    const label = 'CARTE BOULANGERIE DU COIN';
    store.upsert('operations', { id: 'op-connue', accountId: 'acc-principal', origin: 'imported', date: '2026-11-10', label, normalizedLabel: normalizeLabel(label), amount: -1240, state: 'untreated' });
    const dossier = mkdtempSync(join(tmpdir(), 't664-'));
    const autre = 'CARTE BOUCHERIE DU PORT';
    store.upsert('operations', { id: 'op-autre', accountId: 'acc-principal', origin: 'imported', date: '2026-11-10', label: autre, normalizedLabel: normalizeLabel(autre), amount: -3100, state: 'untreated' });
    writeFileSync(join(dossier, 'f.sqlite'), store.export());
    const texte = 'Relevé\n\nDate;Libellé;Montant\n11/11/2026;CARTE BOULANGERIE COIN;-12,40\n\n32/11/2026;b;-2,00\n11/11/2026;CARTE BOUCHERIE PORT;-31,00\n';
    writeFileSync(join(dossier, 'r.csv'), texte);

    const { profile, parsed } = await lire(utf8(texte));
    const pret = preparerReleve(store.load(), { parsed, profile });
    if (!pret.ok) throw new Error('refus');
    expect(apercuImport(pret.prep, pret.decisions).probables.map((d) => d.candidate.row.line)).toEqual([4, 7]);
    store.close();

    const jouer = async (doublons: string) => {
      let sortie = '';
      let erreur = '';
      const code = await executer(['importer', join(dossier, 'f.sqlite'), '--releve', 'r.csv', '--compte-cible', 'acc-principal', '--doublons', doublons], { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
      return { code, sortie, erreur };
    };
    const oui = await jouer('{"4": true, "7": false}');
    expect(oui.erreur).toBe('');
    const rendu = JSON.parse(oui.sortie);
    expect(rendu.unreadable.map((e: { line: number }) => e.line)).toEqual([6]);
    expect(rendu.rows.map((l: { line: number }) => l.line)).toEqual([4, 7]);
    expect(rendu.preview.probables.map((d: { line: number; same: boolean }) => [d.line, d.same])).toEqual([[4, true], [7, false]]);
    expect(rendu.toImport).toBe(2);
    expect((await jouer('{"2": true}')).erreur).toContain('La ligne 2 n’est pas un doublon probable');
  });
});
