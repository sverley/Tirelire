/**
 * Moteur de règles (D23), actions groupées (D26). Un flux n'engendre pas d'automatisme à part : sa
 * sélection, la seule, reprend l'opération qui réalise une occurrence (D24, `proposeMatches`).
 *
 * Une règle est un automatisme, pas de la vérité : le moteur repart chaque fois des opérations
 * non verrouillées et recalcule ce qu'elles portent, plutôt que d'accumuler des effets. Deux
 * passages sur le même grand livre donnent donc le même résultat, et retirer une règle défait ce
 * qu'elle avait posé — ce qu'un moteur incrémental ne saurait pas faire. Une opération que l'import avait établie
 * revient alors à ce que sa source lui donne (D33, #802) : le geste qui retire la règle le demande, un passage non.
 *
 * Les règles s'appliquent du rang le plus élevé au rang 1 : la plus prioritaire écrit en dernier,
 * chaque champ renseigné écrasant ce qu'une règle moins prioritaire avait posé, les champs vides
 * laissant en place. Il n'y a pas de détection de conflit ; le rang tranche.
 *
 * Une règle peut aussi donner leur libellé de l'utilisateur aux opérations (#1052) : celui-là ne repart pas de l'import, et
 * un libellé donné à la main n'est jamais remplacé (`labelAfter`).
 */
import { gardeInconnu, memeStructure, ventilationsProtegees } from './protection.js';
import { copiesByOperation, lectureUnie, surLectureUnie } from './copies.js';
import { liveSubOperations } from './suboperations.js';
import { avecParts, deuxDecisions, retainedSide, transferReader, uneSeuleRepartition, verrouQuiRenverse, type TransferSide } from './repartition-virement.js';
import type { SubOperation, Category, Id, Ledger, Operation, OperationState, Automation, AutomationAction, AutomationSelection, AutomationStateAction, AllocationLine, FlowAction, PlannedFlow } from './model.js';
import { signedAllocation } from './ventilation-ordre.js';
import { alive, isLocked, shownLabel, withUserLabel } from './model.js';
import { emptyPatch, readLabelPattern, sourceVentilation, type Patch } from './matching.js';
import { readLabelSearch } from './recherche-libelle.js';
import { partKey, uuidv7 } from './ids.js';

// ---------------------------------------------------------------------------
// Rangs : clés triables plutôt qu'index (D31)
// ---------------------------------------------------------------------------

const RANK_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

/**
 * Clé de rang entre `before` et `after` (ordre lexicographique). Deux appareils qui insèrent au
 * même endroit produisent des clés différentes mais ordonnables, ce qui converge à la fusion
 * colonne par colonne de D08, là où deux index égaux se seraient écrasés.
 */
export function rankBetween(before: string | undefined, after: string | undefined): string {
  const lo = before ?? '';
  const hi = after ?? '';
  let prefix = '';
  let i = 0;
  for (;;) {
    const a = lo[i];
    const b = hi[i];
    if (a !== undefined && b !== undefined && a === b) {
      prefix += a;
      i++;
      continue;
    }
    const aIdx = a === undefined ? -1 : RANK_ALPHABET.indexOf(a);
    const bIdx = b === undefined ? RANK_ALPHABET.length : RANK_ALPHABET.indexOf(b);
    const mid = Math.floor((aIdx + bIdx) / 2);
    // Une clé ne finit jamais par le premier signe : rien ne passerait plus avant elle (`bottomRank`).
    if (bIdx - aIdx > 1 && mid > 0) return prefix + RANK_ALPHABET[mid]!;
    // Pas de place entre les deux : on descend d'un cran en gardant la borne basse.
    prefix += a ?? RANK_ALPHABET[0]!;
    i++;
  }
}

/** Règles vivantes, du rang le plus élevé au rang 1 : l'ordre d'application (D23). */
export function automationsByRank(ledger: Ledger): Automation[] {
  return alive(ledger.automations).sort((a, b) => (a.rank < b.rank ? 1 : a.rank > b.rank ? -1 : b.id.localeCompare(a.id)));
}

/** Rang à donner à une nouvelle règle pour qu'elle passe avant toutes les autres. */
export function topRank(ledger: Ledger): string {
  const highest = automationsByRank(ledger)[0];
  return rankBetween(highest?.rank, undefined);
}

/** Rang à donner à une nouvelle règle pour qu'elle passe après toutes les autres : elles l'emportent sur elle (#537). */
export function bottomRank(ledger: Ledger): string {
  return rankBetween(undefined, automationsByRank(ledger).at(-1)?.rank);
}

// ---------------------------------------------------------------------------
// Sélection
// ---------------------------------------------------------------------------

/** Le dernier motif lu : une sélection s'éprouve sur toutes les opérations à la suite. */
let lu: { motif: string; re: RegExp } | undefined;

/** L'opération remplit-elle tous les critères renseignés ? */
export function selects(sel: AutomationSelection, op: Operation): boolean {
  if (sel.accountId && op.accountId !== sel.accountId) return false;
  if (sel.amountMin !== undefined && op.amount < sel.amountMin) return false;
  if (sel.amountMax !== undefined && op.amount > sel.amountMax) return false;
  if (sel.dateFrom && op.date < sel.dateFrom) return false;
  if (sel.dateTo && op.date > sel.dateTo) return false;
  const motif = readLabelPattern(sel.labelPattern);
  if (motif) {
    try {
      if (lu?.motif !== motif) lu = { motif, re: new RegExp(motif, 'i') };
      const { re } = lu;
      if (!re.test(op.label) && !re.test(op.normalizedLabel) && !(op.details && re.test(op.details))) return false;
    } catch {
      return false;
    }
  }
  return true;
}

/** La règle s'applique-t-elle à cette opération, période de validité comprise ? */
export function automationApplies(rule: Automation, op: Operation): boolean {
  if (rule.validFrom && op.date < rule.validFrom) return false;
  if (rule.validTo && op.date > rule.validTo) return false;
  return selects(rule.selection, op);
}

/** Libellé lisible d'une règle : son nom, sinon ce qu'elle sélectionne. */
export function automationLabel(rule: Automation): string {
  if (rule.name) return rule.name;
  const s = rule.selection;
  const parts = [readLabelSearch(s.labelPattern).texts.join(' ou '), s.amountMin !== undefined || s.amountMax !== undefined ? 'montant' : undefined, s.accountId ? 'compte' : undefined].filter(Boolean);
  return parts.join(' · ') || 'tout';
}

// ---------------------------------------------------------------------------
// Application
// ---------------------------------------------------------------------------

/** Ce qu'une opération porterait après application : ventilation et état résolus. */
export interface Outcome {
  operationId: Id;
  state: OperationState;
  oneOff: boolean;
  /**
   * Ventilation résultante, une seule division sans identifiants : ils sont attribués à
   * l'écriture, et elle remplace la ventilation à tous ses niveaux.
   */
  allocation: AllocationLine[];
  /**
   * Aucune règle n'a écrit la ventilation d'une opération que l'import a établie (D33) : elle
   * reste telle qu'elle est, à tous ses niveaux.
   */
  keepsVentilation: boolean;
  /**
   * L'opération revient à ce que sa source lui donne (D33, #802) : cette ventilation, à tous ses niveaux, dont
   * `allocation` est la première division.
   */
  restored?: SubOperation[];
  /** Règles ayant écrit quelque chose, du rang le plus élevé au rang 1. */
  by: Id[];
  /**
   * Les tirelires que les règles donnent à cette ligne d'un virement, et qui ne comptent pas : l'autre ligne
   * porte la répartition (#857, point 10). Elles ne sont pas dans `allocation`.
   */
  uncountedTirelires?: Id[];
}

/** Une part, sans ce qui l'identifie. */
function lineOf(a: SubOperation): AllocationLine {
  return { ...(a.categoryId ? { categoryId: a.categoryId } : {}), ...(a.tirelireId ? { tirelireId: a.tirelireId } : {}), share: a.share };
}

function stateAfter(current: OperationState, action: AutomationStateAction | undefined): OperationState {
  switch (action) {
    case 'lock':
      return 'locked';
    case 'reconcile':
      return 'reconciled';
    case 'unlock':
      return 'untreated';
    default:
      return current;
  }
}

/** Ventilation à une seule ligne, celle que pose une action qui ne fixe qu'une catégorie. */
function singleLine(action: AutomationAction | FlowAction, categories: Map<Id, Category>): Outcome['allocation'] {
  const tirelireId = action.tirelireId ?? (action.categoryId ? categories.get(action.categoryId)?.tirelireId : undefined);
  if (!action.categoryId && !tirelireId) return [];
  return [
    {
      ...(action.categoryId ? { categoryId: action.categoryId } : {}),
      ...(tirelireId ? { tirelireId } : {}),
      share: { kind: 'variable' },
    },
  ];
}

/**
 * La ventilation que pose une action, d'un automatisme ou d'un flux (D23, D24) : sa division en
 * parts, si elle en a une ; sinon, sa catégorie et sa tirelire en une seule part variable, la
 * tirelire par défaut de la catégorie à défaut de tirelire (D32) ; `undefined` si elle ne ventile
 * rien. Un seul calcul pour les automatismes et les flux, l'ordre permanent compris (D24, D60).
 */
export function actionAllocation(action: AutomationAction | FlowAction | undefined, categories: Map<Id, Category>): AllocationLine[] | undefined {
  if (!action) return undefined;
  if (action.allocation) return action.allocation.map((l) => ({ ...l, share: { ...l.share } }));
  if (action.categoryId || action.tirelireId) return singleLine(action, categories);
  return undefined;
}

/**
 * La ventilation d'un flux : celle de son action (`actionAllocation`). Celle d'un ordre permanent se lit
 * dans le sens de l'ordre, quel que soit le signe écrit (D60, #724) ; les autres flux gardent le leur.
 */
export function flowAllocation(f: Pick<PlannedFlow, 'kind' | 'amount' | 'action'>, categories: Map<Id, Category>): AllocationLine[] | undefined {
  const parts = actionAllocation(f.action, categories);
  return parts && f.kind === 'transfer' ? signedAllocation(parts, f.amount > 0 ? 1 : -1) : parts;
}

/**
 * La ventilation d'un flux telle que l'écran et le panneau la montrent (#837) : celle enregistrée,
 * sauf pour un ordre permanent sans parts, qui se lit comme le plan et les virements le lisent
 * (`flowAllocation`, D60, D89) quand il nomme une tirelire, directement ou par sa catégorie (D32).
 * Une lecture : l'ordre enregistré n'est pas réécrit (I10).
 */
export function orderAllocation(f: Pick<PlannedFlow, 'kind' | 'amount' | 'action'>, categories: Category[]): AllocationLine[] | undefined {
  if (f.kind !== 'transfer' || f.action?.allocation) return f.action?.allocation;
  const parts = flowAllocation(f, new Map(alive(categories).map((c) => [c.id, c])));
  return parts?.some((p) => p.tirelireId) ? parts : undefined;
}

/**
 * Applique les règles à une opération, du rang le plus élevé au rang 1. Chaque champ renseigné
 * écrase, les champs vides laissent en place.
 *
 * Le calcul repart à chaque passage de ce que l'import a établi (D33) : une opération qui en reprend
 * une autre (D88) ou appariée en virement interne garde cet acquis, les autres partent vierges. Sans
 * cela, le moteur effacerait le travail que le pipeline vient de faire. Celle qui rapproche sa copie d'une
 * autre source garde de même ce qu'elle en a pris (`takenOver`, #577) ; sans rien à prendre, elle part vierge.
 *
 * La marque « dépense ponctuelle » n'est jamais établie par l'import (#793) : elle vient d'une règle, ou,
 * si aucune ne se prononce et que l'opération garde le classement de sa copie, de celle-ci (`copyOneOff`).
 */
export function outcomeFor(op: Operation, automations: Automation[], categories: Map<Id, Category>, base: SubOperation[] = [], copyOneOff = false): Outcome {
  const fromImport = !!op.plannedFlowId || !!op.resumedOperationId || !!op.transferAccountId || !!op.takenOver;
  const out: Outcome = {
    operationId: op.id,
    state: fromImport ? 'reconciled' : 'untreated',
    oneOff: !!op.takenOver && copyOneOff,
    allocation: fromImport ? base.map(lineOf) : [],
    keepsVentilation: fromImport,
    by: [],
  };
  for (const rule of [...automations].reverse()) {
    if (!automationApplies(rule, op)) continue;
    const a = rule.action;
    let wrote = false;
    const lines = actionAllocation(a, categories);
    if (lines) {
      out.allocation = lines;
      out.keepsVentilation = false;
      wrote = true;
    }
    if (a.oneOff !== undefined) {
      out.oneOff = a.oneOff;
      wrote = true;
    }
    if (a.state && a.state !== 'none') {
      out.state = stateAfter(out.state, a.state);
      wrote = true;
    }
    if (wrote) out.by.unshift(rule.id);
  }
  return out;
}

/** Ces automatismes, sans ceux qui ne nomment pas : ceux qui donnent un libellé de l'utilisateur (#1052). */
const naming = (rules: Automation[]): Automation[] => rules.filter((r) => r.action.userLabel !== undefined);

/**
 * Le libellé montré d'une opération après un passage (#1052, D22, D23). `rules` : les automatismes qui nomment, du rang 1 au
 * dernier ; le premier qui la retient est son donneur. `before` : ceux d'avant, quand le geste en retire ou en modifie. Le
 * fichier ne dit pas d'où vient un libellé : un libellé que porte l'un de ceux qui la retiennent, ou la retenaient, est tenu
 * pour donné par eux, et suit le donneur ; tout autre vient de l'utilisateur, et reste.
 */
function labelAfter(op: Operation, rules: Automation[], before: Automation[]): string {
  if (op.origin !== 'imported' || isLocked(op) || !(rules.length || before.length)) return shownLabel(op);
  const retaining = rules.filter((r) => automationApplies(r, op));
  const given = (r: Automation) => r.action.userLabel === op.userLabel;
  if (op.userLabel !== undefined && !retaining.some(given) && !before.some((r) => given(r) && automationApplies(r, op))) return op.userLabel;
  return retaining[0]?.action.userLabel ?? op.label;
}

/** L'automatisme qui donne son libellé à chaque opération que les automatismes peuvent nommer ; aucun aux autres (#1052). */
export function labelGivers(ledger: Ledger): (op: Operation) => Automation | undefined {
  const uni = lectureUnie(ledger);
  const rules = naming(automationsByRank(uni));
  const counted = new Set(uni.operations.map((o) => o.id));
  return (op) => (op.origin === 'imported' && !op.deletedAt && !isLocked(op) && counted.has(op.id) ? rules.find((r) => automationApplies(r, op)) : undefined);
}

/** Différence lisible entre ce qu'une opération porte et ce qu'elle porterait (aperçu, D23). */
export interface AutomationDiff {
  operation: Operation;
  /** `allocation` : la division de l'opération elle-même ; `subOperations` : tous ses niveaux. */
  before: { state: OperationState; oneOff: boolean; allocation: SubOperation[]; subOperations: SubOperation[] };
  after: Outcome;
  /** Son libellé montré, avant et après, si ce passage le change (#1052). */
  label?: { before: string; after: string };
  /** Son classement change : son état, sa marque ou sa ventilation. */
  reclassified: boolean;
  /** Son classement ou son libellé change. */
  changed: boolean;
  /** Son classement changerait, et reste tel quel : sa ventilation vient d'une version plus récente (D100). */
  leftAsIs?: true;
}

function sameAllocation(before: SubOperation[], after: Outcome['allocation']): boolean {
  if (before.length !== after.length) return false;
  return before.every((b, i) => {
    const a = after[i]!;
    return (b.categoryId ?? undefined) === a.categoryId && (b.tirelireId ?? undefined) === a.tirelireId && JSON.stringify(b.share) === JSON.stringify(a.share);
  });
}

/** Sous-opérations vivantes par opération, tous niveaux. */
function subOperationsByOperation(ledger: Ledger): Map<Id, SubOperation[]> {
  const out = new Map<Id, SubOperation[]>();
  for (const sub of liveSubOperations(ledger.subOperations)) {
    const arr = out.get(sub.operationId);
    if (arr) arr.push(sub);
    else out.set(sub.operationId, [sub]);
  }
  return out;
}

/** La clé établie du rang `rank`, ou, si une part gardée la porte, celle du premier rang suivant libre. */
function freePartKey(operationId: Id, rank: number, taken: Set<Id>): Id {
  for (let r = rank; ; r++) {
    const id = partKey(operationId, r);
    if (!taken.has(id)) return id;
  }
}

/**
 * Remplace la ventilation d'une opération, à tous ses niveaux, par une seule division (D23,
 * #297) : les identifiants de la division de l'opération sont réutilisés dans l'ordre, pour ne
 * réécrire que ce qui bouge quand seule la catégorie change ; tout le reste est retiré, ce que
 * contiennent les sous-opérations réutilisées compris. Une part nouvelle prend l'identité établie de
 * son rang si un automatisme l'établit (`partKey` ; D09, amendé par #557) — du premier rang suivant
 * libre si une part gardée porte celle-là —, un UUID v7 si c'est un
 * geste de l'utilisateur, une action groupée (D26).
 */
function replaceVentilation(patch: Patch, operationId: Id, existing: SubOperation[], lines: Outcome['allocation'], by: 'automation' | 'user'): void {
  const reuse = existing.filter((s) => !s.parentId);
  // Les parts réutilisées gardent leur identifiant : une part nouvelle ne doit pas le prendre (#557,
  // point 9), sans quoi elle écraserait la part gardée.
  const kept = new Set<Id>(reuse.slice(0, lines.length).map((s) => s.id));
  for (const [i, line] of lines.entries()) {
    const old = reuse.shift();
    const id = old?.id ?? (by === 'automation' ? freePartKey(operationId, i, kept) : uuidv7());
    kept.add(id);
    patch.subOperations.push({
      id,
      operationId,
      share: line.share,
      ...(line.categoryId ? { categoryId: line.categoryId } : {}),
      ...(line.tirelireId ? { tirelireId: line.tirelireId } : {}),
    });
  }
  patch.removedSubOperations!.push(...existing.filter((s) => !kept.has(s.id)).map((s) => s.id));
}

/**
 * Rend à une opération la ventilation de sa source, à tous ses niveaux (#802). Une part de la première division garde
 * l'identifiant de celle qu'elle remplace, comme dans `replaceVentilation` : la même si elle est là, sinon une que la
 * source n'établit pas ; les autres prennent leur identité établie. Rien ne dépend de l'ordre des lignes : deux
 * instances écrivent les mêmes (I2, I8).
 */
function restoreVentilation(patch: Patch, existing: SubOperation[], source: SubOperation[]): void {
  const etablies = new Set(source.map((s) => s.id));
  const premieres = new Set(existing.filter((s) => !s.parentId).map((s) => s.id));
  const libres = [...premieres].filter((id) => !etablies.has(id)).sort();
  const ids = new Map(source.map((s) => [s.id, s.parentId || premieres.has(s.id) ? s.id : (libres.shift() ?? s.id)]));
  patch.subOperations.push(...source.map((s) => ({ ...s, id: ids.get(s.id)!, ...(s.parentId ? { parentId: ids.get(s.parentId)! } : {}) })));
  const gardees = new Set(ids.values());
  patch.removedSubOperations!.push(...existing.filter((s) => !gardees.has(s.id)).map((s) => s.id));
}

/**
 * Les deux ventilations disent-elles la même chose, à tous leurs niveaux, identifiants et ordre des parts mis à part, ce
 * que seule une version plus récente comprend compris (D100) ?
 */
function sameVentilation(a: SubOperation[], b: SubOperation[]): boolean {
  const lire = (subs: SubOperation[], parent?: Id): string[] =>
    subs
      .filter((s) => s.parentId === parent)
      .map((s) => JSON.stringify([s.categoryId ?? null, s.tirelireId ?? null, s.share.kind, s.share.kind === 'fixed' ? s.share.amount : s.share.kind === 'percent' ? s.share.pct : null, s.replenishment ?? null, s.date ?? null, Object.entries(s.fromNewer ?? {}).sort(([x], [y]) => (x < y ? -1 : 1)), lire(subs, s.id)]))
      .sort();
  return a.length === b.length && JSON.stringify(lire(a)) === JSON.stringify(lire(b));
}

/** Une de ces règles classe-t-elle l'opération : elle la retient et pose une catégorie, une tirelire ou une ventilation (#802) ? */
function classedBy(rules: Automation[], op: Operation): boolean {
  return rules.some((r) => (r.action.allocation || r.action.categoryId || r.action.tirelireId) && automationApplies(r, op));
}

/**
 * Aperçu : ce que donnerait l'application des règles sur les opérations non verrouillées.
 * `extra` permet d'essayer une règle qui n'est pas encore enregistrée, ce que l'interface fait
 * avant validation — l'aperçu est obligatoire (D23), donc il doit être calculable sans écrire.
 *
 * `previous` : les automatismes d'avant, quand le geste en retire ou en modifie (#802). Une opération que l'un d'eux
 * classait, et que plus aucun ne classe, revient à ce que sa source lui donne aujourd'hui (`sourceVentilation`). Sans
 * lui, un passage ne revient jamais à la source : un flux corrigé réécrirait ses opérations (D24).
 */
export function previewAutomations(ledger: Ledger, extra?: Automation, previous?: Automation[]): AutomationDiff[] {
  return preview(lectureUnie(ledger), ledger, extra, previous);
}

/** L'aperçu, sur le grand livre uni ; les copies, qui ne sont que dans celui du fichier, `file`, donnent leur marque et leur ventilation. */
function preview(ledger: Ledger, file: Ledger, extra?: Automation, previous?: Automation[]): AutomationDiff[] {
  const copies = copiesByOperation(file);
  const before = previous && alive(previous);
  const rules = extra ? [...automationsByRank(ledger), extra].sort((a, b) => (a.rank < b.rank ? 1 : a.rank > b.rank ? -1 : b.id.localeCompare(a.id))) : automationsByRank(ledger);
  const categories = new Map(alive(ledger.categories).map((c) => [c.id, c]));
  const subsByOp = subOperationsByOperation(file);
  const parts = (id: Id): SubOperation[] => subsByOp.get(id) ?? [];
  const libres = new Map(alive(ledger.operations).flatMap((o) => (isLocked(o) ? [] : [[o.id, o] as const])));
  const lus = new Map<Id, AutomationDiff | undefined>();
  const protegees = ventilationsProtegees(file.subOperations);
  const [names, namesBefore] = [naming(rules), naming(before ?? [])];
  const lire = (op: Operation): AutomationDiff | undefined => {
    if (lus.has(op.id)) return lus.get(op.id);
    lus.set(op.id, undefined); // une saisie qui se rapprocherait elle-même se lit telle qu'elle est
    const subs = parts(op.id);
    const now = { state: op.state, oneOff: !!op.oneOff, allocation: subs.filter((s) => !s.parentId), subOperations: subs };
    const copy = copies.get(op.id)?.[0];
    const after = outcomeFor(op, rules, categories, now.allocation, !!copy?.oneOff);
    if (after.keepsVentilation && before && classedBy(before, op)) {
      const source = sourceVentilation(ledger, op, copy, partsApres);
      if (!sameVentilation(subs, source)) Object.assign(after, { keepsVentilation: false, restored: source, allocation: source.filter((s) => !s.parentId).map(lineOf) });
    }
    const ventilationChanged = !!after.restored || (!after.keepsVentilation && (subs.length !== now.allocation.length || !sameAllocation(now.allocation, after.allocation)));
    const reclassified = now.state !== after.state || now.oneOff !== after.oneOff || ventilationChanged;
    const label = { before: shownLabel(op), after: labelAfter(op, names, namesBefore) };
    const diff: AutomationDiff = { operation: op, before: now, after, ...(label.before === label.after ? {} : { label }), reclassified, changed: false };
    if (reclassified && protegees.has(op.id) && !after.keepsVentilation && !memeStructure(subs, ventilationApres(diff).subOperations, !!after.restored)) Object.assign(diff, { reclassified: false, leftAsIs: true });
    lus.set(op.id, diff);
    return diff;
  };
  /**
   * Les parts d'une opération du fichier après ce passage : une saisie déverrouillée y passe aussi, et ce qu'une règle
   * retirée lui avait mis ne doit pas revenir par elle (#802). Une copie, hors du grand livre uni, n'y passe pas.
   */
  const partsApres = (id: Id): SubOperation[] => {
    const op = libres.get(id);
    const lu = op && lire(op);
    const after = lu?.after;
    if (!after || lu!.leftAsIs || after.keepsVentilation) return parts(id);
    if (after.restored) return after.restored;
    const patch = emptyPatch();
    const avant = new Map(parts(id).map((s) => [s.id, s]));
    replaceVentilation(patch, id, parts(id), after.allocation, 'automation');
    return patch.subOperations.map((s) => gardeInconnu(avant.get(s.id), s));
  };
  const diffs = new Map([...libres.values()].map((op) => [op.id, lire(op)!]));
  sansTirelireDeLAutreLigne(ledger, diffs, protegees);
  for (const d of diffs.values()) d.changed = d.reclassified || !!d.label;
  return [...diffs.values()];
}

/** Les règles donnent-elles une tirelire à cette opération : un automatisme a écrit sa ventilation, et une part en porte une. */
const tireliresDonnees = (o: Outcome): Id[] => (o.keepsVentilation || o.restored ? [] : [...new Set(o.allocation.flatMap((l) => (l.tirelireId ? [l.tirelireId] : [])))]);

/**
 * Un automatisme ne touche pas à la répartition d'un virement que porte l'autre ligne (#857, point 10) : il classe la
 * sienne sans lui donner de tirelire. L'autre ligne la porte si elle est verrouillée avec une répartition, ou si
 * la sienne prévaut après ce passage, un automatisme qui verrouille ne rendant pas sa ligne plus sûre qu'une autre :
 * il ne verrouille pas celle dont le verrou ferait prévaloir une répartition que l'autre ligne n'a pas cédée.
 */
function sansTirelireDeLAutreLigne(ledger: Ledger, diffs: Map<Id, AutomationDiff>, protegees: Set<Id>): void {
  // Le lien peut n'être posé que d'un côté : l'opération à classer ne désigne pas toujours l'autre.
  if (![...diffs.values()].some((d) => d.after.state === 'locked' || tireliresDonnees(d.after).length)) return;
  const tirelires = new Set(alive(ledger.tirelires).map((t) => t.id));
  const { ids, read } = transferReader(ledger);
  const apres = ({ operation, repartie }: TransferSide): TransferSide => {
    const d = diffs.get(operation.id);
    const lue = !d || d.leftAsIs || d.after.keepsVentilation;
    return { operation, repartie: lue ? repartie : (d.after.restored ?? d.after.allocation).some((l) => !!l.tirelireId && tirelires.has(l.tirelireId)) };
  };
  const relire = (d: AutomationDiff) => {
    const { before, after } = d;
    const ventilation = !!after.restored || (!after.keepsVentilation && (before.subOperations.length !== before.allocation.length || !sameAllocation(before.allocation, after.allocation)));
    d.reclassified = before.state !== after.state || before.oneOff !== after.oneOff || ventilation;
    if (d.reclassified && ventilation && protegees.has(d.operation.id) && !memeStructure(before.subOperations, ventilationApres(d).subOperations, !!after.restored)) Object.assign(d, { reclassified: false, leftAsIs: true });
  };
  const aRetirer: AutomationDiff[] = [];
  for (const id of ids) {
    const d = diffs.get(id);
    if (!d || d.leftAsIs || !tireliresDonnees(d.after).length) continue;
    const { side, other } = read(id)!;
    if (retainedSide({ operation: side.operation, repartie: true }, apres(other))?.id === other.operation.id) aRetirer.push(d);
  }
  for (const d of aRetirer) {
    d.after.uncountedTirelires = tireliresDonnees(d.after);
    const sans = d.after.allocation.map(({ tirelireId: _tirelire, ...l }) => l);
    d.after.allocation = sans.some((l) => l.categoryId) ? sans : [];
    relire(d);
  }
  const verrouillees = new Set([...diffs.values()].flatMap((d) => (!d.leftAsIs && d.after.state === 'locked' ? [d.operation.id] : [])));
  if (!verrouillees.size) return;
  const ecrite = (c: TransferSide): TransferSide => (verrouillees.has(c.operation.id) ? { ...apres(c), operation: { ...c.operation, state: 'locked' } } : apres(c));
  for (const id of ids) {
    if (!verrouillees.has(id)) continue;
    const { side, other } = read(id)!;
    if (verrouQuiRenverse(ecrite(side), ecrite(other), verrouillees) !== id) continue;
    const d = diffs.get(id)!;
    d.after.state = 'reconciled';
    verrouillees.delete(id);
    relire(d);
  }
}

/**
 * Applique les règles : recalcule les opérations non verrouillées. Les identifiants de lignes
 * sont réutilisés dans l'ordre pour ne pas faire enfler le journal de changements quand seule la
 * catégorie bouge. `previous` : les automatismes d'avant, comme pour `previewAutomations`, qui montre ce que ceci écrit.
 */
export function applyAutomations(ledger: Ledger, previous?: Automation[]): Patch {
  return surLectureUnie(ledger, (uni) => automatiser(uni, ledger, previous));
}

/** Ce qu'un passage pose et retire de la ventilation d'une opération. */
function ventilationApres(d: AutomationDiff): Patch {
  const patch = emptyPatch();
  // Gardée, la division de l'opération se réécrit à l'identique, et ce qu'elle contient reste.
  if (d.after.restored) restoreVentilation(patch, d.before.subOperations, d.after.restored);
  else if (d.after.keepsVentilation) patch.subOperations.push(...d.before.allocation);
  else replaceVentilation(patch, d.operation.id, d.before.subOperations, d.after.allocation, 'automation');
  return patch;
}

function automatiser(ledger: Ledger, file: Ledger, previous?: Automation[]): Patch {
  const patch = emptyPatch();
  for (const d of preview(ledger, file, undefined, previous)) {
    if (d.leftAsIs) (patch.protegees ??= []).push(d.operation.id);
    if (!d.changed) continue;
    const nommee = d.label ? withUserLabel(d.operation, d.label.after) : d.operation;
    if (!d.reclassified) {
      patch.operations.push(nommee);
      continue;
    }
    const next: Operation = { ...nommee, state: d.after.state };
    if (d.after.oneOff) next.oneOff = true;
    else delete next.oneOff;
    patch.operations.push(next);
    const { subOperations, removedSubOperations } = ventilationApres(d);
    patch.subOperations.push(...subOperations);
    patch.removedSubOperations!.push(...(removedSubOperations ?? []));
  }
  return patch;
}

// ---------------------------------------------------------------------------
// Actions groupées (D26)
// ---------------------------------------------------------------------------

/**
 * Applique une action à une sélection d'opérations. Ne se conserve pas et ne se rejoue pas :
 * seuls ses effets restent. À la différence d'une règle, elle peut déverrouiller, et elle
 * verrouille par défaut — c'est un geste de l'utilisateur, donc de la vérité (D22).
 */
export function applyBulkAction(ledger: Ledger, operationIds: Id[], action: AutomationAction): Patch {
  const patch = surLectureUnie(ledger, (l) => appliquerAuGroupe(l, operationIds, action));
  return action.userLabel === undefined ? patch : nommerLeGroupe(ledger, operationIds, action.userLabel, patch);
}

/**
 * Le libellé que l'action donne à chaque opération importée visée, quel que soit celui qu'elle portait (#1052) : une copie d'une
 * autre source comprise, comme `labelOperations`. Une opération que l'action laisse telle quelle (D100) garde le sien.
 */
function nommerLeGroupe(ledger: Ledger, operationIds: Id[], label: string, patch: Patch): Patch {
  const visees = new Set(operationIds);
  const laissees = new Set(patch.protegees ?? []);
  const ecrites = new Map(patch.operations.map((o) => [o.id, o]));
  for (const op of alive(ledger.operations)) {
    if (!visees.has(op.id) || laissees.has(op.id) || op.origin !== 'imported') continue;
    const next = withUserLabel(ecrites.get(op.id) ?? op, label);
    if (ecrites.has(op.id) || next.userLabel !== op.userLabel) ecrites.set(op.id, next);
  }
  return { ...patch, operations: [...ecrites.values()] };
}

/** Ce que l'action écrit sur une opération ; `subs`, ses parts ensuite. */
interface AuGroupe {
  operation: Operation;
  patch: Patch;
  subs: SubOperation[];
}

function appliquerAuGroupe(ledger: Ledger, operationIds: Id[], action: AutomationAction): Patch {
  const patch = emptyPatch();
  const categories = new Map(alive(ledger.categories).map((c) => [c.id, c]));
  const wanted = new Set(operationIds);
  const subsByOp = subOperationsByOperation(ledger);
  const protegees = ventilationsProtegees(ledger.subOperations);
  const lines = actionAllocation(action, categories);
  const ecrites = new Map<Id, AuGroupe>();
  for (const op of alive(ledger.operations)) {
    if (!wanted.has(op.id)) continue;
    const next: Operation = { ...op, state: stateAfter(op.state, action.state ?? 'lock') };
    if (action.oneOff !== undefined) {
      if (action.oneOff) next.oneOff = true;
      else delete next.oneOff;
    }
    const subs = subsByOp.get(op.id) ?? [];
    const ventilation = emptyPatch();
    if (lines) {
      replaceVentilation(ventilation, op.id, subs, lines, 'user');
      if (protegees.has(op.id) && !memeStructure(subs, ventilation.subOperations)) {
        (patch.protegees ??= []).push(op.id);
        continue;
      }
    }
    ecrites.set(op.id, { operation: next, patch: ventilation, subs: lines ? ventilation.subOperations : subs });
  }
  uneRepartitionParVirement(ledger, ecrites, wanted, action, lines, patch);
  for (const { operation, patch: p } of ecrites.values()) {
    patch.operations.push(operation);
    patch.subOperations.push(...p.subOperations);
    patch.removedSubOperations!.push(...p.removedSubOperations!);
  }
  return patch;
}

/**
 * L'action groupée laisse une seule répartition à chaque virement apparié qu'elle vise, par une ligne ou par
 * les deux (#857, point 8). Une tirelire donnée devient celle du virement, portée par la ligne visée, le débit
 * si les deux le sont. Sans tirelire, l'action garde celle du virement — une ligne dont elle remplace les
 * parts perd la sienne, comme toute opération —, et n'en tranche pas deux que l'utilisateur a décidées (point 12) : elle
 * ne pose pas le verrou qui ferait prévaloir l'autre.
 * Une ventilation venue d'une version plus récente qui devrait changer laisse les deux lignes telles quelles (D100).
 */
function uneRepartitionParVirement(ledger: Ledger, ecrites: Map<Id, AuGroupe>, wanted: Set<Id>, action: AutomationAction, lines: AllocationLine[] | undefined, patch: Patch): void {
  const { ids, read } = transferReader(ledger);
  const verrouille = (action.state ?? 'lock') === 'lock';
  const vues = new Set<Id>();
  for (const id of ids) {
    if (vues.has(id) || !wanted.has(id)) continue;
    const t = read(id)!;
    const cotes = [t.side, t.other];
    const autreId = t.other.operation.id;
    vues.add(id).add(autreId);
    if (cotes.some((c) => wanted.has(c.operation.id) && !ecrites.has(c.operation.id))) {
      for (const c of cotes) ecrites.delete(c.operation.id);
      continue;
    }
    if (!lines && !verrouille) continue;
    if (!lines && deuxDecisions(t)) {
      // Rien n'est tranché : un verrou qui ferait prévaloir l'autre répartition ne se pose pas.
      const verrouillees = new Set(cotes.flatMap((c) => (c.operation.state !== 'locked' && ecrites.has(c.operation.id) ? [c.operation.id] : [])));
      const [a, b] = cotes.map((c) => ({ ...c, operation: ecrites.get(c.operation.id)?.operation ?? c.operation }));
      const renverse = verrouQuiRenverse(a!, b!, verrouillees);
      if (renverse) {
        const e = ecrites.get(renverse)!;
        const avant = cotes.find((c) => c.operation.id === renverse)!.operation;
        e.operation = { ...e.operation, state: avant.state };
        if (!!e.operation.oneOff === !!avant.oneOff) ecrites.delete(renverse);
      }
      continue;
    }
    const donne = !!lines?.some((l) => l.tirelireId);
    const visees = cotes.filter((c) => ecrites.has(c.operation.id)).map((c) => c.operation);
    const porteuse = donne ? (visees.find((o) => o.amount < 0) ?? visees[0]!).id : lines && t.carrierId && ecrites.has(t.carrierId) ? undefined : t.carrierId;
    let apres = t;
    for (const c of cotes) if (ecrites.has(c.operation.id)) apres = avecParts(apres, c.operation.id, ecrites.get(c.operation.id)!.subs);
    const seule = uneSeuleRepartition(apres, porteuse, (x) => ventilationsProtegees(x).size > 0);
    if (!seule) {
      (patch.protegees ??= []).push(...cotes.flatMap((c) => (ventilationsProtegees(t.parts.get(c.operation.id)!).size ? [c.operation.id] : [])));
      for (const c of cotes) ecrites.delete(c.operation.id);
      continue;
    }
    for (const { operation } of cotes) {
      const avant = ecrites.get(operation.id);
      const siennes = seule.subOperations.filter((s) => s.operationId === operation.id);
      const parts = apres.parts.get(operation.id)!;
      const retirees = parts.filter((s) => seule.removed.includes(s.id)).map((s) => s.id);
      const verrouiller = verrouille && seule.verrouillees.includes(operation.id) && (avant?.operation ?? operation).state !== 'locked';
      if (!siennes.length && !retirees.length && !verrouiller) continue;
      const e = avant ?? { operation, patch: emptyPatch(), subs: parts };
      if (verrouiller) e.operation = { ...e.operation, state: 'locked' };
      const posees = new Map(e.patch.subOperations.map((s) => [s.id, s]));
      for (const s of siennes) posees.set(s.id, s);
      for (const x of retirees) posees.delete(x);
      e.patch.subOperations = [...posees.values()];
      e.patch.removedSubOperations = [...new Set([...e.patch.removedSubOperations!, ...retirees.filter((x) => ledger.subOperations.some((s) => s.id === x))])];
      ecrites.set(operation.id, e);
    }
  }
}

/**
 * Filtre qui tente de reproduire une sélection manuelle (D26) : le chemin inverse, celui par
 * lequel on arrive aux règles sans jamais en écrire. On propose le plus grand préfixe de mots
 * commun aux libellés, le compte s'il est unique, et une fourchette de montants élargie.
 *
 * Le filtre proposé peut sélectionner plus large que la sélection d'origine ; c'est voulu, et
 * c'est pourquoi l'aperçu reste obligatoire avant d'en faire une règle.
 */
export function inferSelection(operations: Operation[]): AutomationSelection {
  if (operations.length === 0) return {};
  const sel: AutomationSelection = {};
  const words = operations.map((o) => o.normalizedLabel.split(/\s+/).filter(Boolean));
  const common: string[] = [];
  for (let i = 0; i < (words[0]?.length ?? 0); i++) {
    const w = words[0]![i]!;
    if (words.every((ws) => ws[i] === w)) common.push(w);
    else break;
  }
  if (common.length === 0) {
    // Pas de préfixe : on cherche un mot présent partout, le plus long.
    const candidates = (words[0] ?? []).filter((w) => w.length > 2 && words.every((ws) => ws.includes(w)));
    const best = candidates.sort((a, b) => b.length - a.length)[0];
    if (best) common.push(best);
  }
  if (common.length) sel.labelPattern = common.map(escapeRegExp).join('.*');
  const accounts = new Set(operations.map((o) => o.accountId));
  if (accounts.size === 1) sel.accountId = operations[0]!.accountId;
  const amounts = operations.map((o) => o.amount);
  const min = Math.min(...amounts);
  const max = Math.max(...amounts);
  if (min < 0 === max < 0) {
    sel.amountMin = min - Math.abs(Math.round(min * 0.2));
    sel.amountMax = max + Math.abs(Math.round(max * 0.2));
  }
  return sel;
}

/**
 * Le vocabulaire bancaire qui ne distingue rien : le motif proposé pour une opération le retire
 * (`suggestPattern`), la lecture de la contrepartie aussi (`readCounterpart`, #511).
 */
export const BANK_WORDS: ReadonlySet<string> = new Set(['CARTE', 'PRELEVEMENT', 'EUROPEEN', 'VIR', 'VIREMENT', 'RECU', 'EMIS', 'PERM', 'INST', 'SEPA', 'DE', 'DE:']);

/**
 * Motif proposé à partir d'un seul libellé : les premiers mots significatifs, débarrassés du
 * vocabulaire bancaire qui ne distingue rien (« CARTE », « PRELEVEMENT », « VIR »).
 */
export function suggestPattern(op: Operation): string {
  const words = op.normalizedLabel.split(' ').filter((w) => w.length > 2 && !/^\d+$/.test(w));
  const kept = words.filter((w) => !BANK_WORDS.has(w)).slice(0, 2);
  return (kept.length ? kept : words.slice(0, 2)).join('.*');
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
