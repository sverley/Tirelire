/**
 * Harnais d'audit de #578, suite de `paire-synchronisee-578-harnais.test.ts`, composé des tests du codeur :
 * la même opération importée de deux sources des deux côtés d'un virement interne — quatre lignes pour un
 * virement —, points 4 à 6, et la recherche des paires bornée par la date, point 2. Données inventées (D84).
 *
 * Niveaux (D83) : 0, accepter une paire, puis supprimer des lignes ou en repartir une de zéro, ne fait perdre à aucune
 * autre un virement que l'utilisateur a verrouillé ; 1, le virement compte une fois après la synchronisation
 * (I2, I8) ; 2, défaire l'appariement, ce qui se libère ou s'apparie, et ce qui se propose.
 */
import { describe, expect, it } from 'vitest';
import {
  accountBalance,
  acceptSamePair,
  alive,
  applyPatchToLedger,
  budgetPeriodContaining,
  computePlan,
  indexLedger,
  normalizeLabel,
  readDurationTotals,
  removeOperations,
  resetOperation,
  reviewCategories,
  sameOperationPairs,
  tirelireBalance,
  undoResumption,
  unpairTransfer,
  distinctPair,
  type Id,
  type Ledger,
  type Operation,
} from '../src/index.js';
import { exempleSansReleve } from './exemple-sans-releve.js';

const [P, V, JOUR] = ['acc-principal', 'acc-livret', '2026-10-20'];
const IDS = ['x-d', 'x-c', 'y-d', 'y-c'] as const;
const D: [Id, Id] = ['x-d', 'y-d'];
const C: [Id, Id] = ['x-c', 'y-c'];

function quatre(verrous: number, o: { parts?: boolean; yAvant?: boolean } = {}): Ledger {
  const l = exempleSansReleve();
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
/** Une seule source : ce que les calculs lisent, les deux paires acceptées. */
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
/** Le même fichier, chaque paire proposée dite distincte : ce que les calculs lisent en attendant la réponse. */
const distinctes = (l: Ledger): Ledger => ({ ...l, distinctPairs: [...l.distinctPairs, ...sameOperationPairs(l).map((p) => distinctPair(p.firstId, p.secondId))] });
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
            expect(sameOperationPairs(l).map((p) => [p.choice, p.obvious]), cas).toEqual([[false, true], [false, true]]);
            expect(calculs(l), `${cas}, en attendant`).toBe(calculs(distinctes(l)));
            for (const [i, paire] of ordre.entries()) {
              l = accepter(l, paire!);
              expect(calculs(l), `${cas}, accord ${i + 1}`).toBe(i ? attendu : calculs(distinctes(l)));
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

describe('[niveau 2] #578 · 4 et 5. une des quatre opérations s’en va après un accord ou deux', () => {
  const ecrire = (l: Ledger, e: ReturnType<typeof resetOperation>): Ledger => {
    const p = applyPatchToLedger(l, e);
    const [ops, parts] = [new Set(e.removedOperations ?? []), new Set(e.removedSubOperations ?? [])];
    return { ...p, operations: p.operations.filter((o) => !ops.has(o.id)), subOperations: p.subOperations.filter((s) => !parts.has(s.id)) };
  };
  const supprimer = (l: Ledger, ids: Id[]) => ecrire(l, removeOperations(l, ids, true).ecriture!);
  /** Les 16 verrous, les deux ordres, un ou deux accords. */
  const chaque = (nom: string, vu: (l: Ledger, cas: string, accords: number) => void) => {
    for (const parts of [false, true])
      for (const yAvant of [false, true])
        it(`${nom}${parts ? ' — ventilées' : ''}${yAvant ? ' — la seconde source datée avant' : ''}`, { timeout: 30_000 }, () => {
          for (let v = 0; v < 16; v++)
            for (const ordre of [[D, C], [C, D]])
              for (const accords of [1, 2]) {
                const l = ordre.slice(0, accords).reduce(accepter, quatre(v, { parts, yAvant }));
                vu(l, `verrous ${v}, ${ordre[0] === D ? 'débit' : 'crédit'} d’abord, ${accords} accord(s)`, accords);
              }
        });
  };
  /** L'autre côté d'un virement est toujours là, sur le compte du virement. */
  const liensTenus = (l: Ledger, cas: string) => {
    for (const id of IDS) {
      const o = alive(l.operations).find((x) => x.id === id);
      if (o?.transferAccountId) expect(op(l, o.transferOperationId!)?.accountId, `${cas}, ${id}`).toBe(o.transferAccountId);
    }
  };
  /** Sans les tirelires : une copie supprimée reprend la ventilation que l'opération non verrouillée en tenait (#577). */
  const lus = (l: Ledger, avecPlan = true) => {
    const [soldes, , plan, bilan, durees] = JSON.parse(calculs(l)) as unknown[];
    return JSON.stringify([soldes, bilan, durees, ...(avecPlan ? [plan] : [])]);
  };

  chaque('[niveau 0] supprimer une seule : les deux paires acceptées, le Bilan, le plan et les soldes de compte ne bougent pas ; aucune ne perd son virement', (l, cas, accords) => {
    const avant = lus(l);
    for (const id of IDS) {
      const apres = supprimer(l, [id]);
      const la = `${cas}, sans ${id}`;
      // Après un seul accord, l'autre côté compte encore deux fois : en supprimer une ligne en retire une.
      if (accords === 2) expect(lus(apres), la).toBe(avant);
      for (const x of IDS) if (x !== id) expect(op(apres, x).transferAccountId, `${la}, ${x}`).toBe(op(l, x).transferAccountId);
      liensTenus(apres, la);
    }
  });

  // Les deux ventilations rendues, le plan ne retient plus leur tirelire : seuls les soldes de compte et le Bilan se comparent.
  chaque('[niveau 0] supprimer une ligne de chaque côté, ensemble ou l’une après l’autre : le virement tient', (l, cas, accords) => {
    const avant = lus(l, false);
    for (const d of D)
      for (const c of C)
        for (const [quoi, apres] of [['ensemble', supprimer(l, [d, c])], ['à la suite', supprimer(supprimer(l, [d]), [c])], ['à rebours', supprimer(supprimer(l, [c]), [d])]] as const) {
          const la = `${cas}, sans ${d} ni ${c}, ${quoi}`;
          if (accords === 2) expect(lus(apres, false), la).toBe(avant);
          liensTenus(apres, la);
        }
  });

  chaque('[niveau 2] supprimer tout un côté, ensemble ou l’une après l’autre, libère l’autre', (l, cas) => {
    for (const [cote, autre] of [[D, C], [C, D]] as const)
      for (const apres of [supprimer(l, [...cote]), supprimer(supprimer(l, [cote[0]]), [cote[1]]), supprimer(supprimer(l, [cote[1]]), [cote[0]])])
        for (const id of autre) {
          expect(op(apres, id).transferAccountId, `${cas}, ${id}`).toBeUndefined();
          expect(op(apres, id).transferOperationId, `${cas}, ${id}`).toBeUndefined();
        }
  });

  chaque('[niveau 0] repartir de zéro sur l’une : elle seule perd son virement', (l, cas) => {
    for (const id of IDS) {
      const apres = ecrire(l, resetOperation(l, id));
      const la = `${cas}, ${id} à zéro`;
      expect(op(apres, id).state, la).toBe('untreated');
      for (const x of IDS) expect(op(apres, x).transferAccountId, `${la}, ${x}`).toBe(x === id ? undefined : op(l, x).transferAccountId);
      liensTenus(apres, la);
    }
  });

  it('[niveau 2] la source qui reste, dont les côtés n’étaient pas appariés, le devient', () => {
    const l = quatre(0);
    for (const id of ['y-d', 'y-c']) delete op(l, id).transferOperationId;
    const apres = supprimer(accepter(accepter(l, D), C), ['x-d']);
    expect(lus(apres)).toBe(lus(deux({})));
    for (const id of ['x-c', 'y-c']) expect(op(apres, id).transferAccountId).toBe(P);
    liensTenus({ ...apres, operations: apres.operations.filter((o) => o.id !== 'y-c') }, 'non appariés');
  });
});

describe('[niveau 0] #578 · 4 et 5. trois sources, plusieurs des six lignes supprimées d’un geste', () => {
  const SIX = ['x-d', 'x-c', 'y-d', 'y-c', 'z-d', 'z-c'];
  const COTES = ['d', 'c'];
  const six = (verrous: number): Ledger => {
    const l = exempleSansReleve();
    for (const [i, id] of SIX.entries()) {
      const debit = id.endsWith('d');
      const label = `VIR ${debit ? 'VERS LIVRET' : 'DEPUIS COMPTE'} EXEMPLE${['', ' SEPA', ' SEPA INST'][i >> 1]}`;
      l.operations.push({
        id, accountId: debit ? P : V, origin: 'imported', date: `2026-10-0${5 + (i >> 1)}`, label, normalizedLabel: normalizeLabel(label), amount: debit ? -7700 : 7700,
        state: verrous & (1 << i) ? 'locked' : 'reconciled', transferAccountId: debit ? V : P, transferOperationId: SIX[i ^ 1]!,
      } as Operation);
      l.subOperations.push({ id: `part-${id}`, operationId: id, tirelireId: 'env-alim', share: { kind: 'variable' } } as never);
    }
    return l;
  };
  const supprimer = (l: Ledger, ids: Id[]): Ledger => {
    const e = removeOperations(l, ids, true).ecriture!;
    const p = applyPatchToLedger(l, e);
    // Dans l'ordre du magasin : poser, puis retirer.
    const [ops, parts] = [new Set(e.removedOperations ?? []), new Set(e.removedSubOperations ?? [])];
    return { ...p, operations: p.operations.filter((o) => !ops.has(o.id)), subOperations: p.subOperations.filter((s) => !parts.has(s.id)) };
  };
  const contenu = (l: Ledger) => JSON.stringify([l.operations, [...l.subOperations].sort((a, b) => (a.id < b.id ? -1 : 1))]);
  const lus = (l: Ledger) => {
    const p = budgetPeriodContaining(JOUR, l.settings.periodStartDay);
    return JSON.stringify([l.accounts.map((a) => accountBalance(a, l, JOUR)), reviewCategories(l, [p], JOUR)], (_k, v: unknown) => (v instanceof Map ? [...v] : v));
  };

  // Aucun verrou, chacun seul, tous : assez pour rougir sur chaque partie de la correction, en deux secondes.
  for (const accords of [['d', 'd', 'c', 'c'], ['d', 'c', 'd', 'c']])
    it(`accords ${accords.join(' ')} : chaque ligne qui reste garde son virement et ses parts, comme l’une après l’autre`, { timeout: 30_000 }, () => {
      for (const v of [0, 1, 2, 4, 8, 16, 32, 63]) {
        let l = six(v);
        for (const cote of accords) {
          const p = sameOperationPairs(l).find((x) => x.firstId.endsWith(`-${cote}`))!;
          l = accepter(l, [p.firstId, p.secondId]);
        }
        const avant = lus(l);
        for (let n = 1; n < 64; n++) {
          const ids = SIX.filter((_id, k) => n & (1 << k));
          if (ids.length < 2) continue;
          const cas = `verrous ${v}, sans ${ids.join(' ')}`;
          const apres = supprimer(l, ids);
          const restent = SIX.filter((id) => !ids.includes(id));
          const tient = COTES.every((c) => restent.some((id) => id.endsWith(c)));
          expect(alive(apres.operations).filter((o) => SIX.includes(o.id)).map((o) => o.id), cas).toEqual(restent);
          for (const id of restent) {
            const o = op(apres, id);
            expect(o.transferAccountId, `${cas}, ${id}`).toBe(tient ? op(l, id).transferAccountId : undefined);
            if (tient) expect(op(apres, o.transferOperationId!)?.accountId, `${cas}, autre côté de ${id}`).toBe(o.transferAccountId);
          }
          if (tient) expect(lus(apres), cas).toBe(avant);
          expect(contenu(apres), `${cas}, l’une après l’autre`).toBe(contenu(ids.reduce((x, id) => supprimer(x, [id]), l)));
        }
      }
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
      const l = exempleSansReleve();
      const m = (id: Id, date: string, label: string, postingDate?: string) => l.operations.push({ id, accountId: P, origin: 'imported', date, label, normalizedLabel: normalizeLabel(label), amount: -5421, state: 'reconciled', ...(postingDate ? { postingDate } : {}) });
      m('a', '2026-10-15', 'CB EPICERIE EXEMPLE');
      m('b', '2026-10-01', 'Epicerie Exemple', comptabilisee);
      expect(sameOperationPairs(l)).toHaveLength(n);
    }
  });
});
