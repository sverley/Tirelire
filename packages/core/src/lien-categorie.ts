/**
 * Le lien d'une catégorie et de sa tirelire par défaut, lu sur les flux prévus (#684, D32, D51) : un flux qui ne nomme
 * pas de tirelire suit celle de sa catégorie, à toutes ses dates. Changer ce lien — relier, délier, changer de tirelire,
 * supprimer la catégorie — changerait donc aussi le passé. Ici, d'un seul calcul pour l'écran, l'assistant et la ligne de
 * commande (D89) : quels flux un geste touche, ce qu'il en dit, la question qu'il pose, et ce qu'écrit chaque réponse.
 *
 * Un flux qui ne doit plus suivre sa catégorie porte une part variable unique, de cette catégorie, avec la tirelire où
 * il se payait ou sans tirelire : `actionAllocation` rend une division en parts telle quelle.
 */
import { addDays, longDate, maxDate } from './dates.js';
import { currentPeriodStart, nextPeriodStart, type PastAnswer } from './ecran-tirelires.js';
import { alive, flowTirelireIds, type Category, type Cents, type FlowAction, type Id, type ISODate, type Ledger, type PlannedFlow, type Tirelire } from './model.js';
import { formatCents } from './money.js';
import { nextOccurrence } from './periods.js';
import { reservePartsReader } from './plan.js';
import { closeFlow, inValidity, newFlowVersionId, validOccurrences } from './version-flux.js';

/** Un geste sur le lien de catégories : leurs lignes telles qu'elles s'écriraient, ou celle qu'il supprime. */
export interface CategoryLinkGesture {
  changed?: readonly Category[];
  removed?: Id;
}

/**
 * Un flux prévu qu'un geste touche (#684) : `count` et `total`, ses occurrences touchées tombées dans une période close
 * et leur montant prévu, sans signe ; une fois écrit, s'il se coupe, le flux clos et celui qui s'ouvre.
 */
export interface TouchedFlow {
  flowId: Id;
  name: string;
  income?: true;
  /** Le jour où il finit : ce qui distingue deux versions du même nom. */
  activeTo?: ISODate;
  count: number;
  total: Cents;
  closedFlowId?: Id;
  openedFlowId?: Id;
}

/** Les flux qu'un geste touche, et la tirelire où ils se paieront ; sans elle, directement sur le compte. */
export interface TouchedFlows {
  destination?: { tirelireId: Id; name: string };
  flows: TouchedFlow[];
}

/** La question que pose un geste sur le lien d'une catégorie : les flux qui comptent déjà dans des périodes passées, et le premier jour de la période suivante. */
export interface CategoryLinkQuestion {
  from: ISODate;
  flows: TouchedFlow[];
  /** Le geste supprime la catégorie. */
  removal?: true;
}

/** Ce qui compte directement au budget d'une occurrence, et ce qu'elle apporte ou prend à chaque tirelire (D96), sous une forme qui se compare. */
export function occurrenceEffectReader(ledger: Ledger): (f: PlannedFlow, date: ISODate) => string {
  const parts = reservePartsReader(ledger);
  return (f, date) => {
    const reserve = parts(f, date);
    const direct = f.kind === 'dueDate' ? 0 : f.amount - reserve.reduce((s, p) => s + p.amount, 0);
    const paye = new Map<Id, Cents>();
    for (const p of reserve) paye.set(p.tirelireId, (paye.get(p.tirelireId) ?? 0) + p.amount);
    return JSON.stringify([direct, [...paye].filter(([, m]) => m !== 0).sort()]);
  };
}

/**
 * Le flux garde d'avant un geste où il se payait, sans suivre la tirelire par défaut d'une catégorie : une seule part
 * variable, de sa catégorie. La catégorie supprimée, sa version close n'en porte plus : une charge fixe nomme sa
 * tirelire, un revenu garde sa part, car nommer la sienne est ce que fait un revenu réparti (#587).
 */
function keepsPast(f: PlannedFlow): boolean {
  const { categoryId, tirelireId, allocation } = f.action ?? {};
  if (f.kind === 'transfer') return false;
  if (!allocation) return f.kind === 'fixedCharge' && !!f.activeTo && !!tirelireId && !categoryId;
  const [part, ...autres] = allocation;
  return !!part && !autres.length && !tirelireId && part.share.kind === 'variable' && part.categoryId === categoryId && (!!categoryId || (f.kind === 'income' && !!f.activeTo));
}

/** L'action de ce flux sans la tirelire qu'il a gardée d'avant un geste ; telle quelle s'il n'en a pas gardé. */
export function withoutKeptTirelire(f: PlannedFlow): FlowAction {
  if (!keepsPast(f)) return { ...f.action };
  const { allocation: _part, tirelireId: _gardee, ...reste } = f.action!;
  return reste;
}

/** L'action de ce flux avec cette catégorie, ou sans : une autre que la sienne se suit, comme pour tout flux (#684, point 6). */
export function withActionCategory(f: PlannedFlow, categoryId: Id | ''): FlowAction {
  const { categoryId: _avant, ...reste } = (f.action?.categoryId ?? '') === categoryId ? { ...f.action } : withoutKeptTirelire(f);
  return { ...reste, ...(categoryId ? { categoryId } : {}) };
}

/** Les flux qui ont gardé d'avant un geste cette tirelire, que l'on retire : leur part devient directe (D96). */
export const keptInTirelire = (ledger: Ledger, tirelireId: Id): PlannedFlow[] => alive(ledger.plannedFlows).filter((f) => keepsPast(f) && flowTirelireIds(f).includes(tirelireId));

const withAction = (f: PlannedFlow, action: FlowAction): PlannedFlow => {
  const { action: _avant, ...sans } = f;
  return Object.keys(action).length ? { ...sans, action } : sans;
};

/** Le flux sans sa catégorie, que l'on supprime ; la tirelire qu'il a gardée d'avant un geste reste la sienne. */
export function flowWithoutCategory(f: PlannedFlow): PlannedFlow {
  const { categoryId: _retiree, ...reste } = withoutKeptTirelire(f);
  const tirelireId = keepsPast(f) ? flowTirelireIds(f)[0] : undefined;
  if (!tirelireId) return withAction(f, reste);
  return withAction(f, { ...reste, ...(f.kind === 'income' ? { allocation: [{ tirelireId, share: { kind: 'variable' } }] } : { tirelireId }) });
}

/** Le flux tel qu'il se payait avant le geste, et qui n'en suit plus aucun autre. */
function keptAsBefore(f: PlannedFlow, tirelire: Tirelire | undefined): PlannedFlow {
  const categoryId = f.action!.categoryId!;
  return withAction(f, { ...f.action, allocation: [{ categoryId, ...(tirelire ? { tirelireId: tirelire.id } : {}), share: { kind: 'variable' } }] });
}

/** Un geste lu sur un grand livre, à une date : ce qu'il touche, et ce qu'il écrirait des flux. */
class LinkReading {
  readonly #avant: Ledger;
  readonly #apres: Ledger;
  readonly #geste: CategoryLinkGesture;
  readonly #periode: ISODate;
  readonly #tirelires: Map<Id, Tirelire>;
  readonly #categories: { avant: Map<Id, Category>; apres: Map<Id, Category> };
  readonly #effet: { avant: ReturnType<typeof occurrenceEffectReader>; apres: ReturnType<typeof occurrenceEffectReader> };
  /** Les flux qui suivent une de ces catégories : ni division en parts, ni tirelire nommée. Un virement reste hors de la question (D60). */
  readonly #suiveurs: PlannedFlow[];

  /** `nouvelle` : la tirelire que le même geste crée. */
  constructor(ledger: Ledger, asOf: ISODate, geste: CategoryLinkGesture, nouvelle?: Tirelire) {
    const changees = new Map((geste.changed ?? []).map((c) => [c.id, c]));
    const ids = new Set([...changees.keys(), ...(geste.removed ? [geste.removed] : [])]);
    this.#avant = ledger;
    this.#geste = geste;
    this.#periode = currentPeriodStart(ledger, asOf);
    this.#apres = {
      ...ledger,
      categories: ledger.categories.filter((c) => c.id !== geste.removed).map((c) => changees.get(c.id) ?? c),
      tirelires: nouvelle ? [...ledger.tirelires, nouvelle] : ledger.tirelires,
    };
    this.#tirelires = new Map(alive(this.#apres.tirelires).map((t) => [t.id, t]));
    const parId = (l: Ledger) => new Map(alive(l.categories).map((c) => [c.id, c]));
    this.#categories = { avant: parId(ledger), apres: parId(this.#apres) };
    this.#suiveurs = alive(ledger.plannedFlows).filter((f) => f.kind !== 'transfer' && f.action?.categoryId && ids.has(f.action.categoryId) && !f.action.tirelireId && !f.action.allocation);
    this.#effet = { avant: occurrenceEffectReader(ledger), apres: occurrenceEffectReader(this.#apres) };
  }

  #tirelireDe(f: PlannedFlow, quand: 'avant' | 'apres'): Tirelire | undefined {
    const id = this.#categories[quand].get(f.action!.categoryId!)?.tirelireId;
    return id ? this.#tirelires.get(id) : undefined;
  }
  #suite(f: PlannedFlow): PlannedFlow {
    return this.#geste.removed ? flowWithoutCategory(f) : f;
  }
  #change(f: PlannedFlow, date: ISODate): boolean {
    return this.#effet.avant(f, date) !== this.#effet.apres(this.#suite(f), date);
  }
  /** Le geste change-t-il une occurrence à partir de ce jour ? Une part ne dépend de la date que par l'ouverture d'une tirelire (D96). */
  #toucheDes(f: PlannedFlow, debut: ISODate): boolean {
    const depuis = maxDate(debut, f.activeFrom ?? f.periodicity.anchorDate);
    const ouvertures = (['avant', 'apres'] as const).flatMap((q) => this.#tirelireDe(f, q)?.openingDate ?? []);
    return [depuis, ...ouvertures.map((d) => maxDate(d, depuis))].some((d) => {
      const date = nextOccurrence(f.periodicity, d);
      return inValidity(f, date) && this.#change(f, date);
    });
  }
  #avantLe(f: PlannedFlow, date: ISODate): ISODate[] {
    return date <= f.periodicity.anchorDate ? [] : validOccurrences(f, f.periodicity.anchorDate, addDays(date, -1)).filter((d) => this.#change(f, d));
  }
  #lu(f: PlannedFlow): TouchedFlow {
    const count = this.#avantLe(f, this.#periode).length;
    return { flowId: f.id, name: f.name, ...(f.kind === 'income' ? { income: true as const } : {}), ...(f.activeTo ? { activeTo: f.activeTo } : {}), count, total: count * Math.abs(f.amount) };
  }

  /** Les flux touchés ; à partir de `debut` seulement, s'il est donné. */
  touches(debut?: ISODate): TouchedFlows {
    const flux = this.#suiveurs.filter((f) => this.#toucheDes(f, debut ?? f.periodicity.anchorDate));
    const tirelire = flux[0] && !this.#geste.removed ? this.#tirelireDe(flux[0], 'apres') : undefined;
    return { ...(tirelire ? { destination: { tirelireId: tirelire.id, name: tirelire.name } } : {}), flows: flux.map((f) => this.#lu(f)) };
  }

  /**
   * Les flux à écrire pour que le geste ne vaille qu'à partir de `debut` (#684, point 5) : aucune occurrence d'avant ne
   * change. Un flux qu'il change avant se clôt la veille, tel qu'il se payait, et un autre s'ouvre ; un flux qui n'a
   * plus d'occurrence ensuite reste seul ; un flux qu'il ne change qu'à partir de ce jour le suit sans s'écrire.
   */
  coupes(debut: ISODate): { rows: PlannedFlow[]; cut: Map<Id, Id> } {
    const rows: PlannedFlow[] = [];
    const cut = new Map<Id, Id>();
    for (const f of this.#suiveurs) {
      if (!this.#avantLe(f, debut).length) continue;
      const garde = keptAsBefore(f, this.#tirelireDe(f, 'avant'));
      const ancienne = this.#geste.removed ? flowWithoutCategory(garde) : garde;
      if (!inValidity(f, nextOccurrence(f.periodicity, debut))) {
        rows.push(ancienne);
        continue;
      }
      const id = newFlowVersionId(this.#avant, f.id, debut);
      rows.push(closeFlow(ancienne, addDays(debut, -1)), { ...this.#suite(f), id, activeFrom: debut });
      cut.set(f.id, id);
    }
    return { rows, cut };
  }
}

/** Les flux touchés, chacun avec ses deux versions s'il s'est coupé. */
const avecCoupes = (t: TouchedFlows, cut: Map<Id, Id>): TouchedFlows => ({
  ...t,
  flows: t.flows.map((f) => (cut.has(f.flowId) ? { ...f, closedFlowId: f.flowId, openedFlowId: cut.get(f.flowId)! } : f)),
});

/** Ce qu'un geste fait des flux prévus : ceux qu'il touche, la question s'il lui faut une réponse, et les flux à écrire avec lui. */
export interface CategoryLinkEffect {
  touched: TouchedFlows;
  question?: CategoryLinkQuestion;
  /** Rien tant que la question n'a pas sa réponse. */
  plannedFlows: PlannedFlow[];
  /** La réponse ne s'offre pas : le geste ne pose pas la question. */
  unexpected?: true;
}

/**
 * Ce qu'un geste sur le lien de catégories fait des flux prévus (#684, points 2 à 8). `recorded` : le projet porte-t-il ce
 * flux ? Un flux que l'assistant n'a pas encore enregistré ne pose pas la question.
 */
export function categoryLinkEffect(ledger: Ledger, asOf: ISODate, gesture: CategoryLinkGesture, answer?: PastAnswer, recorded: (id: Id) => boolean = () => true): CategoryLinkEffect {
  const lecture = new LinkReading(ledger, asOf, gesture);
  const touched = lecture.touches();
  const passes = touched.flows.filter((f) => f.count && recorded(f.flowId));
  if (!passes.length) return { touched, plannedFlows: [], ...(answer ? { unexpected: true as const } : {}) };
  const from = nextPeriodStart(ledger, asOf);
  if (!answer) return { touched, question: { from, flows: passes, ...(gesture.removed ? { removal: true as const } : {}) }, plannedFlows: [] };
  if (answer === 'aussi-le-passe') return { touched, plannedFlows: [] };
  const { rows, cut } = lecture.coupes(from);
  return { touched: avecCoupes(touched, cut), plannedFlows: rows };
}

/** Les flux que relier ces catégories à partir de `from`, sans question, y paiera (#684, points 10 et 11), et ceux à écrire. */
export function linkFrom(ledger: Ledger, asOf: ISODate, categories: readonly Category[], from: ISODate, nouvelle?: Tirelire): { touched: TouchedFlows; plannedFlows: PlannedFlow[] } {
  const lecture = new LinkReading(ledger, asOf, { changed: categories }, nouvelle);
  const { rows, cut } = lecture.coupes(from);
  return { touched: avecCoupes(lecture.touches(from), cut), plannedFlows: rows };
}

// ── Ce qui se dit ─────────────────────────────────────────────────────────────────────────────

const noms = (flux: readonly TouchedFlow[]): string => {
  const n = [...new Set(flux.map((f) => `« ${f.name} »`))];
  return n.length > 1 ? `${n.slice(0, -1).join(', ')} et ${n.at(-1)}` : n[0]!;
};

/** Où iront les flux touchés, une phrase pour ceux qui paient, une pour les revenus ; rien si le geste n'en touche aucun. */
export function touchedFlowsText({ destination, flows }: TouchedFlows, from?: { date: ISODate; pastKept: boolean }): string {
  const ou = destination ? `dans la tirelire « ${destination.name} »` : 'directement sur le compte';
  const phrase = (flux: TouchedFlow[], un: string, plusieurs: string) => {
    if (!flux.length) return [];
    const seul = new Set(flux.map((f) => f.name)).size === 1;
    const suite = from ? ` à partir du ${longDate(from.date)}${from.pastKept ? ` ; avant, ${seul ? 'il reste ce qu’il était' : 'ils restent ce qu’ils étaient'}` : ''}` : '';
    return [`${seul ? 'Le flux prévu' : 'Les flux prévus'} ${noms(flux)} ${seul ? un : plusieurs} ${ou}${suite}.`];
  };
  return [...phrase(flows.filter((f) => !f.income), 'se paiera', 'se paieront'), ...phrase(flows.filter((f) => f.income), 'ira', 'iront')].join(' ');
}

/** Ce que la question dit à l'utilisateur : les flux, et ce que chacun en compte dans les périodes passées. */
export function categoryLinkQuestionText(q: CategoryLinkQuestion): string {
  const doubles = q.flows.filter((f, i) => q.flows.some((x, j) => i !== j && x.name === f.name));
  const lus = q.flows.map((f) => {
    const version = doubles.includes(f) && f.activeTo ? ` jusqu’au ${longDate(f.activeTo)}` : '';
    return `« ${f.name} »${version}, ${f.count} occurrence${f.count > 1 ? 's' : ''}, pour un montant prévu de ${formatCents(f.total)}`;
  });
  return [
    q.flows.length > 1 ? 'Des flux prévus comptent déjà dans des périodes passées, et ce geste y changerait la façon dont ils se paient :' : 'Un flux prévu compte déjà dans des périodes passées, et ce geste y changerait la façon dont il se paie :',
    `${lus.join(' ; ')}.`,
    q.removal ? 'Les opérations déjà classées avec cette catégorie gardent leur ventilation.' : '',
  ]
    .filter(Boolean)
    .join(' ');
}
