/**
 * Tests du codeur de #483 : la ligne de commande (#526) lit et fait voyager le solde initial d'une
 * tirelire par compte (points 1, 2, 6 et 7), sur le fichier de la version nouvelle. Données inventées
 * (D84) : le cas du « Fait quand », point 2.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { FORMAT_VERSION, LedgerStore, makeBundleFile, type OpeningPart } from '../src/index.js';
import { executer } from '../bin/commandes.js';
import { relie, relierLeFichier } from './jeu-d-essai.js';

const SQL = await initSqlJs();
const P = 'acc-principal';
const L = 'acc-livret';

async function jouer(args: string[], cwd: string) {
  let sortie = '';
  let erreur = '';
  const code = await executer(args, { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
  return { code, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
}

/** L'application, avec le cas du point 2 : la tirelire et son solde initial, 400 € sur le livret et 50 € sur le compte principal. */
async function application(openingBalances: OpeningPart[]) {
  const app = await relie({ sqlJs: SQL });
  app.upsert('accounts', { id: P, name: 'Compte principal', kind: 'principal', openingBalance: 1_000_000, openingDate: '2025-12-31' });
  app.upsert('accounts', { id: L, name: 'Livret', kind: 'epargne', openingBalance: 100_000, openingDate: '2025-12-31' });
  app.upsert('tirelires', {
    id: 't',
    name: 'Réserve',
    placement: [
      { accountId: L, share: { kind: 'fixed', amount: 30_000 } },
      { accountId: P, share: { kind: 'variable' } },
    ],
    openingBalances,
    openingDate: '2026-01-01',
  });
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-483-'));
  const fichier = join(dossier, 'budget.sqlite');
  writeFileSync(fichier, app.export());
  return { app, dossier, fichier };
}

const soldes = async (fichier: string, dossier: string) => {
  const r = await jouer(['soldes', fichier, '--date', '2026-01-15'], dossier);
  expect(r.code, r.erreur).toBe(0);
  const d = r.json();
  return {
    tirelire: d['tirelires'][0],
    nonAffecte: Object.fromEntries(d['accounts'].map((a: any) => [a.accountId, a.unallocated])),
  };
};

describe('[niveau 4] #483 · la ligne de commande et le solde initial par compte', () => {
  it('« soldes » lit le cas du point 2 : 450 €, une composante par compte, avec son nom, et le non affecté de chaque compte', async () => {
    const { dossier, fichier } = await application([
      { accountId: L, amount: 40_000 },
      { accountId: P, amount: 5_000 },
    ]);
    const s = await soldes(fichier, dossier);
    expect(s.tirelire.balance).toBe(45_000);
    expect(s.tirelire.position).toEqual(
      expect.arrayContaining([
        { accountId: L, accountName: 'Livret', amount: 40_000 },
        { accountId: P, accountName: 'Compte principal', amount: 5_000 },
      ]),
    );
    expect(s.tirelire.position).toHaveLength(2);
    expect(s.nonAffecte).toEqual({ [L]: 60_000, [P]: 995_000 });
  });

  it('un fichier de la version précédente est refusé, code 1, sans rien écrire', async () => {
    const { dossier, fichier } = await application([]);
    const db = new SQL.Database(new Uint8Array(readFileSync(fichier)));
    db.run(`UPDATE meta SET value = ? WHERE key = 'format_version'`, [String(FORMAT_VERSION - 1)]);
    const ancien = db.export();
    db.close();
    writeFileSync(fichier, ancien);
    expect((await jouer(['soldes', fichier, '--date', '2026-01-15'], dossier)).code).toBe(1);
    expect((await jouer(['appareil', fichier, '--nom', 'Session'], dossier)).code).toBe(1);
    expect(new Uint8Array(readFileSync(fichier))).toEqual(ancien);
  });

  it('« recevoir-paquet » fait voyager le solde initial avec la ligne de la tirelire (D58), et « soldes » le relit', async () => {
    const { app, dossier, fichier } = await application([{ accountId: P, amount: 45_000 }]);
    const avant = await soldes(fichier, dossier);
    expect(avant.tirelire.position).toEqual([{ accountId: P, accountName: 'Compte principal', amount: 45_000 }]);
    expect(avant.nonAffecte[L]).toBe(100_000);

    const t = app.load().tirelires[0]!;
    app.upsert('tirelires', { ...t, openingBalances: [{ accountId: L, amount: 40_000 }, { accountId: P, amount: 5_000 }] });
    const paquet = join(dossier, 'app.json');
    await relierLeFichier(fichier, [app]);
    writeFileSync(paquet, (await makeBundleFile(app, undefined, 'Téléphone')).text);
    const args = ['recevoir-paquet', fichier, '--paquet', paquet];
    const p = await jouer(args, dossier);
    expect(p.code, p.erreur).toBe(0);
    const changement = p.json()['changes'].find((c: any) => c.table === 'tirelires');
    expect(changement.columns.map((c: any) => c.column)).toContain('opening_balances');
    const e = await jouer([...args, '--valider', p.json()['proposal']], dossier);
    expect(e.code, e.erreur).toBe(0);

    const apres = await soldes(fichier, dossier);
    expect(apres.tirelire.balance).toBe(45_000);
    expect(apres.tirelire.position).toHaveLength(2);
    expect(apres.nonAffecte).toEqual({ [L]: 60_000, [P]: 995_000 });
    app.close();
  });
});
