/**
 * Harnais d'audit de #1014, au cœur, hors registre : le fichier des automatismes, rendu par le cœur et par la ligne de commande, puis repris
 * (points 1, 2 et 5) — tests du codeur, repris et complétés par l'auditeur. Sur l'exemple (D108).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  BUDGET_JSON_FORMAT, BUDGET_JSON_VERSION, LEDGER_KEYS, LedgerStore, alive, automationsBudget, automationsByRank, automationsFileName, ecrireBudgetJson, exampleLedger, importerBudgetJson,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const JOUR = '2026-09-06';

/** L'exemple dans un fichier, ses automatismes portant à eux tous chaque champ d'une action, et des dates de validité. */
async function depot(): Promise<LedgerStore> {
  const l = exampleLedger();
  const [a, b, c] = automationsByRank(l);
  const tirelireId = alive(l.tirelires)[0]!.id;
  const categoryId = alive(l.categories)[0]!.id;
  Object.assign(a!, { validFrom: '2026-01-01', validTo: '2026-12-31', action: { ...a!.action, oneOff: true, state: 'lock' } });
  Object.assign(b!, { name: 'Partagé', action: { allocation: [{ categoryId, tirelireId, share: { kind: 'fixed', amount: -500 } }, { categoryId, share: { kind: 'percent', pct: 25 } }, { share: { kind: 'variable' } }] } });
  Object.assign(c!, { action: { ...c!.action, tirelireId } });
  const s = await LedgerStore.create({ sqlJs: SQL, siteId: 'essai-1014' });
  for (const k of LEDGER_KEYS) for (const r of l[k]) s.upsert(k, r as never);
  for (const k of ['periodStartDay', 'principalCushion', 'transferThreshold', 'orderRounding'] as const) s.setSetting(k, l.settings[k]);
  return s;
}
function machine() {
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-1014-'));
  return {
    chemin: (nom: string) => join(dossier, nom),
    jouer: async (...args: string[]) => {
      let sortie = '';
      let erreur = '';
      const code = await executer(args, { cwd: dossier, sortie: (x) => (sortie += x), erreur: (x) => (erreur += x) });
      expect(code, erreur).toBe(0);
      return JSON.parse(sortie);
    },
  };
}

describe('[niveau 2] #1014 · le fichier des automatismes', () => {
  it('1 · format, version et automations, celle du budget entier, l’action entière ; rien n’est écrit', async () => {
    const s = await depot();
    const l = s.load();
    const avant = JSON.stringify(l);
    const b = automationsBudget(l) as { automations: Array<Record<string, any>> };
    expect(Object.keys(b)).toEqual(['format', 'version', 'automations']);
    expect(b).toMatchObject({ format: BUDGET_JSON_FORMAT, version: BUDGET_JSON_VERSION });
    expect(JSON.stringify(b.automations)).toBe(JSON.stringify(ecrireBudgetJson(l)['automations']));
    expect(b.automations.map((a) => [a['id'], a['name'], a['selection'], a['action'], a['valid_from'], a['valid_to']])).toEqual(
      automationsByRank(l).map((a) => [a.id, a.name, a.selection, a.action, a.validFrom, a.validTo]),
    );
    expect(b.automations.length).toBeGreaterThan(2);
    expect(JSON.stringify(l)).toBe(avant);
    expect(automationsFileName(JOUR)).toBe('tirelire-automatismes-2026-09-06.json');
  });

  it('2 · repris d’où il sort, la différence est vide ; repris à la main modifié, seul le motif change', async () => {
    const l = (await depot()).load();
    const texte = JSON.stringify(automationsBudget(l), null, 2);
    const r = importerBudgetJson(texte, l);
    expect(r.ok && r.difference).toMatchObject({ reglages: [], tables: { automations: { ajouts: [], modifications: [], retraits: [] } } });
    expect(r.ok && Object.keys(r.difference.tables)).toEqual(['automations']);
    const motif = automationsByRank(l).find((a) => a.selection.labelPattern)!.selection.labelPattern!;
    const main = importerBudgetJson(texte.replace(JSON.stringify(motif), '"MOTIF INVENTE"'), l);
    expect(main.ok && Object.keys(main.difference.tables)).toEqual(['automations']);
    expect(JSON.stringify(main.ok && main.difference.tables.automations)).toContain('MOTIF INVENTE');
  });

  it('2, 5 · la commande rend le fichier ; repris sur une copie modifiée, les mêmes automatismes aux mêmes rangs, et rien d’autre du budget', async () => {
    const { chemin, jouer } = machine();
    const s = await depot();
    writeFileSync(chemin('jeu.sqlite'), s.export());
    const octets = readFileSync(chemin('jeu.sqlite'));
    const rendu = await jouer('exporter-automatismes', 'jeu.sqlite', '--date', JOUR);
    expect(readFileSync(chemin('jeu.sqlite')).equals(octets)).toBe(true);
    expect(rendu.fileName).toBe(`tirelire-automatismes-${JOUR}.json`);
    const budget = await jouer('budget', 'jeu.sqlite', '--date', JOUR);
    expect(JSON.stringify(rendu.budget)).toBe(JSON.stringify({ format: budget.budget.format, version: budget.budget.version, automations: budget.budget.automations }));
    writeFileSync(chemin('auto.json'), JSON.stringify(rendu.budget, null, 2) + '\n');
    const meme = await jouer('appliquer-budget', 'jeu.sqlite', '--budget', chemin('auto.json'), '--date', JOUR);
    expect(meme.summary.difference.parts).toEqual([]);

    const regles = async (f: string) => (await jouer('automatismes', f, '--date', JOUR)).automations.map((a: any) => [a.automationId, a.rank, a.name, a.selection, a.action, a.validFrom, a.validTo]);
    const voulues = await regles('jeu.sqlite');
    // Une copie où un automatisme est modifié, un autre supprimé, un ajouté, un déplacé.
    const [a, b, c, ...reste] = automationsByRank(s.load());
    s.upsert('automations', { ...a!, selection: { labelPattern: 'AUTRE INVENTE' }, rank: '0' });
    s.remove('automations', b!.id);
    s.upsert('automations', { ...(reste.at(-1) ?? c!), id: 'ajoute', name: 'Ajouté', rank: 'zz' });
    writeFileSync(chemin('copie.sqlite'), s.export());
    expect(await regles('copie.sqlite')).not.toEqual(voulues);
    const sans = async () => {
      const { automations, ...autres } = (await jouer('budget', 'copie.sqlite', '--date', JOUR)).budget;
      return autres;
    };
    const autres = await sans();
    const essai = await jouer('appliquer-budget', 'copie.sqlite', '--budget', chemin('auto.json'), '--date', JOUR);
    expect(essai.summary.reclassifiedOperations.length).toBeGreaterThan(0);
    expect(await regles('copie.sqlite')).not.toEqual(voulues);
    await jouer('appliquer-budget', 'copie.sqlite', '--budget', chemin('auto.json'), '--date', JOUR, '--valider', essai.proposal);
    expect(await regles('copie.sqlite')).toEqual(voulues);
    expect(await sans()).toEqual(autres);
  });
});
