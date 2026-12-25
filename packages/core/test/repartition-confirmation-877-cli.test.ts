/** Tests du codeur de #877, point 17 : les quatre commandes et leurs deux réponses. Données inventées (D84). */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import { LEDGER_KEYS, LedgerStore, countedLines, type Ledger } from '../src/index.js';
import { CHARGES, JOUR, complement, divers, livre, recu, retour } from './repartition-confirmation-877.js';

const SQL = await initSqlJs();
async function poser(l: Ledger): Promise<string> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
  for (const k of LEDGER_KEYS) for (const r of l[k] as never[]) store.upsert(k, r);
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-877-'));
  writeFileSync(join(dossier, 'budget.sqlite'), store.export());
  store.close();
  return dossier;
}
async function jouer(cwd: string, ...args: string[]) {
  let sortie = '';
  let erreur = '';
  const code = await executer([args[0]!, ...(args[0] === 'aide' ? [] : ['budget.sqlite', '--date', JOUR]), ...args.slice(1)], { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
  return { code, sortie, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
}
async function valider(cwd: string, ...args: string[]) {
  const p = await jouer(cwd, ...args);
  expect(p.code, p.erreur).toBe(0);
  const v = await jouer(cwd, ...args, '--valider', p.json()['proposal']);
  expect(v.code, v.erreur).toBe(0);
  const s = await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(join(cwd, 'budget.sqlite'))) });
  const l = s.load();
  s.close();
  return l;
}
const portees = (l: Ledger, id: string) => Object.fromEntries(countedLines(l.operations.find((o) => o.id === id)!, l.subOperations).filter((x) => x.tirelireId).map((x) => [x.tirelireId!, x.amount]));

const confirmer = ['confirmer-virement', '--operation', 'retour', '--compte', CHARGES];
const gestes: Array<[string, Ledger, string[], string, Record<string, number>]> = [
  ['confirmer-virement', livre(), confirmer, 'retour', { eau: 18000 }],
  ['designer-virement', livre([complement]), ['designer-virement', '--operation', 'complement', '--compte', CHARGES], 'complement', { eau: -9000, assurance: -6000 }],
  ['apparier', livre([complement, recu]), ['apparier', '--debit', 'complement', '--credit', 'recu'], 'complement', { eau: -9000, assurance: -6000 }],
  ['confirmer-virements', livre([retour, divers]), ['confirmer-virements', '--operations', 'retour,divers', '--compte', CHARGES], 'retour', { eau: 18000 }],
];

describe('[niveau 4] #877 · 17. la ligne de commande', () => {
  it.each(gestes)('%s : sans réponse, code 2 et rien d’écrit ; répartir ; laisser non affecté', async (_nom, l, args, id, attendu) => {
    const d = await poser(l);
    const avant = readFileSync(join(d, 'budget.sqlite'));
    const muette = await jouer(d, ...args);
    expect([muette.code, muette.sortie]).toEqual([2, '']);
    expect(muette.erreur).toMatch(/--repartir .*--laisser-non-affecte .*Rien n’a été écrit/s);
    expect((await jouer(d, ...args, '--repartir', '--laisser-non-affecte')).code).toBe(2);
    expect((await jouer(d, ...args, '--repartir')).json()).toMatchObject({ written: false });
    expect(readFileSync(join(d, 'budget.sqlite')).equals(avant)).toBe(true);
    const laisse = await valider(await poser(l), ...args, '--laisser-non-affecte');
    expect([laisse.operations.find((o) => o.id === id)!.state, portees(laisse, id)]).toEqual(['locked', {}]);
    const w = await valider(d, ...args, '--repartir');
    expect([w.operations.find((o) => o.id === id)!.state, portees(w, id)]).toEqual(['locked', attendu]);
  });

  it('répartir rend toute la répartition ; corrigée, elle s’écrit ; refusée, rien', async () => {
    const d = await poser(livre());
    expect((await jouer(d, ...confirmer, '--repartir')).json()).toMatchObject({ split: { accountName: 'Charges', takenBack: { uncovered: 0 } }, parts: [{ tirelireId: 'eau', amount: 18000 }, { tirelireId: 'assurance', amount: 0 }], unallocated: 0, declined: [] });
    expect((await jouer(d, ...confirmer, '--repartir', '--parts', '[{"tirelireId":"eau","amount":19000}]')).code).toBe(1);
    expect((await jouer(d, ...confirmer, '--parts', '[]', '--laisser-non-affecte')).code).toBe(2);
    expect(portees(await valider(d, ...confirmer, '--parts', '[{"tirelireId":"eau","amount":10000}]'), 'retour')).toEqual({ eau: 10000 });
  });

  it('plusieurs : chaque ligne porte sa répartition, lue une fois la précédente validée', async () => {
    const lignes = (await jouer(await poser(livre([retour, divers])), ...gestes[3]![2], '--repartir')).json()['lines'] as Array<Record<string, any>>;
    expect(Object.fromEntries(lignes.map((x) => [x['operationId'], x['split'].parts.map((p: { amount: number }) => p.amount)]))).toEqual({ retour: [18000, 0], divers: [0, 5000] });
  });

  it('16. sans répartition, comme avant ; la demander se refuse', async () => {
    const l = livre([retour], { tirelires: false });
    for (const args of [confirmer, ['confirmer-virements', '--operations', 'retour', '--compte', CHARGES]]) {
      expect(await jouer(await poser(l), ...args, '--repartir')).toMatchObject({ code: 1, erreur: expect.stringContaining('Aucune répartition ne se propose') });
      expect((await valider(await poser(l), ...args)).operations.find((o) => o.id === 'retour')).toMatchObject({ state: 'locked', transferAccountId: CHARGES });
    }
    const r = (await jouer(await poser(l), ...confirmer)).json();
    expect(Object.keys(r)).not.toContain('split');
  });

  it('l’aide le dit', async () => {
    for (const [nom] of gestes) expect((await jouer('.', 'aide', nom)).sortie).toMatch(/--repartir[\s\S]*--laisser-non-affecte/);
  });
});
