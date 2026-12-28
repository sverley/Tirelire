/**
 * Bilan et calibrage : budget vs réel par période, moyennes glissantes,
 * suggestions de cibles, provisions provisionné vs payé.
 */
import { lectureUnie } from './copies.js';
import type { Category, Cents, Tirelire, Id, ISODate, Ledger, Need, Operation } from './model.js';
import type { PartScope } from './perimetre.js';
import type { CountedLine } from './suboperations.js';
import { expectedReserves } from './reserve-attendue.js';
import { alive, dueDateFlowForNeed, needActive, needName, realizedOccurrence } from './model.js';
import { tirelireBalance, indexLedger, needCruise, needSnapshots, type LedgerIndex, type TirelireEntry } from './balances.js';
import { occurrencesBetween, budgetPeriodContaining, previousPeriod, type Period } from './periods.js';
import { addDays, diffDays } from './dates.js';
import { categoryRows } from './rangement-categories.js';
import { enLecture } from './lecture-gardee.js';

export interface PeriodSpend {
  key: string;
  label: string;
  /** Dépensé (positif) ; revenus comptés en négatif pour les catégories de revenus. */
  spent: Cents;
  /** Dont ponctuel (exclu des moyennes). */
  oneOff: Cents;
  /** Nombre d'opérations, chacune une fois, même ventilée en plusieurs parts de la ligne (#566). */
  count: number;
  /**
   * Historique incomplet : la période commence avant la première opération connue (D25).
   * Une comparaison avec une période complète serait trompeuse.
   */
  partial: boolean;
}

export interface CategoryReview {
  categoryId?: Id;
  tirelireId?: Id;
  name: string;
  nature: 'expense' | 'income';
  /** Son niveau dans le rangement des catégories (`categoryRows`) ; 1 pour la ligne « Budget » d'une tirelire (#566). */
  level: number;
  /** La catégorie sous laquelle la ligne se lit ; absente au premier niveau. */
  parentId?: Id;
  /** La ligne « … sans sous-catégorie » : ce qui est classé sur la catégorie `categoryId` elle-même, qui a des sous-catégories. */
  withoutSubcategory?: true;
  /** Cible par période (budget lié), s'il y en a une. */
  target?: Cents;
  periods: PeriodSpend[];
  /** Moyennes hors ponctuel, sur les N dernières périodes terminées et complètes ayant des données. */
  avg3: Cents;
  avg6: Cents;
  avg12: Cents;
  /** La moyenne de la durée : la même, sur toutes les périodes lues terminées et complètes ayant des données (#560). */
  average: Cents;
  min: Cents;
  max: Cents;
  last: Cents;
  /** Cible suggérée : moyenne 6 périodes + 5 %, arrondie à la dizaine d'euros. */
  suggestion?: Cents;
  totalSpent: Cents;
}

/**
 * Dotation récurrente d'une tirelire par période (somme des croisières de ses besoins récurrents),
 * undefined sans besoin récurrent. `asOf` choisit la version du budget en vigueur (D50) : sans
 * cela, un budget clos l'an dernier servirait encore de cible aujourd'hui.
 */
export function recurringPerPeriod(ledger: Ledger, e: Tirelire, asOf?: ISODate): Cents | undefined {
  const needs = alive(ledger.needs).filter((n) => n.tirelireId === e.id && n.kind === 'recurring' && (asOf === undefined || needActive(n, asOf)));
  if (needs.length === 0) return undefined;
  return needs.reduce((s, n) => s + needCruise(n), 0);
}

/** Les N périodes de paie jusqu'à celle qui contient `asOf` (incluse), de la plus ancienne à la plus récente. */
export function lastPeriods(ledger: Ledger, asOf: ISODate, n: number): Period[] {
  const startDay = ledger.settings.periodStartDay;
  const out: Period[] = [];
  let p = budgetPeriodContaining(asOf, startDay);
  for (let i = 0; i < n; i++) {
    out.unshift(p);
    p = previousPeriod(p, startDay);
  }
  return out;
}

/** Date de la première opération connue, tous comptes confondus (undefined sans opération). */
export function historyStart(ledger: Ledger): ISODate | undefined {
  ledger = lectureUnie(ledger);
  let first: ISODate | undefined;
  for (const o of alive(ledger.operations)) if (first === undefined || o.date < first) first = o.date;
  return first;
}

function average(values: Cents[]): Cents {
  if (values.length === 0) return 0;
  return Math.round(values.reduce((s, v) => s + v, 0) / values.length);
}

function roundToTen(c: Cents): Cents {
  return Math.round(c / 1000) * 1000;
}

/**
 * Les parts que « Ce qui a été dépensé » compte, chacune avec la période, parmi celles données, où elle
 * tombe : à sa propre date (#184), hors virement interne, hors lissage décidé, qui compte comme des
 * dotations (D88, #184), et hors renflouement (D49), qui fausserait les moyennes — un cadeau gonflerait le
 * revenu moyen, un virement interne compterait deux fois ; `reviewReplenishments` le compte ailleurs.
 * Avec `asOf`, une opération datée d'après la date de lecture ne compte pas (#560) ; avec `scope`, seules
 * comptent les parts qu'il retient (#628).
 */
export function* reviewedLines(idx: LedgerIndex, periods: Period[], asOf?: ISODate, scope?: PartScope): Generator<{ op: Operation; line: CountedLine; period: number }> {
  for (const op of idx.operationsById.values()) {
    if (op.transferAccountId || idx.smoothingOperations.has(op.id) || (asOf !== undefined && op.date > asOf)) continue;
    for (const line of idx.linesByOperation.get(op.id) ?? []) {
      if (line.replenishment || (scope && !scope.part(op, line))) continue;
      const period = periods.findIndex((p) => line.date >= p.start && line.date <= p.end);
      if (period >= 0) yield { op, line, period };
    }
  }
}

/** Toute date, pour lire `reviewedLines` sans se borner à des périodes. */
export const ANY_DATE: Period[] = [{ key: 'any', label: '', start: '0000-01-01', end: '9999-12-31' }];

/** Les dépenses d'une catégorie qu'aucune tirelire ne porte : leur nombre, une par part, et leur somme, dépensé en positif. */
export interface UnattachedCategory {
  categoryId: Id;
  name: string;
  count: number;
  total: Cents;
}

/**
 * Les dépenses sans tirelire sur ces périodes, par catégorie de dépense vivante (#623) : les parts que
 * « Ce qui a été dépensé » compte, qui portent la catégorie et aucune tirelire, héritage compris (D88).
 */
export function unattachedByCategory(ledger: Ledger, idx: LedgerIndex, periods: Period[], asOf?: ISODate): Map<Id, UnattachedCategory> {
  const depenses = new Map(alive(ledger.categories).filter((c) => c.nature === 'expense').map((c) => [c.id, c]));
  const out = new Map<Id, UnattachedCategory>();
  for (const { line } of reviewedLines(idx, periods, asOf)) {
    const c = line.categoryId && !line.tirelireId ? depenses.get(line.categoryId) : undefined;
    if (!c) continue;
    const u = out.get(c.id) ?? { categoryId: c.id, name: c.name, count: 0, total: 0 };
    u.count++;
    u.total -= line.amount;
    out.set(c.id, u);
  }
  return out;
}

/**
 * Les périodes qu'une moyenne peut lire, par leur rang : terminées à `asOf` (sans `asOf`, toutes) et
 * complètes — la période partielle, qui commence avant la première opération connue, n'y entre pas (D25).
 */
export function completePeriods(ledger: Ledger, periods: Period[], asOf?: ISODate): number[] {
  const firstKnown = historyStart(ledger);
  return periods.flatMap((p, i) => (firstKnown !== undefined && p.start >= firstKnown && (asOf === undefined || p.end < asOf) ? [i] : []));
}

/** Le nombre de périodes terminées et complètes qu'il faut pour suggérer une cible ou proposer un budget (#459). */
export const MIN_CALIBRATION_PERIODS = 2;

/** Ce qu'une suite de dépenses par période demande : le montant suggéré, la moyenne qui le fonde, et combien des dernières périodes elle lit. */
export interface Calibration {
  amount: Cents;
  average: Cents;
  periods: number;
}

/**
 * La seule règle de calibrage (#459, principe 13), de la cible suggérée du Bilan comme d'un budget
 * proposé : la moyenne des six dernières périodes, des trois dernières s'il y en a moins de six, des deux
 * s'il n'y en a que deux, plus 5 %, arrondie à la dizaine d'euros. Rien avec moins de deux périodes.
 */
export function calibrate(perPeriod: Cents[]): Calibration | undefined {
  if (perPeriod.length < MIN_CALIBRATION_PERIODS) return undefined;
  const read = perPeriod.slice(perPeriod.length >= 6 ? -6 : -3);
  const mean = average(read);
  return { amount: roundToTen(Math.round(mean * 1.05)), average: mean, periods: read.length };
}

/**
 * Les dépenses hors ponctuelles que les moyennes et la règle de calibrage lisent, sur les périodes de rang
 * `complete` : celles d'avant la première opération de la ligne n'y entrent pas.
 */
export function averagedSpending(periods: PeriodSpend[], complete: ReadonlySet<number>): Cents[] {
  const first = periods.findIndex((p) => p.count > 0);
  return first < 0 ? [] : periods.flatMap((p, i) => (i >= first && complete.has(i) ? [p.spent - p.oneOff] : []));
}

/**
 * Bilan par catégorie (et par tirelire budget) sur les périodes données. La ligne d'une catégorie compte ce
 * qui est classé sur elle et sur chacune de ses descendantes, à tout niveau, au rangement de `categoryRows`
 * (#566) ; ses sous-catégories la suivent, après la part classée sur elle-même, quand il y en a une.
 * Additionner des lignes, c'est donc n'en prendre que d'un même niveau, sous une même parente (D88).
 * Une opération compte dans la période de sa date. Les virements internes sont exclus.
 * Les moyennes et la cible suggérée ne lisent que des périodes terminées à `asOf` (la période
 * en cours n'y entre pas) et complètes (la période partielle, D25, n'y entre pas) ; sans `asOf`,
 * seule la période partielle est écartée. Avec `scope`, seules comptent les parts qu'il retient (#628).
 */
export function reviewCategories(ledger: Ledger, periods: Period[], asOf?: ISODate, scope?: PartScope): CategoryReview[] {
  const idx = indexLedger(ledger);
  const categories = alive(ledger.categories);
  const tirelires = alive(ledger.tirelires);
  const byKey = new Map<string, CategoryReview>();
  const firstKnown = historyStart(ledger);
  const partial = (p: Period) => firstKnown === undefined || p.start < firstKnown;
  const complete = new Set(completePeriods(ledger, periods, asOf));
  const ensure = (key: string, init: () => Omit<CategoryReview, 'periods' | 'avg3' | 'avg6' | 'avg12' | 'average' | 'min' | 'max' | 'last' | 'totalSpent'>) => {
    let r = byKey.get(key);
    if (!r) {
      r = { ...init(), periods: periods.map((p) => ({ key: p.key, label: p.label, spent: 0, oneOff: 0, count: 0, partial: partial(p) })), avg3: 0, avg6: 0, avg12: 0, average: 0, min: 0, max: 0, last: 0, totalSpent: 0 };
      byKey.set(key, r);
    }
    return r;
  };
  // Toutes les catégories et tirelires à besoin récurrent apparaissent, même sans dépense.
  const budgetOf = new Map<Id, Cents>();
  for (const e of tirelires) {
    const t = recurringPerPeriod(ledger, e, periods[periods.length - 1]!.start);
    if (t !== undefined) budgetOf.set(e.id, t);
  }
  const rows = new Map(categoryRows(ledger).map((x) => [x.c.id, x]));
  /** Une catégorie et ses parentes, de la plus proche à celle du premier niveau. */
  const chain = (id: Id): Category[] => {
    const out: Category[] = [];
    for (let c = rows.get(id)?.c; c; c = rows.get(c.id)?.parent) out.push(c);
    return out;
  };
  // Une ligne se compare au budget de la tirelire par défaut de sa catégorie quand elle couvre toutes les
  // catégories vivantes qui y sont liées, et aucune qui soit liée à une autre tirelire (D32) ; ailleurs, seule
  // la ligne Budget le fait.
  const linked = new Map<Id, number>();
  const linkedUnder = new Map<Id, Map<Id, number>>();
  const known = new Set(tirelires.map((t) => t.id));
  for (const c of categories) {
    if (!c.tirelireId || !known.has(c.tirelireId)) continue;
    linked.set(c.tirelireId, (linked.get(c.tirelireId) ?? 0) + 1);
    for (const x of chain(c.id)) {
      const under = linkedUnder.get(x.id) ?? new Map<Id, number>();
      linkedUnder.set(x.id, under.set(c.tirelireId, (under.get(c.tirelireId) ?? 0) + 1));
    }
  }
  const compared = (c: Category): boolean => {
    const under = linkedUnder.get(c.id);
    return !!c.tirelireId && under?.size === 1 && under.get(c.tirelireId) === linked.get(c.tirelireId);
  };
  for (const c of categories) {
    const { level, parent } = rows.get(c.id)!;
    const target = c.tirelireId && compared(c) ? budgetOf.get(c.tirelireId) : undefined;
    ensure(`cat:${c.id}`, () => ({
      categoryId: c.id,
      name: c.name,
      nature: c.nature,
      level,
      ...(parent ? { parentId: parent.id } : {}),
      ...(target !== undefined && c.tirelireId ? { tirelireId: c.tirelireId, target } : {}),
    }));
  }
  for (const [tirelireId, target] of budgetOf) {
    const e = tirelires.find((x) => x.id === tirelireId)!;
    ensure(`env:${e.id}`, () => ({ tirelireId: e.id, name: `Budget « ${e.name} »`, nature: 'expense', level: 1, target }));
  }
  // Les parts d'une opération se suivent : retenir la dernière opération comptée suffit pour ne la compter qu'une fois.
  const lastCounted = new Map<PeriodSpend, Id>();
  for (const { op, line, period } of reviewedLines(idx, periods, asOf, scope)) {
    const targets: CategoryReview[] = [];
    const lineage = line.categoryId ? chain(line.categoryId) : [];
    if (lineage.length) {
      const c = lineage[0]!;
      targets.push(...lineage.map((x) => byKey.get(`cat:${x.id}`)!));
      targets.push(ensure(`own:${c.id}`, () => ({ categoryId: c.id, name: `${c.name} sans sous-catégorie`, nature: c.nature, level: rows.get(c.id)!.level + 1, parentId: c.id, withoutSubcategory: true })));
    }
    if (line.tirelireId && budgetOf.has(line.tirelireId)) targets.push(byKey.get(`env:${line.tirelireId}`)!);
    for (const t of targets) {
      const ps = t.periods[period]!;
      const spent = t.nature === 'income' ? line.amount : -line.amount;
      ps.spent += spent;
      if (lastCounted.get(ps) !== op.id) ps.count++;
      lastCounted.set(ps, op.id);
      if (op.oneOff) ps.oneOff += spent;
    }
  }
  /** Les lignes à montrer, par la catégorie sous laquelle elles se lisent (undefined : le premier niveau). */
  const shown = new Map<Id | undefined, CategoryReview[]>();
  for (const r of byKey.values()) {
    const regular = r.periods.map((p) => p.spent - p.oneOff);
    // On ignore les périodes sans aucune opération en tête de série (avant le début de l'historique).
    const firstIdx = r.periods.findIndex((p) => p.count > 0);
    const series = firstIdx < 0 ? [] : regular.slice(firstIdx);
    const averaged = averagedSpending(r.periods, complete);
    r.avg3 = average(averaged.slice(-3));
    r.avg6 = average(averaged.slice(-6));
    r.avg12 = average(averaged.slice(-12));
    r.average = average(averaged);
    r.min = series.length ? Math.min(...series) : 0;
    r.max = series.length ? Math.max(...series) : 0;
    r.last = series[series.length - 1] ?? 0;
    r.totalSpent = r.periods.reduce((s, p) => s + p.spent, 0);
    const suggested = r.tirelireId && r.nature === 'expense' ? calibrate(averaged) : undefined;
    if (suggested) r.suggestion = suggested.amount;
    if (series.length > 0 || r.target !== undefined) shown.set(r.parentId, [...(shown.get(r.parentId) ?? []), r]);
  }
  // Une sous-catégorie comparée au budget se montre sans dépense : ses parentes se montrent alors aussi, pour qu'elle se lise sous elles.
  for (const r of [...shown.values()].flat()) {
    for (const x of r.parentId ? chain(r.parentId) : []) {
      const parente = byKey.get(`cat:${x.id}`)!;
      const siblings = shown.get(parente.parentId) ?? [];
      if (!siblings.includes(parente)) shown.set(parente.parentId, [...siblings, parente]);
    }
  }
  const inOrder = (parentId: Id | undefined): CategoryReview[] =>
    (shown.get(parentId) ?? [])
      .sort((a, b) => Number(!!b.withoutSubcategory) - Number(!!a.withoutSubcategory) || b.totalSpent - a.totalSpent)
      .flatMap((r) => (r.categoryId && !r.withoutSubcategory ? [r, ...inOrder(r.categoryId)] : [r]));
  return dropLoneOwnRows(inOrder(undefined));
}

/** Sans autre ligne sous sa catégorie, la ligne « sans sous-catégorie » la répéterait : elle tombe (#566). */
export function dropLoneOwnRows<T extends { parentId?: Id; withoutSubcategory?: true }>(rows: T[]): T[] {
  const withSubcategory = new Set(rows.filter((r) => !r.withoutSubcategory).map((r) => r.parentId));
  return rows.filter((r) => !r.withoutSubcategory || withSubcategory.has(r.parentId));
}

/** Ce qui reste à classer sur les périodes lues : le nombre d'opérations et la somme de leurs parts. */
export interface ToClassify {
  count: number;
  /** Somme des parts, en positif. */
  total: Cents;
}

/**
 * Les dépenses à classer (D22, #534) : les opérations de débit dont une part, à sa date dans une
 * période lue, n'est portée ni par une catégorie ni par une tirelire — hors virement interne et hors
 * lissage décidé (D88), comme `reviewCategories`. Les périodes lues sont celles des moyennes : terminées
 * à `asOf` et complètes (D25).
 */
export function unclassifiedSpending(ledger: Ledger, periods: Period[], asOf?: ISODate): ToClassify {
  const read = completePeriods(ledger, periods, asOf).map((i) => periods[i]!);
  const operations = unclassifiedOperations(indexLedger(ledger), read);
  return { count: operations.length, total: operations.reduce((s, x) => s - x.amount, 0) };
}

/**
 * Les dépenses à classer datées dans ces périodes, une par opération, avec la somme signée de ses parts à
 * classer (`unclassifiedSpending`). Avec `sign` à 1, les entrées à classer, à la même définition ; avec
 * `asOf`, seules les opérations datées au plus tard de la date de lecture (#560) ; avec `scope`, les seules
 * parts qu'il retient (#628).
 */
export function unclassifiedOperations(idx: LedgerIndex, periods: Period[], sign: 1 | -1 = -1, asOf?: ISODate, scope?: PartScope): Array<{ op: Operation; amount: Cents }> {
  const out: Array<{ op: Operation; amount: Cents }> = [];
  for (const op of idx.operationsById.values()) {
    if (op.transferAccountId || idx.smoothingOperations.has(op.id) || (asOf !== undefined && op.date > asOf)) continue;
    // La saisie de montant nul qui fait changer l'argent de côté (#930) : sa part au non affecté n'est pas à classer.
    const coteChange = op.origin === 'manual' && op.amount === 0;
    const parts = (idx.linesByOperation.get(op.id) ?? []).filter((l) => !l.categoryId && !l.tirelireId && !(coteChange && l.replenishment === 'internal') && l.amount * sign > 0 && periods.some((p) => l.date >= p.start && l.date <= p.end) && (!scope || scope.part(op, l)));
    if (parts.length) out.push({ op, amount: parts.reduce((s, l) => s + l.amount, 0) });
  }
  return out;
}

/**
 * La moyenne que le Bilan retient pour les `horizon` périodes lues (#530, #560) : la moyenne de la durée,
 * que les moyennes sur 3, 6 et 12 périodes égalent jusqu'à ce nombre.
 */
export function reviewAverage(r: CategoryReview, horizon: number): Cents {
  return horizon <= 3 ? r.avg3 : horizon <= 6 ? r.avg6 : horizon <= 12 ? r.avg12 : r.average;
}

/** L'écart de la moyenne retenue à la cible ; aucun sans cible. Positif : au-dessus du budget. */
export function reviewGap(r: CategoryReview, horizon: number): Cents | undefined {
  return r.target === undefined ? undefined : reviewAverage(r, horizon) - r.target;
}

/** Ce qu'une ligne de « Ce qui a été dépensé » peut conclure de la comparaison au budget. */
export type BudgetVerdict = 'over' | 'under' | 'none-classified' | undefined;

/**
 * Pourquoi la ligne « Budget » d'une tirelire ne se compare pas, ou pas en entier (#623, point 1) :
 * « unattached » : des dépenses des périodes affichées, sans tirelire, sont dans une catégorie qui lui est
 * reliée (D32) ; « no-category » : aucune catégorie ne lui est reliée, et aucune dépense, à aucune date, ne
 * lui est rattachée ; « no-spending » : rien n'a été dépensé, et rien ne reste à classer.
 */
export type AttachmentGap =
  | { reason: 'unattached'; count: number; total: Cents; categories: UnattachedCategory[] }
  | { reason: 'no-category' }
  | { reason: 'no-spending' };

export interface BudgetLine {
  review: CategoryReview;
  /** Moyenne du nombre de périodes choisi. */
  average: Cents;
  /** Écart de la moyenne à la cible (positif : au-dessus), pour une ligne qui a une cible et des dépenses classées. */
  gap?: Cents;
  /** « over » : au moins 10 € au-dessus ; « under » : au moins 10 € dessous, et rien à classer ni à rattacher ; « none-classified » : aucune dépense classée, sur une ligne qui a une cible ou dont une sous-catégorie en a une. */
  verdict: BudgetVerdict;
  /** Cible suggérée, seulement quand rien ne reste à classer ni à rattacher. */
  suggestion?: Cents;
  /** Pour la ligne « Budget » d'une tirelire seulement : pourquoi elle ne se compare pas ; absent si rien n'est à en dire. */
  attachment?: AttachmentGap;
}

export interface BudgetComparison {
  lines: BudgetLine[];
  /** Ce qui reste à classer, quand au moins une ligne a une cible ; sinon absent. */
  toClassify?: ToClassify;
}

/** Une ligne « Budget « tirelire » » de « Ce qui a été dépensé », et non celle d'une catégorie. */
export function isTirelireLine(r: CategoryReview): boolean {
  return r.categoryId === undefined && r.tirelireId !== undefined;
}

/** Ce qui dit, pour chaque ligne « Budget », pourquoi elle ne se compare pas (`AttachmentGap`) : la première raison qui s'applique. */
function attachmentGaps(ledger: Ledger, periods: Period[], toClassify: number, asOf?: ISODate): (r: CategoryReview) => AttachmentGap | undefined {
  const idx = indexLedger(ledger);
  const sansTirelire = unattachedByCategory(ledger, idx, periods, asOf);
  const reliees = new Map<Id, Id[]>();
  for (const c of alive(ledger.categories)) if (c.tirelireId) reliees.set(c.tirelireId, [...(reliees.get(c.tirelireId) ?? []), c.id]);
  const rattachees = new Set<Id>();
  for (const { line } of reviewedLines(idx, ANY_DATE)) if (line.tirelireId) rattachees.add(line.tirelireId);
  return (r) => {
    if (!isTirelireLine(r)) return undefined;
    const siennes = reliees.get(r.tirelireId!) ?? [];
    const categories = siennes.flatMap((id) => sansTirelire.get(id) ?? []).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
    if (categories.length) return { reason: 'unattached', count: categories.reduce((s, c) => s + c.count, 0), total: categories.reduce((s, c) => s + c.total, 0), categories };
    if (!siennes.length && !rattachees.has(r.tirelireId!)) return { reason: 'no-category' };
    if (toClassify === 0 && r.periods.every((p) => p.count === 0)) return { reason: 'no-spending' };
    return undefined;
  };
}

/**
 * La comparaison au budget, ce que chaque ligne peut en conclure (D89, #534) : tant qu'une dépense
 * reste à classer sur les périodes lues, aucune ligne ne conclut « sous le budget » ni ne suggère
 * de cible ; « au-dessus » reste vrai, puisque ce qui reste à classer ne peut qu'ajouter à la dépense.
 * De même pour la ligne d'une tirelire à qui des dépenses de ses catégories ne sont pas rattachées (#623).
 */
export function readBudgetComparison(ledger: Ledger, periods: Period[], horizon: number, asOf?: ISODate): BudgetComparison {
  return enLecture(ledger, () => lireLaComparaison(ledger, periods, horizon, asOf));
}

function lireLaComparaison(ledger: Ledger, periods: Period[], horizon: number, asOf?: ISODate): BudgetComparison {
  const classer = unclassifiedSpending(ledger, periods, asOf);
  const pourquoi = attachmentGaps(ledger, periods, classer.count, asOf);
  const lines = reviewCategories(ledger, periods, asOf).map((r): BudgetLine => {
    const average = reviewAverage(r, horizon);
    const attachment = pourquoi(r);
    const complet = classer.count === 0 && attachment?.reason !== 'unattached';
    const suite = { ...(complet && r.suggestion !== undefined ? { suggestion: r.suggestion } : {}), ...(attachment ? { attachment } : {}) };
    if (r.periods.every((p) => p.count === 0)) return { review: r, average, verdict: 'none-classified', ...(attachment ? { attachment } : {}) };
    if (r.target === undefined) return { review: r, average, verdict: undefined, ...suite };
    const gap = reviewGap(r, horizon)!;
    const verdict: BudgetVerdict = gap >= 1000 ? 'over' : gap <= -1000 && complet ? 'under' : undefined;
    return { review: r, average, gap, verdict, ...suite };
  });
  const aCible = lines.some((l) => l.review.target !== undefined);
  return { lines, ...(classer.count > 0 && aCible ? { toClassify: classer } : {}) };
}

export interface ProvisionReview {
  needId: Id;
  tirelireId: Id;
  name: string;
  dueDate: ISODate;
  /** Montant prévu de l'échéance. */
  target: Cents;
  /** Ce que le besoin retient la veille de l'échéance : sa part du solde de la tirelire, dans l'ordre des priorités (D29). */
  provisioned: Cents;
  /** Ce que le prélèvement du besoin a débité sur la tirelire autour de l'échéance (positif) ; 0 sans prélèvement rattaché. */
  paid: Cents;
  /** paid − target : positif = l'échéance a coûté plus cher que prévu ; 0 quand rien n'est lu comme payé. */
  variance: Cents;
}

/** Ce qu'un prélèvement a débité sur une tirelire autour d'une échéance : ses écritures à quinze jours au plus de `due`. */
export function provisionPayments(idx: LedgerIndex, alive: Map<Id, Operation>, tirelireId: Id, flowId: Id, due: ISODate): TirelireEntry[] {
  return (idx.entriesByTirelire.get(tirelireId) ?? []).filter((x) => x.effect < 0 && realizedOccurrence(x.operation, alive)?.flowId === flowId && Math.abs(diffDays(x.date, due)) <= 15);
}

/**
 * Pour chaque besoin à échéance, les échéances passées : provisionné (part du besoin la veille) vs payé
 * (ce que le prélèvement du besoin a débité, comme `dueDateShortfalls` le lit ; sans prélèvement
 * rattaché, rien n'est lu comme payé et l'écart est nul).
 */
export function reviewProvisions(ledger: Ledger, from: ISODate, asOf: ISODate): ProvisionReview[] {
  return enLecture(ledger, () => lireLesProvisions(ledger, from, asOf));
}

function lireLesProvisions(ledger: Ledger, from: ISODate, asOf: ISODate): ProvisionReview[] {
  const idx = indexLedger(ledger);
  const vivantes = new Map(alive(ledger.operations).map((o) => [o.id, o]));
  const out: ProvisionReview[] = [];
  for (const n of alive(ledger.needs).filter((x): x is Need & { periodicity: NonNullable<Need['periodicity']> } => x.kind === 'dueDate' && !!x.periodicity)) {
    const e = idx.tireliresById.get(n.tirelireId);
    if (!e) continue;
    const target = n.amount ?? 0;
    const debut = n.activeFrom && n.activeFrom > from ? n.activeFrom : from;
    const fin = n.activeTo && n.activeTo < asOf ? n.activeTo : asOf;
    for (const due of occurrencesBetween(n.periodicity, debut, fin)) {
      const veille = addDays(due, -1);
      const actifs = (idx.needsByTirelire.get(e.id) ?? []).filter((x) => needActive(x, budgetPeriodContaining(veille, idx.startDay).start));
      const part = needSnapshots(e, actifs, tirelireBalance(e, idx, veille), budgetPeriodContaining(veille, idx.startDay), idx.startDay, undefined, expectedReserves(e, actifs, idx, veille, true)).find((x) => x.needId === n.id);
      const provisioned = part?.held ?? 0;
      const prelevement = dueDateFlowForNeed(n, ledger.plannedFlows, due);
      const paid = prelevement ? provisionPayments(idx, vivantes, e.id, prelevement.id, due).reduce((s, x) => s - x.effect, 0) : 0;
      if (paid === 0 && due > asOf) continue;
      out.push({ needId: n.id, tirelireId: e.id, name: needName(n, e), dueDate: due, target, provisioned, paid, variance: prelevement ? paid - target : 0 });
    }
  }
  return out.sort((a, b) => (a.dueDate < b.dueDate ? 1 : a.dueDate > b.dueDate ? -1 : 0));
}

export interface ReplenishmentReview {
  tirelireId: Id;
  name: string;
  /** Nombre de renflouements sur la fenêtre observée. */
  count: number;
  /** Total ramené, positif. */
  total: Cents;
  /** Part venue de l'extérieur (cadeau, remboursement, vente). */
  fromOutside: Cents;
  /** Part reprise ailleurs dans le patrimoine : la répartition était mauvaise. */
  fromInside: Cents;
  /** Dotation actuelle par période, si la tirelire en a une. */
  cruise: Cents;
  /**
   * Ce qu'il aurait fallu doter en plus par période pour ne pas avoir à renflouer. Une *proposition*
   * de lecture, jamais appliquée d'office : un renflouement peut être un accident isolé qu'il ne
   * faut surtout pas inscrire dans le budget permanent (D49).
   */
  suggested: Cents;
}

/**
 * Renflouements par tirelire sur `periods` (D49). Le renflouement est la mesure la plus directe
 * d'une dotation sous-évaluée : ce qu'on a dû ramener, réparti sur la fenêtre observée, dit de
 * combien la dotation manquait. Un virement importé des deux côtés n'en compte pas un de plus : seule se lit la ligne qui
 * porte sa répartition (#857).
 */
export function reviewReplenishments(ledger: Ledger, periods: Period[]): ReplenishmentReview[] {
  return enLecture(ledger, () => lireLesRenflouements(ledger, periods));
}

function lireLesRenflouements(ledger: Ledger, periods: Period[]): ReplenishmentReview[] {
  if (periods.length === 0) return [];
  const idx = indexLedger(ledger);
  const debut = periods[0]!.start;
  const fin = periods[periods.length - 1]!.end;
  const parTirelire = new Map<Id, ReplenishmentReview>();

  for (const e of idx.tireliresById.values()) {
    for (const { line } of idx.entriesByTirelire.get(e.id) ?? []) {
      if (line.date < debut || line.date > fin) continue;
      if (!line.replenishment) continue;
      const montant = line.amount;
      if (montant <= 0) continue; // seul ce qui entre dans la tirelire renfloue
      let r = parTirelire.get(e.id);
      if (!r) {
        const cruise = (idx.needsByTirelire.get(e.id) ?? []).filter((n) => needActive(n, fin)).reduce((s, n) => s + needCruise(n), 0);
        r = { tirelireId: e.id, name: e.name, count: 0, total: 0, fromOutside: 0, fromInside: 0, cruise, suggested: 0 };
        parTirelire.set(e.id, r);
      }
      r.count++;
      r.total += montant;
      if (line.replenishment === 'external') r.fromOutside += montant;
      else r.fromInside += montant;
    }
  }

  for (const r of parTirelire.values()) r.suggested = Math.ceil(r.total / periods.length);
  return [...parTirelire.values()].sort((a, b) => b.total - a.total);
}
