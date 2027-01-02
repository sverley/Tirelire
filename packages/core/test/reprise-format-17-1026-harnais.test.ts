/**
 * Harnais d'audit de #1026, composé parmi les tests du codeur : un fichier au format 17 se reprend sans perte (D30), ses paquets se refusent, et le libellé de l'utilisateur
 * se synchronise (I8, D58). Les références des formats et les deux instances sont inventées (D84, D108).
 */
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import * as coeur from '../src/index.js';
import { FORMAT_VERSION, labelOperations, LedgerStore, writeEcriture, type LedgerStore as Store } from '../src/index.js';
import { auFormat17 } from './format-17-essai.js';
import { fichierDe, lignesDe } from './formats-publies/verifier.js';
import { aCote, dansSonJeu, rejoint, relie } from './jeu-d-essai.js';
import { Salon, signe } from './salon-d-essai.js';
import { fichierV04 } from './version-precedente/projet.js';
import { direct, essayer, etat, fichier, relais } from './versions-43-scene.js';
import { version, type Version } from './versions-simulees.js';

const SQL = await initSqlJs();
const ICI = { coeur } as unknown as Version;
const DIX_SEPT = 'au format 17, celui de Tirelire v0.5 et v0.6';
const reference = fichierDe(SQL, 17);
const ouvrir = (bytes: Uint8Array, instance?: coeur.InstanceState) => LedgerStore.create({ sqlJs: SQL, bytes, verifier: true, ...(instance ? { instance } : {}) });
/** Les lignes d'un fichier, sans les colonnes des formats 18 et 20. */
const lignes = (octets: Uint8Array) => Object.fromEntries(Object.entries(lignesDe(SQL, octets)).map(([t, ls]) => [t, Object.fromEntries(Object.entries(ls).map(([id, l]) => { const { user_label: _, suggested_tags: _t, check_number: _c, ...r } = l as Record<string, unknown>; return [id, r]; }))]));
const renommer = (s: Store, id: string, label: string | null) => {
  const r = labelOperations(s.load(), { operationIds: [id], label });
  if (!r.ok) throw new Error(r.message);
  writeEcriture(s, r.ecriture);
};
/** L'identité du jeu que porte un fichier, sans l'ouvrir. */
const identite = (octets: Uint8Array) => {
  const db = new SQL.Database(octets);
  const lue = db.exec("SELECT value FROM meta WHERE key = 'dataset_id'")[0]?.values[0]?.[0];
  db.close();
  return typeof lue === 'string' && lue ? lue : expect.unreachable('un jeu sans identité');
};
const libelle = (s: Store, id: string) => s.load().operations.find((o) => o.id === id)?.userLabel;
const nomDe = (s: Store, categorie: string) => s.load().categories.find((c) => c.id === categorie)?.name;

function atelier(fichiers: Record<string, Uint8Array>) {
  const cwd = mkdtempSync(join(tmpdir(), 'reprise-1026-'));
  for (const [n, o] of Object.entries(fichiers)) writeFileSync(join(cwd, n), o);
  const jouer = async (...args: string[]) => {
    let [sortie, erreur] = ['', ''];
    const code = await executer(args, { cwd, sortie: (t) => void (sortie += t), erreur: (t) => void (erreur += t) });
    return { code, sortie, erreur };
  };
  return { cwd, jouer, lire: (n: string) => new Uint8Array(readFileSync(join(cwd, n))) };
}

describe('[niveau 0] #1026 · 2. la reprise du format 17', () => {
  it('le cœur : les mêmes lignes et la même identité du jeu, aucun libellé, aucune paire, aucun avis du format 11', async () => {
    const s = await ouvrir(reference);
    expect(s.convertedFrom).toEqual({ format: 17, release: 'v0.5 et v0.6' });
    expect(s.takeover).toBeUndefined();
    expect(lignes(s.export())).toEqual(lignes(reference));
    expect(identite(s.export())).toBe(identite(reference));
    expect(s.formatMin).toBe(FORMAT_VERSION);
    expect(s.load().operations.every((o) => o.userLabel === undefined)).toBe(true);
    const db = new SQL.Database(s.export());
    expect(db.exec("SELECT value FROM meta WHERE key = 'format_version'")[0]!.values).toEqual([[String(FORMAT_VERSION)]]);
    db.close();
    expect((await ouvrir(s.export())).convertedFrom).toBeUndefined();
  });

  it('[niveau 1] la ligne de commande : lu sans être modifié, nommé par son numéro, converti dans un autre fichier', async () => {
    const a = atelier({ 'avant.sqlite': reference });
    expect((await a.jouer('verifier-fichier', 'avant.sqlite')).sortie).toContain(`avant.sqlite : s’ouvre. Il est ${DIX_SEPT}`);
    const lu = await a.jouer('soldes', 'avant.sqlite');
    expect([lu.code, lu.erreur]).toEqual([0, expect.stringContaining(`avant.sqlite est ${DIX_SEPT} : il se lit repris au format ${FORMAT_VERSION}`)]);
    const refus = await a.jouer('regler', 'avant.sqlite', '--jour', '12');
    expect([refus.code, refus.erreur]).toEqual([1, expect.stringContaining('n’écrit ni dedans, ni à côté')]);
    expect(readdirSync(a.cwd)).toEqual(['avant.sqlite']);
    const p = await a.jouer('remplacer-donnees', 'neuf.sqlite', '--par-fichier', 'avant.sqlite');
    const { proposal, converted } = JSON.parse(p.sortie);
    expect(converted).toMatchObject({ from: 17, message: expect.stringContaining(DIX_SEPT) });
    expect(JSON.stringify(converted)).not.toMatch(/format 11|v0\.4/);
    expect((await a.jouer('remplacer-donnees', 'neuf.sqlite', '--par-fichier', 'avant.sqlite', '--valider', proposal)).code).toBe(0);
    expect(a.lire('avant.sqlite')).toEqual(new Uint8Array(reference));
    expect(lignes(a.lire('neuf.sqlite'))).toEqual(lignes(reference));
    expect(identite(a.lire('neuf.sqlite'))).toBe(identite(reference));
    expect((await ouvrir(a.lire('neuf.sqlite'))).convertedFrom).toBeUndefined();
  });

  it('un fichier au format 17 qui ne le respecte pas est refusé en le nommant ; le 11 se reprend encore, 12 à 16 non', async () => {
    const mauvais = fichierDe(SQL, 17, (db) => void db.run("PRAGMA ignore_check_constraints = 1; UPDATE operations SET state = 'autre' WHERE label = 'REMBOURSEMENT MUTUELLE'"));
    await expect(ouvrir(mauvais)).rejects.toThrow(/operations/);
    expect((await ouvrir(fichierV04())).convertedFrom?.format).toBe(11);
    for (const n of [12, 13, 14, 15, 16]) await expect(ouvrir(fichierDe(SQL, 17, (db) => void db.run(`UPDATE meta SET value = '${n}' WHERE key LIKE 'format_%'`)))).rejects.toMatchObject({ reason: 'ancien' });
  });

  it('deux appareils d’un même groupe, repris chacun de son côté, se synchronisent sans nouvelle invitation, et rien ne se perd', async () => {
    for (const voie of [direct, fichier, relais()]) {
      const a = dansSonJeu(await ouvrir(reference));
      const b = rejoint(a, await LedgerStore.create({ sqlJs: SQL }));
      await fichier([a, ICI], [b, ICI]);
      const [ra, rb] = await Promise.all([a, b].map((s) => ouvrir(auFormat17(SQL, s), s.instanceState())));
      for (const [avant, apres] of [[a, ra!], [b, rb!]] as const) {
        expect(apres.convertedFrom?.format).toBe(17);
        expect(aCote(apres)).toEqual(aCote(avant));
        expect(lignes(apres.export())).toEqual(lignes(avant.export()));
      }
      const id = ra!.load().operations.find((o) => o.origin === 'imported')!.id;
      renommer(ra!, id, 'Renommée ici');
      rb!.upsert('categories', { id: 'la-bas', name: 'Écrite là-bas', nature: 'expense' });
      expect((await voie([ra!, ICI], [rb!, ICI])).conflicts).toEqual([]);
      expect(etat(ra!)).toEqual(etat(rb!));
      expect(libelle(rb!, id)).toBe('Renommée ici');
      expect(ra!.load().categories.some((c) => c.id === 'la-bas')).toBe(true);
    }
  });

  it('ce qui attendait au relais au format 17 se passe, puis se redemande : un appareil qui ne l’avait pas lu ne perd rien', async () => {
    const a = dansSonJeu(await ouvrir(reference));
    const b = rejoint(a, await LedgerStore.create({ sqlJs: SQL }));
    const salon = new Salon();
    for (let i = 0; i < 3; i++) for (const s of [a, b]) (salon.lire(s), salon.deposer(s));
    a.upsert('categories', { id: 'pas-lue', name: 'Déposée, pas lue', nature: 'expense' });
    salon.deposer(a);
    b.upsert('categories', { id: 'pas-deposee', name: 'Pas encore déposée', nature: 'expense' });
    // Tout ce que le salon garde est du format 17 ; chacun est repris, et croit savoir ce qu'il a déposé.
    for (const d of salon.depots) Object.assign(d.message, { version: 17, min: 17 });
    const [ra, rb] = await Promise.all([a, b].map((s) => ouvrir(auFormat17(SQL, s), s.instanceState())));
    expect(salon.lire(rb!)).toMatchObject({ applied: 0, tooRecent: false });
    expect(nomDe(rb!, 'pas-lue')).toBeUndefined();
    salon.deposer(rb!);
    for (let i = 0; i < 3; i++) for (const s of [ra!, rb!]) (salon.lire(s), salon.deposer(s));
    expect(etat(ra!)).toEqual(etat(rb!));
    for (const id of ['pas-lue', 'pas-deposee']) expect(nomDe(rb!, id), id).toBeDefined();
  });

  it('ce que l’appareil tenait au format 17 se reprend même quand un lien reste à recevoir d’un autre', async () => {
    const s = dansSonJeu(await ouvrir(reference));
    s.upsert('subOperations', { id: 'part-orpheline', operationId: 'op-pas-encore-recue', share: { kind: 'variable' } });
    const octets = auFormat17(SQL, s);
    const repris = await LedgerStore.create({ sqlJs: SQL, bytes: octets, instance: s.instanceState(), reprendre: true });
    expect(lignes(repris.export())).toEqual(lignes(octets));
    expect(aCote(repris)).toEqual(aCote(s));
  });

  it('un paquet du format 17 est refusé en le disant, en direct, par fichier et par le relais, des deux côtés, sans rien écrire', async () => {
    const dixSept = await version('rien', { numero: 17, min: 17 });
    for (const voie of ['direct', 'fichier', 'relais'] as const) {
      const neuve = await relie({ sqlJs: SQL });
      const vieille = await dixSept.relie({ sqlJs: SQL });
      for (const s of [neuve, vieille]) s.upsert('categories', { id: `cat-${s.siteId}`, name: 'Écrite', nature: 'expense' });
      const avant = [etat(neuve), etat(vieille)];
      if (voie === 'direct') {
        const [tn, tv] = coeur.memoryTransportPair();
        const [n, v] = await Promise.all([essayer(() => coeur.runSync(neuve, tn)), essayer(() => dixSept.coeur.runSync(vieille, tv))]);
        expect(n?.message).toMatch(/mettez à jour Tirelire sur l’autre appareil/);
        expect(v?.message).toMatch(/mettez à jour Tirelire sur cet appareil/);
      } else if (voie === 'fichier') {
        expect(await essayer(async () => coeur.receiveBundleFile(neuve, (await dixSept.coeur.makeBundleFile(vieille)).text))).toMatchObject({ reason: 'ancien', message: expect.stringMatching(/mettez à jour/) });
        expect(await essayer(async () => dixSept.coeur.receiveBundleFile(vieille, (await coeur.makeBundleFile(neuve)).text))).toMatchObject({ reason: 'recent' });
      } else {
        const depot = [{ id: 1, signed: signe(vieille, dixSept.coeur.exportBundle(vieille)) }];
        const lu = coeur.receiveDeposits(neuve, depot as never);
        expect(lu).toMatchObject({ applied: 0, skipped: 1, tooRecent: false });
        expect(dixSept.coeur.receiveDeposits(vieille, [{ id: 1, signed: signe(neuve, coeur.exportBundle(neuve)) }] as never)).toMatchObject({ applied: 0, tooRecent: true });
      }
      expect([etat(neuve), etat(vieille)]).toEqual(avant);
    }
  });
});

describe('[niveau 1] #1026 · 9. la synchronisation', () => {
  const OPERATION = { id: 'op-1', accountId: 'acc-principal', origin: 'imported' as const, date: '2026-01-05', label: 'CARTE 4711', normalizedLabel: 'CARTE 4711', amount: -3000, state: 'untreated' as const };
  it.each([['en direct', direct], ['par paquet', fichier], ['par le relais', relais()]])('%s : le libellé voyage, et son retrait aussi', async (_, voie) => {
    const [a, b] = [await relie({ sqlJs: SQL }), await relie({ sqlJs: SQL })];
    a.upsert('operations', OPERATION);
    renommer(a, 'op-1', 'Librairie');
    await voie([a, ICI], [b, ICI]);
    expect(libelle(b, 'op-1')).toBe('Librairie');
    renommer(b, 'op-1', null);
    await voie([a, ICI], [b, ICI]);
    for (const s of [a, b]) expect(libelle(s, 'op-1')).toBeUndefined();
    expect(etat(a)).toEqual(etat(b));
  });

  it('renommée d’un côté, modifiée de l’autre : la plus récente des deux côtés, et un conflit montré', async () => {
    let t = Date.UTC(2026, 0, 10);
    const now = () => (t += 1000);
    const [a, b] = [await relie({ sqlJs: SQL, now }), await relie({ sqlJs: SQL, now })];
    a.upsert('operations', OPERATION);
    await direct([a, ICI], [b, ICI]);
    renommer(a, 'op-1', 'Librairie');
    b.upsert('operations', { ...b.load().operations.find((o) => o.id === 'op-1')!, state: 'locked' });
    const { conflicts } = await direct([a, ICI], [b, ICI]);
    expect(conflicts.length).toBeGreaterThan(0);
    expect(JSON.stringify(conflicts)).toContain('Librairie');
    for (const s of [a, b]) expect(s.load().operations.find((o) => o.id === 'op-1')).toMatchObject({ state: 'locked', label: 'CARTE 4711' });
    for (const s of [a, b]) expect(libelle(s, 'op-1')).toBeUndefined();
  });
});
