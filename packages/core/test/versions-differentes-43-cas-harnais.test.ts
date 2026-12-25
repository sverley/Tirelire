/**
 * Harnais d'audit de #43 (D100), hors du registre : ce qui se refuse encore, ce qui compte, ce qui se laisse et se dit.
 * Les pertes sont dans `versions-differentes-43-harnais.test.ts`. Données inventées (D84).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from 'sql.js';
import type { Automation, LedgerStore, RowState } from '../src/index.js';
import { ancienne, chezLAncienne, DIVISEE, essayer, etat, fichier, modifie, ouvrir, paquet, poser, preparer, recente, remplir, SQL } from './versions-43-scene.js';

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
      expect(a.export(), nom).toEqual(avant);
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
