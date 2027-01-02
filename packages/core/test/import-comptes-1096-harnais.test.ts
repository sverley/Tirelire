// Harnais d'audit de #1096, hors registre : les comptes d'un relevé, à l'instance vierge et après, au cœur et par la
// ligne de commande. Tests du codeur retenus et complétés ; les numéros sont ceux du « Fait quand ». Fichiers inventés (D84).
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import {
  alive, apercuImport, BANK_CARD_WARNING, bankAccountId, comptesOfx, ecrireImport, ecritureImport, importHasEffect, isAccountNumber, LedgerStore, lireReleve, MAIN_ACCOUNT_ID,
  preparerReleve, profilDuReleve, relireReleve, statementAccounts, unreadColumns, type Account, type ReleveLu,
} from '../src/index.js';
import { synchroniser } from './banque-1000-essai.js';
import { relie } from './jeu-d-essai.js';

const sqlJs = await initSqlJs();
const vierge = (siteId = 'a') => LedgerStore.create({ sqlJs, siteId });
const comptes = (s: LedgerStore) => alive(s.load().accounts);

const ENTETE = ['Date', 'Libellé', 'Catégorie', 'Montant', 'Notes', 'N° de chèque', 'Labels', 'Nom du compte', 'Nom de la connexion'];
const utf16 = (t: string) => new Uint8Array(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(t, 'utf16le')]));
/** Un export de la forme de Linxo : [jour, libellé, montant, compte, banque]. */
const linxo = (lignes: string[][], mois = '09') =>
  utf16([ENTETE, ...lignes.map(([j, l, m, c, b], i) => [`${j}/${mois}/2026`, l!, 'Divers', m!, '', i ? '' : '0000012', i ? '' : 'vacances', c!, b!])].map((l) => l.join('\t')).join('\r\n') + '\r\n');
const QUATRE = [
  ['01', 'ACHAT UN', '-1,00', 'Compte courant', 'Banque Alpha'],
  ['02', 'ACHAT DEUX', '-2,00', 'Compte courant', 'Banque Bêta'],
  ['03', 'INTERETS', '3,00', 'Livret A', 'Banque Alpha'],
  ['30', 'ILLISIBLE', 'douze', 'Livret A', 'Banque Alpha'],
  ['04', 'ACHAT QUATRE', '-4,00', 'Compte joint', 'Banque Bêta'],
];
const CC = 'Compte courant · Banque Alpha';
const CCB = 'Compte courant · Banque Bêta';

async function lire(s: LedgerStore, octets: Uint8Array, nom = 'export.csv', choix: Record<string, string> = {}, main?: string): Promise<ReleveLu & { remember: Record<string, boolean> }> {
  const r = await lireReleve(octets, nom);
  const l = s.load();
  if (r.format === 'ofx') {
    const c = comptesOfx(l, r.lecture);
    return { ofx: r.lecture, comptes: { ...c.comptes, ...choix }, main, remember: c.remember };
  }
  const p = profilDuReleve(l, r.rows, nom, `profil-${s.siteId}`, r.valeurs);
  const lu = relireReleve(l, r.rows, p.profile, {}, r.valeurs, r.lignes);
  return { parsed: lu.parsed, profile: { ...lu.profile, accountMap: { ...lu.profile.accountMap, ...choix } }, main, remember: lu.remember };
}
async function importer(s: LedgerStore, octets: Uint8Array, main?: string, choix: Record<string, string> = {}, nom?: string) {
  const lu = await lire(s, octets, nom, choix, main);
  const l = s.load();
  const p = preparerReleve(l, lu);
  if (!p.ok) throw new Error(p.message);
  const ecrit = ecritureImport(l, { prep: p.prep, decisions: p.decisions, ...('ofx' in lu ? { comptes: lu.comptes } : { profile: lu.profile, comptes: lu.profile.accountMap }), remember: lu.remember });
  return { prep: p.prep, apercu: apercuImport(p.prep, p.decisions), bilan: ecrireImport(s, ecrit) };
}
const choixDe = (lu: ReleveLu) => ('ofx' in lu ? lu.comptes : lu.profile.accountMap);
const txt = (t: string) => new TextEncoder().encode(t);
const ofx = (...releves: Array<[string, string, boolean?]>) =>
  txt(['OFXHEADER:100', '', '<OFX>', ...releves.flatMap(([n, l, carte]) => {
    const [r, d] = carte ? ['CCSTMTRS', 'CCACCTFROM'] : ['STMTRS', 'BANKACCTFROM'];
    return [`<${r}>`, '<CURDEF>EUR', `<${d}>`, `<ACCTID>${n}`, `</${d}>`, '<BANKTRANLIST>', '<STMTTRN>', '<DTPOSTED>20260905', '<TRNAMT>-5.00', `<NAME>${l}`, '</STMTTRN>', '</BANKTRANLIST>', `</${r}>`];
  }), '</OFX>'].join('\n'));
const BANQUE = 'Date transaction;Num Compte;Libellé Compte;Libellé opération;Montant;Pointée;\n01/09/2026;00011111111;Compte de dépôt;ACHAT A;-1,00;Oui;\n02/09/2026;00022222222;Livret bleu;ACHAT B;2,00;Non;\n';

describe('#1096 · une instance vierge', () => {
  it('[niveau 0] 2, 3, 4, 5 : un export de quatre comptes dans deux banques s’importe en une fois', async () => {
    const s = await vierge();
    const lu = await lire(s, linxo(QUATRE));
    expect(Object.values(choixDe(lu))).toEqual(['create', 'create', 'create', 'create']);
    const sans = preparerReleve(s.load(), lu);
    expect(sans).toMatchObject({ ok: false, question: { candidates: [{ value: CC, label: CC }, { value: CCB }, {}, {}] } });
    const { prep, bilan } = await importer(s, linxo(QUATRE), CC);
    expect('parsed' in lu && lu.parsed.errors).toEqual([{ line: 5, message: 'Montant illisible.' }]);
    expect(prep.counts).toMatchObject({ new: 4, unmapped: 0 });
    expect(bilan.createdAccounts!.map((a) => a.name)).toEqual(['Compte courant', 'Livret A', 'Compte joint']);
    const c = comptes(s);
    expect(c).toHaveLength(4);
    expect(c.find((a) => a.kind === 'principal')).toEqual({ id: MAIN_ACCOUNT_ID, kind: 'principal', name: 'Compte courant', bank: 'Banque Alpha' });
    for (const a of c.filter((x) => x.kind !== 'principal')) expect(a).toEqual({ id: expect.stringMatching(/^acc_/), name: a.name, kind: 'courant', bank: expect.stringMatching(/^Banque/) });
    const ou = Object.fromEntries(s.load().operations.map((o) => [o.label, c.find((a) => a.id === o.accountId)!]));
    expect([ou['ACHAT UN']!.bank, ou['ACHAT DEUX']!.bank]).toEqual(['Banque Alpha', 'Banque Bêta']);
  });

  it('[niveau 0] 2, 4 : le CSV de la banque garde le numéro et le nom ; sans ce nom, « Compte » et le numéro', async () => {
    const s = await vierge();
    await importer(s, txt(BANQUE), '');
    expect(comptes(s).slice(1)).toEqual([
      { id: bankAccountId('00011111111'), name: 'Compte de dépôt', kind: 'courant', accountNumber: '00011111111' },
      { id: bankAccountId('00022222222'), name: 'Livret bleu', kind: 'courant', accountNumber: '00022222222' },
    ]);
    expect(comptes(s)[0]).toEqual({ id: MAIN_ACCOUNT_ID, kind: 'principal', name: 'Compte principal' });
    const o = await vierge();
    await importer(o, ofx(['00033333333', 'X'], ['00044444444', 'Y']), '00033333333', {}, 'r.ofx');
    expect(comptes(o).map((a) => [a.id, a.name, a.accountNumber])).toEqual([[MAIN_ACCOUNT_ID, 'Compte 00033333333', '00033333333'], [bankAccountId('00044444444'), 'Compte 00044444444', '00044444444']]);
    expect(['00011 111-111', 'FR76 0000 0000 0000 0000 0000 099'].every(isAccountNumber)).toBe(true);
    expect(['Livret 2024', 'PE24 Livret Jeune', 'Compte 1', '-', ''].some(isAccountNumber)).toBe(false);
  });

  it('[niveau 0] 3 : un seul compte est le principal d’office, et le choix se change ; un nom, un solde saisis restent', async () => {
    const un = linxo(QUATRE.slice(0, 1));
    const s = await vierge();
    s.upsert('accounts', { ...comptes(s)[0]!, name: 'Mon compte', openingBalance: 500, openingDate: '2026-01-01' });
    await importer(s, un);
    expect(comptes(s)).toEqual([{ id: MAIN_ACCOUNT_ID, kind: 'principal', name: 'Mon compte', bank: 'Banque Alpha', openingBalance: 500, openingDate: '2026-01-01' }]);
    const autre = await vierge();
    await importer(autre, un, '');
    expect(comptes(autre)).toHaveLength(2);
    // Le principal a des opérations : rien ne se demande.
    expect(statementAccounts(s.load(), await lire(s, linxo(QUATRE.slice(1, 2)))).question).toBeUndefined();
  });

  it('[niveau 2] 1 : ni une cellule vide, ni une carte, ni un compte créé puis supprimé ne se créent d’office', async () => {
    const s = await vierge();
    const vide = linxo([...QUATRE.slice(0, 1), ['05', 'SANS COMPTE', '-5,00', '', '']]);
    expect(choixDe(await lire(s, vide))).toEqual({ [CC]: 'create', '': '' });
    expect((await importer(s, vide)).prep.unmappedAccounts).toEqual(['(sans compte)']);
    const carte = await lire(s, ofx(['4970XXXX1111', 'Z', true]), 'c.ofx');
    expect(choixDe(carte)).toEqual({ '4970XXXX1111': '' });
    expect(statementAccounts(s.load(), carte).files[0]!.card).toBe(true);

    const b = await vierge();
    await importer(b, linxo(QUATRE), '');
    const joint = comptes(b).find((a) => a.name === 'Compte joint')!;
    b.upsert('accounts', { ...joint, openingBalance: 100, openingDate: '2026-01-01' });
    b.remove('accounts', joint.id);
    const suite = linxo(QUATRE, '10');
    const k = 'Compte joint · Banque Bêta';
    expect(choixDe(await lire(b, suite))[k]).toBe('');
    await importer(b, suite, '', { [k]: 'create' });
    expect(comptes(b).find((a) => a.id === joint.id)).toEqual({ ...joint, openingBalance: 100, openingDate: '2026-01-01' });
  });

  it('[niveau 2] 11 : les colonnes que rien ne lit se nomment, pas les vides', async () => {
    const r = await lireReleve(linxo(QUATRE), 'x.csv');
    const s = await vierge();
    if (!('rows' in r)) throw new Error('texte');
    const { profile } = profilDuReleve(s.load(), r.rows, 'x.csv', 'p');
    expect(unreadColumns(r.rows, profile)).toEqual(['N° de chèque', 'Labels']);
    const b = await lireReleve(txt(BANQUE), 'b.csv');
    if (!('rows' in b)) throw new Error('texte');
    expect(unreadColumns(b.rows, profilDuReleve(s.load(), b.rows, 'b.csv', 'p').profile)).toEqual(['Pointée']);
  });
});

describe('#1096 · les fois suivantes', () => {
  it('[niveau 0] 8 : le mois suivant se rattache seul, même un compte renommé ; le même fichier n’ajoute rien', async () => {
    const cas: Array<[(mois: string) => Uint8Array, string, string]> = [
      [(m) => linxo(QUATRE, m), CC, 'x.csv'],
      [(m) => txt(BANQUE.replaceAll('/09/', `/${m}/`)), '00011111111', 'b.csv'],
      [(m) => txt(new TextDecoder().decode(ofx(['12', 'X'], ['1234', 'W'], ['00011234', 'Y'])).replaceAll('202609', `2026${m}`)), '12', 'r.ofx'],
    ];
    for (const [fichier, main, nom] of cas) {
      const s = await vierge();
      await importer(s, fichier('09'), main, {}, nom);
      const avant = comptes(s);
      s.upsert('accounts', { ...avant[1]!, name: 'Renommé' });
      const encore = await importer(s, fichier('09'), undefined, {}, nom);
      expect(encore.prep.counts).toMatchObject({ new: 0, probable: 0, unmapped: 0 });
      const suite = await importer(s, fichier('10'), undefined, {}, nom);
      expect(suite.prep.accounts, nom).toMatchObject({ created: [] });
      expect(suite.prep.accounts!.question).toBeUndefined();
      expect(suite.prep.counts.unmapped).toBe(0);
      expect(comptes(s).map((a) => a.id).sort()).toEqual(avant.map((a) => a.id).sort());
      const parLibelle = new Map<string, Set<string>>();
      for (const o of s.load().operations) parLibelle.set(o.label, (parLibelle.get(o.label) ?? new Set()).add(o.accountId));
      expect([...parLibelle.values()].every((x) => x.size === 1)).toBe(true);
    }
  });

  it('[niveau 2] 8 : après « Aucun », le mois suivant ne demande rien et laisse le compte principal', async () => {
    const s = await vierge();
    await importer(s, linxo(QUATRE), '');
    const avant = comptes(s);
    const suite = await importer(s, linxo(QUATRE, '10'));
    expect(suite.prep.accounts!.question).toBeUndefined();
    expect(suite.prep.counts).toMatchObject({ new: 4, unmapped: 0 });
    expect(comptes(s)).toEqual(avant);
  });

  it('[niveau 0] 5 : une banque différente n’est pas reconnue ; un profil d’avant vaut tant que le nom ne désigne qu’une banque', async () => {
    const s = await vierge();
    s.upsert('accounts', { id: 'x', name: 'compte courant', kind: 'courant', bank: 'BANQUE ALPHA' });
    expect(choixDe(await lire(s, linxo(QUATRE)))).toMatchObject({ [CC]: 'x', [CCB]: 'create' });
    s.upsert('accounts', { id: 'y', name: 'Autre nom', kind: 'courant' });
    const r = await lireReleve(linxo(QUATRE), 'x.csv');
    if (!('rows' in r)) throw new Error('texte');
    const { profile } = profilDuReleve(s.load(), r.rows, 'x.csv', 'p');
    s.upsert('importProfiles', { ...profile, accountMap: { 'Livret A': 'y', 'Compte courant': 'y' } });
    expect(choixDe(await lire(s, linxo(QUATRE)))).toMatchObject({ 'Livret A · Banque Alpha': 'y', [CC]: 'x', [CCB]: 'create' });
    expect(choixDe(await lire(s, linxo(QUATRE.slice(1, 2))))[CCB]).toBe('y');
    // Un compte sans banque que deux banques réclament n'est à aucune ; un compte sans numéro se reconnaît au nom que le fichier donne au sien.
    const t = await vierge();
    t.upsert('accounts', { id: 'z', name: 'Compte courant', kind: 'courant' });
    t.upsert('accounts', { id: 'l', name: 'Livret Bleu', kind: 'epargne' });
    expect(choixDe(await lire(t, linxo(QUATRE)))).toMatchObject({ [CC]: 'create', [CCB]: 'create' });
    expect(choixDe(await lire(t, linxo(QUATRE.slice(0, 1))))[CC]).toBe('z');
    const b = await lire(t, txt(BANQUE));
    expect(choixDe(b)).toEqual({ '00011111111': 'create', '00022222222': 'l' });
    expect(b.remember['00022222222']).toBe(true);
  });

  it('[niveau 2] 5 : un nom lu avec sa banque ne se mémorise jamais comme numéro', async () => {
    const s = await vierge();
    s.upsert('accounts', { id: 'x', name: 'Autre', kind: 'courant' });
    await importer(s, linxo(QUATRE.slice(0, 1)), undefined, { [CC]: 'x' });
    expect(comptes(s).find((a) => a.id === 'x')!.accountNumber).toBeUndefined();
  });

  it('[niveau 0] 6 : deux appareils qui importent chacun de son côté ont les mêmes comptes et opérations, sans conflit', async () => {
    for (const [f, main, nom] of [[linxo(QUATRE), CC, 'x.csv'], [ofx(['00033333333', 'X'], ['00044444444', 'Y']), '00033333333', 'r.ofx'], [linxo(QUATRE), '', 'x.csv']] as const) {
      const [a, b] = [await relie({ sqlJs, siteId: 'a' }), await relie({ sqlJs, siteId: 'b' })];
      await importer(a, f, main, {}, nom);
      await importer(b, f, main, {}, nom);
      const n = a.load().operations.length;
      const conflits = synchroniser(a, b);
      expect(conflits).toEqual([]);
      for (const s of [a, b]) {
        expect(comptes(s)).toHaveLength(main ? (nom === 'r.ofx' ? 2 : 4) : 5);
        expect(alive(s.load().operations)).toHaveLength(n);
      }
      const tri = (s: LedgerStore) => comptes(s).sort((x, y) => (x.id < y.id ? -1 : 1));
      expect(tri(a)).toEqual(tri(b));
    }
  });

  it('[niveau 2] 9 : sans colonne compte, le seul compte est la cible ; à plusieurs, elle se demande, même sous un profil qui lisait une colonne compte', async () => {
    const simple = txt('Date;Libellé;Montant\n01/09/2026;X;-1,00\n');
    const s = await vierge();
    await importer(s, simple);
    expect(s.load().operations.map((o) => o.accountId)).toEqual([MAIN_ACCOUNT_ID]);
    const t = await vierge();
    await importer(t, linxo(QUATRE), CC);
    expect(preparerReleve(t.load(), await lire(t, simple))).toEqual({ ok: false, message: 'Choisissez le compte cible.' });
  });

  it('[niveau 1] 7 : un import qui échoue ne laisse ni compte, ni profil, ni opération', async () => {
    const s = await vierge();
    const avant = s.rowsNewerThan({});
    const vrai = s.upsert.bind(s);
    s.upsert = ((k: 'operations', v: never) => { if (k === 'operations') throw new Error('panne'); vrai(k, v); }) as never;
    await expect(importer(s, linxo(QUATRE), CC)).rejects.toThrow('panne');
    expect(s.rowsNewerThan({})).toEqual(avant);
  });
});

describe('#1096 · un compte qui revit, un numéro court, un nom', () => {
  const DEUX = txt('Date;Libellé;Montant;Compte\n01/09/2026;UN;-1,00;Courant A\n02/09/2026;DEUX;-2,00;Joint B\n');
  it('[niveau 0] 1, 3 : un compte supprimé revit lui-même, sans opération nouvelle ni en double, et sans devenir le compte principal', async () => {
    const s = await vierge();
    await importer(s, DEUX, '');
    const avant = comptes(s);
    const joint = avant.find((a) => a.name === 'Joint B')!;
    s.remove('accounts', joint.id);
    const rien = await importer(s, DEUX);
    expect(importHasEffect(rien.prep, rien.apercu.operations)).toBe(false);
    const { prep, apercu } = await importer(s, DEUX, undefined, { 'Joint B': 'create' });
    expect(prep.accounts!.question).toBeUndefined();
    expect(importHasEffect(prep, apercu.operations)).toBe(true);
    expect(comptes(s)).toEqual(avant);
    expect(alive(s.load().operations)).toHaveLength(2);
  });

  it('[niveau 0] 2, 4, 6, 8 : des numéros courts de même nom font autant de comptes, les mêmes partout, reconnus ensuite', async () => {
    const releve = (m: string) => txt(['Date;Libellé opération;Montant;Num Compte;Libellé Compte', ...['01', '02', '03'].map((n) => `${n}/${m}/2026;OP ${n};-1,00;${n};Livret A`)].join('\n'));
    const [a, b] = [await vierge('a'), await vierge('b')];
    for (const s of [a, b]) await importer(s, releve('09'), '');
    const crees = comptes(a).filter((c) => c.id !== MAIN_ACCOUNT_ID);
    expect(crees.map((c) => [c.name, c.accountNumber]).sort()).toEqual([['Livret A', '01'], ['Livret A', '02'], ['Livret A', '03']]);
    expect(comptes(b)).toEqual(comptes(a));
    a.remove('importProfiles', 'profil-a');
    expect((await importer(a, releve('10'))).bilan.createdAccounts).toBeUndefined();
    for (const c of crees) expect(a.load().operations.filter((o) => o.accountId === c.id).map((o) => o.label)).toEqual([`OP ${c.accountNumber}`, `OP ${c.accountNumber}`]);
  });

  it('[niveau 2] 4 : un nom ne devient pas un numéro, ni à la création, ni renommé puis lu sous un profil nouveau ; un IBAN à cinq lettres en est un', async () => {
    const s = await vierge();
    await importer(s, DEUX, 'Joint B');
    const cree = comptes(s).find((c) => c.name === 'Courant A')!;
    s.upsert('accounts', { ...cree, name: 'Renommé' });
    s.remove('importProfiles', 'profil-a');
    const lu = await lire(s, DEUX);
    expect([choixDe(lu)['Courant A'], lu.remember['Courant A']]).toEqual([cree.id, false]);
    await importer(s, DEUX);
    expect(comptes(s).map((c) => c.accountNumber)).toEqual([undefined, undefined]);
    expect(['MT84 MALT 0110 0001 2345 MTLC AST0 01S', 'MT85MALT011000012345MTLCAST001S'].map(isAccountNumber)).toEqual([true, false]);
  });
});

describe('#1096 · 12. la ligne de commande', () => {
  async function dossier(nom: string, contenu: Uint8Array, comptes: Account[] = []) {
    const cwd = mkdtempSync(join(tmpdir(), 'codage-1096-'));
    const s = await vierge();
    for (const c of comptes) s.upsert('accounts', c);
    const fichier = join(cwd, 'budget.sqlite');
    writeFileSync(fichier, s.export());
    writeFileSync(join(cwd, nom), contenu);
    return { fichier, jouer: async (...args: string[]) => {
      let texte = '';
      const code = await executer(['importer', fichier, '--releve', nom, ...args], { cwd, sortie: (t) => (texte += t), erreur: (t) => (texte += t) });
      return { code, texte, json: () => JSON.parse(texte) as Record<string, any> };
    } };
  }
  it('[niveau 1] rend la question et n’écrit rien ; répondue, propose puis crée les comptes', async () => {
    const { fichier, jouer } = await dossier('linxo.csv', linxo(QUATRE));
    const avant = readFileSync(fichier);
    const q = await jouer();
    expect(q.code).toBe(1);
    expect(q.texte).toContain('Lequel de ces comptes est votre compte principal ?');
    expect(q.texte).toContain(JSON.stringify(CCB));
    expect(readFileSync(fichier)).toEqual(avant);
    const args = ['--compte-principal', CC, '--comptes', JSON.stringify({ 'Livret A': '', [CCB]: 'create' })];
    const p = await jouer(...args);
    expect(p.code, p.texte).toBe(0);
    expect(p.json()).toMatchObject({
      accounts: [{ value: CC, bank: 'Banque Alpha', accountId: MAIN_ACCOUNT_ID, main: true }, { value: CCB, create: true, accountName: 'Compte courant' }, { value: 'Livret A · Banque Alpha', ignored: true }, { create: true }],
      mainAccount: { value: CC, accountId: MAIN_ACCOUNT_ID, accountName: 'Compte courant' },
      unreadColumns: ['N° de chèque', 'Labels'],
      toImport: 3,
      report: { createdAccounts: [{ name: 'Compte courant' }, { name: 'Compte joint' }] },
    });
    const v = await jouer(...args, '--valider', p.json()['proposal']);
    expect(v.code, v.texte).toBe(0);
    const s = await LedgerStore.create({ sqlJs, bytes: new Uint8Array(readFileSync(fichier)) });
    expect(comptes(s)).toHaveLength(3);
    const deja = await jouer('--compte-principal', CC);
    expect([deja.code, deja.texte]).toEqual([1, expect.stringContaining('ne se pose pas')]);
    const double = await jouer('--comptes', JSON.stringify({ [CCB]: 'create' }));
    expect([double.code, double.texte]).toEqual([1, expect.stringContaining('est déjà là')]);
  });
  it('[niveau 1] une carte s’ignore avec son avertissement, et se crée sur demande ; « aucun » laisse le compte principal', async () => {
    const { jouer } = await dossier('c.ofx', ofx(['00033333333', 'X'], ['4970XXXX1111', 'Z', true]));
    const p = (await jouer()).json();
    expect(p['accounts']).toMatchObject([{ main: true }, { card: true, warning: BANK_CARD_WARNING, ignored: true }]);
    const q = (await jouer('--comptes', JSON.stringify({ '4970XXXX1111': 'create' }), '--compte-principal', '')).json();
    expect(q['accounts']).toMatchObject([{ create: true }, { create: true }]);
    expect(q['mainAccount']).toBeNull();
  });
  it('[niveau 2] 1 : « create » fait revivre un compte supprimé, même sans opération nouvelle ; sinon, rien n’est à importer', async () => {
    const { fichier, jouer } = await dossier('linxo.csv', linxo(QUATRE));
    const s = await vierge();
    await importer(s, linxo(QUATRE), CC);
    const joint = comptes(s).find((a) => a.name === 'Compte joint')!;
    s.remove('accounts', joint.id);
    writeFileSync(fichier, s.export());
    expect(await jouer()).toMatchObject({ code: 1, texte: expect.stringContaining('Rien n’est à importer') });
    const args = ['--comptes', JSON.stringify({ 'Compte joint': 'create' })];
    const p = (await jouer(...args)).json();
    expect(p).toMatchObject({ toImport: 0, report: { inserted: 0, createdAccounts: [{ name: 'Compte joint' }] } });
    expect((await jouer(...args, '--valider', p['proposal'])).code).toBe(0);
    const apres = await LedgerStore.create({ sqlJs, bytes: new Uint8Array(readFileSync(fichier)) });
    expect(comptes(apres).find((a) => a.id === joint.id)).toEqual(joint);
    expect(alive(apres.load().operations)).toHaveLength(4);
  });
});
