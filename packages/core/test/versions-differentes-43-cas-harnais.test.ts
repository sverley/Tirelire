/**
 * Harnais d'audit de #43 (D100), hors du registre : ce qui se refuse encore, ce qui compte, ce qui se laisse et se dit.
 * Les pertes sont dans `versions-differentes-43-harnais.test.ts`. Données inventées (D84).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from 'sql.js';
import { acceptTransferSplit, applyPatchToLedger, leaveTransferUnallocated, readAlerts, transferSplits, type Automation, type Ledger, type LedgerStore, type RowState, type SubOperation } from '../src/index.js';
import { memeStructure, MESSAGE_PROTEGEE, ventilationsProtegees } from '../src/protection.js';
import { ancienne, chezLAncienne, DIVISEE, essayer, etat, fichier, modifie, operation, ouvrir, paquet, parts, poser, preparer, recente, recu, remplir, SQL } from './versions-43-scene.js';
import { livre, op } from './virement-cumule-817.js';

beforeAll(preparer, 60_000);

describe('[niveau 2] #43 · 6 et 8. Ce qui se refuse encore', () => {
  it('6. une valeur connue invalide, siteId, meta, extra_rows et une colonne extra se refusent sans rien écrire', async () => {
    const r = await ouvrir(recente);
    remplir(r);
    const bundle = recente.coeur.exportBundle(r);
    const a = await ouvrir(ancienne);
    const avant = a.export();
    const cat = bundle.rows.find((x) => x.t === 'categories')!;
    const mauvaises: Array<[string, RowState]> = [
      ['valeur invalide', { ...cat, v: { ...cat.v, nature: 'autre', inconnue: 1 } }],
      ['siteId', { t: 'settings', id: 'siteId', hlc: cat.hlc, v: { value: '"x"' } }],
      ['meta', { t: 'meta', id: 'cle', hlc: cat.hlc, v: { value: 'x' } }],
      ['extra_rows', { t: 'extra_rows', id: 'x', hlc: cat.hlc, v: { data: '{}' } }],
      ['extra', { ...cat, v: { ...cat.v, extra: '{}' } }],
      ['champ JSON connu invalide', (() => { const x = bundle.rows.find((y) => y.t === 'automations')!; return { ...x, v: { ...x.v, action: JSON.stringify({ personId: 'p1', categoryId: 3 }) } }; })()],
    ];
    for (const [nom, mauvaise] of mauvaises) {
      expect((await essayer(() => ancienne.coeur.importBundle(a, { ...bundle, rows: [...bundle.rows, mauvaise] })))?.name, nom).toBe('FormatRefused');
      // D'un seul coup : « toEqual » les compare un à un, une demi-seconde par cas.
      expect(Buffer.compare(a.export(), avant), nom).toBe(0);
    }
    expect(ancienne.coeur.importBundle(a, bundle).applied).toBe(bundle.rows.length);
  });

  it('8. un nom inconnu dans un fichier de sa version, hors de ce qui se garde, est refusé en le nommant', async () => {
    const a = await ouvrir(ancienne);
    a.upsert('categories', { id: 'cat', name: 'Courses', nature: 'expense' });
    a.upsert('automations', { id: 'auto', selection: { labelPattern: 'X' }, rank: 'm', action: { categoryId: 'cat' } } as Automation);
    const cas: Array<[string, (db: Database) => void]> = [
      ['persons', (db) => db.run('CREATE TABLE persons (id TEXT, name TEXT, hlc TEXT)')],
      ['person_id', (db) => db.run('ALTER TABLE accounts ADD COLUMN person_id TEXT')],
      ['datasetName', (db) => db.run("INSERT INTO settings (key, value, hlc) VALUES ('datasetName', '\"x\"', '')")],
      ['cle_a_venir', (db) => db.run("INSERT INTO meta VALUES ('cle_a_venir', 'x')")],
      ['personId', (db) => db.run(`UPDATE automations SET action = '{"categoryId":"cat","personId":"p1"}'`)],
    ];
    for (const [nom, f] of cas) {
      const verdict = await ancienne.coeur.verifierFichier(modifie(a, f), { sqlJs: SQL });
      expect(verdict.ouvre, nom).toBe(false);
      expect(JSON.stringify(verdict), nom).toContain(nom);
      // Une version plus récente refuse de même le fichier d'une plus ancienne.
      if (nom === 'cle_a_venir') expect((await recente.coeur.verifierFichier(modifie(a, f), { sqlJs: SQL })).ouvre).toBe(false);
    }
  });
});

describe('[niveau 2] #43 · 12. L’inconnu compte', () => {
  it('12. l’inconnu compte dans ce que l’instance sait, dans le conflit et dans « vierge »', async () => {
    const r = await ouvrir(recente);
    poser(r, 'persons', { id: 'p1', name: 'Alix' });
    const a = await ouvrir(ancienne);
    const b = await ouvrir(ancienne);
    expect(a.isBlank()).toBe(true);
    await fichier([r, recente], [a, ancienne]);
    await fichier([r, recente], [b, ancienne]);
    expect(a.isBlank()).toBe(false);
    expect(a.getKnowledge()).toEqual(r.getKnowledge());
    const r2 = await ouvrir(recente);
    await fichier([a, ancienne], [r2, recente]);
    poser(r, 'persons', { id: 'p1', name: 'Alix R.' });
    poser(r2, 'persons', { id: 'p1', name: 'Alex' });
    await ancienne.coeur.receiveBundleFile(a, await paquet(r, recente));
    const { conflicts } = await ancienne.coeur.receiveBundleFile(a, await paquet(r2, recente));
    expect(conflicts).toHaveLength(1);
    expect(ancienne.coeur.conflictName(conflicts[0]!)).toBe('Alex');
    expect(ancienne.coeur.conflictDifferences(conflicts[0]!)).toEqual({ columns: [{ column: 'name', kept: 'Alex', discarded: 'Alix R.' }] });
  });
});

describe('[niveau 2] #43 · 11. Ce qui se laisse et se compte', () => {
  it('11. automatismes et action groupée laissent l’opération telle quelle, font le reste, et le comptent', async () => {
    const a = await chezLAncienne();
    const c = ancienne.coeur;
    const sienne = (s: LedgerStore) => etat(s).filter((x) => x.id === DIVISEE || x.v['operation_id'] === DIVISEE);
    const avant = sienne(a);
    // La règle poserait deux parts, sur les deux opérations.
    c.writeEcriture(a, c.applyAutomations(a.load()));
    expect(sienne(a)).toEqual(avant);
    expect([...a.laissees]).toEqual([DIVISEE]);
    expect(c.direLaissees(a.laissees.size)).toMatch(/^1 opération laissée telle quelle/);
    expect(a.load().subOperations.filter((s) => s.operationId === 'op-simple' && !s.deletedAt)).toHaveLength(2);
    expect(c.previewAutomations(a.load()).filter((d) => d.leftAsIs).map((d) => d.operation.id)).toEqual([DIVISEE]);
    a.laissees.clear();
    c.writeEcriture(a, c.applyBulkAction(a.load(), [DIVISEE, 'op-simple'], { tirelireId: 'tir', state: 'lock' }));
    expect(sienne(a)).toEqual(avant);
    expect([...a.laissees]).toEqual([DIVISEE]);
    expect(a.load().operations.find((o) => o.id === 'op-simple')!.state).toBe('locked');
  });

  it('11. un import laisse la ventilation protégée, classe le reste, et compte ce qu’il a laissé ; « même opération » en garde l’inconnu', async () => {
    const a = await chezLAncienne();
    const importee = (id: string) => ({ id, accountId: 'acc-principal', origin: 'imported', date: '2026-01-06', label: 'ACHAT', normalizedLabel: 'ACHAT', amount: -3000, state: 'untreated' });
    const e = { accounts: [], operations: [importee('neuve'), importee('double')], resumptions: [{ operationId: 'double', resumedOperationId: DIVISEE }], from: '2026-01-01', to: '2026-01-31' };
    const avant = etat(a).filter((x) => x.v['operation_id'] === DIVISEE);
    ancienne.coeur.ecrireImport(a, e as never);
    const parts = (id: string) => etat(a).filter((x) => x.v['operation_id'] === id && !x.v['deleted_at']);
    expect(etat(a).filter((x) => x.v['operation_id'] === DIVISEE)).toEqual(avant);
    expect(parts('double').map((x) => x.v['person_id']).sort()).toEqual(['p1', 'p2']);
    expect(parts('neuve')).toHaveLength(2);
    expect([...a.laissees]).toEqual(['double']);
  });
});

describe('[niveau 2] #43 · 11. Relier une catégorie et « même opération » comptent ce qu’ils laissent', () => {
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

// La répartition d'un virement (#817) : l'exemple de l'issue, une part portant ce que cette version ne comprend pas.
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

describe('[niveau 2] #43 · 11. répartir un virement dont la ventilation est protégée', () => {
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
