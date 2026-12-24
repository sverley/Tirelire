/**
 * Harnais d'audit de #577, point 9 : la ligne de commande dit et fait comme l'écran : la case « même opération », les nombres,
 * les mêmes lignes écrites. Relevés inventés (D84). Tests du codeur, retenus.
 */
import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { LEDGER_KEYS, LedgerStore, alive, ecrireImport, ecritureImport, exampleLedger, lireReleve, normalizeLabel, preparerReleve, profilDuReleve, relireReleve, type Ledger } from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const P = 'acc-principal';
const RELEVE = 'Date;Libellé;Montant;Date valeur\n03/10/2026;CB EPICERIE EXEMPLE 0210;-54,20;05/10/2026\n04/10/2026;PRESSING EXEMPLE;-12,00;04/10/2026\n04/10/2026;AUTRE CHOSE;-7,00;04/10/2026\n';

async function base(): Promise<Uint8Array> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
  const ex = exampleLedger();
  for (const [k, v] of Object.entries(ex.settings)) store.setSetting(k as never, v as never);
  for (const key of LEDGER_KEYS) for (const row of ex[key] as never[]) store.upsert(key, row);
  const la = (id: string, date: string, label: string, amount: number) => store.upsert('operations', { id, accountId: P, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state: 'locked' });
  la('la-epicerie', '2026-10-02', 'Epicerie Exemple', -5420);
  store.upsert('subOperations', { id: 'la-1', operationId: 'la-epicerie', categoryId: 'cat-alim', share: { kind: 'variable' } as never });
  la('la-autre', '2026-10-04', 'Tout different', -700);
  return store.export();
}
const lignes = (l: Ledger) => [l.operations, l.subOperations].map((x) => (alive(x as never[]) as Array<{ id: string }>).map((o) => JSON.stringify(o, Object.keys(o).sort())).sort());

describe('[niveau 1] #577 · 9. par la ligne de commande', () => {
  it('la proposition dit chaque ligne et sa case ; --doublons la change ; les lignes écrites sont celles de l’écran', async () => {
    const depart = await base();
    for (const demande of [undefined, { 2: false, 4: true }] as Array<Record<number, boolean> | undefined>) {
      const dossier = mkdtempSync(join(tmpdir(), 'tirelire-577-'));
      writeFileSync(join(dossier, 'b.sqlite'), depart);
      writeFileSync(join(dossier, 'r.csv'), RELEVE);
      const jouer = async (...plus: string[]) => {
        let [sortie, erreur] = ['', ''];
        const code = await executer(['importer', 'b.sqlite', '--releve', 'r.csv', '--compte-cible', P, ...(demande ? ['--doublons', JSON.stringify(demande)] : []), ...plus], { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
        expect(code, erreur).toBe(0);
        return JSON.parse(sortie);
      };
      const d = await jouer();
      expect(d.preview).toMatchObject({ new: 1, exact: 0, probable: 2, same: 1 });
      expect(d.preview.probables).toMatchObject([
        { line: 2, resembles: { operationId: 'la-epicerie' }, same: !demande },
        { line: 4, resembles: { operationId: 'la-autre' }, same: !!demande },
      ]);
      expect(d.toImport).toBe(3);
      expect(d.report).toMatchObject({ inserted: 3, resumed: 1 });
      await jouer('--valider', d.proposal);

      const ecran = await LedgerStore.create({ sqlJs: SQL, bytes: depart });
      const ledger = ecran.load();
      const releve = await lireReleve(new TextEncoder().encode(RELEVE), 'r.csv');
      if (releve.format === 'ofx') throw new Error('OFX');
      const r = relireReleve(ledger, releve.rows, profilDuReleve(ledger, releve.rows, 'r.csv', 'profil').profile);
      const profile = { ...r.profile, accountId: P };
      const p = preparerReleve(ledger, { parsed: r.parsed, profile });
      if (!p.ok) throw new Error(p.message);
      ecrireImport(ecran, ecritureImport(ledger, { prep: p.prep, decisions: { ...p.decisions, ...demande }, profile, comptes: profile.accountMap, remember: r.remember }));
      const session = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(join(dossier, 'b.sqlite'))), verifier: true });
      expect(lignes(session.load())).toEqual(lignes(ecran.load()));
      expect(alive(session.load().operations).find((o) => o.label === 'CB EPICERIE EXEMPLE 0210')).toMatchObject({ postingDate: '2026-10-05', ...(demande ? {} : { resumedOperationId: 'la-epicerie', state: 'locked' }) });
    }
  });
});
