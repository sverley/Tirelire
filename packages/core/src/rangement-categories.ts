/**
 * Le rangement des catégories à plusieurs niveaux (#565) : la seule règle qui dit sous laquelle une
 * catégorie se range, et à quel niveau. L'écran Catégories, les listes de choix, la ligne de commande et
 * le Bilan (#566) la prennent d'ici.
 */
import { alive, type Category, type CategoryNature, type Id, type Ledger } from './model.js';

/** Une catégorie à sa place dans le rangement, et son niveau : 1 pour une catégorie principale, un de plus que sa parente pour une sous-catégorie. */
export interface CategoryRow {
  c: Category;
  level: number;
  /** Celle sous laquelle elle se range ; aucune au premier niveau. */
  parent?: Category;
}

/**
 * Le rangement des catégories vivantes (#565), le même à l'écran Catégories — par nature — et dans les
 * listes où l'on choisit une catégorie — toutes natures mêlées, sans `nature` —, et dont le Bilan prend
 * les niveaux (#566) : les catégories principales par ordre alphabétique, chacune suivie de ses
 * sous-catégories, à tout niveau. Une catégorie dont la parente est supprimée ou d'une autre nature s'y
 * range comme une catégorie principale ; de même chaque catégorie prise dans une boucle de parentes, pour qu'on puisse la défaire.
 */
export function categoryRows(ledger: Ledger, nature?: CategoryNature): CategoryRow[] {
  const toutes = alive(ledger.categories)
    .filter((c) => !nature || c.nature === nature)
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const byId = new Map(toutes.map((c) => [c.id, c]));
  const parente = (c: Category): Category | undefined => {
    const p = c.parentId ? byId.get(c.parentId) : undefined;
    return p?.nature === c.nature ? p : undefined;
  };
  /** Remonter ses parentes ramène-t-il à elle ? */
  const enBoucle = (c: Category): boolean => {
    const vues = new Set<Id>();
    for (let p = parente(c); p && !vues.has(p.id); p = parente(p)) {
      if (p.id === c.id) return true;
      vues.add(p.id);
    }
    return false;
  };
  const racines: Category[] = [];
  const sous = new Map<Id, Category[]>();
  for (const c of toutes) {
    const p = parente(c);
    if (!p || enBoucle(c)) racines.push(c);
    else sous.set(p.id, [...(sous.get(p.id) ?? []), c]);
  }
  const ranger = (c: Category, level: number, parent?: Category): CategoryRow[] => [{ c, level, ...(parent ? { parent } : {}) }, ...(sous.get(c.id) ?? []).flatMap((x) => ranger(x, level + 1, c))];
  return racines.flatMap((c) => ranger(c, 1));
}
