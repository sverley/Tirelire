/**
 * Harnais d'audit de #578, suite de `paire-synchronisee-578-harnais.test.ts`, composé des tests du codeur :
 * la même opération importée de deux sources des deux côtés d'un virement interne — quatre lignes pour un
 * virement —, points 4 à 6, et la recherche des paires bornée par la date, point 2. Données inventées (D84).
 *
 * Niveaux (D83) : 0, accepter ne perd pas un virement que l'utilisateur a verrouillé ; 1, le virement compte une
 * fois après la synchronisation (I2, I8) ; 2, défaire l'appariement, et ce qui se propose.
 */
import { describe, expect, it } from 'vitest';
import {
  accountBalance,
  acceptSamePair,
  alive,
  applyPatchToLedger,
  budgetPeriodContaining,
  computePlan,
  exampleLedger,
  indexLedger,
  normalizeLabel,
  readDurationTotals,
  reviewCategories,
  sameOperationPairs,
  tirelireBalance,
  undoResumption,
  unpairTransfer,
  type Id,
  type Ledger,
  type Operation,
} from '../src/index.js';

const [P, V, JOUR] = ['acc-principal', 'acc-livret', '2026-10-20'];
const IDS = ['x-d', 'x-c', 'y-d', 'y-c'] as const;
const D: [Id, Id] = ['x-d', 'y-d'];
const C: [Id, Id] = ['x-c', 'y-c'];

function quatre(verrous: number, o: { parts?: boolean; yAvant?: boolean } = {}): Ledger {
  const l = exampleLedger();
  const m = (id: (typeof IDS)[number], accountId: Id, date: string, label: string, amount: number, transferAccountId: Id, transferOperationId: Id) => {
    const state = verrous & (1 << IDS.indexOf(id)) ? 'locked' : 'reconciled';
    l.operations.push({ id, accountId, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount, state, transferAccountId, transferOperationId } as Operation);
    if (o.parts) l.subOperations.push({ id: `part-${id}`, operationId: id, tirelireId: 'env-alim', share: { kind: 'variable' } } as never);
  };
  const y = o.yAvant ? '2026-10-04' : '2026-10-06';
  m('x-d', P, '2026-10-05', 'VIR VERS LIVRET EXEMPLE', -7700, V, 'x-c');
  m('x-c', V, '2026-10-05', 'VIR DEPUIS COMPTE EXEMPLE', 7700, P, 'x-d');
  m('y-d', P, y, 'VIR VERS LIVRET EXEMPLE SEPA', -7700, V, 'y-c');
  m('y-c', V, y, 'VIR DEPUIS COMPTE EXEMPLE SEPA', 7700, P, 'y-d');
  return l;
}
/** Une seule source : ce que les calculs doivent lire. */
const deux = (o: { parts?: boolean; yAvant?: boolean }): Ledger => {
  const l = quatre(0, o);
  return { ...l, operations: l.operations.filter((x) => !x.id.startsWith('y-')), subOperations: l.subOperations.filter((s) => !s.operationId.startsWith('y-')) };
};
const calculs = (l: Ledger) => {
  const p = budgetPeriodContaining(JOUR, l.settings.periodStartDay);
  const idx = indexLedger(l);
  const plan = computePlan(l, JOUR);
  return JSON.stringify([l.accounts.map((a) => accountBalance(a, l, JOUR)), l.tirelires.map((t) => tirelireBalance(t, idx, JOUR)), plan, reviewCategories(l, [p], JOUR), readDurationTotals(l, [p], JOUR)], (_k, v: unknown) => (v instanceof Map ? [...v] : v));
};
const accepter = (l: Ledger, [a, b]: [Id, Id]): Ledger => {
  const r = acceptSamePair(l, a, b);
  if (!r.ok) throw new Error(r.message);
  return applyPatchToLedger(l, r.patch);
};
const op = (l: Ledger, id: Id) => alive(l.operations).find((o) => o.id === id)!;

describe('[niveau 0] #578 · 4 et 5. une paire de chaque côté d’un virement interne', () => {
  for (const parts of [false, true])
    for (const yAvant of [false, true])
      it(`chaque combinaison classée ou verrouillée, les deux ordres d’accord${parts ? ', ventilées' : ''}${yAvant ? ', la seconde source datée avant' : ''}`, () => {
        const attendu = calculs(deux({ parts }));
        for (let v = 0; v < 16; v++)
          for (const ordre of [[D, C], [C, D]]) {
            const cas = `verrous ${v}, ${ordre[0] === D ? 'débit' : 'crédit'} d’abord`;
            let l = quatre(v, { parts, yAvant });
            const depart = l;
            expect(sameOperationPairs(l).map((p) => [p.choice, p.retained]), cas).toEqual([[false, true], [false, true]]);
            expect(calculs(l), `${cas}, en attendant`).toBe(attendu);
            for (const [i, paire] of ordre.entries()) {
              l = accepter(l, paire!);
              expect(calculs(l), `${cas}, accord ${i + 1}`).toBe(attendu);
              for (const id of IDS) expect(op(l, id).transferAccountId, `${cas}, ${id}`).toBe(op(depart, id).transferAccountId);
            }
            expect(sameOperationPairs(l), cas).toEqual([]);
            // Une copie n'a perdu ni son état ni ses parts.
            for (const id of IDS) if (op(depart, id).state === 'locked') expect(op(l, id).state, `${cas}, ${id}`).toBe('locked');
            // Défaire les deux rend les deux virements, chacun avec son autre côté.
            for (const id of IDS) if (op(l, id).resumedOperationId) l = applyPatchToLedger(l, undoResumption(l, id));
            for (const id of IDS) expect(op(l, id), `${cas}, ${id} défaite`).toMatchObject({ transferAccountId: op(depart, id).transferAccountId, transferOperationId: op(depart, id).transferOperationId });
          }
      });

  it('un virement d’un côté, un autre classement verrouillé de l’autre : le côté verrouillé garde son virement', () => {
    const l = quatre(0b0110);
    const y = op(l, 'y-d');
    delete y.transferAccountId;
    delete y.transferOperationId;
    delete op(l, 'y-c').transferOperationId;
    const apres = accepter(l, D);
    expect(op(apres, 'x-d').transferAccountId).toBeUndefined();
    expect(op(apres, 'x-c')).toMatchObject({ state: 'locked', transferAccountId: P });
  });
});

describe('[niveau 1] #578 · 6. une paire différente acceptée sur chaque instance', () => {
  it('chaque instance accepte une paire différente : après la synchronisation, les calculs tiennent', () => {
    for (let v = 0; v < 16; v++) {
      const l = quatre(v, { parts: true });
      const [a, b] = [accepter(l, D), accepter(l, C)];
      const change = new Map(b.operations.filter((o) => JSON.stringify(o) !== JSON.stringify(op(l, o.id))).map((o) => [o.id, o]));
      expect(calculs({ ...a, operations: a.operations.map((o) => change.get(o.id) ?? o) })).toBe(calculs(deux({ parts: true })));
    }
  });
});

describe('[niveau 2] #578 · 5. défaire l’appariement', () => {
  it('défaire l’appariement après les deux accords libère les deux côtés qui comptent', () => {
    for (const id of ['x-d', 'y-c']) {
      const l = accepter(accepter(quatre(0b0010), D), C);
      const comptent = IDS.filter((x) => op(l, x).resumedOperationId);
      expect(comptent).toEqual(['x-d', 'y-c']);
      const apres = applyPatchToLedger(l, unpairTransfer(l, id));
      for (const x of comptent) expect(op(apres, x).transferOperationId).toBeUndefined();
      expect(op(apres, id === 'x-d' ? 'y-c' : 'x-d').transferAccountId).toBeUndefined();
    }
  });
});

describe('[niveau 2] #578 · 2. la recherche des paires, bornée par la date', () => {
  it('une paire que seule la date de comptabilisation rapproche se trouve ; au-delà de trois jours, non', () => {
    for (const [comptabilisee, n] of [['2026-10-12', 1], ['2026-10-11', 0]] as const) {
      const l = exampleLedger();
      const m = (id: Id, date: string, label: string, postingDate?: string) => l.operations.push({ id, accountId: P, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount: -5421, state: 'reconciled', ...(postingDate ? { postingDate } : {}) });
      m('a', '2026-10-15', 'CB EPICERIE EXEMPLE');
      m('b', '2026-10-01', 'Epicerie Exemple', comptabilisee);
      expect(sameOperationPairs(l)).toHaveLength(n);
    }
  });
});
