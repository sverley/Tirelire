/**
 * Harnais d'audit de #807 : « Tout remettre à zéro » sur des opérations qui se rapprochent en rond. Les numéros
 * renvoient au « Fait quand » ; le point 6 se tranche par les tests existants, non modifiés. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import {
  LEDGER_KEYS, LedgerStore, acceptSamePair, alive, applyPatchToLedger, countedOperations, crossedResumptions, distinctPair, doublesRapprochements,
  emptyEcriture, normalizeLabel, resetOperation, sameOperationPairs, withdrawDistinctPair, writeEcriture, type Ledger, type Operation,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';
import { exempleSansReleve } from './exemple-sans-releve.js';

const sql = await initSqlJs();
const ligne = (id: string, o: Partial<Operation> = {}): Operation => ({
  id, accountId: 'acc-principal', origin: 'imported', date: '2026-10-02', label: 'EPICERIE EXEMPLE ' + id,
  normalizedLabel: normalizeLabel('EPICERIE EXEMPLE'), amount: -5420, state: 'untreated', ...o,
});

const part = (op: string, categoryId = 'cat-alim') => ({ id: 'sub-' + op, operationId: op, categoryId, share: { kind: 'fixed', amount: -5420 } }) as never;

async function base(ops: Operation[]): Promise<LedgerStore> {
  const store = await LedgerStore.create({ sqlJs: sql, siteId: 'a' });
  const ex = exempleSansReleve();
  for (const [k, v] of Object.entries(ex.settings)) store.setSetting(k as never, v as never);
  for (const key of LEDGER_KEYS) if (key !== 'operations' && key !== 'subOperations' && key !== 'shortfallAnswers') for (const row of ex[key] as never[]) store.upsert(key, row);
  for (const o of ops) store.upsert('operations', o);
  return store;
}

const echanger = (a: LedgerStore, b: LedgerStore) => {
  b.receive(a.rowsNewerThan(b.getKnowledge()), { senderKnowledge: a.getKnowledge() });
  a.receive(b.rowsNewerThan(a.getKnowledge()), { senderKnowledge: b.getKnowledge() });
};
const accepter = (s: LedgerStore, x: string, y: string, gardee: string) => {
  const r = acceptSamePair(s.load(), x, y, gardee);
  if (!r.ok) throw new Error(r.message);
  writeEcriture(s, { ...emptyEcriture(), ...r.patch });
};

/** Deux instances acceptent chacune la même paire dans un sens, puis se synchronisent. */
async function croisees(): Promise<LedgerStore[]> {
  const a = await base([ligne('un', { state: 'locked' }), ligne('deux', { state: 'locked' })]);
  a.upsert('subOperations', part('un', 'cat-alim'));
  a.upsert('subOperations', part('deux', 'cat-salaire'));
  const b = await LedgerStore.create({ sqlJs: sql, bytes: a.export(), siteId: 'b' });
  accepter(a, 'un', 'deux', 'un');
  accepter(b, 'un', 'deux', 'deux');
  echanger(a, b);
  return [a, b];
}

const vives = (l: Ledger) => new Map(alive(l.operations).map((o) => [o.id, o]));
const remettre = (s: LedgerStore, id: string) => writeEcriture(s, resetOperation(s.load(), id));

describe('#807', () => {
  it('[niveau 0] 1-2. le geste aboutit sur les deux, sur chaque instance, avec le même résultat', async () => {
    for (const instance of [0, 1]) {
      for (const id of ['un', 'deux']) {
        const s = (await croisees())[instance]!;
        expect(crossedResumptions(s.load().operations)).toHaveLength(1);
        const autre = id === 'un' ? 'deux' : 'un';
        const partDeLAutre = alive(s.load().subOperations).filter((x) => x.operationId === autre);
        remettre(s, id);
        const l = s.load();
        for (const o of vives(l).values()) expect(o.resumedOperationId).toBeUndefined();
        expect(vives(l).get(id)!.state).toBe('untreated');
        for (const o of vives(l).values()) expect(o.transferAccountId ?? o.transferOperationId).toBeUndefined();
        expect(vives(l).get(autre)!.state).toBe('locked');
        expect(partDeLAutre).toHaveLength(1);
        expect(alive(l.subOperations)).toEqual(partDeLAutre);
        expect(countedOperations(l.operations).map((o) => o.id).sort()).toEqual(['deux', 'un']);
        expect(doublesRapprochements(l)).toHaveLength(0);
        expect(alive(l.distinctPairs).map((p) => p.id)).toEqual([distinctPair('un', 'deux').id]);
        expect(sameOperationPairs(l)).toHaveLength(0);
        // Elle se retire comme toute paire dite distincte.
        writeEcriture(s, { ...emptyEcriture(), ...withdrawDistinctPair(l, 'un', 'deux') });
        expect(alive(s.load().distinctPairs)).toHaveLength(0);
      }
    }
  });

  it('[niveau 0] 2. l’autre garde son état et sa ventilation, verrouillée ou non', async () => {
    for (const state of ['locked', 'reconciled'] as const)
      for (const [id, autre] of [['un', 'deux'], ['deux', 'un']] as const) {
        const s = await base([ligne('un', { state, resumedOperationId: 'deux' }), ligne('deux', { state, resumedOperationId: 'un' })]);
        for (const x of ['un', 'deux']) s.upsert('subOperations', part(x));
        const partDeLAutre = alive(s.load().subOperations).filter((x) => x.operationId === autre);
        remettre(s, id);
        const l = s.load();
        expect(vives(l).get(autre)!.state).toBe(state);
        expect(alive(l.subOperations)).toEqual(partDeLAutre);
      }
  });

  it('[niveau 2] 3. un rond de trois : seuls son rapprochement et celui qui la visait disparaissent', async () => {
    const rond: Record<string, string> = { un: 'deux', deux: 'trois', trois: 'un' };
    for (const id of Object.keys(rond)) {
      const s = await base(Object.entries(rond).map(([x, y]) => ligne(x, { resumedOperationId: y })));
      remettre(s, id);
      const ops = vives(s.load());
      const visait = Object.keys(rond).find((x) => rond[x] === id)!;
      const troisieme = rond[id]!;
      expect([ops.get(id)!.state, ops.get(id)!.resumedOperationId]).toEqual(['untreated', undefined]);
      expect(ops.get(visait)!.resumedOperationId).toBeUndefined();
      expect(ops.get(troisieme)!.resumedOperationId).toBe(rond[troisieme]);
    }
  });

  it('[niveau 2] 1, 3. deux à quatre opérations, toutes les façons de se rapprocher, avec et sans occurrence : le geste aboutit partout', async () => {
    const flux = exempleSansReleve().plannedFlows[0]!;
    const ids = ['un', 'deux', 'trois', 'quatre'];
    let gestes = 0;
    for (const n of [2, 3, 4])
      for (let code = 0; code < (n + 1) ** n; code++) {
        const cibles = ids.slice(0, n).map((_, i) => ids[(Math.floor(code / (n + 1) ** i) % (n + 1)) - 1]);
        if (cibles.some((c, i) => c === ids[i] || (c && !ids.slice(0, n).includes(c)))) continue;
        for (const porteur of [-1, ...cibles.map((_, i) => i)]) {
          const ops = cibles.map((c, i) => ligne(ids[i]!, { ...(c ? { resumedOperationId: c } : {}), ...(i === porteur ? { plannedFlowId: flux.id, plannedDate: '2026-10-05' } : {}) }));
          const ledger = { ...exempleSansReleve(), operations: ops, subOperations: [], shortfallAnswers: [] };
          if (!crossedResumptions(ops).length) continue;
          for (const o of ops) {
            const e = resetOperation(ledger, o.id);
            const lue = e.operations.find((x) => x.id === o.id)!;
            expect([lue.state, lue.resumedOperationId, lue.plannedFlowId]).toEqual(['untreated', undefined, undefined]);
            gestes++;
          }
        }
      }
    expect(gestes).toBeGreaterThan(500);
  }, 30_000);

  it('[niveau 0] 4. virements : l’opération remise à zéro perd seule le sien, les autres désignent une vivante du compte', async () => {
    const compte: Record<string, string> = { a1: 'acc-principal', a2: 'acc-principal', b1: 'acc-livret', b2: 'acc-livret' };
    const enFace: Record<string, string> = { a1: 'b', a2: 'b', b1: 'a', b2: 'a' };
    const rapprocheurs = [
      { a1: 'a2', a2: 'a1' },
      { a1: 'a2', a2: 'a1', b1: 'b2', b2: 'b1' },
      { a1: 'a2', a2: 'a1', b2: 'b1' },
    ] as Array<Record<string, string>>;
    let cas = 0;
    for (const liens of rapprocheurs)
      for (const state of ['locked', 'reconciled'] as const)
        for (let m = 0; m < 16; m++) {
          const ops = Object.keys(compte).map((id, i) => {
            const autre = enFace[id]! + ((m >> i) & 1 ? '2' : '1');
            return ligne(id, {
              accountId: compte[id]!, amount: compte[id] === 'acc-principal' ? -5000 : 5000, state,
              transferAccountId: compte[autre]!, transferOperationId: autre,
              ...(liens[id] ? { resumedOperationId: liens[id] } : {}),
            });
          });
          const depart = await base(ops);
          const rondes = new Set(crossedResumptions(depart.load().operations).flatMap((c) => c.operations.map((o) => o.id)));
          for (const id of rondes) {
            const l = depart.load();
            const e = resetOperation(l, id);
            const apres = vives(applyPatchToLedger(l, { operations: e.operations, subOperations: e.subOperations, removedSubOperations: e.removedSubOperations } as never));
            cas++;
            expect(apres.get(id)!.transferAccountId).toBeUndefined();
            expect(apres.get(id)!.transferOperationId).toBeUndefined();
            for (const o of apres.values()) {
              if (o.id === id) continue;
              expect(o.transferAccountId, `${id} ${m} ${o.id}`).toBeDefined();
              expect(apres.get(o.transferOperationId!)?.accountId, `${id} ${m} ${o.id}`).toBe(o.transferAccountId);
              expect(o.state).toBe(state);
            }
          }
        }
    expect(cas).toBeGreaterThan(200);
  });

  it('[niveau 1] 5. I12 : la commande écrit les lignes de la fonction du cœur', async () => {
    const depart = (await croisees())[0]!;
    const compte = crossedResumptions(depart.load().operations)[0]!;
    const id = compte.ignoredId;
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-807-'));
    writeFileSync(join(dossier, 'b.sqlite'), depart.export());
    let erreur = '';
    let rendu = '';
    const lancer = (args: string[]) => executer(['remettre-a-zero', 'b.sqlite', '--operation', id, ...args], { cwd: dossier, sortie: (t) => (rendu += t), erreur: (t) => (erreur += t) });
    const code = await lancer([]);
    expect(code, erreur).toBe(0);
    const { proposal } = JSON.parse(rendu);
    const code2 = await lancer(['--valider', proposal]);
    expect(code2, erreur).toBe(0);
    const lu = (await LedgerStore.create({ sqlJs: sql, bytes: readFileSync(join(dossier, 'b.sqlite')), siteId: 'c' })).load();
    remettre(depart, id);
    const attendu = depart.load();
    expect(alive(lu.operations)).toEqual(alive(attendu.operations));
    expect(alive(lu.subOperations)).toEqual(alive(attendu.subOperations));
    expect(alive(lu.distinctPairs)).toEqual(alive(attendu.distinctPairs));
  });
});
