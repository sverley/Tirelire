/**
 * La section Tirelires (#361, D94) et ce que l'écran Tirelires calculait lui-même (#544, D89, principe
 * 13) : la carte d'une tirelire et ses lignes de besoin, leur correction sur place, l'ajout d'un besoin
 * à une carte, le formulaire d'ajout d'une tirelire et ses lignes d'aide (#214), les raccourcis de
 * l'exemple (D46), le garnissage d'un projet vierge, le retrait ; et, pour l'écran, l'ordre des besoins
 * d'une carte, le filtre d'état à deux niveaux (D56), les cartes rangées par compte de placement, les
 * lignes qu'écrivent le panneau d'une tirelire et celui d'un besoin, la révision d'un besoin (D50), et
 * le flux qui paie une échéance.
 */
import { budgetSuggestions, suggestedNeed, suggestedTirelire, type TirelireSuggestion } from './suggestions.js';
import { aideBesoin, aideCourant, aideEpargne, aidePeriodique, recopieBesoin, recopieCourant, recopieEpargne, recopiePeriodique } from './aides.js';
import { minDate } from './dates.js';
import { budgetPeriodContaining, nextPeriod } from './periods.js';
import { indexLedger, tirelireValidityState } from './balances.js';
import { readAlerts, tirelireShelfAccount } from './alertes.js';
import { ANNUAL_TOTAL_REFUSAL, annualTotalOf, readAnnualTotal, variableChargeTotal } from './charge-variable.js';
import {
  DEFAULT_PRIORITY,
  MAIN_ACCOUNT_ID,
  activeAt,
  alive,
  defaultOpeningAccount,
  dueDateFlowForNeed,
  flowTirelire,
  openingTotal,
  singleOpening,
  stateShown,
  validityState,
  type Account,
  type Category,
  type Cents,
  type Id,
  type ISODate,
  type Ledger,
  type Need,
  type NeedKind,
  type OpeningPart,
  type PlacementPart,
  type PlannedFlow,
  type StateVisibility,
  type Tirelire,
  type ValidityState,
} from './model.js';
import { added, closedAccountRefusal, refused, type Added, type SectionTarget } from './ecran-configuration.js';

/** Où la section Tirelires lit et écrit. */
export interface TirelireTarget extends SectionTarget {
  readonly asOf: ISODate;
  /** La date d'ouverture d'une tirelire et l'ancrage d'un besoin par période : le début de la période en cours. */
  periodStart(): ISODate;
  /** Le compte principal, où se rattache ce que rien d'autre ne place. */
  mainAccountId(): Id;
}

/** Le genre d'une tirelire de la section : budget par période, dépense à échéance, objectif d'épargne. */
export type TirelireGenre = 'everyday' | 'periodic' | 'savings';
export const NEED_KIND_OF_GENRE: Record<TirelireGenre, NeedKind> = { everyday: 'recurring', periodic: 'dueDate', savings: 'goal' };

/** Le genre d'une tirelire proposée : une échéance d'abord, puis un objectif, sinon un budget. */
export const tirelireGenreOf = (p: TirelireSuggestion): TirelireGenre =>
  p.needs.some((n) => n.kind === 'dueDate') ? 'periodic' : p.needs.some((n) => n.kind === 'goal') ? 'savings' : 'everyday';

/** Ce que saisit l'ajout d'un budget par période ; le report, tant qu'on n'y a pas touché, est celui de la ligne d'aide. */
export interface EverydayEntry {
  name: string;
  amount: Cents | undefined;
  keep?: boolean | undefined;
}
/** Une échéance se saisit par le montant de sa facture, ou par son total de l'année (#624). */
export type AmountBy = 'bill' | 'year';
/** Ce que saisit l'ajout d'une dépense à échéance ; un champ laissé à `undefined` prend la valeur de la ligne d'aide. */
export interface PeriodicEntry {
  name: string;
  amount: Cents | undefined;
  /** Ce que la saisie donne : le montant de la facture, par défaut, ou le total de l'année, pour des factures variables (#624). */
  amountBy?: AmountBy | undefined;
  annualTotal?: Cents | undefined;
  months?: number | undefined;
  dueDate?: ISODate | '' | undefined;
  withFlow?: boolean | undefined;
  accountId?: Id | undefined;
}
/** Ce que saisit l'ajout d'un objectif d'épargne. */
export interface SavingsEntry {
  name: string;
  monthly: Cents | undefined;
  target?: Cents | undefined;
}

/** La tirelire que le formulaire d'ajout crée : ouverte à cette date, sans solde initial (D19, #483) ni placement (D38), gardant ou non ce qui n'est pas dépensé. */
export function newTirelire(id: Id, name: string, openingDate: ISODate, keep: boolean): Tirelire {
  return { id, name, placement: [], openingBalances: [], openingDate, rollover: { mode: keep ? 'unlimited' : 'none' } };
}

export class TirelireSection {
  readonly #d: TirelireTarget;
  readonly #echeance: (id: Id | undefined) => void;
  /** `echeance` : prévenu de la dernière échéance qu'un geste enregistre, pour l'endroit qui annonce un manque (#184). */
  constructor(destination: TirelireTarget, echeance: (id: Id | undefined) => void = () => {}) {
    this.#d = destination;
    this.#echeance = echeance;
  }

  get accounts(): Account[] {
    return alive(this.#d.ledger.accounts);
  }
  get tirelires(): Tirelire[] {
    return alive(this.#d.ledger.tirelires);
  }
  get needs(): Need[] {
    return alive(this.#d.ledger.needs);
  }
  get flows(): PlannedFlow[] {
    return alive(this.#d.ledger.plannedFlows);
  }
  get categories(): Category[] {
    return alive(this.#d.ledger.categories);
  }
  nomDuCompte = (id?: string) => this.accounts.find((a) => a.id === id)?.name ?? '';
  compteNomme = (nom: string) => this.accounts.find((a) => a.name === nom)?.id;
  compteNommeOuPrincipal = (nom?: string) => (nom ? this.compteNomme(nom) : undefined) ?? this.#d.mainAccountId();

  /** Les tirelires d'un genre : celles qui en ont un besoin, chacune avec ses besoins de ce genre, dans l'ordre où ils sont venus. */
  parTirelire(genre: TirelireGenre): Array<{ t: Tirelire; besoins: Need[] }> {
    const kind = NEED_KIND_OF_GENRE[genre];
    const needs = this.needs;
    return this.tirelires.map((t) => ({ t, besoins: needs.filter((n) => n.tirelireId === t.id && n.kind === kind) })).filter((x) => x.besoins.length > 0);
  }
  /** Le total de l'année d'une charge à montant variable (#624) ; rien pour un autre besoin. */
  annualTotalOf = (n: Need) => variableChargeTotal(this.#d.ledger, n, this.#d.asOf);
  /** Les prélèvements attendus pour les échéances d'une tirelire : ses flux d'échéance (D40). */
  prelevementsDe = (t: Tirelire) => this.flows.filter((f) => f.kind === 'dueDate' && flowTirelire(f) === t.id);

  // --- Raccourcis de l'exemple (D43, D46) ---
  readonly propositions = budgetSuggestions();
  dejaPris = (nom: string) => this.flows.some((f) => f.name === nom) || this.tirelires.some((t) => t.name === nom);
  toutesLesTirelires = (genre: TirelireGenre) => this.propositions.tirelires.filter((x) => tirelireGenreOf(x) === genre);
  restantes = (genre: TirelireGenre) => this.toutesLesTirelires(genre).filter((x) => !this.dejaPris(x.name));
  /** Une tirelire de l'exemple, avec tous ses besoins, son report, son solde initial, son placement si le compte est ici, et le flux de chaque échéance. */
  appliquer = (p: TirelireSuggestion) => {
    const d = this.#d;
    const cree = suggestedTirelire(p, { id: d.newId(), newId: () => d.newId(), openingDate: d.periodStart(), principalId: d.mainAccountId(), compte: this.compteNomme });
    d.upsert('tirelires', cree.tirelire);
    for (const n of cree.needs) d.upsert('needs', n);
    this.#echeance(cree.needs.filter((n) => n.kind === 'dueDate').at(-1)?.id);
    for (const f of cree.flows) d.upsert('plannedFlows', f);
  };
  garnir(genre: TirelireGenre) {
    this.restantes(genre).forEach(this.appliquer);
  }

  // --- Lignes d'aide (#214) ---
  get aideBudget() {
    return aideCourant(this.restantes('everyday'), this.toutesLesTirelires('everyday'), this.#d.asOf);
  }
  get aideEcheance() {
    return aidePeriodique(this.restantes('periodic'), this.toutesLesTirelires('periodic'), this.#d.asOf);
  }
  get aideObjectif() {
    return aideEpargne(this.restantes('savings'), this.toutesLesTirelires('savings'), this.#d.asOf);
  }
  readonly aideBesoinAjoute = aideBesoin();
  gardeBudget(keep?: boolean): boolean {
    return keep ?? this.aideBudget?.keep ?? false;
  }
  evEcheance(s: Partial<PeriodicEntry> = {}): { months: number; dueDate: ISODate | ''; withFlow: boolean; accountId: Id } {
    const a = this.aideEcheance;
    return {
      months: s.months ?? a?.months ?? 12,
      dueDate: s.dueDate ?? a?.dueDate ?? '',
      withFlow: s.withFlow ?? a?.withFlow ?? true,
      accountId: s.accountId ?? this.compteNommeOuPrincipal(a?.accountName),
    };
  }

  // --- Création ---
  #nouvelleTirelire(nom: string, garde: boolean): Id {
    const id = this.#d.newId();
    this.#d.upsert('tirelires', newTirelire(id, nom, this.#d.periodStart(), garde));
    return id;
  }
  /** Ajoute un budget par période ; la saisie qui recopie sa ligne d'aide fait ce que fait son raccourci. Rend le refus, ou rien. */
  addEveryday(s: EverydayEntry): Added {
    const name = s.name.trim();
    if (!name) return refused('Donnez un nom à ce budget.');
    if (s.amount === undefined || s.amount <= 0) return refused('Indiquez un montant par période.');
    const ligne = this.aideBudget;
    const garde = this.gardeBudget(s.keep);
    if (ligne && recopieCourant({ name, amount: s.amount, keep: garde }, ligne)) return this.appliquer(ligne.ligne), added(true);
    const tirelireId = this.#nouvelleTirelire(name, garde);
    this.#d.upsert('needs', {
      id: this.#d.newId(),
      tirelireId,
      kind: 'recurring',
      amount: s.amount,
      periodicity: { interval: 1, unit: 'month' as const, anchorDate: this.#d.periodStart() },
      priority: DEFAULT_PRIORITY.recurring,
    } satisfies Need);
    return added(false);
  }
  /**
   * Ajoute une dépense à échéance, avec ou sans son flux. Donnée par son total de l'année, son montant
   * en est la moyenne par facture, et son flux est marqué variable (#624). Rend le refus, ou rien.
   */
  addPeriodic(s: PeriodicEntry): Added {
    const name = s.name.trim();
    if (!name) return refused('Donnez un nom à cette dépense.');
    const ev = this.evEcheance(s);
    const mois = Math.max(1, ev.months || 1);
    const parAn = s.amountBy === 'year';
    const amount = parAn ? readAnnualTotal(s.annualTotal, mois)?.amount : s.amount;
    if (amount === undefined || amount <= 0) return refused(parAn ? ANNUAL_TOTAL_REFUSAL : 'Indiquez le montant de la facture.');
    if (!ev.dueDate) return refused('Indiquez la date de la prochaine échéance.');
    if (ev.withFlow) {
      const refus = closedAccountRefusal(this.#d.ledger, this.#d.asOf, ev.accountId);
      if (refus) return refused(refus);
    }
    const ligne = this.aideEcheance;
    if (
      ligne &&
      !parAn &&
      recopiePeriodique({ name, amount, months: mois, dueDate: ev.dueDate, withFlow: ev.withFlow, accountId: ev.accountId }, ligne, this.compteNommeOuPrincipal(ligne.accountName))
    )
      return this.appliquer(ligne.ligne), added(true);
    const tirelireId = this.#nouvelleTirelire(name, true);
    const besoinId = this.#d.newId();
    this.#echeance(besoinId);
    this.#d.upsert('needs', {
      id: besoinId,
      tirelireId,
      kind: 'dueDate',
      amount,
      periodicity: { interval: mois, unit: 'month' as const, anchorDate: ev.dueDate },
      priority: DEFAULT_PRIORITY.dueDate,
    } satisfies Need);
    if (ev.withFlow) {
      this.#d.upsert('plannedFlows', {
        id: this.#d.newId(),
        name,
        kind: 'dueDate',
        amount: -amount,
        ...(parAn ? { variable: true } : {}),
        accountId: ev.accountId || this.#d.mainAccountId(),
        action: { tirelireId },
        periodicity: { interval: mois, unit: 'month' as const, anchorDate: ev.dueDate },
        dateWindowDays: 7,
      } satisfies PlannedFlow);
    }
    return added(false);
  }
  /** Ajoute un objectif d'épargne. Rend le refus, ou rien. */
  addSavings(s: SavingsEntry): Added {
    const name = s.name.trim();
    if (!name) return refused('Donnez un nom à cet objectif.');
    if (s.monthly === undefined || s.monthly <= 0) return refused('Indiquez combien mettre de côté par période.');
    const ligne = this.aideObjectif;
    if (ligne && recopieEpargne({ name, monthly: s.monthly, target: s.target }, ligne)) return this.appliquer(ligne.ligne), added(true);
    const tirelireId = this.#nouvelleTirelire(name, true);
    this.#d.upsert('needs', {
      id: this.#d.newId(),
      tirelireId,
      kind: 'goal',
      monthlyAmount: s.monthly,
      priority: DEFAULT_PRIORITY.goal,
      ...(s.target !== undefined && s.target > 0 ? { amount: s.target } : {}),
    } satisfies Need);
    return added(false);
  }
  /**
   * Un besoin par période de plus sur une carte (D28, #344) : en vigueur dès la période en cours, avec
   * la priorité par défaut ; qui recopie sa ligne d'aide fait ce que fait le raccourci de ce besoin
   * (#214). Rend le refus, ou rien.
   */
  addNeedTo(t: Tirelire, s: { name: string; amount: Cents | undefined }): Added {
    const nom = s.name.trim();
    if (!nom) return refused('Donnez un nom à ce besoin.');
    if (s.amount === undefined || s.amount <= 0) return refused('Indiquez un montant par période, en positif.');
    const aide = this.aideBesoinAjoute;
    if (aide && recopieBesoin({ name: nom, amount: s.amount }, aide)) this.#d.upsert('needs', suggestedNeed(aide.ligne, { id: this.#d.newId(), tirelireId: t.id }));
    else
      this.#d.upsert('needs', {
        id: this.#d.newId(),
        tirelireId: t.id,
        kind: 'recurring',
        name: nom,
        amount: s.amount,
        periodicity: { interval: 1, unit: 'month' as const, anchorDate: this.#d.periodStart() },
        priority: DEFAULT_PRIORITY.recurring,
      } satisfies Need);
    return added(false);
  }

  // --- Correction sur place ---
  editTirelireName(t: Tirelire, v: string): void {
    if (v.trim() && v.trim() !== t.name) this.#d.upsert('tirelires', { ...t, name: v.trim() });
  }
  /** Le nom propre d'un besoin ; vidé, le besoin reprend celui de sa tirelire. */
  editNeedOwnName(n: Need, v: string): void {
    const nom = v.trim();
    if (nom === (n.name ?? '')) return;
    const { name: _ancien, ...sans } = n;
    this.#d.upsert('needs', nom ? { ...n, name: nom } : sans);
  }
  /**
   * Ce qui y est déjà mis de côté, jamais négatif (#483, point 4) : tant que le solde initial porte
   * sur un seul compte au plus, le montant s'écrit sur ce compte, ou sur le compte par défaut s'il
   * n'en porte aucun ; sur plusieurs comptes, il ne se modifie pas ici, mais par le panneau de la
   * tirelire. Rend le refus, ou rien.
   */
  editOpeningBalance(t: Tirelire, c: Cents): string {
    if (c < 0) return 'Le solde initial d’une tirelire ne peut pas être négatif.';
    if (c === openingTotal(t)) return '';
    const openingBalances = singleOpening(t, c, this.#d.mainAccountId());
    if (!openingBalances) return 'Déjà de côté sur plusieurs comptes : il se modifie par le panneau de la tirelire (« Modifier »).';
    this.#d.upsert('tirelires', { ...t, openingBalances });
    return '';
  }
  /** Le solde initial porte sur plusieurs comptes : la carte le montre sans le laisser modifier (#483, point 4). */
  openingOnSeveralAccounts(t: Tirelire): boolean {
    return t.openingBalances.length > 1;
  }
  /** Le montant d'un besoin — la mensualité d'un objectif. Rend le refus d'un montant négatif, ou rien. */
  editNeedAmount(n: Need, c: Cents): string {
    if (c < 0) return 'Le montant d’un besoin ne peut pas être négatif.';
    const champ = n.kind === 'goal' ? 'monthlyAmount' : 'amount';
    if (n[champ] !== c) this.#d.upsert('needs', { ...n, [champ]: c });
    return '';
  }
  /** La cible d'un objectif. Rend le refus d'une cible négative, ou rien. */
  editNeedTarget(n: Need, c: Cents): string {
    if (c < 0) return 'La cible d’un objectif ne peut pas être négative.';
    if (n.amount !== c) this.#d.upsert('needs', { ...n, amount: c });
    return '';
  }
  editNeedDueDate(n: Need, v: ISODate): void {
    if (!v || !n.periodicity || v === n.periodicity.anchorDate) return;
    this.#d.upsert('needs', { ...n, periodicity: { ...n.periodicity, anchorDate: v } });
  }
  editRollover(t: Tirelire, keep: boolean): void {
    this.#d.upsert('tirelires', { ...t, rollover: { mode: keep ? 'unlimited' : 'none' } });
  }
  /** Attendre un prélèvement pour une échéance, ou ne plus l'attendre : le flux d'échéance se crée ou se retire. */
  editPrelevement(t: Tirelire, n: Need, attendu: boolean): void {
    if (!attendu) return this.prelevementsDe(t).forEach((f) => this.#d.remove('plannedFlows', f.id));
    if (this.prelevementsDe(t).length || !n.periodicity) return;
    this.#d.upsert('plannedFlows', {
      id: this.#d.newId(),
      name: t.name,
      kind: 'dueDate',
      amount: -(n.amount ?? 0),
      accountId: this.#d.mainAccountId(),
      action: { tirelireId: t.id },
      periodicity: { ...n.periodicity },
      dateWindowDays: 7,
    } satisfies PlannedFlow);
  }

  // --- Retrait ---
  /** Retire une tirelire, ses besoins et ses flux d'échéance ; les catégories qui la désignaient se gardent sans (D32, I3). */
  removeTirelire(t: Tirelire): void {
    const d = this.#d;
    for (const f of this.prelevementsDe(t)) d.remove('plannedFlows', f.id);
    for (const n of this.needs.filter((n) => n.tirelireId === t.id)) d.remove('needs', n.id);
    for (const c of this.categories.filter((c) => c.tirelireId === t.id)) {
      const { tirelireId: _retiree, ...sans } = c;
      d.upsert('categories', sans);
    }
    d.remove('tirelires', t.id);
  }
  /** Retire un besoin ; le dernier d'une tirelire emporte la tirelire. */
  removeNeed(n: Need): void {
    const t = this.tirelires.find((e) => e.id === n.tirelireId);
    if (t && !this.needs.some((x) => x.tirelireId === n.tirelireId && x.id !== n.id)) return this.removeTirelire(t);
    this.#d.remove('needs', n.id);
  }
}

/** Les besoins d'une carte : en vigueur d'abord, puis à venir, puis clos, chacun dans l'ordre de ses priorités. */
export function tirelireNeeds(ledger: Ledger, t: Tirelire, asOf: ISODate): Need[] {
  const rang = (n: Need) => (activeAt(n, asOf) ? 0 : n.activeFrom && asOf < n.activeFrom ? 1 : 2);
  return alive(ledger.needs)
    .filter((n) => n.tirelireId === t.id)
    .sort((a, b) => rang(a) - rang(b) || a.priority - b.priority || (a.activeFrom ?? '').localeCompare(b.activeFrom ?? ''));
}

/**
 * Le filtre d'état de l'écran Tirelires (D56), à deux niveaux : une tirelire est retenue si son propre
 * état est allumé, ou si l'un de ses besoins l'est ; ses besoins, chacun par son état. Le compte d'un
 * interrupteur : les cartes qu'il fait apparaître à lui seul.
 */
export function tirelireFilter(ledger: Ledger, visibility: StateVisibility, asOf: ISODate) {
  const idx = indexLedger(ledger);
  const tirelires = alive(ledger.tirelires);
  const needsOf = (e: Tirelire) => tirelireNeeds(ledger, e, asOf);
  const porte = (e: Tirelire, s: ValidityState) => tirelireValidityState(e, idx, asOf) === s || needsOf(e).some((n) => validityState(n, asOf) === s);
  const needsShown = (e: Tirelire) => needsOf(e).filter((n) => stateShown(visibility, validityState(n, asOf)));
  const visible = (e: Tirelire) => stateShown(visibility, tirelireValidityState(e, idx, asOf)) || needsShown(e).length > 0;
  const counts: Record<ValidityState, number> = {
    active: tirelires.filter((e) => porte(e, 'active')).length,
    upcoming: tirelires.filter((e) => porte(e, 'upcoming')).length,
    closed: tirelires.filter((e) => porte(e, 'closed')).length,
  };
  return { needsOf, needsShown, visible, counts, hidden: tirelires.length - tirelires.filter(visible).length };
}

/**
 * Les cartes rangées par compte de placement : sous son premier compte de placement, à défaut le
 * compte principal (D38, D29) ; à part, celles dont le compte où elles se rangent n'existe plus
 * (#463). Seules les cartes que `visible` retient.
 */
export function tirelireShelves(ledger: Ledger, asOf: ISODate, visible: (t: Tirelire) => boolean = () => true): { byAccount: Array<{ account: Account; tirelires: Tirelire[] }>; orphans: Tirelire[] } {
  const tirelires = alive(ledger.tirelires);
  const sansCompte = new Set(readAlerts(ledger, { today: asOf }, ['orphanTirelire']).map((a) => a.tirelireId));
  return {
    byAccount: alive(ledger.accounts)
      .map((account) => ({ account, tirelires: tirelires.filter((e) => tirelireShelfAccount(ledger, e) === account.id && visible(e)) }))
      .filter((g) => g.tirelires.length > 0),
    orphans: tirelires.filter((e) => sansCompte.has(e.id) && visible(e)),
  };
}

/** Une ligne du solde initial d'une tirelire, telle qu'un panneau la saisit (D19, #483) : un compte et un montant, `undefined` s'il est illisible. */
export interface OpeningLine {
  accountId: Id | '';
  amount: Cents | undefined;
}

/**
 * Ce qu'enregistrent les lignes du solde initial, ou ce qui l'empêche, avec la ligne fautive : une
 * ligne sans compte, deux lignes sur le même compte, un montant illisible (#483). Une ligne à 0 ne
 * s'enregistre pas.
 */
export function readOpeningLines(lines: OpeningLine[]): { ok: true; parts: OpeningPart[] } | { ok: false; message: string; line: number } {
  const parts: OpeningPart[] = [];
  const vus = new Set<string>();
  for (const [line, l] of lines.entries()) {
    if (!l.accountId) return { ok: false, message: 'Chaque ligne du solde initial vise un compte.', line };
    if (vus.has(l.accountId)) return { ok: false, message: 'Deux lignes du solde initial visent le même compte : une seule par compte.', line };
    vus.add(l.accountId);
    if (l.amount === undefined) return { ok: false, message: 'Solde initial invalide.', line };
    if (l.amount !== 0) parts.push({ accountId: l.accountId, amount: l.amount });
  }
  return { ok: true, parts };
}

/** Le panneau d'une tirelire (D20, D29) : placement voulu, solde initial par compte (#483) et sa date, report. */
export interface TirelirePanel {
  placement: Array<{ accountId: Id | ''; share: PlacementPart['share'] }>;
  /** Le solde initial, une ligne par compte. */
  openingBalances: OpeningLine[];
  openingDate: ISODate;
  rollover: 'none' | 'unlimited' | 'capped';
  rolloverMonths: number;
}

/** Le panneau tel qu'il s'ouvre : sans solde initial, une ligne à 0 sur le compte par défaut (`defaultOpeningAccount`) du compte principal `principalId`. */
export function tirelirePanelFields(e: Tirelire, principalId: Id = MAIN_ACCOUNT_ID): TirelirePanel {
  return {
    placement: e.placement.map((p) => ({ accountId: p.accountId, share: { ...p.share } })),
    openingBalances: e.openingBalances.length ? e.openingBalances.map((p) => ({ accountId: p.accountId, amount: p.amount })) : [{ accountId: defaultOpeningAccount(e.placement, principalId), amount: 0 }],
    openingDate: e.openingDate,
    rollover: e.rollover?.mode ?? 'unlimited',
    rolloverMonths: e.rollover?.mode === 'capped' ? e.rollover.months : 3,
  };
}

/** La ligne qu'écrit le panneau d'une tirelire, depuis la tirelire telle qu'elle est ; ou son refus. Un compte clos qu'elle ne désignait pas est refusé (D56). */
export function saveTirelirePanel(ledger: Ledger, asOf: ISODate, current: Tirelire, form: TirelirePanel): { ok: true; row: Tirelire } | { ok: false; message: string } {
  const non = (message: string) => ({ ok: false as const, message });
  if (form.placement.filter((p) => p.share.kind === 'variable').length > 1) return non('Une seule ligne « le reste » : les autres doivent porter un montant ou un pourcentage.');
  if (form.placement.some((p) => !p.accountId)) return non('Chaque ligne de placement vise un compte.');
  const solde = readOpeningLines(form.openingBalances);
  if (!solde.ok) return non(solde.message);
  const deja = current.placement.map((p) => p.accountId);
  for (const p of form.placement) {
    const clos = closedAccountRefusal(ledger, asOf, p.accountId, ...deja);
    if (clos) return non(clos);
  }
  const dejaSolde = current.openingBalances.map((p) => p.accountId);
  for (const p of solde.parts) {
    const clos = closedAccountRefusal(ledger, asOf, p.accountId, ...dejaSolde);
    if (clos) return non(clos);
  }
  return {
    ok: true,
    row: {
      ...current,
      placement: form.placement.map((p) => ({ accountId: p.accountId as Id, share: p.share })),
      openingBalances: solde.parts,
      openingDate: form.openingDate,
      rollover: form.rollover === 'capped' ? { mode: 'capped', months: Math.max(1, form.rolloverMonths || 1) } : { mode: form.rollover },
    },
  };
}

/** Le panneau d'un besoin (D28, D50) : genre, nom, montants, rythme, échéance, priorité, validité. */
export interface NeedPanel {
  name: string;
  kind: NeedKind;
  /** `undefined` : absent ou illisible. */
  amount: Cents | undefined;
  /** Pour une échéance : saisie par son montant, par défaut, ou par son total de l'année (#624). */
  amountBy?: AmountBy | undefined;
  annualTotal?: Cents | undefined;
  interval: number;
  anchorDate: ISODate;
  monthlyAmount: Cents | undefined;
  priority: number;
  activeFrom: ISODate | '';
  activeTo: ISODate | '';
}

/** Ce que le panneau pose quand le genre change : la priorité par défaut, et le rythme du genre. */
export function needKindDefaults(kind: NeedKind): { priority: number; interval: number } {
  return { priority: DEFAULT_PRIORITY[kind], interval: kind === 'dueDate' || kind === 'payout' ? 12 : 1 };
}

/** Le panneau d'ajout d'un besoin sur une tirelire : un besoin par période, à la priorité de son genre, ancré à la date de lecture. */
export function newNeedPanel(asOf: ISODate): NeedPanel {
  return { name: '', kind: 'recurring', amount: undefined, interval: 1, anchorDate: asOf, monthlyAmount: undefined, priority: DEFAULT_PRIORITY.recurring, activeFrom: '', activeTo: '' };
}

export function needPanelFields(n: Need, asOf: ISODate): NeedPanel {
  const annualTotal = n.kind === 'dueDate' && n.amount !== undefined ? annualTotalOf(n.amount, n.periodicity) : undefined;
  return {
    name: n.name ?? '',
    kind: n.kind,
    amount: n.amount,
    ...(annualTotal !== undefined ? { annualTotal } : {}),
    // Le panneau écrit un rythme en mois : une échéance d'un an s'y lit douze mois.
    interval: n.periodicity ? n.periodicity.interval * (n.periodicity.unit === 'year' ? 12 : 1) : n.kind === 'dueDate' ? 12 : 1,
    anchorDate: n.periodicity?.anchorDate ?? asOf,
    monthlyAmount: n.monthlyAmount,
    priority: n.priority,
    activeFrom: n.activeFrom ?? '',
    activeTo: n.activeTo ?? '',
  };
}

/** La ligne qu'écrit le panneau d'un besoin — nouveau ou corrigé —, ou son refus. */
export function saveNeedPanel(base: { id: Id; tirelireId: Id }, form: NeedPanel): { ok: true; row: Need } | { ok: false; message: string } {
  const non = (message: string) => ({ ok: false as const, message });
  const interval = Math.max(1, form.interval || 1);
  const row: Need = { id: base.id, tirelireId: base.tirelireId, kind: form.kind, priority: form.priority || DEFAULT_PRIORITY[form.kind] };
  if (form.name.trim()) row.name = form.name.trim();
  if (form.activeFrom) row.activeFrom = form.activeFrom;
  if (form.activeTo) row.activeTo = form.activeTo;
  if (row.activeFrom && row.activeTo && row.activeFrom > row.activeTo) return non('La fin de validité est avant le début.');
  if (form.kind === 'goal') {
    if (form.monthlyAmount === undefined) return non('Mensualité invalide.');
    row.monthlyAmount = form.monthlyAmount;
    if (form.amount !== undefined) row.amount = form.amount;
    return { ok: true, row };
  }
  const parAn = form.kind === 'dueDate' && form.amountBy === 'year';
  const amount = parAn ? readAnnualTotal(form.annualTotal, interval)?.amount : form.amount;
  if (amount === undefined)
    return non(parAn ? ANNUAL_TOTAL_REFUSAL : form.kind === 'dueDate' ? 'Montant de l’échéance invalide.' : form.kind === 'recurring' ? 'Montant par période invalide.' : 'Montant à reverser invalide.');
  row.amount = amount;
  row.periodicity = { interval, unit: 'month', anchorDate: form.anchorDate };
  return { ok: true, row };
}

/**
 * Le geste « Réviser » (D50) : changer un budget, c'est clore l'ancien besoin à la fin de la période
 * en cours et en ouvrir un semblable au début de la suivante — jamais éditer le montant en place.
 */
export function reviseNeed(ledger: Ledger, n: Need, asOf: ISODate, id: Id): { closed: Need; opened: Need } {
  const startDay = ledger.settings.periodStartDay;
  const courante = budgetPeriodContaining(asOf, startDay);
  const suivante = nextPeriod(courante, startDay);
  const { activeTo: _fin, ...reste } = n;
  return { closed: { ...n, activeTo: n.activeTo ? minDate(n.activeTo, courante.end) : courante.end }, opened: { ...reste, id, activeFrom: suivante.start } };
}

/** Le flux qui paie une échéance le jour venu ; `null` si aucun ne la paie ; rien pour un autre besoin. */
export function dueDatePaidBy(ledger: Ledger, n: Need, asOf: ISODate): PlannedFlow | null | undefined {
  if (n.kind !== 'dueDate') return undefined;
  return dueDateFlowForNeed(n, ledger.plannedFlows, asOf) ?? null;
}
