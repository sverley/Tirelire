/**
 * Harnais d'audit de #578, point 9. La ligne de commande lit la paire qui se propose et celles dites distinctes, et fait chaque
 * geste comme l'écran : la fonction du cœur et la commande écrivent les mêmes lignes. Données inventées (D84).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import {
  LEDGER_KEYS,
  LedgerStore,
  acceptSamePair,
  alive,
  distinctPair,
  exampleLedger,
  normalizeLabel,
  refuseSamePair,
  trancherDoubleRapprochement,
  withdrawDistinctPair,
  writeEcriture,
  type Ledger,
  type Patch,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const P = 'acc-principal';
type Etat = 'proposee' | 'choix' | 'croisees' | 'distinctes';

async function base(etat: Etat): Promise<Uint8Array> {
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
  const ex = exampleLedger();
  for (const [k, v] of Object.entries(ex.settings)) store.setSetting(k as never, v as never);
  for (const key of LEDGER_KEYS) for (const row of ex[key] as never[]) store.upsert(key, row);
  const la = (id: string, date: string, label: string, categoryId: string, resumedOperationId: string) => {
    store.upsert('operations', { id, accountId: P, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount: -5420, state: etat === 'choix' || etat === 'croisees' ? 'locked' : 'untreated', ...(etat === 'croisees' ? { resumedOperationId } : {}) } as never);
    if (etat === 'choix' || etat === 'croisees') store.upsert('subOperations', { id: `${id}-1`, operationId: id, categoryId, share: { kind: 'variable' } as never });
  };
  la('op-a', '2026-10-02', 'Epicerie Exemple', 'cat-alim', 'op-b');
  la('op-b', '2026-10-04', 'CB EPICERIE EXEMPLE', 'cat-sante', 'op-a');
  if (etat === 'distinctes') store.upsert('distinctPairs', distinctPair('op-a', 'op-b'));
  return store.export();
}
const lignes = (l: Ledger) => [l.operations, l.subOperations, l.distinctPairs].map((x) => (alive(x as never[]) as Array<{ id: string }>).map((o) => JSON.stringify(o, Object.keys(o).sort())).sort());

function lanceur(depart: Uint8Array) {
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-578-'));
  writeFileSync(join(dossier, 'b.sqlite'), depart);
  return {
    dossier,
    jouer: async (commande: string, ...args: string[]) => {
      let [sortie, erreur] = ['', ''];
      const code = await executer([commande, 'b.sqlite', ...args], { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
      return { code, erreur, json: code === 0 ? JSON.parse(sortie) : undefined };
    },
    relu: async () => (await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(join(dossier, 'b.sqlite'))), verifier: true })).load(),
  };
}

describe('[niveau 1] #578 · 9. par la ligne de commande', () => {
  it('les lectures rendent la paire, avec les deux classements, et les paires dites distinctes', async () => {
    const { jouer } = lanceur(await base('choix'));
    const paire = { firstId: 'op-a', secondId: 'op-b', choice: true, obvious: false };
    const operation = await jouer('operation', '--operation', 'op-a', '--date', '2026-10-20');
    expect(operation.json.samePair).toMatchObject({ ...paire, operations: [{ id: 'op-a', parts: [{ categoryId: 'cat-alim', amount: -5420 }] }, { id: 'op-b', parts: [{ categoryId: 'cat-sante', amount: -5420 }] }] });
    expect(operation.json.distinctPairs).toEqual([]);
    const alertes = await jouer('alertes', '--date', '2026-10-20', '--genres', 'samePairProposal');
    expect(alertes.json.alerts).toMatchObject([paire]);
    const liste = await jouer('operations', '--date', '2026-10-20');
    expect(liste.json.operations.filter((o: { samePair?: unknown }) => o.samePair).map((o: { operationId: string }) => o.operationId).sort()).toEqual(['op-a', 'op-b']);

    const distinctes = await lanceur(await base('distinctes')).jouer('operation', '--operation', 'op-b', '--date', '2026-10-20');
    expect(distinctes.json).toMatchObject({ samePair: null, distinctPairs: [{ pairId: 'distinctes:op-a:op-b', operation: { date: '2026-10-02', amount: -5420 } }] });
    const croisees = await lanceur(await base('croisees')).jouer('operation', '--operation', 'op-b', '--date', '2026-10-20');
    expect(croisees.json.doubles).toMatchObject([{ crossed: { countedId: 'op-a' } }]);
  });

  it('chaque geste écrit les mêmes lignes que la fonction du cœur', async () => {
    const accepter = (garde?: string) => (l: Ledger): Patch => {
      const r = acceptSamePair(l, 'op-a', 'op-b', garde);
      if (!r.ok) throw new Error(r.message);
      return r.patch;
    };
    const paire = ['--operation', 'op-a', '--autre', 'op-b'];
    const cas: Array<[string, Etat, string[], (l: Ledger) => Patch]> = [
      ['accepter-paire', 'proposee', paire, accepter()],
      ['accepter-paire', 'choix', [...paire, '--garder', 'op-a'], accepter('op-a')],
      ['accepter-paire', 'choix', [...paire, '--garder', 'op-b'], accepter('op-b')],
      ['refuser-paire', 'proposee', paire, (l) => refuseSamePair(l, 'op-a', 'op-b')],
      ['retirer-paire-distincte', 'distinctes', paire, (l) => withdrawDistinctPair(l, 'op-a', 'op-b')],
      ['trancher-double', 'croisees', ['--garder', 'op-b'], (l) => trancherDoubleRapprochement(l, 'op-b')],
    ];
    for (const [commande, etat, args, geste] of cas) {
      const depart = await base(etat);
      const { jouer, relu } = lanceur(depart);
      const propose = await jouer(commande, ...args);
      expect(propose.erreur, commande).toBe('');
      const ecrit = await jouer(commande, ...args, '--valider', propose.json.proposal);
      expect(ecrit.code, ecrit.erreur).toBe(0);
      const ecran = await LedgerStore.create({ sqlJs: SQL, bytes: depart });
      const avant = lignes(ecran.load());
      writeEcriture(ecran, geste(ecran.load()));
      expect(lignes(ecran.load()), commande).not.toEqual(avant);
      expect(lignes(await relu()), commande).toEqual(lignes(ecran.load()));
    }
  });

  it('accepter sans dire quel classement garder, quand il le faut : refusé, code 2, rien d’écrit ; une paire qui ne se propose pas : code 1', async () => {
    const depart = await base('choix');
    const { jouer, relu } = lanceur(depart);
    const r = await jouer('accepter-paire', '--operation', 'op-a', '--autre', 'op-b');
    expect([r.code, r.erreur.includes('--garder')]).toEqual([2, true]);
    expect(lignes(await relu())).toEqual(lignes((await LedgerStore.create({ sqlJs: SQL, bytes: depart })).load()));
    const d = lanceur(await base('distinctes'));
    for (const c of ['accepter-paire', 'refuser-paire']) expect((await d.jouer(c, '--operation', 'op-a', '--autre', 'op-b')).code).toBe(1);
  });
});
