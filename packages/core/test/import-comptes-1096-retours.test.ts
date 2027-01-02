// Tests du codeur de #1096, tour 2 : les retours 1, 2, 4 et 5 de l'audit, au cœur et par la ligne de commande. Fichiers inventés (D84).
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import {
  alive, ecrireImport, ecritureImport, isAccountNumber, LedgerStore, lireReleve, MAIN_ACCOUNT_ID, preparerReleve, profilDuReleve, relireReleve,
} from '../src/index.js';

const sqlJs = await initSqlJs();
const vierge = (siteId = 'a') => LedgerStore.create({ sqlJs, siteId });
const comptes = (s: LedgerStore) => alive(s.load().accounts);
const txt = (t: string) => new TextEncoder().encode(t);

async function lire(s: LedgerStore, contenu: string, choix: Record<string, string> = {}) {
  const r = await lireReleve(txt(contenu), 'r.csv');
  if (r.format === 'ofx') throw new Error('un texte délimité est attendu');
  const lu = relireReleve(s.load(), r.rows, profilDuReleve(s.load(), r.rows, 'r.csv', 'profil').profile, {}, r.valeurs, r.lignes);
  return { ...lu, profile: { ...lu.profile, accountMap: { ...lu.profile.accountMap, ...choix } } };
}
async function importer(s: LedgerStore, contenu: string, main?: string) {
  const lu = await lire(s, contenu);
  const p = preparerReleve(s.load(), { parsed: lu.parsed, profile: lu.profile, main });
  if (!p.ok) throw new Error(p.message);
  return ecrireImport(s, ecritureImport(s.load(), { prep: p.prep, decisions: p.decisions, profile: lu.profile, comptes: lu.profile.accountMap, remember: lu.remember }));
}

describe('#1096 · les retours de l’audit', () => {
  it('[niveau 4] 1 : par la commande, « create » fait revivre un compte supprimé, même sans opération nouvelle', async () => {
    const releve = 'Date;Libellé;Montant;Compte\n01/09/2026;UN;-1,00;Courant A\n02/09/2026;DEUX;-2,00;Joint B\n';
    const s = await vierge();
    await importer(s, releve, 'Courant A');
    const joint = comptes(s).find((a) => a.name === 'Joint B')!;
    s.upsert('accounts', { ...joint, openingBalance: 100, openingDate: '2026-01-01' });
    s.remove('accounts', joint.id);
    const cwd = mkdtempSync(join(tmpdir(), 'codage-1096-'));
    const fichier = join(cwd, 'budget.sqlite');
    writeFileSync(fichier, s.export());
    writeFileSync(join(cwd, 'r.csv'), txt(releve));
    const jouer = async (...args: string[]) => {
      let texte = '';
      const code = await executer(['importer', fichier, '--releve', 'r.csv', ...args], { cwd, sortie: (t) => (texte += t), erreur: (t) => (texte += t) });
      return { code, texte };
    };
    const rien = await jouer();
    expect([rien.code, rien.texte]).toEqual([1, expect.stringContaining('Rien n’est à importer')]);
    const args = ['--comptes', JSON.stringify({ 'Joint B': 'create' })];
    const p = await jouer(...args);
    expect(p.code, p.texte).toBe(0);
    expect(JSON.parse(p.texte)).toMatchObject({ toImport: 0, preview: { exact: 2 }, report: { inserted: 0, createdAccounts: [{ name: 'Joint B' }] } });
    const v = await jouer(...args, '--valider', JSON.parse(p.texte).proposal);
    expect(v.code, v.texte).toBe(0);
    const apres = await LedgerStore.create({ sqlJs, bytes: new Uint8Array(readFileSync(fichier)) });
    expect(comptes(apres).find((a) => a.id === joint.id)).toEqual({ ...joint, openingBalance: 100, openingDate: '2026-01-01' });
    expect(alive(apres.load().operations)).toHaveLength(2);
  });

  it('[niveau 4] 1, 3 : un compte supprimé revit lui-même, sans devenir le compte principal resté vide après « Aucun »', async () => {
    const releve = 'Date;Libellé;Montant;Compte\n01/09/2026;UN;-1,00;Courant A\n02/09/2026;DEUX;-2,00;Joint B\n';
    const s = await vierge();
    await importer(s, releve, '');
    const avant = comptes(s);
    const joint = avant.find((a) => a.name === 'Joint B')!;
    s.remove('accounts', joint.id);
    const lu = await lire(s, releve, { 'Joint B': 'create' });
    const p = preparerReleve(s.load(), { parsed: lu.parsed, profile: lu.profile });
    expect(p).toMatchObject({ ok: true, prep: { counts: { exact: 2, new: 0 }, accounts: { created: [{ id: joint.id }] } } });
    expect(p.ok && p.prep.accounts!.question).toBeUndefined();
    if (p.ok) ecrireImport(s, ecritureImport(s.load(), { prep: p.prep, decisions: p.decisions, profile: lu.profile, comptes: lu.profile.accountMap, remember: lu.remember }));
    expect(comptes(s)).toEqual(avant);
  });

  it('[niveau 4] 2, 4, 6, 8 : des numéros courts de même nom font autant de comptes, les mêmes partout, reconnus le mois suivant', async () => {
    const releve = (m: string) => `Date;Libellé opération;Montant;Num Compte;Libellé Compte\n01/${m}/2026;UN;-1,00;01;Livret A\n02/${m}/2026;DEUX;-2,00;02;Livret A\n03/${m}/2026;TROIS;-3,00;03;Livret A\n`;
    const [a, b] = [await vierge('a'), await vierge('b')];
    for (const s of [a, b]) await importer(s, releve('09'), '');
    expect(comptes(a).filter((c) => c.id !== MAIN_ACCOUNT_ID).map((c) => [c.name, c.accountNumber]).sort()).toEqual([['Livret A', '01'], ['Livret A', '02'], ['Livret A', '03']]);
    expect(comptes(b).map((c) => c.id)).toEqual(comptes(a).map((c) => c.id));
    expect(new Set(a.load().operations.map((o) => o.accountId)).size).toBe(3);
    // Sous un profil nouveau, chacun se reconnaît à son numéro.
    a.remove('importProfiles', 'profil');
    const suite = await importer(a, releve('10'));
    expect(suite.createdAccounts).toBeUndefined();
    expect(comptes(a).filter((c) => c.id !== MAIN_ACCOUNT_ID).map((c) => a.load().operations.filter((o) => o.accountId === c.id).length)).toEqual([2, 2, 2]);
  });

  it('[niveau 4] 4 : un nom ne se mémorise pas d’office sur le compte qu’il a créé, renommé, lu sous un profil nouveau', async () => {
    const s = await vierge();
    const releve = (m: string) => `Date;Libellé;Montant;Compte\n01/${m}/2026;UN;-1,00;Courant A\n`;
    await importer(s, releve('09'), '');
    const cree = comptes(s).find((c) => c.id !== MAIN_ACCOUNT_ID)!;
    s.upsert('accounts', { ...cree, name: 'Mon courant' });
    s.remove('importProfiles', 'profil');
    const lu = await lire(s, releve('10'));
    expect([lu.profile.accountMap, lu.remember]).toEqual([{ 'Courant A': cree.id }, { 'Courant A': false }]);
    await importer(s, releve('10'));
    expect(comptes(s).find((c) => c.id === cree.id)).toEqual({ ...cree, name: 'Mon courant' });
  });

  it('[niveau 4] 4 : un IBAN qui aligne cinq lettres est un numéro, par sa clé de contrôle ; un nom de même forme n’en est pas un', () => {
    expect(['MT84MALT011000012345MTLCAST001S', 'MT84 MALT 0110 0001 2345 MTLC AST0 01S'].map(isAccountNumber)).toEqual([true, true]);
    expect(['PE24 Livret Jeune', 'MT85MALT011000012345MTLCAST001S'].map(isAccountNumber)).toEqual([false, false]);
  });
});
