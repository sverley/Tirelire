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
import { addMonths, dateInMonth, daysInMonth, parseDate, todayISO } from './dates.js';
import { ALL_MONTHS, checkedMonths, monthlyRhythm, withCheckedMonths, withRhythm } from './periods.js';
import { isOnce, onceFlow } from './depense-unique.js';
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
export interface FlowsTarget extends SectionTarget {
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
  day?: number | undefined;
  accountId?: Id | undefined;
}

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
  /**
   * Ajoute le flux saisi, du genre du formulaire. Une saisie qui recopie sa ligne d'aide fait ce que
   * fait le raccourci de cette ligne (#214) — des mois décochés n'en sont pas une recopie (#550) ; sinon, le flux saisi, ancré à la dernière occurrence
   * passée de son jour, avec ses champs avancés quand l'endroit les montre (`avances`). Rend le refus,
   * ou rien.
   */
  ajouter(genre: IncomeChargeKind, s: IncomeChargeEntry, avances?: FlowAdvancedFields): Added {
    const name = s.name.trim();
    if (!name) return refused(INCOME_CHARGE_RULES[genre].sansNom);
    if (s.amount === undefined || s.amount <= 0) return refused('Indiquez un montant, en positif.');
    const ev = this.valeurs(genre, s);
    const interval = Math.max(1, ev.interval || 1);
    const jour = ev.day || 1;
    const refusCompte = closedAccountRefusal(this.#d.ledger, this.#d.asOf, ev.accountId);
    if (refusCompte) return refused(refusCompte);
    const ligne = this.aide(genre);
    const moisDecoches = !!avances?.months && avances.months.length < ALL_MONTHS.length && monthlyRhythm({ interval, unit: ev.unit });
    if (
      ligne &&
      !moisDecoches &&
      recopieFlux({ name, amount: s.amount, interval, unit: ev.unit, day: jour, accountId: ev.accountId }, ligne, this.compteDuFlux(ligne.version)) &&
      (!avances || this.#recopieAvancee(avances, ligne))
    ) {
      this.appliquer(ligne.ligne, genre);
      return added(true);
    }
    const row: PlannedFlow = {
      id: this.#d.newId(),
      name,
      kind: genre,
      amount: genre === 'income' ? s.amount : -s.amount,
      accountId: ev.accountId || this.#d.mainAccountId(),
      periodicity: { interval, unit: ev.unit, anchorDate: lastDayOnOrBefore(jour, this.#d.asOf) },
      dateWindowDays: 5,
    };
    if (avances) {
      const refus = completerAvecLesChampsAvances(row, avances);
      if (refus) return refused(refus);
    }
    this.#d.upsert('plannedFlows', row);
    return added(false);
  }

  // --- La ligne : correction sur place (D43, D47), retrait ---
  renommer(f: PlannedFlow, v: string): void {
    if (v.trim() && v.trim() !== f.name) this.#d.upsert('plannedFlows', { ...f, name: v.trim() });
  }
  /** Le signe est porté par le genre du flux, pas par la saisie. */
  changerMontant(f: PlannedFlow, c: Cents): void {
    const signe = f.kind === 'income' ? Math.abs(c) : -Math.abs(c);
    if (signe !== f.amount) this.#d.upsert('plannedFlows', { ...f, amount: signe });
  }
  /** Rythme non mensuel : l'ancrage porte la date entière. */
  changerDate(f: PlannedFlow, v: ISODate): void {
    if (v && v !== f.periodicity.anchorDate) this.#d.upsert('plannedFlows', movedTo(f, v));
  }
  changerRythme(f: PlannedFlow, champ: 'interval', v: number): void;
  changerRythme(f: PlannedFlow, champ: 'unit', v: PeriodUnit): void;
  changerRythme(f: PlannedFlow, champ: 'interval' | 'unit', v: number | PeriodUnit): void {
    const actuel = f.periodicity;
    const interval = champ === 'interval' ? Math.max(1, Number(v) || 1) : actuel.interval;
    const unit = champ === 'unit' ? (v as PeriodUnit) : actuel.unit;
    if (interval === actuel.interval && unit === actuel.unit) return;
    this.#d.upsert('plannedFlows', { ...f, periodicity: withRhythm(actuel, interval, unit) });
  }
  /** Le compte d'un flux : un compte clos qu'il ne désignait pas est refusé (D56). Rend le refus, ou rien. */
  changerCompte(f: PlannedFlow, v: Id): string {
    if (!v || v === f.accountId) return '';
    const refus = closedAccountRefusal(this.#d.ledger, this.#d.asOf, v, f.accountId);
    if (refus) return refus;
    this.#d.upsert('plannedFlows', { ...f, accountId: v });
    return '';
  }
  /** Le jour du mois : il se pose dans le mois de l'ancrage, borné à ses jours. */
  changerJour(f: PlannedFlow, jour: number): void {
    const d = Math.min(31, Math.max(1, jour || 1));
    const { y, m } = parseDate(f.periodicity.anchorDate);
    const anchorDate = dateInMonth(y, m, Math.min(d, daysInMonth(y, m)));
    if (anchorDate !== f.periodicity.anchorDate) this.#d.upsert('plannedFlows', movedTo(f, anchorDate));
  }
  retirer(f: PlannedFlow): void {
    this.#d.remove('plannedFlows', f.id);
  }
}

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
 * Rend le refus d'un motif invalide ou d'aucun mois coché, ou rien.
 */
export function completerAvecLesChampsAvances(row: PlannedFlow, v: FlowAdvancedFields): string {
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
  const action: FlowAction = { ...row.action };
  if (v.categoryId) action.categoryId = v.categoryId;
  else delete action.categoryId;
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
  const refus = completerAvecLesChampsAvances(row, v);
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
  const action: FlowAction = { ...editing.action };
  if (form.categoryId) action.categoryId = form.categoryId;
  else delete action.categoryId;
  if (form.kind === 'dueDate' && form.tirelireId !== (flowTirelire(editing) ?? '')) {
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
