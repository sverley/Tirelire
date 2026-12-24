/**
 * Tests du codeur pour #578, points 4 et 5 : le même virement interne importé de trois sources, six lignes, puis
 * n'importe quel ensemble de ces lignes supprimé d'un geste. Données inventées (D84).
 */
import { describe, expect, it } from 'vitest';
import {
  acceptSamePair,
  accountBalance,
  alive,
  applyPatchToLedger,
  budgetPeriodContaining,
  exampleLedger,
  normalizeLabel,
  readDurationTotals,
  removeOperations,
  reviewCategories,
  sameOperationPairs,
  type Id,
  type Ledger,
  type Operation,
} from '../src/index.js';

const [P, V, JOUR] = ['acc-principal', 'acc-livret', '2026-10-20'];
const IDS = ['x-d', 'x-c', 'y-d', 'y-c', 'z-d', 'z-c'];
const DATES = [['05', '06', '07'], ['06', '05', '04'], ['05', '04', '06']];

function six(verrous: number, dates: string[], parts: boolean): Ledger {
  const l = exampleLedger();
  for (const [i, id] of IDS.entries()) {
    const debit = id.endsWith('d');
    const label = `VIR ${debit ? 'VERS LIVRET' : 'DEPUIS COMPTE'} EXEMPLE${['', ' SEPA', ' SEPA INST'][i >> 1]}`;
    l.operations.push({
      id, accountId: debit ? P : V, origin: 'imported', date: `2026-10-${dates[i >> 1]}`, label, normalizedLabel: normalizeLabel(label), amount: debit ? -7700 : 7700,
      state: verrous & (1 << i) ? 'locked' : 'reconciled', transferAccountId: debit ? V : P, transferOperationId: IDS[i ^ 1]!,
    } as Operation);
    if (parts) l.subOperations.push({ id: `part-${id}`, operationId: id, tirelireId: 'env-alim', share: { kind: 'variable' } } as never);
  }
  return l;
}
/** Les quatre accords : un côté d'abord, ou les deux en alternance, dans l'ordre où les paires se proposent. */
const accorder = (depart: Ledger, alterne: boolean): Ledger => {
  let l = depart;
  for (const cote of alterne ? ['d', 'c', 'd', 'c'] : ['d', 'd', 'c', 'c']) {
    const paire = sameOperationPairs(l).find((p) => p.firstId.endsWith(`-${cote}`))!;
    const r = acceptSamePair(l, paire.firstId, paire.secondId);
    if (!r.ok) throw new Error(r.message);
    l = applyPatchToLedger(l, r.patch);
  }
  return l;
};
const supprimer = (l: Ledger, ids: Id[]): Ledger => {
  const e = removeOperations(l, ids, true).ecriture!;
  // Le magasin retire après avoir posé : une part gardée ne peut pas être aussi à retirer.
  expect(e.subOperations.filter((s) => e.removedSubOperations?.includes(s.id))).toEqual([]);
  const p = applyPatchToLedger(l, e);
  const [ops, parts] = [new Set(e.removedOperations), new Set(e.removedSubOperations)];
  return { ...p, operations: p.operations.filter((o) => !ops.has(o.id)), subOperations: p.subOperations.filter((s) => !parts.has(s.id)) };
};
const contenu = (l: Ledger) => JSON.stringify([l.operations, [...l.subOperations].sort((a, b) => (a.id < b.id ? -1 : 1))]);
const lus = (l: Ledger) => {
  const p = budgetPeriodContaining(JOUR, l.settings.periodStartDay);
  return JSON.stringify([l.accounts.map((a) => accountBalance(a, l, JOUR)), reviewCategories(l, [p], JOUR), readDurationTotals(l, [p], JOUR)], (_k, v: unknown) => (v instanceof Map ? [...v] : v));
};
const ensembles = Array.from({ length: 63 }, (_, i) => IDS.filter((_id, k) => (i + 1) & (1 << k)));

describe('[niveau 4] #578 · 4 et 5. trois sources, plusieurs lignes d’un virement supprimées d’un geste', () => {
  for (const dates of DATES)
    for (const alterne of [false, true])
      it(`chaque ensemble de lignes, les 64 verrous, dates ${dates.join(' ')}, ${alterne ? 'côtés en alternance' : 'un côté d’abord'}`, { timeout: 120_000 }, () => {
        const faux: string[] = [];
        for (let v = 0; v < 64; v++) {
          const parts = v % 2 === 1;
          const l = accorder(six(v, dates, parts), alterne);
          const avant = lus(l);
          for (const ids of ensembles) {
            const cas = `verrous ${v}, sans ${ids.join(' ')}`;
            const apres = supprimer(l, ids);
            const ops = new Map(alive(apres.operations).map((o) => [o.id, o]));
            for (const id of IDS) {
              if (ops.has(id) === ids.includes(id)) faux.push(`${cas} : ${id} présente ou non`);
              const o = ops.get(id);
              if (!o) continue;
              const tenu = IDS.some((x) => x.endsWith(id.endsWith('d') ? 'c' : 'd') && !ids.includes(x));
              if (!!o.transferAccountId !== tenu) faux.push(`${cas} : ${id} ${tenu ? 'perd' : 'garde'} son virement`);
              if (o.transferAccountId && ops.get(o.transferOperationId!)?.accountId !== o.transferAccountId) faux.push(`${cas} : ${id} sans autre côté`);
            }
            const [d, c] = ['d', 'c'].map((s) => IDS.some((x) => x.endsWith(s) && !ids.includes(x)));
            if (d && c && lus(apres) !== avant) faux.push(`${cas} : Bilan ou soldes`);
            if (contenu(apres) !== contenu(ids.reduce((x, id) => supprimer(x, [id]), l))) faux.push(`${cas} : autre que l’une après l’autre`);
          }
        }
        expect(faux.length, faux.slice(0, 5).join('\n')).toBe(0);
      });
});
