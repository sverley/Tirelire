/**
 * La section Revenus et charges fixes (#364, D94) et ce que l'écran Flux prévus calculait lui-même
 * (#544, D89, principe 13) : la ligne d'un revenu ou d'une charge fixe et sa correction sur place, son
 * retrait, les raccourcis de l'exemple avec toutes leurs versions (D46, D51), le formulaire d'ajout et
 * sa ligne d'aide (#214), ses champs avancés (D59), le garnissage d'un projet vierge ; et, pour
 * l'écran, les groupes et leur rangement, l'ordre permanent et ses dernières occurrences, ce qui
 * provisionne une échéance, les lignes qu'écrivent ses deux panneaux et leurs refus.
 */
import { budgetSuggestions, suggestedFlow, type FlowSuggestion } from './suggestions.js';
import { aideFlux, parNom, recopieFlux, versionMontree, type AideFlux, type FluxPropose } from './aides.js';
import { addDays, addMonths, dateInMonth, daysInMonth, longDate, maxDate, parseDate, todayISO } from './dates.js';
import { divideCents, formatCents } from './money.js';
import { ALL_MONTHS, budgetPeriodContaining, checkedMonths, monthlyRhythm, nextOccurrence, withCheckedMonths, withRhythm } from './periods.js';
import { isOnce, onceFlow } from './depense-unique.js';
import {
  carryOccurrences,
  openFlowVersion,
  placeReserve,
  placedAsOne,
  readSpread,
  reserveStoppedWith,
  type StoppedReserve,
  respreadIncome,
  spreadIncome,
  stopSpread,
  unspreadIncome,
  writeIncome,
  writtenIncome,
  type SpreadReading,
  type SpreadTarget,
} from './revenu-reparti.js';
import { SANS_QUESTION, SANS_SUITE, currentPeriodStart, needQuestionText, nextPeriodStart, type NeedQuestion, type PastAnswer, type RemovalAnswer } from './ecran-tirelires.js';
import { withActionCategory, withoutKeptTirelire } from './lien-categorie.js';
import { directPartReader } from './plan.js';
import { closeFlow, inValidity, newFlowVersionId, validOccurrences } from './version-flux.js';
import { isSeasonal, seasonMonths, seasonMonthsLabel, seasonReserve, seasonShareDates, seasonalIncome } from './saison.js';
import { flowOccurrences, tracksOperations, type FlowOccurrence } from './matching.js';
import {
  alive,
  flowTirelire,
  needForDueDateFlow,
  standingOrderTarget,
  type Account,
  type Cents,
  type FlowAction,
  type Id,
  type ISODate,
  type Ledger,
  type PeriodUnit,
  type PlannedFlow,
  type PlannedFlowKind,
  type Tirelire,
} from './model.js';
import { added, closedAccountRefusal, openAccounts, refused, type Added, type SectionTarget } from './ecran-configuration.js';

/** Où la section Revenus et charges fixes lit et écrit. */
export interface FlowsTarget extends SectionTarget, SpreadTarget {
  readonly asOf: ISODate;
  /** Le compte principal (D40, D58) : il reçoit ce qui n'a pas d'autre compte. */
  mainAccountId(): Id;
}

/** Les deux genres de la section. */
export type IncomeChargeKind = 'income' | 'fixedCharge';

/** Le refus d'un ajout sans nom, et le jour qu'un formulaire propose sans ligne d'aide, par genre. */
export const INCOME_CHARGE_RULES: Record<IncomeChargeKind, { sansNom: string; jourParDefaut: number }> = {
  income: { sansNom: 'Donnez un nom à cette rentrée d’argent.', jourParDefaut: 1 },
  fixedCharge: { sansNom: 'Donnez un nom à cette charge.', jourParDefaut: 5 },
};

/** Ce que l'ajout d'un revenu ou d'une charge fixe saisit ; un champ laissé à `undefined` prend la valeur de la ligne d'aide (#214). */
export interface IncomeChargeEntry {
  name: string;
  amount: Cents | undefined;
  interval?: number | undefined;
  unit?: PeriodUnit | undefined;
  /** Le jour du mois, pour un rythme « tous les 1 mois ». */
  day?: number | undefined;
  /** La première occurrence, pour tout autre rythme (#587, point 1) ; vide, elle est refusée. */
  date?: ISODate | '' | undefined;
  accountId?: Id | undefined;
  /** Répartir ce revenu sur l'année (#587) : refusé pour un revenu à qui cela ne se propose pas. */
  spread?: boolean | undefined;
  /** Un revenu saisonnier (#626) : son total de l'année, ses mois et le compte où son argent attend tiennent lieu de montant, de rythme et de date. */
  seasonal?: boolean | undefined;
  annualTotal?: Cents | undefined;
  months?: number[] | undefined;
  /** Vide ou absent : « Peu importe ». */
  waitAccountId?: Id | '' | undefined;
}
/** Les refus d'un revenu saisonnier (#626, points 1 et 9). */
const SEASON_TOTAL_REFUSAL = 'Indiquez le total de l’année, en positif.';
const SEASON_NO_MONTH = 'Cochez au moins un mois.';
const SEASON_ALL_MONTHS = 'Décochez au moins un mois : un revenu de toute l’année n’est pas saisonnier.';
const SEASON_KEPT = 'Un revenu saisonnier le reste : retirez-le, puis déclarez-le à nouveau.';
/** Le refus d'un total de l'année et de ses mois, ou rien. */
function seasonRefusal(total: Cents | undefined, months: readonly number[]): string {
  const n = ALL_MONTHS.filter((m) => months.includes(m)).length;
  if (total === undefined || !(Math.round(total / Math.max(1, n)) > 0)) return SEASON_TOTAL_REFUSAL;
  return n === 0 ? SEASON_NO_MONTH : n === ALL_MONTHS.length ? SEASON_ALL_MONTHS : '';
}
/** Ce que donne un total de l'année sur ces mois (#626, point 10) : le montant d'un mois, au centime, et le total qui en résulte. */
function seasonAmounts(total: Cents, months: readonly number[]): { month: Cents; annualTotal: Cents } {
  const month = Math.round(total / months.length);
  return { month, annualTotal: month * months.length };
}
/**
 * L'ancrage d'un revenu saisonnier : le dernier jour d'un mois de trente et un jours, avant le premier mois qui
 * compte à partir de la période de cette date. Chaque part tombe ainsi au dernier jour de son mois.
 */
function seasonAnchor(ledger: Ledger, months: readonly number[], date: ISODate): ISODate {
  let { y, m } = parseDate(`${budgetPeriodContaining(date, ledger.settings.periodStartDay).key}-01`);
  const pas = (n: 1 | -1) => {
    m += n;
    if (m > 12) [y, m] = [y + 1, 1];
    if (m < 1) [y, m] = [y - 1, 12];
  };
  while (!months.includes(m)) pas(1);
  do pas(-1);
  while (daysInMonth(y, m) < 31);
  return dateInMonth(y, m, 31);
}
/** Ce que la ligne d'un revenu saisonnier dit (#626, point 9). */
export interface SeasonRow {
  annualTotal: Cents;
  /** Ses mois, dans l'ordre de la saison, et en toutes lettres : « de mai à août ». */
  months: number[];
  monthsLabel: string;
}
/** Le refus d'un rythme non mensuel sans sa date (#587). */
const DATE_REFUSAL = 'Indiquez la prochaine date : ce rythme ne tombe pas le même jour chaque mois.';
/** Le refus d'une répartition qui ne se propose pas (#587). */
const SPREAD_REFUSAL = 'Seul un revenu qui saute des mois se répartit sur l’année : tous les 2 mois ou plus, tous les ans, ou certains mois seulement.';

/**
 * Les champs avancés d'un flux (D59) : catégorie, fenêtre, tolérances, motif, validité, montant
 * variable, verrouillage, et les mois cochés d'un flux mensuel (#550). Une valeur absente, ou vide, ne
 * pose rien ; mais aucun mois coché est refusé.
 */
export interface FlowAdvancedFields {
  categoryId: Id | '';
  dateWindowDays: number;
  toleranceAbs?: Cents | undefined;
  tolerancePct?: number | undefined;
  labelPattern: string;
  activeFrom: ISODate | '';
  activeTo: ISODate | '';
  variable: boolean;
  locks: boolean;
  /** Les mois cochés, lus d'un rythme « tous les 1 mois » seulement (`withCheckedMonths`) ; absents, la liste du flux reste. */
  months?: number[] | undefined;
}

/** Ce que l'ajout d'un genre pose de ses champs avancés tant qu'on n'y a pas touché : la valeur de la ligne d'aide, sauf les dates de validité, qui restent vides (#655). */
export interface FlowAdvancedEntry {
  categoryId?: Id | '' | undefined;
  dateWindowDays?: number | undefined;
  toleranceAbs?: Cents | undefined;
  tolerancePct?: number | undefined;
  labelPattern?: string | undefined;
  activeFrom?: ISODate | '' | undefined;
  activeTo?: ISODate | '' | undefined;
  variable?: boolean | undefined;
  locks?: boolean | undefined;
  months?: number[] | undefined;
}

// ── Corriger un flux qui a un passé (#676, D51) ───────────────────────────────────────────────

/** La correction d'une ligne de flux : ce qu'elle donne, d'un seul geste. Le montant se donne sans signe ; `anchorDate`, la date ou le jour posé dans son mois ; `spread`, la case « Le répartir sur l'année ». */
export interface FlowChange {
  amount?: Cents;
  interval?: number;
  unit?: PeriodUnit;
  anchorDate?: ISODate;
  accountId?: Id;
  spread?: boolean;
}
/** La question que pose la correction d'un flux qui a un passé : celle d'un besoin (#591). */
export type FlowQuestion = NeedQuestion;
/** Ce que rend l'écriture d'une correction : `openedId`, la version ouverte par « à partir de la période suivante », ou par une répartition qui reprend plus tard (#715). */
export type FlowWrite = { ok: true; openedId?: Id } | { ok: false; message: string; question?: FlowQuestion };
const nonEcrit = (message: string): FlowWrite => ({ ok: false, message });
const messageDe = (r: FlowWrite): string => (r.ok ? '' : r.message);

/** Ce que la question dit à l'utilisateur, avec les mots de celle d'un besoin (#676, point 2). */
export const flowQuestionText = (q: FlowQuestion): string => needQuestionText(q, 'Ce flux');

/** Le flux a un passé (#676) : au moins une occurrence de sa validité tombe dans une période close, reprise ou non. */
export function flowHasPast(ledger: Ledger, f: PlannedFlow, asOf: ISODate): boolean {
  const premiere = nextOccurrence(f.periodicity, f.activeFrom ?? f.periodicity.anchorDate);
  return premiere < currentPeriodStart(ledger, asOf) && inValidity(f, premiere);
}

/** Les occurrences des périodes closes qui comptent directement au budget (D96), une à une : date, part directe, compte et genre. */
function* directPast(ledger: Ledger, f: PlannedFlow, asOf: ISODate): Generator<string, undefined> {
  if (f.kind !== 'income' && f.kind !== 'fixedCharge') return undefined;
  const direct = directPartReader(ledger);
  const fin = currentPeriodStart(ledger, asOf);
  for (let d = nextOccurrence(f.periodicity, f.activeFrom ?? f.periodicity.anchorDate); d < fin && inValidity(f, d); d = nextOccurrence(f.periodicity, addDays(d, 1))) {
    const part = direct(f, d);
    if (part !== 0) yield [d, part, f.accountId, f.kind].join('|');
  }
  return undefined;
}
/** Les deux flux donnent-ils le même budget aux périodes closes ? La lecture s'arrête à la première différence. */
function samePast(ledger: Ledger, a: PlannedFlow, b: PlannedFlow, asOf: ISODate): boolean {
  const x = directPast(ledger, a, asOf);
  const y = directPast(ledger, b, asOf);
  for (;;) {
    const u = x.next().value;
    if (u !== y.next().value) return false;
    if (u === undefined) return true;
  }
}

/** Le flux, sa validité mise à part, sous une forme qui se compare : l'ordre des clés et une valeur absente n'y comptent pas. */
function withoutValidity({ activeFrom: _debut, activeTo: _fin, ...f }: PlannedFlow): string {
  const trie = (x: unknown): unknown =>
    Array.isArray(x) ? x.map(trie) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, trie(v)])) : x;
  return JSON.stringify(trie(f));
}

/**
 * La question que pose la correction d'un flux (#676, points 1, 7 et 8), ou rien si elle s'écrit sans question : un
 * flux sans passé, qui n'arrive qu'une fois (D50) ou saisonnier (#626), une correction de sa seule validité, ou qui
 * laisse le budget des périodes closes tel qu'il est. `proposed` est la ligne qui s'écrirait ; `base`, le flux tel
 * qu'il se lirait de même sans rien changer.
 */
export function flowQuestion(ledger: Ledger, asOf: ISODate, f: PlannedFlow, proposed: PlannedFlow, base: PlannedFlow = f): FlowQuestion | undefined {
  if (withoutValidity(base) === withoutValidity(proposed) || isOnce(f) || isSeasonal(ledger, f) || !flowHasPast(ledger, f, asOf) || samePast(ledger, f, proposed, asOf)) return undefined;
  const suivante = nextPeriodStart(ledger, asOf);
  if (f.activeTo && f.activeTo < suivante) return { stops: f.activeTo };
  const from = proposed.activeFrom ? maxDate(proposed.activeFrom, suivante) : suivante;
  return proposed.activeTo && proposed.activeTo < from ? { stops: proposed.activeTo } : { from };
}

// ── Supprimer un flux qui a un passé (#682, D51) ──────────────────────────────────────────────

/**
 * La question que pose la suppression d'un revenu ou d'une charge fixe : ce qu'elle retirerait des périodes closes —
 * `count` occurrences, et leur montant prévu, sans signe — ; `end`, le dernier jour de la période en cours quand
 * « Arrêter » s'offre ; sinon `stops`, le jour où le flux s'arrête ; `reserve`, ce que l'arrêt d'un revenu réparti fait
 * de la sienne (D48).
 */
export interface FlowRemovalQuestion {
  count: number;
  total: Cents;
  end?: ISODate;
  stops?: ISODate;
  reserve?: StoppedReserve;
}
export type FlowRemovalWrite = { ok: true } | { ok: false; message: string; question?: FlowRemovalQuestion };

/** Les occurrences du flux tombées dans une période close ; d'un revenu saisonnier, les parts de ses mois comptés (#626). */
function closedOccurrences(ledger: Ledger, f: PlannedFlow, asOf: ISODate): ISODate[] {
  const fin = addDays(currentPeriodStart(ledger, asOf), -1);
  const saison = seasonalIncome(ledger, f);
  return fin < f.periodicity.anchorDate ? [] : saison ? seasonShareDates(saison, f.periodicity.anchorDate, fin) : validOccurrences(f, f.periodicity.anchorDate, fin);
}

/** La question que pose la suppression d'un flux, ou rien : un flux sans passé, une échéance et un virement se suppriment sans elle. */
export function flowRemovalQuestion(ledger: Ledger, asOf: ISODate, f: PlannedFlow): FlowRemovalQuestion | undefined {
  if (f.kind !== 'income' && f.kind !== 'fixedCharge') return undefined;
  const count = closedOccurrences(ledger, f, asOf).length;
  if (!count) return undefined;
  const lu = { count, total: count * Math.abs(f.amount) };
  const suivante = nextPeriodStart(ledger, asOf);
  if (isOnce(f) || (f.activeTo && f.activeTo < suivante)) return { ...lu, stops: f.activeTo! };
  const reserve = reserveStoppedWith(ledger, f, asOf);
  return { ...lu, end: addDays(suivante, -1), ...(reserve ? { reserve } : {}) };
}

/** Ce que cette question dit à l'utilisateur. */
export function flowRemovalQuestionText(q: FlowRemovalQuestion): string {
  return [
    'Ce flux compte déjà dans des périodes passées.',
    q.stops ? `Il s’arrête le ${longDate(q.stops)}.` : '',
    q.reserve?.removed
      ? `L’arrêter retirera aussi sa réserve « ${q.reserve.name} », qui n’a pas encore servi${q.reserve.changesPeriod ? ' : le budget de la période en cours changera, compté comme si ce revenu n’avait pas été réparti' : ''}.`
      : '',
    q.reserve && !q.reserve.removed ? `L’arrêter arrêtera aussi le versement de sa réserve « ${q.reserve.name} », qui garde son solde.` : '',
    `Le supprimer, passé compris, en retirerait ${q.count} occurrence${q.count > 1 ? 's' : ''}, pour un montant prévu de ${formatCents(q.total)}.`,
  ]
    .filter(Boolean)
    .join(' ');
}

export class IncomeChargesSection {
  readonly #d: FlowsTarget;
  constructor(destination: FlowsTarget) {
    this.#d = destination;
  }

  get flows(): PlannedFlow[] {
    return alive(this.#d.ledger.plannedFlows);
  }
  get accounts(): Account[] {
    return alive(this.#d.ledger.accounts);
  }
  get tirelires(): Tirelire[] {
    return alive(this.#d.ledger.tirelires);
  }
  /** Les comptes des menus : un compte clos n'en fait plus partie (D56). */
  get comptesOuverts(): Account[] {
    return openAccounts(this.accounts, this.#d.asOf);
  }
  /** Les comptes qu'offre le menu d'une ligne : les ouverts, et celui qu'elle désigne déjà (D56). */
  readonly comptesDeLaLigne = (f: PlannedFlow) => openAccounts(this.accounts, this.#d.asOf, f.accountId);
  /** Les flux d'un genre, dans l'ordre de la destination. */
  readonly deGenre = (genre: IncomeChargeKind) => this.flows.filter((f) => f.kind === genre);

  // --- Raccourcis de l'exemple (D43, D46, D51) ---
  readonly propositions = budgetSuggestions();
  readonly #exemple: Record<IncomeChargeKind, FluxPropose[]> = { income: parNom(this.propositions.incomes), fixedCharge: parNom(this.propositions.charges) };
  readonly exemple = (genre: IncomeChargeKind): FluxPropose[] => this.#exemple[genre];
  /** Un raccourci déjà repris disparaît : un flux ou une tirelire du même nom existe. */
  readonly dejaPris = (nom: string) => this.flows.some((f) => f.name === nom) || this.tirelires.some((t) => t.name === nom);
  readonly restants = (genre: IncomeChargeKind): FluxPropose[] => this.#exemple[genre].filter((g) => !this.dejaPris(g.name));
  /** Le montant que montre un raccourci : celui de la version en vigueur à la date de lecture, à défaut la première. */
  readonly montantDuRaccourci = (g: FluxPropose) => versionMontree(g, this.#d.asOf).amount;
  readonly compteNomme = (nom: string) => this.accounts.find((a) => a.name === nom)?.id;
  /** Le compte que l'exemple donne à une ligne : celui du même nom, à défaut le compte principal (D40). */
  readonly compteNommeOuPrincipal = (nom?: string) => (nom ? this.compteNomme(nom) : undefined) ?? this.#d.mainAccountId();
  readonly compteDuFlux = (p: FlowSuggestion) => this.compteNommeOuPrincipal(p.accountName);
  /** Ce que fait un raccourci : le flux, avec toutes ses versions, chacune avec tout ce que l'exemple en dit. */
  readonly appliquer = (g: FluxPropose, genre: IncomeChargeKind) =>
    g.versions.forEach((p) => this.#d.upsert('plannedFlows', suggestedFlow(p, genre, { id: this.#d.newId(), accountId: this.compteDuFlux(p) })));
  garnir(genre: IncomeChargeKind) {
    this.restants(genre).forEach((g) => this.appliquer(g, genre));
  }

  // --- Formulaire d'ajout et sa ligne d'aide (#214) ---
  /** La ligne d'où viennent les aides du formulaire d'un genre : le premier raccourci restant, à défaut la première ligne de l'exemple. */
  readonly aide = (genre: IncomeChargeKind): AideFlux | undefined => aideFlux(this.restants(genre), this.#exemple[genre], this.#d.asOf);
  /** Ce que valent les champs sans texte indicatif : ce qu'on y a posé, sinon la valeur de la ligne d'aide. */
  readonly valeurs = (genre: IncomeChargeKind, s: Partial<IncomeChargeEntry> = {}) => {
    const a = this.aide(genre);
    return {
      interval: s.interval ?? a?.interval ?? 1,
      unit: s.unit ?? a?.unit ?? ('month' as PeriodUnit),
      day: s.day ?? a?.day ?? INCOME_CHARGE_RULES[genre].jourParDefaut,
      // La date de la ligne d'aide n'est proposée que si son rythme en demande une (#587).
      date: s.date ?? (a && !monthlyRhythm(a) ? a.version.anchorDate : ''),
      accountId: s.accountId ?? this.compteNommeOuPrincipal(a?.version.accountName),
    };
  };
  /**
   * Ce que valent les champs avancés (D59) : ce qu'on y a posé, sinon la valeur de la ligne d'aide ;
   * les dates de validité ne sont que celles qu'on a posées (D43, #655).
   */
  readonly valeursAvancees = (genre: IncomeChargeKind, s: FlowAdvancedEntry = {}): FlowAdvancedFields => {
    const v = this.aide(genre)?.version;
    const tolPct = 'tolerancePct' in s ? s.tolerancePct : v?.amountTolerance?.pct;
    return {
      categoryId: s.categoryId ?? '',
      dateWindowDays: s.dateWindowDays ?? v?.dateWindowDays ?? 5,
      ...(s.toleranceAbs !== undefined ? { toleranceAbs: s.toleranceAbs } : {}),
      ...(tolPct !== undefined ? { tolerancePct: tolPct } : {}),
      labelPattern: s.labelPattern ?? '',
      activeFrom: s.activeFrom ?? '',
      activeTo: s.activeTo ?? '',
      variable: s.variable ?? !!v?.variable,
      locks: s.locks ?? false,
      months: [...(s.months ?? ALL_MONTHS)],
    };
  };
  /** Les champs avancés recopient ceux de la ligne d'aide : ni catégorie ni verrouillage, et les valeurs de la ligne ; une date de validité vide ne pose rien (#655). */
  #recopieAvancee(v: FlowAdvancedFields, a: AideFlux): boolean {
    const x = a.version;
    const motif = v.labelPattern.trim();
    return (
      v.categoryId === '' &&
      !v.locks &&
      v.dateWindowDays === x.dateWindowDays &&
      (v.toleranceAbs === undefined || v.toleranceAbs === x.amountTolerance?.abs) &&
      v.tolerancePct === x.amountTolerance?.pct &&
      (motif === '' || motif === x.labelPattern) &&
      (v.activeFrom === '' || v.activeFrom === x.activeFrom) &&
      (v.activeTo === '' || v.activeTo === x.activeTo) &&
      v.variable === !!x.variable
    );
  }
  /** Le flux que dit la saisie, sans ses champs avancés : ancré à sa date, ou, « tous les 1 mois », à la dernière occurrence passée de son jour. */
  #ligneSaisie(genre: IncomeChargeKind, name: string, amount: Cents, ev: ReturnType<IncomeChargesSection['valeurs']>, id: Id): PlannedFlow {
    const rythme = { interval: Math.max(1, ev.interval || 1), unit: ev.unit };
    return {
      id,
      name,
      kind: genre,
      amount: genre === 'income' ? amount : -amount,
      accountId: ev.accountId || this.#d.mainAccountId(),
      periodicity: { ...rythme, anchorDate: monthlyRhythm(rythme) || !ev.date ? lastDayOnOrBefore(ev.day || 1, this.#d.asOf) : ev.date },
      dateWindowDays: 5,
    };
  }
  /**
   * Ce que dit la case « Le répartir sur l'année » du formulaire d'ajout (#587, point 2) : ce que la répartition
   * donnerait par période ; rien quand la case ne se propose pas.
   */
  readonly repartitionSaisie = (genre: IncomeChargeKind, s: Partial<IncomeChargeEntry> = {}, avances?: FlowAdvancedFields): { perPeriod: Cents } | undefined => {
    if (s.seasonal) return undefined;
    const row = this.#ligneSaisie(genre, '', s.amount ?? 0, this.valeurs(genre, s), '');
    if (avances && completerAvecLesChampsAvances(row, { ...avances, labelPattern: '' })) return undefined;
    const lue = readSpread(this.#d.ledger, row, this.#d.asOf);
    return lue?.status === 'offered' ? { perPeriod: lue.perPeriod } : undefined;
  };
  /**
   * Ajoute le flux saisi, du genre du formulaire. Une saisie qui recopie sa ligne d'aide fait ce que
   * fait le raccourci de cette ligne (#214) — des mois décochés n'en sont pas une recopie (#550), ni un revenu
   * à répartir (#587) ; sinon, le flux saisi, avec ses champs avancés quand l'endroit les montre (`avances`).
   * À répartir, sa réserve se crée avec lui. Rend le refus, ou rien.
   */
  ajouter(genre: IncomeChargeKind, s: IncomeChargeEntry, avances?: FlowAdvancedFields): Added {
    const name = s.name.trim();
    if (!name) return refused(INCOME_CHARGE_RULES[genre].sansNom);
    if (s.seasonal) return this.#ajouterSaison(genre, name, s, avances);
    if (s.amount === undefined || s.amount <= 0) return refused('Indiquez un montant, en positif.');
    const ev = this.valeurs(genre, s);
    const interval = Math.max(1, ev.interval || 1);
    const mensuel = monthlyRhythm({ interval, unit: ev.unit });
    if (!mensuel && !ev.date) return refused(DATE_REFUSAL);
    const refusCompte = closedAccountRefusal(this.#d.ledger, this.#d.asOf, ev.accountId);
    if (refusCompte) return refused(refusCompte);
    const ligne = this.aide(genre);
    const moisDecoches = !!avances?.months && avances.months.length < ALL_MONTHS.length && mensuel;
    if (
      ligne &&
      !moisDecoches &&
      !s.spread &&
      recopieFlux({ name, amount: s.amount, interval, unit: ev.unit, day: ev.day || 1, ...(mensuel ? {} : { date: ev.date as ISODate }), accountId: ev.accountId }, ligne, this.compteDuFlux(ligne.version)) &&
      (!avances || this.#recopieAvancee(avances, ligne))
    ) {
      this.appliquer(ligne.ligne, genre);
      return added(true);
    }
    const row = this.#ligneSaisie(genre, name, s.amount, ev, this.#d.newId());
    if (avances) {
      const refus = completerAvecLesChampsAvances(row, avances);
      if (refus) return refused(refus);
    }
    if (s.spread) {
      const refus = this.#refusDeRepartir(row);
      if (refus) return refused(refus);
      spreadIncome(this.#d, row);
    } else this.#d.upsert('plannedFlows', row);
    return added(false);
  }

  // --- Le revenu saisonnier (#626, D48) ---
  /** Ce que dit le formulaire d'un revenu saisonnier : sa part par période, et le total de l'année qui résulte de ses mois ; rien tant que la saisie se refuse. */
  readonly saisonSaisie = (s: Pick<IncomeChargeEntry, 'annualTotal' | 'months'>): { perPeriod: Cents; annualTotal: Cents } | undefined => {
    const months = checkedInYear(s.months);
    if (seasonRefusal(s.annualTotal, months)) return undefined;
    const { annualTotal } = seasonAmounts(s.annualTotal!, months);
    return { perPeriod: divideCents(annualTotal, 12), annualTotal };
  };
  /** Déclare un revenu saisonnier : le revenu, variable et mensuel sur ses mois, réparti, et le compte où son argent attend. */
  #ajouterSaison(genre: IncomeChargeKind, name: string, s: IncomeChargeEntry, avances?: FlowAdvancedFields): Added {
    if (genre !== 'income') return refused('Seul un revenu peut être saisonnier.');
    const months = checkedInYear(s.months);
    const accountId = this.valeurs(genre, s).accountId || this.#d.mainAccountId();
    const { ledger, asOf } = this.#d;
    const refus = seasonRefusal(s.annualTotal, months) || closedAccountRefusal(ledger, asOf, accountId) || closedAccountRefusal(ledger, asOf, s.waitAccountId || undefined);
    if (refus) return refused(refus);
    const row: PlannedFlow = {
      id: this.#d.newId(),
      name,
      kind: 'income',
      amount: seasonAmounts(s.annualTotal!, months).month,
      accountId,
      periodicity: { interval: 1, unit: 'month', anchorDate: seasonAnchor(ledger, months, asOf), months },
      dateWindowDays: 5,
      variable: true,
    };
    if (avances) {
      const refusAvance = completerAvecLesChampsAvances(row, { ...avances, variable: true, months });
      if (refusAvance) return refused(refusAvance);
    }
    const { tirelire: reserve } = spreadIncome(this.#d, row);
    placeReserve(this.#d, reserve, s.waitAccountId ?? '');
    return added(false);
  }
  /** Ce que dit la ligne d'un revenu saisonnier ; rien pour tout autre flux. */
  readonly saison = (f: PlannedFlow): SeasonRow | undefined => {
    if (!seasonReserve(this.#d.ledger, f)) return undefined;
    const { months } = f.periodicity;
    return { annualTotal: f.amount * months!.length, months: seasonMonths(months!), monthsLabel: seasonMonthsLabel(months!) };
  };
  /** Corrige le total de l'année d'un revenu saisonnier, ses mois, ou les deux ; les mois changés, le total reste. Rend le refus, ou rien. */
  corrigerSaison(f: PlannedFlow, v: { annualTotal?: Cents | undefined; months?: readonly number[] | undefined }): string {
    const r = this.#saisonCorrigee(f, v);
    if (typeof r === 'string') return r;
    if (r !== f) writeIncome(this.#d, f, r);
    return '';
  }
  #saisonCorrigee(f: PlannedFlow, v: { annualTotal?: Cents | undefined; months?: readonly number[] | undefined }): PlannedFlow | string {
    const reserve = seasonReserve(this.#d.ledger, f);
    if (!reserve) return 'Seul un revenu saisonnier se corrige par son total de l’année.';
    const actuels = f.periodicity.months!;
    const months = 'months' in v ? checkedInYear(v.months) : actuels;
    const total = 'annualTotal' in v ? v.annualTotal : f.amount * actuels.length;
    const refus = seasonRefusal(total, months);
    if (refus) return refus;
    const memesMois = String(months) === String(actuels);
    const { month } = seasonAmounts(total!, months);
    if (memesMois && month === f.amount) return f;
    const anchorDate = memesMois ? f.periodicity.anchorDate : seasonAnchor(this.#d.ledger, months, reserve.openingDate);
    return { ...f, amount: month, periodicity: { ...f.periodicity, anchorDate, months } };
  }

  // --- Répartir un revenu sur l'année (#587, D48) ---
  /** Ce que la ligne d'un revenu dit de sa répartition : offerte, en place, ou un revenu qui va déjà ailleurs ; rien pour un flux non concerné. */
  readonly repartition = (f: PlannedFlow): SpreadReading | undefined => readSpread(this.#d.ledger, f, this.#d.asOf);
  #refusDeRepartir(f: PlannedFlow): string {
    const lue = this.repartition(f);
    if (!lue) return SPREAD_REFUSAL;
    return lue.status === 'elsewhere' ? `« ${f.name} » va déjà à ${lue.tirelires.map((t) => `« ${t.name} »`).join(', ')} : il ne se répartit pas en plus.` : '';
  }
  /** La case de la ligne : répartir ce revenu, ou ne plus le répartir. Rend le refus, ou la question sans réponse, ou rien. */
  repartir(f: PlannedFlow, oui: boolean, answer?: PastAnswer): string {
    return messageDe(this.corriger(f, { spread: oui }, answer));
  }
  /** Les comptes où l'argent d'un revenu réparti peut attendre : les ouverts, et celui où il attend déjà (D56). */
  readonly comptesDAttente = (t: Tirelire): Account[] => openAccounts(this.accounts, this.#d.asOf, t.placement[0]?.accountId);
  /** L'argent attend-il sur un seul compte, ou nulle part en particulier ? Sinon la ligne le dit sans le modifier. */
  readonly attendEnUnLieu = (t: Tirelire): boolean => placedAsOne(t);
  /** Où l'argent d'un revenu réparti attend : le placement voulu de sa réserve (D38). Rend le refus, ou rien. */
  changerCompteDAttente(f: PlannedFlow, accountId: Id | ''): string {
    const lue = this.repartition(f);
    if (lue?.status !== 'spread') return 'Seul un revenu réparti sur l’année a un compte où son argent attend.';
    return placeReserve(this.#d, lue.tirelire, accountId);
  }

  // --- La ligne : correction sur place (D43, D47), retrait ---
  renommer(f: PlannedFlow, v: string): void {
    if (v.trim() && v.trim() !== f.name) this.#d.upsert('plannedFlows', { ...f, name: v.trim() });
  }
  /** Le flux avec la correction de sa ligne : le signe suit son genre, et une date déplace la seule occurrence d'un flux unique. */
  readonly ligneCorrigee = (f: PlannedFlow, c: FlowChange): PlannedFlow => {
    const p = f.periodicity;
    const interval = c.interval === undefined ? p.interval : Math.max(1, c.interval || 1);
    const unit = c.unit ?? p.unit;
    let row: PlannedFlow = {
      ...f,
      ...(c.amount === undefined ? {} : { amount: f.kind === 'income' ? Math.abs(c.amount) : -Math.abs(c.amount) }),
      ...(interval === p.interval && unit === p.unit ? {} : { periodicity: withRhythm(p, interval, unit) }),
      ...(c.accountId ? { accountId: c.accountId } : {}),
    };
    if (c.anchorDate && c.anchorDate !== p.anchorDate) row = movedTo(row, c.anchorDate);
    const { ledger, asOf } = this.#d;
    if (c.spread === false && !this.saison(f)) return unspreadIncome(ledger, row, asOf);
    return c.spread && this.repartition(row)?.status === 'offered' ? respreadIncome(ledger, row, asOf) : row;
  };
  /** La date d'ancrage d'un flux mensuel au jour donné : dans le mois de l'ancrage, borné à ses jours. */
  readonly dateDuJour = (f: PlannedFlow, jour: number): ISODate => {
    const { y, m } = parseDate(f.periodicity.anchorDate);
    return dateInMonth(y, m, Math.min(Math.max(1, jour || 1), daysInMonth(y, m)));
  };
  /** Ce que demande la correction d'une ligne avant sa réponse ; rien si elle s'écrit sans question (#676). */
  questionDe(f: PlannedFlow, c: FlowChange): FlowQuestion | undefined {
    return this.#question(f, this.ligneCorrigee(f, c));
  }
  /** Ce que demande un panneau à « Enregistrer », `row` étant la ligne qu'il écrirait. */
  questionDeLigne(f: PlannedFlow, row: PlannedFlow): FlowQuestion | undefined {
    const estSection = f.kind === 'income' || f.kind === 'fixedCharge';
    const meme = estSection ? saveAdvancedFlowPanel(f, f.kind as IncomeChargeKind, flowAdvancedFields(f)) : saveFlowPanel(this.#d.ledger, this.#d.asOf, f, flowPanelFields(f));
    return this.#question(f, row, meme.ok ? meme.row : f);
  }
  /** Un flux que le projet ne porte pas encore, préparé dans l'assistant, n'a rien à garder (#676, point 8). */
  #question(f: PlannedFlow, proposed: PlannedFlow, base?: PlannedFlow): FlowQuestion | undefined {
    if (this.#d.fluxEnregistre?.(f.id) === false) return undefined;
    const { ledger, asOf } = this.#d;
    return flowQuestion(ledger, asOf, f, writtenIncome(ledger, f, proposed, asOf), base);
  }
  /**
   * La correction d'une ligne — montant, rythme, date, compte, répartition —, en une fois (#676). Quand elle change
   * le budget des périodes closes, elle attend la réponse : sans elle, rien ne s'écrit et la question est rendue.
   */
  corriger(f: PlannedFlow, c: FlowChange, answer?: PastAnswer): FlowWrite {
    const compte = c.accountId && c.accountId !== f.accountId ? closedAccountRefusal(this.#d.ledger, this.#d.asOf, c.accountId, f.accountId) : '';
    if (compte) return nonEcrit(compte);
    const { spread, ...ligne } = c;
    const sansCase = this.ligneCorrigee(f, ligne);
    if (spread === false && this.saison(f)) return nonEcrit(SEASON_KEPT);
    if (spread && this.repartition(sansCase)?.status !== 'spread') {
      const refus = this.#refusDeRepartir(sansCase);
      if (refus) return nonEcrit(refus);
    }
    const surPlace = () => {
      if (withoutValidity(sansCase) !== withoutValidity(f)) writeIncome(this.#d, f, sansCase);
      const ecrit = this.flows.find((x) => x.id === f.id) ?? sansCase;
      const lue = this.repartition(ecrit)?.status;
      if (spread === false && lue === 'spread') stopSpread(this.#d, ecrit, ecrit);
      return spread && lue === 'offered' ? spreadIncome(this.#d, ecrit).openedId : undefined;
    };
    // Répartir de nouveau, dans la même période, reprend la réserve du revenu (#587, point 18) : la nouvelle version s'écrit d'abord sans elle.
    const reprendre = spread && this.repartition(sansCase)?.status === 'offered';
    return this.#ecrire(f, reprendre ? sansCase : this.ligneCorrigee(f, c), this.questionDe(f, c), answer, surPlace, reprendre ? (v) => spreadIncome(this.#d, v, true).openedId : undefined);
  }
  /** Écrit la ligne d'un panneau, avec la réponse quand la question se pose (#676) : la réserve d'un revenu réparti la suit. */
  enregistrerLigne(f: PlannedFlow, row: PlannedFlow, answer?: PastAnswer): FlowWrite {
    return this.#ecrire(f, row, this.questionDeLigne(f, row), answer, () => void writeIncome(this.#d, f, row));
  }
  /**
   * Ce qu'écrit chaque réponse. « Aussi le passé », ou sans question : la correction sur place, telle quelle (`surPlace`).
   * « À partir de la période suivante » : l'ancienne version se clôt la veille, la nouvelle porte la correction, et
   * reprend les occurrences d'après la coupure déjà reprises (D24) — dans le brouillon, à sa validation.
   */
  #ecrire(f: PlannedFlow, proposed: PlannedFlow, question: FlowQuestion | undefined, answer: PastAnswer | undefined, surPlace: () => Id | undefined | void, ensuite?: (opened: PlannedFlow) => Id | undefined): FlowWrite {
    if (!question && answer === 'suivante') return nonEcrit(SANS_SUITE);
    if (question && (!answer || (answer === 'suivante' && !question.from))) return { ok: false, message: flowQuestionText(question), question };
    if (answer !== 'suivante') {
      const ouverte = surPlace();
      return { ok: true, ...(ouverte ? { openedId: ouverte } : {}) };
    }
    const d = this.#d;
    const from = question!.from!;
    const openedId = newFlowVersionId(d.ledger, f.id, from);
    const opened: PlannedFlow = { ...writtenIncome(d.ledger, f, { ...proposed, activeFrom: from }, d.asOf, true), id: openedId };
    openFlowVersion(d, f, opened);
    const derniere = ensuite?.(opened) ?? openedId;
    carryOccurrences(d);
    return { ok: true, openedId: derniere };
  }
  /** Le montant d'une ligne. Rend le refus, ou la question sans réponse, ou rien, comme les gestes qui suivent. */
  changerMontant(f: PlannedFlow, c: Cents, answer?: PastAnswer): string {
    return messageDe(this.corriger(f, { amount: c }, answer));
  }
  /** Rythme non mensuel : l'ancrage porte la date entière. */
  changerDate(f: PlannedFlow, v: ISODate, answer?: PastAnswer): string {
    return v ? messageDe(this.corriger(f, { anchorDate: v }, answer)) : '';
  }
  changerRythme(f: PlannedFlow, champ: 'interval', v: number, answer?: PastAnswer): string;
  changerRythme(f: PlannedFlow, champ: 'unit', v: PeriodUnit, answer?: PastAnswer): string;
  changerRythme(f: PlannedFlow, champ: 'interval' | 'unit', v: number | PeriodUnit, answer?: PastAnswer): string {
    return messageDe(this.corriger(f, champ === 'interval' ? { interval: Number(v) } : { unit: v as PeriodUnit }, answer));
  }
  /** Le rythme entier, d'un seul geste : un revenu réparti ne passe pas par un rythme intermédiaire, qui arrêterait sa répartition (#587). */
  poserRythme(f: PlannedFlow, n: number, unit: PeriodUnit, answer?: PastAnswer): string {
    return messageDe(this.corriger(f, { interval: n, unit }, answer));
  }
  /** Le compte d'un flux : un compte clos qu'il ne désignait pas est refusé (D56). */
  changerCompte(f: PlannedFlow, v: Id, answer?: PastAnswer): string {
    return v ? messageDe(this.corriger(f, { accountId: v }, answer)) : '';
  }
  /** Le jour du mois : il se pose dans le mois de l'ancrage, borné à ses jours. */
  changerJour(f: PlannedFlow, jour: number, answer?: PastAnswer): string {
    return messageDe(this.corriger(f, { anchorDate: this.dateDuJour(f, jour) }, answer));
  }
  /** La ligne qu'écrirait le panneau des champs avancés (D59) : un revenu saisonnier le reste, et garde son total quand ses mois changent (#626, point 9). */
  ligneDuPanneau(f: PlannedFlow, genre: IncomeChargeKind, v: FlowAdvancedFields): ReturnType<typeof saveAdvancedFlowPanel> {
    const saison = !!this.saison(f);
    if (saison && (genre !== 'income' || !v.variable)) return { ok: false, message: SEASON_KEPT };
    const corrige = saison && v.months ? this.#saisonCorrigee(f, { months: v.months }) : f;
    return typeof corrige === 'string' ? { ok: false, message: corrige } : saveAdvancedFlowPanel(corrige, genre, v);
  }
  /** Le panneau des champs avancés (D59) : écrit ce qu'il enregistre, et la réserve d'un revenu réparti le suit. Rend le refus, ou la question sans réponse, ou rien. */
  enregistrerPanneau(f: PlannedFlow, genre: IncomeChargeKind, v: FlowAdvancedFields, answer?: PastAnswer): string {
    const r = this.ligneDuPanneau(f, genre, v);
    return r.ok ? messageDe(this.enregistrerLigne(f, r.row, answer)) : r.message;
  }
  /** La question que pose la suppression de ce flux, ou rien ; un flux que le projet ne porte pas encore n'en pose aucune (#682). */
  questionDeRetrait(f: PlannedFlow): FlowRemovalQuestion | undefined {
    return this.#d.fluxEnregistre?.(f.id) === false ? undefined : flowRemovalQuestion(this.#d.ledger, this.#d.asOf, f);
  }
  /**
   * Supprime le flux ; un revenu réparti ne l'est plus (#587, point 9). Qui a un passé attend sa réponse (#682) :
   * « arreter » le clôt à la fin de la période en cours, et la réserve d'un revenu réparti avec lui ; « supprimer »
   * l'emporte, passé compris. Sans elle, rien ne s'écrit et la question est rendue.
   */
  retirer(f: PlannedFlow, answer?: RemovalAnswer): FlowRemovalWrite {
    const question = this.questionDeRetrait(f);
    if (!question && answer) return { ok: false, message: SANS_QUESTION };
    if (question && (!answer || (answer === 'arreter' && !question.end))) return { ok: false, message: flowRemovalQuestionText(question), question };
    if (answer === 'arreter') stopSpread(this.#d, f, closeFlow(f, question!.end!), true);
    else stopSpread(this.#d, f);
    return { ok: true };
  }
}

/** Les mois cochés, dans l'ordre de l'année. */
const checkedInYear = (months: readonly number[] | undefined): number[] => ALL_MONTHS.filter((m) => months?.includes(m));

/** Le flux à une autre date d'ancrage ; unique, il le reste, et son occurrence s'y déplace (#592). */
const movedTo = (f: PlannedFlow, anchorDate: ISODate): PlannedFlow => (isOnce(f) ? onceFlow(f, anchorDate) : { ...f, periodicity: { ...f.periodicity, anchorDate } });

/**
 * Ancrage d'un flux sur le jour `day` : la dernière occurrence à cette date qui soit déjà passée à la
 * date `today`. L'ancrage étant la première occurrence, l'ancrer dans le futur ferait disparaître le
 * revenu de la période en cours.
 */
export function lastDayOnOrBefore(day: number, today: ISODate = todayISO()): ISODate {
  const { y, m } = parseDate(today);
  const clamp = (yy: number, mm: number) => dateInMonth(yy, mm, Math.min(Math.max(1, day), daysInMonth(yy, mm)));
  const here = clamp(y, m);
  if (here <= today) return here;
  return m === 1 ? clamp(y - 1, 12) : clamp(y, m - 1);
}

/** Un motif de libellé qui n'est pas une expression régulière : le refus de l'écran. */
function motifRefuse(motif: string): string {
  if (!motif.trim()) return '';
  try {
    new RegExp(motif, 'i');
    return '';
  } catch {
    return 'Motif de libellé invalide (expression régulière).';
  }
}

/**
 * Pose sur le flux ce que disent ses champs avancés (D59) : fenêtre, tolérances, motif, validité,
 * montant variable, les mois de son rythme mensuel (#550), et, dans son action (D24), la catégorie et le
 * verrouillage — les parts de l'action restent (#393, point 11). Un champ vide retire ce qu'il portait.
 * `current` : le flux d'avant la saisie, quand `row` en a déjà changé le genre. Rend le refus d'un motif invalide ou
 * d'aucun mois coché, ou rien.
 */
export function completerAvecLesChampsAvances(row: PlannedFlow, v: FlowAdvancedFields, current: PlannedFlow = { ...row }): string {
  const motif = v.labelPattern.trim();
  const refus = motifRefuse(motif);
  if (refus) return refus;
  const rythme = withCheckedMonths(row.periodicity, row.periodicity.interval, row.periodicity.unit, v.months);
  if (!rythme.ok) return rythme.message;
  row.periodicity = rythme.periodicity;
  row.dateWindowDays = Math.max(0, v.dateWindowDays || 0);
  delete row.amountTolerance;
  if (v.toleranceAbs !== undefined || v.tolerancePct !== undefined)
    row.amountTolerance = { ...(v.toleranceAbs !== undefined ? { abs: v.toleranceAbs } : {}), ...(v.tolerancePct !== undefined ? { pct: v.tolerancePct } : {}) };
  delete row.labelPattern;
  if (motif) row.labelPattern = motif;
  delete row.variable;
  if (v.variable) row.variable = true;
  delete row.activeFrom;
  if (v.activeFrom) row.activeFrom = v.activeFrom;
  delete row.activeTo;
  if (v.activeTo) row.activeTo = v.activeTo;
  const action = withActionCategory(current, v.categoryId);
  if (v.locks) action.state = 'lock';
  else delete action.state;
  delete row.action;
  if (Object.keys(action).length) row.action = action;
  return '';
}

/** Les champs avancés d'un flux tels qu'il les porte : ce que son panneau montre à l'ouverture. */
export function flowAdvancedFields(f: PlannedFlow): FlowAdvancedFields {
  return {
    categoryId: f.action?.categoryId ?? '',
    dateWindowDays: f.dateWindowDays,
    ...(f.amountTolerance?.abs !== undefined ? { toleranceAbs: f.amountTolerance.abs } : {}),
    ...(f.amountTolerance?.pct !== undefined ? { tolerancePct: f.amountTolerance.pct } : {}),
    labelPattern: f.labelPattern ?? '',
    activeFrom: f.activeFrom ?? '',
    activeTo: f.activeTo ?? '',
    variable: !!f.variable,
    locks: f.action?.state === 'lock',
    months: checkedMonths(f.periodicity),
  };
}

/**
 * La ligne qu'écrit le panneau des champs avancés d'un revenu ou d'une charge fixe, depuis le flux tel
 * qu'il est : son genre, entre revenu et charge fixe, le signe de son montant, et ses champs avancés.
 * Changer de genre garde le flux, donc ses occurrences reprises (D88) ; aucune opération reprise n'est
 * réécrite (D24). Rend la ligne, ou le refus.
 */
export function saveAdvancedFlowPanel(current: PlannedFlow, genre: IncomeChargeKind, v: FlowAdvancedFields): { ok: true; row: PlannedFlow } | { ok: false; message: string } {
  const row: PlannedFlow = { ...current, kind: genre, amount: genre === 'income' ? Math.abs(current.amount) : -Math.abs(current.amount) };
  const refus = completerAvecLesChampsAvances(row, v, current);
  return refus ? { ok: false, message: refus } : { ok: true, row };
}

/** Les groupes de l'écran Flux prévus : revenus et charges fixes, toujours, dans l'ordre du projet ; échéances et virements, s'il y en a, par montant décroissant. */
export function flowGroups(flows: PlannedFlow[]): Array<{ kind: PlannedFlowKind; flows: PlannedFlow[] }> {
  const section = (k: PlannedFlowKind) => k === 'income' || k === 'fixedCharge';
  return (['income', 'fixedCharge', 'dueDate', 'transfer'] as PlannedFlowKind[])
    .map((k) => ({ kind: k, flows: flows.filter((f) => f.kind === k).sort((a, b) => (section(k) ? 0 : Math.abs(b.amount) - Math.abs(a.amount))) }))
    .filter((g) => section(g.kind) || g.flows.length > 0);
}

/** Les occurrences des trois derniers mois d'un ordre permanent dont le compte suit ses opérations, au pointage (D12, #183) ; rien sinon. */
export function recentOrderOccurrences(ledger: Ledger, f: PlannedFlow, principalId: Id, asOf: ISODate): FlowOccurrence[] {
  if (standingOrderTarget(f, principalId) === undefined || !tracksOperations(ledger, f.accountId)) return [];
  return flowOccurrences(ledger, f, addMonths(asOf, -3), asOf, asOf).slice(-3);
}

/** Ce qui provisionne une échéance : sa tirelire, si elle porte un besoin d'échéance ; sinon, ce qui manque. Rien pour un autre flux. */
export function dueDateProvision(ledger: Ledger, f: PlannedFlow, asOf: ISODate): { status: 'provided' | 'noNeed'; tirelire: Tirelire } | { status: 'none' } | undefined {
  if (f.kind !== 'dueDate') return undefined;
  const tirelire = alive(ledger.tirelires).find((e) => e.id === flowTirelire(f));
  if (!tirelire) return { status: 'none' };
  return { status: needForDueDateFlow(f, ledger.needs, asOf) ? 'provided' : 'noNeed', tirelire };
}

/** Les champs du panneau d'une échéance ou d'un virement (et de tout flux, par ce panneau). */
export interface FlowPanel {
  name: string;
  kind: PlannedFlowKind;
  /** Le montant, en positif ; le sens dépend du genre. `undefined` : illisible. */
  amount: Cents | undefined;
  accountId: Id | '';
  tirelireId: Id | '';
  categoryId: Id | '';
  counterpartAccountId: Id | '';
  interval: number;
  unit: PeriodUnit;
  /** Les mois cochés, lus d'un rythme « tous les 1 mois » seulement (#550) ; absents, la liste du flux se garde ou se retire avec son rythme. */
  months?: number[] | undefined;
  anchorDate: ISODate;
  dateWindowDays: number;
  toleranceAbs?: Cents | undefined;
  tolerancePct?: number | undefined;
  labelPattern: string;
  variable: boolean;
  locks: boolean;
  activeFrom: ISODate | '';
  activeTo: ISODate | '';
}

/** Le panneau ouvert sur un flux : ce qu'il porte. */
export function flowPanelFields(f: PlannedFlow): FlowPanel {
  return {
    name: f.name,
    kind: f.kind,
    amount: Math.abs(f.amount),
    accountId: f.accountId,
    tirelireId: flowTirelire(f) ?? '',
    categoryId: f.action?.categoryId ?? '',
    counterpartAccountId: f.counterpartAccountId ?? '',
    interval: f.periodicity.interval,
    unit: f.periodicity.unit,
    months: checkedMonths(f.periodicity),
    anchorDate: f.periodicity.anchorDate,
    dateWindowDays: f.dateWindowDays,
    ...(f.amountTolerance?.abs !== undefined ? { toleranceAbs: f.amountTolerance.abs } : {}),
    ...(f.amountTolerance?.pct !== undefined ? { tolerancePct: f.amountTolerance.pct } : {}),
    labelPattern: f.labelPattern ?? '',
    variable: !!f.variable,
    locks: f.action?.state === 'lock',
    activeFrom: f.activeFrom ?? '',
    activeTo: f.activeTo ?? '',
  };
}

/** « Ajouter une échéance ou un virement » : le flux que le panneau crée, sans ligne encore, sur le compte principal. */
export function newDueDateFlow(ledger: Ledger, id: Id, asOf: ISODate): PlannedFlow {
  const principal = alive(ledger.accounts).find((a) => a.kind === 'principal');
  return { id, name: '', kind: 'dueDate', amount: 0, accountId: principal?.id ?? '', periodicity: { interval: 1, unit: 'month', anchorDate: asOf }, dateWindowDays: 3 };
}

/**
 * La ligne qu'écrit le panneau d'un flux, depuis `editing`, le flux ouvert — ou celui que crée
 * « Ajouter une échéance ou un virement » ; ou son refus. L'action (D24) reçoit la catégorie, la
 * tirelire d'une échéance et le verrouillage ; ses parts restent (#393, point 11). Un compte clos que
 * le flux ne désignait pas est refusé (D56). Un flux unique dont ni le rythme ni la fin de validité ne
 * changent le reste, à la date saisie ; un rythme changé le fait se répéter, sans la fin qui le rendait
 * unique (#592, point 7).
 */
export function saveFlowPanel(ledger: Ledger, asOf: ISODate, editing: PlannedFlow, form: FlowPanel): { ok: true; row: PlannedFlow } | { ok: false; message: string } {
  const non = (message: string) => ({ ok: false as const, message });
  if (!form.name.trim()) return non('Le nom est obligatoire.');
  const abs = form.amount;
  if (abs === undefined || abs < 0) return non('Montant invalide (saisissez-le en positif, le sens dépend du type).');
  if (!form.accountId) return non('Choisissez le compte.');
  if (form.kind === 'dueDate' && !form.tirelireId) return non('Choisissez la tirelire qui paie l’échéance.');
  if (form.kind === 'transfer' && !form.counterpartAccountId) return non('Choisissez le compte de contrepartie.');
  const motif = motifRefuse(form.labelPattern);
  if (motif) return non(motif);
  const clos =
    closedAccountRefusal(ledger, asOf, form.accountId, editing.accountId) ||
    (form.kind === 'transfer' ? closedAccountRefusal(ledger, asOf, form.counterpartAccountId, editing.counterpartAccountId) : '');
  if (clos) return non(clos);
  const rythme = withCheckedMonths({ ...editing.periodicity, anchorDate: form.anchorDate }, Math.max(1, form.interval || 1), form.unit, form.months);
  if (!rythme.ok) return non(rythme.message);
  const memeFin = isOnce(editing) && form.activeTo === editing.activeTo;
  const memeRythme = rythme.periodicity.interval === editing.periodicity.interval && rythme.periodicity.unit === editing.periodicity.unit && String(rythme.periodicity.months) === String(editing.periodicity.months);
  if (memeFin && memeRythme && form.activeFrom && form.activeFrom > form.anchorDate) return non('La date du flux est avant le début de sa validité.');
  const activeTo = !memeFin ? form.activeTo : memeRythme ? form.anchorDate : '';
  let action = withActionCategory(editing, form.categoryId);
  if (form.kind === 'dueDate' && form.tirelireId !== (flowTirelire({ ...editing, action }) ?? '')) {
    action = withoutKeptTirelire({ ...editing, action });
    if (form.tirelireId) action.tirelireId = form.tirelireId;
    else delete action.tirelireId;
  } else if (form.kind !== 'dueDate' && editing.kind === 'dueDate') delete action.tirelireId;
  if (form.locks) action.state = 'lock';
  else delete action.state;
  const tolAbs = form.toleranceAbs;
  const tolPct = form.tolerancePct;
  return {
    ok: true,
    row: {
      id: editing.id,
      name: form.name.trim(),
      kind: form.kind,
      amount: form.kind === 'income' ? abs : -abs,
      accountId: form.accountId,
      periodicity: memeFin && memeRythme ? onceFlow(editing, form.anchorDate).periodicity : rythme.periodicity,
      dateWindowDays: Math.max(0, form.dateWindowDays || 0),
      ...(form.counterpartAccountId && form.kind === 'transfer' ? { counterpartAccountId: form.counterpartAccountId } : {}),
      ...(tolAbs !== undefined || tolPct !== undefined ? { amountTolerance: { ...(tolAbs !== undefined ? { abs: tolAbs } : {}), ...(tolPct !== undefined ? { pct: tolPct } : {}) } } : {}),
      ...(form.labelPattern.trim() ? { labelPattern: form.labelPattern.trim() } : {}),
      ...(form.variable ? { variable: true } : {}),
      ...(Object.keys(action).length ? { action } : {}),
      ...(form.activeFrom ? { activeFrom: form.activeFrom } : {}),
      ...(activeTo ? { activeTo } : {}),
    },
  };
}
