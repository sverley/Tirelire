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
  flowTirelire,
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
  shownLabel,
} from './model.js';
import { indexLedger, needCruise, type LedgerIndex } from './balances.js';
import { addDays, diffDays, longDate } from './dates.js';
import { budgetPeriodContaining, nextOccurrence, occurrencesBetween, type Period } from './periods.js';
import { isOnce } from './depense-unique.js';
import { occurrenceProposals } from './matching.js';
import { linkFrom, touchedFlowsText, type TouchedFlows } from './lien-categorie.js';
import { occurrenceEffectReader } from './passe-flux.js';
import { closeFlow, newFlowVersionId, validOccurrences, withCarriedInto } from './version-flux.js';
import { calibrate, completePeriods, historyStart, lastPeriods, reviewedLines, unclassifiedOperations, type ToClassify } from './review.js';
import { flowMatchers, readDetectedSeries, recognizedByFlow, seriesKey, type SeriesReading } from './series-reperees.js';
import { dueDateProvision } from './ecran-flux.js';
import { withoutBuffer } from './matelas.js';
import { TirelireSection, newTirelire } from './ecran-tirelires.js';
import { emptyEcriture, type Ecriture } from './ecran-operations.js';
import type { CountedLine } from './suboperations.js';
import { enLecture } from './lecture-gardee.js';

/** Les périodes lues : celles du Bilan quand on y choisit 12 périodes (point 4). */
const HORIZON = 12;
/** Ce qui reste à classer se lit sur les six dernières périodes terminées et complètes (point 11). */
const PERIODES_A_CLASSER = 6;
/** Écart, en jours, entre la prochaine échéance d'un besoin et une occurrence du flux dont il est le besoin (point 6). */
const ECART_DU_BESOIN = 15;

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
  /** Les flux prévus de ces catégories qui se paieront dans la tirelire, la proposition gardée telle quelle ; absent s'il n'y en a aucun. */
  start?: BudgetStart;
}

/** Les flux prévus qu'un budget gardé fait payer par sa tirelire, et depuis quand (#684, points 10 et 11). */
export interface BudgetStart extends TouchedFlows {
  /** Le premier jour de la période en cours, celui où le besoin commence à doter (D50). */
  from: ISODate;
  /** Au moins un de ces flux compte dans une période close, où il reste ce qu'il était. */
  pastKept: boolean;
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
  /** Le besoin de ce flux, que sa tirelire porte déjà (même rythme, même date à quinze jours près) : aucun ne s'ajoute, le flux devient son échéance. */
  existingNeed?: { needId: Id; name: string };
  /** Quand le flux en devient l'échéance, la proposition gardée telle quelle. */
  start: DueDateStart;
}

/** Quand un flux gardé devient l'échéance de sa tirelire (#682, D53). */
export interface DueDateStart {
  /** Le premier jour de la période en cours, celui où le besoin commence à doter (D50). */
  from: ISODate;
  /** Avant ce jour, le flux reste ce qu'il était : il se clôt la veille, et un autre s'ouvre. */
  pastKept: boolean;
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
  return { operationId: op.id, date: op.date, label: shownLabel(op), amount, operationAmount: op.amount };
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

/**
 * Le besoin propre à chaque flux (point 6), par l'identifiant du flux : un besoin à échéance en vigueur de
 * sa tirelire, de même rythme, dont la prochaine échéance tombe à quinze jours au plus d'une de ses
 * occurrences. Un besoin n'est celui que d'un flux, et un flux n'en a qu'un : les flux de `rangs` sont
 * servis rang par rang, chaque fois la date la plus proche, puis le montant, puis les identifiants.
 */
function besoinsPropres(besoins: Need[], rangs: PlannedFlow[][], today: ISODate): Map<Id, Need> {
  const propres = new Map<Id, Need>();
  const pris = new Set<Id>();
  for (const flux of rangs) {
    const paires = flux.flatMap((f) =>
      besoins.flatMap((n) => {
        if (n.tirelireId !== flowTirelire(f) || !n.periodicity || monthsOf(n.periodicity) !== monthsOf(f.periodicity)) return [];
        const due = nextOccurrence(n.periodicity, today);
        const ecarts = occurrencesBetween(f.periodicity, addDays(due, -ECART_DU_BESOIN), addDays(due, ECART_DU_BESOIN)).map((o) => Math.abs(diffDays(o, due)));
        return ecarts.length ? [{ f, n, jours: Math.min(...ecarts), montant: Math.abs(-f.amount - (n.amount ?? 0)) }] : [];
      }),
    );
    paires.sort((a, b) => a.jours - b.jours || a.montant - b.montant || (a.f.id + a.n.id < b.f.id + b.n.id ? -1 : 1));
    for (const { f, n } of paires) {
      if (propres.has(f.id) || pris.has(n.id)) continue;
      propres.set(f.id, n);
      pris.add(n.id);
    }
  }
  return propres;
}

/** Les échéances proposées (point 6) : les charges fixes et les échéances que rien ne provisionne, à un rythme d'au moins deux mois — un rythme mensuel qui saute des mois reste mensuel (#513), et un flux unique ne se répète pas (#592). */
function echeances(ledger: Ledger, today: ISODate, realises: Map<Id, Id>): DueDateProposal[] {
  const debutDe = dueDateStartReader(ledger, today);
  const tirelires = new Map(alive(ledger.tirelires).map((t) => [t.id, t]));
  const reprises = new Map<Id, ProposalOperation[]>();
  for (const o of countedOperations(ledger.operations)) {
    const flowId = realises.get(o.id);
    if (flowId) reprises.set(flowId, [...(reprises.get(flowId) ?? []), operationLue(o)]);
  }
  const enVigueur = alive(ledger.plannedFlows).filter((f) => f.amount < 0 && activeAt(f, today));
  const dejaEcheances = enVigueur.filter((f) => f.kind === 'dueDate');
  const lisibles = enVigueur.filter((f) => {
    const { unit } = f.periodicity;
    return (f.kind === 'fixedCharge' || f.kind === 'dueDate') && (unit === 'month' || unit === 'year') && !f.periodicity.months && !isOnce(f) && monthsOf(f.periodicity) >= 2 && flowTirelireIds(f).length <= 1;
  });
  const besoins = alive(ledger.needs).filter((n) => n.kind === 'dueDate' && activeAt(n, today));
  const propres = besoinsPropres(besoins, [dejaEcheances, lisibles.filter((f) => f.kind === 'fixedCharge')], today);
  const pris = new Set([...propres.values()].map((n) => n.id));
  const croisiere = (f: PlannedFlow) => needCruise(besoinDuFlux(f, '', '', -f.amount, today));
  // Une échéance que l'écran Flux dit provisionnée ne l'est que par le besoin d'un autre flux : ceux de sa
  // tirelire sont tous à d'autres, et ne suffisent pas à ses échéances réunies.
  const masquee = (f: PlannedFlow) => {
    const id = flowTirelire(f);
    const portes = besoins.filter((n) => n.tirelireId === id);
    if (propres.has(f.id) || !portes.length || portes.some((n) => !pris.has(n.id))) return false;
    return portes.reduce((s, n) => s + needCruise(n), 0) < dejaEcheances.filter((x) => flowTirelire(x) === id).reduce((s, x) => s + croisiere(x), 0);
  };
  const out: DueDateProposal[] = [];
  for (const f of lisibles) {
    if (dueDateProvision(ledger, f, today)?.status === 'provided' && !masquee(f)) continue;
    const nommee = flowTirelire(f);
    const tirelire = nommee ? tirelires.get(nommee) : undefined;
    const porte = tirelire && propres.get(f.id);
    const amount = -f.amount;
    out.push({
      key: `echeance:${f.id}`,
      kind: 'dueDate',
      tirelire: tirelire ? { existingId: tirelire.id, name: tirelire.name } : { name: f.name },
      amount,
      cruise: porte ? needCruise(porte) : croisiere(f),
      flowId: f.id,
      flowName: f.name,
      accountId: f.accountId,
      periodicity: f.periodicity,
      nextDueDate: nextOccurrence(f.periodicity, today),
      start: debutDe(f, tirelire?.id),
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
  const avecDebut = b.proposals.map((p) => {
    const start = budgetStart(ledger, today, p);
    return start ? { ...p, start } : p;
  });
  const proposals = [...avecDebut, ...echeances(ledger, today, realises)].sort(
    (x, y) => y.cruise - x.cruise || x.tirelire.name.localeCompare(y.tirelire.name, 'fr') || (x.key < y.key ? -1 : 1),
  );
  return { ...b, proposals, idx, periods, complete, portee };
}

/**
 * Les tirelires et les besoins que les dépenses observées demandent, lus à `today` (#459), et ce qui
 * empêche d'en proposer davantage. `series` : la lecture de « Séries repérées », si l'écran l'a déjà.
 */
export function readTirelireProposals(ledger: Ledger, today: ISODate, series: SeriesReading = readDetectedSeries(ledger, today)): TirelireProposalsReading {
  return enLecture(ledger, () => lireLesPropositions(ledger, today, series));
}

function lireLesPropositions(ledger: Ledger, today: ISODate, series: SeriesReading): TirelireProposalsReading {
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
    seriesToKeep: series.series.filter(({ flow: { kind, periodicity: p } }) => kind === 'fixedCharge' && (p.unit === 'month' || p.unit === 'year') && !p.months && monthsOf(p) >= 2).map(seriesKey),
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
  /** Le besoin enregistré, ou celui du flux, que la tirelire portait déjà. */
  need: Need;
  /** La tirelire et le besoin sont nouveaux. */
  newTirelire: boolean;
  newNeed: boolean;
  /** Le flux devenu l'échéance de la tirelire, depuis quand, et, s'il reste avant ce qu'il était, le flux clos. */
  dueDateFlow?: DueDateStart & { flowId: Id; closedId?: Id };
  /** Pour un budget, les flux prévus de ses catégories qui se paient dans la tirelire, depuis quand, et leurs deux versions pour ceux qui se coupent (#684). */
  budgetStart?: BudgetStart;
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

/** Le flux devenu l'échéance de cette tirelire (D53) : tout le reste est inchangé. */
const devenuEcheance = (f: PlannedFlow, tirelireId: Id): PlannedFlow => ({ ...withoutBuffer(f), kind: 'dueDate', action: actionSurLaTirelire(f.action, tirelireId) });

/**
 * Quand un flux devient l'échéance d'une tirelire, et s'il en reste une version d'avant (#682, points 8 à 10) : le
 * modifier sur place changerait, pour au moins une occurrence d'une période close, ce qui compte directement au budget
 * ou ce que paie une tirelire (D96). Une nouvelle tirelire, sans identifiant ici, ne paie rien du passé : elle s'ouvre
 * à la période en cours.
 */
function dueDateStartReader(ledger: Ledger, today: ISODate): (f: PlannedFlow, tirelireId?: Id) => DueDateStart {
  const from = budgetPeriodContaining(today, ledger.settings.periodStartDay).start;
  const compte = occurrenceEffectReader(ledger);
  return (f, tirelireId = '') => {
    const apres = devenuEcheance(f, tirelireId);
    return { from, pastKept: validOccurrences(f, f.periodicity.anchorDate, addDays(from, -1)).some((d) => compte(f, d) !== compte(apres, d)) };
  };
}

/** Quand le flux de cette proposition deviendrait l'échéance de la tirelire choisie — celle de la proposition, sans choix. */
export function dueDateStart(ledger: Ledger, today: ISODate, p: DueDateProposal, choice?: ProposalChoice['tirelire']): DueDateStart {
  const f = alive(ledger.plannedFlows).find((x) => x.id === p.flowId);
  return choice && f ? dueDateStartReader(ledger, today)(f, 'existingId' in choice ? choice.existingId : undefined) : p.start;
}

/** Ce qu'une proposition en dit avant qu'on la garde, et le message qui confirme (#682, point 12). */
export const dueDateStartText = (flowName: string, { from, pastKept }: DueDateStart, kept = false): string =>
  `Le flux « ${flowName} » ${kept ? 'est' : 'deviendra'} l’échéance de cette tirelire à partir du ${longDate(from)}${pastKept ? ' ; avant, il reste ce qu’il était' : ''}.`;

/** Les catégories de ce budget, reliées à la tirelire choisie. */
const reliees = (ledger: Ledger, p: BudgetProposal, tirelireId: Id): Category[] => {
  const ids = new Set(p.categories.map((c) => c.categoryId));
  return alive(ledger.categories).filter((c) => ids.has(c.id) && c.tirelireId !== tirelireId).map((c) => ({ ...c, tirelireId }));
};

/** Ce que le lien d'un budget gardé dans cette tirelire fait des flux prévus de ses catégories, à partir de la période en cours (#684, point 10). */
function lienDuBudget(ledger: Ledger, today: ISODate, categories: Category[], nouvelle?: Tirelire): { start?: BudgetStart; plannedFlows: PlannedFlow[] } {
  const from = budgetPeriodContaining(today, ledger.settings.periodStartDay).start;
  const { touched, plannedFlows } = linkFrom(ledger, today, categories, from, nouvelle);
  const passe = (id: Id) => {
    const f = ledger.plannedFlows.find((x) => x.id === id)!;
    return validOccurrences(f, f.periodicity.anchorDate, addDays(from, -1)).length > 0;
  };
  return { plannedFlows, ...(touched.flows.length ? { start: { ...touched, from, pastKept: touched.flows.some((f) => passe(f.flowId)) } } : {}) };
}

/** Les flux prévus qui se paieraient dans la tirelire choisie — celle de la proposition, sans choix — ; rien s'il n'y en a aucun. */
export function budgetStart(ledger: Ledger, today: ISODate, p: BudgetProposal, choice?: ProposalChoice['tirelire']): BudgetStart | undefined {
  const voulue = choice ?? (p.tirelire.existingId ? { existingId: p.tirelire.existingId } : { name: p.tirelire.name });
  if ('existingId' in voulue) return lienDuBudget(ledger, today, reliees(ledger, p, voulue.existingId)).start;
  const nouvelle = newTirelire('nouvelle-tirelire', voulue.name.trim(), budgetPeriodContaining(today, ledger.settings.periodStartDay).start, false);
  return lienDuBudget(ledger, today, reliees(ledger, p, nouvelle.id), nouvelle).start;
}

/** Ce qu'une proposition de budget en dit avant qu'on la garde, et le message qui confirme (#684, point 11). */
export const budgetStartText = (start: BudgetStart): string => touchedFlowsText(start, { date: start.from, pastKept: start.pastKept });

/**
 * « Garder » une proposition (points 9 et 12), telle qu'elle se lit à `today` ou avec un autre montant et
 * une autre tirelire : la tirelire, si elle est nouvelle, comme le formulaire d'ajout l'écrit ; le besoin,
 * en vigueur à partir de la période en cours (D50) ; pour un budget, la tirelire par défaut de chaque
 * catégorie (D32) ; pour une échéance, le flux, qui en devient l'échéance (D53) à partir de cette période : s'il en
 * changeait le passé, il se clôt la veille et un autre lui succède (#682) ; le lien d'un budget vaut de même pour les flux
 * prévus de ses catégories à partir de cette période (#684). Aucune opération n'est
 * réécrite (D24). Refusé, en le disant, pour une proposition qui ne se propose plus, un montant qui n'est
 * pas positif, une tirelire inconnue ou un nom vide.
 */
export function keepTirelireProposal(ledger: Ledger, today: ISODate, key: string, choice: ProposalChoice, newId: () => Id): KeptProposal | { ok: false; message: string } {
  const non = (message: string) => ({ ok: false as const, message });
  const p = lire(ledger, today).proposals.find((x) => x.key === key);
  if (!p) return non('Cette proposition n’existe pas, ou ne se propose plus à cette date.');
  const r = writeProposal(ledger, today, p, choice, newId);
  // Ce qu'une opération a déjà repris de la période en cours le reste sous la nouvelle version du flux (D24, #676).
  return r.ok && (r.proposal.kind === 'recurring' || r.dueDateFlow?.closedId) ? { ...r, ecriture: withCarriedInto(ledger, r.ecriture) } : r;
}

/** Ce que garder cette proposition, lue dans ce grand livre à `today`, écrit, hors les opérations qui passent à la nouvelle version d'un flux. */
function writeProposal(ledger: Ledger, today: ISODate, p: TirelireProposal, choice: ProposalChoice, newId: () => Id): KeptProposal | { ok: false; message: string } {
  const non = (message: string) => ({ ok: false as const, message });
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
    ecriture.categories = reliees(ledger, p, tirelire.id);
    const { start, plannedFlows } = lienDuBudget(ledger, today, ecriture.categories, nouvelle ? tirelire : undefined);
    if (plannedFlows.length) ecriture.plannedFlows = plannedFlows;
    return { ok: true, proposal: p, tirelire, need, newTirelire: nouvelle, newNeed: true, ...(start ? { budgetStart: start } : {}), ecriture };
  }

  const flux = alive(ledger.plannedFlows).find((f) => f.id === p.flowId)!;
  const porte = p.existingNeed && tirelire.id === p.tirelire.existingId ? alive(ledger.needs).find((n) => n.id === p.existingNeed!.needId) : undefined;
  if (porte && amount !== p.amount) return non(`La tirelire « ${tirelire.name} » porte déjà l’objectif de ce flux, « ${needName(porte, tirelire)} » : aucun objectif ne s’ajoute, et son montant se modifie sur l’écran Tirelires.`);
  const need = porte ?? besoinDuFlux(flux, newId(), tirelire.id, amount, debut);
  if (!porte) ecriture.needs = [need];
  const start = dueDateStart(ledger, today, p, choice.tirelire);
  const echeance = devenuEcheance(flux, tirelire.id);
  if (start.pastKept) {
    const suite: PlannedFlow = { ...echeance, id: newFlowVersionId(ledger, flux.id, debut), activeFrom: debut };
    ecriture.plannedFlows = [closeFlow(flux, addDays(debut, -1)), suite];
    return { ok: true, proposal: p, tirelire, need, newTirelire: nouvelle, newNeed: !porte, dueDateFlow: { ...start, flowId: suite.id, closedId: flux.id }, ecriture };
  }
  ecriture.plannedFlows = [echeance];
  return { ok: true, proposal: p, tirelire, need, newTirelire: nouvelle, newNeed: !porte, dueDateFlow: { ...start, flowId: flux.id }, ecriture };
}

/** Un grand livre où des propositions sont gardées telles qu'elles se lisent, sans rien enregistrer (#460). */
export interface ProposalsKept {
  ledger: Ledger;
  /** Le besoin de chaque proposition, par sa clé ; `added` : elle l'ajoute, au lieu qu'une tirelire le porte déjà. */
  needs: Map<string, { needId: Id; added: boolean }>;
}

/**
 * Le grand livre tel qu'il serait, ces propositions gardées : chacune écrit ce que « Garder » écrirait depuis
 * `ledger`, où elles ont été lues à `today`, sans que l'une change ce que l'autre écrit (#460). Rien n'est
 * enregistré (I10), et `ledger` ne change pas : les lignes nouvelles portent un identifiant qui ne vaut qu'ici.
 */
export function withProposalsKept(ledger: Ledger, today: ISODate, proposals: readonly TirelireProposal[]): ProposalsKept {
  const needs: ProposalsKept['needs'] = new Map();
  const tables = { tirelires: [] as Tirelire[], needs: [] as Need[], categories: [] as Category[], plannedFlows: [] as PlannedFlow[] };
  let n = 0;
  // Les échéances en dernier : la tirelire que nomme l'action d'un flux l'emporte sur celle de sa catégorie (D32).
  for (const p of [...proposals].sort((a, b) => Number(a.kind === 'dueDate') - Number(b.kind === 'dueDate'))) {
    const r = writeProposal(ledger, today, p, {}, () => `proposee:${++n}`);
    if (!r.ok) continue;
    needs.set(p.key, { needId: r.need.id, added: r.newNeed });
    tables.tirelires.push(...(r.ecriture.tirelires ?? []));
    tables.needs.push(...(r.ecriture.needs ?? []));
    tables.categories.push(...(r.ecriture.categories ?? []));
    tables.plannedFlows.push(...(r.ecriture.plannedFlows ?? []));
  }
  const { operations } = withCarriedInto(ledger, { ...emptyEcriture(), ...tables });
  const poser = <T extends { id: Id }>(lignes: T[], ecrites: T[]): T[] => (ecrites.length ? [...new Map([...lignes, ...ecrites].map((x) => [x.id, x])).values()] : lignes);
  return {
    ledger: {
      ...ledger,
      tirelires: poser(ledger.tirelires, tables.tirelires),
      needs: poser(ledger.needs, tables.needs),
      categories: poser(ledger.categories, tables.categories),
      plannedFlows: poser(ledger.plannedFlows, tables.plannedFlows),
      // Une liste à elle : ce que le cœur retient de sa lecture des opérations d'un grand livre reste celle du vrai.
      operations: [...poser(ledger.operations, operations)],
    },
    needs,
  };
}

/** Le report que le formulaire d'ajout donne par défaut à un budget courant (`TirelireSection`), jamais son raccourci. */
function reportParDefaut(ledger: Ledger, asOf: ISODate): boolean {
  const lecture = () => {
    throw new Error('lecture seule');
  };
  return new TirelireSection({ ledger, asOf, upsert: lecture, remove: lecture, newId: lecture, periodStart: lecture, mainAccountId: lecture }).gardeBudget();
}
