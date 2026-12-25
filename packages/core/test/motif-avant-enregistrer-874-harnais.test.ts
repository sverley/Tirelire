/**
 * Harnais d'audit de #874 (avec `apps/web/test/motif-avant-enregistrer-874-ecran-harnais.test.ts`) :
 * avant d'enregistrer un ordre, voir ce que son motif prendrait aussi. Le cœur et la ligne de commande.
 * Composé des tests du codeur, complétés. Les numéros sont ceux du « Fait quand » ; données inventées (D84).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  alive,
  euros,
  flowPanelDefaults,
  flowFromOperations,
  normalizeLabel,
  orderPatternReading,
  readFlowPanel,
  runPipeline,
  type Ledger,
  type LedgerStore,
  type Operation,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';
import { AS_OF, LIVRET, PRINCIPAL, baseVide, ecrire, ecrireLeBudget, relire } from './parcours.js';

type Doc = Record<string, any>;
const MOTIF_1 = 'VIR PERM POUR: MME LEA MARTIN MOTIF: EPARGNE';
const MOTIF_2 = 'VIR EMIS POUR: MME LEA MARTIN MOTIF: EPARGNE ETE';

const op = (id: string, date: string, label: string, montant: number, plus: Partial<Operation> = {}): Operation => ({
  id,
  accountId: PRINCIPAL,
  date,
  amount: euros(montant),
  label,
  normalizedLabel: normalizeLabel(label),
  origin: 'imported',
  state: 'untreated',
  ...plus,
});

async function foyer(budget: boolean, ...autres: Operation[]): Promise<LedgerStore> {
  const store = await baseVide('874');
  ecrireLeBudget(store);
  if (!budget) for (const id of ['bes-courses', 'bes-taxe', 'bes-vacances']) store.remove('needs', id);
  store.upsert('operations', op('a', '2026-09-02', MOTIF_1, -100, { transferAccountId: LIVRET, state: 'locked' }));
  for (const o of autres) store.upsert('operations', o);
  return store;
}

async function cli(store: LedgerStore) {
  const dossier = mkdtempSync(join(tmpdir(), 'motif-874-'));
  writeFileSync(join(dossier, 'f.sqlite'), store.export());
  const jouer = async (...plus: string[]) => {
    let sortie = '';
    let erreur = '';
    const code = await executer(['faire-flux', 'f.sqlite', '--date', AS_OF, '--operations', 'a', ...plus], { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
    return { code, erreur, json: () => JSON.parse(sortie) as Doc };
  };
  const relu = async (): Promise<Ledger> => {
    const s = await (await import('../src/index.js')).LedgerStore.create({ sqlJs: await initSqlJs(), bytes: new Uint8Array(readFileSync(join(dossier, 'f.sqlite'))), verifier: true });
    const l = s.load();
    s.close();
    return l;
  };
  return { dossier, jouer, relu };
}

for (const budget of [true, false]) {
  describe(`[niveau 2] #874 · 3, 4, 6, 8 — ligne de commande, ${budget ? 'avec' : 'sans'} budget`, () => {
    it('[niveau 1] (I12) l’exemple du besoin : les 400 € se montrent, puis plus rien avec EPARGNE$, qui les laisse', async () => {
      const d = await cli(await foyer(budget, op('b', '2026-08-30', MOTIF_2, -400)));
      const avant = readFileSync(join(d.dossier, 'f.sqlite'));
      const p = await d.jouer();
      // (I10, point 9) Sans « --valider », rien ne s'écrit, motif corrigé ou non.
      expect((await d.jouer('--motif', 'EPARGNE$')).code).toBe(0);
      expect(readFileSync(join(d.dossier, 'f.sqlite')).equals(avant)).toBe(true);
      expect(p.code, p.erreur).toBe(0);
      expect(p.json()['order']).toBe(budget);
      expect(p.json()['patternMissesDesignated']).toBe(false);
      expect(p.json()['alsoRecognized']).toMatchObject([{ operationId: 'b', label: MOTIF_2, amount: -40000, becomesTransfer: true }]);
      expect(p.json()['alsoRecognized'][0].says).toContain('deviendrait un virement vers « Livret A »');

      const q = await d.jouer('--motif', 'EPARGNE$');
      expect(q.code, q.erreur).toBe(0);
      expect(q.json()['alsoRecognized']).toEqual([]);
      expect(q.json()['flow']['labelPattern']).toBe('EPARGNE$');
      expect((await d.jouer('--motif', 'EPARGNE$', '--valider', q.json()['proposal'])).code).toBe(0);

      const l = await d.relu();
      expect(alive(l.plannedFlows).find((f) => f.kind === 'transfer')?.labelPattern).toBe('EPARGNE$');
      const suivant = [...l.operations, op('c', '2026-10-02', MOTIF_1, -100)];
      let apres: Ledger = { ...l, operations: suivant };
      runPipeline(apres, '2026-10-02', '2026-10-03', (patch) => {
        const par = new Map(apres.operations.map((o) => [o.id, o]));
        for (const o of patch.operations) par.set(o.id, o);
        apres = { ...apres, operations: [...par.values()], subOperations: [...apres.subOperations, ...patch.subOperations] };
        return apres;
      });
      const lue = (id: string) => apres.operations.find((o) => o.id === id)!;
      expect(lue('b').transferAccountId).toBeUndefined();
      expect(lue('c')).toMatchObject({ transferAccountId: LIVRET, plannedFlowId: expect.any(String) });
    });

    it('un motif vide ou invalide est refusé, sans rien écrire ; un motif qui lâche son virement le dit', async () => {
      const d = await cli(await foyer(budget));
      for (const [motif, dit] of [['   ', 'Indiquez le motif de libellé'], ['EPARGNE(', 'invalide']] as const) {
        const r = await d.jouer('--motif', motif);
        expect(r.code).toBe(1);
        expect(r.erreur).toContain(dit);
      }
      const r = await d.jouer('--motif', 'AUTRE CHOSE');
      expect(r.code, r.erreur).toBe(0);
      expect(r.json()['patternMissesDesignated']).toBe(true);
      expect(r.json()['alsoRecognized']).toEqual([]);
    });
  });
}

describe('[niveau 2] #874 · 1 et 2 — ce qui se montre, et ce qui lui arriverait', () => {
  it('dit ce que l’import ferait, et pourquoi le reste ne bouge pas ; les écartés ne se montrent pas', async () => {
    const libelle = 'VIR EMIS MOTIF: EPARGNE LIBRE';
    const store = await foyer(
      true,
      op('libre', '2026-08-01', libelle, -400),
      op('verrou', '2026-08-02', libelle, -401, { state: 'locked' }),
      op('ailleurs', '2026-08-03', libelle, -402, { transferAccountId: 'autre', state: 'locked' }),
      op('rapproche', '2026-08-04', libelle, -403, { plannedFlowId: 'flux-loyer', plannedDate: '2026-08-05', state: 'reconciled' }),
      op('deja', '2026-08-05', libelle, -404, { transferAccountId: LIVRET, state: 'locked' }),
      op('credit', '2026-08-06', libelle, 405),
      op('saisie', '2026-08-07', libelle, -406, { origin: 'manual' }),
      op('dispute', '2026-08-08', 'VIR EMIS MOTIF: EPARGNE DISPUTE', -407),
    );
    store.upsert('accounts', { id: 'autre', name: 'Autre', kind: 'epargne', openingBalance: 0, openingDate: '2026-08-01' });
    store.upsert('plannedFlows', { id: 'o-autre', name: 'Vers autre', kind: 'transfer', amount: -euros(10), accountId: PRINCIPAL, counterpartAccountId: 'autre', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-09-01' }, dateWindowDays: 5, labelPattern: 'EPARGNE DISPUTE' });
    const l = store.load();
    const flux = { ...flowFromOperations(l, ['a'], AS_OF, 'x')!.flow, labelPattern: 'MOTIF: EPARGNE' };
    const lu = orderPatternReading(l, flux, ['a']);
    expect(Object.fromEntries(lu.others.map((o) => [o.operation.id, o.becomesTransfer ? 'virement' : o.kept]))).toEqual({
      libre: 'virement',
      verrou: 'locked',
      ailleurs: 'otherTransfer',
      rapproche: 'resumes',
      dispute: 'otherOrder',
    });

    // Ce que l'import fait vraiment, l'ordre enregistré.
    store.upsert('plannedFlows', { ...flux, id: 'nouvel-ordre' } as never);
    runPipeline(store.load(), '2026-12-01', '2026-12-02', (patch) => {
      ecrire(store, patch);
      return store.load();
    });
    const apres = await relire(store, '874-b');
    const vers = new Set(apres.operations.filter((o) => o.transferAccountId === LIVRET).map((o) => o.id));
    for (const o of lu.others) expect(vers.has(o.operation.id), o.operation.id).toBe(o.becomesTransfer);
  });

  it('4 — le motif saisi s’applique à l’ordre d’un virement ; non touché, c’est le proposé', async () => {
    const l = (await foyer(true)).load();
    const base = flowFromOperations(l, ['a'], AS_OF, 'apercu-flux')!;
    const noms = { tirelires: l.tirelires, categories: l.categories, retirees: [] };
    const lire = (labelPattern: string) => readFlowPanel(l, ['a'], AS_OF, noms, { order: true, fields: { ...flowPanelDefaults(base.flow), labelPattern } });
    expect(lire(base.flow.labelPattern!)).toEqual({ ok: true, flow: base.flow });
    expect(lire('EPARGNE$')).toMatchObject({ ok: true, flow: { labelPattern: 'EPARGNE$' } });
    expect(lire('')).toMatchObject({ ok: false });
  });

  it('une opération de deux relevés compte pour une ; les occurrences passées, cochées ou non, ne se répètent pas ; la reconnaissance souple compte (D11, D24)', async () => {
    const libelle = 'VIR EMIS MOTIF: EPARGNE LIBRE';
    const store = await foyer(
      true,
      op('double', '2026-08-01', libelle, -400),
      op('double-bis', '2026-08-01', libelle, -400, { resumedOperationId: 'double' }),
      op('passee', '2026-08-02', MOTIF_1, -100),
      op('souple', '2026-07-01', 'VIR EMIS EPARGN', -9),
    );
    const l = store.load();
    const flux = { ...flowFromOperations(l, ['a'], AS_OF, 'x')!.flow, labelPattern: 'EPARGNE' };
    const avant = JSON.stringify(l);
    const lu = orderPatternReading(l, flux, ['a'], []);
    // (I10) La lecture ne touche à rien.
    expect(JSON.stringify(l)).toBe(avant);
    expect(lu.others.map((o) => o.operation.id)).toEqual(['double-bis', 'souple']);
    expect(lu.others.every((o) => o.becomesTransfer)).toBe(true);
    expect(orderPatternReading(l, flux, ['a'], ['a', 'passee']).others).toEqual(lu.others);
  });
});

describe('[niveau 2] #874 · 2 — un autre ordre, enregistré depuis le dernier import, l’emporte', () => {
  it('faire-flux nomme ce compte, et ne dit pas que l’opération resterait comme elle est', async () => {
    const store = await foyer(true, op('b', '2026-08-30', MOTIF_2, -400));
    store.upsert('accounts', { id: 'autre', name: 'Autre', kind: 'epargne', openingBalance: 0, openingDate: '2026-08-01' });
    store.upsert('plannedFlows', { id: 'o-autre', name: 'Vers autre', kind: 'transfer', amount: -euros(10), accountId: PRINCIPAL, counterpartAccountId: 'autre', periodicity: { interval: 1, unit: 'month', anchorDate: '2026-09-01' }, dateWindowDays: 5, labelPattern: 'EPARGNE ETE' });
    const r = await (await cli(store)).jouer();
    expect(r.code, r.erreur).toBe(0);
    expect(r.json()['alsoRecognized']).toMatchObject([{ operationId: 'b', becomesTransfer: false, otherAccountId: 'autre' }]);
    const dit: string = r.json()['alsoRecognized'][0].says;
    expect(dit).toContain('deviendrait un virement vers « Autre »');
    expect(dit).not.toContain('resterait comme elle est');
  });
});
