/** Au hasard (#924) : appareils et assistants écrivent, échangent par les trois voies et reviennent en arrière ; tout converge, lignes, copies et retours proposés. Données inventées (D84). */
import { expect, it } from 'vitest';
import { LedgerStore, planRollback, rollBack } from '../src/index.js';
import { direct, ecrire, lignes, SalonFerme, SQL } from './membres-932-essai.js';
import { bref, copie, donner, estAssistant, groupe, idDe, operation, part, partsDe, passer } from './retour-924-essai.js';

const GRAINES = 16;

it('[niveau 4] #924 · au hasard : la même copie, les mêmes lignes et le même retour partout ; sans retour en chemin, revenir sur tous rend ce que les appareils avaient écrit', async () => {
  for (let g = 1; g <= GRAINES; g++) {
    let graine = g * 6007;
    const alea = (k: number) => (graine = (graine * 48271) % 2147483647) % k;
    const un = <T>(xs: readonly T[]) => xs[alea(xs.length)]!;
    const avecRetours = g % 2 === 0;
    const tous = await groupe('a', 'b', 'c', 'x', 'y');
    const appareils = tous.filter((s) => !estAssistant(s.siteId));
    const assistants = tous.filter((s) => estAssistant(s.siteId));
    const salon = new SalonFerme();
    /** La dernière écriture de confiance de chaque catégorie. */
    const juste = new Map<string, { hlc: string; nom: string | null }>();
    ecrire(tous[0]!, 'c0');
    juste.set('c0', { hlc: tous[0]!.rowState('categories', 'c0')!.hlc, nom: 'c0' });
    operation(tous[0]!, 'op');
    part(tous[0]!, 'p0', 'op', 'c0', -3000);
    await salon.calmer(...tous);
    for (let i = 0; i < 45; i++) {
      const s = un(tous);
      const geste = alea(12);
      const id = `c${1 + alea(4)}`;
      if (geste < 5) {
        const la = s.load().categories.find((c) => c.id === id && !c.deletedAt);
        if (la && !alea(3)) s.remove('categories', id);
        else ecrire(s, id, `v${i}`);
        const row = s.rowState('categories', id)!;
        if (!estAssistant(s.siteId)) juste.set(id, { hlc: row.hlc, nom: row.v['deleted_at'] === null ? (row.v['name'] as string) : null });
      } else if (geste === 5) {
        const p = `p${alea(4)}`;
        if (partsDe(s, 'op').includes(p) && alea(2)) s.remove('subOperations', p);
        else part(s, p, 'op', 'c0', -100 * (i + 1));
      } else if (geste === 6) {
        // Une part ne change jamais de niveau.
        const p = un(partsDe(s, 'op').filter((q) => q.startsWith('p')).concat('p0'));
        part(s, `q${alea(2)}-${p}`, 'op', 'c0', -i, p);
      }
      else if (geste < 9) await salon.synchroniser(s);
      else if (geste === 9) await direct(s, un(tous.filter((t) => t !== s)));
      else if (geste === 10) await donner(s, un(tous.filter((t) => t !== s))).catch((e: { reason?: string }) => expect(e.reason).toBe('incomplet'));
      else if (avecRetours) {
        const d = un(appareils);
        expect(rollBack(d, planRollback(d, { assistant: idDe(un(assistants)) })).done).toBe(true);
      } else passer(alea(3));
    }
    const converger = async () => {
      await salon.calmer(...tous);
      for (const s of tous) expect(lignes(s), `graine ${g}`).toEqual(lignes(tous[0]!));
      for (const s of appareils) {
        expect(copie(s), `graine ${g}, copie de ${s.siteId}`).toEqual(copie(tous[0]!));
        for (const x of assistants) expect(planRollback(s, { assistant: idDe(x) }), `graine ${g}`).toEqual(planRollback(tous[0]!, { assistant: idDe(x) }));
      }
    };
    await converger();
    for (const x of alea(2) ? assistants : [...assistants].reverse()) {
      const d = un(appareils);
      const plan = planRollback(d, { assistant: idDe(x) });
      expect(bref(plan).restent.filter((r) => !r.endsWith('rewritten') && r !== 'op used'), `graine ${g}`).toEqual([]);
      rollBack(d, plan);
      await converger();
      await LedgerStore.create({ sqlJs: SQL, bytes: d.export(), verifier: true });
    }
    if (!avecRetours)
      for (const id of ['c0', 'c1', 'c2', 'c3', 'c4']) {
        const row = tous[0]!.rowState('categories', id);
        expect(row && row.v['deleted_at'] === null ? row.v['name'] : null, `graine ${g}, ${id}`).toBe(juste.get(id)?.nom ?? null);
      }
    for (const x of assistants) expect(bref(planRollback(tous[0]!, { assistant: idDe(x) })).remis.filter((l) => l !== 'op'), `graine ${g}`).toEqual([]);
  }
}, 300_000);
