/**
 * Harnais d'audit de #566 (avec `apps/web/test/bilan-niveaux-566-ecran-harnais.test.ts` et
 * `apps/web/test/navigateur/bilan-niveaux-566-harnais.test.ts`), composé des tests du codeur : au Bilan, une catégorie
 * compte ses sous-catégories, à tout niveau (points 1 à 6 et 9). Niveau 2 (D83) : une ligne, une somme ou une
 * comparaison fausse ; niveau 1 : la ligne de commande lit et fait ce que l'écran montre (I12).
 */
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import initSqlJs from 'sql.js';
import { describe, expect, it } from 'vitest';
import {
  LEDGER_KEYS,
  LedgerStore,
  euros,
  lastPeriods,
  readBudgetComparison,
  readReport,
  reviewCategories,
  type CategoryReview,
  type Ledger,
  type ReportPattern,
} from '../src/index.js';
import { ledgerInReadingOrder } from '../src/ordre-des-lignes.js';
import { executer } from '../bin/commandes.js';
import { JOUR, MOIS, foyer, poser } from './bilan-niveaux-566-foyer.js';

const SQL = await initSqlJs();
const periodes = (l: Ledger) => lastPeriods(l, JOUR, 6);
const lire = (l: Ledger) => reviewCategories(l, periodes(l), JOUR);
const comparer = (l: Ledger) => readBudgetComparison(l, periodes(l), 6, JOUR);
const cle = (r: { categoryId?: string; tirelireId?: string; withoutSubcategory?: true }) => (r.withoutSubcategory ? `${r.categoryId}*` : r.categoryId ?? `budget:${r.tirelireId}`);
const ligne = (l: Ledger, id: string) => lire(l).find((r) => cle(r) === id)!;
const cible = (l: Ledger, id: string) => ligne(l, id)?.target;
const lier = (l: Ledger, id: string, tirelireId?: string) => {
  const c = l.categories.find((x) => x.id === id)!;
  if (tirelireId) c.tirelireId = tirelireId;
  else delete c.tirelireId;
  return l;
};

/** Le point 3, sur des lignes : chacune vaut, chaque période, la somme de celles qui se lisent directement sous elle. */
function tientAuCentime(lignes: Array<Pick<CategoryReview, 'categoryId' | 'parentId' | 'withoutSubcategory' | 'periods'>>) {
  let verifiees = 0;
  for (const r of lignes.filter((x) => x.categoryId && !x.withoutSubcategory)) {
    const sous = lignes.filter((x) => x.parentId === r.categoryId);
    if (!sous.length) continue;
    verifiees++;
    r.periods.forEach((p, i) => expect(p.spent, `${r.categoryId} · ${p.key}`).toBe(sous.reduce((s, x) => s + x.periods[i]!.spent, 0)));
  }
  expect(verifiees).toBeGreaterThan(0);
}
/** Le foyer, sans le mois qui précède les six périodes lues. */
function sansMars(): Ledger {
  const l = foyer();
  l.operations = l.operations.filter((o) => !o.id.endsWith('-03'));
  l.subOperations = l.subOperations.filter((s) => l.operations.some((o) => o.id === s.operationId));
  return l;
}
/** Ce qui est classé, par catégorie d'une nature, dans les parts elles-mêmes. */
const classe = (l: Ledger, nature: string) => {
  const ids = new Set(l.categories.filter((c) => c.nature === nature).map((c) => c.id));
  const total = l.subOperations.filter((s) => ids.has(s.categoryId!)).reduce((s, x) => s + (x.share as { amount: number }).amount, 0);
  return nature === 'income' ? total : -total;
};

describe('[niveau 2] #566 · une catégorie compte ses descendantes (points 1 à 5)', () => {
  it('1 — une part de 80 € compte à chaque niveau, avec les moyennes, les bornes et les périodes partielles', () => {
    const l = foyer(false);
    l.operations = [];
    l.subOperations = [];
    MOIS.forEach((m, i) => poser(l, `e-${m}`, `2026-${m}-05`, -80 - i, ['electricite', 80 + i]));
    const [elec, energie, logement] = ['electricite', 'energie', 'logement'].map((id) => ligne(l, id));
    for (const r of [energie!, logement!]) for (const k of ['periods', 'avg3', 'avg6', 'avg12', 'average', 'min', 'max', 'last', 'totalSpent'] as const) expect(r[k], k).toEqual(elec![k]);
    expect(logement!.periods[0]).toMatchObject({ spent: euros(81), partial: false });
    // D25 : mars commence avant la première opération connue.
    expect(reviewCategories(l, lastPeriods(l, JOUR, 7), JOUR).find((r) => r.categoryId === 'logement')!.periods[0]).toMatchObject({ spent: euros(80), partial: true });
  });

  it('1 — le ponctuel d’une descendante sort aussi des moyennes de ses parentes', () => {
    const l = foyer();
    const avant = ligne(l, 'logement');
    poser(l, 'chaudiere', '2026-07-20', -900, ['chauffage', 900]).oneOff = true;
    expect(ligne(l, 'logement')).toMatchObject({ average: avant.average, totalSpent: avant.totalSpent + euros(900) });
  });

  it('2, 3 et 5 — les lignes, leur ordre, leur niveau et leur parente', () => {
    expect(lire(foyer()).map((r) => [cle(r), r.level, r.parentId, r.totalSpent / 100])).toEqual([
      ['paie', 1, undefined, 10000],
      ['paie*', 2, 'paie', 9500],
      ['prime', 2, 'paie', 500],
      ['logement', 1, undefined, 550],
      ['logement*', 2, 'logement', 100],
      ['energie', 2, 'logement', 300],
      ['electricite', 3, 'energie', 300],
      ['electricite*', 4, 'electricite', 250],
      ['chauffage', 4, 'electricite', 50],
      ['eau', 2, 'logement', 150],
      ['gauche', 1, undefined, 45],
      ['gauche*', 2, 'gauche', 20],
      ['pendue', 2, 'gauche', 25],
      ['droite', 1, undefined, 15],
      ['egaree', 1, undefined, 10],
      ['budget:t-maison', 1, undefined, 0],
      ['budget:t-courses', 1, undefined, 0],
      // « Marché » a une cible et aucune dépense : elle se lit sous sa parente.
      ['vie', 1, undefined, 0],
      ['marche', 2, 'vie', 0],
    ]);
    expect(ligne(foyer(), 'logement*').name).toBe('Logement sans sous-catégorie');
  });

  it('3 — chaque ligne est la somme des lignes sous elle, et le premier niveau, ce qui est classé, même avec un remboursement', () => {
    const l = sansMars();
    poser(l, 'avoir', '2026-06-20', 45, ['eau', -45]);
    const lignes = lire(l);
    tientAuCentime(lignes);
    for (const nature of ['expense', 'income'])
      expect(lignes.filter((r) => r.categoryId && r.level === 1 && r.nature === nature).reduce((s, r) => s + r.totalSpent, 0)).toBe(classe(l, nature));
  });

  it('3 — sans sous-catégorie affichée, pas de ligne « sans sous-catégorie »', () => {
    const l = foyer();
    l.subOperations.forEach((s) => (s.categoryId = 'logement'));
    expect(lire(l).filter((r) => r.withoutSubcategory)).toEqual([]);
  });

  it('4 — une opération ventilée entre une catégorie et ses descendantes compte une fois par ligne', () => {
    const l = foyer();
    poser(l, 'double', '2026-08-20', -7, ['eau', 3], ['eau', 4]);
    const aout = (id: string) => ligne(l, id).periods.at(-2)!.count;
    expect([aout('logement'), aout('logement*'), aout('energie'), aout('electricite'), aout('eau')]).toEqual([3, 1, 2, 2, 2]);
  });

  it('5 — une catégorie dont la parente est supprimée se lit au premier niveau', () => {
    const l = foyer();
    l.categories.find((c) => c.id === 'energie')!.deletedAt = '2026-01-01';
    expect(ligne(l, 'electricite')).toMatchObject({ level: 1 });
    expect(ligne(l, 'electricite').parentId).toBeUndefined();
    tientAuCentime(lire(l));
  });
});

describe('[niveau 2] #566 · la comparaison au budget (point 6)', () => {
  it('la parente se compare, sa descendante liée à la même tirelire et la ligne « sans sous-catégorie » non', () => {
    const l = foyer();
    // 110 € par mois, pour une cible de 80 €.
    const logement = comparer(l).lines.find((x) => cle(x.review) === 'logement')!;
    expect(logement).toMatchObject({ average: euros(110), gap: euros(30), verdict: 'over', suggestion: euros(120), review: { target: euros(80), tirelireId: 't-maison' } });
    for (const id of ['logement*', 'energie', 'electricite', 'eau']) {
      const x = comparer(l).lines.find((y) => cle(y.review) === id)!;
      expect([x.review.target, x.gap, x.verdict, x.suggestion], id).toEqual([undefined, undefined, undefined, undefined]);
    }
  });

  it('aucune comparaison quand une catégorie d’ailleurs partage la tirelire, ou qu’une descendante est liée à une autre', () => {
    expect(cible(lier(foyer(), 'droite', 't-maison'), 'logement')).toBeUndefined();
    expect(cible(lier(foyer(), 'chauffage', 't-courses'), 'logement')).toBeUndefined();
    // Dans une boucle, aucune n'est la descendante de l'autre.
    const boucle = lier(lier(lier(lier(foyer(), 'logement'), 'energie'), 'gauche', 't-maison'), 'droite', 't-maison');
    expect([cible(boucle, 'gauche'), cible(boucle, 'droite')]).toEqual([undefined, undefined]);
    // Une descendante seule liée se compare, pas sa parente.
    const seule = lier(foyer(), 'logement');
    expect([cible(seule, 'logement'), cible(seule, 'energie')]).toEqual([undefined, euros(80)]);
  });

  it('un lien vers une tirelire supprimée n’empêche rien', () => {
    const l = foyer();
    l.tirelires.push({ ...l.tirelires[0]!, id: 't-morte', name: 'Morte', deletedAt: '2026-01-01' });
    expect(cible(lier(l, 'chauffage', 't-morte'), 'logement')).toBe(euros(80));
  });

  it('tant qu’une dépense reste à classer, « au-dessus » reste dit et rien ne se suggère (#534)', () => {
    const l = foyer();
    poser(l, 'mystere', '2026-07-11', -12);
    const { lines, toClassify } = comparer(l);
    expect(toClassify).toEqual({ count: 1, total: euros(12) });
    const logement = lines.find((x) => cle(x.review) === 'logement')!;
    expect([logement.verdict, logement.suggestion]).toEqual(['over', undefined]);
  });

  it('une parente montrée pour sa seule sous-catégorie comparée ne conclut rien', () => {
    const vie = comparer(foyer()).lines.find((x) => cle(x.review) === 'vie')!;
    expect(vie).toMatchObject({ verdict: 'none-classified' });
    expect(vie.gap).toBeUndefined();
  });
});

describe('[niveau 1] #566 · I12 · la ligne de commande lit et fait ce que l’écran montre (point 9)', () => {
  async function fichier(l: Ledger) {
    const store = await LedgerStore.create({ sqlJs: SQL, siteId: 'codeur-566' });
    for (const [k, v] of Object.entries(l.settings)) store.setSetting(k as never, v as never);
    for (const k of LEDGER_KEYS) for (const row of l[k]) store.upsert(k, row as never);
    const dossier = mkdtempSync(join(tmpdir(), 'tirelire-566-'));
    writeFileSync(join(dossier, 'budget.sqlite'), store.export());
    store.close();
    return dossier;
  }
  async function jouer(cwd: string, ...args: string[]) {
    let sortie = '';
    let erreur = '';
    const code = await executer(args, { cwd, sortie: (t) => (sortie += t), erreur: (t) => (erreur += t) });
    return { code, erreur, json: () => JSON.parse(sortie) as Record<string, any> };
  }

  it('la lecture bilan rend les lignes du cœur, dans leur ordre, avec niveau et parente', async () => {
    const dossier = await fichier(foyer(false));
    const lu = await jouer(dossier, 'bilan', 'budget.sqlite', '--date', JOUR, '--revenus');
    expect(lu.code, lu.erreur).toBe(0);
    const detail = (r: any) => [cle(r), r.name, r.level, r.parentId, r.target ?? null, r.totalSpent, r.periods.map((p: any) => [p.spent, p.count])];
    const attendu = lire(ledgerInReadingOrder(foyer(false))).map(detail);
    expect(lu.json()['rows'].map(detail)).toEqual(attendu);
    expect(attendu.some(([k]) => k === 'logement*')).toBe(true);
  });

  it('adopter-suggestion vise la ligne comparée, et refuse une sous-catégorie qui ne l’est pas', async () => {
    const dossier = await fichier(foyer(false));
    const avant = readFileSync(join(dossier, 'budget.sqlite'));
    const r = await jouer(dossier, 'adopter-suggestion', 'budget.sqlite', '--date', JOUR, '--categorie', 'Logement');
    expect(r.code, r.erreur).toBe(0);
    expect(r.json()).toMatchObject({ needId: 'b-t-maison', suggestion: euros(120), target: euros(80), amount: euros(120) });
    expect((await jouer(dossier, 'adopter-suggestion', 'budget.sqlite', '--date', JOUR, '--categorie', 'Énergie')).code).toBe(1);
    expect(readFileSync(join(dossier, 'budget.sqlite')).equals(avant)).toBe(true);
  });

});

describe('[niveau 2] #566 · « Où part l’argent » du rapport (point 9)', () => {
  const patron = (scope?: ReportPattern['scope']): ReportPattern => ({ id: 'essai', name: 'Essai', description: 'Inventé.', blocks: [{ block: 'categorySpending' }], ...(scope ? { scope } : {}) });
  function depenses(l: Ledger, scope?: ReportPattern['scope']) {
    const b = readReport(l, patron(scope), JOUR).blocks[0];
    if (b?.block !== 'categorySpending' || b.status !== 'read') throw new Error('Le bloc ne conclut pas.');
    return b.values;
  }

  it('« Où part l’argent » rend les mêmes lignes ; le premier niveau et le non classé font la dépense', () => {
    const l = sansMars();
    poser(l, 'mystere', '2026-07-11', -12);
    const { categories, unclassified } = depenses(l);
    const attendu = lire(l).filter((r) => r.categoryId && r.nature === 'expense' && r.periods.some((p) => p.count));
    expect(categories.map((c) => [cle(c), c.level, c.parentId, c.total])).toEqual(attendu.map((r) => [cle(r), r.level, r.parentId, r.totalSpent]));
    expect(categories.filter((c) => c.level === 1).reduce((s, c) => s + c.total, 0) + unclassified.total).toBe(classe(l, 'expense') + euros(12));
  });

  it('sa seule sœur au Bilan n’ayant aucune dépense, la ligne « sans sous-catégorie » ne répète pas sa catégorie', () => {
    const l = foyer();
    for (const m of MOIS) poser(l, `vie-${m}`, `2026-${m}-10`, -30, ['vie', 30]);
    expect(lire(l).filter((r) => r.parentId === 'vie').map(cle)).toEqual(['vie*', 'marche']);
    const { categories } = depenses(l);
    expect(categories.filter((c) => c.categoryId === 'vie' || c.parentId === 'vie').map(cle)).toEqual(['vie']);
    tientAuCentime(categories);
  });

  it('avec un périmètre, une ligne ne compte que les parts retenues, et les sommes tiennent', () => {
    const { categories } = depenses(foyer(), { categories: ['electricite'] });
    expect(categories.map((c) => [cle(c), c.total / 100])).toEqual([['logement', 300], ['energie', 300], ['electricite', 300], ['electricite*', 250], ['chauffage', 50]]);
    tientAuCentime(categories);
  });
});
