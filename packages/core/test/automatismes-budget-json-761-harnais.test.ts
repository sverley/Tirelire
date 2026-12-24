/**
 * Harnais d'audit de #761 : le budget JSON porte les automatismes — lecture, différence, ordre, export,
 * aperçu des opérations, validation, ligne de commande. Tout est inventé (D84). L'écran est dans
 * `apps/web/test/automatismes-budget-json-761-ecran-harnais.test.ts`.
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  BUDGET_JSON_FORMAT,
  BUDGET_JSON_VERSION,
  LedgerStore,
  MAIN_ACCOUNT_ID,
  alive,
  applyAutomations,
  automationsByRank,
  avantDeValider,
  brouillonDUnBudget,
  budgetDefiniEnJson,
  ecrireBudgetJson,
  ecrireDansLeBrouillon,
  fichierAEnregistrer,
  lireBudgetJson,
  montrerLeBrouillon,
  nouveauBrouillon,
  planDuResume,
  preparerValidation,
  previewAutomations,
  resumeDeLAssistant,
  retirerDuBrouillon,
  validerLeBrouillon,
  type Automation,
  type Brouillon,
  type Ledger,
} from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();
const JOUR = '2026-11-15';
const PARTS = [{ kind: 'variable' as const }];
const budget = (parties: Record<string, unknown>) => ({ format: BUDGET_JSON_FORMAT, version: BUDGET_JSON_VERSION, ...parties });
const regle = (id: string, rank: string, motif: string, action: Automation['action'], plus: Partial<Automation> = {}): Automation => ({ id, name: id, selection: { labelPattern: motif }, action, rank, ...plus });

/** Un projet inventé : trois catégories, une tirelire, trois automatismes (R1, R2, R3 dans cet ordre), quatre opérations. */
async function depot(regles: Automation[] = [regle('R1', 'q', 'MARCHE', { categoryId: 'c1', state: 'reconcile' }), regle('R2', 'h', 'MARCHE NORD', { categoryId: 'c2' }), regle('R3', 'd', 'GARAGE', { categoryId: 'c3', state: 'lock' })]) {
  const s = await LedgerStore.create({ sqlJs: SQL, siteId: 't' });
  s.upsert('tirelires', { id: 'tir', name: 'Repas inventés', placement: [{ accountId: MAIN_ACCOUNT_ID, share: PARTS[0]! }], openingBalances: [], openingDate: '2026-01-01' } as never);
  for (const [id, name] of [['c1', 'Un'], ['c2', 'Deux'], ['c3', 'Trois']] as const) s.upsert('categories', { id, name, nature: 'expense', ...(id === 'c2' ? { tirelireId: 'tir' } : {}) } as never);
  const op = (id: string, label: string, amount: number, state = 'untreated') =>
    s.upsert('operations', { id, accountId: MAIN_ACCOUNT_ID, date: `2026-11-0${id.at(-1)}`, label, normalizedLabel: label, amount, state, origin: 'imported' } as never);
  op('o1', 'MARCHE NORD', -1000);
  op('o2', 'MARCHE SUD', -2000);
  op('o3', 'GARAGE FICTIF', -3000);
  op('o4', 'MARCHE NORD', -4000, 'locked');
  for (const r of regles) s.upsert('automations', r);
  const p = applyAutomations(s.load());
  for (const o of p.operations) s.upsert('operations', o);
  for (const x of p.subOperations) s.upsert('subOperations', x);
  return s;
}
const brouillon = (l: Ledger, json: unknown, lecture?: unknown): Brouillon => {
  const r = brouillonDUnBudget(l, json, lecture);
  if (!r.ok) throw new Error(r.message);
  return r.brouillon;
};
const valider = (s: LedgerStore, b: Brouillon) => {
  avantDeValider(s.load(), b, JOUR);
  validerLeBrouillon(s, s.load(), b);
  return s.load();
};
const ordre = (l: Ledger) => automationsByRank(l).map((a) => a.id);
const cat = (l: Ledger, id: string) => alive(l.subOperations).filter((x) => x.operationId === id).map((x) => x.categoryId);
const exporte = (l: Ledger) => JSON.parse(JSON.stringify(ecrireBudgetJson(l))) as Record<string, any[]>;
const seules = (l: Ledger) => exporte(l)['automations']! as Array<Record<string, any>>;
const dite = (l: Ledger, b: Brouillon) => resumeDeLAssistant(l, b, JOUR).difference;

describe('[niveau 2] #761 · 1 — la lecture', () => {
  const lire = (lignes: unknown, plus: Record<string, unknown> = {}) => lireBudgetJson(budget({ automations: lignes, ...plus }));
  const refuse = (ligne: unknown, colonne: string | undefined, plus: Record<string, unknown> = {}, texte = /./) => {
    const r = lire([ligne], plus);
    expect(r.ok, JSON.stringify(ligne)).toBe(false);
    if (r.ok) return;
    expect(r.problemes[0]!.table).toBe('automations');
    expect(r.problemes[0]!.colonne).toBe(colonne);
    expect(r.problemes[0]!.id).toBeTruthy();
    expect(r.message).toMatch(texte);
  };
  it('sans identifiant, il se déduit du nom ; sans l’un ni l’autre, la ligne est refusée', () => {
    const r = lire([{ name: 'Courses d’été', selection: {}, action: {} }]);
    expect(r.ok && r.budget.tables.automations![0]!.id).toBe('auto-courses-d-ete');
    refuse({ selection: {}, action: {} }, 'id');
  });
  it('chaque refus nomme la ligne et la colonne ; rank est refusé', () => {
    refuse({ name: 'A', selection: {}, action: {}, rank: 'h' }, 'rank', {}, /n’est pas du budget JSON/);
    refuse({ name: 'A', action: {} }, 'selection');
    refuse({ name: 'A', selection: {} }, 'action');
    refuse({ name: 'A', selection: { motif: 'x' }, action: {} }, 'selection');
    refuse({ name: 'A', selection: { amountMax: 1.5 }, action: {} }, 'selection');
    refuse({ name: 'A', selection: {}, action: { state: 'inconnu' } }, 'action');
    refuse({ name: 'A', selection: {}, action: { allocation: [{ share: PARTS[0] }, { share: PARTS[0] }] } }, 'action');
    refuse({ name: 'A', selection: {}, action: {}, valid_from: '2026-02-30' }, 'valid_from');
    refuse({ name: 'A', selection: {}, action: {}, deleted_at: 'hier' }, 'deleted_at');
    refuse({ name: 'A', selection: {}, action: { categoryId: 'absente' } }, 'action', { categories: [{ id: 'c', name: 'C', nature: 'expense' }] }, /absente/);
  });
  it('une référence vers une table que le fichier ne définit pas se vérifie contre le projet', async () => {
    const l = (await depot()).load();
    const r = brouillonDUnBudget(l, budget({ automations: [{ name: 'A', selection: { accountId: 'nulle-part' }, action: {} }] }));
    expect(!r.ok && r.message).toMatch(/nulle-part/);
    expect(brouillonDUnBudget(l, budget({ automations: [{ name: 'A', selection: {}, action: { categoryId: 'c1', tirelireId: 'tir' } }] })).ok).toBe(true);
  });
  it('le compte principal du fichier devient celui du projet, dans la sélection aussi', () => {
    const r = lire([{ name: 'A', selection: { accountId: 'mon-compte' }, action: {} }], { accounts: [{ id: 'mon-compte', name: 'Courant inventé', kind: 'principal' }] });
    expect(r.ok && JSON.parse(r.budget.tables.automations![0]!.v['selection'] as string)).toEqual({ accountId: MAIN_ACCOUNT_ID });
  });
});

describe('[niveau 2] #761 · 2, 3 — ce que l’import fait des automatismes', () => {
  it('[niveau 0] sans la clé, rien ne change, même si une opération n’est pas à jour', async () => {
    const s = await depot();
    s.remove('automations', 'R1');
    const avant = s.load();
    const b = brouillon(avant, budget({ settings: { periodStartDay: 5 } }));
    expect(resumeDeLAssistant(avant, b, JOUR).operations).toEqual([]);
    const apres = valider(s, b);
    expect(apres.automations).toEqual(avant.automations);
    expect(apres.operations).toEqual(avant.operations);
  });
  it('avec elle, exactement les règles du fichier, dans son ordre ; une liste vide les retire toutes', async () => {
    const s = await depot();
    const [r1, , r3] = seules(s.load());
    const l = valider(s, brouillon(s.load(), budget({ automations: [r3, { name: 'Neuve', selection: { labelPattern: 'X' }, action: {} }, r1] })));
    expect(ordre(l)).toEqual(['R3', 'auto-neuve', 'R1']);
    const vide = valider(s, brouillon(s.load(), budget({ automations: [] })));
    expect(ordre(vide)).toEqual([]);
    expect(cat(vide, 'o1')).toEqual([]);
    expect(vide.operations.find((o) => o.id === 'o1')!.state).toBe('untreated');
  });
  it('la première règle l’emporte, champ par champ', async () => {
    const s = await depot([]);
    const l = valider(s, brouillon(s.load(), budget({ automations: [{ name: 'A', selection: { labelPattern: 'NORD' }, action: { categoryId: 'c2' } }, { name: 'B', selection: { labelPattern: 'MARCHE' }, action: { categoryId: 'c1', state: 'reconcile' } }] })));
    expect(cat(l, 'o1')).toEqual(['c2']);
    expect(l.operations.find((o) => o.id === 'o1')!.state).toBe('reconciled');
    expect(cat(l, 'o2')).toEqual(['c1']);
  });
  it('une règle déplacée dit sa place avant et après, sans clé, et elle seule se réécrit', async () => {
    const s = await depot();
    const [r1, r2, r3] = seules(s.load());
    const l = s.load();
    const b = brouillon(l, budget({ automations: [r3, r1, r2] }));
    const [partie] = dite(l, b).parties;
    expect(partie!.cle).toBe('automations');
    expect(partie!.modifications.map((m) => [m.id, m.colonnes])).toEqual([['R3', [{ prop: 'place', avant: 3, apres: 1 }]]]);
    expect(JSON.stringify(partie)).not.toContain('"rank"');
    const { preparation } = preparerValidation(l, b);
    expect(preparation.ok && preparation.ecritures.map((e) => e.ligne.id)).toEqual(['R3']);
    expect(ordre(valider(s, b))).toEqual(['R3', 'R1', 'R2']);
  });
  it('une règle déplacée au même numéro dit devant ou derrière quelle règle elle est passée, jamais deux fois la même place', async () => {
    const neuve = { id: 'N', name: 'N', selection: {}, action: {} };
    const lignes: Record<string, unknown> = { N: neuve };
    const l = (await depot()).load();
    for (const r of seules(l)) lignes[r['id']] = r;
    const places = (ids: string[]) => dite(l, brouillon(l, budget({ automations: ids.map((id) => lignes[id]) }))).parties[0]!.modifications.map((m) => [m.id, m.colonnes]);
    // R2 passe devant R1, et la règle neuve la garde au numéro 2.
    const r1 = (position: string) => ({ position, automationId: 'R1', label: 'R1' });
    expect(places(['N', 'R2', 'R1', 'R3'])).toEqual([['R2', [{ prop: 'place', avant: r1('after'), apres: r1('before') }]]]);
    // R1 retirée : R3 passe devant R2, au numéro 1 ou 2 selon la règle que la différence dit déplacée.
    for (const ids of [['R3', 'R2'], ['N', 'R3', 'R2'], ['R3', 'N', 'R2', 'R1'], ['R2', 'N', 'R1']]) {
      const dites = places(ids).flatMap(([, c]) => c as Array<{ avant: unknown; apres: unknown }>);
      expect(dites.length).toBeGreaterThan(0);
      for (const c of dites) expect(c.avant).not.toEqual(c.apres);
    }
  });
  it('ajouter ou retirer ne dit ni ne réécrit aucune autre règle, où que ce soit', async () => {
    const neuve = { id: 'N', name: 'N', selection: {}, action: {} };
    for (let i = 0; i <= 3; i++) {
      const s = await depot();
      const l = s.load();
      const lignes: unknown[] = seules(l);
      lignes.splice(i, 0, neuve);
      const b = brouillon(l, budget({ automations: lignes }));
      expect(dite(l, b).parties[0]!.modifications).toEqual([]);
      const { preparation } = preparerValidation(l, b);
      expect(preparation.ok && preparation.ecritures.map((e) => e.ligne.id)).toEqual(['N']);
      expect(ordre(valider(s, b)).indexOf('N')).toBe(i);
      const retrait = brouillon(s.load(), budget({ automations: seules(s.load()).filter((x) => x['id'] !== 'N') }));
      const p = preparerValidation(s.load(), retrait).preparation;
      expect(p.ok && [p.ecritures.length, p.retraits.length]).toEqual([0, 1]);
    }
  });
  it('entre deux règles qui partagent la même clé, l’ordre du fichier se tient quand même', async () => {
    const s = await depot([regle('a', 'h', 'X', {}), regle('b', 'h', 'X', {}), regle('c', 'h', 'X', {})]);
    expect(ordre(s.load())).toEqual(['c', 'b', 'a']);
    const [c, b, a] = seules(s.load());
    const br = brouillon(s.load(), budget({ automations: [c, { id: 'n', selection: {}, action: {} }, b, a] }));
    expect(dite(s.load(), br).parties[0]!.modifications).toEqual([]);
    expect(ordre(valider(s, br))).toEqual(['c', 'n', 'b', 'a']);
  });
  it('les champs d’une sélection écrits dans un autre ordre ne font pas de différence', async () => {
    const s = await depot([regle('R', 'h', 'X', { categoryId: 'c1', state: 'reconcile' })]);
    const [r] = seules(s.load());
    expect(dite(s.load(), brouillon(s.load(), budget({ automations: [{ ...r, action: { state: 'reconcile', categoryId: 'c1' } }] }))).vide).toBe(true);
  });
  it('ce que le projet a changé depuis la lecture reste ; une règle déplacée des deux côtés est un conflit qui dit les places', async () => {
    const s = await depot();
    const lecture = exporte(s.load());
    const [r1, r2, r3] = seules(s.load());
    // Le projet reçoit une règle en tête et met R3 avant R2.
    s.upsert('automations', regle('T', 'z', 'T', {}));
    s.upsert('automations', { ...s.load().automations.find((a) => a.id === 'R3')!, rank: 'k' });
    const change = brouillon(s.load(), budget({ automations: [{ ...r1, name: 'Renommée' }, r2, r3] }), lecture);
    expect(dite(s.load(), change).conflits).toEqual([]);
    const deplace = brouillon(s.load(), budget({ automations: [r3, r1, r2] }), lecture);
    const [conflit] = dite(s.load(), deplace).conflits;
    expect(conflit).toMatchObject({ cle: 'automations', id: 'R3', differences: { columns: [{ column: 'place', kept: 1, discarded: 3 }] } });
    expect(ordre(valider(s, change))).toEqual(['T', 'R1', 'R3', 'R2']);
  });
});

describe('[niveau 2] #761 · 4 — l’export', () => {
  it('le projet entier porte les règles vivantes, la première au rang 1, et ce qu’elles désignent de retiré ; relu, aucune différence', async () => {
    const s = await depot();
    s.remove('categories', 'c3');
    s.remove('automations', 'R2');
    const l = s.load();
    const json = exporte(l);
    expect(json['automations']!.map((a) => a['id'])).toEqual(['R1', 'R3']);
    expect(JSON.stringify(json['automations'])).not.toContain('rank');
    expect(json['categories']!.find((c) => c['id'] === 'c3')!['deleted_at']).toBeTruthy();
    const b = brouillon(l, json);
    expect(dite(l, b).vide).toBe(true);
    expect(resumeDeLAssistant(l, b, JOUR).operations).toEqual([]);
  });
  it('un brouillon enregistré puis repris redonne la même différence, l’ordre compris', async () => {
    const s = await depot();
    const l = s.load();
    const [r1, r2, r3] = seules(l);
    const b = brouillon(l, budget({ automations: [r3, { name: 'N', selection: {}, action: {} }, { ...r2, name: 'Autre' }], settings: { periodStartDay: 4 } }));
    const repris = brouillon(l, JSON.parse(JSON.stringify(budgetDefiniEnJson(fichierAEnregistrer(l, b)))));
    expect(r1).toBeTruthy();
    expect(dite(l, repris)).toEqual(dite(l, b));
  });
  it('l’assistant complet les porte, une section ne les porte pas ; aucun des deux n’y change rien', async () => {
    const s = await depot();
    const l = s.load();
    const complet = nouveauBrouillon(l);
    expect((budgetDefiniEnJson(fichierAEnregistrer(l, complet))['automations'] as unknown[]).length).toBe(3);
    const section = nouveauBrouillon(l, 'categories');
    expect(budgetDefiniEnJson(fichierAEnregistrer(l, section))).not.toHaveProperty('automations');
    for (const b of [complet, section]) {
      expect(montrerLeBrouillon(l, b).automations).toBe(l.automations);
      expect(dite(l, b).vide).toBe(true);
    }
    expect(() => ecrireDansLeBrouillon(complet, 'automations', l.automations[0]!)).toThrow();
  });
});

describe('[niveau 2] #761 · 6, 7, 8 — les opérations', () => {
  it('[niveau 1] l’aperçu montre exactement ce qui s’écrit, sur les catégories du fichier ; le verrouillé ne change pas', async () => {
    const s = await depot();
    const l = s.load();
    const [r1, r2] = seules(l);
    const categories = exporte(l)['categories']!.map((c) => (c['id'] === 'c1' ? { ...c, tirelire_id: 'tir' } : c));
    const b = brouillon(l, budget({ categories: [...categories, { id: 'c9', name: 'Neuve', nature: 'expense' }], automations: [{ ...r2, action: { categoryId: 'c9' } }, r1] }));
    const { operations } = resumeDeLAssistant(l, b, JOUR);
    expect(operations.map((o) => o.operationId)).toEqual(['o2', 'o1']);
    expect(operations[1]).toMatchObject({ date: '2026-11-01', label: 'MARCHE NORD', amount: -1000, before: { state: 'reconciled', parts: [{ categoryId: 'c1' }] }, after: { state: 'reconciled', parts: [{ categoryId: 'c9' }] } });
    expect(operations[0]!.after.parts).toEqual([{ categoryId: 'c1', tirelireId: 'tir', share: PARTS[0] }]);
    const apres = valider(s, b);
    for (const o of apres.operations) {
      const vu = operations.find((x) => x.operationId === o.id);
      const parts = alive(apres.subOperations).filter((x) => x.operationId === o.id).map(({ categoryId, tirelireId, share }) => ({ ...(categoryId ? { categoryId } : {}), ...(tirelireId ? { tirelireId } : {}), share }));
      if (vu) expect({ state: o.state, oneOff: !!o.oneOff, parts }).toEqual(vu.after);
      else expect(o).toEqual(l.operations.find((x) => x.id === o.id));
    }
  });
  it('[niveau 1] la même opération lue de deux sources (#577) se montre une fois, et seule la ligne montrée s’écrit', async () => {
    const s = await depot();
    const o2 = s.load().operations.find((o) => o.id === 'o2')!;
    s.upsert('operations', { ...o2, id: 'o5', resumedOperationId: 'o2' });
    s.upsert('subOperations', { id: 'p5', operationId: 'o5', share: PARTS[0]!, categoryId: 'c1' });
    const l = s.load();
    const b = brouillon(l, budget({ automations: [{ name: 'Sud', selection: { labelPattern: 'MARCHE SUD' }, action: { categoryId: 'c3' } }, ...seules(l)] }));
    const { operations } = resumeDeLAssistant(l, b, JOUR);
    expect(operations).toMatchObject([{ operationId: 'o5', before: { parts: [{ categoryId: 'c1' }] }, after: { state: 'reconciled', parts: [{ categoryId: 'c3' }] } }]);
    const apres = valider(s, b);
    expect(cat(apres, 'o5')).toEqual(['c3']);
    expect(cat(apres, 'o2')).toEqual(['c1']);
    expect(apres.operations).toEqual(l.operations);
  });
  it('une règle retirée défait ce qu’elle avait posé ; ce qu’elle avait verrouillé reste', async () => {
    const s = await depot();
    const l = valider(s, brouillon(s.load(), budget({ automations: [] })));
    expect(cat(l, 'o2')).toEqual([]);
    expect(cat(l, 'o3')).toEqual(['c3']);
  });
  it('[niveau 0] une opération verrouillée garde son classement, qu’on ajoute, déplace ou retire des règles', async () => {
    const s = await depot();
    s.upsert('subOperations', { id: 'main', operationId: 'o4', share: PARTS[0]!, categoryId: 'c3' });
    const verrouillees = (l: Ledger) => ['o3', 'o4'].map((id) => [l.operations.find((o) => o.id === id), alive(l.subOperations).filter((x) => x.operationId === id)]);
    const avant = verrouillees(s.load());
    const [r1, r2] = seules(s.load());
    for (const automations of [[{ name: 'Tout', selection: {}, action: { categoryId: 'c1', state: 'reconcile', oneOff: true } }, r2, r1], []]) {
      const b = brouillon(s.load(), budget({ automations }));
      expect(resumeDeLAssistant(s.load(), b, JOUR).operations.map((o) => o.operationId).sort()).toEqual(['o1', 'o2']);
      expect(verrouillees(valider(s, b))).toEqual(avant);
    }
  });
  it('[niveau 1] ce que le résumé dit du Plan est ce que le Plan dit une fois validé, opérations reclassées comprises', async () => {
    const s = await depot([]);
    s.upsert('needs', { id: 'n', tirelireId: 'tir', kind: 'dueDate', name: 'Échéance inventée', priority: 1, amount: 1000, periodicity: { interval: 12, unit: 'month', anchorDate: '2026-12-10' } } as never);
    const l = s.load();
    const b = brouillon(l, budget({ automations: [{ name: 'A', selection: { labelPattern: 'MARCHE' }, action: { categoryId: 'c2' } }] }));
    avantDeValider(l, b, JOUR);
    const vu = resumeDeLAssistant(l, b, JOUR).plan;
    expect(vu).toEqual(planDuResume(valider(s, b), JOUR));
  });
  it('[niveau 0] une écriture qui échoue en chemin n’écrit rien', async () => {
    const s = await depot();
    const avant = s.load();
    const b = brouillon(avant, budget({ automations: [] }));
    const upsert = s.upsert.bind(s);
    s.upsert = ((k: never, r: never) => {
      if (k === 'operations') throw new Error('panne inventée');
      return upsert(k, r);
    }) as never;
    expect(() => validerLeBrouillon(s, avant, b)).toThrow('panne inventée');
    expect(s.load()).toEqual(avant);
  });
  it('une catégorie retirée que des règles désignent : chaque règle comptée une fois', async () => {
    const s = await depot([regle('R', 'h', 'MARCHE', { allocation: [{ categoryId: 'c1', share: { kind: 'fixed', amount: -5 } }, { categoryId: 'c1', share: PARTS[0]! }] })]);
    const l = s.load();
    const b = nouveauBrouillon(l);
    retirerDuBrouillon(b, l, 'categories', 'c1');
    expect(dite(l, b).parties[0]!.encoreDesignees).toMatchObject([{ id: 'c1', automatismes: 1, lignes: [] }]);
  });
});

it('[niveau 1] #761 · 6, 7, #793 — une règle retirée ou changée par le budget JSON emporte sa marque « dépense ponctuelle », et l’aperçu le dit', async () => {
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

it('[niveau 1] #761 · 9 — budget rend les règles ; appliquer-budget rend la différence, les conflits et l’aperçu de l’assistant, puis écrit la même chose', async () => {
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-761-'));
  const fichier = join(dossier, 'invente.sqlite');
  const s = await LedgerStore.create({ sqlJs: SQL });
  s.upsert('categories', { id: 'c1', name: 'Jeux', nature: 'expense' });
  s.upsert('automations', { id: 'r1', selection: { labelPattern: 'PREMIER' }, action: {}, rank: 'q' });
  s.upsert('automations', { id: 'r2', name: 'Second', selection: { labelPattern: 'LUDO' }, action: { categoryId: 'c1' }, rank: 'h' });
  s.upsert('operations', { id: 'o1', accountId: MAIN_ACCOUNT_ID, date: '2026-11-02', label: 'LUDO INVENTE', normalizedLabel: 'LUDO INVENTE', amount: -900, state: 'untreated', origin: 'imported' });
  writeFileSync(fichier, s.export());
  const jouer = async (...args: string[]) => {
    let sortie = '';
    let erreur = '';
    const code = await executer(args, { cwd: dossier, sortie: (x) => (sortie += x), erreur: (x) => (erreur += x) });
    expect(code, erreur).toBe(0);
    return JSON.parse(sortie);
  };
  const lu = await jouer('budget', fichier, '--date', JOUR);
  expect(lu.budget.automations.map((a: { id: string }) => a.id)).toEqual(['r1', 'r2']);
  expect((await jouer('budget', fichier, '--section', 'categories')).budget).not.toHaveProperty('automations');

  const { format, version, automations } = lu.budget;
  const json = { format, version, automations: [{ ...automations[1], action: { categoryId: 'c1', state: 'lock' } }, automations[0]] };
  writeFileSync(join(dossier, 'budget.json'), JSON.stringify(json));
  const essai = await jouer('appliquer-budget', fichier, '--budget', join(dossier, 'budget.json'), '--date', JOUR);
  const r = brouillonDUnBudget(s.load(), json);
  const vu = resumeDeLAssistant(s.load(), r.ok ? r.brouillon : (undefined as never), JOUR);
  expect(essai.summary.difference.parts[0].modified.flatMap((m: { columns: unknown[] }) => m.columns)).toEqual(
    expect.arrayContaining([{ column: 'place', before: expect.any(Number), after: expect.any(Number) }]),
  );
  expect(JSON.stringify(essai.summary)).not.toContain('"rank"');
  expect(essai.summary.reclassifiedOperations).toHaveLength(vu.operations.length);
  expect(essai.summary.reclassifiedOperations).toMatchObject([{ operationId: 'o1', before: { state: 'untreated', parts: [] }, after: { state: 'locked', parts: [{ categoryId: 'c1', categoryName: 'Jeux' }] } }]);
  // Depuis cette lecture, le projet et le fichier ont déplacé la même règle : un conflit, dit par les places.
  writeFileSync(join(dossier, 'lecture.json'), JSON.stringify({ format, version, automations: [automations[1], automations[0]] }));
  writeFileSync(join(dossier, 'autre.json'), JSON.stringify({ format, version, automations }));
  const conflit = await jouer('appliquer-budget', fichier, '--budget', join(dossier, 'autre.json'), '--lecture', join(dossier, 'lecture.json'), '--date', JOUR);
  expect(conflit.summary.difference.conflicts).toMatchObject([{ table: 'automations', differences: { columns: [{ column: 'place' }] } }]);

  const ecrit = await jouer('appliquer-budget', fichier, '--budget', join(dossier, 'budget.json'), '--date', JOUR, '--valider', essai.proposal);
  expect(ecrit.summary).toEqual(essai.summary);
  const l = (await LedgerStore.create({ sqlJs: SQL, bytes: new Uint8Array(readFileSync(fichier)), verifier: true })).load();
  expect(automationsByRank(l).map((a) => a.id)).toEqual(['r2', 'r1']);
  expect(l.operations[0]!.state).toBe('locked');
  expect(l.subOperations.map((x) => x.categoryId)).toEqual(['c1']);
});
