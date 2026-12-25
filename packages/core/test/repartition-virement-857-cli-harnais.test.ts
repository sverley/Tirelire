/** Harnais d'audit de #857, point 14 : la répartition d'un virement, le doute et son geste, par la ligne de commande (I12). Données inventées (D84). */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import { LEDGER_KEYS, LedgerStore, type Ledger, type Operation, type SubOperation } from '../src/index.js';
import { livre, op } from './virement-cumule-817.js';

const SQL = await initSqlJs();
const part = (operationId: string, tirelireId: string, amount: number, plus: Partial<SubOperation> = {}): SubOperation => ({ id: `${operationId}-${tirelireId}`, operationId, tirelireId, share: { kind: 'fixed', amount }, ...plus });

async function poser(subs: SubOperation[], plus: Partial<Operation> = {}): Promise<string> {
  const l: Ledger = {
    ...livre([], []),
    operations: [
      op('debit', '2026-10-03', -50000, 'acc-principal', 'VIR EXEMPLE', { state: 'locked', transferAccountId: 'livret', transferOperationId: 'credit', ...plus }),
      op('credit', '2026-10-05', 50000, 'livret', 'VIREMENT RECU EXEMPLE', { state: 'locked', transferAccountId: 'acc-principal', transferOperationId: 'debit', ...plus }),
    ],
    subOperations: subs,
  };
  const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'fabrique' });
  for (const k of LEDGER_KEYS) for (const r of l[k] as never[]) store.upsert(k, r);
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-857-'));
  writeFileSync(join(dossier, 'budget.sqlite'), store.export());
  store.close();
  return dossier;
}
async function jouer(cwd: string, nom: string, ...args: string[]) {
  let sortie = '';
  let erreur = '';
  const code = await executer([nom, 'budget.sqlite', ...args], { cwd, sortie: (t) => (sortie += t + '\n'), erreur: (t) => (erreur += t + '\n') });
  return { code, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
}
async function valider(cwd: string, nom: string, ...args: string[]) {
  const p = await jouer(cwd, nom, ...args);
  expect(p.code, p.erreur).toBe(0);
  const v = await jouer(cwd, nom, ...args, '--valider', p.json()['proposal']);
  expect(v.code, v.erreur).toBe(0);
  return v.json();
}
const lire = async (cwd: string, id: string) => (await jouer(cwd, 'operation', '--date', '2026-10-31', '--operation', id)).json();
const montants = (r: any) => r.parts.map((p: any) => [p.tirelireId, p.amount]);

describe('[niveau 1] #857 · 14. la ligne de commande', () => {
  it('lit la répartition depuis chaque ligne, et la corrige depuis l’une ou l’autre', async () => {
    const d = await poser([part('debit', 'epargne', -40000), part('debit', 'vacances', -10000)]);
    const credit = await lire(d, 'credit');
    expect(montants(credit['transferRepartition'])).toEqual([['epargne', 40000], ['vacances', 10000]]);
    expect(credit['levels'][0].parts.map((p: any) => [p.subOperationId, p.tirelireId, p.amount])).toEqual([[null, 'epargne', 40000], [null, 'vacances', 10000]]);
    const v = await valider(d, 'ventiler', '--date', '2026-10-31', '--operation', 'credit', '--parts', '[{"kind":"fixed","amount":30000,"tirelireId":"epargne"},{"kind":"variable","tirelireId":"vacances"}]');
    expect(montants(v['result']?.repartition ?? v['repartition'])).toEqual([['epargne', 30000], ['vacances', 20000]]);
    expect(montants((await lire(d, 'debit'))['transferRepartition'])).toEqual([['epargne', -30000], ['vacances', -20000]]);
  });

  it('montre le doute et le lève ; sans doute, refuse et n’écrit rien', async () => {
    const d = await poser([part('debit', 'epargne', -50000), part('credit', 'vacances', 50000)]);
    expect((await lire(d, 'credit'))['transferRepartitionDoubt']).toMatchObject({ keptId: 'debit' });
    const liste = (await jouer(d, 'operations', '--date', '2026-10-31')).json()['operations'] as Array<Record<string, any>>;
    expect(liste.map((o) => !!o['transferRepartitionDoubt'])).toEqual([true, true]);
    await valider(d, 'garder-repartition', '--operation', 'credit');
    const apres = await lire(d, 'debit');
    expect(apres['transferRepartitionDoubt']).toBeNull();
    expect(montants(apres['transferRepartition'])).toEqual([['vacances', -50000]]);
    const avant = readFileSync(join(d, 'budget.sqlite'));
    const r = await jouer(d, 'garder-repartition', '--operation', 'credit');
    expect([r.code, r.erreur]).toEqual([1, expect.stringContaining('Rien n’a été écrit.')]);
    expect(readFileSync(join(d, 'budget.sqlite')).equals(avant)).toBe(true);
  });

  it('[niveau 0] 11. refuse de changer, depuis l’autre ligne, une ventilation d’une version plus récente ; rien n’est écrit', async () => {
    const d = await poser([part('debit', 'epargne', -50000, { fromNewer: { person_id: 'p1' } }), part('credit', 'vacances', 50000)]);
    const avant = readFileSync(join(d, 'budget.sqlite'));
    const refus = [
      await jouer(d, 'garder-repartition', '--operation', 'credit'),
      await jouer(d, 'ventiler', '--date', '2026-10-31', '--operation', 'credit', '--parts', '[{"kind":"variable","tirelireId":"epargne"}]'),
    ];
    for (const r of refus) expect([r.code, r.erreur]).toEqual([1, expect.stringMatching(/version plus récente/)]);
    expect(readFileSync(join(d, 'budget.sqlite')).equals(avant)).toBe(true);
  });

  it('7 et 11. la Saisie : « saisies » lit la répartition de l’autre ligne, « saisir » la garde, la corrige, ou refuse', async () => {
    const MANUEL = { origin: 'manual' as const };
    const d = await poser([part('debit', 'epargne', -40000), part('debit', 'vacances', -10000)], MANUEL);
    const lue = async () => ((await jouer(d, 'saisies', '--date', '2026-10-31')).json()['entries'] as Array<Record<string, any>>).find((e) => (e['id'] ?? e['operationId']) === 'credit')!['part'];
    expect(await lue()).toEqual({ subOperationId: null, repartition: expect.stringMatching(/Épargne.*400.*Vacances.*100/) });
    await valider(d, 'saisir', '--date', '2026-10-31', '--saisie', 'credit', '--libelle', 'Autre libellé');
    expect(montants((await lire(d, 'credit'))['transferRepartition'])).toEqual([['epargne', 40000], ['vacances', 10000]]);
    await valider(d, 'saisir', '--date', '2026-10-31', '--saisie', 'credit', '--tirelire', 'vacances');
    expect(montants((await lire(d, 'debit'))['transferRepartition'])).toEqual([['vacances', -50000]]);
    expect(await lue()).toMatchObject({ tirelireId: 'vacances' });

    const p = await poser([part('debit', 'epargne', -50000, { fromNewer: { person_id: 'p1' } })], MANUEL);
    const avant = readFileSync(join(p, 'budget.sqlite'));
    const r = await jouer(p, 'saisir', '--date', '2026-10-31', '--saisie', 'credit', '--tirelire', 'vacances');
    expect([r.code, r.erreur]).toEqual([1, expect.stringMatching(/version plus récente.*Rien n’a été écrit/)]);
    expect(readFileSync(join(p, 'budget.sqlite')).equals(avant)).toBe(true);
  });
});
