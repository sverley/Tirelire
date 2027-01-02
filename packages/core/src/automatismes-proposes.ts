/**
 * Les automatismes proposés (#537, D99) : ce que les opérations classées à la main montrent d'un
 * automatisme qui n'existe pas encore. Une proposition se constate, comme une série (D95) : sur le même
 * groupement, avec le même motif de libellé. Elle se recalcule à chaque lecture et ne s'enregistre
 * jamais (D89, I10) ; « Garder » est dans `ecran-operations.ts` (`keepAutomationProposal`).
 */
import { lectureUnie } from './copies.js';
import type { Automation, AutomationAction, AutomationSelection, Category, Cents, Id, ISODate, Ledger, Operation, SubOperation } from './model.js';
import { alive, isLocked, sourceCategoryText, shownLabel } from './model.js';
import { actionAllocation, automationApplies, automationsByRank, outcomeFor, selects } from './automations.js';
import { patternDistinguishes } from './contrepartie.js';
import { counterpartGroups, seriesPattern } from './flux-depuis-operations.js';
import { resumesSomething } from './matching.js';
import { fuzzyPattern } from './recherche-libelle.js';
import { liveSubOperations } from './suboperations.js';

/** Combien d'opérations d'un groupe, au moins, portent la catégorie qui fonde une proposition. */
const FOUNDERS_MIN = 3;

/** Une opération que la proposition nomme. */
export interface AutomationProposalOperation {
  operationId: Id;
  date: ISODate;
  /** Le libellé montré (`shownLabel`, #1026). */
  label: string;
  amount: Cents;
}

/** Une opération verrouillée du groupe classée autrement ; ses catégories, dans l'ordre de sa ventilation. */
export interface ProposalContradiction extends AutomationProposalOperation {
  categoryIds: Id[];
}

export interface AutomationProposal {
  /** Ce qui l'identifie d'une lecture à l'autre : son groupe et sa catégorie. */
  key: string;
  /** La contrepartie lue du groupe ; à défaut, son motif de paiement. */
  counterpart: string;
  accountId: Id;
  sense: 'expense' | 'income';
  /** L'automatisme tel que « Garder » l'enregistre et que « Modifier » le reprend. */
  selection: AutomationSelection;
  action: AutomationAction & { categoryId: Id };
  /** Les opérations qui la fondent, dans l'ordre des dates. */
  founders: AutomationProposalOperation[];
  contradictions: ProposalContradiction[];
  /** Les opérations que l'automatisme, au dernier rang, ferait passer de « sans catégorie » à la sienne. */
  wouldClassify: AutomationProposalOperation[];
  /** La catégorie de la banque, quand toutes celles de `wouldClassify` qui en portent une portent la même : un indice, qui ne vaut pas classement. */
  bankCategory?: string;
}

const named = (o: Operation): AutomationProposalOperation => ({ operationId: o.id, date: o.date, label: shownLabel(o), amount: o.amount });

/**
 * Un flux, une saisie ou l'appariement d'un virement interne a établi ce que l'opération porte (D24, D33).
 * Rapprocher sa copie d'une autre source n'établit rien : la proposition lit le grand livre uni (#577, D99).
 */
const established = (o: Operation) => resumesSomething(o) || !!o.transferAccountId;

/** L'élément commun à toutes les valeurs, s'il y en a un. */
function shared<T>(values: T[]): T | undefined {
  return values.every((v) => v === values[0]) ? values[0] : undefined;
}

/** Les parts vivantes de chaque opération, à tous leurs niveaux. */
export function partsByOperation(ledger: Ledger): Map<Id, SubOperation[]> {
  const out = new Map<Id, SubOperation[]>();
  for (const s of liveSubOperations(ledger.subOperations)) out.set(s.operationId, [...(out.get(s.operationId) ?? []), s]);
  return out;
}

/** Ce que montrent les opérations d'un groupe que l'utilisateur a classées (D99, « Ce qui le fonde »). */
export interface DecidedCategories {
  /** Celles d'une seule ligne, dans une catégorie vivante, par catégorie, de la plus portée à la moins portée. */
  ranked: Array<[categoryId: Id, operations: Operation[]]>;
  /** Celles de plusieurs lignes. */
  split: Operation[];
  /** La catégorie que portent le plus d'opérations, si aucune autre n'est portée par autant. */
  leading?: [categoryId: Id, operations: Operation[]];
}

/** Les catégories que l'utilisateur a données aux opérations d'un groupe (D22, D99) : pour l'automatisme proposé et pour la catégorie proposée (#992). */
export function decidedCategories(operations: Operation[], partsOf: ReadonlyMap<Id, SubOperation[]>, categories: ReadonlySet<Id>): DecidedCategories {
  const byCategory = new Map<Id, Operation[]>();
  const split: Operation[] = [];
  for (const o of operations.filter((x) => isLocked(x) && !established(x))) {
    const ps = partsOf.get(o.id) ?? [];
    if (ps.length > 1) split.push(o);
    const categoryId = ps.length === 1 ? ps[0]!.categoryId : undefined;
    if (categoryId && categories.has(categoryId)) byCategory.set(categoryId, [...(byCategory.get(categoryId) ?? []), o]);
  }
  const ranked = [...byCategory].sort((a, b) => b[1].length - a[1].length);
  const [first, second] = ranked;
  return { ranked, split, ...(first && second?.[1].length !== first[1].length ? { leading: first } : {}) };
}

const compareText = (a: string, b: string) => a.localeCompare(b, 'fr');

/** Pourquoi aucune sélection ne réunit des opérations : un libellé que rien ne reconnaît, trop de textes, ou elle retiendrait ce qu'un flux ou un appariement a établi. */
export type GatheringRefusal = 'noPattern' | 'tooManyTexts' | 'established';

/** Au-delà, le critère ne se lit plus d'un regard (#1073, D26). */
const TEXTS_MAX = 5;

/**
 * La sélection qui réunit des opérations (D99, « Ce qu'il retient » ; D26, #1023, #1073), données par groupe de semblables :
 * leur compte et leur sens, pour seule borne de montant, quand elles les partagent, et une recherche floue (#1075) qui
 * reconnaît chacune d'elles. Pour un groupe, les mots du motif d'une série ; pour plusieurs, ceux de leur motif commun s'il
 * ne retient rien hors d'elles, sinon l'un ou l'autre des textes des groupes. Aucun n'est fait du seul vocabulaire bancaire. `selected` : les
 * opérations de `ledger`, uni (#577), qu'elle retient. Refusée aussi quand elle retiendrait ce qu'un flux ou un
 * appariement a établi (D33).
 */
export function gatheringSelection(ledger: Ledger, groups: Operation[][]): { selection: AutomationSelection; selected: Operation[] } | { refusal: GatheringRefusal } {
  const founders = groups.flat();
  const accountId = shared(founders.map((o) => o.accountId));
  const sign = shared(founders.map((o) => Math.sign(o.amount)));
  /** Les mots du motif d'une série, s'il distingue quelque chose, et si la recherche floue qu'ils font reconnaît chacune. */
  const textOf = (operations: Operation[]): string | undefined => {
    const pattern = seriesPattern(operations, (labelPattern) => (o) => selects({ labelPattern }, o))?.pattern;
    if (!pattern || !patternDistinguishes(pattern)) return undefined;
    const text = pattern.split('.*').join(' ');
    const labelPattern = fuzzyPattern([text])!;
    return operations.every((o) => selects({ labelPattern }, o)) ? text : undefined;
  };
  const gather = (...texts: string[]) => {
    const labelPattern = fuzzyPattern(texts)!;
    // Le sens est la seule borne de montant : au plus -1 centime, ou au moins 1.
    const selection: AutomationSelection = { labelPattern, ...(accountId ? { accountId } : {}), ...(sign === -1 ? { amountMax: -1 } : sign === 1 ? { amountMin: 1 } : {}) };
    return { selection, selected: alive(ledger.operations).filter((o) => selects(selection, o)) };
  };
  // Gardé, l'automatisme écrirait par-dessus ce qu'un flux ou un appariement a donné (D33).
  const unlessEstablished = (g: ReturnType<typeof gather>) => (g.selected.some(established) ? { refusal: 'established' as const } : g);

  const common = textOf(founders);
  if (common) {
    const g = gather(common);
    const ids = new Set(founders.map((o) => o.id));
    if (groups.length === 1 || g.selected.every((o) => ids.has(o.id))) return unlessEstablished(g);
  }
  if (groups.length < 2) return { refusal: 'noPattern' };
  const texts = new Set<string>();
  for (const operations of groups) {
    const text = textOf(operations);
    if (!text) return { refusal: 'noPattern' };
    texts.add(text);
  }
  if (texts.size > TEXTS_MAX) return { refusal: 'tooManyTexts' };
  // L'ordre des textes ne dépend ni de celui des opérations désignées, ni de celui des groupes.
  return unlessEstablished(gather(...[...texts].sort()));
}

/**
 * Les automatismes que le grand livre propose (#537, points 2 à 5), de celui qui classerait le plus
 * d'opérations à celui qui en classerait le moins. Rien ne s'écrit : le même grand livre rend la même
 * liste, dans le même ordre.
 */
export function automationProposals(ledger: Ledger): AutomationProposal[] {
  ledger = lectureUnie(ledger);
  const categories = new Map<Id, Category>(alive(ledger.categories).map((c) => [c.id, c]));
  const tirelires = new Set(alive(ledger.tirelires).map((t) => t.id));
  const accountNames = new Map(ledger.accounts.map((a) => [a.id, a.name]));
  const automations = automationsByRank(ledger);
  const living = new Set(categories.keys());
  const partsOf = partsByOperation(ledger);
  const parts = (o: Operation) => partsOf.get(o.id) ?? [];
  const without = new Map<Id, boolean>();
  /** Les automatismes existants et les flux appliqués, l'opération reste-t-elle sans catégorie ? */
  const unclassified = (o: Operation): boolean => {
    let r = without.get(o.id);
    if (r === undefined) without.set(o.id, (r = !outcomeFor(o, automations, categories, parts(o).filter((s) => !s.parentId)).allocation.some((l) => l.categoryId)));
    return r;
  };

  const out: AutomationProposal[] = [];
  for (const g of counterpartGroups(ledger)) {
    // Ne compte que ce que l'utilisateur a décidé (D22).
    const { ranked, split, leading } = decidedCategories(g.operations, partsOf, living);
    if (!leading || leading[1].length < FOUNDERS_MIN) continue;
    const [categoryId, founders] = leading;

    const proposed = gatheringSelection(ledger, [founders]);
    if ('refusal' in proposed) continue;
    const { selection, selected } = proposed;
    const { accountId, amount } = founders[0]!;
    const sense = amount < 0 ? 'expense' : 'income';
    // Un automatisme de même catégorie qui les retient déjà toutes rend la proposition inutile.
    const sameCategory = (a: Automation) => {
      const lines = actionAllocation(a.action, categories);
      return lines?.length === 1 && lines[0]!.categoryId === categoryId;
    };
    if (automations.some((a) => sameCategory(a) && founders.every((o) => automationApplies(a, o)))) continue;

    const tirelireId = shared(founders.map((o) => parts(o)[0]!.tirelireId));
    const action: AutomationProposal['action'] = { categoryId, ...(tirelireId && tirelires.has(tirelireId) ? { tirelireId } : {}), state: 'reconcile' };
    // Au dernier rang : tout automatisme existant écrit après lui.
    const last = [...automations, { id: '', selection, action, rank: '' }];
    const wouldClassify = selected.filter((o) => !isLocked(o) && unclassified(o) && outcomeFor(o, last, categories).allocation.some((l) => l.categoryId === categoryId));
    const bankCategory = shared(wouldClassify.flatMap((o) => sourceCategoryText(o) || []));
    const contradictions = [...ranked.slice(1).flatMap(([, ops]) => ops), ...split];
    const read = g.counterpart ?? g.payment!;
    const byDate = (a: Operation, b: Operation) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1);
    out.push({
      key: [accountId, sense, g.counterpart ?? '', g.payment ?? '', categoryId].join('|'),
      counterpart: read,
      accountId,
      sense,
      selection,
      action,
      founders: founders.map(named),
      contradictions: contradictions.sort(byDate).map((o) => ({ ...named(o), categoryIds: [...new Set(parts(o).flatMap((s) => (s.categoryId ? [s.categoryId] : [])))] })),
      wouldClassify: wouldClassify.sort(byDate).map(named),
      ...(bankCategory ? { bankCategory } : {}),
    });
  }
  return out.sort(
    (a, b) =>
      b.wouldClassify.length - a.wouldClassify.length ||
      b.founders.length - a.founders.length ||
      compareText(a.counterpart, b.counterpart) ||
      compareText(accountNames.get(a.accountId) ?? '', accountNames.get(b.accountId) ?? '') ||
      (a.key < b.key ? -1 : 1),
  );
}
