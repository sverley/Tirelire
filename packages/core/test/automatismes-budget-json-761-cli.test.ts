/** Les automatismes du budget JSON par la ligne de commande (#761, point 9, I12), sur un fichier inventé (D84). */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { expect, it } from 'vitest';
import { LedgerStore, MAIN_ACCOUNT_ID, automationsByRank, brouillonDUnBudget, resumeDeLAssistant } from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const DATE = '2026-11-15';

it('[niveau 4] #761 · 9 — budget rend les règles ; appliquer-budget rend la différence, les conflits et l’aperçu de l’assistant, puis écrit la même chose', async () => {
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-761-'));
  const fichier = join(dossier, 'invente.sqlite');
  const s = await LedgerStore.create({ sqlJs: SQL });
  s.upsert('categories', { id: 'c1', name: 'Jeux', nature: 'expense' });
  s.upsert('automations', { id: 'r1', selection: { labelPattern: 'PREMIER' }, action: {}, rank: 'q' });
  s.upsert('automations', { id: 'r2', name: 'Second', selection: { labelPattern: 'LUDO' }, action: { categoryId: 'c1' }, rank: 'h' });
  s.upsert('operations', { id: 'o1', accountId: MAIN_ACCOUNT_ID, date: '2026-11-02', label: 'LUDO INVENTE', normalizedLabel: 'LUDO INVENTE', amount: -900, state: 'untreated', origin: 'imported' });
  writeFileSync(fichier, s.export());
  const jouer = async (...args: string[]) => {
    let sortie = '';
    let erreur = '';
    const code = await executer(args, { cwd: dossier, sortie: (x) => (sortie += x), erreur: (x) => (erreur += x) });
    expect(code, erreur).toBe(0);
    return JSON.parse(sortie);
  };
  const lu = await jouer('budget', fichier, '--date', DATE);
  expect(lu.budget.automations.map((a: { id: string }) => a.id)).toEqual(['r1', 'r2']);
  expect((await jouer('budget', fichier, '--section', 'categories')).budget).not.toHaveProperty('automations');

  const { format, version, automations } = lu.budget;
  const json = { format, version, automations: [{ ...automations[1], action: { categoryId: 'c1', state: 'lock' } }, automations[0]] };
  writeFileSync(join(dossier, 'budget.json'), JSON.stringify(json));
  const essai = await jouer('appliquer-budget', fichier, '--budget', join(dossier, 'budget.json'), '--date', DATE);
  const r = brouillonDUnBudget(s.load(), json);
  const vu = resumeDeLAssistant(s.load(), r.ok ? r.brouillon : (undefined as never), DATE);
  expect(essai.summary.difference.parts[0].modified.flatMap((m: { columns: unknown[] }) => m.columns)).toEqual(
    expect.arrayContaining([{ column: 'place', before: expect.any(Number), after: expect.any(Number) }]),
  );
  expect(JSON.stringify(essai.summary)).not.toContain('"rank"');
  expect(essai.summary.reclassifiedOperations).toHaveLength(vu.operations.length);
  expect(essai.summary.reclassifiedOperations).toMatchObject([{ operationId: 'o1', before: { state: 'untreated', parts: [] }, after: { state: 'locked', parts: [{ categoryId: 'c1', categoryName: 'Jeux' }] } }]);
  // Depuis cette lecture, le projet et le fichier ont déplacé la même règle : un conflit, dit par les places.
  writeFileSync(join(dossier, 'lecture.json'), JSON.stringify({ format, version, automations: [automations[1], automations[0]] }));
  writeFileSync(join(dossier, 'autre.json'), JSON.stringify({ format, version, automations }));
  const conflit = await jouer('appliquer-budget', fichier, '--budget', join(dossier, 'autre.json'), '--lecture', join(dossier, 'lecture.json'), '--date', DATE);
  expect(conflit.summary.difference.conflicts).toMatchObject([{ table: 'automations', differences: { columns: [{ column: 'place' }] } }]);

  const ecrit = await jouer('appliquer-budget', fichier, '--budget', join(dossier, 'budget.json'), '--date', DATE, '--valider', essai.proposal);
  expect(ecrit.summary).toEqual(essai.summary);
  const l = (await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(fichier)), verifier: true })).load();
  expect(automationsByRank(l).map((a) => a.id)).toEqual(['r2', 'r1']);
  expect(l.operations[0]!.state).toBe('locked');
  expect(l.subOperations.map((x) => x.categoryId)).toEqual(['c1']);
});
