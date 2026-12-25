/**
 * Tests du codeur, tour 3 de #43 : la répartition d'un virement (#817) et une ventilation venue d'une version plus
 * récente (point 11), puis les mots du refus selon le lieu (D105). Données inventées (D84).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { acceptTransferSplit, applyPatchToLedger, leaveTransferUnallocated, readAlerts, transferSplits, type Ledger, type SubOperation } from '../src/index.js';
import { memeStructure, MESSAGE_PROTEGEE, ventilationsProtegees } from '../src/protection.js';
import { livre, op } from './virement-cumule-817.js';

const LECTURE = '2026-10-31';
const temoin = op('temoin', '2026-09-28', -1000, 'acc-principal', 'CARTE BOULANGERIE');
const cumules = [op('aout', '2026-08-03', -25000), temoin, op('oct', '2026-10-03', -50000), op('ponctuel', '2026-10-20', -30000)];
const part = (operationId: string, plus: Partial<SubOperation> = {}): SubOperation => ({ id: `${operationId}-p`, operationId, share: { kind: 'fixed', amount: -10000 }, fromNewer: { person_id: 'p1' }, ...plus });
const avec = (l: Ledger, ...parts: SubOperation[]): Ledger => ({ ...l, subOperations: [...l.subOperations.filter((s) => !parts.some((p) => p.operationId === s.operationId)), ...parts] });
const ids = (l: Ledger) => transferSplits(l, LECTURE).map((s) => s.operationId);
/** Le virement d'octobre et son autre côté, importé, qui se sont reconnus. */
const apparie = () => {
  const l = livre([...cumules, op('credit', '2026-10-03', 50000, 'livret')]);
  expect(l.operations.find((o) => o.id === 'oct')!.transferOperationId).toBe('credit');
  return l;
};

describe('[niveau 4] #43 · 11. répartir un virement dont la ventilation est protégée', () => {
  it('protégé, il ne se propose pas ; les alertes se lisent, et le suivant se propose comme s’il restait tel quel', () => {
    const nu = livre(cumules);
    expect(ids(nu)).toEqual(['oct', 'ponctuel']);
    const l = avec(nu, part('oct'));
    expect(() => readAlerts(l, { today: LECTURE })).not.toThrow();
    // Témoin : le même virement, classé en entier hors des tirelires par une part que cette version comprend, ne se propose pas.
    const { fromNewer: _, ...connue } = part('oct', { share: { kind: 'variable' } });
    const temoins = avec(nu, connue);
    expect(ids(l)).toEqual(['ponctuel']);
    expect(transferSplits(l, LECTURE)).toEqual(transferSplits(temoins, LECTURE));
    expect(acceptTransferSplit(l, 'oct', LECTURE)).toEqual({ ok: false, message: MESSAGE_PROTEGEE });
    expect(acceptTransferSplit(l, 'oct', LECTURE, { parts: [{ tirelireId: 'epargne', amount: 100 }] })).toEqual({ ok: false, message: MESSAGE_PROTEGEE });
    expect(leaveTransferUnallocated(l, 'oct', LECTURE).ok).toBe(false);
    expect(acceptTransferSplit(l, 'ponctuel', LECTURE).ok).toBe(true);
  });

  it('protégé par l’autre côté, avec une tirelire : pas de proposition, et un refus ; sans tirelire, rien n’y change et elle se propose', () => {
    const servie = avec(apparie(), part('credit', { tirelireId: 'epargne', share: { kind: 'fixed', amount: 10000 } }));
    expect(ids(servie)).not.toContain('oct');
    expect(acceptTransferSplit(servie, 'oct', LECTURE)).toEqual({ ok: false, message: MESSAGE_PROTEGEE });
    const libre = avec(apparie(), part('credit', { share: { kind: 'fixed', amount: 10000 } }));
    expect(ids(libre)).toContain('oct');
    const r = acceptTransferSplit(libre, 'oct', LECTURE);
    expect(r.ok && [r.patch.removedSubOperations, r.patch.subOperations.filter((s) => s.operationId === 'credit')]).toEqual([[], []]);
  });

  it('des parts protégées au hasard : aucune lecture ne lève, et ce qui se valide n’en change aucune', () => {
    let graine = 43;
    const h = (n: number) => (graine = (graine * 48271) % 2147483647) % n;
    const bases = [livre(cumules), apparie()];
    let [refusees, validees] = [0, 0];
    for (let i = 0; i < 200; i++) {
      const base = bases[h(2)]!;
      const parts = base.operations.flatMap((o) =>
        o.id === 'temoin' || h(3)
          ? []
          : [part(o.id, { share: h(2) ? { kind: 'variable' } : { kind: 'fixed', amount: Math.sign(o.amount) * (1 + h(20000)) }, ...(h(2) ? { tirelireId: h(2) ? 'epargne' : 'vacances' } : {}), ...(h(4) ? {} : { fromNewer: {} }) })],
      );
      const l = avec(base, ...parts.map((p) => (Object.keys(p.fromNewer!).length ? p : (({ fromNewer: _, ...x }) => x)(p))));
      readAlerts(l, { today: LECTURE });
      const proposees = new Set(ids(l));
      for (const o of l.operations) {
        const r = acceptTransferSplit(l, o.id, LECTURE);
        expect(r.ok).toBe(proposees.has(o.id));
        if (!r.ok) {
          if (r.message === MESSAGE_PROTEGEE) refusees++;
          continue;
        }
        validees++;
        const apres = applyPatchToLedger(l, r.patch);
        const de = (x: Ledger, id: string) => x.subOperations.filter((s) => s.operationId === id);
        for (const id of ventilationsProtegees(l.subOperations)) expect(memeStructure(de(l, id), de(apres, id))).toBe(true);
      }
    }
    expect(refusees).toBeGreaterThan(20);
    expect(validees).toBeGreaterThan(20);
  });
});

describe('[niveau 4] #43 · 11. le refus dit quoi mettre à jour, selon le lieu', () => {
  afterEach(() => {
    vi.doUnmock('#lieu');
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it.each([
    ['l’application et le clone', false, 'mettez à jour Tirelire sur cet appareil', 'Mettez à jour Tirelire sur cet appareil'],
    ['l’archive', true, 'prenez une archive plus récente de la ligne de commande', 'Prenez une archive plus récente de la ligne de commande'],
  ])('dans %s', async (_nom, archive, dit, enTete) => {
    vi.resetModules();
    if (archive) {
      vi.stubGlobal('__TIRELIRE_VERSION__', '0');
      vi.doMock('#lieu', () => import('../src/lieu-archive.js'));
    }
    const p = await import('../src/protection.js');
    expect(p.MESSAGE_PROTEGEE).toBe(`Cette ventilation vient d’une version plus récente de Tirelire : ${dit} pour la modifier.`);
    expect(p.direLaissees(1)).toBe(`1 opération laissée telle quelle : sa ventilation vient d’une version plus récente de Tirelire. ${enTete} pour la modifier.`);
    expect(p.direLaissees(2)).toBe(`2 opérations laissées telles quelles : leur ventilation vient d’une version plus récente de Tirelire. ${enTete} pour les modifier.`);
  });
});
