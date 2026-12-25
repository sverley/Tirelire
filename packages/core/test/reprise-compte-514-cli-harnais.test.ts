/**
 * Harnais d'audit de #514 — point 23 (I12) : la reprise d'un compte par la ligne de commande, la proposition du cœur, les mêmes choix, la même
 * écriture. Repris du codeur. Données inventées (D84).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import { LEDGER_KEYS, LedgerStore, countedLines, readConsolidation, writeConsolidation, type ConsolidationChoices, type Ledger } from '../src/index.js';
import { CHARGES, JOUR, livre, retour } from './reprise-compte-514.js';

const SQL = await initSqlJs();
const L = livre({ operations: [retour('divers', '2026-10-18', 3000, 'DIVERS')] });

async function magasin(l: Ledger): Promise<LedgerStore> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
  for (const k of LEDGER_KEYS) for (const r of l[k] as never[]) store.upsert(k, r);
  return store;
}
async function poser(l = L): Promise<string> {
  const store = await magasin(l);
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-514-'));
  writeFileSync(join(dossier, 'budget.sqlite'), store.export());
  store.close();
  return dossier;
}
async function jouer(cwd: string, ...args: string[]) {
  let sortie = '';
  let erreur = '';
  const code = await executer([args[0]!, 'budget.sqlite', '--date', JOUR, ...args.slice(1)], { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
  return { code, sortie, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
}
/** Ce que le fichier dit, sans les identifiants neufs. */
const etat = (l: Ledger) => ({
  parts: l.operations.flatMap((o) => countedLines(o, l.subOperations.filter((s) => !s.deletedAt)).map((x) => `${o.id} ${o.state} ${x.tirelireId} ${x.amount}`)).sort(),
  tirelires: l.tirelires.map((e) => [e.id, e.placement]),
  flux: l.plannedFlows.map((f) => [f.id, f.activeTo, f.deletedAt]),
  reponses: (l.adjustmentAnswers ?? []).map((a) => [a.kind, a.response, a.magnitude]),
});
/** Le fichier relu par le cœur : ses lignes dans l'ordre où la commande les lit (#879). */
async function charger(cwd: string): Promise<Ledger> {
  const s = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(join(cwd, 'budget.sqlite'))) });
  const lu = s.load();
  s.close();
  return lu;
}
const relire = async (cwd: string) => etat(await charger(cwd));
/** La même valeur, chaque liste rangée par son contenu : elle ne garde que ce qui n'est pas de l'ordre. */
const sansOrdre = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map((x) => JSON.stringify(sansOrdre(x))).sort();
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, sansOrdre(x)]));
  return v;
};
/** Ce que le panneau montre, sans ce qu'il écrirait. */
const panneau = (l: Ledger, choix: ConsolidationChoices) => {
  const { write: _w, ...montre } = readConsolidation(l, CHARGES, JOUR, choix)!;
  return JSON.parse(JSON.stringify(montre)) as object;
};

describe('[niveau 1] #514 · 23. la ligne de commande', () => {
  it.each<[string, string[], ConsolidationChoices]>([
    ['sans choix', [], {}],
    ['une tirelire décochée, un retour choisi', ['--tirelires', 'assurance', '--tirelires-des-retours', '{"divers":"assurance"}'], { tirelires: { eau: false }, returns: { divers: { tirelireId: 'assurance' } } }],
    ['aucune tirelire, un seul retour', ['--tirelires', 'aucune', '--retours', 'retour'], { tirelires: { eau: false, assurance: false }, returns: { divers: { checked: false } } }],
    ['aucun retour', ['--retours', 'aucun'], { returns: { retour: { checked: false }, divers: { checked: false } } }],
  ])('%s : montre ce que montre le panneau, n’écrit rien sans --valider, puis écrit la même chose', async (_, args, choix) => {
    const d = await poser();
    const lu = await charger(d);
    const attendue = readConsolidation(lu, CHARGES, JOUR, choix)!;
    // Écrire puis relire ne change que l'ordre des lignes (#879) : ni ligne perdue, ni montant changé.
    expect(sansOrdre(panneau(lu, choix))).toEqual(sansOrdre(panneau(L, choix)));
    const avant = readFileSync(join(d, 'budget.sqlite'));
    const p = await jouer(d, 'reprendre-compte', '--compte', 'Charges', ...args);
    expect(p.code, p.erreur).toBe(0);
    expect(p.json()).toMatchObject(panneau(lu, choix));
    expect(readFileSync(join(d, 'budget.sqlite')).equals(avant)).toBe(true);
    const v = await jouer(d, 'reprendre-compte', '--compte', 'Charges', ...args, '--valider', p.json()['proposal']);
    expect(v.code, v.erreur).toBe(0);
    const parLeCoeur = await magasin(L);
    writeConsolidation(parLeCoeur, attendue);
    expect(await relire(d)).toEqual(etat(parLeCoeur.load()));
  });

  it('« comptes » dit quels comptes l’offrent, comme l’écran', async () => {
    const lus = (await jouer(await poser(), 'comptes')).json()['accounts'] as Array<Record<string, any>>;
    expect(lus.filter((a) => a['resumable']).map((a) => a['name'])).toEqual(['Charges', 'Livret']);
  });

  it.each([
    [['--compte', 'Compte courant'], 'n’a rien à reprendre'],
    [['--compte', 'Charges', '--tirelires', 'epargne'], '« epargne » n’est pas une tirelire'],
    [['--compte', 'Charges', '--retours', 'facture'], '« facture » n’est pas un retour'],
    [['--compte', 'Charges', '--tirelires-des-retours', '{"retour":"epargne"}'], 'n’est pas une des tirelires'],
    [['--compte', 'Charges', '--tirelires', 'aucune', '--retours', 'aucun'], 'Rien n’est coché'],
  ])('refuse %j', async (args, message) => {
    const r = await jouer(await poser(), 'reprendre-compte', ...args);
    expect(r.code).not.toBe(0);
    expect(r.erreur).toContain(message);
  });
});
