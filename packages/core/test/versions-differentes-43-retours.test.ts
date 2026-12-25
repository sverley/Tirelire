/**
 * #43, retours de l'audit : ce que porte une part ou un élément de liste venu d'une version plus récente ne se perd ni ne
 * change de place, et ce qu'un geste laisse se compte. Données inventées (D84).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { LedgerStore } from '../src/index.js';
import { ancienne, chezLAncienne, DIVISEE, etat, fichier, ligne, modifie, ouvrir, poser, preparer, recente, remplir, SQL } from './versions-43-scene.js';

beforeAll(preparer, 60_000);

const operation = (id: string, plus: Record<string, unknown> = {}) => ({ id, accountId: 'acc-principal', origin: 'imported', date: '2026-01-05', label: id.toUpperCase(), normalizedLabel: id.toUpperCase(), amount: -3000, state: 'reconciled', ...plus });
const parts = (s: LedgerStore, op: string) =>
  etat(s).filter((x) => x.t === 'sub_operations' && x.v['operation_id'] === op && !x.v['deleted_at']).map((x) => [x.v['category_id'] ?? null, x.v['person_id'] ?? null, JSON.parse(x.v['share'] as string).kind]).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
/** Ce que la récente écrit, tel que l'ancienne le reçoit. */
async function recu(ecrire: (r: LedgerStore) => void): Promise<LedgerStore> {
  const r = await ouvrir(recente);
  remplir(r);
  r.remove('automations', 'auto');
  r.remove('operations', 'op-simple');
  r.remove('operations', DIVISEE);
  poser(r, 'categories', { id: 'autre', name: 'Loisirs', nature: 'expense' });
  ecrire(r);
  const a = await ouvrir(ancienne);
  await fichier([r, recente], [a, ancienne]);
  return a;
}

describe('[niveau 4] #43 · retour 1. Une part qui prend l’identifiant d’une autre porte ce qu’elle recopie', () => {
  /** `une`, ventilée par `source`, rapprochée par `x`, que la règle « x » classe en une part. */
  const rapprochee = (source: Array<Record<string, unknown>>, deX: Record<string, unknown> = {}) =>
    recu((r) => {
      poser(r, 'operations', operation('une'));
      source.forEach((p, i) => poser(r, 'subOperations', { id: `u-${i}`, operationId: 'une', ...p }));
      poser(r, 'operations', operation('x', { resumedOperationId: 'une' }));
      poser(r, 'subOperations', { id: 'x-0', operationId: 'x', categoryId: 'autre', share: { kind: 'variable' }, ...deX });
      poser(r, 'automations', { id: 'regle', selection: { labelPattern: '^X$' }, rank: 'm', action: { categoryId: 'autre' } });
    });
  const retirer = (a: LedgerStore) => {
    const g = ancienne.coeur.removeAutomation(a.load(), 'regle');
    if (!g.ok) throw new Error(g.message);
    ancienne.coeur.writeEcriture(a, g.ecriture);
  };

  it('retirer un automatisme rend à l’opération les deux parts de sa source, chacune avec sa personne', async () => {
    const a = await rapprochee([{ categoryId: 'cat', share: { kind: 'fixed', amount: -2500 }, personId: 'p1' }, { categoryId: 'cat', share: { kind: 'variable' }, personId: 'p2' }]);
    retirer(a);
    expect(parts(a, 'x')).toEqual([['cat', 'p1', 'fixed'], ['cat', 'p2', 'variable']]);
    expect(parts(a, 'x')).toEqual(parts(a, 'une'));
    expect(a.laissees.size).toBe(0);
  });

  it('la source ne diffère que par la personne : elle revient aussi', async () => {
    const a = await rapprochee([{ categoryId: 'autre', share: { kind: 'variable' }, personId: 'p1' }]);
    retirer(a);
    expect(parts(a, 'x')).toEqual([['autre', 'p1', 'variable']]);
  });

  it('la part remplacée porte une autre personne : l’opération reste telle quelle, et se compte', async () => {
    const a = await rapprochee([{ categoryId: 'cat', share: { kind: 'variable' }, personId: 'p1' }], { personId: 'p2' });
    const avant = etat(a).filter((x) => x.v['operation_id'] === 'x');
    retirer(a);
    expect(etat(a).filter((x) => x.v['operation_id'] === 'x')).toEqual(avant);
    expect([...a.laissees]).toEqual(['x']);
  });

  it('au dépôt : une part vivante prend l’inconnu de celle qu’elle recopie, garde le sien si le geste n’en dit rien, et ne le perd pas dans une ventilation protégée', async () => {
    const a = await rapprochee([{ categoryId: 'cat', share: { kind: 'variable' }, personId: 'p1' }]);
    const x = () => a.load().subOperations.find((s) => s.id === 'x-0')!;
    a.upsert('subOperations', { ...x(), fromNewer: { person_id: 'p1' } });
    expect(ligne(a, 'sub_operations', 'x-0').v['person_id']).toBe('p1');
    const { fromNewer: _, ...sans } = x();
    a.upsert('subOperations', { ...sans, categoryId: 'cat' });
    expect(ligne(a, 'sub_operations', 'x-0').v).toMatchObject({ person_id: 'p1', category_id: 'cat' });
    expect(() => a.upsert('subOperations', { ...x(), fromNewer: { person_id: 'p2' } })).toThrow(/version plus récente/);
    expect(ligne(a, 'sub_operations', 'x-0').v['person_id']).toBe('p1');
  });

  it('« même opération », puis un automatisme qui corrige la catégorie : la personne de la part recopiée reste', async () => {
    const a = await recu((r) => {
      poser(r, 'operations', operation('la', { date: '2026-01-06', label: 'MARCHE FICTIF 12', normalizedLabel: 'MARCHE FICTIF 12' }));
      poser(r, 'subOperations', { id: 'la-0', operationId: 'la', categoryId: 'cat', share: { kind: 'variable' }, personId: 'p1' });
      poser(r, 'operations', operation('neuve', { label: 'MARCHE FICTIF', normalizedLabel: 'MARCHE FICTIF', state: 'untreated' }));
      poser(r, 'automations', { id: 'regle', selection: { labelPattern: '^MARCHE FICTIF$' }, rank: 'm', action: { categoryId: 'autre' } });
    });
    const g = ancienne.coeur.acceptSamePair(a.load(), 'la', 'neuve');
    if (!g.ok) throw new Error(g.message);
    expect(g.headId).toBe('neuve');
    ancienne.coeur.writeEcriture(a, g.patch);
    expect(parts(a, 'neuve')).toEqual([['autre', 'p1', 'variable']]);
  });

  it('la saisie d’une charge à matelas, dont une part porte une personne, se recopie avec elle au lieu de se recalculer du flux', async () => {
    const a = await recu((r) => {
      poser(r, 'needs', { id: 'matelas', tirelireId: 'tir', name: 'Matelas', kind: 'buffer', amount: 12000, periodicity: { unit: 'month', interval: 12, anchorDate: '2026-01-01' }, priority: 9 });
      poser(r, 'plannedFlows', { id: 'charge', name: 'Eau', kind: 'fixedCharge', amount: -2000, accountId: 'acc-principal', bufferTirelireId: 'tir', periodicity: { unit: 'month', interval: 1, anchorDate: '2026-01-05' }, dateWindowDays: 3, action: { categoryId: 'cat' } });
    });
    const c = ancienne.coeur;
    c.writeEcriture(a, c.correctPlannedOperation(a.load(), 'charge', '2026-01-05', -2000, '2026-01-05'));
    const saisie = a.load().operations.find((o) => o.origin === 'manual')!;
    const part = a.load().subOperations.find((s) => s.operationId === saisie.id)!;
    a.upsert('subOperations', { ...part, fromNewer: { person_id: 'p1' } });
    poser(a, 'operations', operation('banque', { state: 'untreated' }));
    c.writeEcriture(a, c.resumeEntry(a.load(), 'banque', saisie.id));
    expect(parts(a, 'banque')).toEqual(parts(a, saisie.id));
    expect(parts(a, 'banque').map((p) => p[1])).toEqual(['p1']);
  });
});

describe('[niveau 4] #43 · retour 2. Deux éléments de même catégorie', () => {
  it('retirer ou déplacer le premier laisse au second sa personne ; deux éléments changés se suivent dans l’ordre', async () => {
    const a = await chezLAncienne();
    const auto = a.load().automations.find((x) => x.id === 'auto')!;
    const [quarante, reste] = auto.action.allocation! as [never, never];
    const personnes = (allocation: unknown[]) => {
      a.upsert('automations', { ...auto, action: { allocation } } as never);
      return (JSON.parse(ligne(a, 'automations', 'auto').v['action'] as string) as { allocation: Array<{ personId?: string }> }).allocation.map((x) => x.personId);
    };
    expect(personnes([reste, quarante])).toEqual(['p2', 'p1']);
    expect(personnes([quarante, reste])).toEqual(['p1', 'p2']);
    expect(personnes([{ categoryId: 'cat', share: { kind: 'percent', pct: 10 } }, { categoryId: 'cat', share: { kind: 'percent', pct: 20 } }])).toEqual(['p1', 'p2']);
    expect(personnes([quarante, reste])).toEqual(['p1', 'p2']);
    expect(personnes([{ categoryId: 'cat', share: { kind: 'percent', pct: 10 } }, reste])).toEqual(['p1', 'p2']);
    expect(personnes([reste])).toEqual(['p2']);
  });
});

describe('[niveau 4] #43 · retours 3 et 4. Ce qui se laisse se compte', () => {
  it('relier une catégorie laisse la ventilation protégée à laquelle il faudrait une part, fait le reste, et ne la compte pas', async () => {
    const a = await recu((r) => {
      for (const id of ['protegee', 'libre', 'entiere']) poser(r, 'operations', operation(id));
      poser(r, 'subOperations', { id: 'niveau', operationId: 'protegee', categoryId: 'autre', share: { kind: 'variable' }, personId: 'p1' });
      poser(r, 'subOperations', { id: 'dedans', operationId: 'protegee', parentId: 'niveau', tirelireId: 'tir', share: { kind: 'fixed', amount: -1000 } });
      poser(r, 'subOperations', { id: 'libre-0', operationId: 'libre', categoryId: 'autre', share: { kind: 'variable' } });
      poser(r, 'subOperations', { id: 'entiere-0', operationId: 'entiere', categoryId: 'autre', share: { kind: 'variable' }, personId: 'p2' });
    });
    const avant = etat(a).filter((x) => x.id === 'protegee' || x.v['operation_id'] === 'protegee');
    let n = 0;
    const lier = (past: boolean) => ancienne.coeur.linkCategories(a.load(), '2026-01-20', { tirelireId: 'tir', categoryIds: ['autre'], past }, () => `neuf-${n++}`);
    expect(lier(false)).toMatchObject({ ok: true, count: 0, left: 3 });
    const lien = lier(true);
    if (!lien.ok) throw new Error(lien.message);
    expect(lien).toMatchObject({ count: 2, total: 6000, left: 0, ecriture: { protegees: ['protegee'] } });
    expect(lien.parts.map((p) => p.operationId).sort()).toEqual(['entiere', 'libre']);
    ancienne.coeur.writeEcriture(a, lien.ecriture);
    expect(etat(a).filter((x) => x.id === 'protegee' || x.v['operation_id'] === 'protegee')).toEqual(avant);
    expect(a.load().categories.find((c) => c.id === 'autre')!.tirelireId).toBe('tir');
    expect(a.load().subOperations.filter((s) => s.tirelireId === 'tir').map((s) => s.id).sort()).toEqual(['dedans', 'entiere-0', 'libre-0']);
    expect([...a.laissees]).toEqual(['protegee']);
  });

  it('un accord « même opération », seul ou groupé, compte ce que l’automatisme laisse', async () => {
    for (const groupe of [false, true]) {
      const a = await chezLAncienne();
      a.remove('operations', 'op-simple');
      poser(a, 'operations', operation('double', { date: '2026-01-04', label: 'ACHAT FICTIF', normalizedLabel: 'ACHAT FICTIF', state: 'untreated' }));
      const l = a.load();
      const g = groupe ? ancienne.coeur.acceptSamePairs(l, [[DIVISEE, 'double']]) : ancienne.coeur.acceptSamePair(l, DIVISEE, 'double');
      if (!g.ok) throw new Error(g.message);
      ancienne.coeur.writeEcriture(a, g.patch);
      expect(parts(a, 'double').map((p) => p[1]).sort()).toEqual(['p1', 'p2']);
      expect([...a.laissees]).toEqual(['double']);
    }
  });
});

describe('[niveau 4] #43 · retour 5. Un réglage gardé et invalide', () => {
  it('se dit avec sa table, sa ligne et sa colonne', async () => {
    const a = await ouvrir(ancienne);
    const octets = modifie(a, (db) => db.run(`INSERT INTO extra_rows ("table", id, data, hlc) VALUES ('settings', 'periodStartDay', '{"value":"\\"x\\""}', '1788000000000:0000:recente')`));
    const verdict = await ancienne.coeur.verifierFichier(octets, { sqlJs: SQL });
    expect(verdict).toMatchObject({ ouvre: true, gardees: [{ table: 'settings', id: 'periodStartDay', colonne: 'value' }] });
  });
});
