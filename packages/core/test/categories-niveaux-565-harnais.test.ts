/**
 * Harnais d'audit de #565 (avec `apps/web/test/categories-niveaux-565-ecran-harnais.test.ts` et
 * `apps/web/test/navigateur/categories-niveaux-565-harnais.test.ts`), composé des tests du codeur : le rangement des catégories et leur niveau, un seul calcul du cœur (point 6)
 * que la ligne de commande rend (point 7). Le fichier est de données inventées : deux chaînes de quatre
 * niveaux, une de chaque nature, des sœurs créées dans l'ordre inverse de l'alphabet, une catégorie sous
 * une parente d'une autre nature, une sous une parente supprimée, et une boucle de deux catégories dont
 * l'une a une sous-catégorie hors de la boucle.
 *
 * Niveaux (D83) : 2 pour le rangement (un ordre, un niveau faux, une catégorie qui ne paraît pas) ; 1 pour
 * la ligne de commande, qui lit ce que l'écran montre (I12).
 */
import { describe, expect, it } from 'vitest';
import initSqlJs from 'sql.js';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LedgerStore, alive, categoryRows, possibleParents, type Category, type CategoryRow, type Ledger } from '../src/index.js';
import { executer } from '../bin/commandes.js';

const SQL = await initSqlJs();

const CATEGORIES: Category[] = [
  { id: 'd4', name: 'Chauffage électrique', nature: 'expense', parentId: 'd3' },
  { id: 'd3', name: 'Électricité du foyer', nature: 'expense', parentId: 'd2' },
  { id: 'zeste', name: 'Zeste de travaux', nature: 'expense', parentId: 'd1' },
  { id: 'd2', name: 'Énergies du logement', nature: 'expense', parentId: 'd1' },
  { id: 'assurance', name: 'Assurance habitation', nature: 'expense', parentId: 'd1' },
  { id: 'd1', name: 'Maison et habitation', nature: 'expense' },
  { id: 'animaux', name: 'Animaux', nature: 'expense' },
  { id: 'ailleurs', name: 'Sous un revenu', nature: 'expense', parentId: 'r1' },
  { id: 'orpheline', name: 'Orpheline', nature: 'expense', parentId: 'retiree' },
  { id: 'boucle-b', name: 'Boucle deux', nature: 'expense', parentId: 'boucle-a' },
  { id: 'boucle-a', name: 'Boucle un', nature: 'expense', parentId: 'boucle-b' },
  { id: 'pendue', name: 'Pendue à la boucle', nature: 'expense', parentId: 'boucle-b' },
  { id: 'r4', name: 'Prime de fin d’année', nature: 'income', parentId: 'r3' },
  { id: 'r3', name: 'Primes de la société', nature: 'income', parentId: 'r2' },
  { id: 'r2', name: 'Salaires avec primes', nature: 'income', parentId: 'r1' },
  { id: 'r1', name: 'Revenus du foyer net', nature: 'income' },
];

const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'codeur-565' });
store.upsert('categories', { id: 'retiree', name: 'Retirée', nature: 'expense' });
for (const c of CATEGORIES) store.upsert('categories', c);
store.remove('categories', 'retiree');
const LEDGER: Ledger = store.load();
// La ligne de commande refuse un fichier qui porte une boucle : dans celui qu'elle lit ici, « Boucle un » est principale.
store.upsert('categories', { id: 'boucle-a', name: 'Boucle un', nature: 'expense' });
const SANS_BOUCLE: Ledger = store.load();
const OCTETS = store.export();
store.close();

const DEPENSES = [
  ['animaux', 1],
  ['boucle-b', 1],
  ['pendue', 2],
  ['boucle-a', 1],
  ['d1', 1],
  ['assurance', 2],
  ['d2', 2],
  ['d3', 3],
  ['d4', 4],
  ['zeste', 2],
  ['orpheline', 1],
  ['ailleurs', 1],
];
const REVENUS = [
  ['r1', 1],
  ['r2', 2],
  ['r3', 3],
  ['r4', 4],
];
/** Toutes natures mêlées : « Revenus… » vient entre « Orpheline » et « Sous un revenu ». */
const TOUTES = [...DEPENSES.slice(0, -1), ...REVENUS, DEPENSES.at(-1)!];
/** Le même rangement, la boucle défaite : trois niveaux au lieu d'elle. */
const defaite = (l: typeof TOUTES) => [l[0]!, ['boucle-a', 1], ['boucle-b', 2], ['pendue', 3], ...l.slice(4)];
const rang = (lignes: CategoryRow[]) => lignes.map(({ c, level }) => [c.id, level]);

async function lire(commande: string): Promise<any> {
  const dossier = mkdtempSync(join(tmpdir(), 'tirelire-565-'));
  try {
    writeFileSync(join(dossier, 'f.sqlite'), OCTETS);
    let sortie = '';
    let erreur = '';
    const code = await executer([commande, 'f.sqlite', '--date', '2026-10-15'], { cwd: dossier, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
    expect(code, erreur).toBe(0);
    return JSON.parse(sortie);
  } finally {
    rmSync(dossier, { recursive: true, force: true });
  }
}
const lu = (l: any[]) => l.map((x) => [x.categoryId, x.level]);

describe('[niveau 2] #565 · 6. le rangement et le niveau de chaque catégorie, au cœur', () => {
  it('par nature : l’ordre et le niveau de chacune, boucle, orpheline et autre nature comprises', () => {
    expect(rang(categoryRows(LEDGER, 'expense'))).toEqual(DEPENSES);
    expect(rang(categoryRows(LEDGER, 'income'))).toEqual(REVENUS);
  });
  it('toutes natures mêlées : le même rangement, chaque catégorie vivante une fois et une seule', () => {
    const toutes = rang(categoryRows(LEDGER));
    expect(toutes).toEqual(TOUTES);
    expect(toutes.map(([id]) => id).sort()).toEqual(alive(LEDGER.categories).map((c) => c.id).sort());
  });
  it('les parentes possibles d’une catégorie de deuxième niveau : ni elle ni ses deux descendantes', () => {
    expect(rang(possibleParents(LEDGER, 'expense', 'd2'))).toEqual(DEPENSES.filter(([id]) => !['d2', 'd3', 'd4'].includes(id as string)));
  });
  it('une catégorie qui est sa propre parente paraît, au premier niveau', () => {
    const seule = { ...LEDGER, categories: [{ id: 'x', name: 'X', nature: 'expense' as const, parentId: 'x' }] };
    expect(rang(categoryRows(seule))).toEqual([['x', 1]]);
  });
});

describe('[niveau 1] #565 · 7. la ligne de commande lit ce que l’écran montre', () => {
  it('« categories » : le niveau et la parente de chacune, dans l’ordre du rangement, et ses parentes possibles de même', async () => {
    const doc = await lire('categories');
    expect(doc.natures.map((n: any) => lu(n.categories))).toEqual([defaite(DEPENSES), REVENUS]);
    const lignes = doc.natures.flatMap((n: any) => n.categories);
    for (const l of lignes) {
      const c = CATEGORIES.find((x) => x.id === l.categoryId)!;
      expect([l.parentId, l.sub], c.id).toEqual([SANS_BOUCLE.categories.find((x) => x.id === c.id)!.parentId, l.level > 1]);
      expect(lu(l.menus.parents), c.id).toEqual(rang(possibleParents(SANS_BOUCLE, c.nature, c.id)));
    }
    expect(lu(doc.proposals.menus.parents.expense)).toEqual(defaite(DEPENSES));
    expect(lu(doc.proposals.menus.parents.income)).toEqual(REVENUS);
  });
  it('« flux-prevus » : les catégories de ses menus, dans l’ordre du rangement, avec leur niveau', async () => {
    expect(lu((await lire('flux-prevus')).proposals.menus.categories)).toEqual(defaite(TOUTES));
  });
});
