/**
 * Les tirelires proposées (#459) : ce que les dépenses observées demanderaient au budget, lu à une date
 * de lecture — un budget (besoin récurrent) par catégorie de dépense, calibré comme la cible suggérée du
 * Bilan (`calibrate`), et une échéance (provision) par flux gardé qui paie une dépense à date fixe sans
 * qu'une tirelire la provisionne —, et ce que garder une proposition écrit. Le cœur calcule, l'écran
 * affiche (D89) ; rien ne s'écrit avant le geste (I10), et seules servent les données enregistrées
 * (principe 1.3) : les dépenses classées et les flux gardés.
 */
import {
  DEFAULT_PRIORITY,
  activeAt,
  alive,
  countedOperations,
  flowTirelireIds,
  monthsOf,
  needName,
  realizedOccurrence,
  type Category,
  type Cents,
  type FlowAction,
  type Id,
  type ISODate,
  type Ledger,
  type Need,
  type Operation,
  type Periodicity,
  type PlannedFlow,
  type Tirelire,
} from './model.js';
import { indexLedger, needCruise, type LedgerIndex } from './balances.js';
import { budgetPeriodContaining, nextOccurrence, type Period } from './periods.js';
import { occurrenceProposals } from './matching.js';
import { calibrate, completePeriods, historyStart, lastPeriods, reviewedLines, unclassifiedOperations, type ToClassify } from './review.js';
import { flowMatchers, readDetectedSeries, recognizedByFlow, seriesKey, type SeriesReading } from './series-reperees.js';
import { dueDateProvision } from './ecran-flux.js';
import { TirelireSection, newTirelire } from './ecran-tirelires.js';
import { emptyEcriture, type Ecriture } from './ecran-operations.js';
import type { CountedLine } from './suboperations.js';

/** Les périodes lues : celles du Bilan quand on y choisit 12 périodes (point 4). */
const HORIZON = 12;
/** Ce qui reste à classer se lit sur les six dernières périodes terminées et complètes (point 11). */
const PERIODES_A_CLASSER = 6;

/** Une opération qui fonde une proposition, ou une dépense à classer. */
export interface ProposalOperation {
  operationId: Id;
  date: ISODate;
  label: string;
  /** Ce qui compte de l'opération, signé : ses parts dans les catégories de la proposition, ses parts à classer, ou tout son montant. */
  amount: Cents;
  /** Son montant entier, signé. */
  operationAmount: Cents;
}

interface ProposalBase {
  /** Ce qui l'identifie, d'une lecture à l'autre : la tirelire par défaut, la catégorie ou le flux qui la fonde. */
  key: string;
  /** La tirelire où elle irait : existante, avec son identifiant, ou nouvelle, de ce nom. */
  tirelire: { existingId?: Id; name: string };
  /** Le montant proposé, en positif : par période pour un budget, à chaque échéance pour une provision. */
  amount: Cents;
  /** Ce que la tirelire reçoit par période pour ce besoin (D29) : ce qui range la liste. */
  cruise: Cents;
  /** Ce qui la fonde, de la plus récente à la plus ancienne. */
  operations: ProposalOperation[];
}

/** Un budget proposé : un besoin récurrent, tant par période (points 4 et 5). */
export interface BudgetProposal extends ProposalBase {
  kind: 'recurring';
  categories: Array<{ categoryId: Id; name: string }>;
  /** La moyenne qui le fonde, et les périodes qu'elle lit. */
  average: Cents;
  periodsRead: number;
  firstPeriod: Period;
  lastPeriod: Period;
}

/** Une échéance proposée : un besoin à échéance, que le flux paiera (point 6, D53). */
export interface DueDateProposal extends ProposalBase {
  kind: 'dueDate';
  flowId: Id;
  flowName: string;
  accountId: Id;
  periodicity: Periodicity;
  /** La première date de son rythme à partir de la date de lecture. */
  nextDueDate: ISODate;
  /** Le besoin à échéance que la tirelire du flux porte déjà : aucun ne s'ajoute, le flux devient son échéance. */
  existingNeed?: { needId: Id; name: string };
}

export type TirelireProposal = BudgetProposal | DueDateProposal;

/** Ce que le bloc « Tirelires proposées » lit (#459). */
export interface TirelireProposalsReading {
  /** Du plus lourd au plus léger par période, puis par nom de tirelire, puis par clé (point 8). */
  proposals: TirelireProposal[];
  /** Les catégories qui ont des dépenses, sur trop peu de périodes pour une moyenne (point 4). */
  tooRecent: Array<{ categoryId: Id; name: string }>;
  /** Ce qui reste à classer sur les six dernières périodes terminées et complètes, hors ce qu'un flux porte (point 11). */
  toClassify: ToClassify & { operations: ProposalOperation[] };
  /** Aucune dépense n'est classée sur les périodes lues, hors ce qu'un flux porte. */
  nothingClassified: boolean;
  /** Les séries de débit trimestrielles ou annuelles à garder d'abord dans « Séries repérées », par leur clé (`seriesKey`). */
  seriesToKeep: string[];
  /** La date de la première opération connue, et le nombre de périodes terminées et complètes parmi celles lues (D25). */
  history: { first?: ISODate; completePeriods: number };
}

const parDateDecroissante = (a: ProposalOperation, b: ProposalOperation) => b.date.localeCompare(a.date) || a.operationId.localeCompare(b.operationId);

function operationLue(op: Operation, amount: Cents = op.amount): ProposalOperation {
  return { operationId: op.id, date: op.date, label: op.label, amount, operationAmount: op.amount };
}

/** L'occurrence de quel flux chaque opération qui compte réalise (D88), par son identifiant. */
function fluxRealises(ledger: Ledger): Map<Id, Id> {
  const vivantes = new Map(alive(ledger.operations).map((o) => [o.id, o]));
  const out = new Map<Id, Id>();
  for (const o of vivantes.values()) {
    const flowId = realizedOccurrence(o, vivantes)?.flowId;
    if (flowId) out.set(o.id, flowId);
  }
  return out;
}

/**
 * Une opération portée par un flux (point 4), qui ne compte dans aucun budget proposé : elle rapproche une
 * occurrence d'un flux vivant, un flux vivant la reconnaît (`recognizedByFlow`), ou les calculs la
 * retiennent pour une occurrence à confirmer (`occurrenceProposals`, #539).
 */
function porteeParUnFlux(ledger: Ledger, realises: Map<Id, Id>): (op: Operation) => boolean {
  const vivants = new Set(alive(ledger.plannedFlows).map((f) => f.id));
  const retenues = new Set([...occurrenceProposals(ledger).values()].flat().filter((p) => p.retained && vivants.has(p.flowId)).map((p) => p.operationId));
  const matchers = flowMatchers(ledger);
  // Le même libellé, du même compte et du même sens, se reconnaît une fois.
  const lus = new Map<string, boolean>();
  return (op) => {
    if (retenues.has(op.id) || vivants.has(realises.get(op.id) ?? '')) return true;
    const cle = JSON.stringify([op.accountId, Math.sign(op.amount), op.label, op.normalizedLabel, op.details]);
    let reconnue = lus.get(cle);
    if (reconnue === undefined) lus.set(cle, (reconnue = recognizedByFlow([op], matchers)));
    return reconnue;
  };
}

type LigneLue = { op: Operation; line: CountedLine; period: number };

/** Les parts lues rassemblées par opération, avec ce que chacune en compte. */
function parOperation(lignes: LigneLue[]): ProposalOperation[] {
  const out = new Map<Id, ProposalOperation>();
  for (const { op, line } of lignes) {
    const vue = out.get(op.id);
    if (vue) vue.amount += line.amount;
    else out.set(op.id, operationLue(op, line.amount));
  }
  return [...out.values()].sort(parDateDecroissante);
}

/** Les budgets proposés (points 4 et 5), et les catégories trop récentes. */
function budgets(ledger: Ledger, idx: LedgerIndex, periods: Period[], complete: number[], today: ISODate, portee: (op: Operation) => boolean) {
  const tirelires = idx.tireliresById;
  const avecBudget = new Set(alive(ledger.needs).filter((n) => n.kind === 'recurring' && activeAt(n, today)).map((n) => n.tirelireId));
  const depenses = new Map(alive(ledger.categories).filter((c) => c.nature === 'expense').map((c) => [c.id, c]));
  const lignesDe = new Map<Id, LigneLue[]>();
  for (const l of reviewedLines(idx, periods)) {
    const id = l.line.categoryId;
    if (!id || !depenses.has(id) || portee(l.op)) continue;
    const lues = lignesDe.get(id);
    if (lues) lues.push(l);
    else lignesDe.set(id, [l]);
  }
  // Les catégories qui ont la même tirelire par défaut (D32) ne font qu'une proposition.
  const groupes = new Map<string, { tirelire?: Tirelire; categories: Category[] }>();
  for (const c of depenses.values()) {
    if (!lignesDe.has(c.id)) continue;
    const tirelire = c.tirelireId ? tirelires.get(c.tirelireId) : undefined;
    if (tirelire && avecBudget.has(tirelire.id)) continue;
    const cle = tirelire ? `budget:tirelire:${tirelire.id}` : `budget:categorie:${c.id}`;
    const g = groupes.get(cle) ?? { ...(tirelire ? { tirelire } : {}), categories: [] };
    g.categories.push(c);
    groupes.set(cle, g);
  }
  const proposals: BudgetProposal[] = [];
  const tooRecent: Array<{ categoryId: Id; name: string }> = [];
  for (const [key, g] of groupes) {
    let categories = g.categories;
    while (categories.length) {
      const lignes = categories.flatMap((c) => lignesDe.get(c.id)!);
      const premiere = Math.min(...lignes.map((l) => l.period));
      const comptees = complete.filter((i) => i >= premiere);
      const calcul = calibrate(comptees.map((i) => lignes.reduce((s, l) => (l.period === i && !l.op.oneOff ? s - l.line.amount : s), 0)));
      const lues = calcul ? comptees.slice(-calcul.periods) : [];
      // Le budget la porte déjà : une de ses dépenses lues est ventilée sur une tirelire qui a un besoin récurrent (point 5).
      const dejaPortee = (c: Category) => lignesDe.get(c.id)!.some((l) => l.line.tirelireId && avecBudget.has(l.line.tirelireId) && tirelires.has(l.line.tirelireId) && (!calcul || lues.includes(l.period)));
      const restantes = categories.filter((c) => !dejaPortee(c));
      if (restantes.length < categories.length) {
        categories = restantes;
        continue;
      }
      if (!calcul) tooRecent.push(...categories.map((c) => ({ categoryId: c.id, name: c.name })));
      else if (calcul.average > 0 && calcul.amount > 0)
        proposals.push({
          key,
          kind: 'recurring',
          tirelire: g.tirelire ? { existingId: g.tirelire.id, name: g.tirelire.name } : { name: categories[0]!.name },
          categories: categories.map((c) => ({ categoryId: c.id, name: c.name })),
          amount: calcul.amount,
          cruise: calcul.amount,
          average: calcul.average,
          periodsRead: calcul.periods,
          firstPeriod: periods[lues[0]!]!,
          lastPeriod: periods[lues[lues.length - 1]!]!,
          operations: parOperation(lignes.filter((l) => lues.includes(l.period) && !l.op.oneOff)),
        });
      break;
    }
  }
  return { proposals, tooRecent: tooRecent.sort((a, b) => a.name.localeCompare(b.name, 'fr')), nothingClassified: lignesDe.size === 0 };
}

/** Le besoin à échéance d'un flux : de son nom, de son montant, à son rythme et sur ses dates (point 6). */
function besoinDuFlux(f: PlannedFlow, id: Id, tirelireId: Id, amount: Cents, activeFrom: ISODate): Need {
  return { id, tirelireId, kind: 'dueDate', name: f.name, amount, periodicity: { ...f.periodicity }, priority: DEFAULT_PRIORITY.dueDate, activeFrom };
}

/** Les échéances proposées (point 6) : les charges fixes et les échéances que rien ne provisionne, à un rythme d'au moins deux mois. */
function echeances(ledger: Ledger, today: ISODate, realises: Map<Id, Id>): DueDateProposal[] {
  const tirelires = new Map(alive(ledger.tirelires).map((t) => [t.id, t]));
  const reprises = new Map<Id, ProposalOperation[]>();
  for (const o of countedOperations(ledger.operations)) {
    const flowId = realises.get(o.id);
    if (flowId) reprises.set(flowId, [...(reprises.get(flowId) ?? []), operationLue(o)]);
  }
  const out: DueDateProposal[] = [];
  for (const f of alive(ledger.plannedFlows)) {
    if ((f.kind !== 'fixedCharge' && f.kind !== 'dueDate') || f.amount >= 0 || !activeAt(f, today)) continue;
    const { unit } = f.periodicity;
    if ((unit !== 'month' && unit !== 'year') || monthsOf(f.periodicity) < 2) continue;
    const ids = flowTirelireIds(f);
    if (ids.length > 1 || dueDateProvision(ledger, f, today)?.status === 'provided') continue;
    const tirelire = ids[0] ? tirelires.get(ids[0]) : undefined;
    const porte = tirelire && alive(ledger.needs).find((n) => n.tirelireId === tirelire.id && n.kind === 'dueDate' && activeAt(n, today));
    const amount = -f.amount;
    out.push({
      key: `echeance:${f.id}`,
      kind: 'dueDate',
      tirelire: tirelire ? { existingId: tirelire.id, name: tirelire.name } : { name: f.name },
      amount,
      cruise: needCruise(porte ?? besoinDuFlux(f, '', '', amount, today)),
      flowId: f.id,
      flowName: f.name,
      accountId: f.accountId,
      periodicity: f.periodicity,
      nextDueDate: nextOccurrence(f.periodicity, today),
      ...(porte ? { existingNeed: { needId: porte.id, name: needName(porte, tirelire) } } : {}),
      operations: (reprises.get(f.id) ?? []).sort(parDateDecroissante),
    });
  }
  return out;
}

/** Tout ce que les propositions lisent, sans les séries : ce que garder une proposition relit. */
function lire(ledger: Ledger, today: ISODate) {
  const idx = indexLedger(ledger);
  const periods = lastPeriods(ledger, today, HORIZON);
  const complete = completePeriods(ledger, periods, today);
  const realises = fluxRealises(ledger);
  const portee = porteeParUnFlux(ledger, realises);
  const b = budgets(ledger, idx, periods, complete, today, portee);
  const proposals = [...b.proposals, ...echeances(ledger, today, realises)].sort(
    (x, y) => y.cruise - x.cruise || x.tirelire.name.localeCompare(y.tirelire.name, 'fr') || (x.key < y.key ? -1 : 1),
  );
  return { ...b, proposals, idx, periods, complete, portee };
}

/**
 * Les tirelires et les besoins que les dépenses observées demandent, lus à `today` (#459), et ce qui
 * empêche d'en proposer davantage. `series` : la lecture de « Séries repérées », si l'écran l'a déjà.
 */
export function readTirelireProposals(ledger: Ledger, today: ISODate, series: SeriesReading = readDetectedSeries(ledger, today)): TirelireProposalsReading {
  const { proposals, tooRecent, nothingClassified, idx, periods, complete, portee } = lire(ledger, today);
  const aClasser = unclassifiedOperations(idx, complete.slice(-PERIODES_A_CLASSER).map((i) => periods[i]!))
    .filter(({ op }) => !portee(op))
    .map(({ op, amount }) => operationLue(op, amount))
    .sort(parDateDecroissante);
  const first = historyStart(ledger);
  return {
    proposals,
    tooRecent,
    toClassify: { count: aClasser.length, total: aClasser.reduce((s, o) => s - o.amount, 0), operations: aClasser },
    nothingClassified,
    // Garder une de ces séries en fait une charge fixe, dont la provision se propose alors ; un ordre permanent, non.
    seriesToKeep: series.series.filter(({ flow: { kind, periodicity: p } }) => kind === 'fixedCharge' && (p.unit === 'month' || p.unit === 'year') && monthsOf(p) >= 2).map(seriesKey),
    history: { ...(first ? { first } : {}), completePeriods: complete.length },
  };
}

/** Ce que « Modifier » change d'une proposition ; un champ absent garde ce qu'elle propose. */
export interface ProposalChoice {
  amount?: Cents | undefined;
  /** Une tirelire vivante, ou une nouvelle, de ce nom. */
  tirelire?: { existingId: Id } | { name: string } | undefined;
}

/** Une proposition gardée : ce qu'elle est devenue, et les lignes à écrire (`writeEcriture`). */
export interface KeptProposal {
  ok: true;
  proposal: TirelireProposal;
  tirelire: Tirelire;
  /** Le besoin enregistré, ou celui que la tirelire portait déjà. */
  need: Need;
  /** La tirelire et le besoin sont nouveaux. */
  newTirelire: boolean;
  newNeed: boolean;
  ecriture: Ecriture;
}

/** L'action d'un flux qui nomme cette tirelire pour tout son montant, sa catégorie et son état inchangés (point 12, D24). */
function actionSurLaTirelire(action: FlowAction | undefined, tirelireId: Id): FlowAction {
  const { allocation, ...reste } = action ?? {};
  if (!allocation?.length) return { ...reste, tirelireId };
  const categories = new Set(allocation.map((l) => l.categoryId));
  const seule = [...categories][0];
  // La catégorie seule ne remplace la division que si les parts absorbent tout montant (une part
  // variable) : sinon le reste, que rien n'a classé, prendrait cette catégorie.
  if (categories.size === 1 && allocation.some((l) => l.share.kind === 'variable')) return { ...reste, tirelireId, ...(seule ? { categoryId: seule } : {}) };
  // Sinon la division reste, chaque part dans la tirelire, et le reste aussi, sans catégorie.
  const parts = allocation.map((l) => ({ ...l, tirelireId }));
  return { ...reste, tirelireId, allocation: parts.some((l) => l.share.kind === 'variable') ? parts : [...parts, { tirelireId, share: { kind: 'variable' } }] };
}

/**
 * « Garder » une proposition (points 9 et 12), telle qu'elle se lit à `today` ou avec un autre montant et
 * une autre tirelire : la tirelire, si elle est nouvelle, comme le formulaire d'ajout l'écrit ; le besoin,
 * en vigueur à partir de la période en cours (D50) ; pour un budget, la tirelire par défaut de chaque
 * catégorie (D32) ; pour une échéance, le flux, qui en devient l'échéance (D53). Aucune opération n'est
 * réécrite (D24). Refusé, en le disant, pour une proposition qui ne se propose plus, un montant qui n'est
 * pas positif, une tirelire inconnue ou un nom vide.
 */
export function keepTirelireProposal(ledger: Ledger, today: ISODate, key: string, choice: ProposalChoice, newId: () => Id): KeptProposal | { ok: false; message: string } {
  const non = (message: string) => ({ ok: false as const, message });
  const p = lire(ledger, today).proposals.find((x) => x.key === key);
  if (!p) return non('Cette proposition n’existe pas, ou ne se propose plus à cette date.');
  const amount = choice.amount ?? p.amount;
  if (!Number.isSafeInteger(amount) || amount <= 0) return non('Indiquez un montant plus grand que zéro.');
  const voulue = choice.tirelire ?? (p.tirelire.existingId ? { existingId: p.tirelire.existingId } : { name: p.tirelire.name });
  const debut = budgetPeriodContaining(today, ledger.settings.periodStartDay).start;
  const ecriture: Ecriture = emptyEcriture();

  let tirelire: Tirelire;
  if ('existingId' in voulue) {
    const t = alive(ledger.tirelires).find((x) => x.id === voulue.existingId);
    if (!t) return non('Cette tirelire n’existe pas, ou a été supprimée.');
    tirelire = t;
  } else {
    const name = voulue.name.trim();
    if (!name) return non('Donnez un nom à la tirelire.');
    tirelire = newTirelire(newId(), name, debut, p.kind === 'dueDate' || reportParDefaut(ledger, today));
    ecriture.tirelires = [tirelire];
  }
  const nouvelle = !!ecriture.tirelires;

  if (p.kind === 'recurring') {
    const need: Need = { id: newId(), tirelireId: tirelire.id, kind: 'recurring', amount, periodicity: { interval: 1, unit: 'month', anchorDate: debut }, priority: DEFAULT_PRIORITY.recurring, activeFrom: debut };
    ecriture.needs = [need];
    const ids = new Set(p.categories.map((c) => c.categoryId));
    ecriture.categories = alive(ledger.categories).filter((c) => ids.has(c.id) && c.tirelireId !== tirelire.id).map((c) => ({ ...c, tirelireId: tirelire.id }));
    return { ok: true, proposal: p, tirelire, need, newTirelire: nouvelle, newNeed: true, ecriture };
  }

  const flux = alive(ledger.plannedFlows).find((f) => f.id === p.flowId)!;
  const porte = p.existingNeed && tirelire.id === p.tirelire.existingId ? alive(ledger.needs).find((n) => n.id === p.existingNeed!.needId) : undefined;
  if (porte && amount !== p.amount) return non(`La tirelire « ${tirelire.name} » porte déjà l’échéance « ${needName(porte, tirelire)} » : aucun besoin ne s’ajoute, et son montant se modifie sur l’écran Tirelires.`);
  const need = porte ?? besoinDuFlux(flux, newId(), tirelire.id, amount, debut);
  if (!porte) ecriture.needs = [need];
  ecriture.plannedFlows = [{ ...flux, kind: 'dueDate', action: actionSurLaTirelire(flux.action, tirelire.id) }];
  return { ok: true, proposal: p, tirelire, need, newTirelire: nouvelle, newNeed: !porte, ecriture };
}

/** Le report que le formulaire d'ajout donne par défaut à un budget courant (`TirelireSection`), jamais son raccourci. */
function reportParDefaut(ledger: Ledger, asOf: ISODate): boolean {
  const lecture = () => {
    throw new Error('lecture seule');
  };
  return new TirelireSection({ ledger, asOf, upsert: lecture, remove: lecture, newId: lecture, periodStart: lecture, mainAccountId: lecture }).gardeBudget();
}
