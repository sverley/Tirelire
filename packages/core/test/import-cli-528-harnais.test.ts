/**
 * Harnais d'audit de #528 : importer un relevé par la ligne de commande, comme l'écran Import le fait,
 * par les fonctions du cœur que l'écran appelle (principe 13, D89).
 *
 * Composé par l'auditeur des tests du codeur, retenus et complétés. De niveau 1, comme dans les
 * harnais de #464 et #527 (principe 13, D89) : la lecture, le profil, les comptes et les doublons
 * (points 1 à 3), dont chaque valeur vient de la fonction du cœur que l'écran appelle (point 6) ;
 * l'import et les profils (points 4 et 5), qui écrivent par la commande les mêmes lignes que les
 * fonctions du cœur que l'écran appelle (point 6) ; l'écran qui prend du cœur et la couverture
 * (points 8 et 9). De niveau 0, comme la convergence et « rien ne sort » au harnais de #526 : le
 * même relevé importé des deux côtés n'existe qu'une fois après l'échange des paquets (point 7) ;
 * rien ne sort, et aucune copie du relevé (point 10). Relevés inventés, composés ici (D84) ;
 * l'exemple de l'application, et un fichier fabriqué qui y ajoute des opérations inventées. Ce que
 * la proposition et la validation garantissent de toute commande qui écrit est au harnais de #526,
 * qui joue chaque commande de la table qui écrit (points 1 à 4 et 13 de #526).
 */
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import initSqlJs from 'sql.js';
import * as XLSX from '@e965/xlsx';
import { describe, expect, it } from 'vitest';
import * as coeur from '../src/index.js';
import {
  LEDGER_KEYS,
  LedgerStore,
  apercuImport,
  comptesOfx,
  ecrireImport,
  enTetes,
  ecritureImport,
  exampleLedger,
  makeBundleFile,
  receiveBundleFile,
  lireReleve,
  preparerReleve,
  profilDuReleve,
  relireReleve,
  withIdSource,
  type BilanImport,
  type ImportPreparation,
  type ImportProfile,
  type Operation,
} from '../src/index.js';
import { COMMANDES, executer, generateurIds, type Commande } from '../bin/commandes.js';
import { TEMOINS_ROUGES, lancerSansSortie } from './sans-sortie-cli.js';
import { relie, relierLeFichier } from './jeu-d-essai.js';

const SQL = await initSqlJs();
const RACINE = resolve(import.meta.dirname, '../../..');
const PRINCIPAL = '0001234567';
const LIVRET = '0007654321';

async function jouer(args: string[], cwd: string, commandes?: readonly Commande[]) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') }, commandes);
  return { code, sortie, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
}
const enJson = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const op = (id: string, accountId: string, date: string, label: string, amount: number): Operation => ({ id, accountId, origin: 'imported', date, label, normalizedLabel: coeur.normalizeLabel(label), amount, state: 'untreated' });

/** L'exemple écrit ligne à ligne ; `numeros` : le compte principal et le livret portent leur numéro ; `plus`, des opérations connues. */
async function base({ numeros = true, plus = true } = {}): Promise<Uint8Array> {
  const store = await relie({ sqlJs: SQL, siteId: 'fabrique' });
  const ex = exampleLedger();
  for (const [k, v] of Object.entries(ex.settings)) store.setSetting(k as never, v as never);
  for (const key of LEDGER_KEYS) for (const row of ex[key] as never[]) store.upsert(key, row);
  if (numeros) {
    const l = store.load();
    store.upsert('accounts', { ...l.accounts.find((a) => a.id === 'acc-principal')!, accountNumber: `FR76 ${PRINCIPAL}` });
  }
  if (plus) {
    store.upsert('operations', op('op-connue-boul', 'acc-principal', '2026-11-10', 'CARTE BOULANGERIE DU COIN', -1240));
    store.upsert('operations', op('op-connue-cb', 'acc-principal', '2026-11-12', 'PAIEMENT SUPER', -3000));
  }
  const o = store.export();
  store.close();
  return o;
}
const BASE = await base();
const EXEMPLE_SEUL = await base({ numeros: false, plus: false });

/** Les opérations du relevé inventé : [date JJ/MM/AAAA, libellé, montant, compte]. */
const LIGNES: Array<[string, string, string, string]> = [
  ['05/11/2026', 'VIR LOYER NOVEMBRE', '700,00', PRINCIPAL],
  ['05/11/2026', 'ECHEANCE PRET 11', '-950,00', PRINCIPAL],
  ['11/11/2026', 'CARTE BOULANGERIE COIN', '-12,40', PRINCIPAL],
  ['12/11/2026', 'CB MAGASIN', '-30,00', PRINCIPAL],
  ['14/11/2026', 'VIR VERS LIVRET', '-150,00', PRINCIPAL],
  ['14/11/2026', 'VIR DEPUIS COMPTE', '150,00', LIVRET],
  ['15/11/2026', 'CARTE LIBRAIRIE', '-24,90', PRINCIPAL],
];
const csvMulti = () => ['Date transaction;Libellé opération;Montant;Num Compte', ...LIGNES.map((l) => l.join(';')), '32/11/2026;LIGNE ILLISIBLE;-1,00;' + PRINCIPAL].join('\n') + '\n';
const tsv = () => ['Date\tLibellé\tDébit\tCrédit', ...LIGNES.filter((l) => l[3] === PRINCIPAL).map(([d, lib, m]) => [d, lib, m.startsWith('-') ? m.slice(1) : '', m.startsWith('-') ? '' : m].join('\t'))].join('\n') + '\n';
function excel(): Uint8Array {
  const ws = XLSX.utils.aoa_to_sheet([['Date', 'Libellé', 'Montant'], ...LIGNES.filter((l) => l[3] === PRINCIPAL).map(([d, lib, m]) => [d, lib, m])]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Relevé');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['autre'], ['feuille']]), 'Autre');
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer);
}
/** Ajouté par l'auditeur : le même classeur, au format Excel ancien (`.xls`). */
function excelAncien(): Uint8Array {
  const wb = XLSX.read(excel(), { type: 'array' });
  return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'biff8' }) as ArrayBuffer);
}
/** Ajouté par l'auditeur : un CSV en Latin-1, dont l'encodage se reconnaît seul. */
const latin1 = () => new Uint8Array(Buffer.from('Date;Libellé;Montant\n05/11/2026;CAFÉ CRÈME;-3,50\n06/11/2026;PÂTISSERIE;-4,20\n', 'latin1'));
function ofx(devise?: string, lignes = LIGNES): string {
  const l = ['OFXHEADER:100', 'DATA:OFXSGML', 'VERSION:102', '', '<OFX>', '<BANKMSGSRSV1>'];
  const releve = (acct: string, cur: string | undefined, ops: typeof LIGNES) => {
    l.push('<STMTTRNRS>', '<STMTRS>', ...(cur ? [`<CURDEF>${cur}`] : []), '<BANKACCTFROM>', `<ACCTID>${acct}`, '</BANKACCTFROM>', '<BANKTRANLIST>');
    for (const [d, lib, m] of ops) {
      const [j, mo, a] = d.split('/');
      l.push('<STMTTRN>', '<TRNTYPE>OTHER', `<DTPOSTED>${a}${mo}${j}`, `<TRNAMT>${m.replace(',', '.')}`, `<NAME>${lib}`, '</STMTTRN>');
    }
    l.push('</BANKTRANLIST>', '</STMTRS>', '</STMTTRNRS>');
  };
  releve(PRINCIPAL, undefined, lignes.filter((x) => x[3] === PRINCIPAL));
  releve(LIVRET, undefined, lignes.filter((x) => x[3] === LIVRET));
  if (devise) releve('0009999999', devise, [['16/11/2026', 'ACHAT USD', '-10.00', '']]);
  l.push('</BANKMSGSRSV1>', '</OFX>');
  return l.join('\r\n');
}

/** Un dossier hors du clone : le fichier, et les relevés posés à côté. */
function poser(octets: Uint8Array, releves: Record<string, string | Uint8Array> = {}) {
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-528-'));
  writeFileSync(join(dossier, 'budget.sqlite'), octets);
  for (const [n, c] of Object.entries(releves)) writeFileSync(join(dossier, n), c);
  return { dossier, chemin: join(dossier, 'budget.sqlite') };
}

async function lignes(octets: Uint8Array): Promise<Map<string, Record<string, unknown>>> {
  const s = await relie({ sqlJs: SQL, bytes: octets, verifier: true });
  const m = new Map(s.rowsNewerThan({}).map((r) => [`${r.t}/${r.id}`, r.v]));
  s.close();
  return m;
}

const RELEVES = {
  'releve-multi.csv': { contenu: csvMulti, demande: ['--comptes', JSON.stringify({ [LIVRET]: 'acc-livret' })], choix: { comptes: { [LIVRET]: 'acc-livret' } as Record<string, string> } },
  'releve.tsv': { contenu: tsv, demande: ['--compte-cible', 'acc-principal'], choix: { cible: 'acc-principal' } },
  'releve.xlsx': { contenu: excel, demande: ['--compte-cible', 'acc-principal'], choix: { cible: 'acc-principal' } },
  'releve.ofx': { contenu: () => ofx(), demande: ['--comptes', JSON.stringify({ [LIVRET]: 'acc-livret' })], choix: { comptes: { [LIVRET]: 'acc-livret' } as Record<string, string> } },
} as const;

/** Ajouté par l'auditeur : ce que l'écran montre avant d'importer, tel que le cœur le calcule. */
type Vu = { prep?: ImportPreparation; apercu?: ReturnType<typeof apercuImport>; profile?: ImportProfile; headers?: string[]; ecriture?: ReturnType<typeof ecritureImport> };

/**
 * L'import par les fonctions du cœur que l'écran Import appelle, dans l'ordre où il les appelle, avec
 * les choix donnés ; les doublons, comme l'écran les coche.
 */
async function parLeCoeur(store: LedgerStore, octets: Uint8Array, nom: string, choix: { comptes?: Record<string, string>; cible?: string }, ids?: () => string, vu: Vu = {}): Promise<BilanImport> {
  const releve = await lireReleve(octets, nom);
  return ids ? withIdSource(ids, () => suite(releve)) : suite(releve);
  function suite(releve: Awaited<ReturnType<typeof lireReleve>>): BilanImport {
  const nouvelId = ids ?? (() => 'profil-app');
  const ledger = store.load();
  if (releve.format === 'ofx') {
    const c = comptesOfx(ledger, releve.lecture);
    const comptes = { ...c.comptes, ...choix.comptes };
    const p = preparerReleve(ledger, { ofx: releve.lecture, comptes });
    if (!p.ok) throw new Error(p.message);
    Object.assign(vu, { prep: p.prep, apercu: apercuImport(p.prep, p.decisions), ecriture: ecritureImport(ledger, { prep: p.prep, decisions: p.decisions, comptes, remember: c.remember }) });
    return ecrireImport(store, vu.ecriture!);
  }
  const pris = profilDuReleve(ledger, releve.rows, nom, nouvelId());
  const r = relireReleve(ledger, releve.rows, pris.profile);
  const profile = { ...r.profile, accountMap: { ...r.profile.accountMap, ...choix.comptes }, ...(choix.cible ? { accountId: choix.cible } : {}) };
  const p = preparerReleve(ledger, { parsed: r.parsed, profile });
  if (!p.ok) throw new Error(p.message);
  Object.assign(vu, { prep: p.prep, apercu: apercuImport(p.prep, p.decisions), profile, headers: enTetes(releve.rows, profile), ecriture: ecritureImport(ledger, { prep: p.prep, decisions: p.decisions, profile, comptes: profile.accountMap, remember: r.remember }) });
  return ecrireImport(store, vu.ecriture!);
  }
}

describe('[niveau 1] #528 · 1. les formats, comme l’écran les lit', () => {
  it('CSV, TSV, Excel (première feuille), OFX reconnu à son contenu : les opérations lisibles, leur nombre, chaque ligne illisible', async () => {
    // Ajoutés par l'auditeur : `.xls`, `.qfx`, un CSV en Latin-1.
    const { dossier } = poser(BASE, { 'multi.csv': csvMulti(), 'r.tsv': tsv(), 'r.txt': tsv(), 'r.xlsx': excel(), 'r.xls': excelAncien(), 'r.ofx': ofx(), 'r.qfx': ofx(), 'ofx-deguise.csv': ofx(), 'latin1.csv': latin1() });
    for (const [nom, format, n] of [['multi.csv', 'delimited', 7], ['r.tsv', 'delimited', 6], ['r.txt', 'delimited', 6], ['r.xlsx', 'excel', 6], ['r.xls', 'excel', 6], ['r.ofx', 'ofx', 7], ['r.qfx', 'ofx', 7], ['ofx-deguise.csv', 'ofx', 7], ['latin1.csv', 'delimited', 2]] as const) {
      const r = await jouer(['importer', 'budget.sqlite', '--releve', nom, ...(format === 'ofx' ? [] : ['--compte-cible', 'acc-principal'])], dossier);
      expect(r.code, `${nom} : ${r.erreur}`).toBe(0);
      const d = r.json();
      expect(d['releve'], nom).toEqual({ file: nom, format });
      expect(d['readable'], nom).toBe(n);
      expect(d['rows'], nom).toHaveLength(n);
    }
    const l1 = (await jouer(['importer', 'budget.sqlite', '--releve', 'latin1.csv', '--compte-cible', 'acc-principal'], dossier)).json();
    expect(l1['rows'].map((r: any) => r.label)).toEqual(['CAFÉ CRÈME', 'PÂTISSERIE']);
    const m = (await jouer(['importer', 'budget.sqlite', '--releve', 'multi.csv'], dossier)).json();
    expect(m['unreadable']).toEqual([{ line: 9, message: 'Date illisible : « 32/11/2026 »' }]);
  });

  it('vide ou illisible, OFX sans relevé : le message de l’écran, code 1 ; introuvable ou dans le clone : code 2, sans être lu', async () => {
    const { dossier, chemin } = poser(BASE, { 'vide.csv': 'Date;Libellé\n', 'sans.ofx': 'OFXHEADER:100\n<OFX></OFX>' });
    const avant = readFileSync(chemin);
    const vide = await jouer(['importer', 'budget.sqlite', '--releve', 'vide.csv'], dossier);
    expect([vide.code, vide.erreur]).toEqual([1, expect.stringContaining('Fichier vide ou illisible.')]);
    const sans = await jouer(['importer', 'budget.sqlite', '--releve', 'sans.ofx'], dossier);
    expect([sans.code, sans.erreur]).toEqual([1, expect.stringContaining('Ce fichier est un OFX sans relevé de compte lisible : aucune opération n’est importée.')]);
    const absent = await jouer(['importer', 'budget.sqlite', '--releve', 'absent.csv'], dossier);
    expect([absent.code, absent.erreur]).toEqual([2, expect.stringContaining('introuvable')]);
    const dansLeDepot = await jouer(['importer', 'budget.sqlite', '--releve', join(RACINE, 'package.json')], dossier);
    expect([dansLeDepot.code, dansLeDepot.erreur]).toEqual([2, expect.stringContaining('dans le clone du dépôt')]);
    expect(readFileSync(chemin)).toEqual(avant);
  });
});

describe('[niveau 1] #528 · 2. le profil et les comptes', () => {
  it('un profil nouveau, deviné, nommé du fichier ; chaque champ se corrige ; une colonne absente de l’en-tête : code 2', async () => {
    const { dossier } = poser(BASE, { 'Export banque.csv': csvMulti() });
    const d = (await jouer(['importer', 'budget.sqlite', '--releve', 'Export banque.csv'], dossier)).json();
    expect(d['profile']).toMatchObject({ name: 'Export banque', source: 'bank', headerRow: 0, dateFormat: 'DMY', isNew: true, columns: { date: 'Date transaction', label: 'Libellé opération', amount: 'Montant', account: 'Num Compte' } });
    expect(d['profile']['headers']).toEqual(['Date transaction', 'Libellé opération', 'Montant', 'Num Compte']);
    const corrige = await jouer(['importer', 'budget.sqlite', '--releve', 'Export banque.csv', '--profil', JSON.stringify({ name: 'Ma banque', source: 'other', columns: { account: '' } }), '--compte-cible', 'acc-principal'], dossier);
    expect(corrige.code, corrige.erreur).toBe(0);
    expect(corrige.json()['profile']).toMatchObject({ name: 'Ma banque', source: 'other', accountId: 'acc-principal' });
    expect(corrige.json()['profile']['columns']['account']).toBeUndefined();
    const absente = await jouer(['importer', 'budget.sqlite', '--releve', 'Export banque.csv', '--profil', JSON.stringify({ columns: { valueDate: 'Date valeur' } })], dossier);
    expect([absente.code, absente.erreur]).toEqual([2, expect.stringContaining('« Date valeur »')]);
  });

  it('ajouté par l’auditeur : la ligne d’en-tête, le format de date et « Le débit est écrit en positif » se corrigent, et la lecture les suit', async () => {
    const { dossier } = poser(BASE, { 'r.tsv': tsv(), 'r.csv': csvMulti() });
    const base = ['importer', 'budget.sqlite', '--releve', 'r.tsv', '--compte-cible', 'acc-principal'];
    const d = (await jouer(base, dossier)).json();
    expect(d['profile']).toMatchObject({ headerRow: 0, dateFormat: 'DMY', debitPositive: true });
    const pret = (x: any) => x['rows'].find((r: any) => r.label === 'ECHEANCE PRET 11')?.amount;
    expect(pret(d)).toBe(-95000);
    const mdy = (await jouer([...base, '--profil', JSON.stringify({ dateFormat: 'MDY' })], dossier)).json();
    expect(mdy['profile']['dateFormat']).toBe('MDY');
    expect([mdy['readable'], mdy['unreadable'].length]).toEqual([4, 2]);
    const credit = (await jouer([...base, '--profil', JSON.stringify({ debitPositive: false })], dossier)).json();
    expect(credit['profile']['debitPositive']).toBe(false);
    expect(pret(credit)).toBe(95000);
    const decale = await jouer(['importer', 'budget.sqlite', '--releve', 'r.csv', '--profil', JSON.stringify({ headerRow: 1 })], dossier);
    expect([decale.code, decale.erreur]).toEqual([2, expect.stringContaining('n’est pas dans la ligne d’en-tête du relevé')]);
  });

  it('chaque valeur de la colonne compte : le compte au numéro mémorisé, ou à créer (#1096) ; la mémorisation offerte, cochée d’office ; la demande corrige', async () => {
    const { dossier } = poser(BASE, { 'r.csv': csvMulti() });
    const d = (await jouer(['importer', 'budget.sqlite', '--releve', 'r.csv'], dossier)).json();
    expect(d['accounts']).toEqual([
      { value: PRINCIPAL, number: PRINCIPAL, accountId: 'acc-principal', accountName: 'Compte courant', remember: true },
      { value: LIVRET, number: LIVRET, accountId: coeur.bankAccountId(LIVRET), accountName: `Compte ${LIVRET}`, create: true },
    ]);
    expect(d['preview']['unmappedAccounts']).toEqual([]);
    const choisi = (await jouer(['importer', 'budget.sqlite', '--releve', 'r.csv', '--comptes', JSON.stringify({ [LIVRET]: 'acc-livret' }), '--memoriser', JSON.stringify({ [PRINCIPAL]: false })], dossier)).json();
    expect(choisi['accounts']).toEqual([
      { value: PRINCIPAL, number: PRINCIPAL, accountId: 'acc-principal', accountName: 'Compte courant', remember: false },
      { value: LIVRET, number: LIVRET, accountId: 'acc-livret', accountName: 'Livret A', remember: true },
    ]);
    const comptes = choisi['changes'].filter((c: any) => c.table === 'accounts');
    expect(comptes.map((c: any) => [c.id, c.columns.find((x: any) => x.column === 'account_number')?.after])).toEqual([['acc-livret', LIVRET]]);
    // Ajouté par l'auditeur : le numéro mémorisé, la case ne s'offre plus pour ce compte ; elle reste offerte pour celui qui ne l'a pas,
    // décochée comme l'écran la montre quand le profil enregistré porte déjà sa correspondance.
    const args = ['importer', 'budget.sqlite', '--releve', 'r.csv', '--comptes', JSON.stringify({ [LIVRET]: 'acc-livret' }), '--memoriser', JSON.stringify({ [PRINCIPAL]: false })];
    expect((await jouer([...args, '--valider', choisi['proposal']], dossier)).code).toBe(0);
    writeFileSync(join(dossier, 'r2.csv'), csvMulti().replace(/\/11\/2026/g, '/12/2026'));
    const suivant = (await jouer(['importer', 'budget.sqlite', '--releve', 'r2.csv'], dossier)).json();
    expect(suivant['accounts']).toEqual([
      { value: PRINCIPAL, number: PRINCIPAL, accountId: 'acc-principal', accountName: 'Compte courant', remember: false },
      { value: LIVRET, number: LIVRET, accountId: 'acc-livret', accountName: 'Livret A' },
    ]);
    const inconnu = await jouer(['importer', 'budget.sqlite', '--releve', 'r.csv', '--comptes', JSON.stringify({ [LIVRET]: 'acc-inconnu' })], dossier);
    expect([inconnu.code, inconnu.erreur]).toEqual([1, expect.stringContaining('acc-inconnu')]);
  });

  it('sans compte cible ni colonne compte : « Choisissez le compte cible. », code 1 ; un OFX dans une autre devise, sans compte, et refusé s’il en reçoit un', async () => {
    const { dossier } = poser(EXEMPLE_SEUL, { 'r.tsv': tsv(), 'r.ofx': ofx('USD') });
    const sans = await jouer(['importer', 'budget.sqlite', '--releve', 'r.tsv'], dossier);
    expect([sans.code, sans.erreur]).toEqual([1, expect.stringContaining('Choisissez le compte cible.')]);
    const o = (await jouer(['importer', 'budget.sqlite', '--releve', 'r.ofx', '--comptes', JSON.stringify({ [PRINCIPAL]: 'acc-principal', [LIVRET]: '' })], dossier)).json();
    expect(o['accounts']).toEqual([
      { value: PRINCIPAL, number: PRINCIPAL, accountId: 'acc-principal', accountName: 'Compte courant', remember: true },
      { value: LIVRET, number: LIVRET, ignored: true },
      { value: '0009999999', currency: 'USD', ignored: true },
    ]);
    const usd = await jouer(['importer', 'budget.sqlite', '--releve', 'r.ofx', '--comptes', JSON.stringify({ '0009999999': 'acc-principal' })], dossier);
    expect([usd.code, usd.erreur]).toEqual([1, expect.stringContaining('USD')]);
  });
});

/** Le livret, que l'application proposerait de créer (#1096), ignoré. */
const SANS_LIVRET = ['--comptes', JSON.stringify({ [LIVRET]: '' })];

describe('[niveau 1] #528 · 3. les doublons', () => {
  it('les quatre nombres, les valeurs ignorées, chaque doublon probable et s’il s’importe ; la demande décide ensuite', async () => {
    const { dossier } = poser(BASE, { 'r.csv': csvMulti() });
    const d = (await jouer(['importer', 'budget.sqlite', '--releve', 'r.csv', ...SANS_LIVRET], dossier)).json();
    expect(d['preview']).toMatchObject({ new: 4, exact: 0, probable: 2, unmapped: 1, unmappedAccounts: [LIVRET] });
    expect(d['preview']['probables']).toEqual([
      expect.objectContaining({ line: 4, label: 'CARTE BOULANGERIE COIN', resembles: { operationId: 'op-connue-boul', operationLabel: 'CARTE BOULANGERIE DU COIN', date: '2026-11-10', label: 'CARTE BOULANGERIE DU COIN' }, similarityPct: 100, same: true }),
      expect.objectContaining({ line: 5, label: 'CB MAGASIN', similarityPct: 0, same: false }),
    ]);
    expect(d['toImport']).toBe(6);
    const garde = (await jouer(['importer', 'budget.sqlite', '--releve', 'r.csv', ...SANS_LIVRET, '--doublons', JSON.stringify({ 4: false, 5: true })], dossier)).json();
    expect(garde['preview']['probables'].map((p: any) => p.same)).toEqual([false, true]);
    expect(garde['toImport']).toBe(6);
  });

  it('rien à importer : la commande le dit avec les nombres, code 1, rien d’écrit', async () => {
    const { dossier, chemin } = poser(BASE, { 'r.csv': csvMulti() });
    const p = await jouer(['importer', 'budget.sqlite', '--releve', 'r.csv', ...SANS_LIVRET], dossier);
    const v = await jouer(['importer', 'budget.sqlite', '--releve', 'r.csv', ...SANS_LIVRET, '--valider', p.json()['proposal']], dossier);
    expect(v.code, v.erreur).toBe(0);
    const avant = readFileSync(chemin);
    const encore = await jouer(['importer', 'budget.sqlite', '--releve', 'r.csv', ...SANS_LIVRET], dossier);
    expect([encore.code, encore.erreur]).toEqual([1, expect.stringContaining('Rien n’est à importer : 0 nouvelle(s), 6 déjà connue(s), 1 dans des comptes ignorés.')]);
    expect(readFileSync(chemin)).toEqual(avant);
  });
});

describe('[niveau 1] #528 · 4 et 6. importer : les mêmes lignes et le même bilan que par le cœur', () => {
  for (const [nom, cas] of Object.entries(RELEVES)) {
    it(nom, async () => {
      const octetsReleve = typeof cas.contenu() === 'string' ? new TextEncoder().encode(cas.contenu() as string) : (cas.contenu() as Uint8Array);
      const { dossier, chemin } = poser(BASE, { [nom]: octetsReleve });
      const args = ['importer', 'budget.sqlite', '--releve', nom, ...cas.demande];
      const p = await jouer(args, dossier);
      expect(p.code, p.erreur).toBe(0);
      const proposition = p.json();
      const e = await jouer([...args, '--valider', proposition['proposal']], dossier);
      expect(e.code, e.erreur).toBe(0);
      expect(e.json()['report']).toEqual(proposition['report']);
      const [at, site] = (proposition['proposal'] as string).split('.');
      const store = await relie({ sqlJs: SQL, bytes: BASE, verifier: true, instance: { siteId: site! }, now: () => Number(at) });
      const vu: Vu = {};
      const bilan = await parLeCoeur(store, octetsReleve, nom, cas.choix, generateurIds(Number(at), site!), vu);
      // Ajouté par l'auditeur : chaque valeur de l'aperçu vient de la fonction du cœur que l'écran appelle pour la montrer (point 6).
      const { new: nouvelles, exact, probable, unmapped } = vu.prep!.counts;
      expect(proposition['preview']).toMatchObject({ new: nouvelles, exact, probable, unmapped, unmappedAccounts: vu.prep!.unmappedAccounts });
      expect(proposition['preview']['probables'].map((d: any) => [d.line, d.resembles.operationId, d.similarityPct, d.same])).toEqual(
        vu.apercu!.probables.map((d) => [d.candidate.row.line, d.resembles.id, d.similarityPct, d.same]),
      );
      expect(proposition['toImport']).toBe(vu.apercu!.operations.length);
      // Ajouté par l'auditeur : l'enchaînement, du jour de la première opération importée au lendemain de la dernière (point 4).
      const jours = vu.apercu!.operations.map((o) => o.date).sort();
      expect([vu.ecriture!.from, vu.ecriture!.to]).toEqual([jours[0], coeur.addDays(jours.at(-1)!, 1)]);
      if (vu.profile) {
        const { id, accountMap: _m, encoding: _e, delimiter: _d, ...champs } = vu.profile;
        expect(proposition['profile']).toMatchObject({ profileId: id, ...enJson(champs), headers: vu.headers });
      }
      const parCoeur = await lignes(store.export());
      store.close();
      const parCommande = await lignes(new Uint8Array(readFileSync(chemin)));
      expect([...parCommande.keys()].sort()).toEqual([...parCoeur.keys()].sort());
      for (const [k, v] of parCoeur) expect(parCommande.get(k), k).toEqual(v);
      // Le bilan, tel que le cœur le rend, avec les noms à côté des identifiants.
      const r = proposition['report'];
      expect(r.inserted).toBe(bilan.inserted);
      for (const k of ['transfersPaired', 'transferProposals', 'tirelireTransfers', 'autoMatched', 'ruled'] as const) expect(r[k], k).toBe(bilan[k]);
      expect(r.autoMatchedList).toEqual(enJson(bilan.autoMatchedList).map((m) => expect.objectContaining(m)));
      expect(r.proposals).toEqual(enJson(bilan.proposals).map((m) => expect.objectContaining(m)));
      expect(bilan.inserted).toBeGreaterThan(0);
      if (nom !== 'releve.tsv' && nom !== 'releve.xlsx') expect(bilan.transfersPaired + bilan.transferProposals, JSON.stringify(bilan)).toBe(1);
      expect(bilan.autoMatched + bilan.proposals.length).toBeGreaterThan(0);
      // Aucune copie du relevé : le dossier n'a que le relevé, le fichier et ce qui décrit l'instance.
      expect(readdirSync(dossier).sort()).toEqual(['budget.sqlite', 'budget.sqlite.instance.json', nom].sort());
    });
  }

  it('un profil enregistré est repris au relevé suivant ; un profil nouveau garde l’identité proposée', async () => {
    const { dossier, chemin } = poser(BASE, { 'r.csv': csvMulti() });
    const p = (await jouer(['importer', 'budget.sqlite', '--releve', 'r.csv'], dossier)).json();
    const id = p['profile']['profileId'];
    await jouer(['importer', 'budget.sqlite', '--releve', 'r.csv', '--valider', p['proposal']], dossier);
    const l = await lignes(new Uint8Array(readFileSync(chemin)));
    expect(l.get(`import_profiles/${id}`)).toBeDefined();
    writeFileSync(join(dossier, 'r2.csv'), csvMulti().replace(/\/11\/2026/g, '/12/2026'));
    const r2 = await jouer(['importer', 'budget.sqlite', '--releve', 'r2.csv'], dossier);
    expect(r2.code, r2.erreur).toBe(0);
    const d = r2.json();
    expect(d['profile']).toMatchObject({ profileId: id, isNew: false, name: 'r' });
  });
});

describe('[niveau 1] #528 · 5. les profils enregistrés', () => {
  it('la lecture les liste ; « × » supprime celui que la demande nomme ; inconnu : code 1', async () => {
    const { dossier } = poser(BASE, { 'r.csv': csvMulti() });
    const p = (await jouer(['importer', 'budget.sqlite', '--releve', 'r.csv', '--comptes', JSON.stringify({ [LIVRET]: 'acc-livret' })], dossier)).json();
    await jouer(['importer', 'budget.sqlite', '--releve', 'r.csv', '--comptes', JSON.stringify({ [LIVRET]: 'acc-livret' }), '--valider', p['proposal']], dossier);
    const liste = (await jouer(['profils-import', 'budget.sqlite'], dossier)).json();
    expect(liste['profiles']).toEqual([{ profileId: p['profile']['profileId'], name: 'r', source: 'bank', mappedAccounts: 2 }]);
    const s = await jouer(['supprimer-profil', 'budget.sqlite', '--profil', p['profile']['profileId']], dossier);
    expect(s.code, s.erreur).toBe(0);
    expect(s.json()['changes'][0]).toMatchObject({ table: 'import_profiles', change: 'deleted' });
    await jouer(['supprimer-profil', 'budget.sqlite', '--profil', p['profile']['profileId'], '--valider', s.json()['proposal']], dossier);
    expect((await jouer(['profils-import', 'budget.sqlite'], dossier)).json()['profiles']).toEqual([]);
    const inconnu = await jouer(['supprimer-profil', 'budget.sqlite', '--profil', 'inconnu'], dossier);
    expect([inconnu.code, inconnu.erreur]).toEqual([1, expect.stringContaining('inconnu')]);
    expect((await jouer(['profils-import', '--exemple'], dossier)).code).toBe(0);
  });
});

describe('[niveau 0] #528 · 7. entre instances', () => {
  it('l’application et la session importent le même relevé ; après l’échange des paquets, chaque opération n’existe qu’une fois, sous la même identité', async () => {
    // Le relevé entier, dont l'enchaînement rapproche d'office et ventile le loyer et l'échéance du prêt :
    // leurs parts ont la même identité des deux côtés (D09, amendé par #557).
    const releve = ofx();
    const { dossier, chemin } = poser(BASE, { 'r.ofx': releve });
    // L'application, sur la même base exportée avant : elle importe le relevé par les fonctions de l'écran.
    const app = await relie({ sqlJs: SQL, bytes: BASE, verifier: true });
    await parLeCoeur(app, new TextEncoder().encode(releve), 'r.ofx', RELEVES['releve.ofx'].choix);
    const args = ['importer', 'budget.sqlite', '--releve', 'r.ofx', ...RELEVES['releve.ofx'].demande];
    const p = await jouer(args, dossier);
    expect(p.code, p.erreur).toBe(0);
    expect((await jouer([...args, '--valider', p.json()['proposal']], dossier)).code).toBe(0);
    // Les paquets, dans les deux sens.
    await relierLeFichier(chemin, [app]);
    writeFileSync(join(dossier, 'app.json'), (await makeBundleFile(app, undefined, 'Téléphone')).text);
    expect((await jouer(['recevoir-paquet', 'budget.sqlite', '--paquet', 'app.json', '--valider', (await jouer(['recevoir-paquet', 'budget.sqlite', '--paquet', 'app.json'], dossier)).json()['proposal']], dossier)).code).toBe(0);
    const recu = await jouer(['recevoir-paquet', 'budget.sqlite', '--paquet', 'app.json'], dossier);
    expect(recu.code, recu.erreur).toBe(0);
    const fait = await jouer(['faire-paquet', 'budget.sqlite'], dossier);
    expect(fait.code, fait.erreur).toBe(0);
    const pq = fait.json();
    await receiveBundleFile(app, readFileSync(pq['bundle'], 'utf8'));
    const session = await relie({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(chemin)), verifier: true });
    // Ceux du relevé importé, de novembre : l'exemple porte aussi ceux des mois d'avant.
    const ventilees = (s: LedgerStore) => {
      const l = s.load();
      const lues = new Set(coeur.alive(l.operations).filter((o) => o.date >= '2026-11-05' && /LOYER|PRET/.test(o.label)).map((o) => o.id));
      return coeur.liveSubOperations(l.subOperations).filter((x) => lues.has(x.operationId));
    };
    for (const s of [app, session]) {
      const ops = coeur.alive(s.load().operations).filter((o) => o.date >= '2026-11-05' && o.origin === 'imported' && !o.id.startsWith('op-connue'));
      const ids = ops.map((o) => o.id);
      expect(new Set(ids).size).toBe(ids.length);
      // La boulangerie, même opération qu'une connue, s'importe et en prend la place (#577).
      expect(ops).toHaveLength(LIGNES.length);
      // Le loyer et le prêt, rapprochés d'office, chacun d'une seule part, la même des deux côtés.
      expect(ventilees(s).map((x) => x.share.kind)).toEqual(['variable', 'variable']);
      (await relie({ sqlJs: SQL, bytes: s.export(), verifier: true })).close();
    }
    expect(ventilees(session).map((x) => x.id).sort()).toEqual(ventilees(app).map((x) => x.id).sort());
    expect(coeur.alive(session.load().operations).map((o) => o.id).sort()).toEqual(coeur.alive(app.load().operations).map((o) => o.id).sort());
    session.close();
    app.close();
    const encore = await jouer(args, dossier);
    expect([encore.code, encore.erreur]).toEqual([1, expect.stringContaining('Rien n’est à importer : 0 nouvelle(s), 7 déjà connue(s)')]);
  });
});

describe('[niveau 1] #528 · 8 et 9. l’écran prend du cœur ; chaque fonction qu’il appelle est faite par une commande', () => {
  const ECRAN = 'apps/web/src/views/Import.svelte';
  const appelees = (): string[] =>
    [...readFileSync(join(RACINE, ECRAN), 'utf8').matchAll(/import\s*\{([^}]*)\}\s*from\s*'@tirelire\/core'/g)]
      .flatMap((m) => m[1]!.split(','))
      .map((n) => n.trim())
      .filter((n) => n && !n.startsWith('type '))
      .map((n) => n.split(/\s+as\s+/)[0]!.trim())
      .filter((n) => typeof (coeur as Record<string, unknown>)[n] === 'function');
  const manques = (table: readonly Commande[]) => {
    const faites = new Set<unknown>(table.flatMap((c) => c.fait));
    return appelees().filter((n) => !faites.has((coeur as Record<string, unknown>)[n]));
  };
  it('aucune fonction appelée sans commande ; témoin : une table sans « importer » rougit', () => {
    expect(appelees().length).toBeGreaterThan(8);
    expect(manques(COMMANDES)).toEqual([]);
    expect(manques(COMMANDES.filter((c) => c.nom !== 'importer'))).toContain('ecrireImport');
  });
  it('l’application ne lit plus elle-même un fichier Excel', () => {
    const ecran = readFileSync(join(RACINE, ECRAN), 'utf8');
    expect(ecran).not.toMatch(/import\('@e965\/xlsx'\)|XLSX|parseCsv|decodeBytes|prepareImport|runPipeline|matchAccountByNumber|newProfileFromRows/);
    const web = JSON.parse(readFileSync(join(RACINE, 'apps/web/package.json'), 'utf8')) as { dependencies: Record<string, string> };
    expect(web.dependencies['@e965/xlsx']).toBeUndefined();
  });
});

describe('[niveau 0] #528 · 10. rien ne sort (I7)', () => {
  it('l’import, sa proposition, celle-ci aussi par le point d’entrée, et la lecture des profils, avec toute connexion hors de la machine refusée', async () => {
    const { dossier } = poser(BASE, { 'r.csv': csvMulti() });
    const rejeu = await lancerSansSortie(['importer', 'budget.sqlite', '--releve', 'r.csv'], dossier, [
      { nom: 'importer', args: ['budget.sqlite', '--releve', 'r.csv'], cwd: dossier, valide: true },
      { nom: 'profils-import', args: ['budget.sqlite'], cwd: dossier },
    ]);
    expect(rejeu.manques, rejeu.stderr).toEqual([]);
    expect(rejeu.etapes.map((e) => [e.nom, e.etape, e.code])).toEqual([["point d'entrée", 'commande', 0], ['importer', 'proposition', 0], ['importer', 'validation', 0], ['profils-import', 'commande', 0]]);
    expect(typeof (JSON.parse(rejeu.etapes[0]!.sortie) as { proposal: string }).proposal).toBe('string');
    expect(readdirSync(dossier).sort()).toEqual(['budget.sqlite', 'budget.sqlite.instance.json', 'r.csv']);
    // Témoins : une connexion tentée fait rougir en nommant la commande, erreur interceptée ou non.
    expect(rejeu.temoins, rejeu.stderr).toEqual(TEMOINS_ROUGES);
  }, 60_000);
});
