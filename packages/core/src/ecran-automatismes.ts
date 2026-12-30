/**
 * L'écran Automatismes (#1012) : chaque automatisme dit en clair, avec les opérations qu'il classe, et le
 * geste qui change son rang (D23, D31). Une seule lecture pour l'écran et la ligne de commande (D89, I12) ;
 * rien ne s'écrit avant validation (I10).
 */
import { actionAllocation, applyAutomations, automationApplies, automationsByRank, labelGivers, previewAutomations } from './automations.js';
import { lectureUnie } from './copies.js';
import type { Ecriture } from './ecran-operations.js';
import { formatCents } from './money.js';
import { alive, isLocked, shownLabel, type AllocationLine, type Automation, type AutomationAction, type Category, type Cents, type Id, type ISODate, type Ledger, type Operation, type Tirelire } from './model.js';
import { clesDeRang } from './rang-automatismes.js';
import { reclassements, type OperationReclassee } from './reclassement.js';
import { selectionEnClair } from './selection-en-clair.js';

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

/**
 * Les automatismes vivants, du rang 1 au dernier, chacun en clair avec les opérations qu'il classe
 * aujourd'hui : de chaque chose posée — ventilation, marque ponctuelle, état —, seul l'automatisme du plus
 * petit rang qui la pose sur une opération la lui donne (D23). Celui qui donne un libellé compte de même l'opération qui le
 * porte, même s'il ne la classe pas (#1052) ; celle que l'utilisateur a nommée autrement n'y est pas.
 */
export function readAutomations(ledger: Ledger): AutomationReading[] {
  const uni = lectureUnie(ledger);
  const automations = automationsByRank(uni);
  const categories = new Map(alive(uni.categories).map((c) => [c.id, c]));
  const tirelires = new Map(alive(uni.tirelires).map((t) => [t.id, t]));
  const poses = automations.map((a) => ({
    ventilation: !!actionAllocation(a.action, categories),
    oneOff: a.action.oneOff !== undefined,
    state: posesState(a.action),
    label: a.action.userLabel !== undefined,
  }));
  const giver = labelGivers(ledger);
  const classified: AutomationOperation[][] = automations.map(() => []);
  const locked = automations.map(() => 0);
  const overridden = automations.map(() => 0);
  const operations = alive(uni.operations).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? 1 : -1));
  for (const op of operations) {
    const retaining = automations.flatMap((a, i) => {
      const p = poses[i]!;
      return (p.ventilation || p.oneOff || p.state || p.label) && automationApplies(a, op) ? [i] : [];
    });
    if (isLocked(op)) {
      for (const i of retaining) locked[i]!++;
      continue;
    }
    const winners = new Set([
      retaining.find((i) => poses[i]!.ventilation),
      retaining.find((i) => poses[i]!.oneOff),
      retaining.find((i) => poses[i]!.state),
    ]);
    const donor = automations.indexOf(giver(op)!);
    for (const i of retaining) {
      if (winners.has(i) || (i === donor && shownLabel(op) === automations[i]!.action.userLabel)) classified[i]!.push(listed(op));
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
      title: automation.name || selection,
      selection,
      ...(validity ? { validity: `Valable ${validity}` } : {}),
      effect: effectInWords(automation.action, categories, tirelires),
      classified: classified[i]!,
      lockedRetained: locked[i]!,
      overridden: overridden[i]!,
    };
  });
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
  const title = automation.name || selectionEnClair(automation.selection, ledger.accounts).text;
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
