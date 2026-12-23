/**
 * Harnais d'audit de #686 : un relevé nommé .xls ou .xlsx qui n'est que du texte (valeurs séparées,
 * page HTML) s'importe tel qu'il est écrit.
 *
 * Composé par l'auditeur des tests du codeur, retenus et complétés. Niveau 0 pour les points 1 à 5 : un
 * montant, une date, un libellé ou un numéro enregistré de travers le reste après correction du code,
 * et une clé changée ferait importer deux fois (D09). Niveau 1 pour le profil enregistré et pour la
 * commande (point 6, I12). Le point 7 se relit. Relevés inventés, composés ici (D84).
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import {
  ambiguiteDesDates,
  emptyLedger,
  LedgerStore,
  lireReleve,
  newProfileFromRows,
  parseRows,
  preparerReleve,
  profilDuReleve,
  type ImportProfile,
} from '../src/index.js';

const utf8 = (s: string) => new TextEncoder().encode(s);
/** ISO-8859-1 et Windows-1252 : le signe euro, propre au second, s'écrit sur l'octet 0x80. */
const ansi = (s: string) => Uint8Array.from(s, (c) => (c === '€' ? 0x80 : c.charCodeAt(0)));
const utf16 = (s: string) => new Uint8Array(Buffer.from('\uFEFF' + s, 'utf16le'));

/** Ce que l'écran lit d'un fichier sous un profil nouveau, ou le refus qu'il dit. */
async function lire(octets: Uint8Array, nom: string) {
  try {
    const r = await lireReleve(octets, nom);
    if (r.format === 'ofx') throw new Error('ofx');
    const profil = newProfileFromRows('p', 'r', r.rows, r.valeurs);
    return { format: r.format, rows: r.rows, profil, lus: parseRows(r.rows, profil, r.valeurs), ambigu: ambiguiteDesDates(r.rows, profil, r.valeurs) };
  } catch (e) {
    return { refus: (e as Error).message };
  }
}
const operations = async (octets: Uint8Array, nom: string) => {
  const lu = await lire(octets, nom);
  if ('refus' in lu) throw new Error(lu.refus);
  expect(lu.lus.errors).toEqual([]);
  return lu.lus.rows.map((r) => [r.date, r.amount, r.label, r.accountKey]);
};

const EN_TETE = ['Date', 'Libellé', 'Montant', 'Num Compte'];
const LIGNES = [
  ['02/03/2026', 'CARTE ÉPICERIE', '-12,50', '00012345678'],
  ['03/03/2026', 'VIREMENT', '+12,5', '00012345678'],
  ['04/03/2026', 'LOYER', '-1 234,56 €', '00012345678'],
];
const ATTENDU = [
  ['2026-03-02', -1250, 'CARTE ÉPICERIE', '00012345678'],
  ['2026-03-03', 1250, 'VIREMENT', '00012345678'],
  ['2026-03-04', -123456, 'LOYER', '00012345678'],
];
const separe = (sep: string) => [EN_TETE, ...LIGNES].map((l) => l.join(sep)).join('\n');
const VIRGULES = 'Date,Libellé,Montant\n2026-03-02,CARTE ÉPICERIE,"-12,50"\n';

/** La page d'une banque : en-têtes en `th`, cellules mises en forme, entités pour l'espace insécable et l'euro. */
function page(accents: 'ecrits' | 'entites', meta = '') {
  const texte = (s: string) => (accents === 'entites' ? s.replace('É', '&Eacute;').replace('é', '&#233;') : s);
  const cellule = (s: string) => `<td style="x:'>'">\n  <span>${texte(s).replace(/(\d) (\d)/, '$1&nbsp;$2').replace(/ €/, '&#160;&euro;')}</span>\n</td>`;
  return `<!DOCTYPE html><html><head>${meta}<!-- <table> --><style>td{}</style></head><body><h1>Relevé</h1><table>\n<tr>${EN_TETE.map((e) => `<th>${texte(e)}</th>`).join('')}</tr>\n${LIGNES.map((l) => `<tr>${l.map(cellule).join('')}</tr>`).join('\n')}\n<tr><td></td></tr></table></body></html>`;
}

const FUSEAUX = ['America/Sao_Paulo', 'America/Santiago', 'America/Havana', 'America/Asuncion', 'Europe/Paris'];
async function sousChaqueFuseau(verifier: () => Promise<void>) {
  const avant = process.env.TZ;
  try {
    for (const tz of FUSEAUX) {
      process.env.TZ = tz;
      await verifier();
    }
  } finally {
    if (avant === undefined) delete process.env.TZ;
    else process.env.TZ = avant;
  }
}

describe('[niveau 0] un texte nommé .xls se lit tel qu’il est écrit (#686)', () => {
  it('points 1 et 4 : valeurs séparées, exactement comme le .csv, sous tout fuseau', async () => {
    const fichiers: Uint8Array[] = [utf16(separe('\t'))];
    for (const contenu of [separe(';'), separe('\t'), VIRGULES]) {
      fichiers.push(utf8(contenu), utf8('\uFEFF' + contenu), ansi(contenu));
    }
    // Lignes illisibles, date ambiguë, colonne absente, fichier vide : les mêmes aussi.
    fichiers.push(
      utf8('Date;Libellé;Montant\n31/02/2026;A;-1,00\n02/03/2026;B;abc\n'),
      utf8('Date;Libellé;Montant\n02/03/2026;A;-1,00\n'),
      utf8('a;b\n1;2\n'),
      utf8(''),
    );
    await sousChaqueFuseau(async () => {
      for (const octets of fichiers) {
        const attendu = await lire(octets, 'r.csv');
        for (const nom of ['r.xls', 'r.XLSX']) expect(await lire(octets, nom)).toEqual(attendu);
      }
      expect(await operations(utf8(separe('\t')), 'r.xls')).toEqual(ATTENDU);
      expect(await operations(utf8(VIRGULES), 'r.xls')).toEqual([['2026-03-02', -1250, 'CARTE ÉPICERIE', undefined]]);
    });
  });

  it('points 2 et 4 : page HTML, le texte de chaque cellule, sous tout fuseau', async () => {
    await sousChaqueFuseau(async () => {
      expect(await operations(utf8(page('ecrits')), 'r.xls')).toEqual(ATTENDU);
    });
  });

  it('[niveau 1] point 2 : une page précédée de nombreux commentaires se lit sans figer l’application', async () => {
    const octets = utf8('<!-- banque -->\n'.repeat(26) + page('ecrits'));
    const debut = performance.now();
    expect(await operations(octets, 'r.xls')).toEqual(ATTENDU);
    expect(performance.now() - debut).toBeLessThan(1000);
  }, 60_000);

  it('point 3 : les accents d’une page, quel que soit son encodage, déclaré ou non', async () => {
    const declare = (c: string) => `<meta http-equiv="Content-Type" content="text/html; charset=${c}">`;
    const fichiers = [
      utf8(page('ecrits')),
      utf8(page('ecrits', declare('utf-8'))),
      utf8(page('entites')),
      ansi(page('ecrits')),
      ansi(page('ecrits', declare('iso-8859-1'))),
      ansi(page('ecrits', declare('windows-1252'))),
      // L'euro écrit sur l'octet de Windows-1252, et non en entité.
      ansi(page('ecrits').replaceAll('&euro;', '€')),
    ];
    for (const octets of fichiers) {
      expect(await operations(octets, 'r.xls')).toEqual(ATTENDU);
      const lu = await lire(octets, 'r.xls');
      expect('rows' in lu && lu.rows[0]).toEqual(EN_TETE);
    }
  });

  it('point 5 : un texte déjà importé juste ne donne que des « Déjà connues »', async () => {
    const releves = [utf8(separe(';')), utf8(separe('\t')), utf8(page('ecrits'))];
    // Les opérations justes, telles qu'un .csv les a écrites.
    const preparer = async (octets: Uint8Array, nom: string, connues: ReturnType<typeof emptyLedger>) => {
      const r = await lireReleve(octets, nom);
      if (r.format === 'ofx') throw new Error('ofx');
      const profile: ImportProfile = { ...profilDuReleve(connues, r.rows, nom, 'p').profile, accountId: 'a', columns: { date: 'Date', label: 'Libellé', amount: 'Montant' } };
      const pret = preparerReleve(connues, { parsed: parseRows(r.rows, profile), profile });
      if (!pret.ok) throw new Error(pret.message);
      return pret.prep;
    };
    const ledger = emptyLedger();
    ledger.operations.push(...(await preparer(utf8(separe(';')), 'r.csv', ledger)).candidates.map((c) => c.operation));
    for (const octets of releves) expect((await preparer(octets, 'r.xls', ledger)).counts).toMatchObject({ total: 3, exact: 3, new: 0, probable: 0 });
  });

  it('[niveau 1] point 5 : un profil enregistré avec les lignes vides du préambule retrouve son en-tête', async () => {
    const octets = utf8(`Relevé de compte\n\n${separe(';')}`);
    const r = await lireReleve(octets, 'r.xls');
    if (r.format === 'ofx') throw new Error('ofx');
    // La bibliothèque des classeurs comptait la ligne vide : l'en-tête y était la troisième ligne.
    const ancien: ImportProfile = { ...newProfileFromRows('p', 'r', r.rows), headerRow: 2 };
    const ledger = { ...emptyLedger(), importProfiles: [ancien] };
    const { profile, isNew } = profilDuReleve(ledger, r.rows, 'r.xls', 'q');
    expect(isNew).toBe(false);
    expect(parseRows(r.rows, profile).rows.map((l) => [l.date, l.amount])).toEqual(ATTENDU.map((a) => [a[0], a[1]]));
    expect(ancien.headerRow).toBe(2);
  });
});

describe('[niveau 1] commande importer (#686)', () => {
  it('point 6 : mêmes dates, montants, libellés et comptes que l’écran', async () => {
    const dossier = mkdtempSync(join(tmpdir(), 'h686-'));
    const store = await LedgerStore.create({ sqlJs: await initSqlJs() });
    // Le compte qui porte le numéro du relevé, zéros compris (D18).
    store.upsert('accounts', { id: 'a', name: 'Courant', kind: 'courant', openingBalance: 0, openingDate: '2026-01-01', accountNumber: '00012345678' });
    writeFileSync(join(dossier, 'f.sqlite'), store.export());
    for (const octets of [utf8(page('ecrits')), ansi(separe(';'))]) {
      writeFileSync(join(dossier, 'r.xls'), octets);
      let sortie = '';
      const io = { cwd: dossier, sortie: (t: string) => void (sortie += t), erreur: (t: string) => void (sortie += t) };
      expect(await executer(['importer', 'f.sqlite', '--releve', 'r.xls'], io), sortie).toBe(0);
      const proposition = JSON.parse(sortie) as { rows: Array<{ date: string; amount: number; label: string; accountKey?: string }>; unreadable: unknown[] };
      expect(proposition.unreadable).toEqual([]);
      expect(proposition.rows.map((l) => [l.date, l.amount, l.label, l.accountKey])).toEqual(ATTENDU);
    }
  });
});
