/**
 * #578, retour 3 de l'audit : quatre lignes pour un virement interne, importé de deux sources ; après un accord
 * ou deux, une ligne supprimée, ou repartie de zéro, ne retire son virement à aucune autre tant que l'autre
 * source le porte. Données inventées (D84).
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
  removeOperations,
  resetOperation,
  indexLedger,
  normalizeLabel,
  readDurationTotals,
  reviewCategories,
  tirelireBalance,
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

describe('[niveau 4] #578 · 4 et 5. une des quatre opérations s’en va après un accord ou deux', () => {
  const ecrire = (l: Ledger, e: ReturnType<typeof resetOperation>): Ledger => {
    const p = applyPatchToLedger(l, e);
    const [ops, parts] = [new Set(e.removedOperations ?? []), new Set(e.removedSubOperations ?? [])];
    return { ...p, operations: p.operations.filter((o) => !ops.has(o.id)), subOperations: p.subOperations.filter((s) => !parts.has(s.id)) };
  };
  const supprimer = (l: Ledger, ids: Id[]) => ecrire(l, removeOperations(l, ids, true).ecriture!);
  /** Les 16 verrous, les deux ordres, un ou deux accords. */
  const chaque = (nom: string, vu: (l: Ledger, cas: string) => void) => {
    for (const parts of [false, true])
      for (const yAvant of [false, true])
        it(`${nom}${parts ? ' — ventilées' : ''}${yAvant ? ' — la seconde source datée avant' : ''}`, { timeout: 30_000 }, () => {
          for (let v = 0; v < 16; v++)
            for (const ordre of [[D, C], [C, D]])
              for (const accords of [1, 2]) {
                const l = ordre.slice(0, accords).reduce(accepter, quatre(v, { parts, yAvant }));
                vu(l, `verrous ${v}, ${ordre[0] === D ? 'débit' : 'crédit'} d’abord, ${accords} accord(s)`);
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

  chaque('supprimer une seule : le Bilan, le plan et les soldes de compte ne bougent pas, aucune ne perd son virement', (l, cas) => {
    const avant = lus(l);
    for (const id of IDS) {
      const apres = supprimer(l, [id]);
      const la = `${cas}, sans ${id}`;
      expect(lus(apres), la).toBe(avant);
      for (const x of IDS) if (x !== id) expect(op(apres, x).transferAccountId, `${la}, ${x}`).toBe(op(l, x).transferAccountId);
      liensTenus(apres, la);
    }
  });

  // Les deux ventilations rendues, le plan ne retient plus leur tirelire : seuls les soldes de compte et le Bilan se comparent.
  chaque('supprimer une ligne de chaque côté, ensemble ou l’une après l’autre : le virement tient', (l, cas) => {
    const avant = lus(l, false);
    for (const d of D)
      for (const c of C)
        for (const [quoi, apres] of [['ensemble', supprimer(l, [d, c])], ['à la suite', supprimer(supprimer(l, [d]), [c])], ['à rebours', supprimer(supprimer(l, [c]), [d])]] as const) {
          const la = `${cas}, sans ${d} ni ${c}, ${quoi}`;
          expect(lus(apres, false), la).toBe(avant);
          liensTenus(apres, la);
        }
  });

  chaque('supprimer tout un côté, ensemble ou l’une après l’autre, libère l’autre', (l, cas) => {
    for (const [cote, autre] of [[D, C], [C, D]] as const)
      for (const apres of [supprimer(l, [...cote]), supprimer(supprimer(l, [cote[0]]), [cote[1]]), supprimer(supprimer(l, [cote[1]]), [cote[0]])])
        for (const id of autre) {
          expect(op(apres, id).transferAccountId, `${cas}, ${id}`).toBeUndefined();
          expect(op(apres, id).transferOperationId, `${cas}, ${id}`).toBeUndefined();
        }
  });

  chaque('repartir de zéro sur l’une : elle seule perd son virement', (l, cas) => {
    for (const id of IDS) {
      const apres = ecrire(l, resetOperation(l, id));
      const la = `${cas}, ${id} à zéro`;
      expect(op(apres, id).state, la).toBe('untreated');
      for (const x of IDS) expect(op(apres, x).transferAccountId, `${la}, ${x}`).toBe(x === id ? undefined : op(l, x).transferAccountId);
      liensTenus(apres, la);
    }
  });

  it('la source qui reste, dont les côtés n’étaient pas appariés, le devient', () => {
    const l = quatre(0);
    for (const id of ['y-d', 'y-c']) delete op(l, id).transferOperationId;
    const apres = supprimer(accepter(accepter(l, D), C), ['x-d']);
    expect(lus(apres)).toBe(lus(deux({})));
    for (const id of ['x-c', 'y-c']) expect(op(apres, id).transferAccountId).toBe(P);
    liensTenus({ ...apres, operations: apres.operations.filter((o) => o.id !== 'y-c') }, 'non appariés');
  });
});
