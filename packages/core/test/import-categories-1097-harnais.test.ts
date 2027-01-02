// Harnais d'audit de #1097, hors registre : les catégories d'un relevé se créent à l'import, au cœur et par la ligne de
// commande. Tests du codeur retenus et complétés ; les numéros sont ceux du « Fait quand ». Fichiers inventés (D84).
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import { executer } from '../bin/commandes.js';
import {
  alive, bottomRank, ecrireImport, ecritureImport, hasUnvalidatedCategory, indexLedger, lastPeriods, LedgerStore, lireReleve, liveSubOperations, operationsToProcess, preparerReleve, profilDuReleve,
  readProposedCategory, readSimilarGroups, recognizedCouple, relireReleve, reviewCategories, unclassifiedOperations, unvalidatedCategoryText, type Category,
} from '../src/index.js';
import { synchroniser } from './banque-1000-essai.js';
import { relie } from './jeu-d-essai.js';

const sqlJs = await initSqlJs();
const vierge = (siteId = 'a') => LedgerStore.create({ sqlJs, siteId });
const txt = (t: string) => new TextEncoder().encode(t);
const csv = (...l: string[]) => ['Date;Libellé;Montant;Catégorie;Sous-Catégorie', ...l, ''].join('\n');

async function preparer(s: LedgerStore, contenu: string) {
  const r = await lireReleve(txt(contenu), 'r.csv');
  if (r.format === 'ofx') throw new Error('un texte délimité est attendu');
  const lu = relireReleve(s.load(), r.rows, profilDuReleve(s.load(), r.rows, 'r.csv', 'profil').profile, {}, r.valeurs, r.lignes);
  const profile = { ...lu.profile, accountId: alive(s.load().accounts)[0]!.id };
  const p = preparerReleve(s.load(), { parsed: lu.parsed, profile });
  if (!p.ok) throw new Error(p.message);
  return { ...p, profile };
}
async function importer(s: LedgerStore, contenu: string, o: { createCategories?: boolean; classer?: boolean } = {}) {
  const p = await preparer(s, contenu);
  return ecrireImport(s, ecritureImport(s.load(), { prep: p.prep, decisions: p.decisions, profile: p.profile, comptes: {}, remember: {}, ...o }));
}
const cats = (s: LedgerStore) => alive(s.load().categories);
/** Chaque catégorie : sa mère, son nom, sa nature. */
const arbre = (s: LedgerStore) => cats(s).map((c) => [cats(s).find((m) => m.id === c.parentId)?.name ?? '', c.name, c.nature].join('|')).sort();
const op = (s: LedgerStore, label: string) => alive(s.load().operations).find((o) => o.label === label)!;
const propose = (s: LedgerStore, label: string) => readProposedCategory(s.load(), op(s, label).id)?.name;
const c = (id: string, name: string, x: Partial<Category> = {}): Category => ({ id, name, nature: 'expense', ...x });

const HISTORIQUE = csv(
  '01/09/2026;MEDECIN INVENTE;-20,00;Santé;Divers',
  '02/09/2026;CINE INVENTE;-10,00;Loisirs;Sorties',
  '03/09/2026;JEU INVENTE;-5,00; loisirs ;divers',
  '04/09/2026;REMBOURSEMENT INVENTE;8,00;SANTE;',
  '05/09/2026;PAIE INVENTEE;2000,00;Revenus;Salaire',
  '06/09/2026;SEULE INVENTEE;-3,00;;Cadeaux',
  '07/09/2026;RIEN INVENTE;-1,00;;',
  '08/09/2026;MEME INVENTE;-2,00;Santé;sante',
);

describe('#1097 · les catégories d’un relevé', () => {
  it('[niveau 1] 2, 3, 4, 5, 6, 8 : sur une instance vierge, elles se créent, rien n’est classé, et chaque opération a sa proposition', async () => {
    const s = await vierge();
    const p = await preparer(s, HISTORIQUE);
    expect(p.prep.categories).toMatchObject({ byDefault: true, subcategories: 4, long: true });
    expect(cats(s)).toEqual([]);
    const r = await importer(s, HISTORIQUE);
    expect(arbre(s)).toEqual(['Loisirs|Sorties|expense', 'Loisirs|divers (loisirs)|expense', 'Revenus|Salaire|income', 'Santé|Divers|expense', '|Cadeaux|expense', '|Loisirs|expense', '|Revenus|income', '|Santé|expense'].sort());
    expect(cats(s).every((x) => x.tirelireId === undefined)).toBe(true);
    expect([r.createdCategories?.length, r.toValidate, r.inserted]).toEqual([8, 7, 8]);
    expect(alive(s.load().operations).every((o) => o.state === 'untreated')).toBe(true);
    expect(liveSubOperations(s.load().subOperations)).toEqual([]);
    expect(['MEDECIN INVENTE', 'CINE INVENTE', 'JEU INVENTE', 'REMBOURSEMENT INVENTE', 'PAIE INVENTEE', 'SEULE INVENTEE', 'RIEN INVENTE', 'MEME INVENTE'].map((l) => propose(s, l)))
      .toEqual(['Divers', 'Sorties', 'divers (loisirs)', 'Santé', 'Salaire', 'Cadeaux', undefined, 'Santé']);
    const cine = op(s, 'CINE INVENTE');
    expect([unvalidatedCategoryText(cine), hasUnvalidatedCategory(cine, new Set()), hasUnvalidatedCategory({ ...cine, state: 'locked' }, new Set()), hasUnvalidatedCategory(cine, new Set([cine.id]))]).toEqual(['Loisirs / Sorties, non validée', true, false, false]);
    // Le mois suivant : tout se reconnaît, il n'y a plus de case.
    expect((await preparer(s, csv('01/10/2026;AUTRE JEU;-5,00;Loisirs;Divers', '02/10/2026;X;-5,00;Santé;Divers'))).prep.categories).toBeUndefined();
  });

  it('[niveau 1] 4 : le Bilan ne la compte dans aucune catégorie, et elle reste à classer ; un automatisme la classe comme aujourd’hui', async () => {
    const s = await vierge();
    s.upsert('categories', c('c-auto', 'Transports'));
    s.upsert('automations', { id: 'a', selection: { labelPattern: 'TRAIN' }, action: { categoryId: 'c-auto', state: 'reconcile' }, rank: bottomRank(s.load()) });
    await importer(s, csv('02/09/2026;CINE INVENTE;-10,00;Loisirs;Sorties', '03/09/2026;TRAIN INVENTE;-30,00;Loisirs;Sorties'), { createCategories: true });
    const l = s.load();
    const mois = lastPeriods(l, '2026-09-30', 2);
    const comptees = reviewCategories(l, mois, '2026-09-30').filter((r) => r.categoryId && r.totalSpent !== 0);
    expect(comptees.map((r) => r.categoryId)).toEqual(['c-auto']);
    expect(unclassifiedOperations(indexLedger(l), mois).map((o) => o.op.label)).toEqual(['CINE INVENTE']);
    expect(operationsToProcess(l, []).map((o) => o.operation.label)).toEqual(['CINE INVENTE']);
    const seules = new Set(liveSubOperations(l.subOperations).map((p) => p.operationId));
    expect(['CINE INVENTE', 'TRAIN INVENTE'].map((x) => hasUnvalidatedCategory(op(s, x), seules))).toEqual([true, false]);
  });

  it('[niveau 2] 2 : décochée d’office quand il y a déjà une catégorie ; décochée, rien ne se crée, et le texte reste', async () => {
    const s = await vierge();
    s.upsert('categories', c('c-sante', 'Santé'));
    const p = await preparer(s, HISTORIQUE);
    expect(p.prep.categories).toMatchObject({ byDefault: false });
    const r = await importer(s, HISTORIQUE);
    expect([cats(s).map((x) => x.id), r.createdCategories]).toEqual([['c-sante'], undefined]);
    expect(op(s, 'CINE INVENTE')).toMatchObject({ suggestedCategory: 'Loisirs', suggestedSubcategory: 'Sorties' });
    const v = await vierge();
    await importer(v, HISTORIQUE, { createCategories: false });
    expect(cats(v)).toEqual([]);
  });

  it('[niveau 2] 2, 3 : cochée, elles se rangent sous celles de l’application, sans prendre un nom déjà porté', async () => {
    const s = await vierge();
    for (const x of [c('c-sante', 'Santé'), c('c-divers', 'Divers', { parentId: 'c-sante' })]) s.upsert('categories', x);
    await importer(s, csv('01/09/2026;A;-1,00;Loisirs;Divers', '02/09/2026;B;-1,00;Santé;Opticien', '03/09/2026;C;0,00;Nulle;'), { createCategories: true });
    expect(arbre(s)).toEqual(['Loisirs|Divers (Loisirs)|expense', 'Santé|Divers|expense', 'Santé|Opticien|expense', '|Loisirs|expense', '|Nulle|expense', '|Santé|expense'].sort());
  });

  it('[niveau 2] 3 : une catégorie de premier niveau du même nom, dans le même fichier, ne prend pas la place de la sous-catégorie', async () => {
    const s = await vierge();
    await importer(s, csv('01/09/2026;A;-1,00;Divers;', '02/09/2026;B;-1,00;Loisirs;Divers'));
    expect(arbre(s)).toEqual(['Loisirs|Divers (Loisirs)|expense', '|Divers|expense', '|Loisirs|expense'].sort());
    expect([propose(s, 'A'), propose(s, 'B')]).toEqual(['Divers', 'Divers (Loisirs)']);
  });

  it('[niveau 2] 3 : la nature est celle de la somme ; un même nom se garde sous deux natures, se compose dans une seule', async () => {
    const s = await vierge();
    await importer(s, csv('01/09/2026;A;-60,00;Santé;Divers', '02/09/2026;B;50,00;Santé;', '03/09/2026;C;9,00;Revenus;Divers', '04/09/2026;D;-4,00;Revenus;', '05/09/2026;E;-1,00;Loisirs;Divers', '06/09/2026;F;-1,00;Maison;DIVERS'));
    expect(arbre(s)).toEqual(['Loisirs|Divers (Loisirs)|expense', 'Maison|DIVERS (Maison)|expense', 'Revenus|Divers|income', 'Santé|Divers|expense', '|Loisirs|expense', '|Maison|expense', '|Revenus|income', '|Santé|expense'].sort());
    const mere = (l: string) => cats(s).find((m) => m.id === cats(s).find((x) => x.id === readProposedCategory(s.load(), op(s, l).id)?.categoryId)?.parentId)?.name;
    expect(['A', 'C', 'E', 'F'].map(mere)).toEqual(['Santé', 'Revenus', 'Loisirs', 'Maison']);
  });

  it('[niveau 2] 1, 3, 7 : une catégorie et une sous-catégorie de même nom, de deux natures : chaque ligne va à celle que le fichier nomme, quel que soit le sens du montant', async () => {
    const lignes = ['01/09/2026;REMB;50,00;Divers;', '01/09/2026;ACHAT;-10,00;Divers;', '01/09/2026;JEU;-5,00;Loisirs;Divers', '01/09/2026;GAIN;2,00;Loisirs;Divers'];
    const attendu = ['Divers', 'Divers', 'Divers (Loisirs)', 'Divers (Loisirs)'];
    for (const ordre of [lignes, [...lignes].reverse()])
      for (const classer of [false, true]) {
        const s = await vierge();
        const r = await importer(s, csv(...ordre), { classer });
        expect(arbre(s)).toEqual(['Loisirs|Divers (Loisirs)|expense', '|Divers|income', '|Loisirs|expense'].sort());
        const posee = (l: string) => cats(s).find((x) => x.id === liveSubOperations(s.load().subOperations).find((p) => p.operationId === op(s, l).id)?.categoryId)?.name;
        expect(['REMB', 'ACHAT', 'JEU', 'GAIN'].map((l) => (classer ? posee(l) : propose(s, l)))).toEqual(attendu);
        if (classer) expect(r.classement!.unknownNames).toEqual([]);
      }
  });

  it('[niveau 2] 3 : supprimée, elle ne revient pas ; renommée, le fichier suivant la reconnaît', async () => {
    const s = await vierge();
    await importer(s, csv('01/09/2026;A;-1,00;Loisirs;Sorties', '01/09/2026;B;-1,00;Santé;'));
    const de = (n: string) => cats(s).find((x) => x.name === n)!;
    s.upsert('categories', { ...de('Loisirs'), name: 'Temps libre' });
    s.remove('categories', de('Santé').id);
    s.remove('categories', de('Sorties').id);
    const suite = csv('01/10/2026;C;-1,00;Loisirs;Sorties', '02/10/2026;D;-1,00;Santé;Opticien', '03/10/2026;E;-1,00;Santé;');
    expect((await preparer(s, suite)).prep.categories).toBeUndefined();
    const r = await importer(s, suite, { createCategories: true, classer: true });
    expect(cats(s).map((x) => x.name)).toEqual(['Temps libre']);
    expect([op(s, 'C').state, op(s, 'D').state, op(s, 'E').suggestedCategory]).toEqual(['locked', 'untreated', 'Santé']);
    expect(r.classement!.unknownNames.map((n) => n.name)).toEqual(['Loisirs / Sorties', 'Santé / Opticien', 'Santé']);
  });

  it('[niveau 2] 1 : la reconnaissance, dans l’ordre', () => {
    const l = [c('s', 'Santé'), c('o', 'Loisirs'), c('d', 'Divers', { parentId: 'o' }), c('k', 'Courses'), c('p', 'Divers (Santé)'), c('v', 'Vacances', { parentId: 'o' }), c('t', 'Train', { parentId: 'v' })];
    const lu = (cat: string | undefined, sub: string | undefined, liste = l) => {
      const r = recognizedCouple(liste, { ...(cat ? { suggestedCategory: cat } : {}), ...(sub ? { suggestedSubcategory: sub } : {}) }, -1);
      return r && [r.category.id, r.whole];
    };
    expect(lu('loisirs', ' DIVERS ')).toEqual(['d', true]);
    expect(lu('Santé', 'Divers')).toEqual(['p', true]);
    expect(lu('Santé', 'Divers', l.filter((x) => x.id !== 'p'))).toEqual(['s', false]);
    expect(lu('Inconnue', 'Divers')).toEqual(['d', true]);
    expect(lu('Santé', 'Courses')).toEqual(['k', true]);
    expect(lu('Loisirs', 'Train')).toEqual(['t', true]);
    expect(lu(undefined, 'Courses')).toEqual(['k', true]);
    expect(lu('Santé', 'Zzz')).toEqual(['s', false]);
    expect([lu('Zzz', 'Yyy'), lu(undefined, undefined)]).toEqual([undefined, undefined]);
  });

  it('[niveau 2] 7 : les deux cases cochées, tout se classe, et aucun nom n’est inconnu', async () => {
    const s = await vierge();
    const r = await importer(s, HISTORIQUE, { classer: true });
    expect(r.classement).toMatchObject({ classified: 7, unknownNames: [] });
    expect(r.toValidate).toBe(0);
    const nom = (l: string) => cats(s).find((x) => x.id === liveSubOperations(s.load().subOperations).find((p) => p.operationId === op(s, l).id)?.categoryId)?.name;
    expect([nom('CINE INVENTE'), nom('JEU INVENTE'), op(s, 'CINE INVENTE').state]).toEqual(['Sorties', 'divers (loisirs)', 'locked']);
  });

  it('[niveau 2] 6 : un groupe d’opérations semblables se propose la catégorie créée', async () => {
    const s = await vierge();
    await importer(s, csv('01/09/2026;CARTE CINE INVENTE;-10,00;Loisirs;Sorties', '08/09/2026;CARTE CINE INVENTE;-12,00;Loisirs;Sorties'));
    expect(readSimilarGroups(s.load())).toMatchObject([{ kind: 'group', count: 2, proposedCategory: { name: 'Sorties', from: 'bank' } }]);
  });

  it('[niveau 1] 8 : un import qui échoue ne laisse aucune catégorie', async () => {
    const s = await vierge();
    const p = await preparer(s, HISTORIQUE);
    const e = ecritureImport(s.load(), { prep: p.prep, decisions: p.decisions, profile: p.profile, comptes: {}, remember: {} });
    expect(() => ecrireImport(s, e, { appliquer: () => { throw new Error('panne'); } })).toThrow('panne');
    expect([cats(s), alive(s.load().operations)]).toEqual([[], []]);
  });

  it('[niveau 1] 9 : deux appareils qui importent le même fichier n’ont chaque catégorie qu’une fois', async () => {
    const [a, b] = [await relie({ sqlJs, siteId: 'a' }), await relie({ sqlJs, siteId: 'b' })];
    for (const s of [a, b]) await importer(s, HISTORIQUE);
    expect(synchroniser(a, b)).toEqual([]);
    for (const s of [a, b]) expect(cats(s)).toHaveLength(8);
    expect(arbre(b)).toEqual(arbre(a));
  });

  it('[niveau 1] 10 : par la ligne de commande, le même défaut, ce qui se créera, et de quoi cocher ou décocher', async () => {
    const s = await vierge();
    const cwd = mkdtempSync(join(tmpdir(), 'codage-1097-'));
    const fichier = join(cwd, 'budget.sqlite');
    writeFileSync(fichier, s.export());
    writeFileSync(join(cwd, 'r.csv'), txt(HISTORIQUE));
    const jouer = async (...args: string[]) => {
      let texte = '';
      const code = await executer(['importer', fichier, '--releve', 'r.csv', ...args], { cwd, sortie: (t) => (texte += t), erreur: (t) => (texte += t) });
      return { code, texte };
    };
    const non = await jouer('--creer-categories', 'false');
    expect(non.code, non.texte).toBe(0);
    expect(JSON.parse(non.texte)).toMatchObject({ categories: { create: false } });
    expect(JSON.parse(non.texte).report.createdCategories).toBeUndefined();
    expect((await jouer('--creer-categories', 'oui')).code).toBe(2);
    const p = await jouer();
    expect(p.code, p.texte).toBe(0);
    const lu = JSON.parse(p.texte);
    expect(lu.categories.create).toBe(true);
    expect(lu.categories.toCreate).toHaveLength(8);
    expect(lu.categories.toCreate).toContainEqual(expect.objectContaining({ name: 'Salaire', nature: 'income', parentCategoryName: 'Revenus' }));
    const v = await jouer('--valider', lu.proposal);
    expect(v.code, v.texte).toBe(0);
    expect(JSON.parse(v.texte).report).toMatchObject({ toValidate: 7 });
    expect(JSON.parse(v.texte).report.createdCategories).toHaveLength(8);
    await importer(s, HISTORIQUE);
    const apres = await LedgerStore.create({ sqlJs, bytes: new Uint8Array(readFileSync(fichier)) });
    expect(cats(apres)).toEqual(cats(s));
  });
});
