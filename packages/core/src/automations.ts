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
 */
import { gardeInconnu, memeStructure, ventilationsProtegees } from './protection.js';
import { copiesByOperation, lectureUnie, surLectureUnie } from './copies.js';
import { liveSubOperations } from './suboperations.js';
import type { SubOperation, Category, Id, Ledger, Operation, OperationState, Automation, AutomationAction, AutomationSelection, AutomationStateAction, AllocationLine, FlowAction, PlannedFlow } from './model.js';
import { signedAllocation } from './ventilation-ordre.js';
import { alive, isLocked } from './model.js';
import { emptyPatch, readLabelPattern, sourceVentilation, type Patch } from './matching.js';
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
  const parts = [s.labelPattern, s.amountMin !== undefined || s.amountMax !== undefined ? 'montant' : undefined, s.accountId ? 'compte' : undefined].filter(Boolean);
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

/** Différence lisible entre ce qu'une opération porte et ce qu'elle porterait (aperçu, D23). */
export interface AutomationDiff {
  operation: Operation;
  /** `allocation` : la division de l'opération elle-même ; `subOperations` : tous ses niveaux. */
  before: { state: OperationState; oneOff: boolean; allocation: SubOperation[]; subOperations: SubOperation[] };
  after: Outcome;
  changed: boolean;
  /** Elle changerait, et reste telle quelle : sa ventilation vient d'une version plus récente (D100). */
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
    const changed = now.state !== after.state || now.oneOff !== after.oneOff || ventilationChanged;
    const diff: AutomationDiff = { operation: op, before: now, after, changed };
    if (changed && protegees.has(op.id) && !after.keepsVentilation && !memeStructure(subs, ventilationApres(diff).subOperations, !!after.restored)) Object.assign(diff, { changed: false, leftAsIs: true });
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
  return [...libres.values()].map((op) => lire(op)!);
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
    const next: Operation = { ...d.operation, state: d.after.state };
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
  return surLectureUnie(ledger, (l) => appliquerAuGroupe(l, operationIds, action));
}

function appliquerAuGroupe(ledger: Ledger, operationIds: Id[], action: AutomationAction): Patch {
  const patch = emptyPatch();
  const categories = new Map(alive(ledger.categories).map((c) => [c.id, c]));
  const wanted = new Set(operationIds);
  const subsByOp = subOperationsByOperation(ledger);
  const protegees = ventilationsProtegees(ledger.subOperations);
  for (const op of alive(ledger.operations)) {
    if (!wanted.has(op.id)) continue;
    const next: Operation = { ...op, state: stateAfter(op.state, action.state ?? 'lock') };
    if (action.oneOff !== undefined) {
      if (action.oneOff) next.oneOff = true;
      else delete next.oneOff;
    }
    const lines = actionAllocation(action, categories);
    if (lines) {
      const subs = subsByOp.get(op.id) ?? [];
      const ventilation = emptyPatch();
      replaceVentilation(ventilation, op.id, subs, lines, 'user');
      if (protegees.has(op.id) && !memeStructure(subs, ventilation.subOperations)) {
        (patch.protegees ??= []).push(op.id);
        continue;
      }
      patch.subOperations.push(...ventilation.subOperations);
      patch.removedSubOperations!.push(...ventilation.removedSubOperations!);
    }
    patch.operations.push(next);
  }
  return patch;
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
