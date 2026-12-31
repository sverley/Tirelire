/**
 * L'écran Automatismes (#1012) : chaque automatisme dit en clair, avec les opérations qu'il classe, et les
 * gestes qui changent son rang (D23, D31) et le modifient (#1013). Une seule lecture pour l'écran et la ligne de commande (D89, I12) ;
 * rien ne s'écrit avant validation (I10).
 */
import { actionAllocation, applyAutomations, automationApplies, automationsByRank, labelGivers, previewAutomations } from './automations.js';
import { lectureUnie } from './copies.js';
import { emptyEcriture, readAutomationContent, writeEcriture, type Ecriture, type Refused } from './ecran-operations.js';
import { readLabelPattern } from './matching.js';
import { formatCents } from './money.js';
import { alive, isLocked, shownLabel, type AllocationLine, type Automation, type AutomationAction, type AutomationSelection, type Category, type Cents, type Id, type ISODate, type Ledger, type Operation, type Tirelire } from './model.js';
import { clesDeRang } from './rang-automatismes.js';
import { reclassements, type OperationReclassee } from './reclassement.js';
import { selectionEnClair } from './selection-en-clair.js';
import type { LedgerStore } from './store.js';

/** Une opération que la liste d'un automatisme nomme. */
export interface AutomationOperation {
  operationId: Id;
  date: ISODate;
  label: string;
  amount: Cents;
}

export interface AutomationReading {
  automation: Automation;
  /** 1 en tête : il l'emporte sur les suivants. */
  rank: number;
  name?: string;
  /** Son nom, à défaut ce qu'il retient en clair. */
  title: string;
  /** Ce qu'il retient, en clair (#989). */
  selection: string;
  /** « Valable à partir du … jusqu’au … » ; absent sans date de validité. */
  validity?: string;
  /** Ce qu'il pose. */
  effect: string;
  /** Les opérations qu'il classe, ou auxquelles il donne leur libellé (#1052), de la plus récente à la plus ancienne. */
  classified: AutomationOperation[];
  /** Le nombre des opérations verrouillées qu'il retient (D22). */
  lockedRetained: number;
  /** Le nombre des opérations non verrouillées qu'il retient et dont d'autres, de plus petit rang, posent tout ce qu'il pose. */
  overridden: number;
}

const day = (d: ISODate) => d.split('-').reverse().join('/');

/** Les mots de D23 ; « Déverrouiller » est celui de l'action groupée, qu'une ligne de commande peut enregistrer. */
const ETATS = { lock: 'Verrouiller', reconcile: 'Classer', none: 'Ne rien faire', unlock: 'Déverrouiller' } as const;

const posesState = (a: AutomationAction) => !!a.state && a.state !== 'none';

/** Ce que pose un automatisme, en mots. */
function effectInWords(action: AutomationAction, categories: ReadonlyMap<Id, Category>, tirelires: ReadonlyMap<Id, Tirelire>): string {
  const named = (kind: 'catégorie' | 'tirelire', name: string | undefined) => (name === undefined ? `${kind} supprimée` : `${kind} « ${name} »`);
  const category = (id: Id) => named('catégorie', categories.get(id)?.name);
  const tirelire = (id: Id) => named('tirelire', tirelires.get(id)?.name);
  const share = (s: AllocationLine['share']) => (s.kind === 'fixed' ? formatCents(s.amount) : s.kind === 'percent' ? `${String(s.pct).replace('.', ',')} %` : 'le reste');
  const parts: string[] = [];
  if (action.allocation) {
    if (action.allocation.length) {
      parts.push(
        `en parts : ${action.allocation
          .map((l) => [l.categoryId ? category(l.categoryId) : undefined, l.tirelireId ? tirelire(l.tirelireId) : undefined, share(l.share)].filter(Boolean).join(', '))
          .join(' ; ')}`,
      );
    } else parts.push('aucune ventilation');
  } else {
    if (action.categoryId) parts.push(category(action.categoryId));
    const defaut = action.categoryId ? categories.get(action.categoryId)?.tirelireId : undefined;
    if (action.tirelireId) parts.push(tirelire(action.tirelireId));
    else if (defaut) parts.push(`${tirelire(defaut)} (de la catégorie)`);
  }
  if (action.oneOff !== undefined) parts.push(action.oneOff ? 'dépense ponctuelle' : 'pas une dépense ponctuelle');
  const classes = parts.length > 0;
  if (action.userLabel !== undefined) parts.push(`libellé « ${action.userLabel} »`);
  // « Ne rien faire » ne pose rien (D23) : seul, il se lit « rien » ; à côté d'un libellé seul, il ne se dit pas.
  if (!parts.length && !posesState(action)) return 'rien';
  if (action.state && (classes || posesState(action))) parts.push(ETATS[action.state]);
  return parts.join(' · ');
}

/** Ce que pose cette action d'un automatisme, dans les mots de l'écran Automatismes. */
export function automationEffect(ledger: Ledger, action: AutomationAction): string {
  return effectInWords(action, new Map(alive(ledger.categories).map((c) => [c.id, c])), new Map(alive(ledger.tirelires).map((t) => [t.id, t])));
}

/** Ce que des automatismes font d'une opération, par leurs places dans la liste. */
interface Retained {
  /** Ceux qui la retiennent et posent quelque chose. */
  retaining: number[];
  /** Ceux qui la classent. */
  classifying: number[];
  /** Celui dont vient son libellé, même si l'utilisateur l'a nommée autrement ; -1 si aucun. */
  donor: number;
}

/**
 * Ce que ces automatismes, du rang 1 au dernier, font de chaque opération du grand livre uni : de chaque chose posée —
 * ventilation, marque ponctuelle, état —, seul celui du plus petit rang qui la pose la lui donne (D23) : il la classe. Celui
 * qui donne un libellé la classe de même si elle le porte (#1052) ; l'utilisateur l'a nommée autrement, il n'y est pas.
 * Aucun ne classe une opération verrouillée (D22). Un seul sens pour toutes les lectures (principe 13).
 */
function retention(ledger: Ledger, uni: Ledger, automations: Automation[]): (op: Operation) => Retained {
  const categories = new Map(alive(uni.categories).map((c) => [c.id, c]));
  const poses = automations.map((a) => ({
    ventilation: !!actionAllocation(a.action, categories),
    oneOff: a.action.oneOff !== undefined,
    state: posesState(a.action),
    label: a.action.userLabel !== undefined,
  }));
  const giver = labelGivers(ledger);
  return (op) => {
    const retaining = automations.flatMap((a, i) => {
      const p = poses[i]!;
      return (p.ventilation || p.oneOff || p.state || p.label) && automationApplies(a, op) ? [i] : [];
    });
    if (isLocked(op)) return { retaining, classifying: [], donor: -1 };
    const winners = new Set([
      retaining.find((i) => poses[i]!.ventilation),
      retaining.find((i) => poses[i]!.oneOff),
      retaining.find((i) => poses[i]!.state),
    ]);
    const donor = automations.indexOf(giver(op)!);
    return { retaining, classifying: retaining.filter((i) => winners.has(i) || (i === donor && shownLabel(op) === automations[i]!.action.userLabel)), donor };
  };
}

/** Les automatismes vivants, du rang 1 au dernier, chacun en clair avec les opérations qu'il classe aujourd'hui (`retention`). */
export function readAutomations(ledger: Ledger): AutomationReading[] {
  const uni = lectureUnie(ledger);
  const automations = automationsByRank(uni);
  const categories = new Map(alive(uni.categories).map((c) => [c.id, c]));
  const tirelires = new Map(alive(uni.tirelires).map((t) => [t.id, t]));
  const retenue = retention(ledger, uni, automations);
  const classified: AutomationOperation[][] = automations.map(() => []);
  const locked = automations.map(() => 0);
  const overridden = automations.map(() => 0);
  const operations = alive(uni.operations).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? 1 : -1));
  for (const op of operations) {
    const { retaining, classifying, donor } = retenue(op);
    if (isLocked(op)) {
      for (const i of retaining) locked[i]!++;
      continue;
    }
    const siens = new Set(classifying);
    for (const i of retaining) {
      if (siens.has(i)) classified[i]!.push(listed(op));
      else if (i !== donor) overridden[i]!++;
    }
  }
  return automations.map((automation, i) => {
    const selection = selectionEnClair(automation.selection, uni.accounts).text;
    const validity = [automation.validFrom ? `à partir du ${day(automation.validFrom)}` : '', automation.validTo ? `jusqu’au ${day(automation.validTo)}` : ''].filter(Boolean).join(' ');
    return {
      automation,
      rank: i + 1,
      ...(automation.name ? { name: automation.name } : {}),
      title: titleOf(automation, uni),
      selection,
      ...(validity ? { validity: `Valable ${validity}` } : {}),
      effect: effectInWords(automation.action, categories, tirelires),
      classified: classified[i]!,
      lockedRetained: locked[i]!,
      overridden: overridden[i]!,
    };
  });
}

/** Un automatisme qui classe une opération, tel que son panneau le nomme. */
export interface ClassifyingAutomation {
  automationId: Id;
  rank: number;
  title: string;
}

const titleOf = (a: Automation, ledger: Ledger): string => a.name || selectionEnClair(a.selection, ledger.accounts).text;

/** Les automatismes qui classent cette opération (#1013), du plus petit rang au plus grand : ceux dont la liste de `readAutomations` la nomme. */
export function automationsClassifying(ledger: Ledger, operationId: Id): ClassifyingAutomation[] {
  const uni = lectureUnie(ledger);
  const op = alive(uni.operations).find((o) => o.id === operationId);
  if (!op) return [];
  const automations = automationsByRank(uni);
  return retention(ledger, uni, automations)(op).classifying.map((i) => ({ automationId: automations[i]!.id, rank: i + 1, title: titleOf(automations[i]!, uni) }));
}

const listed = (o: Operation): AutomationOperation => ({ operationId: o.id, date: o.date, label: shownLabel(o), amount: o.amount });

/**
 * Les automatismes dont la clé change pour que la liste soit `order` (D31), et le moins possible : le plus
 * grand nombre d'entre eux gardent la leur ; à nombre égal, c'est celui qui se déplace qui change. Entre deux
 * clés égales, seul l'identifiant départage : ceux qui sont entre elles prennent la même, s'il les y range.
 */
function rekeyed(order: Automation[], moved: number): Automation[] {
  const n = order.length;
  // L'ordre de `automationsByRank` entre deux clés égales : le plus grand identifiant d'abord.
  const precedes = (a: Automation, b: Automation) => a.id.localeCompare(b.id) > 0;
  /** `order[i]` peut-il être le premier à garder sa clé après `order[j]` ? */
  const follows = (j: number, i: number) => {
    const high = order[j]!;
    const low = order[i]!;
    if (high.rank !== low.rank) return high.rank > low.rank;
    return order.slice(j, i).every((a, k) => precedes(a, order[j + k + 1]!));
  };
  // La meilleure suite de clés gardées qui finit à `i` ; le déplacé compte un peu moins que les autres.
  const score: number[] = [];
  const previous: number[] = [];
  for (let i = 0; i < n; i++) {
    const weight = i === moved ? n : n + 1;
    score[i] = weight;
    previous[i] = -1;
    for (let j = 0; j < i; j++) {
      if (score[j]! + weight > score[i]! && follows(j, i)) {
        score[i] = score[j]! + weight;
        previous[i] = j;
      }
    }
  }
  const keys: (string | undefined)[] = order.map(() => undefined);
  for (let i = score.indexOf(Math.max(...score)); i >= 0; i = previous[i]!) {
    keys[i] = order[i]!.rank;
    const j = previous[i]!;
    if (j >= 0 && order[j]!.rank === order[i]!.rank) keys.fill(order[i]!.rank, j + 1, i);
  }
  const all = clesDeRang(order.map((a, i) => ({ id: a.id, rank: keys[i] })));
  return order.filter((a) => all.get(a.id) !== a.rank).map((a) => ({ ...a, rank: all.get(a.id)! }));
}

export interface AutomationMove {
  ok: true;
  automation: Automation;
  /** Son titre à l'écran. */
  title: string;
  from: number;
  to: number;
  /** Le rang demandé est déjà le sien : le geste le dit, et n'écrit rien. */
  message?: string;
  /** Les opérations qui changent, avant et après, de la plus récente à la plus ancienne. */
  changes: OperationReclassee[];
  ecriture: Ecriture;
}

/**
 * Place un automatisme au rang `rank` : l'aperçu, et l'écriture qui l'applique d'un seul tenant (`writeEcriture`),
 * le nouveau rang et les opérations de l'aperçu, exactement telles (I10).
 */
export function moveAutomation(ledger: Ledger, id: Id, rank: number): AutomationMove | { ok: false; message: string } {
  const order = automationsByRank(ledger);
  const from = order.findIndex((a) => a.id === id);
  if (from < 0) return { ok: false, message: `Aucun automatisme n’a l’identifiant « ${id} ».` };
  if (!Number.isInteger(rank) || rank < 1 || rank > order.length) return { ok: false, message: `Le rang se choisit de 1 à ${order.length} : « ${rank} » n’y est pas.` };
  const automation = order[from]!;
  const title = titleOf(automation, ledger);
  const move = { ok: true as const, automation, title, from: from + 1, to: rank };
  if (from + 1 === rank) return { ...move, message: `Cet automatisme est déjà au rang ${rank}.`, changes: [], ecriture: { operations: [], subOperations: [] } };
  const wanted = order.filter((a) => a.id !== id);
  wanted.splice(rank - 1, 0, automation);
  const written = rekeyed(wanted, rank - 1);
  const byId = new Map(written.map((a) => [a.id, a]));
  const after: Ledger = { ...ledger, automations: ledger.automations.map((a) => byId.get(a.id) ?? a) };
  return {
    ...move,
    changes: reclassements(previewAutomations(after)),
    ecriture: { automations: written, ...applyAutomations(after) },
  };
}

/** Ce que « Modifier » demande d'un automatisme (#1013) : ce qu'il retiendra, ce qu'il posera, son nom. */
export interface AutomationEditRequest {
  automationId: Id;
  selection: AutomationSelection;
  /** Sans `userLabel`, le libellé qu'il donne est gardé (#1052) ; ses parts le sont toujours. */
  action: Omit<AutomationAction, 'allocation'>;
  name?: string;
}

export interface AutomationEdit {
  ok: true;
  previous: Automation;
  automation: Automation;
  /** Son titre à l'écran, une fois modifié. */
  title: string;
  /** Ce qu'il retiendra, en clair. */
  selection: string;
  /** Rien ne diffère de l'automatisme enregistré : le geste le dit, et n'écrit rien. */
  message?: string;
  /** Les opérations qui changent, avant et après, de la plus récente à la plus ancienne. */
  changes: OperationReclassee[];
  ecriture: Ecriture;
}

/** Ce qui se modifie d'un automatisme, pour dire s'il change : un état absent ne fait rien, comme « Ne rien faire » (D23), et un motif se lit sans ses blancs. */
function editable({ selection, action, name }: Automation): string {
  const trie = (o: object) => Object.entries(o).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1));
  return JSON.stringify([trie({ ...selection, labelPattern: readLabelPattern(selection.labelPattern) }), trie({ ...action, state: action.state ?? 'none' }), name || null]);
}

/**
 * Modifie un automatisme (#1013) : l'aperçu, et l'écriture qui l'applique d'un seul tenant, l'automatisme et les opérations de
 * l'aperçu, exactement telles (I10). Il garde son identifiant, son rang (D31), ses dates de validité, sa ventilation en parts et,
 * si l'action n'en donne pas, son libellé. Une opération que plus aucun ne classe reprend ce que sa source lui donne (D33, #802).
 */
export function editAutomation(ledger: Ledger, request: AutomationEditRequest): AutomationEdit | Refused {
  const previous = alive(ledger.automations).find((a) => a.id === request.automationId);
  if (!previous) return { ok: false, message: `Aucun automatisme n’a l’identifiant « ${request.automationId} ».` };
  const lu = readAutomationContent(request.selection, request.action, request.name);
  if (!lu.ok) return lu;
  const { selection, action, name } = lu.content;
  const { categoryId, tirelireId, oneOff: _marque, state: _etat, ...gardee } = previous.action;
  if (previous.action.allocation && (action.categoryId || action.tirelireId)) return { ok: false, message: 'Cet automatisme pose une ventilation en parts, qui ne se modifie pas ici : ni catégorie ni tirelire ne s’y ajoute.' };
  const parts = previous.action.allocation ? { ...(categoryId ? { categoryId } : {}), ...(tirelireId ? { tirelireId } : {}) } : {};
  const { name: _nom, ...reste } = previous;
  const automation: Automation = { ...reste, ...(name ? { name } : {}), selection, action: { ...gardee, ...parts, ...action } };
  const edit = { ok: true as const, previous, automation, title: titleOf(automation, ledger), selection: selectionEnClair(selection, ledger.accounts).text };
  if (editable(automation) === editable(previous)) return { ...edit, automation: previous, message: 'Rien ne diffère de l’automatisme enregistré.', changes: [], ecriture: emptyEcriture() };
  const after: Ledger = { ...ledger, automations: ledger.automations.map((a) => (a.id === previous.id ? automation : a)) };
  return {
    ...edit,
    changes: reclassements(previewAutomations(after, undefined, ledger.automations)),
    ecriture: { automations: [automation], ...applyAutomations(after, ledger.automations) },
  };
}

/** Valider la modification montrée : écrit exactement cela, en une écriture, ou rien si les données ont changé et qu'elle ne ferait plus la même chose. */
export function validateAutomationEdit(store: LedgerStore, request: AutomationEditRequest, seen: AutomationEdit): AutomationEdit | Refused {
  const now = editAutomation(store.load(), request);
  if (!now.ok) return now;
  if (JSON.stringify(now) !== JSON.stringify(seen)) return { ok: false, message: 'Les données ont changé depuis l’aperçu : rien n’est écrit, relisez-le.' };
  writeEcriture(store, now.ecriture);
  return now;
}
