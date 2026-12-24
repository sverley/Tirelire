/**
 * Les automatismes d'un budget JSON (#761) : ce qui se déplace, les clés de rang, la place dite quand le
 * numéro ne change pas, et le Plan du résumé une fois les opérations reclassées. Tout est inventé (D84).
 */
import initSqlJs from 'sql.js';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  BUDGET_JSON_FORMAT,
  BUDGET_JSON_VERSION,
  LedgerStore,
  MAIN_ACCOUNT_ID,
  avantDeValider,
  brouillonDUnBudget,
  comptePrincipalMontre,
  computePlan,
  demandeVersLeCompte,
  ordresAPoserDuResume,
  ordresMontres,
  planDuResume,
  previewAutomations,
  resumeDeLAssistant,
  validerLeBrouillon,
  type Brouillon,
  type Ledger,
} from '../src/index.js';
import { clesDeRang, deplaces, passage, placeChangee } from '../src/rang-automatismes.js';

describe('[niveau 4] #761 — les calculs d’ordre', () => {
  it('le moins possible d’identifiants déplacés', () => {
    expect([...deplaces(['a', 'b', 'c', 'd'], ['d', 'a', 'b', 'c'])]).toEqual(['d']);
    expect([...deplaces(['a', 'b', 'c'], ['x', 'a', 'c'])]).toEqual([]);
    expect(deplaces(['a', 'b', 'c'], ['c', 'b', 'a']).size).toBe(2);
    expect(placeChangee('a', ['a', 'b'], ['b', 'a'])).toBe(true);
    expect(placeChangee('a', ['a', 'b'], ['x', 'a', 'b'])).toBe(false);
  });
  it('un identifiant déplacé dit toujours celui, resté en place, dont il a changé de côté', () => {
    let graine = 11;
    const alea = (n: number) => (graine = (graine * 1103515245 + 12345) % 2147483648) % n;
    const tirer = () => ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((x) => ({ x, k: alea(1000) })).sort((p, q) => p.k - q.k).slice(0, 2 + alea(6)).map((p) => p.x);
    for (let t = 0; t < 3000; t++) {
      const [avant, apres] = [tirer(), tirer()];
      const bouges = deplaces(avant, apres);
      for (const id of bouges) {
        const p = passage(id, avant, apres, bouges)!;
        expect(p, JSON.stringify([avant, apres, id])).toBeDefined();
        expect(bouges.has(p.autre)).toBe(false);
        const devant = (l: string[]) => l.indexOf(id) < l.indexOf(p.autre);
        expect([devant(avant), devant(apres)]).toEqual(p.sens === 'before' ? [false, true] : [true, false]);
      }
    }
    expect(passage('a', ['a', 'b'], ['x', 'a', 'b'])).toBeUndefined();
  });
  it('toute liste, clés égales, étrangères ou collées comprises, prend des clés dans son ordre', () => {
    let graine = 7;
    const alea = (n: number) => (graine = (graine * 1103515245 + 12345) % 2147483648) % n;
    const possibles = ['a', 'a0', 'a00', 'b', 'h', 'hz', 'z', 'zz', 'Z', '0', 'é', undefined, undefined, undefined];
    for (let t = 0; t < 3000; t++) {
      const n = 1 + alea(8);
      const gardees = Array.from({ length: n }, () => possibles[alea(possibles.length)]).filter((x) => x !== undefined).sort().reverse() as string[];
      const liste = Array.from({ length: n }, (_, i) => ({ id: `i${9 - i}`, rank: undefined as string | undefined }));
      const places = liste.map((_, i) => i).sort(() => alea(3) - 1).slice(0, gardees.length).sort((a, b) => a - b);
      places.forEach((p, i) => (liste[p]!.rank = gardees[i]));
      const cles = clesDeRang(liste);
      const triee = [...liste].sort((x, y) => (cles.get(x.id)! < cles.get(y.id)! ? 1 : cles.get(x.id)! > cles.get(y.id)! ? -1 : y.id.localeCompare(x.id)));
      expect(triee.map((x) => x.id), JSON.stringify([liste, [...cles]])).toEqual(liste.map((x) => x.id));
    }
    const mille = clesDeRang(Array.from({ length: 1000 }, (_, i) => ({ id: `${i}` })));
    expect(Math.max(...[...mille.values()].map((k) => k.length))).toBeLessThan(8);
  });
});

const JOUR = '2026-11-15';
let SQL: Awaited<ReturnType<typeof initSqlJs>>;
beforeAll(async () => {
  SQL = await initSqlJs();
});
const budget = (parties: Record<string, unknown>) => ({ format: BUDGET_JSON_FORMAT, version: BUDGET_JSON_VERSION, ...parties });
const brouillon = (l: Ledger, json: unknown, lecture?: unknown): Brouillon => {
  const r = brouillonDUnBudget(l, json, lecture);
  if (!r.ok) throw new Error(r.message);
  return r.brouillon;
};
const lignes = (ids: string) => [...ids].map((id) => ({ id, name: `Règle ${id}`, selection: {}, action: {} }));
const depot = async (ids: string) => {
  const s = await LedgerStore.create({ sqlJs: SQL, siteId: 't' });
  [...ids].forEach((id, i) => s.upsert('automations', { id, name: `Règle ${id}`, selection: {}, action: {}, rank: String.fromCharCode(121 - i) }));
  return s;
};
const relative = (position: 'before' | 'after', id: string) => ({ position, automationId: id, label: `Règle ${id}` });

describe('[niveau 4] #761 — la place d’une règle déplacée des deux côtés, et l’ordre écrit', () => {
  it('un conflit ne dit pas deux fois la même place, sauf si les deux côtés l’ont mise au même endroit', async () => {
    const conflits = async (projet: string, lecture: string, fichier: string) => {
      const l = (await depot(projet)).load();
      return resumeDeLAssistant(l, brouillon(l, budget({ automations: lignes(fichier) }), budget({ automations: lignes(lecture) })), JOUR).difference.conflits.map((c) => [c.id, c.differences.columns]);
    };
    expect(await conflits('CAB', 'ABC', 'CAB')).toEqual([['C', [{ column: 'place', kept: 1, discarded: 1 }]]]);
    // Le projet a mis C entre A et B ; le fichier la met en deuxième aussi, mais derrière une règle neuve et devant A.
    expect(await conflits('ACB', 'ABC', 'NCAB')).toEqual([['C', [{ column: 'place', kept: relative('before', 'A'), discarded: relative('after', 'A') }]]]);
  });
  it('l’ordre écrit ne garde rien de la place dite', async () => {
    const s = await depot('AB');
    validerLeBrouillon(s, s.load(), brouillon(s.load(), budget({ automations: lignes('NBA') })));
    expect(s.load().automations.every((a) => !('place' in a))).toBe(true);
    expect([...s.load().automations].sort((x, y) => (x.rank < y.rank ? 1 : -1)).map((a) => a.id)).toEqual(['N', 'B', 'A']);
  });
});

it('[niveau 4] #761 — les ordres à poser du résumé comptent les opérations reclassées, comme le Plan une fois validé', async () => {
  const s = await LedgerStore.create({ sqlJs: SQL, siteId: 't' });
  s.upsert('accounts', { id: 'liv', name: 'Livret inventé', kind: 'epargne', openingBalance: 0, openingDate: '2026-01-01' } as never);
  s.upsert('tirelires', { id: 'tir', name: 'Repas inventés', placement: [{ accountId: 'liv', share: { kind: 'variable' } }], openingBalances: [], openingDate: '2026-01-01' } as never);
  s.upsert('categories', { id: 'c', name: 'Repas', nature: 'expense', tirelireId: 'tir' } as never);
  s.upsert('needs', { id: 'n', tirelireId: 'tir', kind: 'dueDate', name: 'Échéance inventée', priority: 1, amount: 60000, periodicity: { interval: 12, unit: 'month', anchorDate: '2027-06-10' } } as never);
  s.upsert('operations', { id: 'o', accountId: MAIN_ACCOUNT_ID, date: '2026-10-05', label: 'MARCHE', normalizedLabel: 'MARCHE', amount: -5000, state: 'untreated', origin: 'imported' } as never);
  const l = s.load();
  const b = brouillon(l, budget({ automations: [{ name: 'A', selection: { labelPattern: 'MARCHE' }, action: { categoryId: 'c' } }] }));
  avantDeValider(l, b, JOUR);
  const r = resumeDeLAssistant(l, b, JOUR);
  expect(r.operations.map((o) => o.before.parts)).toEqual([[]]);
  validerLeBrouillon(s, l, b);
  const apres = s.load();
  const plan = computePlan(apres, JOUR);
  const principal = comptePrincipalMontre(apres);
  expect(r.plan).toEqual(planDuResume(apres, JOUR));
  expect(r.aPoser).toEqual(ordresAPoserDuResume(plan, ordresMontres(apres, principal), principal));
  expect(r.ordres.map((o) => o.demande)).toEqual(ordresMontres(apres, principal).map((f) => demandeVersLeCompte(plan, f.counterpartAccountId)));
  // Le cas compte : sans reclasser, le plan serait un autre.
  expect(planDuResume(r.montre, JOUR)).not.toEqual(r.plan);
});

it('[niveau 4] #761, #793 — une règle retirée ou changée par le budget JSON emporte sa marque « dépense ponctuelle », et l’aperçu le dit', async () => {
  const s = await LedgerStore.create({ sqlJs: SQL, siteId: 't' });
  s.upsert('categories', { id: 'c', name: 'Repas', nature: 'expense' } as never);
  for (const [id, label, state] of [['o', 'GARAGE FICTIF', 'untreated'], ['v', 'GARAGE FICTIF', 'locked']] as const)
    s.upsert('operations', { id, accountId: MAIN_ACCOUNT_ID, date: '2026-10-05', label, normalizedLabel: label, amount: -5000, state, origin: 'imported', ...(state === 'locked' ? { oneOff: true } : {}) } as never);
  const regle = (action: object) => ({ id: 'r', name: 'Garage', selection: { labelPattern: 'GARAGE' }, action });
  /** L'aperçu des marques, vérifié contre ce que la validation écrit ; un second passage ne dit plus rien. */
  const valider = async (automations: object[]) => {
    const l = s.load();
    const b = brouillon(l, budget({ automations }));
    const { operations } = resumeDeLAssistant(l, b, JOUR);
    validerLeBrouillon(s, l, b);
    const apres = s.load();
    for (const o of operations) expect(!!apres.operations.find((x) => x.id === o.operationId)!.oneOff).toBe(o.after.oneOff);
    expect(apres.operations.find((x) => x.id === 'v')!.oneOff).toBe(true);
    expect(previewAutomations(apres).filter((d) => d.changed)).toEqual([]);
    return operations.map((o) => [o.operationId, o.before.oneOff, o.after.oneOff, o.after.parts.length]);
  };
  expect(await valider([regle({ categoryId: 'c', oneOff: true })])).toEqual([['o', false, true, 1]]);
  // La marque est seule à changer.
  expect(await valider([regle({ categoryId: 'c' })])).toEqual([['o', true, false, 1]]);
  expect(await valider([regle({ categoryId: 'c', oneOff: true })])).toEqual([['o', false, true, 1]]);
  expect(await valider([])).toEqual([['o', true, false, 0]]);
});
