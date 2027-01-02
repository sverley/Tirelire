/**
 * Harnais d'audit de #818 (C8, D30) : un fichier de la `v0.4` s'ouvre, sans rien perdre, au cœur et à la ligne de
 * commande. Du registre : niveaux 0 et 1 ; ce que le navigateur gardait est dans `apps/web/test`, du même nom.
 * Le fichier, et ce que la `v0.4` en rendait, ont été écrits par son propre code (`version-precedente/ecrire-v0.4.mjs`).
 */
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Database } from 'sql.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { COMMANDES, executer } from '../bin/commandes.js';
import {
  FORMAT_VERSION,
  FormatRefused,
  LedgerStore,
  normalizeLabel,
  sameOperationPairs,
  sourceCategoryText,
  verifierFichier,
} from '../src/index.js';
import { fichierV04, LECTURES, lignes, LU_LE, ouvrirSql, RELEVE, sqlJs, tablesDe, viergeV04 } from './version-precedente/projet.js';

const V04 = fichierV04();
const ouvrir = (bytes: Uint8Array = V04, siteId = 'cccccccccccc') => LedgerStore.create({ sqlJs, bytes, verifier: true, siteId });

let dossier: string;
beforeEach(async () => {
  dossier = await mkdtemp(join(tmpdir(), 'reprise-818-'));
  await writeFile(join(dossier, 'v04.sqlite'), V04);
});
afterEach(() => rm(dossier, { recursive: true, force: true }));
const poser = (nom: string, contenu: Uint8Array | string) => writeFile(join(dossier, nom), contenu);
async function lancer(...args: string[]) {
  const sortie: string[] = [];
  const erreur: string[] = [];
  const code = await executer(args, { cwd: dossier, sortie: (t) => void sortie.push(t), erreur: (t) => void erreur.push(t) });
  const texte = sortie.join('\n');
  return { code, texte, erreur: erreur.join('\n'), rendu: texte.startsWith('{') ? (JSON.parse(texte) as Record<string, any>) : undefined };
}
/** Le contenu du dossier, octet par octet. */
const contenu = async () => Object.fromEntries(await Promise.all((await readdir(dossier)).sort().map(async (n) => [n, (await readFile(join(dossier, n))).toString('base64')])));
/**
 * Ce que rendait la `v0.4` se retrouve, à l'identique ; une clé de plus n'est pas un écart, ni l'ordre d'une liste, que
 * les lignes portent depuis #879 : chaque élément se compare à celui qui lui ressemble le plus. L'ordre des dates, lui, reste.
 */
const dates = (xs: unknown[]) => xs.map((x) => (x as { date?: string } | null)?.date ?? '').join(' ');
const seRetrouve = (avant: unknown, apres: unknown, ou = ''): string[] => {
  if (avant === apres) return [];
  if (typeof avant !== 'object' || typeof apres !== 'object' || !avant || !apres) return [`${ou} : ${JSON.stringify(avant)} devient ${JSON.stringify(apres)}`];
  if (Array.isArray(avant) && avant.length !== (apres as unknown[]).length) return [`${ou} : ${avant.length} devient ${(apres as unknown[]).length}`];
  if (Array.isArray(avant)) {
    if (dates(avant) !== dates(apres as unknown[])) return [`${ou} : les dates ne se suivent plus dans le même ordre`];
    const restent = [...(apres as unknown[])];
    return avant.flatMap((v, i) => {
      const lus = restent.map((x) => seRetrouve(v, x, `${ou}.${i}`));
      const proche = lus.reduce((m, e, j) => (e.length < lus[m]!.length ? j : m), 0);
      restent.splice(proche, 1);
      return lus[proche]!;
    });
  }
  return Object.entries(avant).flatMap(([k, v]) => seRetrouve(v, (apres as Record<string, unknown>)[k], `${ou}.${k}`));
};

/**
 * Les écarts qu'une règle changée depuis la `v0.4` a voulus, et elle seule (point 1) : l'ordre qui nomme sa tirelire
 * directement se lit avec elle, au lieu de « Sans tirelire » (#837) ; le geste sur un ordre gardé tel quel a changé de
 * libellé (#469).
 */
const VOULUS: Record<string, string[]> = {
  plan: ['.cards.1.recordedOrders.0.allocation.lines : 0 devient 1', '.cards.1.recordedOrders.0.allocation.unallocated : 6000 devient 0', '.cards.1.gestures.0.button : "Reprendre la proposition" devient "Revenir à la proposition"'],
};

describe('[niveau 1] #818 · point 1 — les mêmes soldes, le même plan et les mêmes opérations', () => {
  it.each(['soldes', 'plan', 'operations'] as const)('%s : ce que rendait la v0.4 se retrouve, au centime et au jour, parts et rapprochements compris', async (commande) => {
    const { source: _, ...avant } = LECTURES[commande];
    const lu = await lancer(commande, 'v04.sqlite', '--date', LU_LE);
    expect(lu.code).toBe(0);
    expect(seRetrouve(avant, lu.rendu)).toEqual(VOULUS[commande] ?? []);
  });
});

describe('[niveau 0] #818 · point 2 — chaque ligne garde son identifiant, son horloge et ses valeurs', () => {
  /** Chaque valeur du fichier d'avant qui n'est pas la même après, par table et colonne. */
  function comparer(avant: Database, apres: Database): { ecarts: Record<string, Array<{ id: unknown; avant: unknown; apres: Record<string, unknown> }>>; comptees: number } {
    const ecarts: ReturnType<typeof comparer>['ecarts'] = {};
    let comptees = 0;
    for (const table of tablesDe(avant)) {
      if (table === 'meta' || table === 'devices') continue;
      const cle = table === 'settings' ? 'key' : 'id';
      const neuves = new Map(lignes(apres, `SELECT * FROM ${table}`).map((l) => [l[cle], l]));
      for (const ancienne of lignes(avant, `SELECT * FROM ${table}`)) {
        comptees++;
        const neuve = neuves.get(ancienne[cle])!;
        expect(neuve, `${table} ${String(ancienne[cle])}`).toBeDefined();
        neuves.delete(ancienne[cle]);
        for (const [col, v] of Object.entries(ancienne)) if (neuve[col] !== v) (ecarts[`${table}.${col}`] ??= []).push({ id: ancienne[cle], avant: v, apres: neuve });
      }
      expect([...neuves.keys()], `${table} : lignes ajoutées`).toEqual([]);
    }
    return { ecarts, comptees };
  }

  it('seuls changent le report, qui devient une liste d’un report, et la catégorie de la source, qui se sépare', async () => {
    const store = await ouvrir();
    const avant = ouvrirSql(V04);
    const apres = ouvrirSql(store.export());
    const { ecarts, comptees } = comparer(avant, apres);
    expect(comptees).toBeGreaterThan(100);
    expect(Object.keys(ecarts).sort()).toEqual(['operations.suggested_category', 'tirelires.rollover']);
    for (const e of ecarts['tirelires.rollover']!) expect(JSON.parse(String(e.apres['rollover']))).toEqual([JSON.parse(String(e.avant))]);
    expect(ecarts['tirelires.rollover']!.map((e) => JSON.parse(String(e.avant)).mode).sort()).toEqual(['capped', 'none', 'unlimited']);
    for (const e of ecarts['operations.suggested_category']!) expect(`${String(e.apres['suggested_category'])} / ${String(e.apres['suggested_subcategory'])}`).toBe(e.avant);
    expect(tablesDe(apres)).not.toContain('devices');
  });

  it('ce qui se montre de la catégorie de la source reste le même, au caractère près ; à deux « / » ou sans second nom, tout reste', async () => {
    const store = await ouvrir();
    const avant = new Map(lignes(ouvrirSql(V04), 'SELECT id, suggested_category AS c FROM operations').map((l) => [l['id'], l['c'] ?? '']));
    const { operations } = store.load();
    expect(operations.filter((o) => sourceCategoryText(o) !== avant.get(o.id))).toEqual([]);
    const tenue = (c: string) => operations.find((o) => o.suggestedCategory === c)?.suggestedSubcategory;
    expect(tenue('Alimentation')).toBe('Courses');
    for (const entier of ['Logement / Loyer / charges', 'Maison / Divers / Autres', 'Culture / ']) expect(operations.some((o) => o.suggestedCategory === entier && !o.suggestedSubcategory), entier).toBe(true);
  });

  it('une ligne effacée le reste, avec son horloge', async () => {
    const apres = ouvrirSql((await ouvrir()).export());
    for (const t of ['accounts', 'operations', 'planned_flows', 'categories', 'automations', 'needs']) {
      const sql = `SELECT id, deleted_at, hlc FROM ${t} WHERE deleted_at IS NOT NULL ORDER BY id`;
      const effacees = lignes(ouvrirSql(V04), sql);
      expect(effacees.length, t).toBeGreaterThan(0);
      expect(lignes(apres, sql)).toEqual(effacees);
    }
  });

  it('le fichier converti est au format de cette version, et se rouvre sans rien reprendre', async () => {
    const store = await ouvrir();
    const octets = store.export();
    expect(lignes(ouvrirSql(octets), `SELECT value FROM meta WHERE key = 'format_version'`)).toEqual([{ value: String(FORMAT_VERSION) }]);
    const relu = await ouvrir(octets);
    expect(relu.takeover).toBeUndefined();
    expect(relu.datasetId).toBe(store.datasetId);
    expect(relu.load()).toEqual({ ...store.load(), settings: relu.load().settings });
  });
});

describe('[niveau 1] #818 · point 3 — rien n’est proposé comme la même opération', () => {
  it('les paires qui se ressemblent sont dites distinctes, et le restent après une réouverture', async () => {
    const store = await ouvrir();
    expect(store.takeover).toEqual({ pairs: 5, devices: ['aaaaaaaaaaaa', 'bbbbbbbbbbbb'] });
    expect(sameOperationPairs(store.load())).toEqual([]);
    expect(sameOperationPairs((await ouvrir(store.export())).load())).toEqual([]);
  });

  it('une paire dont « distinctes » est défait se propose de nouveau', async () => {
    const store = await ouvrir();
    const [p] = store.load().distinctPairs;
    store.remove('distinctPairs', p!.id);
    expect(sameOperationPairs(store.load()).map((s) => [s.firstId, s.secondId])).toEqual([[p!.firstOperationId, p!.secondOperationId]]);
  });

  it('une opération importée ensuite est proposée comme d’habitude', async () => {
    const store = await ouvrir();
    const jumelle = store.load().operations.find((o) => o.label === 'REMBOURSEMENT MUTUELLE')!;
    store.upsert('operations', { ...jumelle, id: 'op_neuve', date: '2026-03-11', label: 'REMBOURSEMENT DE MUTUELLE', normalizedLabel: normalizeLabel('REMBOURSEMENT DE MUTUELLE') });
    expect(sameOperationPairs(store.load()).map((s) => [s.firstId, s.secondId].sort())).toEqual([[jumelle.id, 'op_neuve'].sort()]);
  });

  it('un relevé déjà importé sous la v0.4 est reconnu en entier : rien ne s’ajoute', async () => {
    await poser('neuf.sqlite', (await ouvrir()).export());
    await poser('releve-v0.4.csv', await readFile(RELEVE));
    const { erreur } = await lancer('importer', 'neuf.sqlite', '--releve', 'releve-v0.4.csv');
    expect(erreur).toContain('0 nouvelle(s), 17 déjà connue(s)');
  });
});

describe('[niveau 0] #818 · point 9 — ce qui reste refusé, avant toute écriture', () => {
  const refus = async (octets: Uint8Array) => ouvrir(octets).then(() => undefined, (e: unknown) => (e instanceof FormatRefused ? { reason: e.reason, message: e.message } : Promise.reject(e)));
  const change = (sql: string) => fichierV04((db) => void db.run(`PRAGMA ignore_check_constraints = 1; ${sql}`));

  it.each(['10', '12', '16'])('le format %s : le message dit que cette version ouvre son format, le 19, le 18, le 17, celui des v0.5 et v0.6, et le 11, celui de la v0.4', async (version) => {
    const r = await refus(change(`UPDATE meta SET value = '${version}' WHERE key = 'format_version'`));
    expect(r?.reason).toBe('ancien');
    expect(r?.message).toContain(`cette version ouvre le format ${FORMAT_VERSION}, le 19, celui de Tirelire v0.7 en développement, le 18, celui de Tirelire v0.7 en développement, le 17, celui de Tirelire v0.5 et v0.6, et le 11, celui de Tirelire v0.4`);
  });

  it('un fichier abîmé, et un fichier plus récent', async () => {
    expect((await refus(V04.slice(0, 5000)))?.reason).toMatch(/illisible|etranger/);
    expect((await refus(change(`UPDATE meta SET value = '99' WHERE key = 'format_version'`)))?.reason).toBe('recent');
  });

  it.each([
    ['une valeur', `UPDATE operations SET state = 'classée' WHERE id = 's-especes'`, ['operations', 's-especes', 'state']],
    ['un report qui n’existait pas sous cette forme', `UPDATE tirelires SET rollover = '[{"mode":"none"}]' WHERE id = 'courses'`, ['tirelires', 'courses', 'rollover']],
    ['un genre de besoin que la v0.4 n’avait pas', `UPDATE needs SET kind = 'loan' WHERE id = 'b-sante'`, ['needs', 'b-sante', 'kind']],
    ['une colonne que la v0.4 n’avait pas', `ALTER TABLE operations ADD COLUMN suggested_subcategory TEXT`, ['operations', 'suggested_subcategory']],
    ['une clé de meta que la v0.4 n’avait pas', `INSERT INTO meta VALUES ('format_min', '11')`, ['meta', 'format_min']],
    ['une table que la v0.4 n’avait pas', `CREATE TABLE distinct_pairs (id TEXT)`, ['distinct_pairs']],
    ['un lien qui ne mène nulle part', `UPDATE sub_operations SET category_id = 'nulle-part' WHERE id = 'p-cheque'`, ['sub_operations', 'p-cheque', 'category_id']],
    ['un appareil mal écrit', `UPDATE devices SET last_seen = 'hier' WHERE id = 'aaaaaaaaaaaa'`, ['devices', 'aaaaaaaaaaaa', 'last_seen']],
  ])('un fichier au format 11 qui ne le respecte pas, %s : la table, la ligne et la colonne sont nommées', async (_quoi, sql, nommes) => {
    const r = await refus(change(sql));
    expect(r?.reason).toBe('invalide');
    for (const n of nommes) expect(r?.message).toContain(n);
  });

  it('sans la vérification entière, ce que l’application tient ne se convertit pas : il attend un geste', async () => {
    await expect(LedgerStore.create({ sqlJs, bytes: V04 })).rejects.toMatchObject({ reason: 'a-reprendre' });
  });
});

describe('[niveau 1] #818 · point 11 — la ligne de commande lit un fichier de la v0.4', () => {
  it('« verifier-fichier » dit qu’il s’ouvre, et qu’il vient de la version précédente', async () => {
    expect(await verifierFichier(V04, { sqlJs })).toMatchObject({ ouvre: true, previous: true });
    const { code, texte } = await lancer('verifier-fichier', 'v04.sqlite');
    expect(code).toBe(0);
    expect(texte).toContain('s’ouvre. Il est au format 11, celui de Tirelire v0.4');
  });

  it('chaque lecture le dit sur la sortie d’erreur, et n’écrit rien ; ce que la v0.4 gardait à côté n’en empêche aucune', async () => {
    await poser('v04.sqlite.instance.json', JSON.stringify({ format: 'tirelire-instance', version: 11, fichier: 'une empreinte', instance: { siteId: 'aaaaaaaaaaaa', lastHlc: '1773993737000:0000:aaaaaaaaaaaa', knowledge: { aaaaaaaaaaaa: '1773993737000:0000:aaaaaaaaaaaa' }, peers: {}, local: {} } }));
    const avant = await contenu();
    for (const args of [['soldes'], ['plan'], ['operations'], ['alertes'], ['bilan'], ['reglages'], ['comptes']]) {
      const r = await lancer(args[0]!, 'v04.sqlite', ...args.slice(1));
      expect(r.code, `${args[0]} : ${r.erreur}`).toBe(0);
      expect(r.erreur, args[0]).toContain('est au format 11, celui de Tirelire v0.4');
      expect(r.rendu, args[0]).toBeDefined();
    }
    expect(await contenu()).toEqual(avant);
  });
});

describe('[niveau 0] #818 · point 12 — écrire dans un fichier de la v0.4 est refusé ; il se convertit par un nouveau fichier', () => {
  it('la commande dit comment le convertir, et n’écrit rien, dedans ni à côté', async () => {
    const avant = await contenu();
    for (const args of [['regler', 'v04.sqlite', '--jour', '12'], ['sauvegarder', 'v04.sqlite'], ['remplacer-donnees', 'v04.sqlite', '--par-exemple']]) {
      const r = await lancer(...args);
      expect(r.code, args[0]).toBe(1);
      expect(r.erreur, args[0]).toContain('remplacer-donnees');
      expect(r.erreur, args[0]).toContain('--par-fichier v04.sqlite');
      expect(r.texte, args[0]).toBe('');
    }
    expect(await contenu()).toEqual(avant);
  });

  it('aucune des commandes qui écrivent n’y écrit, ni à côté', async () => {
    const essais = COMMANDES.flatMap((c) => (c.ecrit ? [{ nom: c.nom, essai: c.ecrit.essai }] : []));
    expect(essais.length).toBeGreaterThan(20);
    for (const { nom, essai } of essais) {
      const args = await essai(dossier).catch(() => []); // certains essais se tirent d'un fichier qui se laisse écrire
      const avant = await contenu();
      const r = await lancer(nom, 'v04.sqlite', ...args);
      expect(r.code, `${nom} : ${r.texte}`).toBe(1);
      expect(r.erreur, nom).toContain('Convertissez-le dans un autre fichier');
      expect(await contenu(), nom).toEqual(avant);
    }
  });

  it('« remplacer-donnees » propose, en disant qu’elle convertit et combien de paires elle dit distinctes, puis écrit ; la source ne change pas', async () => {
    const source = (await contenu())['v04.sqlite'];
    const commande = ['remplacer-donnees', 'neuf.sqlite', '--par-fichier', 'v04.sqlite'];
    const propose = await lancer(...commande);
    expect(propose.code).toBe(0);
    expect(propose.rendu).toMatchObject({ written: false, converted: { from: 11, distinctPairs: 5 } });
    expect(propose.rendu!['converted'].message).toContain('5 paires d’opérations');
    expect(Object.keys(await contenu())).toEqual(['v04.sqlite']);
    const ecrit = await lancer(...commande, '--valider', propose.rendu!['proposal']);
    expect(ecrit.code, ecrit.erreur).toBe(0);
    expect(ecrit.rendu).toMatchObject({ written: true });
    expect((await contenu())['v04.sqlite']).toBe(source);
    const relu = await lancer('soldes', 'neuf.sqlite', '--date', LU_LE);
    expect(relu.erreur).toBe('');
    const { source: _, ...avant } = LECTURES.soldes;
    expect(seRetrouve(avant, relu.rendu)).toEqual([]);
    expect((await lancer('regler', 'neuf.sqlite', '--jour', '12')).code).toBe(0);
  });

  it('un fichier vierge de la v0.4 se lit aussi', async () => {
    expect((await ouvrir(viergeV04())).isBlank()).toBe(true);
  });
});

// Version volontairement cassée du besoin : la reprise laisse une opération derrière elle.
describe('[niveau 1] #818 · témoin', () => {
  it.fails('témoin rouge · une reprise qui perd une opération de la version précédente', async () => {
    await poser('v04.sqlite', fichierV04((db) => void db.run(`DELETE FROM operations WHERE label = 'REMBOURSEMENT MUTUELLE'`)));
    const { source: _, ...avant } = LECTURES.operations;
    expect(seRetrouve(avant, (await lancer('operations', 'v04.sqlite', '--date', LU_LE)).rendu)).toEqual([]);
  });
});
