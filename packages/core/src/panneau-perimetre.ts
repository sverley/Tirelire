/**
 * Ce que montre le panneau où l'on choisit le périmètre d'un rapport (#631) : ce qu'un périmètre peut porter, ce qui
 * y est retenu, et ce qui va avec. Une lecture : rien ne s'écrit ni ne se décide (I10). La ligne de commande
 * (`perimetre-rapport`) rend la même (I12).
 */
import { indexLedger, tirelireValidityState } from './balances.js';
import { activeAt, alive, MAIN_ACCOUNT_ID, validityState, type Category, type Id, type ISODate, type Ledger, type PlannedFlow } from './model.js';
import { flowPartsReader, scopeOf, SCOPE_KINDS, type ScopeElements, type ScopeKind } from './perimetre.js';
import { findReportPattern } from './patrons-rapport.js';
import { patternRequiresScope, REPORT_OFFER, type ReportOffer, type ReportPattern } from './rapport.js';
import { versionsOfFlows } from './version-flux.js';

export { SCOPE_KINDS, type ScopeKind } from './perimetre.js';

/** Un périmètre en cours de composition : des identifiants par genre. */
export type ScopeDraft = Partial<Record<ScopeKind, readonly Id[]>>;

/** Un élément que le périmètre peut porter. Un flux et ses versions (D51) n'en font qu'un, `id` étant celui de la première. */
export interface ScopeChoice {
  kind: ScopeKind;
  id: Id;
  /** Les identifiants que désigne la ligne : toutes les versions d'un flux, sinon le sien. */
  ids: Id[];
  name: string;
  /** Catégories : le niveau, 0 pour une principale. */
  level?: number;
  closed: boolean;
  retained: boolean;
  /** Catégories : le nom de la catégorie retenue qui l'emporte. */
  coveredBy?: string;
}

/** Un élément retenu, comme il se lit au panneau. */
export interface ScopeRetained {
  kind: ScopeKind;
  id: Id;
  ids: Id[];
  name: string;
  closed: boolean;
  /** Il n'est plus dans le projet. */
  removed: boolean;
  /** Catégories : le nombre de sous-catégories qu'elle emporte. */
  subcategories: number;
}

/** Ce que les données relient au périmètre et qu'il ne couvre pas. */
export interface ScopeProposal {
  kind: ScopeKind;
  id: Id;
  name: string;
  why: string;
  /** Ce qu'elle ferait entrer d'autre, par nom. */
  brings: string[];
}

export interface ScopePanel {
  /** Rien à retenir : ni catégorie, ni tirelire, ni flux, ni opération, et pas d'autre compte que le principal né avec la base (D40). */
  empty: boolean;
  choices: ScopeChoice[];
  retained: ScopeRetained[];
  proposals: ScopeProposal[];
}

const sansAccent = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr');

/** Cet élément se retrouve-t-il par cette partie de son nom, sans tenir compte de la casse ni des accents ? */
export const nameMatches = (name: string, query: string): boolean => sansAccent(name).includes(sansAccent(query.trim()));

const alpha = <T extends { name: string; id: Id }>(a: T, b: T) => a.name.localeCompare(b.name, 'fr') || (a.id < b.id ? -1 : 1);

/** Les catégories d'une nature, chacune sous sa parente avec son niveau ; une boucle de parentes se range au premier. */
function categoryLevels(categories: Category[]): Array<{ c: Category; level: number }> {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const parent = (c: Category) => {
    const p = c.parentId ? byId.get(c.parentId) : undefined;
    return p && p.nature === c.nature ? p : undefined;
  };
  const inLoop = (c: Category) => {
    const seen = new Set<Id>();
    for (let p = parent(c); p && !seen.has(p.id); p = parent(p)) {
      if (p.id === c.id) return true;
      seen.add(p.id);
    }
    return false;
  };
  const children = new Map<Id, Category[]>();
  const roots: Category[] = [];
  for (const c of [...categories].sort(alpha)) {
    const p = inLoop(c) ? undefined : parent(c);
    if (!p) roots.push(c);
    else children.set(p.id, [...(children.get(p.id) ?? []), c]);
  }
  const out: Array<{ c: Category; level: number }> = [];
  const poser = (c: Category, level: number) => {
    out.push({ c, level });
    for (const x of children.get(c.id) ?? []) poser(x, level + 1);
  };
  for (const c of roots) poser(c, 0);
  return out;
}

/** La version qui nomme un flux : celle en vigueur à la date de lecture, à défaut la dernière. */
const shownVersion = (versions: PlannedFlow[], today: ISODate): PlannedFlow =>
  versions.find((f) => activeAt(f, today)) ?? [...versions].sort((a, b) => ((a.activeFrom ?? '') < (b.activeFrom ?? '') ? -1 : 1)).at(-1)!;

export function readScopePanel(ledger: Ledger, given: ScopeDraft, today: ISODate): ScopePanel {
  const idx = indexLedger(ledger);
  const rows: Record<ScopeKind, ReadonlyArray<{ id: Id; name: string; deletedAt?: string }>> = {
    categories: ledger.categories,
    tirelires: ledger.tirelires,
    accounts: ledger.accounts,
    flows: ledger.plannedFlows,
  };
  const draft = Object.fromEntries(SCOPE_KINDS.map((k) => [k, [...new Set(given[k] ?? [])]])) as Record<ScopeKind, Id[]>;
  const isAlive = (k: ScopeKind, id: Id) => rows[k].some((x) => x.id === id && !x.deletedAt);
  const live = Object.fromEntries(SCOPE_KINDS.map((k) => [k, draft[k].filter((id) => isAlive(k, id))])) as unknown as ScopeElements;

  const categories = alive(ledger.categories);
  const byId = new Map(categories.map((c) => [c.id, c]));
  const retainedCategories = new Set(live.categories);
  /** La catégorie retenue la plus proche au-dessus d'elle. */
  const coveredBy = (c: Category): Category | undefined => {
    const seen = new Set<Id>([c.id]);
    for (let p = c.parentId ? byId.get(c.parentId) : undefined; p && !seen.has(p.id); p = p.parentId ? byId.get(p.parentId) : undefined) {
      if (retainedCategories.has(p.id)) return p;
      seen.add(p.id);
    }
    return undefined;
  };
  const covered = (c: Category) => retainedCategories.has(c.id) || !!coveredBy(c);
  const under = (c: Category) => categories.filter((x) => x.id !== c.id && descends(x, c.id));
  function descends(c: Category, ancestor: Id): boolean {
    const seen = new Set<Id>([c.id]);
    for (let i = c.parentId; i && !seen.has(i); i = byId.get(i)?.parentId) {
      if (i === ancestor) return true;
      seen.add(i);
    }
    return false;
  }

  const families = versionsOfFlows(ledger);
  const choices: ScopeChoice[] = [];
  for (const nature of ['expense', 'income'] as const)
    for (const { c, level } of categoryLevels(categories.filter((x) => x.nature === nature))) {
      const above = coveredBy(c);
      choices.push({ kind: 'categories', id: c.id, ids: [c.id], name: c.name, level, closed: false, retained: retainedCategories.has(c.id), ...(above ? { coveredBy: above.name } : {}) });
    }
  for (const t of alive(ledger.tirelires).sort(alpha))
    choices.push({ kind: 'tirelires', id: t.id, ids: [t.id], name: t.name, closed: tirelireValidityState(t, idx, today) === 'closed', retained: live.tirelires.includes(t.id) });
  for (const a of alive(ledger.accounts).sort(alpha))
    choices.push({ kind: 'accounts', id: a.id, ids: [a.id], name: a.name, closed: validityState(a, today) === 'closed', retained: live.accounts.includes(a.id) });
  const flowChoices = families.map((versions): ScopeChoice => {
    const shown = shownVersion(versions, today);
    const ids = versions.map((f) => f.id);
    return { kind: 'flows', id: versions[0]!.id, ids, name: shown.name, closed: validityState(shown, today) === 'closed', retained: ids.some((i) => live.flows.includes(i)) };
  });
  choices.push(...flowChoices.sort(alpha));

  const retained: ScopeRetained[] = [];
  for (const k of SCOPE_KINDS)
    for (const id of draft[k]) {
      if (retained.some((r) => r.kind === k && r.ids.includes(id))) continue;
      const choice = choices.find((x) => x.kind === k && x.ids.includes(id));
      const c = k === 'categories' ? byId.get(id) : undefined;
      retained.push(
        choice
          ? { kind: k, id: choice.id, ids: choice.ids, name: choice.name, closed: choice.closed, removed: false, subcategories: c ? under(c).length : 0 }
          : { kind: k, id, ids: [id], name: rows[k].find((x) => x.id === id)?.name ?? id, closed: false, removed: true, subcategories: 0 },
      );
    }
  retained.sort(alpha);

  const proposals: ScopeProposal[] = [];
  const tirelires = new Map(alive(ledger.tirelires).map((t) => [t.id, t]));
  const retainedTirelires = new Set(live.tirelires);
  const names = (xs: Array<{ name: string; id: Id }>) => [...xs].sort(alpha).map((x) => x.name);
  for (const t of [...tirelires.values()].sort(alpha)) {
    if (retainedTirelires.has(t.id)) continue;
    const because = categories.filter((c) => c.tirelireId === t.id && covered(c));
    if (!because.length) continue;
    proposals.push({
      kind: 'tirelires',
      id: t.id,
      name: t.name,
      why: `C’est la tirelire par défaut de « ${names(because).join(' », « ')} ».`,
      brings: names(categories.filter((c) => c.tirelireId === t.id && !covered(c))),
    });
  }
  for (const c of [...categories].sort(alpha)) {
    if (covered(c) || !c.tirelireId || !retainedTirelires.has(c.tirelireId)) continue;
    proposals.push({
      kind: 'categories',
      id: c.id,
      name: c.name,
      why: `Sa tirelire par défaut, « ${tirelires.get(c.tirelireId)!.name} », est dans le périmètre.`,
      brings: names(under(c).filter((x) => !covered(x))),
    });
  }
  const scope = scopeOf(ledger, live);
  const partsOf = flowPartsReader(ledger);
  for (const choice of flowChoices) {
    if (choice.retained) continue;
    const versions = families.find((v) => v[0]!.id === choice.id)!;
    // Un virement entre deux comptes du projet porte aussi les autres tirelires de ce compte.
    if (versions.some((f) => f.kind === 'transfer' && f.counterpartAccountId)) continue;
    const parts = versions.flatMap((f) => partsOf(f, today).map((p) => ({ f, p })));
    const linked = parts.filter(({ p }) => (p.categoryId && byId.has(p.categoryId) && covered(byId.get(p.categoryId)!)) || (p.tirelireId && retainedTirelires.has(p.tirelireId)));
    const outside = parts.filter(({ f, p }) => !scope.flowPart(f, p));
    if (!linked.length || !outside.length) continue;
    const label = ({ categoryId, tirelireId }: { categoryId?: Id; tirelireId?: Id }) =>
      (categoryId && byId.get(categoryId)?.name) || (tirelireId && tirelires.get(tirelireId)?.name) || 'une part sans catégorie';
    proposals.push({
      kind: 'flows',
      id: choice.id,
      name: choice.name,
      why: `Une part de ce flux porte « ${[...new Set(linked.map(({ p }) => label(p)))].join(' », « ')} », mais pas tout le flux.`,
      brings: [...new Set(outside.map(({ p }) => label(p)))],
    });
  }

  // Le compte principal existe dans toute base (D40) : seul et sans rien, il ne fait pas un périmètre.
  const empty = choices.every((x) => x.kind === 'accounts' && x.id === MAIN_ACCOUNT_ID) && !alive(ledger.operations).length && !retained.length;
  return { empty, choices, retained, proposals };
}

/** Ce que la liste des patrons dit d'un patron (#631, point 1). */
export interface PatternSummary {
  /** Lié : le nom du patron fourni qu'il suit. */
  followsName?: string;
  /** Le début du périmètre, par nom. */
  scopeStart?: string;
  /** Fourni et dédié : il demandera ce qu'il doit lire. */
  asksScope: boolean;
}

export function patternSummary(ledger: Ledger, pattern: ReportPattern, offer: ReportOffer = REPORT_OFFER): PatternSummary {
  const follows = pattern.origin?.follows;
  const followed = follows === undefined ? undefined : findReportPattern(ledger, follows, offer);
  const rows = { categories: ledger.categories, tirelires: ledger.tirelires, accounts: ledger.accounts, flows: ledger.plannedFlows };
  const names = SCOPE_KINDS.flatMap((k) => ((pattern.scope?.[k] as Id[] | undefined) ?? []).map((id) => (rows[k] as Array<{ id: Id; name: string }>).find((x) => x.id === id)?.name ?? id));
  const start = names.slice(0, 2).join(', ') + (names.length > 2 ? ` et ${names.length - 2} autre${names.length > 3 ? 's' : ''}` : '');
  return {
    ...(followed ? { followsName: followed.name } : follows !== undefined ? { followsName: follows } : {}),
    ...(names.length ? { scopeStart: start } : {}),
    asksScope: (pattern.origin?.kind ?? 'provided') === 'provided' && patternRequiresScope(pattern, offer),
  };
}
