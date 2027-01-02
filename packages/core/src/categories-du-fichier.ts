/**
 * Les catégories d'un relevé (#1097) : celle de l'application que nomme le couple d'une ligne — sa catégorie et
 * sa sous-catégorie, l'une ou l'autre pouvant manquer —, et celles qui se créeront à « Importer » (D61, D102).
 * Créer une catégorie ne classe aucune opération, et rien ne s'écrit ici (I10).
 */
import { LONG_LIST } from './chiffre-de-liste.js';
import { fileCategoryId } from './ids.js';
import { alive, findCategoryByName, foldName, recognizedCategory, sourceCategoryText, type Category, type CategoryNature, type Cents, type Id, type Ledger, type Operation } from './model.js';

/** Ce qu'un fichier dit du classement d'une ligne. */
export interface FileCouple {
  suggestedCategory?: string;
  suggestedSubcategory?: string;
}

/** La catégorie de l'application que nomme un couple ; `whole` : tout le couple se reconnaît, pas sa seule catégorie. */
export interface RecognizedCouple {
  category: Category;
  whole: boolean;
}

/** Les deux noms d'un couple ; une sous-catégorie du nom de sa catégorie n'en est pas une autre. */
function namesOf(c: FileCouple): { cat?: string; sub?: string } {
  const [cat, sub] = [c.suggestedCategory?.trim(), c.suggestedSubcategory?.trim()];
  return { ...(cat ? { cat } : {}), ...(sub && !(cat && foldName(cat) === foldName(sub)) ? { sub } : {}) };
}

/** Le nom d'une sous-catégorie dont une autre de même nature, ou une catégorie de premier niveau, porte déjà le nom (D61). */
const composedName = (sub: string, cat: string): string => `${sub} (${cat})`;

/** La catégorie vivante créée de ce couple, même renommée depuis. */
const createdFrom = (living: Category[], cat: string | undefined, sub?: string): Category | undefined => {
  const id = fileCategoryId(foldName(cat ?? ''), foldName(sub ?? ''));
  return living.find((c) => c.id === id);
};

/** La catégorie du fichier, ici : par son nom, à défaut celle qui en a été créée. */
function topOf(living: Category[], cat: string, amount: Cents): Category | undefined {
  return living.some((c) => foldName(c.name) === foldName(cat)) ? recognizedCategory(living, cat, amount) : createdFrom(living, cat);
}

/**
 * La seule reconnaissance du couple d'un fichier, pour une opération de ce montant (D102) : la case « Classer
 * d'après le fichier », la proposition d'une opération, celle d'un groupe et ce qui reste à créer la lisent
 * toutes. Dans l'ordre : la sous-catégorie, sous la catégorie du fichier ou nommée « sous-catégorie
 * (catégorie) » ; celle que son seul nom désigne, sauf rangée sous une autre quand celle du fichier est ici ;
 * celle qui a été créée de ce couple, renommée depuis (D09) ; enfin la catégorie du fichier.
 */
export function recognizedCouple(categories: Category[], couple: FileCouple, amount: Cents): RecognizedCouple | undefined {
  const { cat, sub } = namesOf(couple);
  const living = alive(categories);
  if (sub) {
    const named = cat ? living.filter((c) => foldName(c.name) === foldName(cat)) : [];
    const own = cat && !named.length ? createdFrom(living, cat) : undefined;
    const tops = new Set([...named, ...(own ? [own] : [])].map((c) => c.id));
    const byId = new Map(living.map((c) => [c.id, c]));
    const parents = (c: Category): Id[] => {
      const out: Id[] = [];
      for (let p = c.parentId && byId.get(c.parentId); p && !out.includes(p.id); p = p.parentId && byId.get(p.parentId)) out.push(p.id);
      return out;
    };
    const here = (c: Category) => parents(c).some((id) => tops.has(id));
    const under = tops.size ? living.filter((c) => foldName(c.name) === foldName(sub) && here(c)) : [];
    const first = recognizedCategory(under, sub, amount) ?? (cat ? recognizedCategory(living, composedName(sub, cat), amount) : undefined);
    if (first) return { category: first, whole: true };
    const alone = recognizedCategory(living, sub, amount);
    if (alone && !(tops.size && parents(alone).length && !here(alone))) return { category: alone, whole: true };
    const created = createdFrom(living, cat, sub);
    if (created) return { category: created, whole: true };
  }
  const top = cat ? topOf(living, cat, amount) : undefined;
  return top ? { category: top, whole: !sub } : undefined;
}

/** La même reconnaissance pour qui la lit de beaucoup d'opérations : chaque couple ne se cherche qu'une fois par sens. */
export function coupleReader(categories: Category[]): (couple: FileCouple, amount: Cents) => RecognizedCouple | undefined {
  const read = new Map<string, RecognizedCouple | undefined>();
  return (couple, amount) => {
    const k = [couple.suggestedCategory ?? '', couple.suggestedSubcategory ?? '', amount < 0].join('\u001f');
    if (!read.has(k)) read.set(k, recognizedCouple(categories, couple, amount));
    return read.get(k);
  };
}

/** Les catégories qu'un import créerait. */
export interface FileCategories {
  /** Leurs lignes : chaque catégorie, puis chaque sous-catégorie, dans l'ordre du fichier. */
  created: Category[];
  /** Parmi elles, celles qui se rangent sous une autre. */
  subcategories: number;
  /** La case « Créer les catégories du fichier », d'office : cochée quand l'application n'a aucune catégorie. */
  byDefault: boolean;
  /** Leur liste est longue : elle se replie sous son nombre (D110). */
  long: boolean;
}

type FileRow = FileCouple & { amount: Cents };

/**
 * Ce que créerait l'import de ces lignes : chaque catégorie que rien ne reconnaît, puis chaque sous-catégorie, sous
 * celle que le fichier nomme ; une sous-catégorie sans catégorie, au premier niveau. `rows` : toutes les lignes du
 * fichier, dont la somme fait la nature. Une catégorie créée d'un fichier puis supprimée ne revient pas, ni ce qui se
 * rangerait sous elle. Aucune n'a de tirelire (D32). `undefined` : rien à créer.
 */
export function fileCategories(ledger: Ledger, rows: FileRow[], toImport: FileRow[]): FileCategories | undefined {
  const totals = new Map<string, Cents>();
  const key = (n: { cat?: string; sub?: string }) => (n.cat ? foldName(n.cat) : `\u001f${foldName(n.sub ?? '')}`);
  for (const r of rows) {
    const k = key(namesOf(r));
    totals.set(k, (totals.get(k) ?? 0) + r.amount);
  }
  const couples = new Map<string, { cat?: string; sub?: string; rows: FileRow[] }>();
  for (const r of toImport) {
    const n = namesOf(r);
    if (!n.cat && !n.sub) continue;
    const k = `${foldName(n.cat ?? '')}\u001f${foldName(n.sub ?? '')}`;
    const c = couples.get(k);
    if (c) c.rows.push(r);
    else couples.set(k, { ...n, rows: [r] });
  }
  const known = new Set(ledger.categories.map((c) => c.id));
  const living = alive(ledger.categories);
  const byDefault = !living.length;
  const natureOf = (n: { cat?: string; sub?: string }): CategoryNature => ((totals.get(key(n)) ?? 0) > 0 ? 'income' : 'expense');

  const tops: Category[] = [];
  for (const { cat, sub } of couples.values()) {
    const name = (cat ?? sub)!;
    const id = fileCategoryId(foldName(cat ?? ''), cat ? '' : foldName(sub!));
    if (known.has(id) || [...living, ...tops].some((c) => foldName(c.name) === foldName(name))) continue;
    tops.push({ id, name, nature: natureOf({ ...(cat ? { cat } : { sub: sub! }) }) });
  }
  const now = [...living, ...tops];
  const fresh = new Set(tops.map((c) => c.id));
  const subs: Category[] = [];
  for (const { cat, sub, rows: its } of couples.values()) {
    if (!cat || !sub) continue;
    const id = fileCategoryId(foldName(cat), foldName(sub));
    if (known.has(id)) continue;
    // Une catégorie de premier niveau que ce fichier crée sous le même nom n'est pas cette sous-catégorie.
    const recognized = (amount: Cents) => {
      const r = recognizedCouple(now, { suggestedCategory: cat, suggestedSubcategory: sub }, amount);
      return !!r?.whole && !fresh.has(r.category.id);
    };
    if ([-1, 1].every((sign) => !its.some((r) => (r.amount < 0 ? -1 : 1) === sign) || recognized(sign))) continue;
    const parent = topOf(now, cat, natureOf({ cat }) === 'income' ? 1 : -1);
    if (!parent) continue;
    // Le nom d'une catégorie de premier niveau se compose sous toute nature : sans cela, une ligne que le fichier range
    // dans cette catégorie se reconnaîtrait dans la sous-catégorie, selon le sens de son montant.
    const top = now.some((c) => !c.parentId && foldName(c.name) === foldName(sub));
    const name = [...(top ? [] : [sub]), composedName(sub, cat)].find((n) => !findCategoryByName([...now, ...subs], n, parent.nature));
    if (name) subs.push({ id, name, parentId: parent.id, nature: parent.nature });
  }
  const created = [...tops, ...subs];
  return created.length ? { created, subcategories: subs.length, byDefault, long: created.length > LONG_LIST } : undefined;
}

/** La catégorie du fichier, telle qu'une opération la montre tant que rien ne l'a classée : « Loisirs / Sorties, non validée ». */
export function unvalidatedCategoryText(o: FileCouple): string {
  const text = sourceCategoryText(o);
  return text && `${text}, non validée`;
}

/** L'opération porte une catégorie du fichier que rien n'a validée : non traitée, sans ventilation. `allocated` : celles qui en ont une. */
export function hasUnvalidatedCategory(op: Operation, allocated: { has(id: Id): boolean }): boolean {
  return op.state === 'untreated' && !allocated.has(op.id) && !!sourceCategoryText(op);
}
